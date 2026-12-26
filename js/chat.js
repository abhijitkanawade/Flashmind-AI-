// Chat: the original FlashMind chat, now a module with documents, memory, voice and sources.
import { $, toast, download, readJSON } from "./util.js";
import { md } from "./markdown.js";
import { streamChat } from "./api.js";
import { docs } from "./store.js";
import { retrieve, toContext, relevantMemories } from "./rag.js";
import { setState, sourceList, copyText, saveReport, remember, reportMarkdown } from "./ui.js";
import { listen, speak, stopSpeaking } from "./voice.js";

const input = document.getElementById("prompt");
const chat = document.getElementById("chat");
const sendBtn = document.getElementById("send");
const fileInput = document.getElementById("file");
const previewsEl = document.getElementById("previews");
const inputbox = document.getElementById("inputbox");
const historyList = document.getElementById("historyList");
const toneEl = document.getElementById("tone");
const customEl = document.getElementById("custom");
const modeEl = document.getElementById("mode");
const modesEl = document.getElementById("modes");

// Chat modes. The value is sent to the server as `persona`.
const PERSONA_LIST = [
  { id: "chat", label: "Chat", icon: "✦" },
  { id: "study", label: "Study", icon: "📘" },
  { id: "developer", label: "Developer", icon: "💻" },
  { id: "reasoning", label: "Reasoning", icon: "🧩" },
  { id: "creative", label: "Creative", icon: "🎨" },
  { id: "writing", label: "Writing", icon: "✍️" },
  { id: "translator", label: "Translator", icon: "🌐" },
  { id: "math", label: "Math", icon: "∑" },
];
let persona = "chat";

const MAX_IMAGES = 3;
const MAX_FULL_PX = 1280;
const MAX_THUMB_PX = 420;

let conversation = [];      // {role, content, images?:[thumbDataUrl]}
let currentSessionId = null;
let isSending = false;
let abortCtl = null;
let pending = [];           // [{full, thumb}]
let lastFull = [];          // full-size images of the latest user message (for regenerate)
const toggles = { useDocs: false, useMemory: false, voiceMode: false, ...readJSON("flashmind_toggles", {}) };

/* ---------- storage ---------- */
function readSessions() {
  try {
    const d = JSON.parse(localStorage.getItem("flashmind_sessions") || "[]");
    return Array.isArray(d) ? d : [];
  } catch { return []; }
}
let savedSessions = readSessions();

function persistSessions() {
  try { localStorage.setItem("flashmind_sessions", JSON.stringify(savedSessions)); return true; }
  catch (e) {
    // Storage full: drop images from saved history and retry once.
    try {
      savedSessions.forEach(s => s.messages.forEach(m => { delete m.images; }));
      localStorage.setItem("flashmind_sessions", JSON.stringify(savedSessions));
      return true;
    } catch { return false; }
  }
}
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem("flashmind_settings") || "{}");
    if (s.tone) toneEl.value = s.tone;
    if (s.custom) customEl.value = s.custom;
    if (s.mode) modeEl.value = s.mode;
    if (PERSONA_LIST.some(p => p.id === s.persona)) persona = s.persona;
  } catch {}
}
function saveSettings() {
  try { localStorage.setItem("flashmind_settings", JSON.stringify({ tone: toneEl.value, custom: customEl.value, mode: modeEl.value, persona })); } catch {}
}
function renderModes() {
  modesEl.innerHTML = "";
  PERSONA_LIST.forEach(p => {
    const b = document.createElement("button");
    const on = p.id === persona;
    b.className = "mode-chip" + (on ? " active" : "");
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", on ? "true" : "false");
    b.textContent = p.icon + " " + p.label;
    b.onclick = () => { persona = p.id; saveSettings(); renderModes(); };
    modesEl.appendChild(b);
  });
}
toneEl.addEventListener("change", saveSettings);
modeEl.addEventListener("change", saveSettings);
customEl.addEventListener("input", saveSettings);

