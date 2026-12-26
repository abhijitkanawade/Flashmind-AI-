// FlashMind AI - /api/chat
// Streaming chat with image understanding, deep mode, model selection and grounded context.
// Providers are configured in lib/providers.js (environment variables only).

import { pick, NO_PROVIDER } from "../lib/providers.js";
import { guard, readBody } from "../lib/http.js";
import { contextBlock } from "../lib/context.js";

const MAX_HISTORY_MESSAGES = 40;   // turns kept from the client
const MAX_TEXT = 40000;            // characters per message
const CONTEXT_BUDGET = 150000;     // characters of history sent upstream (oldest dropped first)
const MAX_IMAGES = 3;              // Groq vision models accept at most 3 images per request
const MAX_IMAGE_CHARS = 3_000_000; // ~2.2MB of image data per image
const IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

const MAX_TOKENS = { normal: 4096, deep: 8192 };

const TONES = {
  balanced: "Be clear, helpful and well organised.",
  concise: "Keep answers short and to the point.",
  detailed: "Give thorough, step-by-step answers with examples.",
  friendly: "Be warm, casual and encouraging.",
};

// Modes ("personas"): each adds a focused instruction on top of the base prompt.
const PERSONAS = {
  chat: "",
  study:
    " Act as a patient study tutor: explain difficult topics in simple language with examples. When asked, produce study notes, MCQs with answers, or question-answer sets. Reply in the language the user writes in (English, Marathi or Hindi). Give step-by-step solutions.",
  developer:
    " Act as a senior software engineer: write complete, runnable HTML, CSS, JavaScript or Python. Debug errors by naming the cause and the fix. Explain code line by line when asked, and when optimising code say what changed. Put all code in fenced blocks with the language named.",
  reasoning:
    " Break the problem into smaller steps, compare the options where relevant, and finish with a clear, concise conclusion. Show useful explanations and the final answer rather than private scratch work.",
  creative:
    " Act as a creative collaborator: generate original ideas, stories, scripts, social media captions and brainstorms. Be vivid and surprising while staying on the brief.",
  writing:
    " Act as a professional writer: draft clear emails, applications, letters and essays, improve grammar, and rewrite content in the tone the user asks for.",
  translator:
    " Act as an accurate translator between English, Marathi and Hindi (and other languages on request). Preserve the original meaning and tone. Give the translation first, then brief notes if a phrase is ambiguous.",
  math:
    " Act as a careful maths tutor: solve the problem, show each calculation step, explain the formulas used, and state the final answer clearly.",
};

const DEEP_NOTE =
  " This may be a heavy task. Understand the goal first, break it into steps, work through each step carefully, check your result, and then give a complete answer. Do not cut the answer short. For code, give complete, runnable files rather than fragments.";

