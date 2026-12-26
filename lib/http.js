import { timingSafeEqual, createHash } from "node:crypto";

const hits = new Map(); // best effort: each serverless instance keeps its own counter

function limited(ip, max) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > max;
}

const digest = (s) => createHash("sha256").update(String(s)).digest();

/** Method, origin, access-code and rate-limit checks shared by every POST route. */
export function guard(req, res) {
  const fail = (code, error) => { res.status(code).json({ error }); return false; };
  if (req.method !== "POST") return fail(405, "Method not allowed");
  const { origin, host } = req.headers || {};
  if (origin) {
    let sameHost = false;
    try { sameHost = new URL(origin).host === host; } catch {}
    if (!sameHost) return fail(403, "Cross-site requests are not allowed.");
  }
  const ip = String(req.headers?.["x-real-ip"] || req.headers?.["x-forwarded-for"] || "local").split(",")[0].trim();
  if (limited(ip, Number(process.env.RATE_LIMIT_PER_MINUTE) || 30))
    return fail(429, "Too many requests. Please wait a minute.");
  const code = (process.env.APP_ACCESS_CODE || "").trim();
  if (code && !timingSafeEqual(digest(req.headers?.["x-access-code"] || ""), digest(code)))
    return fail(401, "Access code required. Enter it in Settings.");
  return true;
}

export function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try { return JSON.parse(req.body || "{}") || {}; } catch { return {}; }
}
