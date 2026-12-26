// FlashMind AI - /api/chat
// Groq (OpenAI-compatible) with image understanding, deep mode and streaming.
// Env: GROQ_API_KEY (required). Optional: GROQ_TEXT_MODEL, GROQ_VISION_MODEL.

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TEXT_MODEL = process.env.GROQ_TEXT_MODEL || "openai/gpt-oss-120b";
const VISION_MODEL = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";

const MAX_HISTORY_MESSAGES = 40;
const MAX_TEXT = 40000;
const CONTEXT_BUDGET = 150000;
const MAX_IMAGES = 3;
const MAX_IMAGE_CHARS = 3_000_000;
const IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

const MAX_TOKENS = { normal: 4096, deep: 8192 };

const TONES = {
  balanced: "Be clear, helpful and well organised.",
  concise: "Keep answers short and to the point.",
  detailed: "Give thorough, step-by-step answers with examples.",
  friendly: "Be warm, casual and encouraging.",
};

const PERSONAS = {
  chat: "",
  study: " Act as a patient study tutor: explain difficult topics simply with examples. When asked, produce study notes, MCQs with answers, or question-answer sets. Give step-by-step solutions.",
  developer: " Act as a senior software engineer: write complete, runnable code in the language asked for. Check syntax, imports and edge cases before answering. When debugging, name the cause and the fix.",
  reasoning: " Break the problem into smaller steps, compare options where relevant, and finish with a clear conclusion.",
  creative: " Act as a creative collaborator: generate original ideas, stories, scripts and captions that stay on the brief.",
  writing: " Act as a professional writer: draft clear emails, applications, letters and essays, and improve grammar.",
  translator: " Act as an accurate translator between English, Marathi and Hindi. Give the translation first, then brief notes only if something is ambiguous.",
  math: " Act as a careful maths tutor: show each calculation step, explain the formulas, verify the result and state the final answer.",
};

const DEEP_NOTE = " This may be a heavy task. Work through it step by step, check your result, and give a complete answer. For code, give complete, runnable files.";

const STYLE_RULES =
  " Answer only what was asked. Start directly with the answer: no greeting, no restating the question, no closing offers or filler." +
  " Reply in the language the user writes in." +
  " Never invent facts, links or library functions; if you are not sure, say so." +
  " The screen renders only simple Markdown: short headings, lists, **bold**, inline code and fenced code blocks with the language named." +
  " Do not use tables, LaTeX, HTML tags, italics or horizontal rules. Write maths in plain text." +
  " You cannot draw pictures in this chat. If asked to generate an image, tell the user to open /image.html.";

function buildSystem(tone, custom, deep, persona) {
  let s =
    "You are FlashMind AI, a capable and accurate AI assistant. " +
    (TONES[tone] || TONES.balanced) +
    (PERSONAS[persona] || "") +
    (deep ? DEEP_NOTE : "") +
    STYLE_RULES +
    " When the user attaches images, look at them carefully and answer from what you actually see; say so if something is unclear.";
  if (typeof custom === "string" && custom.trim()) {
    s += "\n\nUser's custom instructions:\n" + custom.trim().slice(0, 1000);
  }
  return s;
}

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try {
    return JSON.parse(req.body || "{}");
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const apiKey = (process.env.GROQ_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "Server is missing GROQ_API_KEY." });
  }

  const body = readBody(req);
  let history = Array.isArray(body.messages) ? body.messages : [];
  if (!history.length && typeof body.message === "string") {
    history = [{ role: "user", content: body.message }];
  }
  history = history
    .filter((m) => m && typeof m === "object" && (m.role === "user" || m.role === "assistant"))
    .slice(-MAX_HISTORY_MESSAGES);

  const last = history[history.length - 1];
  if (!last || last.role !== "user") {
    return res.status(400).json({ error: "Last message must be from the user." });
  }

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

  const kept = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const size = turns[i].text.length;
    if (kept.length && used + size > CONTEXT_BUDGET) break;
    kept.unshift(turns[i]);
    used += size;
  }
  while (kept.length && kept[0].role !== "user") kept.shift();

  const deep = body.mode === "deep";
  const hasImages = images.length > 0;
  const persona = Object.prototype.hasOwnProperty.call(PERSONAS, body.persona) ? body.persona : "chat";
  const messages = [{ role: "system", content: buildSystem(body.tone, body.custom, deep, persona) }];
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

  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) ac.abort();
  });

  const careful = deep || ["developer", "math", "reasoning"].includes(persona);
  const payload = {
    model: hasImages ? VISION_MODEL : TEXT_MODEL,
    messages,
    temperature: careful ? 0.2 : persona === "creative" ? 0.8 : 0.4,
    max_tokens: careful ? MAX_TOKENS.deep : MAX_TOKENS.normal,
    stream: true,
  };
  if (hasImages) payload.reasoning_format = "hidden";
  else if (payload.model.startsWith("openai/gpt-oss")) {
    payload.reasoning_effort = careful ? "high" : "medium";
    payload.include_reasoning = false;
  }

  let upstream;
  try {
    upstream = await fetch(GROQ_URL, {
      method: "POST",
      signal: ac.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    if (ac.signal.aborted) return;
    return res.status(502).json({ error: "Could not reach the AI service." });
  }

  if (!upstream.ok || !upstream.body) {
    let detail = "";
    try {
      const j = await upstream.json();
      detail = j?.error?.message || "";
    } catch {}
    return res
      .status(upstream.status === 429 ? 429 : 502)
      .json({ error: detail || `AI service error (${upstream.status}).` });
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
    res.write("\n\nStopped at the length limit. Send “continue” for the rest.");
  }
  if (!res.writableEnded) res.end();
}
