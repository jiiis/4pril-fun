import { map, generateMap } from "./map.js";
import { setWorld } from "./config.js";
import { buildBackground } from "./render/background.js";
import { buildScenery } from "./render/scenery.js";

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

self.onmessage = ({ data: { id, type, seed, opts, res, map: suppliedMap } }) => {
  let background = null, scenery = null;
  try {
    if (type === "map") generateMap(seed, opts);
    else { Object.assign(map, suppliedMap); setWorld(map.w, map.h); }
    background = renderBackground(res);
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
    self.postMessage({ id, map: type === "map" ? map : undefined, background, scenery, res }, [background, scenery?.image].filter(Boolean));
  } catch (error) {
    background?.close(); scenery?.image.close();
    self.postMessage({ id, error: error.message });
  }
};
