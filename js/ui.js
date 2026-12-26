import { $, el, toast, download } from "./util.js";
import { md } from "./markdown.js";
import { status } from "./api.js";
import { memories, reports } from "./store.js";

export function setState(state, text) {
  const ready = !status.offline && status.providers.length;
  if (state === "idle") {
    state = ready ? "ready" : "error";
    text = status.offline ? "Server not reachable" : ready ? "Ready" : "No AI key set up";
  }
  $("statusDot").dataset.state = state;
  $("statusText").textContent = text;
}

export function sourceList(sources) {
  if (!sources?.length) return null;
  return el("details", { class: "sources" }, el("summary", {}, `Sources (${sources.length})`),
    ...sources.map((s, i) => el("div", {},
      s.url ? el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, `[${i + 1}] ${s.label}`)
            : el("strong", {}, `[${i + 1}] ${s.label}`),
      el("p", {}, s.text || ""))));
}

export function answerCard(parent, allowed) {
  const body = el("div", { class: "md" }, "Thinking…");
  const card = el("div", { class: "card" }, body);
  parent.replaceChildren(card);
  return { card, body, show: (text) => (body.innerHTML = md(text, allowed)) };
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { toast("Couldn't copy."); }
}

export function saveReport(title, markdown) {
  if (reports.add({ title: title.slice(0, 120), markdown })) toast("Saved to Reports");
}

export function remember(text) {
  const t = prompt("Save this to memory? Edit it if you like.", text.slice(0, 500));
  if (t?.trim() && memories.add({ text: t.trim().slice(0, 500) })) toast("Remembered");
}

export function reportMarkdown(title, body, sources) {
  const src = sources?.length
    ? "\n\n## Sources\n\n" + sources.map((s, i) => (s.url ? `${i + 1}. [${s.label}](${s.url})` : `${i + 1}. ${s.label}`)).join("\n")
    : "";
  return `# ${title}\n\n${body}${src}\n`;
}

export function printPdf(markdown) {
  $("printArea").innerHTML = md(markdown);
  document.title = (markdown.match(/^#\s+(.*)/)?.[1] || "FlashMind report").slice(0, 80);
  window.print(); // on Android choose "Save as PDF"
  document.title = "FlashMind AI 2.0";
}

export function exportButtons(title, markdown) {
  const name = (title.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "report") + ".md";
  return el("div", { class: "row" },
    el("button", { type: "button", onclick: () => printPdf(markdown) }, "Save as PDF"),
    el("button", { type: "button", onclick: () => download(name, markdown) }, "Download Markdown"));
}