function buildSystem(tone, custom, deep, persona) {
  let s =
    "You are FlashMind AI, a capable and accurate AI assistant. " +
    (TONES[tone] || TONES.balanced) +
    (PERSONAS[persona] || "") +
    (deep ? DEEP_NOTE : "") +
    " Use Markdown for formatting (lists, **bold**, fenced code blocks)." +
    " When the user attaches images, look at them carefully and describe or answer based on what you actually see; say so if something is unclear.";
  if (typeof custom === "string" && custom.trim()) {
    s += "\n\nUser's custom instructions:\n" + custom.trim().slice(0, 1000);
  }
  return s;
}

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const body = readBody(req);
  const chosen = pick(body.provider, body.model);
  if (!chosen) return res.status(503).json({ error: NO_PROVIDER });
  const { provider } = chosen;

  let history = Array.isArray(body.messages) ? body.messages : [];
  if (!history.length && typeof body.message === "string") {
    history = [{ role: "user", content: body.message }];
  }
  // Ignore malformed entries instead of crashing on them.
  history = history
    .filter((m) => m && typeof m === "object" && (m.role === "user" || m.role === "assistant"))
    .slice(-MAX_HISTORY_MESSAGES);

  const last = history[history.length - 1];
  if (!last || last.role !== "user") {
    return res.status(400).json({ error: "Last message must be from the user." });
  }

  // Validate the newest message's images.
  let images = [];
  if (Array.isArray(last.images) && last.images.length) {
    images = last.images.slice(0, MAX_IMAGES);
    for (const img of images) {
      if (typeof img !== "string" || !IMAGE_RE.test(img) || img.length > MAX_IMAGE_CHARS) {
        return res.status(400).json({ error: "One of the images is invalid or too large." });
      }
    }
  }
  if (!images.length && !String(last.content || "").trim()) {
    return res.status(400).json({ error: "The message is empty." });
  }

  // Build turns. Only the newest user message carries image data; older
  // images are mentioned in text so the payload stays small.
  const turns = history.map((m, i) => {
    const text = String(m.content || "").slice(0, MAX_TEXT);
    const isLast = i === history.length - 1;
    if (isLast && images.length) {
      return { role: "user", text: text.trim() || "What is in this image?", images };
    }
    const note =
      m.role === "user" && m.imageCount
        ? `\n[The user attached ${m.imageCount} image(s) earlier in the conversation.]`
        : "";
    return { role: m.role, text: (text + note) || "(empty)" };
  });

  // Keep the newest turns that fit the budget; always keep the latest one.
  const kept = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const size = turns[i].text.length;
    if (kept.length && used + size > CONTEXT_BUDGET) break;
    kept.unshift(turns[i]);
    used += size;
  }
  // The conversation sent upstream must start with a user message.
  while (kept.length && kept[0].role !== "user") kept.shift();

  const deep = body.mode === "deep";
  const hasImages = images.length > 0;
  const persona = Object.prototype.hasOwnProperty.call(PERSONAS, body.persona) ? body.persona : "chat";
  if (hasImages && !provider.vision) {
    return res.status(400).json({ error: `${provider.name} has no image model configured.` });
  }
  const system = buildSystem(body.tone, body.custom, deep, persona) + contextBlock(body.context);
  const messages = [{ role: "system", content: system }];
  for (const t of kept) {
    if (t.images) {
      messages.push({
        role: "user",
        content: [
          { type: "text", text: t.text },
          ...t.images.map((url) => ({ type: "image_url", image_url: { url } })),
        ],
      });
    } else {
      messages.push({ role: t.role, content: t.text });
    }
  }

  // Stop the upstream request if the visitor closes the page or taps Stop.
  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) ac.abort();
  });

  const model = hasImages ? provider.vision : chosen.model;
  const payload = {
    model,
    messages,
    temperature: deep ? 0.4 : 0.7,
    max_tokens: deep ? MAX_TOKENS.deep : MAX_TOKENS.normal,
    stream: true,
  };
  // Qwen is a thinking model: return only the final answer, not its reasoning.
  if (provider.id === "groq" && /qwen/i.test(model)) payload.reasoning_format = "hidden";

  const send = () =>
    fetch(`${provider.base}/chat/completions`, {
      method: "POST",
      signal: ac.signal,
      headers: { Authorization: `Bearer ${provider.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  let upstream;
  try {
    upstream = await send();
    // Free tiers cap tokens per minute. If the request is too large, retry once
    // with only the newest message and a shorter answer.
    if (upstream.status === 413) {
      payload.messages = [messages[0], messages[messages.length - 1]];
      payload.max_tokens = 2048;
      upstream = await send();
    }
  } catch (e) {
    if (ac.signal.aborted) return;
    return res.status(502).json({ error: "Could not reach the AI service." });
  }

  if (!upstream.ok || !upstream.body) {
    let detail = "";
    try {
      const j = await upstream.json();
      detail = j?.error?.message || j?.[0]?.error?.message || "";
    } catch {}
    detail = detail.split(provider.key).join("[key]").slice(0, 300);
    const status = upstream.status === 429 || upstream.status === 413 ? upstream.status : 502;
    return res.status(status).json({
      error:
        upstream.status === 429
          ? "The free usage limit was reached. Wait a little and try again. " + detail
          : detail || `AI service error (${upstream.status}).`,
    });
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");

  let finishReason = null;
  try {
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const data = t.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const choice = JSON.parse(data)?.choices?.[0];
          if (choice?.delta?.content) res.write(choice.delta.content);
          if (choice?.finish_reason) finishReason = choice.finish_reason;
        } catch {}
      }
    }
  } catch (e) {
    if (!ac.signal.aborted && !res.writableEnded) {
      res.write("\n\n⚠️ The response was interrupted. Send “continue” to pick up where it stopped.");
    }
  }

  if (finishReason === "length" && !res.writableEnded) {
    res.write("\n\n_Stopped at the length limit. Send “continue” for the rest._");
  }
  if (!res.writableEnded) res.end();
}
