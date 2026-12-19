import { map, generateMap } from "./map.js";
import { setWorld } from "./config.js";
import { buildBackground, setGround } from "./render/background.js";
import { buildScenery } from "./render/scenery.js";
import { keepMap } from "./map-cache.js";

let canRender = typeof OffscreenCanvas !== "undefined";
function renderBackground(res) {
  if (!canRender) return null;
  try { return buildBackground(res).transferToImageBitmap(); }
  catch (error) {
    canRender = false;
    console.warn("Worker background rendering unavailable; using the page renderer", error);
    return null;
  }
}

// A picture as a file to keep (lossless), giving the picture up
const asFile = (bitmap) => { const c = new OffscreenCanvas(bitmap.width, bitmap.height); c.getContext("bitmaprenderer").transferFromImageBitmap(bitmap); return c.convertToBlob({ type: "image/png" }); };
// Keeps the map just made for the next visit, from copies of its pictures (the originals have gone to the page). It runs on after the answer
// has been sent: the page is not kept waiting for it.
async function keep(key, layout, res, groundCopy, scenery, sceneryCopy) {
  try {
    const background = await asFile(groundCopy);
    await keepMap({ key, map: layout, res, background, scenery: scenery && sceneryCopy ? { ...scenery, image: await asFile(sceneryCopy) } : null });
  } catch (error) { groundCopy.close?.(); sceneryCopy?.close?.(); console.warn("The map could not be kept for the next visit", error); }
}

// One job at a time, in the order asked: a job waits on a copy of its pictures, and the next must not start on the shared map meanwhile
let jobs = Promise.resolve();
self.onmessage = ({ data }) => { jobs = jobs.then(() => work(data)).catch(() => {}); };
async function work({ id, type, seed, opts, res, map: suppliedMap, keepAs }) {
  let background = null, scenery = null;
  try {
    if (type === "map") generateMap(seed, opts);
    else { Object.assign(map, suppliedMap); setWorld(map.w, map.h); }
    background = renderBackground(res);
    setGround(background);                                       // the scenery painted next takes its edge grass from it
    if (background) {
      // The scenery's pictures are kept as sharp as the ground where they fit their memory budget. Where they do not, the failed try says what
      // would fit, so the next is made at that sharpness (a quarter step at least below): painting them all again and again is slow and heavy.
      for (let sharp = res; !scenery;) {
        try { scenery = buildScenery(sharp); }
        catch (error) {
          if (sharp <= 1 || !/budget/.test(error.message)) { console.warn("Scenery cache unavailable; drawing scenery directly", error); break; }
          sharp = Math.max(1, Math.min(sharp - 0.25, Math.floor(sharp * (error.fit || 1) * 0.98 * 4) / 4));
        }
      }
    }
    let copies = null;
    if (keepAs && background) {
      try { copies = [await createImageBitmap(background), scenery ? await createImageBitmap(scenery.image) : null, structuredClone(map)]; }
      catch { copies = null; }                                   // no copy, nothing kept: the map itself is unaffected
    }
    const kept = scenery && { ...scenery, image: undefined };
    self.postMessage({ id, map: type === "map" ? map : undefined, background, scenery, res }, [background, scenery?.image].filter(Boolean));
    if (copies) keep(keepAs, copies[2], res, copies[0], kept, copies[1]);
  } catch (error) {
    background?.close(); scenery?.image.close();
    self.postMessage({ id, error: error.message });
  }
}