/* ---------- helpers ---------- */
function openLightbox(src) {
  document.getElementById("lightboxImg").src = src;
  document.getElementById("lightbox").classList.add("open");
}
function scrollDown(smooth) {
  if ($("view-chat").hidden) return;
  const top = document.documentElement.scrollHeight;
  if (smooth) window.scrollTo({ top, behavior: "smooth" });
  else window.scrollTo(0, top);
}
// Only follow the stream while the reader is already near the bottom.
function nearBottom() {
  return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
}

/* ---------- images ---------- */
function loadBitmap(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
    img.src = url;
  });
}
function scaleTo(img, maxPx, quality) {
  const r = Math.min(1, maxPx / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * r));
  c.height = Math.max(1, Math.round(img.height * r));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}
async function addFiles(files) {
  const list = Array.from(files).filter(f => f.type.startsWith("image/"));
  if (!list.length) { if (files.length) toast("Only image files are supported."); return; }
  for (const f of list) {
    if (pending.length >= MAX_IMAGES) { toast("Maximum " + MAX_IMAGES + " images per message."); break; }
    try {
      const img = await loadBitmap(f);
      pending.push({ full: scaleTo(img, MAX_FULL_PX, 0.85), thumb: scaleTo(img, MAX_THUMB_PX, 0.7) });
    } catch { toast("Couldn't read \"" + f.name + "\". Try a JPG or PNG."); }
  }
  renderPreviews();
}
function renderPreviews() {
  previewsEl.innerHTML = "";
  pending.forEach((p, i) => {
    const d = document.createElement("div"); d.className = "preview";
    const im = document.createElement("img"); im.src = p.thumb; im.alt = "attachment";
    const b = document.createElement("button"); b.textContent = "×"; b.title = "Remove";
    b.onclick = () => { pending.splice(i, 1); renderPreviews(); };
    d.append(im, b); previewsEl.appendChild(d);
  });
}
fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });
input.addEventListener("paste", e => {
  const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith("image/"));
  if (files.length) { e.preventDefault(); addFiles(files); }
});
// Count enter/leave so the highlight doesn't flicker over child elements.
let dragDepth = 0;
document.addEventListener("dragenter", e => { e.preventDefault(); dragDepth++; inputbox.classList.add("drag"); });
document.addEventListener("dragover", e => e.preventDefault());
document.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) inputbox.classList.remove("drag"); });
document.addEventListener("drop", e => {
  e.preventDefault(); dragDepth = 0; inputbox.classList.remove("drag");
  if (!$("view-chat").hidden && e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});

/* ---------- rendering messages ---------- */
function buildMessage(msg) {
  const box = document.createElement("div");
  const isBot = msg.role !== "user";
  box.className = "message " + (isBot ? "bot tilt" : "user");

  if (isBot) {
    const label = document.createElement("div");
    label.className = "bot-label"; label.textContent = "FlashMind";
    box.appendChild(label);
  } else if (msg.images && msg.images.length) {
    const wrap = document.createElement("div"); wrap.className = "msg-images";
    msg.images.forEach(src => {
      const im = document.createElement("img"); im.src = src; im.alt = "attached image";
      im.onclick = () => openLightbox(src); wrap.appendChild(im);
    });
    box.appendChild(wrap);
  }

  const content = document.createElement("div");
  if (isBot) { content.className = "md"; content.innerHTML = md(msg.content); }
  else content.textContent = msg.content;
  box.appendChild(content);
  box._content = content;
  return box;
}
function addActions(box, msg) {
  const text = msg.content;
  const src = sourceList(msg.sources); if (src) box.appendChild(src);
  const bar = document.createElement("div"); bar.className = "actions";
  const add = (label, fn, cls) => {
    const b = document.createElement("button"); b.textContent = label; b.onclick = fn;
    if (cls) b.className = cls;
    bar.appendChild(b);
  };
  add("Copy", () => copyText(text));
  add("↻ Regenerate", regenerate, "regen");
  add("🔊 Listen", () => speak(text));
  add("⏹", stopSpeaking);
  add("🧠 Remember", () => remember(text));
  add("📊 Save report", () => saveReport(text.split("\n")[0].replace(/[#*]/g, "").slice(0, 60) || "Chat answer",
    reportMarkdown("FlashMind answer", text, msg.sources)));
  box.appendChild(bar);
}
function refreshRegenButtons() {
  chat.querySelectorAll(".actions .regen").forEach(b => b.style.display = "none");
  const last = chat.querySelector(".bot:last-child .actions .regen");
  if (last) last.style.display = "";
}
function renderAll() {
  chat.innerHTML = "";
  conversation.forEach(m => {
    const box = buildMessage(m);
    if (m.role !== "user") addActions(box, m);
    chat.appendChild(box);
  });
  refreshRegenButtons(); updateWelcome(); scrollDown();
}

/* ---------- sessions ---------- */
function saveCurrentSession() {
  if (!conversation.length) return;
  if (!currentSessionId) currentSessionId = String(Date.now());
  const first = conversation.find(m => m.role === "user");
  const title = (first && (first.content || (first.images ? "Image chat" : ""))).slice(0, 45) || "New Conversation";
  const session = { id: currentSessionId, title, messages: conversation, updatedAt: Date.now() };
  const i = savedSessions.findIndex(s => s.id === currentSessionId);
  if (i >= 0) savedSessions[i] = session; else savedSessions.unshift(session);
  savedSessions.sort((a, b) => b.updatedAt - a.updatedAt);
  savedSessions = savedSessions.slice(0, 30);
  persistSessions(); renderHistory();
}
function renderHistory() {
  historyList.innerHTML = "";
  if (!savedSessions.length) { historyList.textContent = "No saved conversations yet."; return; }
  savedSessions.forEach(s => {
    const b = document.createElement("button");
    b.className = "history-item" + (s.id === currentSessionId ? " active" : "");
    b.textContent = s.title || "Conversation";
    b.onclick = () => loadSession(s.id);
    historyList.appendChild(b);
  });
}
function loadSession(id) {
  if (isSending) return;
  const s = savedSessions.find(x => x.id === id); if (!s) return;
  currentSessionId = s.id;
  conversation = (s.messages || []).map(m => ({ role: m.role, content: m.content, images: m.images, sources: m.sources }));
  lastFull = [];
  renderAll(); closePanels(); renderHistory();
}
function updateWelcome() {
  const empty = conversation.length === 0;
  document.getElementById("welcome").classList.toggle("hidden", !empty);
  document.getElementById("suggestions").classList.toggle("hidden", !empty);
}
function togglePanel(id) {
  const el = document.getElementById(id), was = el.classList.contains("open");
  closePanels(); if (!was) el.classList.add("open");
  if (id === "historyPanel") renderHistory();
}
function closePanels() { document.querySelectorAll(".panel").forEach(p => p.classList.remove("open")); }
function clearChat() {
  if (isSending) return;
  saveCurrentSession();
  conversation = []; currentSessionId = null; pending = []; lastFull = [];
  renderPreviews(); input.value = ""; autoGrow(); renderAll(); closePanels(); renderHistory();
}
function clearAllHistory() {
  if (isSending || !confirm("Delete all saved conversations?")) return;
  savedSessions = []; persistSessions();
  conversation = []; currentSessionId = null; renderAll(); renderHistory(); closePanels();
}
function suggest(text) { input.value = text; sendMessage(); }

/* ---------- sending ---------- */
function setSending(on) {
  isSending = on;
  sendBtn.textContent = on ? "■" : "↑";
  sendBtn.title = on ? "Stop" : "Send";
  sendBtn.setAttribute("aria-label", sendBtn.title);
  if (on) setState("busy", "Thinking…"); else setState("idle");
  document.getElementById("attach").disabled = on;
}
function onSendClick() { stopSpeaking(); if (isSending) abortCtl && abortCtl.abort(); else sendMessage(); }

function buildPayload(fullImages) {
  return conversation.map((m, i) => {
    const o = { role: m.role, content: m.content };
    if (m.role === "user") {
      const isLast = i === conversation.length - 1;
      if (isLast && fullImages.length) o.images = fullImages;
      else if (m.images && m.images.length) o.imageCount = m.images.length;
    }
    return o;
  });
}

async function sendMessage() {
  if (isSending) return;
  const text = input.value.trim();
  if (!text && !pending.length) return;

  const thumbs = pending.map(p => p.thumb);
  lastFull = pending.map(p => p.full);
  const msg = { role: "user", content: text, images: thumbs.length ? thumbs : undefined };
  conversation.push(msg);
  pending = []; renderPreviews();
  input.value = ""; autoGrow(); closePanels();
  updateWelcome();
  const userBox = buildMessage(msg); userBox.classList.add("enter"); chat.appendChild(userBox); scrollDown(true);
  saveCurrentSession();
  await streamReply();
}

async function regenerate() {
  if (isSending) return;
  if (conversation.length && conversation[conversation.length - 1].role === "assistant") conversation.pop();
  if (!conversation.length || conversation[conversation.length - 1].role !== "user") return;
  renderAll();
  const last = conversation[conversation.length - 1];
  if (!lastFull.length && last.images) lastFull = last.images; // fall back to saved thumbnails
  await streamReply();
}

async function streamReply() {
  setSending(true);
  abortCtl = new AbortController();

  const botMsg = { role: "assistant", content: "" };
  const box = buildMessage(botMsg);
  box.classList.add("enter");
  box._content.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';
  chat.appendChild(box); scrollDown(true);

  // Smooth typewriter: text arrives in bursts, but is revealed evenly,
  // speeding up if it falls behind.
  let acc = "", shown = 0, rafId = 0, drainResolve = null;
  const tick = () => {
    rafId = 0;
    if (shown < acc.length) {
      if (shown === 0) box._content.classList.add("fresh");
      const lag = acc.length - shown;
      shown = Math.min(acc.length, shown + Math.max(2, Math.ceil(lag / 10)));
      const c = acc.charCodeAt(shown - 1);
      if (c >= 0xD800 && c <= 0xDBFF && shown < acc.length) shown++; // don't split emoji
      box._content.innerHTML = md(acc.slice(0, shown));
      if (nearBottom()) scrollDown(false);
    }
    if (shown < acc.length) rafId = requestAnimationFrame(tick);
    else if (drainResolve) { drainResolve(); drainResolve = null; }
  };
  const kick = () => { if (!rafId) rafId = requestAnimationFrame(tick); };
  const drain = () => new Promise(r => { if (shown >= acc.length) return r(); drainResolve = r; kick(); });

  try {
    const context = [], sources = [];
    const question = [...conversation].reverse().find((m) => m.role === "user")?.content || "";
    if (toggles.useDocs && question) {
      const hits = await retrieve(question, null, 5);
      if (hits.length) { const c = toContext(hits); context.push(...c); sources.push(...c); }
      else if (!(await docs.all()).length) toast("Add a file in Docs first.");
      else toast("No matching passage found in your documents.");
    }
    if (toggles.useMemory && question) {
      const used = relevantMemories(question).map((m) => ({ label: "saved memory", text: m.text }));
      context.push(...used); sources.push(...used);
    }
    await streamChat({
      messages: buildPayload(lastFull),
      context,
      tone: toneEl.value,
      mode: modeEl.value,
      persona,
      custom: customEl.value
    }, (text) => { acc = text; kick(); }, abortCtl.signal);
    botMsg.sources = sources.length ? sources : undefined;
    await drain();
    botMsg.content = acc;
    conversation.push(botMsg);
    addActions(box, botMsg); refreshRegenButtons();
    scrollDown(true);
    if (toggles.voiceMode) speak(acc, () => { if (toggles.voiceMode && !isSending && !$("view-chat").hidden) startMic(); });
  } catch (error) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (error.name === "AbortError") {
      const partial = acc.slice(0, shown);
      if (partial.trim()) {
        box._content.innerHTML = md(partial);
        botMsg.content = partial; conversation.push(botMsg);
        addActions(box, botMsg); refreshRegenButtons();
      } else box.remove();
    } else {
      box._content.textContent = "\u26a0\ufe0f " + error.message;
      console.error("FlashMind error:", error);
      const retry = document.createElement("button"); retry.textContent = "Try again";
      retry.className = "mode-chip"; retry.onclick = regenerate; box.appendChild(retry);
    }
  } finally {
    setSending(false); abortCtl = null;
    saveCurrentSession(); input.focus();
  }
}

/* ---------- input behaviour ---------- */
function autoGrow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 160) + "px"; }
input.addEventListener("input", autoGrow);
input.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
});

