import { readJSON } from "./util.js";

export let status = { providers: [], embeddings: false, search: "wikipedia", accessCodeRequired: false, offline: true };

export const prefs = () => ({ provider: "", model: "", accessCode: "", ...readJSON("flashmind_prefs", {}) });

export async function loadStatus() {
  try {
    const r = await fetch("/api/status");
    if (!r.ok) throw new Error();
    status = { ...(await r.json()), offline: false };
  } catch { status = { ...status, offline: true }; }
  return status;
}

async function post(path, body, signal) {
  const headers = { "Content-Type": "application/json" };
  const code = prefs().accessCode;
  if (code) headers["x-access-code"] = encodeURIComponent(code) === code ? code : "";
  const r = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), signal });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error || "Server error: " + r.status);
  }
  return r;
}

export const json = async (path, body, signal) => (await post(path, body, signal)).json();

/** Stream a chat reply. Calls onText with the full text so far. */
export async function streamChat(body, onText, signal) {
  const { provider, model } = prefs();
  const r = await post("/api/chat", { provider, model, ...body }, signal);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let acc = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    acc += dec.decode(value, { stream: true });
    onText?.(acc);
  }
  acc += dec.decode();
  if (!acc.trim()) throw new Error("AI returned an empty response.");
  return acc;
}

export const ask = (prompt, context, onText, signal, extra = {}) =>
  streamChat({ messages: [{ role: "user", content: prompt }], context, ...extra }, onText, signal);
