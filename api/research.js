import { search, searchProvider } from "../lib/search.js";
import { guard, readBody } from "../lib/http.js";

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const query = String(readBody(req).query || "").trim();
  if (!query || query.length > 300) return res.status(400).json({ error: "Enter a question of up to 300 characters." });
  try {
    return res.status(200).json({ provider: searchProvider(), results: await search(query) });
  } catch (e) {
    return res.status(502).json({ error: e.message?.startsWith("Search failed") ? e.message : "Could not reach the search service." });
  }
}
