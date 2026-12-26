import { docs, memories } from "./store.js";
import { json, status } from "./api.js";
import { chunkText, rank } from "./rank.js";
import { uid } from "./util.js";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_CHUNKS = 400;
// Pinned version of Mozilla's PDF reader, loaded only when a PDF is added.
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/";

async function pdfPages(file, onProgress) {
  let lib;
  try { lib = await import(PDFJS + "pdf.min.mjs"); }
  catch { throw new Error("Could not load the PDF reader. Check your internet connection."); }
  lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
  const task = lib.getDocument({ data: await file.arrayBuffer() });
  const pdf = await task.promise;
  const pages = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 200); i++) {
    onProgress(`Reading page ${i} of ${pdf.numPages}…`);
    const c = await (await pdf.getPage(i)).getTextContent();
    pages.push(c.items.map((x) => x.str + (x.hasEOL ? "\n" : "")).join(""));
  }
  const total = pdf.numPages;
  await task.destroy();
  return { pages, truncated: total > 200 };
}

export async function addDocument(file, onProgress = () => {}) {
  const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  if (!isPdf && !/\.(txt|md|csv)$/i.test(file.name)) throw new Error("Only PDF, TXT, MD and CSV files are supported.");
  if (file.size > MAX_FILE_BYTES) throw new Error("File is larger than 8 MB.");
  const { pages, truncated } = isPdf ? await pdfPages(file, onProgress) : { pages: [await file.text()], truncated: false };
  let chunks = pages.flatMap((text, i) => chunkText(text).map((t) => ({ text: t, page: isPdf ? i + 1 : null })));
  if (!chunks.length) throw new Error("No text found. Scanned (photo) PDFs are not supported.");
  const cut = truncated || chunks.length > MAX_CHUNKS;
  chunks = chunks.slice(0, MAX_CHUNKS);

  let model = null, warning = cut ? "Large file: only the first part was indexed." : "";
  if (status.embeddings) {
    try {
      for (let i = 0; i < chunks.length; i += 32) {
        onProgress(`Creating embeddings ${Math.min(i + 32, chunks.length)} of ${chunks.length}…`);
        const r = await json("/api/embed", { texts: chunks.slice(i, i + 32).map((c) => c.text) });
        model = r.model;
        r.vectors.forEach((v, j) => (chunks[i + j].vector = v));
      }
    } catch (e) {
      model = null;
      chunks.forEach((c) => delete c.vector);
      warning += " Embeddings failed, so keyword search will be used. " + e.message;
    }
  }
  const doc = { id: uid(), name: file.name.slice(0, 120), createdAt: Date.now(), model, chunks };
  await docs.put(doc);
  return { doc, warning: warning.trim() };
}

/** Best passages for a question, optionally limited to one document. */
export async function retrieve(query, docId, k = 5) {
  const all = (await docs.all()).filter((d) => !docId || d.id === docId);
  const chunks = all.flatMap((d) => d.chunks.map((c) => ({ ...c, name: d.name, model: d.model })));
  let vector = null;
  if (status.embeddings && chunks.some((c) => c.vector)) {
    try {
      const r = await json("/api/embed", { texts: [query.slice(0, 4000)] });
      vector = r.vectors[0];
      chunks.forEach((c) => { if (c.model !== r.model) c.vector = undefined; });
    } catch { /* keyword search still works */ }
  }
  return rank(query, chunks, vector, k);
}

export const toContext = (hits) =>
  hits.map((h) => ({ label: h.name + (h.page ? `, page ${h.page}` : ""), text: h.text }));

export const relevantMemories = (query, k = 3) =>
  rank(query, memories.all().map((m) => ({ text: m.text })), null, k);
