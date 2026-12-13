// The last map played, kept on the device (IndexedDB) so that loading the page again need not lay it out and paint it afresh: its layout,
// and the ground and scenery pictures as painted for one sharpness. One map only, replaced by the next. It is kept under the game's build,
// so a new version never shows an old version's artwork; the page and the map worker both use this.
const DB = "yunguard-map", STORE = "map", SLOT = "last";
export const BUILD = typeof __BUILD_ID__ === "undefined" ? null : __BUILD_ID__;

const open = () => new Promise((resolve, reject) => {
  const asked = indexedDB.open(DB, 1);
  asked.onupgradeneeded = () => asked.result.createObjectStore(STORE);
  asked.onsuccess = () => resolve(asked.result);
  asked.onerror = asked.onblocked = () => reject(asked.error || new Error("Map store unavailable"));
});
const run = async (mode, act) => {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), asked = act(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(asked.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error("Map store failed"));
    });
  } finally { db.close(); }
};
// The key: this build, this seed and these map options. Anything else is a different map.
export const mapKey = (seed, opts) => (BUILD ? JSON.stringify({ build: BUILD, seed, opts }) : null);
// The kept map, if it is the one asked for: { key, map, res, background: Blob, scenery: { image: Blob, ... } | null }
export async function savedMap(key) {
  if (!key || typeof indexedDB === "undefined") return null;
  try { const kept = await run("readonly", (store) => store.get(SLOT)); return kept && kept.key === key ? kept : null; }
  catch { return null; }
}
export async function keepMap(record) {
  if (!record.key || typeof indexedDB === "undefined") return;
  try { await run("readwrite", (store) => store.put(record, SLOT)); }
  catch (error) { console.warn("The map could not be kept for the next visit", error); }
}
