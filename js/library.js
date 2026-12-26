// Memory and Reports screens.
import { $, el } from "./util.js";
import { memories, reports } from "./store.js";
import { ask } from "./api.js";
import { answerCard, exportButtons, saveReport } from "./ui.js";

export function renderMemory() {
  const all = memories.all();
  $("memoryList").replaceChildren(...(all.length ? [
    ...all.map((m) => el("div", { class: "card item" }, el("span", {}, m.text),
      el("button", { class: "danger", onclick: () => { memories.remove(m.id); renderMemory(); } }, "Delete"))),
    el("button", { class: "link danger", onclick: () => { if (confirm("Delete all memories?")) { memories.clear(); renderMemory(); } } }, "Delete all memories"),
  ] : [el("p", { class: "muted" }, "Nothing saved yet.")]));
}

export function renderReports() {
  const all = reports.all();
  $("reportList").replaceChildren(...(all.length ? all.map((r) => {
    const card = el("details", { class: "card" }, el("summary", {}, r.title), exportButtons(r.title, r.markdown),
      el("button", { class: "danger", onclick: () => { if (confirm("Delete this report?")) { reports.remove(r.id); renderReports(); } } }, "Delete"));
    return card;
  }) : [el("p", { class: "muted" }, "No saved reports yet.")]));
}

export function initLibrary() {
  $("memoryForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("memoryText").value.trim();
    if (text && memories.add({ text })) { $("memoryText").value = ""; renderMemory(); }
  };
  $("reportForm").onsubmit = async (e) => {
    e.preventDefault();
    const topic = $("reportTopic").value.trim(), notes = $("reportNotes").value.trim();
    const btn = e.target.querySelector("button");
    if (!topic) return;
    btn.disabled = true;
    const out = answerCard($("reportDraft"));
    try {
      const body = await ask(
        `Write a structured report titled "${topic}" with: Executive summary, Background, Analysis, Conclusion. Do not invent sources, links or statistics.`,
        notes ? [{ label: "my notes", text: notes }] : [], out.show, undefined, { mode: "deep" });
      const markdown = `# ${topic}\n\n${body}\n`;
      out.show(body);
      out.card.append(exportButtons(topic, markdown), el("button", { type: "button", onclick: () => { saveReport(topic, markdown); renderReports(); } }, "Save to Reports"));
    } catch (err) { out.show("⚠️ " + err.message); }
    finally { btn.disabled = false; }
  };
}
