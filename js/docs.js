import { $, el, toast } from "./util.js";
import { docs } from "./store.js";
import { addDocument, retrieve, toContext } from "./rag.js";
import { ask } from "./api.js";
import { answerCard, sourceList } from "./ui.js";

export async function renderDocs() {
  let all = [];
  try { all = await docs.all(); } catch (e) { toast(e.message); }
  $("docList").replaceChildren(...(all.length ? all.sort((a, b) => b.createdAt - a.createdAt).map((d) =>
    el("div", { class: "card item" },
      el("span", {}, `📄 ${d.name} · ${d.chunks.length} passage${d.chunks.length === 1 ? "" : "s"} · ${d.model ? "meaning + keyword search" : "keyword search"}`),
      el("button", { class: "danger", onclick: async () => {
        if (!confirm(`Delete ${d.name}?`)) return;
        await docs.remove(d.id); renderDocs();
      } }, "Delete"))) : [el("p", { class: "muted" }, "No documents yet.")]));
}

export function initDocs() {
  $("docInput").onchange = async (e) => {
    const input = e.target, files = [...input.files], messages = [];
    input.disabled = true;
    for (const f of files) {
      try {
        const { warning } = await addDocument(f, (m) => ($("docProgress").textContent = `${f.name}: ${m}`));
        messages.push(`Added ${f.name}. ${warning}`);
      } catch (err) { messages.push(`${f.name}: ${err.message}`); }
      await renderDocs();
    }
    $("docProgress").textContent = messages.join(" ");
    input.value = ""; input.disabled = false;
  };
  $("docAsk").onsubmit = async (e) => {
    e.preventDefault();
    const q = $("docQuestion").value.trim(), btn = e.target.querySelector("button");
    if (!q) return;
    btn.disabled = true;
    const out = answerCard($("docAnswer"));
    try {
      const hits = await retrieve(q, null, 5);
      if (!hits.length) return out.show("No matching passage found in your documents. Add a file or try different words.");
      const context = toContext(hits);
      out.show(await ask(q + "\n\nAnswer only from the reference material and cite it as [n].", context, out.show));
      out.card.append(sourceList(context));
    } catch (err) { out.show("⚠️ " + err.message); }
    finally { btn.disabled = false; }
  };
}
