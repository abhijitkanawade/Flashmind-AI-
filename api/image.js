// FlashMind AI - /api/image (Gemini image generation)
// Env: GEMINI_API_KEY and IMAGE_PASSWORD (required). Optional: GEMINI_IMAGE_MODEL.
const MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-2.1";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = (process.env.GEMINI_API_KEY || "").trim();
  const password = process.env.IMAGE_PASSWORD;
  if (!key || !password) return res.status(500).json({ error: "Image generation is not set up yet." });

  const { prompt, pass } = req.body || {};
  if (pass !== password) return res.status(401).json({ error: "Wrong password." });
  if (typeof prompt !== "string" || !prompt.trim()) return res.status(400).json({ error: "Write a prompt first." });

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt.trim().slice(0, 2000) }] }] }),
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: data?.error?.message || "Gemini error." });
    const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
    if (!part) return res.status(502).json({ error: "No image returned. Try another prompt." });
    return res.status(200).json({ image: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` });
  } catch {
    return res.status(502).json({ error: "Could not reach Gemini." });
  }
}
