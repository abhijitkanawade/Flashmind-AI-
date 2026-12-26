import { $, el } from "./util.js";
import { json, prefs } from "./api.js";
import { memories, runs, reports } from "./store.js";
import { retrieve, relevantMemories } from "./rag.js";
import { calculate } from "./rank.js";
import { md } from "./markdown.js";
import { setState } from "./ui.js";

const NEEDS_APPROVAL = { web_search: "Search the web for", save_memory: "Save to memory", save_report: "Save a report" };
const MAX_STEPS = 6;
let ctl = null;

function log(...kids) {
  const card = el("div", { class: "card step" }, ...kids);
  $("agentLog").append(card);
  card.scrollIntoView({ block: "nearest" });
  return card;
}

function approve(name, args, signal) {
  return new Promise((resolve) => {
    const finish = (ok) => { card.querySelector(".row").remove(); card.append(ok ? "Approved" : "Denied"); signal.removeEventListener("abort", deny); resolve(ok); };
    const deny = () => finish(false);
    const card = log(el("strong", {}, `Approval needed: ${NEEDS_APPROVAL[name]}`), el("pre", {}, args.query || args.text || `${args.title}\n\n${args.markdown}`),
      el("div", { class: "row" }, el("button", { class: "primary", onclick: () => finish(true) }, "Approve"), el("button", { onclick: deny }, "Deny")));
    signal.addEventListener("abort", deny);
  });
}

async function runTool(name, args, signal) {
  switch (name) {
    case "search_documents": {
      const hits = await retrieve(String(args.query || ""), null, 4);
      return hits.length ? hits.map((h) => `From ${h.name}${h.page ? " p." + h.page : ""}:\n${h.text.slice(0, 1100)}`).join("\n\n") : "No matching passages.";
    }
    case "search_memories":
      return relevantMemories(String(args.query || ""), 5).map((m) => m.text).join("\n") || "No matching memories.";
    case "calculate": return String(calculate(args.expression));
    case "current_time": return new Date().toString();
    case "web_search": {
      const { results } = await json("/api/research", { query: String(args.query || "").slice(0, 300) }, signal);
      return results.slice(0, 4).map((r) => `${r.title}\n${r.url}\n${r.snippet.slice(0, 700)}`).join("\n\n") || "No results.";
    }
    case "save_memory":
      return memories.add({ text: String(args.text || "").slice(0, 500) }) ? "Saved." : "Saving failed.";
    case "save_report":
      return reports.add({ title: String(args.title || "Agent report").slice(0, 120), markdown: String(args.markdown || "") }) ? "Report saved." : "Saving failed.";
    default: throw new Error("Unknown tool.");
  }
}

async function run(task) {
  ctl = new AbortController();
  const { signal } = ctl;
  const messages = [{ role: "user", content: task }];
  const steps = [];
  let outcome = "Stopped.";
  $("agentLog").replaceChildren();
  $("agentRun").disabled = true; $("agentStop").disabled = false;
  setState("busy", "Agent working…");
  const { provider, model } = prefs();
  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      const { message } = await json("/api/agent", { provider, model, messages, final: step === MAX_STEPS }, signal);
      messages.push(message);
      const calls = message.tool_calls || [];
      if (!calls.length) {
        outcome = message.content || "The agent gave no answer.";
        log(el("strong", {}, "Result"), Object.assign(el("div", { class: "md" }), { innerHTML: md(outcome) }));
        break;
      }
      if (message.content) log(Object.assign(el("div", { class: "md" }), { innerHTML: md(message.content) }));
      for (const call of calls) {
        signal.throwIfAborted();
        const name = call.function.name;
        let result;
        try {
          const args = JSON.parse(call.function.arguments || "{}");
          if (NEEDS_APPROVAL[name] && !(await approve(name, args, signal))) result = "The user denied this action.";
          else { signal.throwIfAborted(); result = await runTool(name, args, signal); }
        } catch (e) {
          if (signal.aborted) throw e;
          result = "Tool failed: " + e.message;
        }
        steps.push(`${name}: ${result.slice(0, 160)}`);
        log(el("strong", {}, `Step ${steps.length}: ${name.replace(/_/g, " ")}`), el("pre", {}, result.slice(0, 700)));
        messages.push({ role: "tool", tool_call_id: call.id, content: result.slice(0, 6000) });
      }
    }
  } catch (e) {
    outcome = signal.aborted ? "Stopped by you." : "Error: " + e.message;
    log(el("strong", { role: "alert" }, "⚠️ " + outcome));
  }
  runs.add({ task, steps, outcome: outcome.slice(0, 3000) });
  ctl = null; $("agentRun").disabled = false; $("agentStop").disabled = true;
  setState("idle"); renderAgent();
}

export function renderAgent() {
  const all = runs.all();
  $("runList").replaceChildren(...(all.length ? all.map((r) =>
    el("details", { class: "card" }, el("summary", {}, `${new Date(r.createdAt).toLocaleString()} · ${r.task.slice(0, 60)}`),
      el("p", { class: "muted" }, r.steps.join(" | ") || "No tools used"),
      Object.assign(el("div", { class: "md" }), { innerHTML: md(r.outcome) }))) : [el("p", { class: "muted" }, "No tasks yet.")]));
}

export function initAgent() {
  $("agentForm").onsubmit = (e) => { e.preventDefault(); const t = $("agentTask").value.trim(); if (t && !ctl) run(t); };
  $("agentStop").onclick = () => ctl?.abort();
}
