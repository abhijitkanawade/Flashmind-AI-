// All user data stays in this browser (IndexedDB for documents, localStorage for the rest).
import { readJSON, writeJSON, uid } from "./util.js";

let dbp;
function db() {
  return (dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open("flashmind", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("docs", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbp = null; reject(new Error("This browser blocked document storage.")); };
  }));
}
async function tx(mode, run) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction("docs", mode);
    const req = run(t.objectStore("docs"));
    t.oncomplete = () => resolve(req.result);
    t.onerror = t.onabort = () => reject(new Error("Could not save. Your device may be out of space."));
  });
}
export const docs = {
  all: () => tx("readonly", (s) => s.getAll()),
  put: (d) => tx("readwrite", (s) => s.put(d)),
  remove: (id) => tx("readwrite", (s) => s.delete(id)),
  clear: () => tx("readwrite", (s) => s.clear()),
};

function collection(key, max) {
  const all = () => { const v = readJSON(key, []); return Array.isArray(v) ? v : []; };
  return {
    all,
    add(item) {
      const full = { id: uid(), createdAt: Date.now(), ...item };
      return writeJSON(key, [full, ...all()].slice(0, max)) ? full : null;
    },
    remove: (id) => writeJSON(key, all().filter((x) => x.id !== id)),
    clear: () => writeJSON(key, []),
  };
}
export const memories = collection("flashmind_memories", 200);
export const reports = collection("flashmind_reports", 50);
export const runs = collection("flashmind_runs", 20);
