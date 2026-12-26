// Pure retrieval logic (no browser APIs) so it can be unit tested.

export function chunkText(text, size = 1200, overlap = 200) {
  const clean = String(text).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const out = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(i + size, clean.length);
    if (end < clean.length) {
      const cut = Math.max(clean.lastIndexOf("\n", end), clean.lastIndexOf(". ", end), clean.lastIndexOf("। ", end));
      if (cut > i + size / 2) end = cut + 1;
    }
    out.push(clean.slice(i, end).trim());
    if (end >= clean.length) break;
    i = end - overlap;
  }
  return out.filter(Boolean);
}

const STOP = new Set("a an the is are was were be of to in on for and or it this that with as at by from what which who how why when does do about me my i you your please tell explain".split(" "));

// \p{M} keeps Marathi and Hindi vowel signs attached to their words.
export const tokens = (s) =>
  (String(s).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [])
    .filter((w) => !STOP.has(w))
    .map((w) => (/^[a-z]{4,}s$/.test(w) ? w.slice(0, -1) : w));

export function bm25(query, texts) {
  const docs = texts.map(tokens);
  const avg = docs.reduce((n, d) => n + d.length, 0) / (docs.length || 1);
  const q = [...new Set(tokens(query))];
  const idf = q.map((w) => {
    const n = docs.filter((d) => d.includes(w)).length;
    return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
  });
  return docs.map((d) => q.reduce((score, w, i) => {
    const f = d.filter((x) => x === w).length;
    return score + (f ? (idf[i] * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.length / (avg || 1))) : 0);
  }, 0));
}

export function cosine(a, b) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return d / (Math.sqrt(x * y) || 1);
}

/** chunks: [{text, vector?}]. Merges keyword and (optional) meaning-based rankings. */
export function rank(query, chunks, queryVector, k = 5) {
  if (!chunks.length) return [];
  const kw = bm25(query, chunks.map((c) => c.text));
  const fused = new Array(chunks.length).fill(0);
  const add = (scores, keep) => {
    scores.map((s, i) => [s, i]).filter(([s]) => keep(s)).sort((a, b) => b[0] - a[0])
      .forEach(([, i], pos) => (fused[i] += 1 / (60 + pos)));
  };
  add(kw, (s) => s > 0);
  if (queryVector) add(chunks.map((c) => (c.vector ? cosine(queryVector, c.vector) : -1)), (s) => s > 0.3);
  return fused.map((s, i) => ({ ...chunks[i], score: s })).filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, k);
}

/** Safe arithmetic (no eval). */
export function calculate(expr) {
  const s = String(expr).replace(/\s+/g, "");
  if (!s || s.length > 200 || !/^[\d.+\-*/%^()]+$/.test(s)) throw new Error("Only numbers and + - * / % ^ ( ) are allowed.");
  let i = 0;
  const peek = () => s[i];
  function sum() { let v = product(); while (peek() === "+" || peek() === "-") v = s[i++] === "+" ? v + product() : v - product(); return v; }
  function product() {
    let v = unary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const o = s[i++], r = unary();
      v = o === "*" ? v * r : o === "/" ? v / r : v % r;
    }
    return v;
  }
  function unary() { if (peek() === "-") { i++; return -unary(); } if (peek() === "+") { i++; return unary(); } return power(); }
  function power() { const b = atom(); if (peek() === "^") { i++; return b ** unary(); } return b; }
  function atom() {
    if (peek() === "(") { i++; const v = sum(); if (s[i++] !== ")") throw new Error("Missing )"); return v; }
    const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
    if (!m) throw new Error("Invalid expression.");
    i += m[0].length;
    return Number(m[0]);
  }
  const v = sum();
  if (i !== s.length || !Number.isFinite(v)) throw new Error("Invalid expression.");
  return v;
}

/** Parse a model's quiz JSON and keep only well-formed questions. */
export function parseQuiz(text) {
  const start = text.indexOf("["), end = text.lastIndexOf("]");
  if (start < 0 || end < start) return [];
  let data;
  try { data = JSON.parse(text.slice(start, end + 1)); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return data.filter((q) => q && typeof q.question === "string" && Array.isArray(q.options) &&
    q.options.length >= 2 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
}
