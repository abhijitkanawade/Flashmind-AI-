import { getProviders } from "../lib/providers.js";
import { guard, readBody } from "../lib/http.js";

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const p = getProviders().find((x) => x.embed);
  if (!p) return res.status(503).json({ error: "No embedding provider configured (add GEMINI_API_KEY)." });
  const { texts } = readBody(req);
  if (!Array.isArray(texts) || !texts.length || texts.length > 32 ||
      texts.some((t) => typeof t !== "string" || !t.trim() || t.length > 4000))
    return res.status(400).json({ error: "Send 1 to 32 text chunks of up to 4000 characters." });
  try {
    const r = await fetch(`${p.base}/embeddings`, {
      method: "POST",
      headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: p.embed, input: texts }),
    });
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({ error: `Embedding service error (${r.status}).` });
    const j = await r.json();
    const vectors = (j.data || []).map((d) => d.embedding);
    if (vectors.length !== texts.length) return res.status(502).json({ error: "Embedding service returned too few results." });
    return res.status(200).json({ model: `${p.id}:${p.embed}`, vectors });
  } catch {
    return res.status(502).json({ error: "Could not reach the embedding service." });
  }
}
