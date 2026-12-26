// Optional local/cloud preview that mimics Vercel: static files plus /api/*. Not used in production.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const PUBLIC = /^\/(index\.html|js\/[\w-]+\.js|css\/[\w-]+\.css)$/;

const HEADERS = JSON.parse(await readFile(join(root, "vercel.json"), "utf8")).headers[0].headers;

createServer(async (req, res) => {
  for (const h of HEADERS) res.setHeader(h.key, h.value);
  const path = new URL(req.url, "http://x").pathname;
  res.status = (c) => ((res.statusCode = c), res);
  res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
  try {
    if (/^\/api\/[a-z]+$/.test(path)) {
      let raw = "";
      for await (const c of req) { raw += c; if (raw.length > 4.5e6) return res.status(413).json({ error: "Too large" }); }
      req.body = raw;
      const mod = await import(join(root, path + ".js")).catch(() => null);
      if (!mod) return res.status(404).json({ error: "Not found" });
      return await mod.default(req, res);
    }
    const file = path === "/" ? "/index.html" : normalize(path).split(sep).join("/");
    if (!PUBLIC.test(file)) return res.status(404).end("Not found");
    res.setHeader("Content-Type", TYPES[extname(file)] + "; charset=utf-8");
    res.end(await readFile(join(root, file)));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: "Server error" });
    else res.end();
  }
}).listen(process.env.PORT || 3000, () => console.log("http://localhost:" + (process.env.PORT || 3000)));
