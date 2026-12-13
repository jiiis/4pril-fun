// Generation and static background rendering share a worker.
let worker = null, nextId = 0;
const pending = new Map();

// (keepAs: the key to keep the finished map under for the next visit, if it is to be kept: see map-cache.js)
export const requestMap = (seed, opts, res, keepAs = null) => request({ type: "map", seed, opts, res, keepAs });
// The ground is repainted as the view's sharpness changes, and a pinch can ask many times over. Only one such job runs in the worker at a
// time, and of those asked for meanwhile only the newest is kept: the others would be thrown away unseen when they came back.
let backgroundBusy = false, backgroundNext = null;
export const requestBackground = (map, res, keepAs = null) => new Promise((resolve, reject) => {
  const job = { map, res, keepAs, resolve, reject };
  if (!backgroundBusy) { runBackground(job); return; }
  backgroundNext?.reject(new Error("Superseded by a newer background request"));
  backgroundNext = job;
});
function runBackground(job) {
  backgroundBusy = true;
  request({ type: "background", map: job.map, res: job.res, keepAs: job.keepAs }).then(job.resolve, job.reject).finally(() => {
    backgroundBusy = false;
    const next = backgroundNext;
    backgroundNext = null;
    if (next) runBackground(next);
  });
}

function request(message) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL("./map-worker.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => {
        const request = pending.get(data.id);
        if (!request) { data.background?.close(); data.scenery?.image.close(); return; }
        pending.delete(data.id);
        if (data.error) request.reject(new Error(data.error));
        else request.resolve(data);
      };
      worker.onmessageerror = worker.onerror = () => {
        worker.terminate(); worker = null;
        for (const request of pending.values()) request.reject(new Error("Map worker failed to load or run"));
        pending.clear();
      };
    }
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    try { worker.postMessage({ id, ...message }); }
    catch (error) { pending.delete(id); reject(error); }
  });
}
