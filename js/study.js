import { $, el, toast } from "./util.js";
import { docs } from "./store.js";
import { ask } from "./api.js";
import { retrieve } from "./rag.js";
import { parseQuiz } from "./rank.js";
import { answerCard, exportButtons, saveReport } from "./ui.js";

const TASKS = {
  summary: "Summarise the material with the key points.",
  explain: "Explain the difficult concepts simply, with everyday examples.",
  notes: "Create concise revision notes with headings, key terms and a short recap.",
  mcq: "Write 10 multiple-choice questions with four options each. Put the answer key with one-line explanations at the end.",
  quiz: 'Create 5 multiple-choice questions. Reply with ONLY a JSON array: [{"question":"","options":["","","",""],"answer":0,"explanation":""}] where answer is the index of the correct option.',
};
const LIMIT = 11500;

export async function renderStudy() {
  const sel = $("studySource"), current = sel.value;
  const all = await docs.all().catch(() => []);
  sel.replaceChildren(el("option", { value: "" }, "Text or topic typed below"), ...all.map((d) => el("option", { value: d.id }, d.name)));
  if (all.some((d) => d.id === current)) sel.value = current;
}

async function material() {
  const id = $("studySource").value, typed = $("studyText").value.trim();
  if (!id) {
    if (typed.length > LIMIT) toast("Long text: only the first part is used.");
    return { text: typed.slice(0, LIMIT), name: typed.slice(0, 50) };
  }
  const doc = (await docs.all()).find((d) => d.id === id);
  if (!doc) return { text: "", name: "" };
  // With a focus typed, use the matching passages; otherwise sample across the whole file.
  let parts = typed ? await retrieve(typed, id, 8) : [];
  if (!parts.length) {
    const step = Math.max(1, Math.ceil(doc.chunks.length / 9));
    parts = doc.chunks.filter((_, i) => i % step === 0);
    if (step > 1) toast("Large file: using samples from across it. Type a topic to focus.");
  }
  return { text: parts.map((p) => p.text).join("\n\n").slice(0, LIMIT), name: doc.name };
}

function showQuiz(questions) {
  let score = 0, done = 0;
  const result = el("p", { role: "status" });
  $("studyOutput").replaceChildren(...questions.map((q, i) => {
    const note = el("p", { class: "muted" });
    const buttons = q.options.map((o, j) => el("button", { type: "button", onclick: () => {
      buttons.forEach((b) => (b.disabled = true));
      buttons[q.answer].classList.add("right");
      if (j === q.answer) score++; else buttons[j].classList.add("wrong");
      note.textContent = (j === q.answer ? "Correct. " : "Not quite. ") + (q.explanation || "");
      if (++done === questions.length) result.textContent = `You scored ${score} out of ${questions.length}.`;
    } }, String(o)));
    return el("div", { class: "card quiz" }, el("strong", {}, `${i + 1}. ${q.question}`), ...buttons, note);
  }), result);
}

export function initStudy() {
  $("studyForm").onsubmit = (e) => e.preventDefault();
  document.querySelectorAll("[data-study]").forEach((b) => (b.onclick = async () => {
    const kind = b.dataset.study, all = [...document.querySelectorAll("[data-study]")];
    const { text, name } = await material();
    if (!text) return toast("Choose a document or type some text first.");
    all.forEach((x) => (x.disabled = true));
    const out = answerCard($("studyOutput"));
    try {
      const prompt = `${TASKS[kind]} Write in ${$("studyLang").value}. If only a topic is given, teach that topic.`;
      const context = [{ label: name || "study material", text }];
      const answer = await ask(prompt, context, kind === "quiz" ? null : out.show, undefined, { persona: "study" });
      if (kind === "quiz") {
        const questions = parseQuiz(answer);
        if (!questions.length) return out.show("The AI did not return a usable quiz. Please try again.");
        return showQuiz(questions);
      }
      out.show(answer);
      const title = `Study ${kind}: ${name}`;
      out.card.append(exportButtons(title, `# ${title}\n\n${answer}\n`),
        el("button", { type: "button", onclick: () => saveReport(title, `# ${title}\n\n${answer}\n`) }, "Save to Reports"));
    } catch (err) { out.show("⚠️ " + err.message); }
    finally { all.forEach((x) => (x.disabled = false)); }
  }));
}
