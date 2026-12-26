// FlashMind AI - /api/image (FLUX.1 schnell on Cloudflare Workers AI free allowance)
// Env: CF_ACCOUNT_ID, CF_API_TOKEN and IMAGE_PASSWORD (all required).
const MODEL = "@cf/black-forest-labs/flux-1-schnell";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const account = (process.env.CF_ACCOUNT_ID || "").trim();
  const token = (process.env.CF_API_TOKEN || "").trim();
  const password = process.env.IMAGE_PASSWORD;
  if (!account || !token || !password) return res.status(500).json({ error: "Image generation is not set up yet." });

  const { prompt, pass } = req.body || {};
  if (pass !== password) return res.status(401).json({ error: "Wrong password." });
  if (typeof prompt !== "string" || !prompt.trim()) return res.status(400).json({ error: "Write a prompt first." });

  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: prompt.trim().slice(0, 2000), steps: 4 }),
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: data?.errors?.[0]?.message || "Image service error." });
    const image = data?.result?.image;
    if (!image) return res.status(502).json({ error: "No image returned. Try another prompt." });
    return res.status(200).json({ image: `data:image/jpeg;base64,${image}` });
  } catch {
    return res.status(502).json({ error: "Could not reach the image service." });
  }
}
