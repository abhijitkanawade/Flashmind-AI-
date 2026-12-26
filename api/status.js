import { getProviders } from "../lib/providers.js";
import { searchProvider } from "../lib/search.js";

// Public capability report. Never includes keys.
export default function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const providers = getProviders();
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    providers: providers.map((p) => ({ id: p.id, name: p.name, models: p.models, vision: !!p.vision })),
    embeddings: providers.some((p) => p.embed),
    search: searchProvider(),
    accessCodeRequired: !!(process.env.APP_ACCESS_CODE || "").trim(),
  });
}