/* ---------- spatial depth: parallax + tilt (mouse only) ---------- */
(function () {
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!fine || calm) return;
  const root = document.documentElement;
  let raf = 0, px = 0, py = 0;
  document.addEventListener("pointermove", e => {
    px = e.clientX / innerWidth * 2 - 1;
    py = e.clientY / innerHeight * 2 - 1;
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      root.style.setProperty("--px", px.toFixed(3));
      root.style.setProperty("--py", py.toFixed(3));
    });
    const el = e.target.closest && e.target.closest(".tilt");
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const max = el.classList.contains("bot") ? 2.5 : 8;
    el.style.setProperty("--rx", ((0.5 - y) * max).toFixed(2) + "deg");
    el.style.setProperty("--ry", ((x - 0.5) * max).toFixed(2) + "deg");
    el.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
    el.style.setProperty("--my", (y * 100).toFixed(1) + "%");
  }, { passive: true });
  document.addEventListener("pointerout", e => {
    const el = e.target.closest && e.target.closest(".tilt");
    if (el && !el.contains(e.relatedTarget)) {
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
    }
  });
})();


/* ---------- wiring ---------- */
function startMic() {
  const before = input.value ? input.value.trim() + " " : "";
  listen((t) => { input.value = before + t; autoGrow(); }, () => { if (toggles.voiceMode) sendMessage(); });
}
export function initChat() {
  $("historyBtn").onclick = () => togglePanel("historyPanel");
  $("newChatBtn").onclick = clearChat;
  $("clearHistoryBtn").onclick = clearAllHistory;
  $("exportChatBtn").onclick = () => {
    if (!conversation.length) return toast("This chat is empty.");
    download("flashmind-chat.md", conversation.map((m) => `### ${m.role === "user" ? "You" : "FlashMind"}\n\n${m.content}`).join("\n\n"));
  };
  $("attach").onclick = () => fileInput.click();
  $("send").onclick = onSendClick;
  $("mic").onclick = () => { stopSpeaking(); startMic(); };
  $("lightbox").onclick = (e) => e.currentTarget.classList.remove("open");
  document.querySelectorAll("[data-prompt]").forEach((b) => (b.onclick = () => suggest(b.dataset.prompt)));
  for (const key of Object.keys(toggles)) {
    const b = $(key);
    b.setAttribute("aria-pressed", String(toggles[key]));
    b.onclick = () => {
      toggles[key] = !toggles[key];
      b.setAttribute("aria-pressed", String(toggles[key]));
      localStorage.setItem("flashmind_toggles", JSON.stringify(toggles));
      if (key === "voiceMode" && !toggles[key]) stopSpeaking();
      if (key === "voiceMode" && toggles[key]) toast("Tap the mic and speak. Replies are read aloud.");
    };
  }
  loadSettings(); renderModes(); renderHistory(); updateWelcome();
}
