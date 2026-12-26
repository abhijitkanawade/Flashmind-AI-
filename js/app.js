import { $, el, toast, readJSON, writeJSON } from "./util.js";
import { loadStatus, status, prefs } from "./api.js";
import { setState } from "./ui.js";
import { docs } from "./store.js";
import { initChat } from "./chat.js";
import { initDocs, renderDocs } from "./docs.js";
import { initStudy, renderStudy } from "./study.js";
import { initResearch, renderResearch } from "./research.js";
import { initAgent, renderAgent } from "./agent.js";
import { initLibrary, renderMemory, renderReports } from "./library.js";

const VIEWS = { chat: null, docs: renderDocs, study: renderStudy, research: renderResearch, agent: renderAgent, memory: renderMemory, reports: renderReports, settings: null };
const nav = document.querySelector(".nav");

function show() {
  const name = Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : "chat";
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + name));
  document.querySelectorAll(".chat-only").forEach((b) => (b.hidden = name !== "chat"));
  nav.querySelectorAll("[data-view]").forEach((b) => b.toggleAttribute("aria-current", false));
  nav.querySelector(`[data-view="${name}"]`).setAttribute("aria-current", "page");
  nav.classList.remove("open"); $("moreBtn").setAttribute("aria-expanded", "false");
  VIEWS[name]?.();
  window.scrollTo(0, 0);
}

function fillModels() {
  const p = status.providers.find((x) => x.id === $("providerSel").value);
  $("modelSel").replaceChildren(...(p?.models || []).map((m) => el("option", { value: m }, m)));
  if (p?.models.includes(prefs().model)) $("modelSel").value = prefs().model;
}

function savePrefs() {
  writeJSON("flashmind_prefs", { provider: $("providerSel").value, model: $("modelSel").value, accessCode: $("accessCode").value.trim() });
}

async function init() {
  nav.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => (location.hash = b.dataset.view)));
  $("moreBtn").onclick = () => $("moreBtn").setAttribute("aria-expanded", String(nav.classList.toggle("open")));
  $("themeBtn").onclick = () => {
    const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("flashmind_theme", t); } catch {}
  };
  initChat(); initDocs(); initStudy(); initResearch(); initAgent(); initLibrary();
  addEventListener("hashchange", show);
  show();

  $("voiceLang").value = readJSON("flashmind_voice", "en-IN");
  $("voiceLang").onchange = () => writeJSON("flashmind_voice", $("voiceLang").value);
  $("accessCode").value = prefs().accessCode;

  await loadStatus();
  $("providerSel").replaceChildren(...status.providers.map((p) => el("option", { value: p.id }, p.name)));
  if (status.providers.some((p) => p.id === prefs().provider)) $("providerSel").value = prefs().provider;
  fillModels();
  $("providerSel").onchange = () => { fillModels(); savePrefs(); };
  $("modelSel").onchange = savePrefs;
  $("accessCode").onchange = savePrefs;
  $("accessField").hidden = !status.accessCodeRequired;

  const problem = status.offline ? "Can't reach the FlashMind server. Check your connection, then reload."
    : !status.providers.length ? "No AI key is set up, so AI features are off. Add GROQ_API_KEY or GEMINI_API_KEY in Vercel, then redeploy."
    : status.accessCodeRequired && !prefs().accessCode ? "This app needs an access code. Enter it in Settings." : "";
  $("banner").textContent = problem; $("banner").hidden = !problem;
  setState("idle");
  renderResearch();

  $("wipeBtn").onclick = async () => {
    if (!confirm("Delete all chats, documents, memories, reports and settings on this device?")) return;
    try {
      await docs.clear();
      Object.keys(localStorage).filter((k) => k.startsWith("flashmind_")).forEach((k) => localStorage.removeItem(k));
      location.reload();
    } catch (e) { toast(e.message); }
  };
}
init();
