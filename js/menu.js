// Turns the old navigation into a side drawer and removes the extra chat modes.
const $ = (id) => document.getElementById(id);
const nav = document.querySelector(".nav");
const header = document.querySelector("header");
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const setOpen = (open) => document.body.classList.toggle("drawer", open);

// Reset hidden modes so none of them stays switched on.
$("modes").firstElementChild?.click();
["useDocs", "useMemory", "voiceMode"].forEach((id) => { if ($(id).getAttribute("aria-pressed") === "true") $(id).click(); });

const menuBtn = make("button", "round", "\u2630");
menuBtn.setAttribute("aria-label", "Open menu");
menuBtn.onclick = () => setOpen(true);
header.prepend(menuBtn);

const shade = make("div", "shade", "");
shade.onclick = () => setOpen(false);
document.body.append(shade);

for (const [view, icon, label] of [["docs", "\ud83d\udcda", "Library"], ["study", "\ud83c\udf93", "Study"], ["research", "\ud83d\udd0e", "Research"], ["settings", "\ud83c\udf9b\ufe0f", "Customize"]]) {
  const b = nav.querySelector(`[data-view="${view}"]`);
  b.replaceChildren(make("span", "", icon), label);
  b.addEventListener("click", () => setOpen(false));
}

const history = $("historyList");
history.addEventListener("click", (e) => { if (e.target.closest(".history-item")) { location.hash = "chat"; setOpen(false); } });

const newBtn = $("newChatBtn");
const fresh = make("button", "drawer-new", "\u270e Chat");
fresh.onclick = () => { newBtn.click(); location.hash = "chat"; setOpen(false); };
const theme = $("themeBtn");
theme.className = "round in-drawer";
const foot = make("div", "drawer-foot", "");
foot.append(fresh, theme);
nav.prepend(make("div", "drawer-title", "FlashMind"));
nav.append(history, foot);

newBtn.className = "round chat-only";
newBtn.textContent = "\u270e";
newBtn.setAttribute("aria-label", "New chat");

$("attach").textContent = "+";
$("prompt").placeholder = "Ask FlashMind";
[["\u270f\ufe0f", "Write or edit", "Help me write or edit something"], ["\ud83d\udcd8", "Explain a topic", "Help me understand a topic"]].forEach(([icon, label, prompt], i) => {
  const b = document.querySelectorAll(".suggestion")[i];
  b.classList.remove("tilt");
  b.dataset.prompt = prompt;
  b.replaceChildren(make("span", "", icon), label);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
