import { $, toast } from "./util.js";
import { setState } from "./ui.js";

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let active = null;

const ERRORS = {
  "not-allowed": "Microphone permission is blocked. Tap the lock icon in the address bar and allow the microphone.",
  "service-not-allowed": "This browser does not allow speech recognition. Try Chrome.",
  "no-speech": "I didn't hear anything. Tap the mic and try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
  "language-not-supported": "This language is not supported for voice input on your device.",
};

export const lang = () => $("voiceLang").value;

export function listen(onText, onDone) {
  if (active) { active.stop(); return; }
  if (!Recognition) { toast("Voice input is not supported in this browser. Try Chrome on Android."); return; }
  const r = new Recognition();
  r.lang = lang(); r.interimResults = true;
  let text = "", failed = false;
  r.onresult = (e) => { text = Array.from(e.results, (x) => x[0].transcript).join(""); onText(text); };
  r.onerror = (e) => { failed = true; if (e.error !== "aborted") toast(ERRORS[e.error] || "Voice input failed: " + e.error); };
  r.onend = () => {
    active = null; $("mic").setAttribute("aria-pressed", "false"); setState("idle");
    if (!failed && text.trim()) onDone?.(text.trim());
  };
  active = r;
  $("mic").setAttribute("aria-pressed", "true");
  setState("listening", "Listening…");
  try { r.start(); } catch { r.onend(); toast("Could not start the microphone."); }
}

export function speak(markdown, onEnd) {
  if (!window.speechSynthesis) { toast("This browser cannot read text aloud."); return; }
  speechSynthesis.cancel();
  const text = markdown.replace(/```[\s\S]*?```/g, " Code block. ").replace(/https?:\/\/\S+/g, "").replace(/[*#`|_>\[\]]/g, "");
  // Android stops long utterances, so speak sentence-sized pieces.
  const parts = text.match(/[^.!?।\n]{1,220}[.!?।\n]?/g) || [];
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = lang();
    if (i === parts.length - 1) u.onend = () => { setState("idle"); onEnd?.(); };
    speechSynthesis.speak(u);
  });
  if (parts.length) setState("busy", "Speaking…");
}

export const stopSpeaking = () => window.speechSynthesis?.cancel();
