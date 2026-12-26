import { $, el } from "./util.js";
import { ask, json, status } from "./api.js";
import { answerCard, sourceList, exportButtons, saveReport, reportMarkdown } from "./ui.js";

export function renderResearch() {
  $("searchNote").textContent = status.search === "tavily"
    ? "Searching the web with Tavily. Links come from the search results only."
    : "Searching English Wikipedia only (no key needed). Add TAVILY_API_KEY for full web search.";
}

export function initResearch() {
  $("researchForm").onsubmit = async (e) => {
    e.preventDefault();
    const query = $("researchQuery").value.trim(), btn = e.target.querySelector("button");
    if (!query) return;
    btn.disabled = true;
    const box = $("researchOutput");
    box.replaceChildren(el("p", { class: "progress" }, "Searching…"));
    try {
      const { results } = await json("/api/research", { query });
      if (!results.length) return box.replaceChildren(el("p", {}, "No sources found. Try different words."));
      const sources = results.map((r) => ({ label: r.title, url: r.url, text: r.snippet }));
      const out = answerCard(box, new Set(results.map((r) => r.url)));
      out.card.append(sourceList(sources));
      const answer = await ask(
        `Research question: ${query}\n\nWrite a structured report using only the reference material: Summary, Key findings, Limitations. Cite every finding as [n]. Say what the sources do not cover.`,
        sources.map((s) => ({ label: s.label, text: s.text.slice(0, 1400) })), out.show);
      // Drop citation numbers that do not match a real source.
      const checked = answer.replace(/\[(\d+)\]/g, (m, n) => (n >= 1 && n <= sources.length ? m : ""));
      out.show(checked);
      const markdown = reportMarkdown(query, checked, sources);
      out.card.append(exportButtons(query, markdown), el("button", { type: "button", onclick: () => saveReport(query, markdown) }, "Save to Reports"));
    } catch (err) { box.append(el("p", { role: "alert" }, "⚠️ " + err.message)); }
    finally { btn.disabled = false; }
  };
}
