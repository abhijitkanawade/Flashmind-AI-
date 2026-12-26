// Search providers. Results always come from the provider's response, never from the model.
export function searchProvider() {
  const wanted = (process.env.SEARCH_PROVIDER || "").trim();
  if (wanted !== "wikipedia" && (process.env.TAVILY_API_KEY || "").trim()) return "tavily";
  return "wikipedia";
}

const strip = (s) =>
  String(s || "").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");

export async function search(query) {
  if (searchProvider() === "tavily") {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TAVILY_API_KEY.trim()}` },
      body: JSON.stringify({ query, max_results: 6, search_depth: "basic" }),
    });
    if (!r.ok) throw new Error(`Search failed (${r.status}).`);
    const j = await r.json();
    return (j.results || [])
      .filter((x) => /^https?:\/\//.test(x.url))
      .map((x) => ({ title: String(x.title || x.url), url: x.url, snippet: String(x.content || "").slice(0, 1500) }));
  }
  const url =
    "https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=5" +
    "&prop=extracts|info&exintro=1&explaintext=1&exlimit=5&inprop=url&gsrsearch=" + encodeURIComponent(query);
  const r = await fetch(url, { headers: { "User-Agent": "FlashMindAI/2.0 (student portfolio project)" } });
  if (!r.ok) throw new Error(`Search failed (${r.status}).`);
  const j = await r.json();
  return Object.values(j.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title, url: p.fullurl, snippet: strip(p.extract).slice(0, 1500) }));
}
