import { W, H, worldArea, ROAD_WIDTH, SLANT, DEPTH_NEAR, depthScale } from "../config.js";
import { rng, pointsAlongPath, closestPointOnPath, pointAtArc } from "../util.js";
import { map, pondPads, postPair, gateSpan } from "../map.js";
import { createCanvas, rect, circle, ellipse, poly, line, shadow, standingShadow, SHADOW_STYLE } from "./gfx.js";
import { addLight } from "./lights.js";
import { state } from "../state.js";

let canvasBlurSupported;
function drawBlurredMask(c, source, sigma) {
  if (canvasBlurSupported === undefined) {
    const probe = createCanvas(5, 5);
    const p = probe.getContext("2d");
    p.filter = "blur(1px)"; p.fillRect(2, 2, 1, 1);
    canvasBlurSupported = p.getImageData(1, 2, 1, 1).data[3] > 0;
  }
  if (canvasBlurSupported) {
    c.save(); c.filter = `blur(${sigma}px)`; c.drawImage(source, 0, 0); c.restore();
    return;
  }
  c.drawImage(source, 0, 0);
  const w = c.canvas.width, h = c.canvas.height, img = c.getImageData(0, 0, w, h);
  // Only alpha is used by these masks. Three sliding box blurs approximate the native Gaussian
  // in linear time, even for the wide junction blur. Outside the canvas stays transparent.
  let a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = img.data[i * 4 + 3];
  const ideal = Math.sqrt(4 * sigma * sigma + 1);
  let lower = Math.floor(ideal); if (lower % 2 === 0) lower--;
  lower = Math.max(1, lower);
  const upper = lower + 2;
  const count = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4));
  const pass = (radius, horizontal) => {
    const length = horizontal ? w : h, lines = horizontal ? h : w, stride = horizontal ? 1 : w;
    const divisor = 2 * radius + 1;
    for (let line = 0; line < lines; line++) {
      const base = horizontal ? line * w : line;
      let sum = 0;
      for (let j = 0; j <= Math.min(radius, length - 1); j++) sum += a[base + j * stride];
      for (let j = 0; j < length; j++) {
        b[base + j * stride] = sum / divisor;
        if (j >= radius) sum -= a[base + (j - radius) * stride];
        if (j + radius + 1 < length) sum += a[base + (j + radius + 1) * stride];
      }
    }
    [a, b] = [b, a];
  };
  for (let i = 0; i < 3; i++) {
    const radius = ((i < count ? lower : upper) - 1) / 2;
    pass(radius, true); pass(radius, false);
  }
  for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = a[i];
  c.putImageData(img, 0, 0);
}

// The grass is far too dense to draw blade by blade across a whole map, so one square of it is painted and repeated.
// Blades that cross an edge of the square are drawn again on the opposite edge, so the squares join without a seam.
const GRASS_TILE = 256;                                          // world px to a side
const GRASS_GREENS = ["rgba(38,100,28,0.3)", "rgba(58,128,36,0.3)", "rgba(86,156,50,0.3)", "rgba(130,196,84,0.3)", "rgba(168,206,96,0.3)"];   // dark to pale
const TURF_EARTH = "#a1703f";                                    // the earth the grass grows from: the road's own brown
const ROOT_SHADE = "rgba(18,58,16,0.26)";                        // the dusk at a blade's foot, so the grass darkens toward the earth and reads as standing up
let turf = null;                                                 // the grass as a fill, for the ground being painted now
let keptTile = null, keptTileSize = 0;                           // the last one painted: a restart or another map at the same sharpness reuses it
let ground = null;                                               // the finished ground as it is now shown, for what is painted over it later and must look like part of it
export const setGround = (picture) => { ground = picture; };
function grassTile(res) {
  const size = Math.round(GRASS_TILE * res);
  if (keptTile && keptTileSize === size) return keptTile;
  const T = GRASS_TILE, tile = createCanvas(size, size), c = tile.getContext("2d");
  c.setTransform(size / T, 0, 0, size / T, 0, 0);
  const cols = Math.round(T / 1.997), rows = Math.round(T / 1.498), SX = T / cols, SY = T / rows;   // tufts stand on a shaken grid, close enough that no ground is left bare
  const paths = GRASS_GREENS.map(() => []), roots = [];
  // Row by row from the far side, one path per colour filled once per row, so nearer rows lie over farther ones.
  // The rows past either end are the first and last rows again, for the blades that reach over the edge.
  for (let r = -1; r < rows + Math.ceil(10 / SY); r++) {
    const row = ((r % rows) + rows) % rows, gr = rng(977 + row * 7919), lift = (r - row) * SY;
    for (let col = 0; col < cols; col++) {
      const x = col * SX + (gr() - 0.5) * SX * 1.2, y = row * SY + (gr() - 0.5) * SY * 1.2 + lift, n = 3 + Math.floor(gr() * 3);
      for (let k = 0; k < n; k++) {
        const bx = x + (gr() - 0.5) * 5.5, len = 3.6 + gr() * 5.5, lean = len * (gr() - 0.5) * 0.9, w = 0.65 + gr() * 0.26;
        const list = paths[Math.max(0, Math.min(4, Math.floor(2 + (gr() - 0.5) * 4)))];
        for (const at of bx < 8 ? [bx, bx + T] : bx > T - 8 ? [bx, bx - T] : [bx]) { list.push(at, y, lean, len, w); roots.push(at, y, lean, len, w); }
      }
    }
    for (let k = 0; k < paths.length; k++) {
      const list = paths[k];
      c.fillStyle = GRASS_GREENS[k];
      c.beginPath();
      for (let q = 0; q < list.length; q += 5) {
        const bx = list[q], y = list[q + 1], lean = list[q + 2], len = list[q + 3], w = list[q + 4];
        c.moveTo(bx - w, y);
        c.quadraticCurveTo(bx - w + lean * 0.2, y - len * 0.6, bx + lean, y - len);
        c.quadraticCurveTo(bx + w + lean * 0.3, y - len * 0.55, bx + w, y);
      }
      c.fill();
      list.length = 0;
    }
    c.fillStyle = ROOT_SHADE;
    c.beginPath();
    for (let q = 0; q < roots.length; q += 5) { const bx = roots[q], y = roots[q + 1], w = roots[q + 4]; c.moveTo(bx - w, y); c.lineTo(bx + roots[q + 2] * 0.3, y - roots[q + 3] * 0.5); c.lineTo(bx + w, y); }
    c.fill();
    roots.length = 0;
  }
  keptTile = tile; keptTileSize = size;
  return tile;
}

// The turf is one square repeated, so by itself the ground reads as a carpet. Over it go broad uneven patches where the grass is lusher
// or drier, and loose clumps of taller grass, each with a dark foot: thick in the lush patches, thin elsewhere. Every colour here stays
// green enough for liftGrass to count it as grass. Drawn from numbers of its own, so the rest of the ground is painted as before.
const CLUMP_GREENS = ["rgba(44,104,32,0.8)", "rgba(66,134,42,0.8)", "rgba(100,166,58,0.8)"];   // shaded, plain, lit
function unevenGrass(c, area) {
  const r = rng(4321), lush = [];
  for (let i = 0; i < 46 * area; i++) {
    const dry = r() < 0.4, x = r() * W, y = r() * H, tint = dry ? `rgba(196,192,96,${0.05 + r() * 0.05})` : `rgba(30,98,30,${0.05 + r() * 0.05})`;
    for (let k = 0, n = 3 + Math.floor(r() * 3); k < n; k++) {                                         // a few lobes each, so no patch is a plain oval
      const lobe = [x + (r() - 0.5) * 110, y + (r() - 0.5) * 60, 34 + r() * 56];
      ellipse(c, lobe[0], lobe[1], lobe[2], lobe[2] * (0.45 + r() * 0.2), tint);
      if (!dry) lush.push(lobe);
    }
  }
  const feet = new Path2D(), blades = CLUMP_GREENS.map(() => new Path2D());                            // one fill per colour for the whole map
  for (let i = 0; i < 2600 * area; i++) {
    const [lx, ly, lr] = lush.length && r() < 0.7 ? pick(lush, r) : [r() * W, r() * H, 0], a = r() * Math.PI * 2, d = Math.sqrt(r()) * lr;
    const x = lx + Math.cos(a) * d, y = ly + Math.sin(a) * d * 0.55;
    feet.moveTo(x + 3.2, y + 0.3); feet.ellipse(x + 0.6, y + 0.3, 2.6, 0.9, 0, 0, Math.PI * 2);
    for (let k = 0, n = 5 + Math.floor(r() * 4); k < n; k++) {
      const bx = x + (r() - 0.5) * 3.6, len = 4 + r() * 3.5, lean = len * (r() - 0.5) * 1.1, w = 0.55 + r() * 0.2;
      const path = blades[Math.min(2, Math.floor(r() * 2 + (lean < 0 ? 0.8 : 0)))];                    // the blades leaning toward the light are the lit ones
      path.moveTo(bx - w, y); path.quadraticCurveTo(bx - w + lean * 0.2, y - len * 0.6, bx + lean, y - len); path.quadraticCurveTo(bx + w + lean * 0.3, y - len * 0.55, bx + w, y);
    }
  }
  c.fillStyle = "rgba(20,62,18,0.22)"; c.fill(feet);
  blades.forEach((path, k) => { c.fillStyle = CLUMP_GREENS[k]; c.fill(path); });
}

// The scenery never changes, so we draw it once onto a hidden canvas
// and then just copy that picture every frame.
// The ground is painted a little past every edge and trimmed at the end, so a road or river leaving the map
// carries on as it really runs and the lift of the grass along it is right all the way to the edge.
const OVERSCAN = 16;                                            // world px painted past each edge
export function buildBackground(res = 1) {                      // res: device pixels per world pixel
  const over = Math.round(OVERSCAN * res), wide = createCanvas(Math.round(W * res) + 2 * over, Math.round(H * res) + 2 * over);
  const c = wide.getContext("2d");
  c.setTransform(res, 0, 0, res, over, over);
  const rand = rng(1234);
  const Y0 = 0, HH = H;

  // Bare earth under a full cover of grass, stamped from one seamless tile
  turf = c.createPattern(grassTile(res), "repeat");
  turf.setTransform(c.getTransform().inverse());                // the tile lies in canvas pixels wherever it is filled from, so turf painted later joins the ground's
  c.fillStyle = TURF_EARTH; c.fillRect(-OVERSCAN, -OVERSCAN, W + 2 * OVERSCAN, H + 2 * OVERSCAN);   // bare earth under the grass
  c.fillStyle = turf; c.fillRect(-OVERSCAN, -OVERSCAN, W + 2 * OVERSCAN, H + 2 * OVERSCAN);

  c.globalAlpha = 0.6;                                           // the hills lie over the grass, lightly, so its blades show through
  // Rolling hills: lit from the top-left, shaded toward the bottom-right, with a soft shadow at their foot
  const area = worldArea();                                      // hills, sunlit patches and grass blades in proportion to the ground
  for (let i = 0; i < 14 * area; i++) {
    const hx = rand() * W, hy = Y0 + rand() * HH, rx = 70 + rand() * 110, ry = rx * (0.45 + rand() * 0.2);
    ellipse(c, hx + rx * 0.12, hy + ry * 0.35, rx * 1.02, ry * 0.9, "rgba(20,60,15,0.11)");          // shadow at the foot of the hill
    const hg = c.createRadialGradient(hx - rx * 0.35, hy - ry * 0.45, 4, hx, hy, rx);
    hg.addColorStop(0, "rgba(170,225,110,0.55)");
    hg.addColorStop(0.6, "rgba(120,185,70,0.25)");
    hg.addColorStop(1, "rgba(60,110,35,0.35)");
    ellipse(c, hx, hy, rx, ry, hg);
    ellipse(c, hx - rx * 0.1, hy - ry * 0.15, rx * 0.7, ry * 0.55, "rgba(255,255,170,0.08)");       // sun on the crest
  }
  c.globalAlpha = 1;
  // Sunlit patches
  for (let i = 0; i < 60 * area; i++) {
    ellipse(c, rand() * W, Y0 + rand() * HH, 40 + rand() * 80, 20 + rand() * 40, rand() < 0.35 ? `rgba(225,175,80,${0.05 + rand() * 0.07})` : `rgba(255,255,160,${0.04 + rand() * 0.06})`);   // sun, and patches of straw-dry grass
  }

  // Darker and yellower blotches of turf
  for (let i = 0; i < 150 * area; i++) {
    const x = rand() * W, y = Y0 + rand() * HH, r = 9 + rand() * 20;
    ellipse(c, x, y, r, r * (0.45 + rand() * 0.25), rand() < 0.5 ? `rgba(38,96,30,${0.05 + rand() * 0.05})` : `rgba(196,200,92,${0.05 + rand() * 0.05})`);
  }

  unevenGrass(c, area);

  // Ponds and rivers run under the road
  for (const p of map.ponds) drawPond(c, p);
  const rivers = [...map.rivers].sort((a, b) => (a.parent ? 0 : 1) - (b.parent ? 0 : 1));   // tributaries first
  for (let pass = 0; pass < RIVER_PASSES; pass++) for (const r of rivers) drawRiver(c, r, rand, pass);   // layer by layer across all of them, so a tributary flows into its river

  const roadTufts = drawRoad(c, rand, map.paths);
  liftGrass(c);                                                  // the grass stands above the roads and rivers: a soil wall, a lit crest and a shadow
  // Paint plants after the terrain mask so golden seed heads aren't mistaken for bare soil.
  for (const tuft of roadTufts) drawTuft(c, tuft.x, tuft.y, tuft.s, tuft.variant, rng(tuft.seed));

  for (const b of map.bridges) drawBridge(c, b);
  for (const g of map.exits) drawGateGround(c, g);                // chevrons on the road
  for (const e of map.entries) drawLairGround(c, e, rand);         // scorched earth and bones
  // Everything that stands up (scenery, gates, stakes, buildings, signposts) is drawn each frame in draw.js,
  // sorted by depth with the monsters, so nearer things always overlap farther ones.

  // Vignette: the corners fall away into shade
  const v = c.createRadialGradient(W * 0.5, H * 0.45, H * 0.45, W * 0.5, H * 0.5, H * 0.95);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,20,0,0.28)");
  c.fillStyle = v; c.fillRect(0, Y0, W, HH);
  // Sunlight falls from the top-left
  const sun = c.createLinearGradient(0, Y0, W, H);
  sun.addColorStop(0, "rgba(255,255,200,0.10)");
  sun.addColorStop(1, "rgba(0,0,40,0.10)");
  c.fillStyle = sun; c.fillRect(0, Y0, W, HH);
  const off = createCanvas(Math.round(W * res), Math.round(H * res));
  off.getContext("2d").drawImage(wide, -over, -over);
  wide.width = wide.height = 0;                                 // give its memory back at once: a big map's ground is tens of megabytes, and the next job may come before the collector does
  return off;
}

// The grass is higher ground. Roads and rivers are cut into it, so wherever the grass meets one from the north
// (sunlight from the top-left, looking in from the south) you see a short wall of soil under a bright crest,
// with a soft shadow on the road or water just below. Found from what is actually drawn: any pixel that is
// not green counts as road or water, so rounded corners and ragged edges are followed exactly.
function liftGrass(c) {
  const res = c.getTransform().a, cv = c.canvas, W1 = cv.width, H1 = cv.height;   // the mask is found at full resolution, then blurred a hair so its edges run smooth
  const mk = createCanvas;
  const S = mk(W1, H1), sctx = S.getContext("2d", { willReadFrequently: true });
  sctx.drawImage(cv, 0, 0);
  const img = sctx.getImageData(0, 0, W1, H1), d = img.data, n = W1 * H1;
  for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; d[i + 3] = (g < r + 6 || b > g) ? 255 : 0; }   // not grass: road, mud or water
  const w = W1;
  { // small islands of green inside a road or the water (lily pads, tufts, specks) are not ground: fill them in
    const seen = new Uint8Array(n), limit = 700 * res * res, stack = new Int32Array(n), comp = new Int32Array(Math.ceil(limit) + 1);   // (only an island small enough to fill is remembered)
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || d[s0 * 4 + 3]) continue;
      let sp = 0, cn = 0; stack[sp++] = s0; seen[s0] = 1;
      while (sp) {
        const q = stack[--sp]; if (cn < comp.length) comp[cn] = q; cn++; const x = q % w;
        if (x > 0 && !seen[q - 1] && !d[(q - 1) * 4 + 3]) { seen[q - 1] = 1; stack[sp++] = q - 1; }
        if (x < w - 1 && !seen[q + 1] && !d[(q + 1) * 4 + 3]) { seen[q + 1] = 1; stack[sp++] = q + 1; }
        if (q >= w && !seen[q - w] && !d[(q - w) * 4 + 3]) { seen[q - w] = 1; stack[sp++] = q - w; }
        if (q < n - w && !seen[q + w] && !d[(q + w) * 4 + 3]) { seen[q + w] = 1; stack[sp++] = q + w; }
      }
      if (cn <= limit) for (let i = 0; i < cn; i++) d[comp[i] * 4 + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  const M = mk(S.width, S.height), mctx = M.getContext("2d");                                // the mask, edges smoothed
  drawBlurredMask(mctx, S, 1.4 * res);
  S.width = S.height = 0;                                                                    // the first mask has done its work: free it before the next canvas is made (see buildBackground)
  const blades = new Path2D();                                                                // along the south edges, where the grass lies in front of the road or bank
  { const q = mctx.getImageData(0, 0, M.width, M.height), qd = q.data, g = rng(41);          // blur then cut at half: a smooth outline with a crisp, anti-aliased edge
    for (let i = 3; i < qd.length; i += 4) qd[i] = Math.max(0, Math.min(255, (qd[i] - 128) * 6 + 128));
    mctx.putImageData(q, 0, 0);
    for (let x = 0, col = 0; x < w / res; x += 0.3 + g() * 0.5, col++) {                       // columns placed on the map, not on the canvas, each with numbers of its own: the same blades at every sharpness
      const px = Math.floor(x * res);                                                         // (every edge a column crosses gets that column's blades, so one edge found or missed changes no other)
      for (let i = px * 4 + 3, end = qd.length - w * 4; i < end; i += w * 4) if (qd[i] > 128 && qd[i + w * 4] <= 128) edgeBlades([[x, (i / 4 - px) / w / res + 1 / res]], rng(4300 + col), blades);
    }
  }
  const K = mk(cv.width, cv.height), kc = K.getContext("2d");
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  const lay = (keep, cut, fill, clip = false) => {                                              // M shifted by `keep` minus M shifted by `cut` (px, down is positive): a strip along the north edges
    kc.globalCompositeOperation = "source-over"; kc.clearRect(0, 0, K.width, K.height);
    const shifted = (dy) => kc.drawImage(M, 0, dy * res);
    shifted(keep); kc.globalCompositeOperation = "destination-out"; shifted(cut);
    if (clip) { kc.globalCompositeOperation = "destination-in"; kc.drawImage(M, 0, 0); }
    kc.globalCompositeOperation = "source-in"; kc.fillStyle = fill; kc.fillRect(0, 0, K.width, K.height);
    c.drawImage(K, 0, 0);
  };
  const WALL = 3.5;
  lay(WALL, WALL + 6, "rgba(15,8,4,0.32)", true);                                                // a soft shadow on the road or water just under the wall
  lay(0, WALL, "#4d3524");                                                                      // the soil wall
  lay(0, WALL * 0.45, "#7d5c3b");                                                               // its sunlit upper part
  lay(-1.6, 0, "rgba(205,242,135,0.6)");                                                        // a bright crest of grass above it
  c.setTransform(res, 0, 0, res, 0, 0); c.clip(blades);                   // and along the south edges the grass in front stands over them:
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(cv, 0, -Math.round(EDGE_REACH * res));           // each blade is the ground's own grass from just in front of it, so it has that grass's every shade
  c.restore();
  K.width = K.height = M.width = M.height = 0;
}

// The shared shadow, sized for a thin upright post, pillar or trunk of width w and height h
function postShadow(c, x, y, w, h) {
  shadow(c, x + w * 0.15, y + 2, w, w * 0.38, h * 0.5);
}

function strokePath(c, width, color) {
  strokePoly(c, map.path, width, color);
}

// The road: a sunken dirt track that is never the same width twice. It is drawn as hundreds of
// short, round-capped strokes whose width wanders along the way, then the edges are roughed up
// by an edge that wanders in and out on each side, so there is no clean outline anywhere.
let roadSamples = [];                                           // every road sample with its drawn width (bridges read these)
let roadFillet = () => false;                                    // is this point inside a rounded corner of the road? (bridges ask this too)
const ROAD_BANK = 8;                                             // the earthen bank layer is this much wider than the surface
const ROAD_ROUGH = 4;                                            // the road's edge wanders this far in and out of its average line, by itself on each side
const ROAD_RAGGED = 10;                                          // how far the wandering edge and the plants along it can reach past the bank
const roadReach = (w) => w / 2 + ROAD_BANK / 2 + ROAD_RAGGED;    // from the centre line to the outermost bit of road at width w
function drawRoad(c, rand, paths) {
  const tufts = [];
  // Between a gate's posts the road keeps its average width and a true edge, so both posts stand the same way off it: 0 at the gate, 1 well clear of it
  const offGate = (p) => map.exits.reduce((m, g) => { const t = Math.max(0, Math.min(1, (Math.hypot(p.x - g.x, p.y - g.y) - 30) / 40)); return Math.min(m, t * t * (3 - 2 * t)); }, 1);
  // Pre-compute the sample points and the wandering width of every route
  roadSamples = [];
  const roads = paths.map((path) => {
    const pts = pointsAlongPath(path, 4);
    pts.push({ ...path[path.length - 1], nx: 0, ny: 1 });
    const ph1 = rand() * 6, ph2 = rand() * 6;
    let w = pts.map((p, i) => ROAD_WIDTH * depthScale(p.y) * (1 + (0.054 * Math.sin(i * 0.06 + ph1) + 0.023 * Math.sin(i * 0.19 + ph2)) * offGate(p)));   // gentle: 78 to 90 at full size (its average between a gate's posts)
    for (let pass = 0; pass < 3; pass++) w = w.map((v, i) => (w[Math.max(0, i - 1)] + v + w[Math.min(w.length - 1, i + 1)]) / 3);
    pts.forEach((p, i) => roadSamples.push({ x: p.x, y: p.y, w: w[i] }));
    return { path, pts, w };
  });
  // Is this point on the surface of one of the OTHER routes? (used to keep edge details off junctions)
  const onOtherRoad = (k, p) => roads.some((r, j) => j !== k && closestPointOnPath(r.path, p).d < ROAD_WIDTH / 2 - 2);
  // Where routes share a road, the first of them lays what is on it: is this point on an EARLIER route's surface? (a shared stretch is strewn once, not left bare)
  const onEarlierRoad = (k, p) => roads.some((r, j) => j < k && closestPointOnPath(r.path, p).d < ROAD_WIDTH / 2 - 2);

  // Junctions: where a branch leaves or joins another route, the strokes meet in a sharp grass point
  const junctions = [];
  for (let k = 1; k < paths.length; k++) {
    const br = paths[k], others = paths.filter((_, j) => j !== k);
    const onOther = (q) => others.some((o) => closestPointOnPath(o, q).d < ROAD_WIDTH * 0.35);
    for (const seq of [br, br.slice().reverse()]) {
      let i = 0; while (i < seq.length && onOther(seq[i])) i++;
      if (i === 0 || i >= seq.length) continue;
      // How sharply the branch meets the other road decides how big a fillet it needs: an acute join already
      // has a long thin wedge, so it gets a smaller rounding than a square one
      const P = seq[i - 1], nx = seq[Math.min(i + 3, seq.length - 1)];
      const other = others.map((o) => ({ o, d: closestPointOnPath(o, P).d })).sort((a, b) => a.d - b.d)[0].o;
      let bi = 0, bd = Infinity; for (let j = 0; j < other.length; j++) { const d = Math.hypot(other[j].x - P.x, other[j].y - P.y); if (d < bd) { bd = d; bi = j; } }
      const a = other[Math.max(0, bi - 3)], b = other[Math.min(other.length - 1, bi + 3)];
      const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1, l2 = Math.hypot(nx.x - P.x, nx.y - P.y) || 1;
      const cosA = Math.abs(((b.x - a.x) * (nx.x - P.x) + (b.y - a.y) * (nx.y - P.y)) / (l1 * l2));   // 1 = running alongside, 0 = square
      junctions.push({ x: P.x, y: P.y, sigma: ROAD_WIDTH * depthScale(P.y) * (0.36 - 0.14 * cosA) });
    }
  }
  // Grass can also pinch to a boxy point without any junction: inside a sharp bend, or where a road doubles back
  // close to itself or to another route. Round those the same way.
  {
    const addJ = (x, y) => { if (!junctions.some((J) => Math.hypot(J.x - x, J.y - y) < ROAD_WIDTH * 1.1)) junctions.push({ x, y, sigma: ROAD_WIDTH * depthScale(y) * 0.3 }); };
    const samp = [];
    paths.forEach((path, k) => { const pts = pointsAlongPath(path, 16); pts.forEach((p, i) => samp.push({ x: p.x, y: p.y, k, i })); });
    for (const a of samp) {                                                              // sharp bends: the heading turns far within a short stretch
      const A = samp.find((q) => q.k === a.k && q.i === a.i - 3), B = samp.find((q) => q.k === a.k && q.i === a.i + 3);
      if (!A || !B) continue;
      const v1x = a.x - A.x, v1y = a.y - A.y, v2x = B.x - a.x, v2y = B.y - a.y;
      const cos = (v1x * v2x + v1y * v2y) / ((Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)) || 1);
      if (cos < 0.35) addJ(a.x, a.y);
    }
    for (let m = 0; m < samp.length; m++) for (let n = m + 1; n < samp.length; n++) {     // near misses: two stretches closer than a road's width apart
      const a = samp[m], b = samp[n];
      if (a.k === b.k && Math.abs(a.i - b.i) < 22) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < ROAD_WIDTH * 1.55 && d > ROAD_WIDTH * 0.45) addJ((a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }
  // Around each junction the layer is redrawn as a mask (strokes, blurred, cut at a threshold): that rounds
  // the corners where the roads meet, inside and out, and leaves straight stretches exactly as they were.
  const origin = c.getTransform(), res = origin.a, REG = Math.round(ROAD_WIDTH * Math.max(1, DEPTH_NEAR) * 3.4), RP = Math.round(REG * res);   // origin.e and .f: where the world's corner sits on this canvas
  const strokes = createCanvas(), soft = createCanvas();
  strokes.width = soft.width = RP; strokes.height = soft.height = RP;
  const sc = strokes.getContext("2d"), fc = soft.getContext("2d");
  // One blurred field per junction (from the base-width strokes); every layer cuts its own shape from it at a
  // level matching its width, so bank, base and surface stay parallel round the corner. Gaussian blur of a
  // straight edge falls off at 255 / (sigma * sqrt(2 pi)) alpha per pixel: that converts a width offset to a level.
  const slopeOf = (J) => 255 / (J.sigma * 2.5066);
  const fields = new Map();
  const fieldFor = (J) => {
    if (fields.has(J)) return fields.get(J);
    const x0 = J.x - REG / 2, y0 = J.y - REG / 2;
    sc.setTransform(res, 0, 0, res, -x0 * res, -y0 * res); sc.clearRect(x0, y0, REG, REG);
    sc.strokeStyle = "#000"; sc.lineCap = "round"; sc.lineJoin = "round";
    for (const { pts, w } of roads) for (let i = 0; i < pts.length - 1; i++) {
      if (Math.abs(pts[i].x - J.x) > REG || Math.abs(pts[i].y - J.y) > REG) continue;
      sc.lineWidth = Math.max(2, w[i]); sc.beginPath(); sc.moveTo(pts[i].x, pts[i].y); sc.lineTo(pts[i + 1].x, pts[i + 1].y); sc.stroke();
    }
    fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, RP, RP);
    drawBlurredMask(fc, strokes, J.sigma * res);
    const field = fc.getImageData(0, 0, RP, RP);
    fields.set(J, field);
    return field;
  };
  const roundJunction = (J, color, scale, extra, dy) => {
    const x0 = J.x - REG / 2, y0 = J.y - REG / 2;
    const field = fieldFor(J), img = fc.createImageData(RP, RP), d = img.data, f = field.data;
    const level = 128 - (extra / 2) * slopeOf(J);                                  // wider layer: lower level
    for (let i = 0; i < d.length; i += 4) {
      const a = Math.max(0, Math.min(255, (f[i + 3] - level) * 40 + 128));        // ~1.5px anti-aliased edge
      d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; d[i + 3] = a;
    }
    fc.setTransform(1, 0, 0, 1, 0, 0); fc.putImageData(img, 0, 0);
    // Keep only what the rounding adds (the filled corner); everywhere else this layer's plain strokes already match
    sc.setTransform(res, 0, 0, res, -x0 * res, -y0 * res); sc.clearRect(x0, y0, REG, REG);
    sc.strokeStyle = "#000"; sc.lineCap = "round"; sc.lineJoin = "round";
    for (const { pts, w } of roads) for (let i = 0; i < pts.length - 1; i++) {
      if (Math.abs(pts[i].x - J.x) > REG || Math.abs(pts[i].y - J.y) > REG) continue;
      sc.lineWidth = Math.max(2, w[i] * scale + extra); sc.beginPath(); sc.moveTo(pts[i].x, pts[i].y); sc.lineTo(pts[i + 1].x, pts[i + 1].y); sc.stroke();
    }
    fc.globalCompositeOperation = "destination-out"; fc.drawImage(strokes, 0, 0); fc.globalCompositeOperation = "source-over";
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(soft, Math.round(x0 * res) + origin.e, Math.round((y0 + dy) * res) + origin.f); c.restore();
  };
  // On a bridge the road has no verge: grass or earth along its edge would show past the deck, over the water
  const overRiver = (q) => map.rivers.some((r) => closestPointOnPath(r.points, q).d < r.width / 2 + 24);   // the margin keeps the strokes' round ends off the water too
  // One layer = a chain of short strokes along EVERY route, so where routes meet the layers merge
  // into one surface with no bank line between them. scale/extra shape the layer, dy sinks it.
  // Inside the rounded corner of a junction? (edge details follow the strokes, so they must stay out of the fillet)
  const inFillet = (q, past = -4) => {                           // past: how far outside the rounded edge still counts
    for (const J of junctions) {
      if (Math.abs(q.x - J.x) > REG / 2 - 2 || Math.abs(q.y - J.y) > REG / 2 - 2) continue;
      const f = fields.get(J); if (!f) continue;
      const px = Math.round((q.x - (J.x - REG / 2)) * res), py = Math.round((q.y - (J.y - REG / 2)) * res);
      // Edge details sit just outside their own road's stroke, where the field reads a little under 128 on a
      // plain stretch; well above 128 means the rounded surface has swallowed this spot
      if (f.data[(py * RP + px) * 4 + 3] >= 128 - past * slopeOf(J)) return true;
    }
    return false;
  };
  roadFillet = inFillet;
  // A rough edge: each side of every road wanders in and out by itself, in long lazy swells with short bites on top.
  // Wide round strokes cannot show that (they smooth anything finer than themselves), so the layers that reach the
  // edge are drawn a little narrow and each side is finished with a chain of small strokes that follows the wander.
  // The edge runs true at junctions, in rounded corners and on bridges, where the layers must meet what is there.
  for (const J of junctions) fieldFor(J);
  const EDGE_R = 6;
  roads.forEach((road, k) => {
    const { pts, w } = road, n = pts.length;
    const wander = (step) => { const knots = Array.from({ length: Math.ceil(n / step) + 2 }, () => rand() * 2 - 1); return (i) => { const t = i / step, j = Math.floor(t), f = t - j, e = f * f * (3 - 2 * f); return knots[j] * (1 - e) + knots[j + 1] * e; }; };
    road.edge = [-1, 1].map((side) => {
      const swell = wander(11), bite = wander(3.5);
      let e = pts.map((p, i) => { const q = { x: p.x + p.nx * side * w[i] / 2, y: p.y + p.ny * side * w[i] / 2 }; return onOtherRoad(k, q) || inFillet(q, 6) || overRiver(q) ? 0 : ROAD_ROUGH * depthScale(p.y) * offGate(p) * Math.max(-1, Math.min(1, 0.75 * swell(i) + 0.55 * bite(i))); });
      return e.map((v, i) => (e[Math.max(0, i - 1)] + 2 * v + e[Math.min(n - 1, i + 1)]) / 4);
    });
  });
  const layer = (color, scale, extra, dy = 0, skip = 0, rgb = null) => {
    c.strokeStyle = color; c.lineCap = "round"; c.lineJoin = "round";
    const rough = rgb && extra > -10;                             // this layer reaches the edge
    for (const { pts, w, edge } of roads) {
      for (let i = 0; i < pts.length - 1; i++) {
        if (skip && (rand() < skip || overRiver(pts[i]))) continue;   // patchy layers leave gaps, and stop at the water
        c.lineWidth = Math.max(2, w[i] * scale + extra + (skip ? (rand() - 0.5) * 8 : 0) - (rough ? 2 * ROAD_ROUGH * depthScale(pts[i].y) : 0));
        c.beginPath(); c.moveTo(pts[i].x, pts[i].y + dy); c.lineTo(pts[i + 1].x, pts[i + 1].y + dy); c.stroke();
      }
      if (rough) [-1, 1].forEach((side, s) => {
        const at = (i) => { const p = pts[i], m = pts[Math.min(i, pts.length - 2)], r = EDGE_R * depthScale(p.y), o = side * ((w[i] * scale + extra) / 2 + edge[s][i] - r); return { x: p.x + m.nx * o, y: p.y + m.ny * o + dy, r }; };   // (the last sample has no heading of its own)
        for (let i = 0; i < pts.length - 1; i++) { const a = at(i), b = at(i + 1); c.lineWidth = 2 * a.r; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
      });
    }
    if (rgb) for (const J of junctions) roundJunction(J, rgb, scale, extra, dy);
  };
  layer("rgba(190,235,120,0.02)", 1, 10, 4, 0.45);               // faint, broken patches of lit grass along the lower lip (a dozen strokes overlap at any spot, so each is very thin: the blades show through)
  layer("#5d4037", 1, ROAD_BANK, 0, 0, [93, 64, 55]);            // earthen banks
  layer("#7a5230", 1, 0, 0, 0, [122, 82, 48]);                   // shaded base
  layer("#a1703f", 1, -6, 5, 0, [161, 112, 63]);                 // surface, leaving a shadow band along the upper bank
  layer("#b8864f", 1, -20, 6, 0, [184, 134, 79]);                // worn centre

  const edgeOk = (k, q) => !onOtherRoad(k, q) && !inFillet(q) && !overRiver(q);
  // Grass creeping in from the verge: here and there a low, ragged fringe of turf lies over the bank, now and then just onto
  // the surface. Its inner edge is uneven and ends in blades, not a smooth outline, and it lies thin at both ends.
  roads.forEach(({ pts, w, edge }, k) => [-1, 1].forEach((side, s) => {
    const reach = patchyField(rand, pts.length), last = pts.length - 2;
    const sample = (t, depth) => {                                             // the point `depth` in from the outer edge of the bank, t points along
      const i = Math.min(last, Math.floor(t)), f = t - i, a = pts[i], b = pts[i + 1];
      const o = side * ((w[i] + (w[i + 1] - w[i]) * f) / 2 + edge[s][i] + (edge[s][i + 1] - edge[s][i]) * f + ROAD_BANK / 2 + 1.5 - depth);
      return [a.x + (b.x - a.x) * f + a.nx * o, a.y + (b.y - a.y) * f + a.ny * o];
    };
    for (let i0 = 1; i0 < last; i0++) {
      if (reach[i0] < 0.45) continue;
      let i1 = i0; const most = 3 + Math.floor(rand() * 6); while (i1 < last && reach[i1] >= 0.45 && i1 - i0 < most) i1++;
      const from = i0; i0 = i1 + Math.floor(rand() * 3);
      if (i1 - from < 2) continue;
      const mid = sample((from + i1) / 2, 0), ends = [sample(from, 0), sample(i1, 0)];
      // Whether a spot lies in a junction's rounded corner is read off a picture, so it can come out differently at another sharpness. Nothing
      // that depends on it may use up the shared random numbers, or every detail painted after it would change: each has numbers of its own.
      const own = rng(Math.floor(rand() * 1e9));
      if (![mid, ...ends].every(([x, y]) => edgeOk(k, { x, y }))) continue;
      { const rand = own;
      const ds = depthScale(mid[1]), deep = (1.5 + rand() * 4) * ds, step = 0.2;
      const outer = [], inner = [], lobes = 1 + Math.floor(rand() * 2), turn = rand() * 6.3; let drift = rand();
      for (let t = from; t <= i1 + 1e-6; t += step) {
        const u = (t - from) / (i1 - from); drift += (rand() - 0.5) * 0.5; drift = Math.max(0.25, Math.min(1, drift));
        outer.push(sample(t, 0)); inner.push(sample(t, 1.5 + Math.sin(Math.PI * u) ** 0.7 * (2 + deep * (0.62 + 0.38 * Math.sin(u * Math.PI * lobes + turn))) * (0.45 * drift + 0.55 * rand())));   // ragged: no two neighbours reach equally far
      }
      c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath(); inner.forEach(([x, y], n) => (n ? c.lineTo(x, y + 1.1) : c.moveTo(x, y + 1.1))); c.strokeStyle = "rgba(45,26,10,0.12)"; c.lineWidth = 1.4; c.stroke();   // the turf's shade on the earth
      poly(c, [...outer, ...inner.slice().reverse()], TURF_EARTH); c.fillStyle = turf; c.fill();   // the same earth and grass as the ground beside it
      if (rand() < 0.92) for (let n = 0, most = 1 + Math.floor(rand() * 2.4); n < most; n++) {   // and nearly always a tuft or two growing on it
        const j = Math.floor(outer.length * (0.2 + rand() * 0.6)), f = 0.25 + rand() * 0.5;
        tufts.push({ x: outer[j][0] + (inner[j][0] - outer[j][0]) * f, y: outer[j][1] + (inner[j][1] - outer[j][1]) * f, s: 0.7 + rand() * 0.3, variant: Math.floor(rand() * TUFT_KINDS), seed: Math.floor(rand() * 1e6) });
      }
      c.beginPath(); inner.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = "rgba(62,122,44,0.55)"; c.lineWidth = 0.9; c.stroke();   // the darker underside of the turf's edge
      const inX = -side * pts[from].nx, inY = -side * pts[from].ny;             // toward the middle of the road
      inner.forEach(([x, y], n) => {                                            // blades along the inner edge, standing up and leaning in
        if (rand() < 0.3) return;
        const h = (1.2 + rand() * 2.6) * ds * (inY < 0 ? 1 : 0.15), lean = (inY < 0 ? 0.4 : 1) + rand() * (inY < 0 ? 1.4 : 2.4);   // on the far side of a road they hang in over the edge
        line(c, x - inX * 1.2, y - inY * 1.2, x + inX * lean * ds + (rand() - 0.5), y + inY * lean * ds - h, pick(GREENS, rand), 0.8 * ds);
      });
      for (let n = 0; n < outer.length * 0.5; n++) {                            // and blades through the turf, so it is not a flat patch
        const j = Math.floor(rand() * outer.length), f = rand(), x = outer[j][0] + (inner[j][0] - outer[j][0]) * f, y = outer[j][1] + (inner[j][1] - outer[j][1]) * f;
        line(c, x, y, x + (rand() - 0.5) * 1.6, y - (1.5 + rand() * 2) * ds, pick(GREENS, rand), 0.7 * ds);
      }
      }
    }
  }));
  roads.forEach(({ pts, w }, k) => {
    // Surface texture: dark blotches, pebbles, wheel-worn patches and grass tufts along the edges
    const verge = patchyField(rand, pts.length);
    for (const [i, p] of pts.entries()) {
      const half = w[i] / 2;
      if (rand() < 0.4) {
        const o = (rand() - 0.5) * (w[i] - 10);
        ellipse(c, p.x + p.nx * o, p.y + p.ny * o + 3, 3 + rand() * 5, 2 + rand() * 3, `rgba(80,50,30,${0.08 + rand() * 0.1})`);
      }
      if (rand() < 0.15) {
        const o = (rand() - 0.5) * (w[i] - 12);
        { const pr = 0.9 + rand() * 1.1; rockShape(c, p.x + p.nx * o, p.y + p.ny * o + 3, pr, pr * (0.55 + rand() * 0.5), rand, rand() < 0.5 ? "#8d8d8d" : "#c2a98a", null); }
      }
      if (rand() < 0.08) {
        const o = (rand() - 0.5) * (w[i] - 16);
        ellipse(c, p.x + p.nx * o, p.y + p.ny * o + 3, 5 + rand() * 6, 2 + rand() * 2, "rgba(255,230,180,0.12)");
      }
      for (const side of [1, -1]) if (rand() < 0.14 + 1.1 * verge[i]) {      // grass tufts along the verge on both sides, bunched in clumps
        const o = side * (half + 2 + rand() * 6);
        const q = { x: p.x + p.nx * o, y: p.y + p.ny * o };
        const tuft = { ...q, s: 0.7 + rand() * 0.3, variant: Math.floor(rand() * TUFT_KINDS), seed: Math.floor(rand() * 1e6) };   // made either way: see `own` above
        if (edgeOk(k, q)) tufts.push(tuft);
      }
      if (rand() < 0.1) {                                                    // the odd broad-leaved weed or small flower
        const o = (rand() < 0.5 ? 1 : -1) * (half + 4 + rand() * 6);
        const q = { x: p.x + p.nx * o, y: p.y + p.ny * o };
        const weed = rand() < 0.6, hue = Math.floor(rand() * 4);
        if (edgeOk(k, q)) {
          if (weed) { for (let kk = 0; kk < 3; kk++) { const a = -Math.PI / 2 + (kk - 1) * 0.7; ellipse(c, q.x + Math.cos(a) * 3, q.y + Math.sin(a) * 3, 2.6, 1.4, "#4f8a2c", "rgba(30,70,20,0.35)", 0.5); } }
          else { line(c, q.x, q.y, q.x, q.y - 6, "#4f8a2c", 1); circle(c, q.x, q.y - 7, 1.6, ["#f8bbd0", "#fff59d", "#e1bee7", "#ffffff"][hue]); }
        }
      }
    }
    // A rough, bumpy surface: wheel ruts, mounds, half-buried stones, potholes, cracks and dried clods
    const inside = (i, frac) => { const o = (rand() - 0.5) * 2 * frac * (w[i] / 2 - 9); const p = pts[i]; return { x: p.x + p.nx * o, y: p.y + p.ny * o, o }; };
    c.lineCap = "round"; c.lineJoin = "round";
    const bare = []; for (let i = 0, which = 0; i < pts.length; i++) { if (i % 45 === 0) { const roll = rand(); which = roll < 0.16 ? (rand() < 0.5 ? -1 : 1) : 0; } bare.push(which); }   // for a stretch now and then only one lane is rutted: the lane left bare, or 0
    for (let want = Math.round(pts.length * (0.12 + rand() * 0.16)), tries = 0; want > 0 && tries < 40; tries++) {   // and between a tenth and three tenths of the way carries no ruts at all (2), in a few stretches of 100 to 280
      const len = Math.min(want, 25 + Math.floor(rand() * 45)), from = Math.floor(rand() * Math.max(1, pts.length - len));
      for (let i = from; i < from + len && i < pts.length; i++) if (bare[i] !== 2) { bare[i] = 2; want--; }
    }
    for (const lane of [-1, 1]) {                                                          // a two-way road: each lane has its own pair of wavering wheel ruts, a cart's width apart
      const gap = pts.map((_, i) => i % 40 > 33 && rand() < 0.3);                          // a lane's ruts fade in and out together
      for (const wheel of [-1, 1]) {
        const lone = []; for (let i = 0, miss = false; i < pts.length; i++) { if (i % 22 === 0) miss = rand() < 0.1; lone.push(miss); }   // rarely, only one wheel's rut shows for a stretch
        const at = (i) => { const p = pts[i], o = lane * (w[i] * LANE + Math.sin(i * 0.11 + lane) * 1.6 + Math.sin(i * 0.37) * 0.7) + wheel * CART * depthScale(p.y); return { x: p.x + p.nx * o, y: p.y + p.ny * o }; };
        let on = false;
        for (let i = 0; i < pts.length; i++) {
          const q = at(i);
          if (onEarlierRoad(k, q) || gap[i] || lone[i] || bare[i] === lane || bare[i] === 2) { on = false; continue; }                       // and stop where an earlier route's road begins
          if (on) { const qa = at(i - 1); line(c, qa.x, qa.y + 0.9, q.x, q.y + 0.9, "rgba(255,225,180,0.1)", 1.5); line(c, qa.x, qa.y, q.x, q.y, "rgba(50,28,14,0.16)", 1.9); }
          on = true;
        }
      }
    }
    // What lies on the road: each kind keeps to its own stretches, crowded in some and missing from others, and no kind follows another
    const strewn = [
      [0.48, (i) => {                                                                      // a mound of packed earth: lit on the upper left, shaded below
        const q = inside(i, 0.95), rx = 1.7 + rand() * 1.7, ry = rx * (0.5 + rand() * 0.25);
        if (!onEarlierRoad(k, q)) { ellipse(c, q.x + 0.8, q.y + 1.2, rx, ry, "rgba(45,24,10,0.45)"); ellipse(c, q.x, q.y, rx, ry, "rgba(190,140,88,0.75)"); ellipse(c, q.x - rx * 0.25, q.y - ry * 0.3, rx * 0.55, ry * 0.45, "rgba(255,230,185,0.45)"); }
      }],
      [0.38, (i) => { const q = inside(i, 0.95); if (!onEarlierRoad(k, q)) sunkStone(c, q, rand); }],        // a stone half-sunk in the dirt
      [0.05, (i) => {                                                                      // a pothole, never the same shape twice: dark inside, a lit near lip, its floor showing lower down the deeper it is
        const q = inside(i, 0.8), rx = 2.2 + rand() * 2.8, ry = rx * (0.6 + rand() * 0.35), turn = rand() * Math.PI, ct = Math.cos(turn), st = Math.sin(turn), deep = 0.6 + rand() * 0.8;
        const lobes = Array.from({ length: 9 }, () => 0.78 + rand() * 0.44);                              // how far its ragged edge stands out, round the hole
        if (onEarlierRoad(k, q)) return;
        const rim = (dx, dy, grow, fill) => {                                                             // the edge as a smooth uneven ring lying on the ground (foreshortened), moved and grown
          const pt = (m) => { const a = m / 9 * 6.2832, r = lobes[m % 9] * grow, u = Math.cos(a) * rx * r, v = Math.sin(a) * ry * r; return [q.x + dx + u * ct - v * st, q.y + dy + (u * st + v * ct) * 0.7]; };
          c.beginPath(); const p0 = pt(0), p1 = pt(1); c.moveTo((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
          for (let m = 1; m <= 9; m++) { const a = pt(m), b = pt(m + 1); c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
          c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); }
        };
        rim(0, 1.1, 1 + 0.8 / rx, "rgba(255,225,180,0.28)");                                              // the near lip catches the light
        rim(0, 0, 1, "rgba(45,26,12,0.55)");                                                              // the far wall, in shade
        c.save(); rim(0, 0, 1); c.clip(); rim(0.5 * deep, 0.9 * deep, 0.72, "rgba(30,16,8,0.4)"); c.restore();   // the floor: seen from above and in front it lies lower on the screen, and never past the rim
      }],
      [0.3, (i) => {                                                                       // a crack in the dried earth, forking at the end
        const q = inside(i, 0.85); if (onEarlierRoad(k, q)) return;
        let x = q.x, y = q.y, a = rand() * 6.28; c.strokeStyle = "rgba(50,30,16,0.45)"; c.lineWidth = 0.7; c.lineCap = "round"; c.beginPath(); c.moveTo(x, y);
        for (let m = 0; m < 4; m++) { a += (rand() - 0.5) * 1.2; x += Math.cos(a) * (1.7 + rand() * 2); y += Math.sin(a) * (1.7 + rand() * 2); c.lineTo(x, y); }
        c.stroke(); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a + 0.8) * 2, y + Math.sin(a + 0.8) * 2); c.stroke();
      }],
      [0.5, (i) => { const q = inside(i, 1); if (!onEarlierRoad(k, q)) looseGravel(c, q, rand); }],
      [0.7, (i) => { const q = inside(i, 0.95); if (!onEarlierRoad(k, q)) fallenLeaves(c, q, rand); }],
      [0.07, (i) => { const q = inside(i, 0.8); if (!onEarlierRoad(k, q)) fallenBranch(c, q, rand); }],
    ];
    const crowd = strewn.map(() => stretchField(rand, pts.length));
    for (let i = 0; i < pts.length; i++) strewn.forEach(([rate, lay], n) => { if (rand() < rate * crowd[n][i]) lay(i); });
  });
  return tufts;
}

// What lies loose on a road or a bridge's deck, each laid at q with the caller's own random numbers
function sunkStone(c, q, rand) {                                                           // a stone, never the same shape twice
  const rr = 0.9 + rand() * 0.9, ry = rr * (0.55 + rand() * 0.5);
  rockShape(c, q.x + 0.7, q.y + 1, rr * 1.15, ry * 1.15, rand, "rgba(40,24,12,0.38)");
  rockShape(c, q.x, q.y, rr, ry, rand, ["#9b9488", "#8a8378", "#aaa194", "#7c766c", "#a39a8a"][Math.floor(rand() * 5)], "rgba(40,30,22,0.5)");
  rockShape(c, q.x - rr * 0.28, q.y - ry * 0.28, rr * 0.4, ry * 0.3, rand, "rgba(255,255,255,0.3)");
}
function looseGravel(c, q, rand) {                                                         // loose gravel and dried clods
  for (let m = 0; m < 2 + Math.floor(rand() * 3); m++) { const gr = 0.5 + rand() * 0.7; rockShape(c, q.x + (rand() - 0.5) * 7, q.y + (rand() - 0.5) * 4, gr, gr * (0.6 + rand() * 0.5), rand, rand() < 0.5 ? "rgba(120,96,70,0.85)" : "rgba(205,185,150,0.8)", null); }
}
function fallenLeaves(c, q, rand) {                                                        // fallen leaves, singly or in a little drift
  for (let m = 0, n = 1 + Math.floor(rand() * 3); m < n; m++) {
    const lx = q.x + (rand() - 0.5) * 7, ly = q.y + (rand() - 0.5) * 4, len = 1.9 + rand() * 1.5, wd = len * (0.38 + rand() * 0.14), a = rand() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const tone = ["#a65b2a", "#c8873a", "#8a6a2a", "#7a8a3a", "#b5482a", "#d2a04a", "#6f5a2a"][Math.floor(rand() * 7)];
    const at = (u, v) => [lx + u * ca - v * sa, ly + (u * sa + v * ca) * 0.7];                    // leaf coordinates to the ground, foreshortened
    poly(c, [at(-len, 0), at(-len * 0.3, -wd), at(len * 0.5, -wd * 0.8), at(len, 0), at(len * 0.5, wd * 0.8), at(-len * 0.3, wd)], tone, "rgba(50,28,12,0.4)", 0.4);
    const e0 = at(-len, 0), e1 = at(len * 0.85, 0); line(c, e0[0], e0[1], e1[0], e1[1], "rgba(50,28,12,0.45)", 0.45);   // the midrib
  }
}
function fallenBranch(c, q, rand) {                                                        // a fallen branch: a bent stick with a side twig or two, the odd dead leaf still on it
  const a = rand() * 6.28, ca = Math.cos(a), sa = Math.sin(a), len = 7 + rand() * 6, bow = (rand() - 0.5) * len * 0.22;
  const at = (u, v) => [q.x + u * ca - v * sa, q.y + (u * sa + v * ca) * 0.7];                    // branch coordinates to the ground, foreshortened
  const parts = [[at(-len / 2, 0), at(0, bow), 0.8], [at(0, bow), at(len / 2, 0), 0.6]], tips = [];   // the stem, thicker at its broken end, then its twigs
  for (let m = 0, n = 1 + Math.floor(rand() * 2); m < n; m++) {
    const u = len * (rand() * 0.5 - 0.2), side = rand() < 0.5 ? -1 : 1, fork = 0.5 + rand() * 0.5, tl = len * (0.26 + rand() * 0.2), v0 = bow * (1 - Math.abs(u) / (len / 2));
    const tip = at(u + Math.cos(fork) * tl, v0 + side * Math.sin(fork) * tl); parts.push([at(u, v0), tip, 0.45]); tips.push([tip, a + side * fork]);
  }
  const bark = ["#7a5a3a", "#86654a", "#6b4e33"][Math.floor(rand() * 3)];
  for (const [p0, p1, wd] of parts) line(c, p0[0] + 0.5, p0[1] + 0.8, p1[0] + 0.5, p1[1] + 0.8, "rgba(40,22,10,0.32)", wd + 0.2);   // its shadow on the dirt
  for (const [p0, p1, wd] of parts) line(c, p0[0], p0[1], p1[0], p1[1], "#4c3824", wd + 0.5);                                    // the whole outline first, so no twig is ringed where it joins the stem
  for (const [p0, p1, wd] of parts) line(c, p0[0], p0[1], p1[0], p1[1], bark, wd);
  for (const [p0, p1] of parts.slice(0, 2)) line(c, p0[0] - 0.1, p0[1] - 0.15, p1[0] - 0.1, p1[1] - 0.15, "rgba(225,195,150,0.45)", 0.25);   // lit along its upper side
  for (const [[tx, ty], ta] of tips) if (rand() < 0.5) {                                                                          // a dead leaf still hanging on a twig's end
    const ll = 1.5 + rand() * 0.8, lw = ll * 0.45, cl = Math.cos(ta), sl = Math.sin(ta), lat = (u, v) => [tx + u * cl - v * sl, ty + (u * sl + v * cl) * 0.7];
    poly(c, [lat(0, 0), lat(ll * 0.7, -lw), lat(ll * 1.5, -lw * 0.8), lat(ll * 2, 0), lat(ll * 1.5, lw * 0.8), lat(ll * 0.7, lw)], ["#a65b2a", "#8a6a2a", "#b5482a", "#6f5a2a"][Math.floor(rand() * 4)], "rgba(50,28,12,0.4)", 0.4);
  }
}

// A rock of random shape: 4 to 8 corners at uneven distances, stretched and turned any way
function rockShape(c, x, y, rx, ry, rand, fill, stroke, lw = 0.6) {
  const n = 4 + Math.floor(rand() * 5), rot = rand() * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot), pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rand() - 0.5) * (Math.PI * 1.1 / n), k = 0.68 + rand() * 0.5, px = Math.cos(a) * rx * k, py = Math.sin(a) * ry * k;
    pts.push([x + px * cr - py * sr, y + px * sr + py * cr]);
  }
  poly(c, pts, fill, stroke, lw);
  return pts;
}

function strokePoly(c, pts, width, color) {
  c.lineCap = "round"; c.lineJoin = "round";
  c.strokeStyle = color; c.lineWidth = width;
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  c.stroke();
}

// A stream whose width changes along its length: muddy banks, deep water, a paler current,
// a sunlit centre, with pebbles, reeds and lily pads along the way.
// A lily pad floating on the water, foreshortened like everything on the ground: an uneven round leaf with a notch cut to its heart,
// veins fanning out from there, a darker edge and now and then a nibbled hole. Each pad differs, by numbers drawn from its own place.
const PAD_GREENS = ["#5faa4a", "#549c44", "#6aae4e", "#4e9440"];
function lilyPad(c, x, y, rad) {
  const r = rng(Math.floor(x * 31 + y * 17)), notch = r() * Math.PI * 2, gap = 0.25 + r() * 0.3, col = pick(PAD_GREENS, r);
  const at = (a, d) => [x + Math.cos(a) * rad * d, y + Math.sin(a) * rad * d * 0.62], heart = at(notch, 0.12);
  const sway = r() * 6.28, lobes = r() * 6.28;                              // its rim wanders in long, slow waves, with only a little raggedness: round, not cornered
  const edge = Array.from({ length: 26 }, (_, i) => { const a = notch + gap / 2 + (i / 25) * (Math.PI * 2 - gap); return at(a, 0.94 + Math.sin(a * 2 + sway) * 0.05 + Math.sin(a * 3 + lobes) * 0.035 + r() * 0.025); });
  poly(c, [heart, ...edge], col, tone(col, -0.16), 0.45);
  for (let i = 2; i < 26; i += 4) line(c, ...heart, heart[0] + (edge[i][0] - heart[0]) * 0.8, heart[1] + (edge[i][1] - heart[1]) * 0.8, tone(col, i < 13 ? -0.2 : 0.14), 0.4);
  if (r() < 0.5) circle(c, ...at(notch + 1.5 + r() * 3, 0.45 + r() * 0.25), 0.5 + r() * 0.4, tone(col, -0.4));
}
// A small still pond: an irregular blob of water with a muddy bank, lily pads, reeds and pebbles
export function pondOutline(p, scale = 1, extra = 0) {
  const n = p.wobble.length, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = p.wobble[i];
    pts.push([p.x + Math.cos(a) * (p.rx * k * scale + extra), p.y + Math.sin(a) * (p.ry * k * scale + extra)]);
  }
  return pts;
}
// A tongue of turf lying over a bank and just onto the water: the ground's own earth and grass, thin at both ends, with
// a ragged edge toward the water that ends in blades. at(u, d): the point a share u along it, d past the water's edge
// (less than 0: back on the land). Clip to the water first, so that no tongue reaches far out over it.
function turfTongue(c, at, steps, ds, rand) {
  const outer = [], inner = [], lobes = 1 + Math.floor(rand() * 2), turn = rand() * 6.3, deep = 1 + rand() * 4; let drift = rand();
  for (let k = 0; k <= steps; k++) {
    const u = k / steps; drift = Math.max(0.25, Math.min(1, drift + (rand() - 0.5) * 0.5));
    outer.push(at(u, -11 * ds));
    inner.push(at(u, (-8 + Math.sin(Math.PI * u) ** 0.7 * (8.5 + deep * (0.62 + 0.38 * Math.sin(u * Math.PI * lobes + turn))) * (0.6 + 0.4 * drift) * (0.7 + 0.3 * rand())) * ds));
  }
  c.lineCap = "round"; c.lineJoin = "round";
  c.beginPath(); inner.forEach(([x, y], n) => (n ? c.lineTo(x, y + 1.1) : c.moveTo(x, y + 1.1))); c.strokeStyle = "rgba(20,30,24,0.16)"; c.lineWidth = 1.4; c.stroke();   // its shade on the mud and the water
  poly(c, [...outer, ...inner.slice().reverse()], TURF_EARTH); c.fillStyle = turf; c.fill();
  c.beginPath(); inner.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = "rgba(62,122,44,0.55)"; c.lineWidth = 0.9; c.stroke();   // the darker underside of its edge
  inner.forEach(([x, y], n) => {                                                // blades along the edge, standing up and leaning out over the water
    if (rand() < 0.3) return;
    const [qx, qy] = at(n / steps, 1), [px, py] = at(n / steps, 0), inX = qx - px, inY = qy - py;
    const h = (1.2 + rand() * 2.6) * ds * (inY < 0 ? 1 : 0.15), lean = (inY < 0 ? 0.4 : 1) + rand() * (inY < 0 ? 1.4 : 2.4);
    line(c, x - inX * 1.2, y - inY * 1.2, x + inX * lean * ds + (rand() - 0.5), y + inY * lean * ds - h, pick(GREENS, rand), 0.8 * ds);
  });
  const spots = [];                                                             // where its own tufts grow: nearly always one or two, back from the water
  if (rand() < 0.92) for (let n = 0, most = 1 + Math.floor(rand() * 2.4); n < most; n++) spots.push(at(0.2 + rand() * 0.6, (-2 - rand() * 4.5) * ds));
  return spots;
}
function tongueTufts(c, spots, ds, rand) {                              // drawn once the clip is lifted, so they stand whole
  for (const [x, y] of spots) (rand() < 0.7 ? drawTuft : drawWeed)(c, x, y, (0.75 + rand() * 0.3) * ds, Math.floor(rand() * 4), rand);
}
function blobPath(c, pts) {                                             // closed smooth curve through the midpoints, added to the current path
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (i === 0) c.moveTo((pts[n - 1][0] + a[0]) / 2, (pts[n - 1][1] + a[1]) / 2);
    c.quadraticCurveTo(a[0], a[1], mx, my);
  }
  c.closePath();
}
function blob(c, pts, fill) {                                           // closed smooth curve through the midpoints
  c.fillStyle = fill; c.beginPath();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (i === 0) c.moveTo((pts[n - 1][0] + a[0]) / 2, (pts[n - 1][1] + a[1]) / 2);
    c.quadraticCurveTo(a[0], a[1], mx, my);
  }
  c.closePath(); c.fill();
}
function drawPond(c, p) {
  const rand = rng(p.seed);
  {                                                                     // the banks: uneven all the way round, never an even ring
    const br = rng(p.seed + 23);
    const wave = () => { const t = [2, 3, 5, 8, 13].map((k) => [k, br() * 6.3, (0.5 + br()) / Math.sqrt(k)]), sum = t.reduce((v, x) => v + x[2], 0); return (a) => t.reduce((v, [k, ph, amp]) => v + Math.sin(a * k + ph) * amp, 0) / sum * 1.8; };   // about -1 to 1, the same at 0 and a full turn
    const mud = wave(), base = pondOutline(p, 1, 0), n = base.length, SUB = 6;
    const ring = (reach) => {                                           // the water's own smooth edge, pushed out from the middle by reach(angle)
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = base[(i + n - 1) % n], q = base[i], b = base[(i + 1) % n], m0 = [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2], m1 = [(q[0] + b[0]) / 2, (q[1] + b[1]) / 2];
        for (let j = 0; j < SUB; j++) {
          const t = j / SUB, x = (1 - t) * (1 - t) * m0[0] + 2 * t * (1 - t) * q[0] + t * t * m1[0], y = (1 - t) * (1 - t) * m0[1] + 2 * t * (1 - t) * q[1] + t * t * m1[1];
          const dx = x - p.x, dy = y - p.y, l = Math.hypot(dx, dy) || 1, e = reach(Math.atan2(dy, dx));
          out.push([x + dx / l * e, y + dy / l * e]);
        }
      }
      return out;
    };
    poly(c, ring((a) => Math.max(1.5, Math.min(6, 3.75 + 2.25 * mud(a))) + (br() - 0.5) * 0.5), "rgba(92,74,51,0.75)");     // mud edge: a shelf that comes and goes
  }
  const tint = rng(p.seed + 91), hue = 205 - 15 * tint() + 7 * tint(), sat = 52 + (tint() - 0.5) * 14, lit = 37 + (tint() - 0.5) * 5 - Math.max(0, 205 - hue) * 0.3;   // (a greener water is darkened a little: teal looks brighter than blue at the same lightness)   // each pond's water is its own shade, from a greener teal to a deeper blue (rolled apart from the rest, so nothing else about the pond changes)
  blob(c, pondOutline(p, 1, 0), `hsl(${hue},${sat}%,${lit}%)`);         // deep water
  const g = c.createRadialGradient(p.x - p.rx * 0.2, p.y - p.ry * 0.3, 1, p.x, p.y, p.rx);
  g.addColorStop(0, `hsla(${hue - 3},${sat + 18}%,${lit + 33}%,0.6)`); g.addColorStop(0.6, `hsla(${hue - 1},${sat - 1}%,${lit + 15}%,0.5)`); g.addColorStop(1, `hsla(${hue},${sat}%,${lit}%,0)`);
  blob(c, pondOutline(p, 0.85, 0), g);                                  // sunlit shallows
  {                                                                     // turf creeping over the bank here and there
    const cr = rng(p.seed + 57), nw = p.wobble.length, mean = (p.rx + p.ry) / 2, ds = depthScale(p.y);
    const edge = (a, d) => { const t = ((a / (Math.PI * 2)) % 1 + 1) % 1 * nw, j = Math.floor(t), f = t - j, k = p.wobble[j] * (1 - f) + p.wobble[(j + 1) % nw] * f; return [p.x + Math.cos(a) * (p.rx * k - d), p.y + Math.sin(a) * (p.ry * k - d)]; };
    const spots = [];
    c.save(); c.beginPath(); c.rect(-200, -200, W + 400, H + 400); blobPath(c, pondOutline(p, 1, -3)); c.clip("evenodd");
    for (let a = cr() * 1.5; a < Math.PI * 2 - 0.3;) {
      const span = (14 + cr() * 26) * ds / mean;
      spots.push(...turfTongue(c, (u, d) => edge(a + u * span, d), Math.max(6, Math.round(span * mean / 1.6)), ds, cr));
      a += span + (12 + cr() * 28) / mean;
    }
    c.restore();
    tongueTufts(c, spots, ds, cr);
  }
  pondPads(p, rand).forEach(({ x: lx, y: ly, r: lr }, i) => {           // lily pads, one with a flower
    lilyPad(c, lx, ly, lr);
    if (i === 0) { for (let k = 0; k < 5; k++) { const fa = k * 1.26; ellipse(c, lx + Math.cos(fa) * 1.8, ly - 1 + Math.sin(fa) * 1.2, 1.6, 0.9, "#f8bbd0"); } circle(c, lx, ly - 1, 0.9, "#ffeb3b"); }
  });
  for (let i = 0; i < 5; i++) {                                         // reeds around the edge
    const a = rand() * Math.PI * 2, rx = p.x + Math.cos(a) * (p.rx + 4), ry = p.y + Math.sin(a) * (p.ry + 4);
    for (let k = -1; k <= 1; k++) line(c, rx, ry, rx + k * 2.5, ry - 9 - rand() * 5, "#4f7f2a", 1.5);
    if (rand() < 0.6) circle(c, rx, ry - 11, 1.2, "#6d4c41");
  }
  { // tufts and weeds crowding the bank all the way round, a few reeds standing in the shallows
    const edge = pondOutline(p, 1, 0), n = edge.length, clumps = Array.from({ length: 2 + Math.floor(rand() * 4) }, () => rand() * n), count = Math.round((p.rx + p.ry) * 0.55 * Math.min(1, (p.rx + p.ry) / 180));   // small ponds get far fewer
    for (let i = 0; i < count; i++) {
      const f = ((rand() < 0.8 ? clumps[Math.floor(rand() * clumps.length)] + (rand() + rand() - 1) * n * 0.07 : rand() * n) % n + n) % n, i0 = Math.floor(f) % n, i1 = (i0 + 1) % n, t = f - Math.floor(f);
      const ex = edge[i0][0] + (edge[i1][0] - edge[i0][0]) * t, ey = edge[i0][1] + (edge[i1][1] - edge[i0][1]) * t;
      const dx = ex - p.x, dy = ey - p.y, dl = Math.hypot(dx, dy) || 1, out = 2 + rand() * 11;
      const x = ex + (dx / dl) * out, y = ey + (dy / dl) * out * 0.8 + (rand() - 0.5) * 3, v = rand();
      if (v < 0.5) drawTuft(c, x, y, 0.9 + rand() * 0.4, Math.floor(rand() * TUFT_KINDS), rand);
      else if (v < 0.9) drawWeed(c, x, y, 0.9 + rand() * 0.4, Math.floor(rand() * WEED_KINDS), rand);
      else { const h = 12 + rand() * 6, lean = (rand() - 0.5) * 4; line(c, x, y, x + lean, y - h, "#5a8a30", 1.3); line(c, x + lean, y - h, x + lean, y - h - 4, "#6d4c41", 2.2); }   // a cattail
    }
  }
  for (let i = 0; i < 6; i++) {                                         // pebbles on the bank
    const a = rand() * Math.PI * 2, d = 2 + rand() * 5;
    circle(c, p.x + Math.cos(a) * (p.rx + d), p.y + Math.sin(a) * (p.ry + d), 1 + rand() * 1.5, rand() < 0.5 ? "#9e9e9e" : "#c2b280");
  }
}

// ---------- Small plants (shared by road edges, water banks and open grass) ----------
const SMALL_PLANT_SCALE = 0.7; // keep ground plants subordinate to animals and buildings
function beginSmallPlant(c, x, y) {
  c.save();
  c.translate(x, y);
  c.scale(SMALL_PLANT_SCALE, SMALL_PLANT_SCALE);
  c.translate(-x, -y);
}
const GREENS = ["#44772d", "#528834", "#356926", "#5b903b", "#3e6929"];   // deeper than the turf they stand on, so they read against it
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
export const TUFT_KINDS = 4, WEED_KINDS = 4;
// Small plants are lit from the top left like everything else and stand on the ground: each throws a little shadow at
// its foot, its far blades and leaves are darker than its near ones, and a flower's head is a disc seen a little from above.
const tone = (hex, k) => {                                   // a darker (k < 0) or lighter (k > 0) shade of a #rgb or #rrggbb colour
  const h = hex.length === 4 ? [...hex.slice(1)].map((ch) => ch + ch).join("") : hex.slice(1), to = k < 0 ? 0 : 255, a = Math.abs(k);
  return "#" + [0, 2, 4].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - a) + to * a).toString(16).padStart(2, "0")).join("");
};
const HEAD_SQUASH = 0.62;                                    // how flat a flower's disc looks from this viewpoint
const plantShade = (c, x, y, rx) => ellipse(c, x + rx * 0.3, y + 0.5, rx * 1.12, Math.max(1, rx * 0.42), `rgba(${SHADOW_STYLE.color},${SHADOW_STYLE.ring.opacity})`);   // a small plant's shadow: one tone, the outer one of the two-tone shadows
function blade(c, x, y, tx, ty, w, col) {                    // a tapering blade that bends on its way up, edged in a darker shade of its own green
  const mx = x + (tx - x) * 0.3, my = y + (ty - y) * 0.62;
  c.beginPath(); c.moveTo(x - w / 2, y); c.quadraticCurveTo(mx - w * 0.35, my, tx, ty); c.quadraticCurveTo(mx + w * 0.35, my, x + w / 2, y); c.closePath();
  c.fillStyle = col; c.fill();
  c.strokeStyle = tone(col, -0.28); c.lineWidth = Math.min(0.45, w * 0.28); c.lineJoin = "round"; c.stroke();
}
function leaf(c, ax, ay, bx, by, wid, col) {                 // a leaf from its stalk a to its tip b: the half turned up is lit, the half turned down is dark
  const l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l * wid, ny = (bx - ax) / l * wid, mx = (ax + bx) / 2, my = (ay + by) / 2;
  const up = ny < 0 ? 1 : -1;
  poly(c, [[ax, ay], [mx - nx, my - ny], [bx, by], [mx + nx, my + ny]], null, tone(col, -0.45), 0.5);   // its edge, a darker shade of its own green, showing round the two halves laid over it
  poly(c, [[ax, ay], [mx - nx * up, my - ny * up], [bx, by]], tone(col, -0.22));
  poly(c, [[ax, ay], [mx + nx * up, my + ny * up], [bx, by]], tone(col, 0.12));
}
function flowerHead(c, x, y, rad, petals, rot, petal, heart) {   // a ring of petals round a domed heart, seen a little from above: the petals' undersides show below
  const ring = (dy, col) => { for (let i = 0; i < petals; i++) { const a = rot + (i / petals) * Math.PI * 2; ellipse(c, x + Math.cos(a) * rad, y + dy + Math.sin(a) * rad * HEAD_SQUASH, rad * 0.75, rad * 0.75 * HEAD_SQUASH, col); } };
  ring(rad * 0.38, tone(petal, -0.3)); ring(0, petal);
  ellipse(c, x, y + rad * 0.1, rad * 0.63, rad * 0.63 * HEAD_SQUASH + rad * 0.12, tone(heart, -0.25));
  ellipse(c, x, y - rad * 0.06, rad * 0.63, rad * 0.63 * HEAD_SQUASH, heart);
  ellipse(c, x - rad * 0.2, y - rad * 0.16, rad * 0.22, rad * 0.14, tone(heart, 0.5));
}
// Grass tufts: 0 a fan of curved blades, 1 a seeding grass with tiny golden heads, 2 a low dense clump, 3 a clover patch
function drawTuft(c, x, y, s, v, r) {
  beginSmallPlant(c, x, y);
  const col = pick(GREENS, r);
  if (v === 0) {
    const blades = 4 + Math.floor(r() * 4), h = (5 + r() * 6) * s;
    plantShade(c, x, y, (2 + blades * 0.7) * s);
    for (const near of [0, 1]) for (let q = 0; q < blades; q++) {                    // the far blades first, darker and a little taller
      if ((q % 2 === 0) !== !near) continue;
      const lean = (q - (blades - 1) / 2) * (1.4 + r() * 0.8) * s + (r() - 0.5) * 2;
      blade(c, x + lean * 0.25, y + (near ? 0.7 : -0.8), x + lean, y - h * (0.65 + r() * 0.5) - (near ? 0 : 0.8), 1.7 * s, tone(col, near ? 0.16 : -0.08));
    }
  } else if (v === 1) {
    const n = 3 + Math.floor(r() * 3);
    plantShade(c, x, y, (2 + n * 0.6) * s);
    for (let q = 0; q < 4; q++) blade(c, x + (q - 1.5) * 1.1 * s, y + (q % 2 ? 0.6 : -0.5), x + (q - 1.5) * 2.6 * s, y - (3 + r() * 2.5) * s, 1.5 * s, tone(col, q % 2 ? 0.08 : -0.18));   // short leaves at its foot
    for (let q = 0; q < n; q++) {
      const lean = (q - (n - 1) / 2) * 2.4 * s + (r() - 0.5) * 2, h = (9 + r() * 6) * s, far = q % 2 === 0;
      blade(c, x + lean * 0.15, y + (far ? -0.5 : 0.5), x + lean, y - h, 1.8 * s, "#4f6b28");                                           // the stalk's darker edge, then the stalk
      blade(c, x + lean * 0.15, y + (far ? -0.5 : 0.5), x + lean, y - h, 1.1 * s, far ? "#73913c" : "#8aa84a");
      ellipse(c, x + lean + 0.3 * s, y - h - 1.3 * s, 1.1 * s, 2.3 * s, far ? "#a98c30" : "#b4963a", "#7a6220", 0.4 * s);               // the seed head, edged in a darker gold: shaded on the right, lit on the left
      ellipse(c, x + lean - 0.25 * s, y - h - 1.7 * s, 0.7 * s, 1.9 * s, far ? "#cfb046" : "#e2c458");
    }
  } else if (v === 2) {
    const n = 8 + Math.floor(r() * 6);
    plantShade(c, x, y, 4.6 * s);
    ellipse(c, x, y - 0.6 * s, 3.6 * s, 1.7 * s, tone(col, -0.12));                                                                   // the dark heart of the clump
    for (const near of [0, 1]) for (let q = 0; q < n; q++) {
      const a = -Math.PI / 2 + (r() - 0.5) * 2.2, h = (3 + r() * 4) * s, bx = x + (r() - 0.5) * 5 * s;
      if ((q % 2 === 0) !== !near) continue;
      blade(c, bx, y + (near ? 0.8 : -0.7), x + Math.cos(a) * h * 1.2, y + Math.sin(a) * h - (near ? 0 : 0.7), 1.5 * s, tone(pick(GREENS, r), near ? 0.22 : -0.04));
    }
  } else {
    const n = 3 + Math.floor(r() * 4), leaves = [];
    for (let q = 0; q < n; q++) leaves.push({ px: x + (r() - 0.5) * 12 * s, py: y + (r() - 0.5) * 5 * s });
    leaves.sort((a, b) => a.py - b.py);
    for (const { px, py } of leaves) ellipse(c, px + 0.9 * s, py + 0.3, 3.2 * s, 1.3 * s, "rgba(16,44,12,0.28)");                    // each leaf's shadow on the grass under it
    for (const { px, py } of leaves) {
      line(c, px, py, px, py - 3 * s, "#3f7430", 0.9);
      for (let k = 0; k < 3; k++) {                                                                                                // three leaflets held flat, their undersides showing below
        const a = -Math.PI / 2 + (k - 1) * 0.9, lx = px + Math.cos(a) * 1.7 * s, ly = py - 3 * s + Math.sin(a) * 1.7 * s * 0.75;
        ellipse(c, lx, ly + 0.6 * s, 1.5 * s, 1.15 * s, "#3d7a2c");
        ellipse(c, lx, ly, 1.5 * s, 1.1 * s, k === 1 ? "#6aa845" : "#58a03c", "#2f6324", 0.35 * s);
        ellipse(c, lx - 0.4 * s, ly - 0.3 * s, 0.6 * s, 0.4 * s, "#8cc462");
      }
    }
  }
  c.restore();
}
// Weeds: 0 tall and leafy, sometimes flowering; 1 a fern with arching fronds; 2 a thistle with a purple head; 3 a dandelion with its seed puff
function drawWeed(c, x, y, s, v, r) {
  beginSmallPlant(c, x, y);
  const col = pick(GREENS, r);
  if (v === 0) {
    const h = (10 + r() * 9) * s, lean = (r() - 0.5) * 6;
    plantShade(c, x, y, 3.4 * s);
    blade(c, x, y, x + lean, y - h, 1.8 * s, col);
    for (let q = 1; q <= 3; q++) { const t = q / 4, lx = x + lean * t, ly = y - h * t, d = (q % 2 ? 1 : -1) * (3 + r() * 2) * s; leaf(c, lx, ly, lx + d * 1.25, ly - (3 + r() * 2) * s, 1.25 * s, col); }
    if (r() < 0.3) flowerHead(c, x + lean, y - h, 1.5 * s, 5, r() * 3, pick(["#ffeb3b", "#ffffff", "#f48fb1", "#ce93d8"], r), "#f9a825");
  } else if (v === 1) {                                                             // a small fern: a few fronds standing up from one foot and arching outward, each a rib with paired leaflets, shorter toward its tip
    plantShade(c, x, y, 5 * s);
    for (const lean of fanOf(r, 5 + Math.floor(r() * 2), 1.6)) {                    // the outer fronds first, the upright ones over them
      const at = bend(x, y, lean, (9 + r() * 4) * s, (1 + Math.abs(lean) * 2.5) * s), lit = tone(col, lean < 0 ? 0.3 : 0.14), dark = tone(col, -0.08);
      trail(c, at, tone(col, -0.35), 0.7 * s);
      for (let t = 0.2; t < 1; t += 0.13) {
        const [px, py] = at(t), [qx, qy] = at(t + 0.05), along = Math.atan2(qy - py, qx - px), l = 2.3 * (1 - t * 0.6) * s;
        for (const side of [-1, 1]) { const a = along + side * 1.1; leafDab(c, px + Math.cos(a) * l * 0.8, py + Math.sin(a) * l * 0.8, l, side * Math.cos(along) > 0 ? dark : lit, a, 0.36); }   // the leaflets hanging under the rib are in its shade
      }
    }
  } else if (v === 2) {
    const h = (11 + r() * 7) * s;
    plantShade(c, x, y, 4 * s);
    line(c, x, y, x, y - h, "#35591f", 2.2); line(c, x, y, x, y - h, "#5a8a3a", 1.6); line(c, x + 0.5, y, x + 0.5, y - h, "#3f6a2c", 0.6);   // the stem over its darker edge, its right side in shade
    for (const d of [-1, 1]) { leaf(c, x, y - h * 0.22, x + d * 5 * s, y - h * 0.42, 1.5 * s, "#6f9a4a"); leaf(c, x, y - h * 0.48, x + d * 4 * s, y - h * 0.7, 1.3 * s, "#6f9a4a"); }
    for (let k = -2; k <= 2; k++) line(c, x + k * 0.9 * s, y - h - 2 * s, x + k * 1.4 * s, y - h - 5 * s, k > 0 ? "#9a78bd" : "#c6a5e0", 1);   // the purple brush, lit from the left
    circle(c, x, y - h - 1 * s, 2.6 * s, "#6f4f92", "#4a3368", 0.45 * s);                                                            // the head: a ball edged in a deeper purple, dark below and to the right
    circle(c, x - 0.5 * s, y - h - 1.5 * s, 2 * s, "#8e6bb0");
    circle(c, x - 1 * s, y - h - 2.1 * s, 0.8 * s, "#b995d6");
    ellipse(c, x, y - h + 1.6 * s, 2.8 * s, 1.6 * s, "#47802f", "#2c5520", 0.45 * s);                                                // the green cup under it
    ellipse(c, x - 0.4 * s, y - h + 1.2 * s, 2.2 * s, 1.1 * s, "#5f9e3d");
  } else {
    const h = (8 + r() * 5) * s, lean = (r() - 0.5) * 3;
    plantShade(c, x, y, 5 * s);
    for (let q = -1; q <= 1; q++) leaf(c, x, y, x + q * 5.4 * s, y - (q ? 2.6 : 3.4) * s, 1.3 * s, "#5f9e3d");                        // the rosette of leaves flat on the ground
    line(c, x, y, x + lean, y - h, "#6aa845", 1.2); line(c, x + 0.4, y, x + lean + 0.4, y - h, "#4b8232", 0.5);
    const hx = x + lean, hy = y - h;
    if (r() < 0.55) {                                                                                                                // in flower: a flat golden disc, its underside showing
      ellipse(c, hx, hy + 1.1 * s, 3.3 * s, 3.3 * s * HEAD_SQUASH, "#c79a00");
      for (let k = 0; k < 10; k++) { const a = k * 0.628; line(c, hx, hy, hx + Math.cos(a) * 3.4 * s, hy + Math.sin(a) * 3.4 * s * HEAD_SQUASH, "#ffeb3b", 1); }
      ellipse(c, hx, hy, 2.3 * s, 2.3 * s * HEAD_SQUASH, "#ffd600"); ellipse(c, hx - 0.6 * s, hy - 0.4 * s, 0.9 * s, 0.5 * s, "#fff59d");
    } else {                                                                                                                         // gone to seed: a soft ball, brighter at the top left
      for (let k = 0; k < 9; k++) { const a = k * 0.7; line(c, hx, hy, hx + Math.cos(a) * 3.8 * s, hy + Math.sin(a) * 3.8 * s, "rgba(255,255,255,0.8)", 0.8); }
      circle(c, hx, hy, 2.9 * s, "rgba(200,208,214,0.55)"); circle(c, hx - 0.5 * s, hy - 0.5 * s, 2.2 * s, "rgba(255,255,255,0.7)"); circle(c, hx - 1 * s, hy - 1 * s, 0.9 * s, "rgba(255,255,255,0.9)");
    }
  }
  c.restore();
}

// ---------- Footing ----------
// How a building meets the ground: it stands on a patch of worn earth with a dark line where it touches, and grass
// and small stones gather round its foot. The foot runs from x - half to x + half at height y, and on a
// round building bows toward the viewer by `bow` in the middle; the look is fixed by the spot it stands on.
// footingUnder is drawn before the building and footingOver after it.
const few = (count, thin) => (thin < 1 ? Math.round(count * thin) : count);   // a thinned count, which may come to none
const footSeed = (x, y) => Math.floor(x * 13 + y * 7) + 1;
function earthPatch(c, x, y, rx, ry, fill, rough, lobe = null) {   // a rough oval, a little fuller than an ellipse at its ends; lobe [dx, dy, rx, ry, blend]: a second oval below it, run into it in one smooth outline (blend: how far the corner between them is rounded off)
  const full = (v) => Math.sign(v) * Math.abs(v) ** 0.85, lumps = (a) => 1 + rough.reduce((sum, [amp, phase], n) => sum + amp * Math.sin(a * (n + 2) + phase), 0);
  const paint = (outline) => { c.beginPath(); for (const [px, py] of outline) c.lineTo(px, py); c.closePath(); c.fillStyle = fill; c.fill(); return outline; };
  const oval = (cx, cy, ox, oy) => paint(Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2, k = lumps(a); return [cx + full(Math.cos(a)) * ox * k, cy + full(Math.sin(a)) * oy * k]; }));
  if (!lobe) return [oval(x, y, rx, ry)];
  const [ldx, dy, lrx, lry, blend = 5] = lobe, lo = y + dy - lry, hi = y + ry; // where the two overlap, top to bottom
  if (hi - lo < 2) return [oval(x, y, rx, ry), oval(x + ldx, y + dy, lrx, lry)];   // they do not meet: two patches
  const oy = (lo + hi) / 2, ox = x + ldx / 2;                                                  // seen from a point inside both, the outline is the farther of the two edges, the corner between them rounded off
  const reach = (cx, cy, a, b, dx, dy2) => { const A = (dx / a) ** 2 + (dy2 / b) ** 2, B = 2 * ((ox - cx) * dx / (a * a) + (oy - cy) * dy2 / (b * b)), C = ((ox - cx) / a) ** 2 + ((oy - cy) / b) ** 2 - 1; return (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A); };
  return [paint(Array.from({ length: 120 }, (_, i) => {
    const a = i / 120 * Math.PI * 2, dx = Math.cos(a), dy2 = Math.sin(a), r1 = reach(x, y, rx, ry, dx, dy2), r2 = reach(x + ldx, y + dy, lrx, lry, dx, dy2), m = Math.max(r1, r2);
    const r = (m + Math.log(Math.exp((r1 - m) / blend) + Math.exp((r2 - m) / blend)) * blend) * lumps(a);
    return [ox + dx * r, oy + dy2 * r];
  }))];
}
// Points all the way round an outline, close together. Blades rooted just below them stand over the near edge from the grass in front, and
// along the far edge and the sides on the edge of the earth itself, so the grass ends raggedly all round
function alongEdge(outline, r) {
  const roots = [];
  outline.forEach(([ax, ay], i) => { const [bx, by] = outline[(i + 1) % outline.length], l = Math.hypot(bx - ax, by - ay); for (let d = r() * 0.5; d < l; d += 0.3 + r() * 0.5) roots.push([ax + (bx - ax) * d / l, ay + (by - ay) * d / l]); });
  return roots;
}
export function footingUnder(c, x, y, half, bow = 0, lobe = null, seed = footSeed(x, y), thin = 1, size = 1, coarse = false, world = [x, y, 1]) {   // size: how big its grass grows (smaller beside finely built walls); coarse: rough, stony earth (a home's); world: where x, y lies on the map, and how many map px to one of c's units
  // lobe [dx, dy, rx, ry, blend]: more worn earth below the foot (the palace's fountain stands on it), joined on smoothly
  const r = rng(seed);
  const rough = Array.from({ length: 6 }, (_, n) => [(0.03 + r() * 0.05) / (1 + n * 0.25), r() * 7]);   // lumps of several sizes, shared by both layers so the drier middle follows the rim
  const bare = earthPatch(c, x, y + 1, half * 1.05 + 9.5, 5.6 + half * 0.11 + bow, "#96805a", rough, lobe);   // bare earth
  earthPatch(c, x + 1, y + 1, half + 1, 3 + half * 0.06 + bow * 0.8, "#a68f66", rough, lobe && [lobe[0], lobe[1], lobe[2] - 9, lobe[3] - 5, lobe[4]]);              // its drier middle
  if (coarse) {                                                                                      // trodden, stony ground: clods, dry scuffs, cracks and small stones
    const g = rng(seed + 5), many = Math.max(0.7, Math.min(2, half / 28));
    const grounds = [[x, y + 1, half * 1.05 + 9.5, 5.6 + half * 0.11 + bow, 1], ...(lobe ? [[x + lobe[0], y + 1 + lobe[1], lobe[2], lobe[3], 0.6]] : [])];
    for (const [cx, cy, rx, ry, share] of grounds) {
      const spot = (reach = 0.88) => { const a = g() * Math.PI * 2, d = Math.sqrt(g()) * reach; return [cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d]; };
      for (let n = 0; n < 7 * many * share; n++) { const [px, py] = spot(); ellipse(c, px, py, 2 + g() * 3, 0.8 + g() * 1, `rgba(214,196,150,${0.16 + g() * 0.14})`); }           // dry, paler scuffs
      for (let n = 0; n < 14 * many * share; n++) { const [px, py] = spot(0.95); ellipse(c, px, py, 0.7 + g() * 1.5, 0.45 + g() * 0.7, `rgba(66,48,28,${0.22 + g() * 0.2})`); }      // clods and dark specks
      for (let n = 0; n < 4 * many * share; n++) {                                                                                                                                // short cracks
        const [px, py] = spot(0.8), a = (g() - 0.5) * 1.2, l = 2 + g() * 3.5, mx = px + Math.cos(a) * l * 0.5 + (g() - 0.5), my = py + Math.sin(a) * l * 0.3 + (g() - 0.5) * 0.6;
        c.strokeStyle = "rgba(58,42,24,0.42)"; c.lineWidth = 0.5; c.lineCap = "round"; c.beginPath(); c.moveTo(px, py); c.lineTo(mx, my); c.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l * 0.6); c.stroke();
      }
      for (let n = 0; n < 8 * many * share; n++) {                                                                                                                                // small stones, lit from the top left
        const [px, py] = spot(0.92), pr = 0.7 + g() * 1.1, col = ["#8d877a", "#a59c88", "#74706a", "#b9ab8e"][Math.floor(g() * 4)];
        ellipse(c, px + pr * 0.25, py + pr * 0.3, pr, pr * 0.5, "rgba(30,22,12,0.3)");
        ellipse(c, px, py, pr, pr * 0.62, col, "rgba(40,34,26,0.5)", 0.4);
        ellipse(c, px - pr * 0.25, py - pr * 0.18, pr * 0.4, pr * 0.22, "rgba(255,250,235,0.35)");
      }
    }
  }
  const blades = new Path2D();                                                                       // the grass stands raggedly all round its edge: each blade is the ground's own grass from just in front of it,
  for (const outline of bare) edgeBlades(alongEdge(outline, r), r, blades);                          // as along the roads, so it has that grass's every shade and runs into the turf without a seam
  if (ground) { c.save(); c.clip(blades); c.translate(x, y); c.scale(1 / world[2], 1 / world[2]); c.translate(-world[0], -world[1]); c.drawImage(ground, 0, -EDGE_REACH, W, H); c.restore(); }
  ellipse(c, x, y, half + 1.5, 1.6 + half * 0.03 + bow, "rgba(20,14,8,0.4)");                        // the dark line where the building touches
  for (const side of [-1, 1]) for (let n = 0; n < few(1 + r() * 2.5, thin); n++) drawTuft(c, x + side * (half + r() * 5), y - r() * (4 + half * 0.08), (0.7 + r() * 0.6) * size, Math.floor(r() * TUFT_KINDS), r);   // grass up each side, tucked behind the wall
}
// The grass at a foot never changes, so where it is drawn every frame (round a tower, a gate post) it is painted once into a small picture and that is laid down
// instead: some two hundred blades to a foot would otherwise be filled again each frame. One picture per foot and sharpness (in quarter steps), dropped in bulk when they pile up.
const keptGrass = new Map();
export function footingOverKept(c, x, y, half, bow = 0, gap = 0, thin = 1, size = 1) {
  const m = c.getTransform(), S = Math.ceil(Math.hypot(m.a, m.b) * 4) / 4;
  if (!(S > 0)) { footingOver(c, x, y, half, bow, gap, thin, size); return; }
  const key = [x, y, half, bow, gap, thin, size, S].join();
  let pic = keptGrass.get(key);
  if (!pic) {
    if (keptGrass.size > 500) keptGrass.clear();
    const side = half + 22, up = 30, down = 18 + half * 0.08 + bow, canvas = createCanvas(Math.ceil(side * 2 * S), Math.ceil((up + down) * S)), k = canvas.getContext("2d");   // room for the tallest seeding grass
    k.setTransform(S, 0, 0, S, (side - x) * S, (up - y) * S);
    footingOver(k, x, y, half, bow, gap, thin, size);
    keptGrass.set(key, pic = { canvas, side, up, w: canvas.width / S, h: canvas.height / S });
  }
  c.drawImage(pic.canvas, x - pic.side, y - pic.up, pic.w, pic.h);
}
// gap: half the width of a doorway in the middle of the foot, left clear
export function footingOver(c, x, y, half, bow = 0, gap = 0, thin = 1, size = 1) {   // thin < 1: less and smaller grass, where the foot itself should show
  const r = rng(footSeed(x, y) + 5), front = (dx) => y + bow * Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(dx) / half) ** 2));
  const depth = 3 + half * 0.08, spread = () => (r() - 0.5) * 2 * (half + 7);
  for (let n = 0; n < 4 + half / 5; n++) { const dx = spread(); ellipse(c, x + dx, front(dx) + 1.5 + r() * depth, 0.7 + r() * 1.3, 0.5 + r() * 0.7, pick(["#8d8a82", "#b5b0a6", "#6f6b64"], r)); }   // small stones on the earth
  for (let n = 0; n < few(r() * 2.5 + half / 30, thin); n++) { const dx = spread(); drawTuft(c, x + dx, front(dx) + 2 + r() * depth, (0.6 + r() * 0.4) * size, Math.floor(r() * TUFT_KINDS), r); }                // the odd tuft growing out of it
  for (let n = 0; n < few(2 + half / 4, thin); n++) {                               // grass against the foot, in clumps with bare gaps between
    const dx = (r() - 0.5) * 2 * (half + 3), s = (0.7 + r() * 0.6) * (thin < 1 ? 0.8 : 1) * size, v = r() < 0.75 ? (r() < 0.5 ? 0 : 2) : (r() < 0.5 ? 1 : 3);
    if (Math.abs(dx) >= gap) drawTuft(c, x + dx, front(dx) + 0.5 + r() * 1.5, s, v, r);
  }
}

// How crowded plants are along a stretch of bank or verge: bunched into clumps with bare gaps between, never even.
// Returns one 0..1 density per sample.
function patchyField(rand, len) {
  const ph = [rand() * 6.3, rand() * 6.3, rand() * 6.3], f = [0.07 + rand() * 0.05, 0.19 + rand() * 0.1, 0.47 + rand() * 0.2];
  return Array.from({ length: len }, (_, i) => {
    const v = (Math.sin(i * f[0] + ph[0]) + Math.sin(i * f[1] + ph[1]) * 0.7 + Math.sin(i * f[2] + ph[2]) * 0.4) / 2.1;
    const t = Math.max(0, Math.min(1, (v + 0.1) / 0.7));
    return t * t * (3 - 2 * t);
  });
}

// Where one kind of thing lies along a road: long stretches of it, thinning out at their ends, with about a third of the way left clear.
// Returns one 0..1 density per sample.
function stretchField(rand, len) {
  const ph = [rand() * 6.3, rand() * 6.3], f = [0.02 + rand() * 0.02, 0.06 + rand() * 0.04];
  return Array.from({ length: len }, (_, i) => {
    const t = Math.max(0, Math.min(1, ((Math.sin(i * f[0] + ph[0]) + Math.sin(i * f[1] + ph[1]) * 0.6) / 1.6 + 0.3) / 0.45));
    return t * t * (3 - 2 * t);
  });
}

// The shape of a river: its points, their sideways normals, its wandering banks, and a tracer for the band of
// ground or water between the banks
const RIVER_SUB = 4;                                             // a bank is followed in this many steps between one river point and the next (the points are some 30 apart)
function riverShape(r) {
  const pts = r.points;
  // Smooth sideways normals at every point (average of the two neighbouring segments)
  const normals = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return { x: -dy / l, y: dx / l };
  });
  // Each bank wanders on its own: smooth, uneven noise so the water's edge bulges and pinches like real
  // ground (coves, small points, a muddy shelf that comes and goes), never a clean ribbon
  const nz = (seed) => {
    const r2 = rng(seed), f = [0.5 + r2() * 0.4, 1.3 + r2() * 0.8, 2.6 + r2() * 1.2], ph = f.map(() => r2() * 6.3), amp = 0.6 + r2() * 0.7;
    let v = pts.map((_, i) => (Math.sin(i * f[0] + ph[0]) * 0.55 + Math.sin(i * f[1] + ph[1]) * 0.33 + Math.sin(i * f[2] + ph[2]) * 0.17 + (r2() - 0.5) * 0.9) * amp);
    for (let pass = 0; pass < 4; pass++) v = v.map((x, i) => (v[Math.max(0, i - 1)] + 2 * x + v[Math.min(v.length - 1, i + 1)]) / 4);   // smoothed, so the edge flows with no kinks
    return v.map((x) => x * 1.5);
  };
  const sd = Math.floor(pts[0].x * 3 + pts[0].y * 5) + 13;
  // A tributary narrows to nothing as it runs into its river: full width where its middle crosses the river's bank, a point at the river's
  // middle. So it never ends in a square cut inside the river, and none of it reaches across to the far bank.
  const mouth = pts.map((p, i) => {
    if (!r.parent) return 1;
    if (i === pts.length - 1) return 0;
    const q = closestPointOnPath(r.parent.points, p);
    let near = r.parent.points[0];
    for (const pp of r.parent.points) if (Math.hypot(pp.x - q.x, pp.y - q.y) < Math.hypot(near.x - q.x, near.y - q.y)) near = pp;
    return Math.min(1, q.d / (near.w / 2));
  });
  const nzL = nz(sd), nzR = nz(sd + 1), mudL = nz(sd + 2), mudR = nz(sd + 3);
  // The fine roughness of each bank, one value for every short step along it: a swell some 20 long with a shorter bite on top
  const fine = (seed) => {
    const r2 = rng(seed), n = (pts.length - 1) * RIVER_SUB + 1;
    const wave = (step, amp) => { const k = Array.from({ length: Math.ceil(n / step) + 2 }, () => (r2() * 2 - 1) * amp); return (j) => { const t = j / step, a = Math.floor(t), f = t - a, e = f * f * (3 - 2 * f); return k[a] * (1 - e) + k[a + 1] * e; }; };
    const swell = wave(3.2, 2.4), bite = wave(1.4, 1.3);
    return Array.from({ length: n }, (_, j) => swell(j) + bite(j));
  };
  const fineL = fine(sd + 4), fineR = fine(sd + 5);
  // Add to the current path the band between the two banks, scaled to a fraction of the local width, shifted sideways if asked
  // (`near` thins what lies beyond the water's edge on the bank nearer the viewer: that bank is seen from behind, so less of its face shows)
  const trace = (c, scale, extra = 0, shift = 0, mud = 0, near = 1) => {
    const sc = (i) => (typeof scale === "function" ? scale(i) : scale);
    const rim = (i, wander, side) => (extra + (mud ? mud * (1 + wander[i]) : 0)) * (1 - (1 - near) * Math.max(0, side * normals[i].y));
    const offL = (i) => mouth[i] * (pts[i].w * sc(i) / 2 + shift + nzL[i] * 5 * Math.min(1, sc(i) + 0.3) + rim(i, mudL, 1));
    const offR = (i) => -mouth[i] * (pts[i].w * sc(i) / 2 - shift + nzR[i] * 5 * Math.min(1, sc(i) + 0.3) + rim(i, mudR, -1));
    // Each bank is a curve through its points, not straight runs between them, so no corner shows however sharply
    // the river turns. The points are far apart, so the curve is followed in short steps and each step is nudged in
    // or out by the bank's own fine roughness: little bites and lumps on top of the long coves and points.
    const bank = (off, fine, side) => {
      const P = pts.map((p, i) => { const o = off(i); return [p.x + normals[i].x * o, p.y + normals[i].y * o]; }), last = pts.length - 1, out = [];
      for (let i = 0; i < last; i++) {
        const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(last, i + 2)], k = Math.min(1, sc(i) + 0.3) * side * Math.min(mouth[i], mouth[i + 1]);
        for (let j = 0; j < RIVER_SUB; j++) {
          const t = j / RIVER_SUB, t2 = t * t, t3 = t2 * t, f = fine[i * RIVER_SUB + j] * k, nx = normals[i].x + (normals[i + 1].x - normals[i].x) * t, ny = normals[i].y + (normals[i + 1].y - normals[i].y) * t;
          const at = (d) => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t3);
          out.push([at(0) + nx * f, at(1) + ny * f]);
        }
      }
      out.push(P[last]);
      return out;
    };
    const run = (line, first) => {
      if (first) c.moveTo(...line[0]); else c.lineTo(...line[0]);
      for (let i = 1; i < line.length - 1; i++) c.quadraticCurveTo(line[i][0], line[i][1], (line[i][0] + line[i + 1][0]) / 2, (line[i][1] + line[i + 1][1]) / 2);
      c.lineTo(...line[line.length - 1]);
    };
    run(bank(offL, fineL, 1), true);
    run(bank(offR, fineR, -1).reverse(), false);
    c.closePath();
  };
  return { pts, normals, nzL, nzR, sd, trace };
}

// The water lightens toward the middle of a river in soft, wavering layers. Each is one opaque colour (what the old
// see-through washes added up to), so where a tributary runs into its river the same layer of both simply merges
const SHALLOWS = [
  { width: 0.86, sway: 0.05, wave: 0.7, shift: 1, color: "#3878a4" },
  { width: 0.68, sway: 0.07, wave: 0.9, shift: 2, color: "#4084b2" },
  { width: 0.46, sway: 0.08, wave: 1.1, shift: 2.5, color: "#5497c2" },
  { width: 0.22, sway: 0.06, wave: 1.4, shift: 2.5, color: "#6facd2" },
];
const NEAR_MUD = 0.6;                                            // the nearer bank shows this much of the far bank's mud
const RIVER_PASSES = 3 + SHALLOWS.length + 1;                     // banks, wet rim, deep water, each layer of the shallows, then the details

// One river, one pass at a time (see RIVER_PASSES): every river gets a pass before any gets the next, so the banks
// lie under all the water and each layer of water runs unbroken from a tributary into its river
function drawRiver(c, r, rand, pass) {
  const { pts, normals, nzL, nzR, sd, trace } = riverShape(r);
  const band = (scale, color, extra, shift, mud, near) => { c.fillStyle = color; c.beginPath(); trace(c, scale, extra, shift, mud, near); c.fill(); };
  if (pass === 0) {
    band(1, "rgba(70,58,38,0.7)", 2.2, 0, 1.8, NEAR_MUD);                 // wet soil
    band(1, "#5c4a33", 1, 0, 1.5, NEAR_MUD);                            // muddy bank, a shelf that comes and goes
    for (let i = 0; i < pts.length - 1; i++) {                       // muddy slumps, sandy spits and wet stones strewn along both banks
      for (const side of [1, -1]) {
        if (rand() < 0.45) continue;
        const p = pts[i], n = normals[i], o = side * (p.w / 2 + 1 + rand() * 7), x = p.x + n.x * o, y = p.y + n.y * o, k = rand();
        if (k < 0.4) ellipse(c, x, y, 3 + rand() * 6, 2 + rand() * 3, "rgba(80,62,40,0.55)");
        else if (k < 0.7) ellipse(c, x, y, 2.5 + rand() * 5, 1.5 + rand() * 2.5, "rgba(196,176,128,0.5)");
        else ellipse(c, x, y, 1.8 + rand() * 2.4, 1.3 + rand() * 1.6, ["#8e8a82", "#74706a", "#a29d92"][Math.floor(rand() * 3)], "rgba(40,36,30,0.5)", 0.6);
      }
    }
    return;
  }
  if (pass === 1) { band(1, "rgba(25,45,40,0.4)", 1.8, 0, 0.8, NEAR_MUD); return; }   // a dark wet rim hugging the water's edge
  if (pass === 2) { band(1, "#2f6a93"); return; }                          // deep water
  if (pass < 3 + SHALLOWS.length) {
    const k = pass - 3, layer = SHALLOWS[k], ph = rng(sd + 7)() * 6;       // each river's layers waver to its own rhythm
    band((i) => layer.width + Math.sin(i * layer.wave + ph + k) * layer.sway, layer.color, 0, layer.shift);
    return;
  }
  // The details. A tributary's stop at its river's edge: no ripple, stone or reed of the smaller stream lies on the bigger one
  c.save();
  if (r.parent) { c.beginPath(); c.rect(-200, -200, W + 400, H + 400); riverShape(r.parent).trace(c, 1); c.clip("evenodd"); }
  {                                                                     // turf creeping over the banks here and there
    const cr = rng(sd + 31), last = pts.length - 1, nzs = [nzL, nzR];
    const edge = (t, s, d) => {                                         // d past the water's edge on side s, t points along
      const i = Math.min(last - 1, Math.floor(t)), f = t - i, side = s ? -1 : 1;
      const one = (j) => { const o = side * (pts[j].w / 2 + nzs[s][j] * 5 - d); return [pts[j].x + normals[j].x * o, pts[j].y + normals[j].y * o]; };
      const A = one(i), B = one(i + 1); return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
    };
    const clear = ([x, y]) => !map.ponds.some((q) => ((x - q.x) / (q.rx + 14)) ** 2 + ((y - q.y) / (q.ry + 14)) ** 2 < 1) && !map.rivers.some((o) => o !== r && closestPointOnPath(o.points, { x, y }).d < 34);
    const spots = [];
    c.save(); c.beginPath(); c.rect(-200, -200, W + 400, H + 400); trace(c, 1, -1.5); c.clip("evenodd");
    for (const s of [0, 1]) {
      for (let t = 1.5 + cr() * 2; t < last - (r.parent ? 3.5 : 1.5);) {
        const i = Math.floor(t), step = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) || 1, ds = depthScale(pts[i].y);
        const span = Math.min(last - 1.5 - t, (14 + cr() * 26) * ds / step);
        if (span > 0.2 && [0, 0.5, 1].every((u) => clear(edge(t + u * span, s, 0)))) spots.push([turfTongue(c, (u, d) => edge(t + u * span, s, d), Math.max(6, Math.round(span * step / 1.6)), ds, cr), ds]);
        t += span + (45 + cr() * 90) / step;
      }
    }
    c.restore();
    for (const [list, ds] of spots) tongueTufts(c, list, ds, cr);
  }
  // Ripples: short pale streaks along the flow, and a few darker eddies near the banks
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = normals[i], tx = (b.x - a.x), ty = (b.y - a.y);
    for (let k = 0; k < 3; k++) {
      if (rand() < 0.55) continue;
      const t = rand(), o = (rand() - 0.5) * a.w * 0.8, x = a.x + tx * t + n.x * o, y = a.y + ty * t + n.y * o;
      const len = 0.08 + rand() * 0.1;
      line(c, x - tx * len, y - ty * len, x + tx * len, y + ty * len, `rgba(200,230,250,${0.15 + rand() * 0.2})`, 1 + rand());
    }
    if (rand() < 0.18) {                                              // eddy
      const side = rand() < 0.5 ? 1 : -1, o = side * a.w * (0.25 + rand() * 0.12);
      c.strokeStyle = "rgba(30,70,110,0.25)"; c.lineWidth = 1.2; c.beginPath(); c.arc(a.x + n.x * o, a.y + n.y * o, 2 + rand() * 2.5, 0, Math.PI * 1.5); c.stroke();
    }
  }
  // Details along the banks, following the local width
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = normals[i];
    for (let t = 0; t < 1; t += 0.15) {
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, w = a.w + (b.w - a.w) * t;
      if (rand() < 0.3) {                                             // pebbles
        const side = rand() < 0.5 ? 1 : -1, o = side * (w / 2 + 2 + rand() * 4);
        circle(c, x + n.x * o, y + n.y * o, 1 + rand() * 1.5, rand() < 0.5 ? "#9e9e9e" : "#c2b280");
      }
      if (rand() < 0.12) {                                            // reeds, thicker where the water is wide and slow
        const side = rand() < 0.5 ? 1 : -1, o = side * (w / 2 + 5 + rand() * 3);
        const rx = x + n.x * o, ry = y + n.y * o;
        for (let k = -1; k <= 1; k++) line(c, rx, ry, rx + k * 2.5, ry - 9 - rand() * 5, "#4f7f2a", 1.5);
        circle(c, rx, ry - 11, 1.2, "#6d4c41");
      }
      if (w > 22 && rand() < 0.1) {                                   // lily pads only on the wide pools
        const o = (rand() - 0.5) * w * 0.7;
        lilyPad(c, x + n.x * o, y + n.y * o, 4.5 + rand() * 4.5);
      }
      if (w < 18 && rand() < 0.12) {                                  // white water in the narrow runs
        const o = (rand() - 0.5) * w * 0.6;
        line(c, x + n.x * o - 3, y + n.y * o, x + n.x * o + 3, y + n.y * o, "rgba(255,255,255,0.55)", 1.5);
      }
    }
  }
  // Tufts and weeds crowding the banks: grass clumps, tall weeds, ferns, thistles and dandelions, right at the water's edge
  const crowdL = patchyField(rand, pts.length), crowdR = patchyField(rand, pts.length);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], n = normals[i];
    for (const side of [1, -1]) {
      const nzv = side > 0 ? nzL[i] : nzR[i], crowd = side > 0 ? crowdL[i] : crowdR[i];
      for (let k = 0; k < 3; k++) {
        if (rand() > 0.22 + 1.6 * crowd) continue;
        const o = side * (p.w / 2 + nzv * 5 + 2 + rand() * 9), x = p.x + n.x * o + (rand() - 0.5) * 4, y = p.y + n.y * o + (rand() - 0.5) * 4, v = rand();
        if (v < 0.55) drawTuft(c, x, y, 1, Math.floor(rand() * TUFT_KINDS), rand);
        else if (v < 0.88) drawWeed(c, x, y, 1, Math.floor(rand() * WEED_KINDS), rand);
        else { const h = 12 + rand() * 6, lean = (rand() - 0.5) * 4; line(c, x, y, x + lean, y - h, "#5a8a30", 1.3); line(c, x + lean, y - h, x + lean, y - h - 4, "#6d4c41", 2.2); }   // a cattail
      }
    }
  }
  c.restore();
}

const CART = 6.8, LANE = 0.175;                                  // half a cart's width between its wheels, the same on a wide stretch as on a narrow one; and how far out each lane's middle lies, as a share of the road's width
// A wooden plank bridge carrying the road over a river
const FILLET_REACH = 60, FILLET_BANK = 6;                        // how far a deck's side may follow a rounded corner out, and how far past the rounding its bank lies
function drawBridge(c, b) {
  // The deck is a ribbon laid along the road's own centre line, a little wider than the road (its bank and
  // ragged edge included), so its sides follow the road's edges round any bend
  const r = rng(Math.floor(b.x * 7 + b.y * 13));
  const roadAt = (p) => {                               // the widest the road is drawn just here: where routes share a stretch, each has its own width
    let w = 0;
    for (const s of roadSamples) if ((s.x - p.x) ** 2 + (s.y - p.y) ** 2 < 64) w = Math.max(w, s.w);
    return w || ROAD_WIDTH;
  };
  const widthAt = (p) => roadReach(roadAt(p)) - 6;      // half the deck's width: just past the road's bank (its ragged fringe can show)
  // Plank edges every ~7px along the road, each a cross-line from the deck's left side to its right
  const n = Math.max(8, Math.round(b.span / 7)), cross = [];
  for (let i = 0; i <= n; i++) {
    // Left and right sides each run over their own stretch of road, so the ends come out slanted on a skew crossing
    const t = i / n, qL = pointAtArc(b.path, b.s1L + (b.s2L - b.s1L) * t), qR = pointAtArc(b.path, b.s1R + (b.s2R - b.s1R) * t);
    const q = pointAtArc(b.path, (b.s1L + (b.s2L - b.s1L) * t + b.s1R + (b.s2R - b.s1R) * t) / 2), hwL = widthAt(qL), hwR = widthAt(qR);
    cross.push({ q, qL, qR, L: [qL.x + qL.nx * hwL, qL.y + qL.ny * hwL], R: [qR.x - qR.nx * hwR, qR.y - qR.ny * hwR] });
  }
  // Round a bend tighter than the road is wide, the inner side doubles back on itself in a loop. The road's real edge there is a
  // corner, where the loop crosses itself: every cross-line caught in the loop is pinned to that corner, so the planks fan out
  // from it and the deck reaches the edge of the road all the way round, instead of leaving a notch of road beside the water.
  const meet = (a, b2, c2, d) => {                                // where segments a-b2 and c2-d cross, if they do
    const rx = b2[0] - a[0], ry = b2[1] - a[1], sx = d[0] - c2[0], sy = d[1] - c2[1], den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    const u = ((c2[0] - a[0]) * sy - (c2[1] - a[1]) * sx) / den, v = ((c2[0] - a[0]) * ry - (c2[1] - a[1]) * rx) / den;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [a[0] + rx * u, a[1] + ry * u] : null;
  };
  for (const side of ["L", "R"]) {
    for (let i = 0; i < cross.length - 2; i++) for (let j = cross.length - 2; j > i + 1; j--) {
      const corner = meet(cross[i][side], cross[i + 1][side], cross[j][side], cross[j + 1][side]);
      if (!corner) continue;
      for (let k = i + 1; k <= j; k++) { cross[k][side] = corner; cross[k]["pinned" + side] = true; }
      break;
    }
  }
  // Where the road rounds off the inside of a bend or a junction, it is wider than its strokes: there each side is pushed on
  // outward, away from the centre line, until it is past the rounding and its bank
  const pastFillet = (from, pt) => {
    const [x, y] = pt, far = Math.hypot(x - from.x, y - from.y) || 1, ux = (x - from.x) / far, uy = (y - from.y) / far;
    let out = 0;
    while (out < FILLET_REACH && roadFillet({ x: x + ux * (out + 2), y: y + uy * (out + 2) }, FILLET_BANK)) out += 2;
    return out ? [x + ux * out, y + uy * out] : pt;
  };
  for (const e of cross) for (const side of ["L", "R"]) e[side] = pastFillet(e["q" + side], e[side]);
  // On a gentler bend the inner side only bunches up, so an edge is kept when both sides have moved forward
  // (no plank ever crosses its neighbour); a side pinned to a corner need not move
  const edges = [];
  cross.forEach((e, i) => {
    const last = edges[edges.length - 1];
    if (last) {
      const fwd = (side) => e["pinned" + side] || (e[side][0] - last[side][0]) * e.q.tx + (e[side][1] - last[side][1]) * e.q.ty >= 3;
      if (!fwd("L") || !fwd("R")) { if (i < n) return; edges.pop(); }   // the last edge always stands, in place of the one before it
    }
    edges.push(e);
  });
  const lampRand = rng(Math.floor(b.x * 5 + b.y * 11) + 77); b.lamps = [];
  const once = (pts) => pts.filter((pt, i) => !i || pt !== pts[i - 1]);   // a corner shared by several planks is one point of the outline, with one rail post
  const left = once(edges.map((e) => e.L)), right = once(edges.map((e) => e.R));
  const deck = [...left, ...right.slice().reverse()];
  // One weathered plank between two cross-lines (each [left, right]): its own shade, uneven corners, grain,
  // cracks, knots, stains, moss, nails; some planks are split, shortened, bleached, rotten or missing
  const mix = (u, v, t) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
  const TONES = ["#8d6e63", "#947668", "#86675c", "#9a7a6b", "#80625a", "#8f7064", "#a99383", "#b09d8c", "#6e554b", "#5f4a41", "#7b6a52", "#867560"];
  const jit = (pt, k) => [pt[0] + (r() - 0.5) * k, pt[1] + (r() - 0.5) * k];
  const wornPlank = (a, d, ramp) => {
    const roll = r();
    let aL = jit(a[0], 2.1), aR = jit(a[1], 2.1), dL = jit(d[0], 2.1), dR = jit(d[1], 2.1);
    if (roll < 0.04) { poly(c, [a[0], d[0], d[1], a[1]], "rgba(18,12,10,0.75)"); return; }                          // a missing plank: a dark gap
    if (roll < 0.17) { const cut = 0.45 + r() * 0.4, fromLeft = r() < 0.5; if (fromLeft) { aR = mix(aL, aR, cut); dR = mix(dL, dR, cut + (r() - 0.5) * 0.1); } else { aL = mix(aR, aL, cut); dL = mix(dR, dL, cut + (r() - 0.5) * 0.1); }
      const other = fromLeft ? [mix(a[0], a[1], cut), a[1], d[1], mix(d[0], d[1], cut)] : [a[0], mix(a[0], a[1], 1 - cut), mix(d[0], d[1], 1 - cut), d[0]];
      poly(c, other, "rgba(18,12,10,0.6)"); }                                                                        // a broken plank: only part of it is left
    const tone = TONES[Math.floor(r() * TONES.length)];
    poly(c, [aL, dL, dR, aR], tone, "rgba(40,26,22,0.6)", 0.8);
    const across = (t, u) => mix(mix(aL, dL, t), mix(aR, dR, t), u);
    for (let g = 0, n = 2 + Math.floor(r() * 3); g < n; g++) { const t = 0.15 + r() * 0.7, p0 = across(t, 0.05 + r() * 0.3), p1 = across(t, 0.55 + r() * 0.4); line(c, p0[0], p0[1], p1[0], p1[1], "rgba(62,39,35,0.25)", 0.8); }   // grain
    if (r() < 0.5) {                                                                                                 // a crack, zigzagging across the plank
      let u = 0.1 + r() * 0.5, t = 0.2 + r() * 0.6, pt = across(t, u); c.strokeStyle = "rgba(20,12,10,0.7)"; c.lineWidth = 0.9; c.beginPath(); c.moveTo(pt[0], pt[1]);
      for (let k = 0; k < 4; k++) { u += 0.12 + r() * 0.1; t += (r() - 0.5) * 0.25; pt = across(Math.min(0.95, Math.max(0.05, t)), Math.min(1, u)); c.lineTo(pt[0], pt[1]); } c.stroke(); }
    if (r() < 0.25) { const k = across(0.3 + r() * 0.4, 0.15 + r() * 0.7); circle(c, k[0], k[1], 1 + r() * 1.3, "rgba(45,28,22,0.6)"); }                  // a knot
    if (r() < 0.22) { const k = across(0.5, 0.2 + r() * 0.6); ellipse(c, k[0], k[1], 3 + r() * 5, 2 + r() * 3, "rgba(25,35,25,0.28)"); }                    // a damp, dark stain
    if (r() < 0.14) { const k = across(0.5, r() < 0.5 ? 0.1 : 0.9); ellipse(c, k[0], k[1], 2.5 + r() * 3, 1.6 + r() * 1.6, "rgba(90,140,60,0.5)"); }        // moss
    if (r() < 0.22) { const k = across(0.5, 0.2 + r() * 0.6); ellipse(c, k[0], k[1], 4 + r() * 5, 2 + r() * 2, "rgba(220,205,185,0.16)"); }              // sun-bleached patch
    for (const side of [0.08, 0.92]) if (r() < 0.8) { const k = across(0.5, side); circle(c, k[0], k[1], 0.7, r() < 0.2 ? "rgba(120,60,30,0.7)" : "rgba(40,30,28,0.7)"); }   // nails, some rusted
    if (r() < 0.24) { const k = across(r() < 0.5 ? 0.04 : 0.96, 0.1 + r() * 0.8); ellipse(c, k[0], k[1], 3 + r() * 3, 1.2, "rgba(20,12,10,0.45)"); }       // a chipped end
  };
  // Ramps: at each end the deck's own planks run on and slope down to the road, widening as they go, with
  // a shading that darkens toward the ground (no seam where they meet the level deck)
  const feet = [];                                                                          // the middle of each ramp's foot on the road
  for (const [e, dir] of [[edges[0], -1], [edges[edges.length - 1], 1]]) {
    const q = e.q, ax = q.tx * dir, ay = q.ty * dir, L = 34, flare = 9;
    const nL = [e.L[0] - e.R[0], e.L[1] - e.R[1]], nl = Math.hypot(nL[0], nL[1]) || 1, ux = nL[0] / nl, uy = nL[1] / nl;
    const far = (pt, sgn) => [pt[0] + ax * L + ux * flare * sgn, pt[1] + ay * L + uy * flare * sgn];
    const foot = { x: q.x + ax * L, y: q.y + ay * L }, fL = pastFillet(foot, far(e.L, 1)), fR = pastFillet(foot, far(e.R, -1));   // the foot is as wide as the road there
    feet.push({ ...q, x: foot.x, y: foot.y }); poly(c, [e.L, fL, fR, e.R], "#8d6e63");
    const planks = 8;
    for (let k = 0; k < planks; k++) {                                                      // planks bunch up toward the foot, as the slope foreshortens
      const t0 = 1 - Math.pow(1 - k / planks, 1.3), t1 = 1 - Math.pow(1 - (k + 1) / planks, 1.3);
      wornPlank([mix(e.L, fL, t0), mix(e.R, fR, t0)], [mix(e.L, fL, t1), mix(e.R, fR, t1)], true);
    }
    for (const [u, v] of [[e.L, fL], [e.R, fR]]) {                                           // worn side beams, uneven
      line(c, u[0], u[1], v[0], v[1], "#3e2723", 3);
      line(c, u[0], u[1], v[0], v[1], "#6d4c41", 1.2);
    }
    { const a = mix(fL, fR, 0.03), b = mix(fL, fR, 0.97);                                     // where the last plank meets the road: a soft shadow on the dirt ...
      c.strokeStyle = "rgba(30,18,12,0.16)"; c.lineWidth = 3.2; c.lineCap = "round"; c.beginPath(); c.moveTo(a[0] + ax * 1.4, a[1] + ay * 1.4); c.lineTo(b[0] + ax * 1.4, b[1] + ay * 1.4); c.stroke(); }
    line(c, fL[0], fL[1], fR[0], fR[1], "rgba(40,26,22,0.38)", 0.9);                          // ... and a thin, faint edge, not a ruled dark line
    for (let k = 0; k < 6; k++) { const pt = mix(mix(e.L, fL, 0.8 + r() * 0.2), mix(e.R, fR, 0.8 + r() * 0.2), r()); circle(c, pt[0], pt[1], 0.9 + r() * 1.3, "rgba(139,111,85,0.9)"); }   // a little crisp dirt trodden onto the last planks
    for (let k = 0; k < 5; k++) { const pt = mix(fR, fL, r()), d = 2 + r() * 8; circle(c, pt[0] + ax * d, pt[1] + ay * d, 0.8 + r() * 1.1, "rgba(150,140,125,0.7)"); }   // a few pebbles
  }
  c.globalAlpha = 0.42; poly(c, deck.map(([x, y]) => [x + 3, y + 7]), "#0a1a14"); c.globalAlpha = 1;   // a clear shadow thrown onto the water
  poly(c, deck, "#8d6e63");                                                                 // base
  for (let i = 0; i < edges.length - 1; i++) wornPlank([edges[i].L, edges[i].R], [edges[i + 1].L, edges[i + 1].R], false);
  for (let k = 0; k < Math.round(b.span / 25); k++) { const e = edges[Math.floor(r() * edges.length)], pt = mix(e.L, e.R, 0.1 + r() * 0.8); ellipse(c, pt[0], pt[1], 4 + r() * 8, 3 + r() * 5, r() < 0.5 ? "rgba(20,28,22,0.2)" : "rgba(210,195,175,0.12)"); }   // big stains and bleached stretches across planks
  c.lineCap = "round"; c.lineJoin = "round";
  const LANES = [-1, 1], way = [feet[0], ...edges.map((e) => e.q), feet[1]];               // the road's two lanes, and the whole way over: down both ramps to the road
  const worn = r() < 0.2 ? [] : r() < 0.25 ? [LANES[Math.floor(r() * 2)]] : LANES;         // as on the road, some bridges carry no ruts and some only one lane's
  for (const lane of worn) for (const wheel of [-1, 1]) {                                   // where the carts' wheels run the timber is worn pale, in broken stretches: the road's own ruts, as far apart
    c.strokeStyle = "rgba(226,208,184,0.13)"; c.lineWidth = 2.6; c.beginPath();
    way.forEach((q, i) => { const o = lane * roadAt(q) * LANE + wheel * CART * depthScale(q.y), x = q.x + q.nx * o, y = q.y + q.ny * o; if (i && r() < 0.88) c.lineTo(x, y); else c.moveTo(x, y); });   // along the road's own line, so they run straight however the planks lie
    c.stroke();
  }
  const strewn = [[0.3, fallenLeaves], [0.16, looseGravel], [0.06, sunkStone], [0.03, fallenBranch]];   // what lies on the road lies on the deck too
  for (let i = 0; i < edges.length - 1; i++) for (const [rate, lay] of strewn) {
    if (r() >= rate) continue;
    const t = r(), pt = mix(mix(edges[i].L, edges[i + 1].L, t), mix(edges[i].R, edges[i + 1].R, t), 0.12 + r() * 0.76);
    lay(c, { x: pt[0], y: pt[1] }, r);
  }
  poly(c, deck, null, "#4e342e", 1.5);                                                      // deck outline
  for (const side of [left, right]) {                                                       // low rails on upright posts along each edge
    const RISE = 6;                                                                         // how high the rail stands above the deck, as seen from above
    c.lineCap = "round"; c.lineJoin = "round";
    c.strokeStyle = "rgba(30,18,14,0.35)"; c.lineWidth = 2.5; c.beginPath();               // the rail's shadow on the deck edge
    side.forEach(([x, y], i) => (i ? c.lineTo(x, y + 1) : c.moveTo(x, y + 1))); c.stroke();
    for (let i = 0; i < side.length; i += 3) {                                              // upright posts: a short shaft with a cap
      const [x, y] = side[i];
      if (lampRand() < 0.28) b.lamps.push({ x, y: y - RISE - 2.7, ph: lampRand() * 6.28 });   // a few post tips glow at night (drawn live, not baked in)
      line(c, x, y, x, y - RISE - 2, "#4e342e", 3.2);
      line(c, x - 0.6, y, x - 0.6, y - RISE - 2, "#6d4c41", 1.6);
      rect(c, x - 2.6, y - RISE - 4.2, 5.2, 3, "#8d6e63", "#3e2723", 0.7);
    }
    c.strokeStyle = "#3e2723"; c.lineWidth = 3.4; c.beginPath();                            // the rail itself, raised over the posts
    side.forEach(([x, y], i) => (i ? c.lineTo(x, y - RISE) : c.moveTo(x, y - RISE))); c.stroke();
    c.strokeStyle = "#7a5646"; c.lineWidth = 1.8; c.beginPath();
    side.forEach(([x, y], i) => (i ? c.lineTo(x, y - RISE - 0.6) : c.moveTo(x, y - RISE - 0.6))); c.stroke();
  }
}

// ---------- Scenery ----------
// Every function gets a size, a variant (0-2) and its own random generator, so no two pieces look alike.
let decoWorld = [0, 0, 1];                                       // where the thing being painted stands on the map, and how many map px to one of its own (it is drawn scaled about that spot)
export function drawDecoItem(c, d, scale = 1) {
  const s = d.s || 1;
  decoWorld = [d.x, d.y, scale];
  DRAW_DECO[d.type](c, d.x, d.y, s, d.variant || 0, rng(d.seed || 1), rng(d.kin || d.seed || 1));   // the last: what kind of thing it is, drawn from its own seed or from that of the one it grows beside
}
// Age marks on a wall region: a hairline crack or two, a damp stain, a few chipped flecks and moss at the foot
function wearOut(c, r, regions) {
  for (const [x0, y0, w, h] of regions) {
    for (let n = 0; n < 2 + Math.floor(r() * 2); n++) {                                 // cracks
      let cx = x0 + w * (0.15 + r() * 0.7), cy = r() < 0.5 ? y0 : y0 + h;
      const dir = cy === y0 ? 1 : -1, len = h * (0.25 + r() * 0.3);
      c.strokeStyle = "rgba(0,0,0,0.28)"; c.lineWidth = 0.8; c.lineCap = "round"; c.beginPath(); c.moveTo(cx, cy);
      for (let s = 0; s < 4; s++) { cx += (r() - 0.5) * 4; cy += dir * len / 4; c.lineTo(cx, cy); }
      c.stroke();
    }
    for (let n = 0; n < 3; n++) ellipse(c, x0 + w * (0.2 + r() * 0.6), y0 + h * (0.3 + r() * 0.6), w * (0.08 + r() * 0.14), h * (0.1 + r() * 0.18), "rgba(30,20,10,0.09)");   // damp stains
    for (let n = 0; n < 2; n++) ellipse(c, x0 + w * (0.1 + r() * 0.8), y0 + h * (0.55 + r() * 0.4), 1.5 + r() * 2.5, 4 + r() * 6, "rgba(40,30,20,0.07)");                 // rain streaks
    for (let n = 0; n < 6; n++) circle(c, x0 + w * r(), y0 + h * r(), 0.7 + r() * 0.6, "rgba(255,255,255,0.22)");                                                         // chipped flecks
    if (h > 12) for (let n = 0; n < 2; n++) ellipse(c, x0 + w * (0.1 + r() * 0.8), y0 + h - 1.5 - r() * 2, 2.5 + r() * 3, 1.2 + r() * 1.2, "rgba(90,140,60,0.4)");       // moss at the foot
  }
}
// Damage that piles up as monsters get through: each mark is its own self-contained item (its look is fixed by
// its index), so wear only ever adds marks, and the ones already there never move.
function battleWear(c, seed, regions, count) {
  const area = regions.reduce((a, [, , w, h]) => a + w * h, 0);
  for (let n = 0; n < count; n++) {
    const r = rng(seed * 31 + n * 977 + 5);
    let pick = r() * area, reg = regions[0];
    for (const g of regions) { pick -= g[2] * g[3]; if (pick <= 0) { reg = g; break; } }
    const [x0, y0, w, h] = reg, x = x0 + w * (0.06 + r() * 0.88), y = y0 + h * (0.06 + r() * 0.88);
    const kind = n % 6;
    if (kind === 0) {                                                                   // a deep crack
      let cx = x, cy = y; c.strokeStyle = "rgba(0,0,0,0.42)"; c.lineWidth = 1 + r() * 0.6; c.lineCap = "round"; c.beginPath(); c.moveTo(cx, cy);
      for (let i = 0; i < 5; i++) { cx += (r() - 0.5) * 5; cy += 2 + r() * 3; c.lineTo(cx, cy); }
      c.stroke();
    } else if (kind === 1) {                                                            // a scorch mark: soot with a dull glow at its heart
      ellipse(c, x, y, 2.5 + r() * 3.5, 2 + r() * 3, "rgba(20,14,10,0.3)"); ellipse(c, x, y + 0.5, 1.6 + r() * 2, 1.2 + r() * 1.6, "rgba(60,30,14,0.3)");
    } else if (kind === 2) {                                                            // a long dark streak down the wall
      c.strokeStyle = `rgba(40,30,20,${0.12 + r() * 0.14})`; c.lineWidth = 1.2 + r() * 2; c.lineCap = "round"; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, Math.min(y0 + h, y + 6 + r() * 14)); c.stroke();
    } else if (kind === 3) {                                                            // plaster knocked off, dark stone beneath
      const pw = 2.5 + r() * 6, ph = 2 + r() * 5, pts = []; for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; pts.push([x + Math.cos(a) * pw * (0.6 + r() * 0.6), y + Math.sin(a) * ph * (0.6 + r() * 0.6)]); }
      poly(c, pts, "rgba(70,56,44,0.58)", "rgba(30,22,16,0.4)", 0.5);
    } else if (kind === 4) {                                                            // a damp stain with creeping green
      ellipse(c, x, y, 3 + r() * 6, 2 + r() * 4, "rgba(30,20,10,0.12)"); if (r() < 0.6) ellipse(c, x + (r() - 0.5) * 4, y + 2, 1.5 + r() * 3, 1 + r() * 2, "rgba(80,125,50,0.35)");
    } else {                                                                            // chipped stone: bright flecks and a dark gouge
      for (let i = 0; i < 4; i++) circle(c, x + (r() - 0.5) * 6, y + (r() - 0.5) * 5, 0.6 + r() * 0.7, "rgba(255,255,255,0.28)");
      line(c, x - 2, y, x + 2 + r() * 3, y + r() * 3, "rgba(30,20,12,0.45)", 1.2);
    }
  }
}
// Where a castle meets the ground: half its width, how far below its anchor, how far a round terrace bows, and half its doorway
function castleFoot(k) {
  const S = CASTLE_STYLES[k.style] || CASTLE_STYLES[0];
  return S.pagoda ? [PAGODA_TIERS[0][0], PAGODA_TIERS[0][1], PAGODA_TIERS[0][0] * PAGODA_TILT, 9] : [52, 4, 0, 10];
}
function castleRegions(k) {
  const S = CASTLE_STYLES[k.style] || CASTLE_STYLES[0];
  return S.pagoda ? [[-33, -29, 66, 12], [-26, -56, 52, 9]]
    : S.palace ? [[-44, -36, 88, 40], [-21, -60, 42, 26]]
    : [[-44, -36, 88, 40], [-12, -76, 32, 36], [-52, -64, 24, 68], [28, -64, 24, 68]];
}
export function drawCastleAt(c, k, damage = true) {
  const [half, drop, bow, door] = castleFoot(k);
  c.save(); c.translate(k.x, k.y); c.scale(k.scale, k.scale);
  const palace = (CASTLE_STYLES[k.style] || CASTLE_STYLES[0]).palace, onMap = [k.x, k.y + drop * k.scale, k.scale];
  const pr = rng(Math.floor(k.x * 13 + k.y * 7) + 23);                                        // no two palaces stand on the same patch: the fountain's earth is its own size, a little to one side, and runs into the palace's more or less broadly
  if (palace) footingUnder(c, 0, drop, half, bow, [FOUNTAIN_DX + (pr() - 0.5) * 8, 15.4 + pr() * 2, 24 + pr() * 6, 14 + pr() * 3, 6 + pr() * 7], Math.floor(k.x * 13 + k.y * 7) + 1, 1, 1, true, onMap);
  const grass = (CASTLE_STYLES[k.style] || CASTLE_STYLES[0]).pagoda ? 0.65 : 1;                // the temple's rings and steps are finely cut: full-sized grass would dwarf them
  if (!palace) footingUnder(c, 0, drop, half, bow, null, undefined, 1, grass, true, onMap);
  if (palace) ellipse(c, FOUNTAIN_DX + 2.2, 21.4, 17.2, 10.3, "rgba(20,30,10,0.2)");                   // a thin shadow under the basin, falling to the right and toward the viewer
  if (palace) ellipse(c, FOUNTAIN_DX, 20.4, 16.5, 10, "rgba(20,14,8,0.4)");                             // the dark line where its basin touches
  const r = rng(Math.floor(k.x * 13 + k.y * 7)), fr = rng(Math.floor(k.x * 13 + k.y * 7) + 11);
  if (palace) for (const side of [-1, 1]) for (let n = 0; n < 1 + fr() * 2; n++) drawTuft(c, FOUNTAIN_DX + side * (14 + fr() * 6), 19 - fr() * 5, 0.6 + fr() * 0.4, Math.floor(fr() * TUFT_KINDS), fr);   // grass up each side of the basin, tucked behind it
  drawCastle(c, 0, 0, k.style, r);
  const regions = castleRegions(k);
  wearOut(c, r, regions);                                                              // lightly weathered to begin with ...
  footingOver(c, 0, drop, half, bow, door, 1, grass);
  if (palace) {                                                                        // round the fountain: grass against the basin's foot, the odd tuft and small stones out on its earth
    for (let n = 0; n < 3 + fr() * 2; n++) { const a = 0.35 + fr() * (Math.PI - 0.7); drawTuft(c, FOUNTAIN_DX + Math.cos(a) * 16, 21.4 + Math.sin(a) * 9.6 + fr() * 1.2, 0.55 + fr() * 0.35, fr() < 0.6 ? (fr() < 0.5 ? 0 : 2) : Math.floor(fr() * TUFT_KINDS), fr); }
    for (let n = 0; n < 2 + fr() * 2; n++) { const a = fr() * Math.PI * 2, d = 0.72 + fr() * 0.22; if (Math.sin(a) > -0.3) drawTuft(c, FOUNTAIN_DX + Math.cos(a) * 25 * d, 21.4 + Math.sin(a) * 15 * d, 0.5 + fr() * 0.4, Math.floor(fr() * TUFT_KINDS), fr); }
    for (let n = 0; n < 5; n++) { const a = fr() * Math.PI, d = 0.7 + fr() * 0.25; ellipse(c, FOUNTAIN_DX + Math.cos(a) * 25 * d, 21.4 + Math.sin(a) * 15 * d, 0.7 + fr() * 1.2, 0.5 + fr() * 0.6, pick(["#8d8a82", "#b5b0a6", "#6f6b64"], fr)); }
  }
  c.restore();
  if (damage) drawCastleDamage(c, k);
}
const livesLost = () => state.diff ? Math.max(0, Math.min(1, 1 - state.lives / (state.diff.lives || 20))) : 0;   // 0 with every life left, 1 with none
export function drawCastleDamage(c, k) {
  const count = Math.round(livesLost() * 70);                                            // ... then worse with every monster that gets through
  if (!count) return;
  c.save(); c.translate(k.x, k.y); c.scale(k.scale, k.scale);
  battleWear(c, Math.floor(k.x * 13 + k.y * 7), castleRegions(k), count);
  c.restore();
}

// A cherry tree's blossom colour, drawn from its random stream (the first draws, so it can be replayed
// from the tree's seed for the falling petals). Most are pink; some are white or the palest blush.
export function cherryTone(r) {
  const hue = 330 + (r() - 0.5) * 30;
  let sat = 42 + r() * 22, lit = 75 + r() * 9;                              // soft pinks: never a hot, saturated magenta
  if (r() < 0.3) { sat = 20 + r() * 25; lit = 90 + r() * 6; }
  return { hue, sat, lit };
}
export const cherryToneOf = (seed) => cherryTone(rng(seed || 1));

// A tree's trunk, w wide at the waist and `height` tall: it flares into roots at the foot (`flare` times as wide) and narrows toward
// the top (to `taper` of its width). Old wood, coarse and worn: a lumpy edge, a shaded side, a lit edge, fissures and paler
// weathered ridges in the bark, a crack and a knot. Each trunk's marks sit where its own place puts them.
function treeTrunk(c, x, y, s, w, color, { height = 18, taper = 0.8, flare = 1.6, edge = tone(color, -0.34), lean = 0, bow = 0 } = {}) {   // edge: its outline, a darker shade of its own bark; lean: how far its top stands to one side of its foot; bow: how far its middle bends out
  const sway = (u) => (lean * u + bow * Math.sin(Math.PI * Math.max(0, Math.min(1, u)))) * s;
  const hw = w / 2 * s, foot = y + 1.4 * s, top = y - height * s, at = (n) => ((Math.abs(x * 7 + y * 3) + n * 2.7) % 5) / 5;   // 0..1, fixed for this tree
  const half = (u, n) => hw * (1.08 + (taper - 1.08) * u) * (u > 0 && u < 1 ? 0.9 + at(n) * 0.2 : 1), steps = Math.max(3, Math.round(height / 4));
  const left = [], right = [];
  for (let i = 0; i <= steps; i++) { const u = i / steps, yy = foot + (top - foot) * u; left.push([x + sway(u) - half(u, i), yy]); right.push([x + sway(u) + half(u, i + 11), yy]); }
  const root = (side, n) => {                                              // one side of the foot: how far it spreads and how deep it sits are its own, so feet differ, from nearly straight to wide-rooted
    const out = hw * (1.08 + (flare - 1.08) * (0.15 + 0.85 * at(n))), deep = y + (2.6 + at(n + 1) * 1.8) * s;
    return [[x + side * (hw * 1.08 * 0.7 + out * 0.3), foot + (deep - foot) * 0.6], [x + side * out, deep]];   // curving out into the ground
  };
  const [lIn, lOut] = root(-1, 31), [rIn, rOut] = root(1, 34), under = [x, Math.max(lOut[1], rOut[1]) + 0.3 * s];
  poly(c, [under, lOut, lIn, ...left, ...right.slice().reverse(), rIn, rOut], color, edge, 0.4 * s);
  poly(c, [[x + sway(1) + hw * 0.25, top], [x + sway(0.5) + hw * 0.3, (top + foot) / 2], ...right.slice().reverse(), rIn, rOut, under, [x + hw * 0.4, foot]], "rgba(0,0,0,0.17)");                                       // the shaded side
  line(c, x - hw * 0.72, y + 1 * s, x + sway(0.7) - hw * 0.62 * taper, top + (foot - top) * 0.3, "rgba(255,255,255,0.12)", 0.8 * s);                                      // light down the sunny edge
  for (let i = 0, marks = 3 + Math.round(height / 5); i < marks; i++) {                                                                                       // bark: fissures, and every third a pale ridge
    const u = (i + at(i + 3)) / marks, bx = x + sway(u) + (at(i) - 0.55) * hw * 1.2 * (1 + (taper - 1) * u), by = y + 2 * s - u * (height + 1) * s;
    line(c, bx, by, bx + (at(i + 5) - 0.5) * s, by - (2.2 + at(i + 1) * 2.4) * s, i % 3 === 2 ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.26)", 0.7 * s);
  }
  const cx = x + (at(9) - 0.5) * hw * 0.7, cy = y + 3 * s;                                                                                                    // a crack wandering up from the roots
  line(c, cx, cy, cx + (at(10) - 0.5) * 1.6 * s, cy - 3 * s, "rgba(0,0,0,0.3)", 0.6 * s); line(c, cx + (at(10) - 0.5) * 1.6 * s, cy - 3 * s, cx + (at(12) - 0.5) * 1.2 * s, cy - 6 * s, "rgba(0,0,0,0.3)", 0.6 * s);
  ellipse(c, x - hw * 0.1 + (at(7) - 0.5) * hw * 0.5, y - (2.5 + at(8) * Math.min(5, height * 0.4)) * s, 0.9 * s, 1.3 * s, "rgba(0,0,0,0.26)");                 // a knot
}

// A branch's bark, as coarse as its trunk's: a few fissures and a pale ridge along it. at(t): the branch's middle, from its root (0) to its tip (1); w: its width at the root
function branchBark(c, at, w, r) {
  for (let n = 0; n < 4; n++) {
    const t = 0.08 + r() * 0.5, [ax, ay] = at(t), [bx, by] = at(t + 0.16), l = Math.hypot(bx - ax, by - ay) || 1, off = (r() - 0.5) * w * 0.55;
    line(c, ax + (ay - by) / l * off, ay + (bx - ax) / l * off, bx + (ay - by) / l * off, by + (bx - ax) / l * off, n === 3 ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.26)", w * 0.2);
  }
}

// The shade a clump of leaves throws on what lies beneath it, `drop` below the clump: dark and nearly solid, with a thin darker edge, so clumps read as shapes
function clumpShade(c, x, y, rx, ry, drop, s, shade) {
  c.beginPath(); c.ellipse(x + 0.5 * s, y + drop, rx, ry, 0, 0, 6.3);
  c.fillStyle = `rgba(${shade},0.8)`; c.fill(); c.strokeStyle = `rgb(${shade})`; c.lineWidth = 0.35 * s; c.stroke();
}

// One small leaf, l long and `slim` times as wide, lying at the angle `turn`
function leafDab(c, px, py, l, col, turn, slim = 0.45) { c.fillStyle = col; c.beginPath(); c.ellipse(px, py, l, l * slim, turn, 0, 6.3); c.fill(); }

// Paints with `paint` on a layer of its own, then lays the layer on c with a rim round its whole silhouette: `edge` its colour, `weight` its
// width. For shapes built of many overlapping pieces, where stroking each piece would ring every one. The layer covers the box
// [x0, y0, x1, y1], in c's own units; whatever `paint` returns is handed back.
function rimmed(c, [x0, y0, x1, y1], edge, weight, paint) {
  const m = c.getTransform(), at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f], xs = [], ys = [];
  for (const [px, py] of [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)]) { xs.push(px); ys.push(py); }
  const ox = Math.floor(Math.min(...xs)), oy = Math.floor(Math.min(...ys)), w = Math.ceil(Math.max(...xs)) - ox, h = Math.ceil(Math.max(...ys)) - oy;
  const layer = createCanvas(w, h), k = layer.getContext("2d"), rim = createCanvas(w, h), q = rim.getContext("2d"), reach = weight * Math.hypot(m.a, m.b);
  k.setTransform(m.a, m.b, m.c, m.d, m.e - ox, m.f - oy);
  const result = paint(k);
  for (let i = 0; i < 12; i++) q.drawImage(layer, Math.cos(i * 0.5236) * reach, Math.sin(i * 0.5236) * reach);   // the silhouette, spread by the rim's width all round
  q.globalCompositeOperation = "source-in"; q.fillStyle = edge; q.fillRect(0, 0, w, h);
  c.save(); c.resetTransform(); c.drawImage(rim, ox, oy); c.drawImage(layer, ox, oy); c.restore();
  return result;
}

// The grass standing in front of something's foot: the turf's own blades, as thin but shorter, `half` either side of x and rooted at y or just in
// front of it, never above (y: a height, or the foot's height at each x, see paintedFoot), thinning out toward both ends. Each blade is the ground's
// own grass from just in front of it, as along the roads and round worn earth, a little darkened as in the foot's shade: so it has that grass's
// every shade and runs into the turf without a seam, hiding the thing's foot as real grass would.
// tall: how long the blades are against the turf's (less in front of something small, which they would hide).
const FOOT_SHADE = "rgba(14,34,8,0.3)", FOOT_GREEN = "rgb(44,92,30)";   // the shade laid over those blades; and their colour where there is no ground to take them from
const bladePath = (k, px, py, len, lean, w) => { k.moveTo(px - w, py); k.quadraticCurveTo(px - w + lean * 0.2, py - len * 0.6, px + lean, py - len); k.quadraticCurveTo(px + w + lean * 0.3, py - len * 0.55, px + w, py); };   // one blade rooted at px, py, on a canvas or a path
// The grass standing along the near edge of bare ground (a road, a bank, worn earth): the blades of the turf in front rise over the edge, so
// the grass ends in standing blades and not in a line cut out of a carpet. roots: points along that edge; the blades come back as one
// path (added to `path`, if given), to be filled or clipped to at once.
const EDGE_REACH = 6.8;                                             // no blade's tip stands farther than this above the foot of the lowest
function edgeBlades(roots, r, path = new Path2D()) {
  for (const [x, y] of roots) for (let n = r() < 0.6 ? 2 : 1; n > 0; n--) { const len = 2.6 + r() * 3.6; bladePath(path, x + (r() - 0.5) * 0.6, y + 0.2 + r() * 2.4, len, len * (r() - 0.5) * 0.9, 0.5 + r() * 0.22); }
  return path;
}
// How low what has been painted on the layer k reaches at each x between x0 and x1 (looking between the heights y0 and y1), `pad` lower for
// a rim still to come: the true foot of a plant made of many leaves, whose lowest ones hang where they will. Null where nothing is painted.
function paintedFoot(k, x0, x1, y0, y1, pad = 0) {
  const m = k.getTransform(), left = Math.floor(m.a * x0 + m.e), top = Math.floor(m.d * y0 + m.f), w = Math.ceil(m.a * (x1 - x0)) + 1, h = Math.ceil(m.d * (y1 - y0)) + 1;
  const px = k.getImageData(left, top, w, h).data, lows = new Int32Array(w).fill(-1);
  for (let col = 0; col < w; col++) for (let row = h - 1; row >= 0; row--) if (px[(row * w + col) * 4 + 3] > 128) { lows[col] = row; break; }
  return (x) => { const low = lows[Math.round(m.a * x + m.e) - left]; return low >= 0 ? (top + low + 1 - m.f) / m.d + pad : null; };
}
function grassFringe(c, x, y, half, r, tall = 1) {
  const blades = new Path2D();
  for (let row = 0; row <= 2; row++) for (let dx = -half; dx <= half; dx += 0.38 + r() * 0.38) {   // from the far row to the near one, close enough to leave no gap at the foot
    if (r() > 2 * (1 - Math.abs(dx / half))) continue;
    const len = (1.9 + r() * 2.4) * tall, lean = len * (r() - 0.5) * 0.9, w = 0.6 + r() * 0.22, px = x + dx, foot = typeof y === "function" ? y(px) : y;
    const down = (row * 0.8 + r() * 0.6) * tall;                           // (every blade takes its numbers whether or not it is drawn, so one left out changes no other)
    if (foot !== null) bladePath(blades, px, foot + down, len, lean, w);   // (null: nothing stands above this spot)
  }
  const [wx, wy, scale] = decoWorld;
  c.save(); c.clip(blades);
  if (ground) { c.save(); c.translate(wx, wy); c.scale(1 / scale, 1 / scale); c.translate(-wx, -wy); c.drawImage(ground, 0, -(2 + 3 * tall), W, H); c.restore(); }
  c.fillStyle = ground ? FOOT_SHADE : FOOT_GREEN; c.fillRect(x - half - 6, wy - 60, half * 2 + 12, 120);
  c.restore();
}

// A palette cut down to three flat tones, one shaded, one plain and one sunlit, as the buildings are painted: no speckle of near shades
const flatTones = (pal) => pal.map((tones) => Array(3).fill(tones[1]));

// A tree's crown of leaves, rimmed in a darker shade of its own leaves like the buildings' parts. A nearly bare one is all twigs and single
// leaves: each of those is rimmed, more finely, so they stand as crisply as a full crown does.
function leafyCrown(c, x, y, s, r, pal, trunk, shade, share = 1, size = 1) {
  const crown = (k) => crownLeaves(k, x, y, s, r, flatTones(pal), trunk, shade, share, size);
  return rimmed(c, [x - 24 * s, y - 50 * s, x + 24 * s, y + 2 * s], tone(pal[1][1], -0.45), (share > 0.45 ? 0.24 : 0.1) * s, crown);
}

// Small plants that grow where a shrub might: each is painted from its heart on the ground at (x, y), its leaves fanning out to either
// side. `lean` is how far a leaf leans from upright; the outermost are painted first, so each lies over the ones outside it. Lit from
// the upper left: leaves leaning left are sunlit, those leaning right in shade.
const fanOf = (r, count, spread) => Array.from({ length: count }, (_, i) => (i / (count - 1) - 0.5) * spread + (r() - 0.5) * 0.12).sort((a, b) => Math.abs(b) - Math.abs(a));
const litSide = (lean, [D, M, L], r) => (lean < -0.3 ? L : lean < 0.4 ? M : D)[Math.floor(r() * 3)];
const bend = (x, y, lean, len, droop = 0) => (t) => [x + Math.sin(lean) * len * t, y - Math.cos(lean) * len * t + droop * t * t];   // the point t of the way along a leaf or stalk, which arches over as it goes
const trail = (c, at, color, lw) => { for (let i = 0; i < 7; i++) line(c, ...at(i / 7), ...at((i + 1) / 7), color, lw); };             // a thin blade or stalk drawn along such a bend
const onLeaves = (c, paint) => { c.globalCompositeOperation = "source-atop"; paint(); c.globalCompositeOperation = "source-over"; };   // paints only over what the plant already has: shade that falls on its own leaves, never on the grass round it
const broadLeaf = (c, x, y, half, turn, col, shade, s, slim = 0.36, depth = 0.7) => { onLeaves(c, () => leafDab(c, x + 0.4 * s, y + 0.9 * s, half, `rgba(${shade},${depth})`, turn, slim + 0.02)); leafDab(c, x, y, half, col, turn, slim); };   // a large leaf, and its shade on the leaves beneath it
const RIB = "rgba(255,255,255,0.22)";                                    // a leaf's midrib, catching the light
// The plants made of fine stems: a rim round every stem, or shade laid over them, would run together into a haze, so these get neither
const FINE_PLANTS = [
  function tussock(k, x, y, s, r, pal) {                                 // a tuft of long arching grass with a few seed plumes standing above it
    for (const lean of fanOf(r, 26, 2.7)) {                              // each blade over a darker, wider line of its own green: its outline
      const at = bend(x, y, lean, (7 + r() * 3.5) * s, (1.2 + Math.abs(lean) * 3.5) * s), col = litSide(lean + (r() - 0.5) * 0.6, pal, r);
      trail(k, at, tone(col, -0.35), 1 * s); trail(k, at, col, 0.65 * s);
    }
    for (const lean of [-0.5, -0.1, 0.35, 0.7]) { const at = bend(x, y, lean, (11 + r() * 2) * s, 1.2 * s); trail(k, at, "#8a9a55", 0.4 * s); leafDab(k, ...at(1), 1.7 * s, "#e6d9a8", lean - Math.PI / 2, 0.3); }
  },
  function lavender(k, x, y, s, r) {                                     // a grey-green mound of fine stems, thin stalks rising out of it to purple spikes
    s *= 0.6;                                                                // a low plant: well under the shrubs it grows among
    for (const lean of fanOf(r, 34, 2.4)) line(k, x + lean * 1.5 * s, y, ...bend(x, y, lean, (8 + r() * 4) * s, 1.5 * s)(1), ["#6f9a78", "#7fa888", "#5d8a69"][Math.floor(r() * 3)], 0.7 * s);
    for (const lean of fanOf(r, 15, 2)) {
      const len = (13 + r() * 5) * s, neck = bend(x, y, lean, len - 4.5 * s, s)(1);
      line(k, x + lean * s, y - 2 * s, ...neck, "#7fa888", 0.4 * s);
      line(k, ...neck, ...bend(x, y, lean, len, s)(1), ["#8e6fc7", "#7b5cb8", "#a488d6"][Math.floor(r() * 3)], 1.3 * s);
    }
  },
];
const PLANTS = [
  function clump(k, x, y, s, r, pal, shade) {                            // broad leaves arching from one heart, the outer ones lying low; now and then in flower
    for (const lean of fanOf(r, 10 + Math.floor(r() * 3), 2.6)) {
      const len = (8.5 + r() * 3.5 - Math.abs(lean) * 1.4) * s, at = bend(x, y + Math.abs(lean) * 1.1 * s, lean, len);
      broadLeaf(k, ...at(0.5), len * 0.5, lean - Math.PI / 2, litSide(lean, pal, r), shade, s, 0.36, 0.18);   // many leaves overlap here, so a light shade: a deep one outlines every leaf
      line(k, x, y - 0.5 * s, ...at(0.95), RIB, 0.35 * s);
    }
    if (r() < 0.4) for (const dx of [-3.5, 1, 5]) {                      // slim stalks of pale bells standing above the leaves
      const top = y - (16 + r() * 4) * s;
      line(k, x + dx * 0.3 * s, y - 4 * s, x + dx * s, top, "#5b7a3a", 0.5 * s);
      for (let i = 0; i < 6; i++) ellipse(k, x + (dx + (i % 2 ? 0.8 : -0.8)) * s, top + i * 1.2 * s, 0.8 * s, 0.65 * s, ["#e9e2f6", "#d6c8f0", "#f4f0fb"][i % 3]);
    }
  },
  function fern(k, x, y, s, r, pal) {                                    // arching fronds, each a rib with small leaflets down both sides, shorter toward its tip
    for (const lean of fanOf(r, 9, 2.5)) {
      const at = bend(x, y, lean, (13 + r() * 4) * s, (3 + Math.abs(lean) * 5) * s);
      trail(k, at, pal[0][0], 0.5 * s);
      for (let t = 0.18; t < 1; t += 0.085) {
        const [px, py] = at(t), [qx, qy] = at(t + 0.05), along = Math.atan2(qy - py, qx - px), l = 2.6 * (1 - t * 0.7) * s;
        for (const side of [-1, 1]) { const a = along + side * 1.15; leafDab(k, px + Math.cos(a) * l * 0.8, py + Math.sin(a) * l * 0.8, l, side * Math.cos(along) > 0 ? pal[0][Math.floor(r() * 3)] : litSide(lean, pal, r), a, 0.3); }   // the leaflets on a frond's underside lie in shade
      }
    }
  },
  function swords(k, x, y, s, r, pal, shade) {                           // stiff pointed blades, as on an iris or a yucca
    for (const lean of fanOf(r, 11, 2.2)) {
      const [tx, ty] = bend(x, y + Math.abs(lean) * 1.5 * s, lean, (13 + r() * 5 - Math.abs(lean) * 2) * s)(1), nx = Math.cos(lean) * 1.3 * s, ny = Math.sin(lean) * 1.3 * s, mx = (x + tx) / 2, my = (y + ty) / 2;
      onLeaves(k, () => poly(k, [[x - nx + 0.5 * s, y - ny + 0.6 * s], [tx + 0.5 * s, ty + 0.8 * s], [x + nx + 0.5 * s, y + ny + 0.6 * s]], `rgba(${shade},0.7)`));
      k.fillStyle = litSide(lean, pal, r); k.beginPath(); k.moveTo(x - nx, y - ny); k.quadraticCurveTo(mx - nx * 1.2, my - ny * 1.2, tx, ty); k.quadraticCurveTo(mx + nx * 1.2, my + ny * 1.2, x + nx, y + ny); k.fill();
      line(k, x, y, tx, ty, RIB, 0.3 * s);
    }
  },
  function burdock(k, x, y, s, r, pal, shade) {                          // a few very large rounded leaves, each on its own stalk
    for (const [lean, len] of [[-1.15, 9], [1.1, 9.5], [-0.55, 11], [0.6, 10.5], [0, 9]]) {
      const tilt = lean + (r() - 0.5) * 0.2, at = bend(x, y, tilt, (len + r() * 1.5) * s, Math.abs(lean) * 3 * s), turn = tilt - Math.PI / 2 + 0.2, [lx, ly] = at(0.75), [vx, vy] = at(0.45);
      line(k, x, y, ...at(0.6), "#6d8a45", 0.9 * s);
      broadLeaf(k, lx, ly, 5.5 * s, turn, litSide(lean, pal, r), shade, s, 0.7);
      for (const da of [-0.5, 0, 0.5]) line(k, vx, vy, lx + Math.cos(turn + da) * 4.6 * s, ly + Math.sin(turn + da) * 3.7 * s, RIB, 0.3 * s);   // its veins
    }
  },
  function paddles(k, x, y, s, r, pal, shade) {                          // tall broad leaves standing nearly upright, as on a canna
    for (const lean of fanOf(r, 7, 1.5)) {
      const len = (12.5 + r() * 4 - Math.abs(lean) * 2.5) * s, at = bend(x, y, lean, len);
      line(k, x + lean * 1.2 * s, y, ...at(0.24), "#5b7a3a", 0.9 * s);
      broadLeaf(k, ...at(0.6), len * 0.42, lean - Math.PI / 2, litSide(lean, pal, r), shade, s, 0.38);
      line(k, ...at(0.21), ...at(0.98), RIB, 0.35 * s);
    }
  },
  function rosette(k, x, y, s, r, [D, M, L], shade) {                    // a low star of thick leaves lying on the ground, in three rings, seen from a little above
    for (const [ring, [count, len]] of [[9, 9.5], [7, 6.5], [5, 3.8]].entries()) for (let i = 0; i < count; i++) {
      const a = i / count * 6.283 + ring * 0.35, ca = Math.cos(a), sa = Math.sin(a);
      broadLeaf(k, x + ca * len * 0.55 * s, y + (sa * len * 0.275 - 3.2 - ring * 0.9) * s, len * 0.5 * s, Math.atan2(sa * 0.5, ca), (ca < -0.2 || sa < -0.5 ? L : sa > 0.4 ? D : M)[Math.floor(r() * 3)], shade, s, 0.32);
    }
  },
  ...FINE_PLANTS,
];

// Three kinds of crown, all made of leaves a little larger than life, so they read as shapes: one full and rounded, one of many small clumps with shade
// under each, one of separate boughs with the branches showing between them. Lit from the upper left. `share`: how much of its leaves the crown still has (1: all of them).
function crownLeaves(c, x, y, s, r, [D, M, L], trunk, shade = "18,46,16", share = 1, size = 1) {   // size: how big the crown grows (a stout trunk carries a big one, a slim trunk a small one)
  const small = share < 1 ? 0.72 + 0.28 * share : 1, solid = share > 0.45;   // the leaves a thinning crown still has are its smaller ones; a sparse one has no solid heart, so its twigs show
  if (solid && share < 1) { size *= 0.9; share = 0.9; }               // a crown that has dropped half its leaves is a smaller, slightly looser one, not one with holes in it: its bare twigs stand out beyond it
  const kind = Math.floor(r() * 3), RX = (10.3 + r() * 1.5) * size * s, RY = (11.5 + r() * 2) * size * s, cy = y - 8 * s - RY, lean = 0.6 + 0.4 * share;   // an upright oval, never wider than tall, coming down over the top of the trunk; lean: a thinned crown's masses shrink a little too
  const leaf = (px, py, l, col, turn = r() * 3.14) => leafDab(c, px, py, l * small * 1.45, col, turn);   // lying any way, unless told how
  const tone = (lit) => (lit > 0.45 ? L : lit > -0.05 ? M : D)[Math.floor(r() * 3)];
  const narrow = r() < 0.7 ? 0.15 + r() * 0.23 : r() * 0.1;              // most crowns narrow toward the top, some a good deal; a few stay full
  const slim = (py) => 1 - narrow * Math.max(0, Math.min(1, (cy - py) / RY));   // how wide the crown is at a height, against its widest
  const within = (a, d) => { const py = cy + Math.sin(a) * d * RY; return [x + Math.cos(a) * d * RX * slim(py), py]; };   // a point in the crown: d from 0 at its heart to 1 on its outline
  const sun = (px, py) => (cy - py) / (RY * 0.7) + (x - px) / (RX * 2.6);          // lit from the upper left: above about 0.4 in the sun, below 0 in the shade
  const spots = [];                                                      // where fruit could hang: in among the leaves
  if (!solid) {                                                          // a crown nearly bare: no masses of leaf at all, only the boughs with the last leaves clinging along them
    const boughs = [[-8, -18], [7, -17], [-4, -27], [5, -28], [-9, -25], [1, -22], [9.5, -23], [-11, -21], [11, -19.5]].map(([dx, dy]) => [x + (dx * size * 1.35 + (r() - 0.5) * 3) * s, y + (-8 + (dy + 8) * size * 1.2 + (r() - 0.5) * 3) * s]);   // spreading as wide and high as a full crown would: a bare tree's boughs are all there is of it
    for (const [bx, by] of boughs) {
      const oy = y - (14 + r() * 4) * s, mx = x + (bx - x) * (0.35 + r() * 0.3), my = by + (3 + r() * 4) * s;      // each leaves the trunk's top stretch at a height and with a bend of its own, so they never bunch into a lump or pair off left and right
      const at = (t) => [(1 - t) ** 2 * x + 2 * t * (1 - t) * mx + t * t * bx, (1 - t) ** 2 * oy + 2 * t * (1 - t) * my + t * t * by];
      c.strokeStyle = trunk; c.lineCap = "round";
      for (let k = 0; k < 5; k++) { const [ax, ay] = at(k / 5), [qx, qy] = at((k + 1) / 5); c.lineWidth = (0.9 + 0.4 * size) * (1 - k * 0.15) * s; c.beginPath(); c.moveTo(ax, ay); c.lineTo(qx, qy); c.stroke(); }   // thinning to its tip
      branchBark(c, at, (0.9 + 0.4 * size) * s, r);
      const twigs = [at(1)];
      for (const t of [0.45, 0.65, 0.85]) { const [tx, ty] = at(t), a = Math.atan2(by - my, bx - mx) + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), l = (3 + r() * 3.5) * s, end = [tx + Math.cos(a) * l, ty + Math.sin(a) * l]; line(c, tx, ty, end[0], end[1], trunk, 0.6 * s); twigs.push(end); }
      for (let n = 0, most = Math.round(share * 24 * size + r() * 2); n < most; n++) {                        // leaves singly and in twos and threes, at the twig ends and along the outer bough
        const [lx, ly] = r() < 0.6 ? twigs[Math.floor(r() * twigs.length)] : at(0.45 + r() * 0.55), px = lx + (r() - 0.5) * 3.4 * s, py = ly + (r() - 0.35) * 3 * s;
        leaf(px, py, (0.72 + r() * 0.58) * s, tone((y - 22 * s - py) / (12 * s) + (x - px) / (26 * s) + (r() - 0.5) * 0.8 + 0.2));
      }
    }
    return spots;
  }
  if (kind < 2) {                                                        // the whole crown first, in shade and loosely leaved, so that no side of it can come out empty however its masses fall
    c.fillStyle = D[0]; c.beginPath(); for (let n = 0; n < 28; n++) { const [px, py] = within(n / 28 * 6.283, 0.9); n ? c.lineTo(px, py) : c.moveTo(px, py); } c.fill();
    for (let n = 0; n < 70 * share * size * size; n++) { const [px, py] = within(r() * 6.283, Math.sqrt(r()) * 0.97); leaf(px, py, (1.1 + r() * 0.9) * s, tone(sun(px, py) - 0.25 + (r() - 0.5) * 0.2)); }
  }
  if (kind === 0) {
    const blobs = [[x, cy + RY * 0.35, 6.5 * size * s]];                                                    // the crown always sits on the trunk
    for (let i = 0, n = 5 + Math.floor(r() * 3); i < n; i++) { const [bx, by] = within((i + r()) / n * 6.283, 0.3 + r() * 0.28);   // spread all the way round
      blobs.push([bx, by, (4.5 + r() * 3) * size * s * (0.35 + 0.65 * slim(by))]); }
    for (const [bx, by, br] of blobs) circle(c, bx, by, br * 0.94 * lean, D[0]);
    for (let i = 0; i < 130 * share * size * size; i++) {
      const [bx, by, br] = blobs[Math.floor(r() * blobs.length)], a = r() * 6.283, d = Math.sqrt(r()) * br * 1.06, px = bx + Math.cos(a) * d, py = by + Math.sin(a) * d;
      leaf(px, py, (1.1 + r() * 0.9) * s, tone(sun(px, py) + (r() - 0.5) * 0.2));
      if (i % 18 === 0) spots.push([px, py]);
    }
  } else if (kind === 1) {
    const clumps = Array.from({ length: Math.round((17 + Math.floor(r() * 6)) * share * size * size) }, () => [...within(r() * 6.283, Math.sqrt(r()) * 0.78), (3.5 + r() * 2.2) * small * s]);
    clumps.sort((a, b) => b[1] - a[1]);                                                               // the lowest first: each clump lies over the one below it
    for (const [kx, ky, kr] of clumps) {
      const lit = sun(kx, ky), pal = lit > 0.35 ? L : lit > -0.2 ? M : D, under = pal === L ? M : D;
      clumpShade(c, kx, ky, kr, kr, 1.3 * s, s, shade);
      circle(c, kx, ky, kr, pal[1]);
      for (let n = 0; n < 7; n++) { const a = r() * 6.283, d = Math.sqrt(r()) * kr * 1.1, py = ky + Math.sin(a) * d; leaf(kx + Math.cos(a) * d, py, (0.9 + r() * 0.8) * s, (py < ky ? pal : under)[Math.floor(r() * 3)]); }
      for (let n = 0; n < 3; n++) { const a = -0.4 - r() * 2.3, d = kr * (0.3 + r() * 0.6); leaf(kx + Math.cos(a) * d, ky + Math.sin(a) * d, (0.8 + r() * 0.6) * s, pal === D ? M[2] : L[2]); }   // lit leaves along its top
      if (spots.length < 9 && r() < 0.3) spots.push([kx, ky + kr * 0.3]);
    }
  } else {
    // Foliage in layers, as on a spreading tree seen from the side: each bough carries a flat, slightly drooping pad of leaves, the pads step
    // up the crown from side to side and lie over one another, lit along their tops and dark underneath, with the wood showing between them
    ellipse(c, x, cy + RY * 0.12, RX * 0.6, RY * 0.72, D[0]);                                          // the shaded heart of the crown: between the layers one looks into leaves, not through to the grass
    for (let n = 0; n < 35 * share * size; n++) { const [px, py] = within(r() * 6.283, Math.sqrt(r()) * 0.72); leaf(px, py + RY * 0.12, (1 + r() * 0.8) * s, D[Math.floor(r() * 3)]); }
    const tiers = 5 + Math.floor(r() * 2), first = r() < 0.5 ? 1 : -1, pads = [];
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1), py = cy + RY * (0.66 - 1.4 * t) + (r() - 0.5) * 1.4 * s, wide = RX * slim(py) * Math.sqrt(Math.max(0.12, 1 - ((py - cy) / RY) ** 2 * 0.85));   // the crown's half width at this height
      const side = i === tiers - 1 ? 0 : first * (i % 2 ? 1 : -1) * (0.3 + r() * 0.16), pw = wide * (i === tiers - 1 ? 0.7 : 0.66 + r() * 0.14);
      pads.push([x + side * wide, py, pw, pw * (0.36 + r() * 0.08), (r() - 0.5) * 0.24 - side * 0.3]);                // x, y, half width, half depth, tilt: each droops a little toward its outer end
    }
    c.strokeStyle = trunk; c.lineCap = "round";
    for (const [px, py, pw] of pads) { c.lineWidth = (0.9 + pw / s * 0.07) * s; c.beginPath(); c.moveTo(x, cy + RY * 0.85); c.quadraticCurveTo(x + (px - x) * 0.25, py + 3 * s, px, py + 1 * s); c.stroke(); }   // the bough under each
    for (const [px, py, pw, ph, tilt] of pads) {                                                       // from the lowest up: each layer lies over the one below
      const on = (a, d) => { const dx = Math.cos(a) * d * pw, dy = Math.sin(a) * d * ph; return [px + dx * Math.cos(tilt) - dy * Math.sin(tilt), py + dx * Math.sin(tilt) + dy * Math.cos(tilt)]; };
      const k = Math.floor(r() * 3);                                                                   // one shade of each tone for the whole layer, so it reads as three plain bands: dark underside, body, sunlit top
      const hang = (a) => tilt + Math.cos(a) * 0.55 + (r() - 0.5) * 0.5;                               // its leaves all hang the same way: outward and a little down, as a bough's sprays do
      c.save(); c.translate(px, py); c.rotate(tilt);
      clumpShade(c, 0, 0, pw * 0.94, ph * 0.85, ph * 0.35, s, shade);                                  // only a thin line of shade below it: its own hanging leaves are its underside
      ellipse(c, 0, 0, pw * 0.94, ph * 0.9, M[0]);
      c.restore();
      for (let n = 0; n < 11 * size; n++) { const a = Math.PI * (0.04 + r() * 0.92), [lx, ly] = on(a, 0.85 + r() * 0.35); leaf(lx, ly, (0.8 + r() * 0.6) * s, D[k], hang(a)); }          // its underside, in shade: a ragged fringe of leaves, no smooth edge
      for (let n = 0; n < 34 * share * size; n++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * 1.05, [lx, ly] = on(a, d);
        const lit = sun(px, py) * 0.6 - Math.sin(a) * d * 0.9 + (px - lx) / (pw * 4) + 0.22;
        leaf(lx, ly, (0.8 + r() * 0.6) * s, (lit > 0.45 ? L : lit > -0.05 ? M : D)[k], hang(a));
      }
      for (let n = 0; n < 9 * size; n++) { const a = Math.PI * (1.1 + r() * 0.8), [lx, ly] = on(a, 0.75 + r() * 0.35); leaf(lx, ly, (0.75 + r() * 0.55) * s, L[k], hang(a)); }      // sunlit leaves along its top
      spots.push([px + (r() - 0.5) * pw, py + ph * 0.5]);
    }
  }
  if (kind < 2) {
    // A tree, not a smooth ball of fluff: its underside lies in deep shade and sprays of leaf break the outline
    for (let n = 0; n < 16 * share; n++) { const [px, py] = within(Math.PI * (0.12 + r() * 0.76), 0.78 + r() * 0.24); leaf(px, py, (1 + r() * 0.8) * s, D[Math.floor(r() * 2)]); }
    for (let n = 0; n < 22 * share; n++) { const a = Math.PI * (0.9 + r() * 1.2), [px, py] = within(a, 0.93 + r() * 0.2); leaf(px, py, (1 + r() * 0.7) * s, tone(sun(px, py) + 0.15 + (r() - 0.5) * 0.2)); }
  }
  return spots;
}
// A hollow in a trunk w wide, between lo and hi above the ground: dark, with a worn rim that catches the light on its lower lip.
// xAt gives the trunk's middle at a height, for one that leans.
function trunkHollow(c, xAt, y, s, r, w, lo, hi) {
  const h = lo + r() * (hi - lo), rx = w * (0.085 + r() * 0.03) * s, ry = rx * (1.3 + r() * 0.5),   // with its rim, never more than about a third of the trunk's width where it sits
        hx = xAt(h) + (r() - 0.5) * w * 0.14 * s, hy = y - h * s;
  ellipse(c, hx, hy, rx, ry, "#1b0f0a", "rgba(0,0,0,0.35)", 0.3 * s);
  line(c, hx - rx * 0.8, hy + ry * 0.4, hx - rx * 0.15, hy + ry * 0.95, "rgba(255,255,255,0.16)", 0.4 * s);
}
// How often a trunk has a hollow: one in five of every kind (half the dead oaks have their own)
const HOLLOW_CHANCE = 0.2;
// No two trunks alike: stout or slim, short or tall under the crown, straight, leaning or bowed, wide-rooted or not, in one of several
// barks, and now and then with the stub of a lost limb. Returns where the crown should sit: over the trunk's top, however it leans.
const BARKS = ["#6d4c41", "#5d4037", "#795548", "#5a463c", "#75604f", "#4e3a30", "#665347"];
function leafyTrunk(c, x, y, s, r, barks = BARKS) {
  const bark = barks[Math.floor(r() * barks.length)], w = r() < 0.5 ? 3.2 + r() * 1 : 4.2 + r() * 1.2, lift = r() < 0.55 ? r() * 1.5 : 1.5 + r() * 3, lean = (r() - 0.5) * (r() < 0.3 ? 4.4 : 1.6), bow = (r() - 0.5) * (r() < 0.35 ? 2.6 : 0.8);
  const height = 18 + lift, taper = 0.66 + r() * 0.24, flare = 1.3 + r() * 0.45, limbs = [];
  const at = (h) => x + (lean * h / height + bow * Math.sin(Math.PI * h / height)) * s;   // the trunk's middle, h above the ground
  if (r() < 0.6) { const side = r() < 0.5 ? -1 : 1, h = 7 + lift + r() * 2; limbs.push([at(h) + side * 0.6 * s, y - h * s, at(h) + side * (4 + r() * 2) * s, y - (h + 5 + r() * 2) * s, w * (0.28 + r() * 0.1) * s]); }   // a limb leaving the trunk under the crown
  const trunk = () => treeTrunk(c, x, y, s, w, bark, { height, taper, flare, lean, bow });
  const snags = [];                                                       // short dead branches, one or two on nearly half the trunks, bare wood where they snapped
  for (let n = r() < 0.45 ? (r() < 0.3 ? 2 : 1) : 0; n > 0; n--) {
    const side = r() < 0.5 ? -1 : 1, h = 4 + r() * (4 + lift), bx = at(h) + side * w * 0.4 * s, reach = (2 + r() * 3) * s, tip = [bx + side * reach, y - h * s - reach * (0.4 + r() * 0.5)];
    limbs.push([bx, y - h * s, ...tip, (0.9 + r() * 0.4) * s]); snags.push([...tip, tone("#c9ad8c", r() * 0.5 - 0.42)]);   // from freshly snapped and pale to long weathered and dark
  }
  for (const [x0, y0, x1, y1, lw] of limbs) line(c, x0, y0, x1, y1, tone(bark, -0.34), lw + 0.4 * s);   // their outlines first, under the trunk, and their wood after it: outlined like the trunk and growing out of it with no line across the joint
  trunk();
  for (const [x0, y0, x1, y1, lw] of limbs) { line(c, x0, y0, x1, y1, bark, lw); branchBark(c, (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], lw, r); }
  for (const [tx, ty, wood] of snags) ellipse(c, tx, ty, 0.5 * s, 0.42 * s, wood);
  if (r() < HOLLOW_CHANCE) trunkHollow(c, at, y, s, r, w, 3, 5.5 + lift);
  const fork = () => {                                                     // the trunk's top stretch painted again, inside its outline, to go over the roots of bare boughs: they grow out of it, not across it
    const side = (h, k) => [at(h) + k * w / 2 * (1.08 + (taper - 1.08) * h / height) * 0.88 * s, y - h * s], low = height - 4.5, high = height + 0.4;
    c.save(); c.beginPath(); for (const [px, py] of [side(low, -1), side(high, -1), side(high, 1), side(low, 1)]) c.lineTo(px, py); c.clip();
    trunk(); poly(c, [side(height - 0.3, -1), side(high, -1), side(high, 1), side(height - 0.3, 1)], bark);   // (plain bark over the outline across its top)
    c.restore();
  };
  return { bark, cx: at(height), cy: y - lift * s, size: 0.95 + 0.25 * (w - 3.2) / 2.2, fork };   // the crown in keeping with the trunk: 0.95 of the usual size on the slimmest, 1.2 on the stoutest
}
// A conifer's needles, two kinds (a blue-green and a yellower one): in shade, plain, and in the sun
const PINE_GREENS = [
  [["#163c26", "#1a442a", "#1e4b2e"], ["#27603a", "#2c6a3f", "#327244"], ["#4a8a57", "#559561", "#619f6b"]],
  [["#1f4220", "#254a22", "#2a5225"], ["#35682c", "#3c7231", "#447a35"], ["#5e9344", "#6a9d4c", "#76a755"]],
  [["#183e26", "#1b4429", "#1f4a2d"], ["#285e3a", "#2c663e", "#316e43"], ["#467f52", "#4f8959", "#599362"]],   // deep forest green
  [["#284a2a", "#2d522e", "#325a32"], ["#44763f", "#4b7e44", "#52864a"], ["#72a264", "#7dac6e", "#88b678"]],   // a lighter, softer green
];
// A birch's small leaves: pale, yellowish greens, as their shaded, plain and sunlit tones
const BIRCH_GREENS = [["#5f8a3c", "#6a9644", "#74a04c"], ["#86b25a", "#93b86a", "#9cc070"], ["#a6c484", "#b4d08f", "#c3db9e"]];
// A broadleaf tree's leaves: five greens (fresh, olive, deep, then the trees' own two, greyish and yellowish), each as its shaded, plain and sunlit tones.
// The plants that share them take the first three.
// Green foliage reads crisp when its tones stand well apart: a palette with its shaded tones deepened and its sunlit ones lifted
// (not the autumn palettes: deepened, their reds turn to maroon and their golds to olive)
const crisp = ([D, M, L]) => [D.map((h) => tone(h, -0.24)), M, L.map((h) => tone(h, 0.14))];
const LEAF_GREENS = [
  [["#2b5c2e", "#32692f", "#397a3c"], ["#44772d", "#4b8a3c", "#528834"], ["#5b903b", "#6aa24a", "#7ab357"]],
  [["#3a5522", "#42602a", "#4a6b2a"], ["#56782f", "#5f8236", "#6c8a42"], ["#789a48", "#86a652", "#93b25e"]],
  [["#1f4a24", "#25532a", "#2b5c2e"], ["#346b36", "#3a743c", "#3f7a43"], ["#4a8a4c", "#579856", "#64a562"]],
  [["#2a5234", "#2f5a38", "#35623d"], ["#447c4b", "#4a8450", "#528c57"], ["#6aa068", "#74aa72", "#80b47c"]],
  [["#3c6422", "#436c26", "#4a742a"], ["#5a8a2c", "#629230", "#6a9a36"], ["#86b448", "#92bc54", "#9ec460"]],
].map(crisp);
const AUTUMN_BARKS = ["#5d4037", "#4e342e", "#6d4c41", "#584338", "#463128", "#6a5446"];
// An autumn tree's leaves: orange, gold, russet and a mix, each as its shaded, plain and sunlit tones
const AUTUMN_LEAVES = [
  [["#a0481c", "#b25522", "#c26126"], ["#cf6424", "#d67a30", "#dd8f3c"], ["#deae4c", "#e5b95c", "#ecc56c"]],
  [["#a87f24", "#b88d2a", "#c59a30"], ["#d1a235", "#d7b045", "#dcbd55"], ["#e5d07e", "#ead78c", "#efde9a"]],
  [["#7f331a", "#8f3c1d", "#9e4420"], ["#ad4a22", "#b8552b", "#c35f33"], ["#d6835a", "#dd9068", "#e39d76"]],
  [["#8f3331", "#ab3f3a", "#a8551f"], ["#d2742c", "#c96a2a", "#d1a235"], ["#deae4c", "#e08a3c", "#e5c060"]],
];
const DRAW_DECO = {
  tree(c, x, y, s, v, r) {
    if (v === 1) s = Math.max(s, 1.05) * 1.68;                               // pines grow tall, and never stay small
    else if (v <= 4) s = 1.72 + (s - 0.95) * 0.23;                            // the leafy trees on a trunk (broadleaf, birch, cherry, autumn) stand in scale with the towers and animals, and close to one another in size: 0.95 to 1.4 becomes 1.72 to 1.82
    else s = Math.max(s, 1.1) * 1.24;                                        // the leafless trees, a little larger than their given size like the rest, and never small
    standingShadow(c, x, y + 4 * s, 12 * s, 40 * s);                         // a tree stands about 12 either side of its trunk and 40 tall, times its scale
    if (v === 0) {                                                           // broadleaf: a knobbly canopy of blobs
      const { bark: trunk, cx, cy, size } = leafyTrunk(c, x, y, s, r);                                         // runs up into the canopy
      const spots = leafyCrown(c, cx, cy, s, r, LEAF_GREENS[Math.floor(r() * LEAF_GREENS.length)], trunk, undefined, 1, size);                     // where fruit could hang: in among the leaves
      if (r() < 0.3) for (let n = 0, most = 2 + Math.floor(r() * 3); n < most && spots.length; n++) {     // now and then a few fruits among the leaves
        const [fx, fy] = spots.splice(Math.floor(r() * spots.length), 1)[0], ripe = r() < 0.5 ? "#d8402f" : "#f0a51e";
        circle(c, fx + 0.2 * s, fy + 0.25 * s, 0.8 * s, "rgba(18,46,16,0.5)"); circle(c, fx, fy, 0.72 * s, ripe); circle(c, fx - 0.22 * s, fy - 0.22 * s, 0.25 * s, "rgba(255,255,255,0.45)");
      }
    } else if (v === 1) {                                                    // pine: a tall straight trunk under whorls of needled boughs
      // A conifer: a slim straight trunk, bare at the foot; whorls of boughs that droop low down and lift toward the top, each a dark spray
      // with needles lit along its upper side; a narrow ragged cone ending in a leader
      const w = 3 + r() * 1.4, H = 36 + r() * 8, lean = (r() - 0.5) * 2, size = 0.88 + 0.24 * (w - 3) / 1.4, at = (h) => x + lean * h / H * s;
      const [D, M, L] = flatTones(PINE_GREENS[Math.floor(r() * PINE_GREENS.length)]), pick = (pal) => pal[Math.floor(r() * 3)];
      treeTrunk(c, x, y, s, w, BARKS[Math.floor(r() * BARKS.length)], { height: H - 2, taper: 0.3, flare: 1.3, lean: lean * (H - 2) / H });
      if (r() < HOLLOW_CHANCE) trunkHollow(c, at, y, s, r, w, 2.5, 5.5);
      const tips = [];                                                         // where a cone could hang
      rimmed(c, [x - 26 * s, y - (H + 5) * s, x + 26 * s, y + 6 * s], tone(D[0], -0.06), 0.24 * s, (q) => {   // its boughs, rimmed in a darker shade of their own needles
        const bough = (bx, by, side, len, droop) => {                            // one bough from (bx, by) out to `side`, sagging by `droop` at its tip (rising, if negative)
          const k = len / s, pt = (t, off = 0) => [bx + side * len * t, by + droop * t * t + off * s];
          poly(q, [pt(0, -1), pt(0.5, -1.2), pt(1), pt(0.75, 1 + k * 0.16), pt(0.35, 1.2 + k * 0.2), pt(0, 2.2)], pick(D));   // its shaded body
          for (let n = 0, most = 8 + k * 1.6; n < most; n++) {                   // needles: those on top lie along the bough in the light, those beneath hang in its shade
            const t = r(), up = r() < 0.5, [px, py] = pt(t, up ? -0.5 - r() * 0.9 : r() * (1 + k * 0.16) * (1 - t * 0.6));
            const a = up ? -0.15 + r() * 0.5 : 0.6 + r() * 0.7, l = (1.6 + r() * 1.2) * s;
            line(q, px, py, px + side * Math.cos(a) * l, py + Math.sin(a) * l, pick(up ? (side < 0 ? L : M) : side < 0 ? M : D), 0.45 * s);
          }
          tips.push(pt(0.8, 1.5));
        };
        const tiers = 8 + Math.floor(r() * 3), h0 = 7 + r() * 3, spread = (11 + r() * 3.5) * size * s;
        for (let i = 0; i < tiers; i++) {                                        // from the lowest whorl up: each lies over the one below
          const u = i / (tiers - 1), h = h0 + (H - 4 - h0) * u + (r() - 0.5), reach = spread * (1 - 0.82 * u), by = y - h * s, near = r() < 0.5 ? -1 : 1;
          for (const side of [-1, 1]) bough(at(h), by, side, reach * (0.8 + r() * 0.4), reach * (0.34 - 0.55 * u));
          bough(at(h) - near * reach * 0.28, by + 1.2 * s, near, reach * 0.56, reach * 0.16);   // and one toward us, across the trunk
        }
        line(q, at(H - 4), y - (H - 4) * s, at(H), y - H * s, pick(M), 0.9 * s);   // the leader
      });
      if (r() < 0.3) for (let n = 0, most = 2 + Math.floor(r() * 3); n < most; n++) {   // now and then a few cones hanging under the boughs
        const [px, py] = tips[Math.floor(r() * tips.length)];
        ellipse(c, px, py + 1.3 * s, 0.75 * s, 1.5 * s, "#7a5a44", "rgba(40,26,18,0.5)", 0.3 * s);
      }
    } else if (v === 3) {                                                    // cherry: dark trunk and spreading limbs, clusters of blossom in its own shade of pink
      // A cherry in bloom: a short dark trunk, banded across like real cherry bark, forking low into limbs that spread up and out; a rounded
      // crown with no leaves yet, only blossom in round clusters along the outer half of every limb, so the dark wood shows beneath and between.
      const { hue, sat, lit } = cherryTone(r);                                                             // its own shade: peach-pink to magenta, or nearly white (the first numbers drawn: the falling petals in draw.js take theirs the same way)
      const pink = (dl, ds = 0) => `hsl(${hue},${sat + ds}%,${Math.max(40, Math.min(98, lit + dl))}%)`, BARK = "#43302b";
      const lean = (r() - 0.5) * 2.6, bow = (r() - 0.5) * 1.4, tw = r() < 0.5 ? 2.8 + r() * 0.7 : 3.5 + r() * 0.9, th = 8 + r() * 3.5, fx = x + lean * s, fork = y - (th - 1) * s, size = 0.82 + 0.36 * (tw - 2.8) / 1.6;   // the crown in keeping with the trunk   // no two trunks alike; the limbs leave from wherever its top stands
      treeTrunk(c, x, y, s, tw, BARK, { height: th, taper: 0.8, flare: 1.3 + r() * 0.3, lean, bow });
      for (let i = 0; i < 3; i++) { const u = (2.2 + i * 2.5 + r() * 0.8) / th, bx = x + (lean * u + bow * Math.sin(Math.PI * u)) * s, by = y - u * th * s, bw = tw * (0.36 - i * 0.04) * s; line(c, bx - bw, by, bx + bw * (0.3 + r() * 0.7), by - 0.3 * s, "rgba(214,188,170,0.34)", 0.55 * s); }   // the bark's pale bands
      if (r() < HOLLOW_CHANCE) trunkHollow(c, (h) => x + (lean * h / th + bow * Math.sin(Math.PI * h / th)) * s, y, s, r, tw, 2.6, th - 3.5);
      const limbs = 4 + Math.floor(r() * 3), buds = [];
      c.strokeStyle = BARK; c.lineCap = "round";
      for (let i = 0; i < limbs; i++) {
        const u = (i + 0.5 + (r() - 0.5) * 0.6) / limbs, a = -Math.PI * (0.84 - 0.68 * u), len = (11.5 + r() * 5) * size * s * (0.85 + 0.25 * Math.abs(Math.sin(a)));   // fanned up and out, no two the same length: an uneven crown, never a wide flat one
        const ex = fx + Math.cos(a) * len * 0.72, ey = fork + Math.sin(a) * len - 2.5 * s, mx = fx + Math.cos(a) * len * 0.5, my = fork + Math.sin(a) * len * 0.35 - 1 * s;   // each bows outward first, then lifts
        const at = (t) => [(1 - t) * (1 - t) * fx + 2 * t * (1 - t) * mx + t * t * ex, (1 - t) * (1 - t) * fork + 2 * t * (1 - t) * my + t * t * ey];
        for (let k = 0; k < 6; k++) { const [ax, ay] = at(k / 6), [bx, by] = at((k + 1) / 6); c.lineWidth = Math.min(2.5, tw * 0.55) * (1 - k * 0.13) * s; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); }   // thick at the fork, fine at the tip
        for (let t = 0.48 + r() * 0.08; t <= 1.001; t += 0.12 + r() * 0.05) { const [bx, by] = at(Math.min(1, t)); buds.push([bx + (r() - 0.5) * 3 * s, by - 0.6 * s + (r() - 0.5) * 2.6 * s, (2.1 + r() * 1.3) * (0.5 + 0.5 * size) * s]); }   // blossom strung along its outer half
        for (const t of [0.46 + r() * 0.1, 0.64 + r() * 0.1, 0.84 + r() * 0.08]) {                        // side twigs, each with a spray at its tip
          const [tx, ty] = at(t), ta = a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), tl = (4 + r() * 3.5) * s, sx = tx + Math.cos(ta) * tl * 0.8, sy = ty + Math.sin(ta) * tl - 0.8 * s;
          line(c, tx, ty, sx, sy, BARK, 0.8 * s);
          buds.push([sx, sy - 0.4 * s, (2 + r() * 1.2) * s]);
        }
      }
      buds.sort((a, b) => b[1] - a[1]);                                                                   // the lowest first: each spray lies over the one below it
      const span = 11 * s, top = fork - 15 * s;
      rimmed(c, [fx - 30 * s, fork - 38 * s, fx + 30 * s, fork + 8 * s], `hsl(${hue},${Math.max(12, sat - 8)}%,${Math.max(34, lit - 16)}%)`, 0.24 * s, (k) => {   // its blossom, rimmed in a deeper shade of its own pink
        for (const [i, [bx, by, br]] of buds.entries()) {
          const sun = (top - by) / (10 * s) + (fx - bx) / (2.4 * span) + 0.6;                               // lit from the upper left: about 0 in the shade, 1 in full sun
          circle(k, bx + 0.4 * s, by + 0.9 * s, br * 0.9, `hsla(${hue},${Math.max(12, sat - 8)}%,${Math.max(34, lit - 34)}%,0.42)`);   // its shade on the blossom and wood beneath
          circle(k, bx, by, br * 0.8, pink(-7, 4));                                                    // three flat tones, as the other crowns are painted: this the shaded one
          for (let n = 0; n < 9; n++) {                                                                     // the blossoms themselves: small, pale above, deeper below
            const a = r() * 6.283, d = Math.sqrt(r()) * br * 1.35, px = bx + Math.cos(a) * d, py = by + Math.sin(a) * d * 0.9, up = (by - py) / br + sun - 0.5 + (r() - 0.5) * 0.2;
            circle(k, px, py, (0.7 + r() * 0.5) * s, up > 0.5 ? pink(13, -14) : up > 0 ? pink(5, -6) : pink(-7, 4));
            if (n === 4 && i % 3 === 0) circle(k, px, py, 0.32 * s, pink(-26, 12));                         // here and there one shows its deep pink heart
          }
        }
      });
      for (let i = 0; i < 7; i++) ellipse(c, x + (r() - 0.5) * 30 * s, y - 1 * s + r() * 4.5 * s, 0.95 * s, 0.55 * s, pink(r() < 0.5 ? 6 : 12, -8));   // fallen petals
    } else if (v === 4) {                                                    // autumn: a canopy turned gold, orange or red, leaves on the ground
      const { bark: trunk, cx, cy, size, fork } = leafyTrunk(c, x, y, s, r, AUTUMN_BARKS);
      const pal = AUTUMN_LEAVES[Math.floor(r() * AUTUMN_LEAVES.length)], drop = r(), share = drop < 0.45 ? 1 : drop < 0.75 ? 0.58 : drop < 0.9 ? 0.36 : 0.2;   // over half have begun to drop their leaves: some half of them, some most, a few nearly all
      for (let i = 0, n = share > 0.45 ? Math.round((1 - share) * 8) : 0; i < n; i++) line(c, cx, cy - 14 * s, cx + (r() - 0.5) * 16 * s, cy - 25 * s - r() * 5 * s, trunk, 1.2 * s);   // bare twigs, showing where the leaves have gone
      leafyCrown(c, cx, cy, s, r, pal, trunk, "98,44,18", share, size);
      if (share < 0.45) fork();
      for (let i = 0, n = Math.round(6 + (1 - share) * 12); i < n; i++) { c.fillStyle = pal[1 + Math.floor(r() * 2)][Math.floor(r() * 3)]; c.beginPath(); c.ellipse(x + (r() - 0.5) * 30 * s, y - 1 * s + r() * 4, 1.7, 0.8, r() * 3.14, 0, 6.3); c.fill(); }   // fallen leaves, the size of the ones still falling (see drawTreeFall), whatever the tree's
    } else if (v === 5) {                                                    // bare: a leafless tree, a tapering trunk that forks into bending boughs and fine twigs
      const trunk = ["#5d4037", "#4e342e", "#6d4c41"][Math.floor(r() * 3)];
      treeTrunk(c, x, y, s, 4.9, trunk, { height: 15, taper: 0.55 });                                  // slender, thinning toward the fork
      if (r() < HOLLOW_CHANCE) trunkHollow(c, () => x, y, s, r, 4, 3, 6.5);
      const bough = (bx, by, ang, len, wd, depth) => {
        let px = bx, py = by, a = ang;                                         // each bough bends as it rises and thins toward its tip
        for (let i = 0; i < 3; i++) {
          const nx = px + Math.cos(a) * len / 3, ny = py + Math.sin(a) * len / 3;
          line(c, px, py, nx, ny, trunk, wd * (1 - i * 0.18)); px = nx; py = ny;
          a += (r() - 0.5) * 0.5 + (-Math.PI / 2 - a) * 0.12;                 // wandering, but always reaching up
        }
        if (depth > 0) {
          bough(px, py, a - 0.35 - r() * 0.35, len * 0.66, wd * 0.6, depth - 1); bough(px, py, a + 0.35 + r() * 0.35, len * 0.66, wd * 0.6, depth - 1);
          if (r() < 0.5) bough(px, py, a + (r() - 0.5) * 0.3, len * 0.5, wd * 0.5, 0);                  // sometimes a third twig between them
        } else if (r() < 0.14) circle(c, px, py, 1 * s, r() < 0.5 ? "#bf360c" : "#f9a825");            // the odd leaf still clinging
      };
      bough(x - 1.6 * s, y - 9 * s, -Math.PI / 2 - 0.8, 10 * s, 2.1 * s, 2);                            // a low bough to the left, one higher to the right ...
      bough(x + 1.6 * s, y - 11.5 * s, -Math.PI / 2 + 0.7, 10 * s, 2.1 * s, 2);
      bough(x - 0.5 * s, y - 14.5 * s, -Math.PI / 2 - 0.28, 11 * s, 2.3 * s, 2);                        // ... and the crown forking in two
      bough(x + 0.5 * s, y - 14.5 * s, -Math.PI / 2 + 0.3, 10.5 * s, 2.2 * s, 2);
      for (let i = 0; i < 4; i++) circle(c, x + (r() - 0.5) * 26 * s, y - 1 * s + r() * 4, 1 * s, r() < 0.5 ? "#bf360c" : "#f9a825");   // the last fallen leaves
    } else if (v === 6) {                                                    // dead oak: a stout, gnarled trunk that forks into heavy crooked limbs, a broken stub, often a hollow, a few brown leaves still clinging
      const bark = ["#4e342e", "#3e2723", "#5d4037"][Math.floor(r() * 3)];
      // A limb is solid wood, not a stroke: thick where it leaves the trunk and thinning along a crooked path, shaded
      // underneath and lit along the top. It forks at its end, down to fine twigs.
      const limb = (bx, by, ang, len, wd, depth) => {
        const steps = 4, pts = [[bx, by]], L = [], R = []; let a = ang, px = bx, py = by;
        for (let i = 0; i < steps; i++) { px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps; pts.push([px, py]); a += (r() - 0.5) * 0.8 + (-Math.PI / 2 - a) * 0.12; }
        const half = (i) => wd / 2 * (1 - 0.58 * i / steps);
        pts.forEach(([qx, qy], i) => { const n = pts[Math.min(i + 1, steps)], m = pts[Math.max(i - 1, 0)], dx = n[0] - m[0], dy = n[1] - m[1], l = Math.hypot(dx, dy) || 1, h = half(i); L.push([qx + dy / l * h, qy - dx / l * h]); R.push([qx - dy / l * h, qy + dx / l * h]); });
        poly(c, [...L, ...R.reverse()], bark);
        for (let i = 0; i < steps; i++) {
          const h0 = half(i), h1 = half(i + 1);
          line(c, pts[i][0] + h0 * 0.3, pts[i][1] + h0 * 0.45, pts[i + 1][0] + h1 * 0.3, pts[i + 1][1] + h1 * 0.45, "rgba(0,0,0,0.2)", (h0 + h1) * 0.45);            // shaded below and to the right
          line(c, pts[i][0] - h0 * 0.45, pts[i][1] - h0 * 0.5, pts[i + 1][0] - h1 * 0.45, pts[i + 1][1] - h1 * 0.5, "rgba(255,255,255,0.13)", Math.max(0.4, (h0 + h1) * 0.16));   // lit from the upper left
        }
        const tip = wd * 0.42;
        if (depth > 0) { limb(px, py, a - 0.45 - r() * 0.45, len * 0.64, tip * 1.05, depth - 1); limb(px, py, a + 0.35 + r() * 0.5, len * 0.6, tip, depth - 1); }
        else {
          for (const da of [-0.5 - r() * 0.3, 0.3 + r() * 0.4]) line(c, px, py, px + Math.cos(a + da) * len * 0.5, py + Math.sin(a + da) * len * 0.5, bark, Math.max(0.5, tip * 0.8));   // twigs
          if (r() < 0.3) ellipse(c, px + (r() - 0.5) * 2 * s, py + 1 * s, 1.3 * s, 0.8 * s, r() < 0.5 ? "#8d6e63" : "#9c6b3f");                                                 // a clinging dead leaf
        }
        if (depth > 0 && r() < 0.6) { const [qx, qy] = pts[2], da = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.4); line(c, qx, qy, qx + Math.cos(a + da) * len * 0.35, qy + Math.sin(a + da) * len * 0.35, bark, Math.max(0.5, wd * 0.22)); }   // a side twig
      };
      const flip = r() < 0.5 ? -1 : 1;                                                                    // which way the tree is turned
      limb(x - flip * 2 * s, y - 8 * s, -Math.PI / 2 - flip * 1.05, 11 * s, 3 * s, 1);                    // a low limb reaching out one way (behind the trunk where it leaves it) ...
      { const bx = x + flip * 2.4 * s, by = y - 6.5 * s, ex = bx + flip * 4.2 * s, ey = by - 2.6 * s;    // ... and on the other side the stub of one that broke off, its pale heartwood showing
        poly(c, [[bx, by - 1.5 * s], [ex, ey - 1.1 * s], [ex + flip * 0.5 * s, ey + 1 * s], [bx, by + 1.7 * s]], bark);
        line(c, bx, by + 1.2 * s, ex, ey + 0.7 * s, "rgba(0,0,0,0.2)", 0.9 * s);
        ellipse(c, ex + flip * 0.2 * s, ey, 0.7 * s, 1.15 * s, "#b39a7c", "#6f5a44", 0.4 * s); }
      treeTrunk(c, x, y, s, 6.6, bark, { height: 13, taper: 0.8, flare: 1.8 });                           // stout, spreading at the roots
      limb(x - 1.1 * s, y - 11 * s, -Math.PI / 2 - 0.5 - r() * 0.2, 10.5 * s, 3.5 * s, 2);                // the trunk forks in two heavy limbs
      limb(x + 1.2 * s, y - 11 * s, -Math.PI / 2 + 0.4 + r() * 0.25, 10 * s, 3.3 * s, 2);
      if (r() < 0.5) {                                                                                 // half of them have a hollow
      ellipse(c, x - flip * 0.6 * s, y - 4.6 * s, 1.1 * s, 1.9 * s, "#1b0f0a", "rgba(0,0,0,0.35)", 0.4 * s);   // the hollow: dark, with a worn rim ...
      line(c, x - flip * 0.6 * s - 0.9 * s, y - 3.8 * s, x - flip * 0.6 * s - 0.2 * s, y - 2.8 * s, "rgba(255,255,255,0.16)", 0.6 * s);   // ... that catches the light on its lower lip
      }
      for (let i = 0; i < 4; i++) ellipse(c, x + (r() - 0.5) * 26 * s, y + r() * 4 * s, 1.3 * s, 0.75 * s, r() < 0.5 ? "#8d6e63" : "#9c6b3f");   // dry leaves on the ground
    } else {                                                                 // birch: slim white trunk with dark bands, a tall airy crown
      // A silver birch: a slim white trunk, often leaning a little, rough and dark at the foot and marked with dark bands and the black scars of
      // lost twigs; thin dark branches rising steeply; a tall, narrow, airy crown of small pale leaves in loose sprays, the lowest twigs hanging
      const w = 2.6 + r() * 1.3, lean = (r() - 0.5) * 3.4, bow = (r() - 0.5) * 2, H = 24, size = 0.9 + 0.2 * (w - 2.6) / 1.3, at = (h) => x + (lean * h / H + bow * Math.sin(Math.PI * h / H)) * s;
      treeTrunk(c, x, y, s, w, "#e9ebe6", { height: H, taper: 0.7, flare: 1.35, edge: "#6e6e6c", lean, bow });
      poly(c, [[x - w * 0.86 * s, y + 4 * s], [x - w * 0.56 * s, y - 1.5 * s], [x - w * 0.3 * s, y - 3.6 * s], [x + w * 0.1 * s, y - 2.4 * s], [x + w * 0.5 * s, y - 3.2 * s], [x + w * 0.86 * s, y + 4 * s]], "rgba(58,54,50,0.5)");   // the old bark at the foot: dark and cracked
      for (let i = 0, n = 6 + Math.floor(r() * 3); i < n; i++) {                                           // bands across the bark, no two alike, and here and there a black scar
        const h = 3.5 + (i + r() * 0.7) * 17 / n, half = w * (0.5 - 0.012 * h) * s, from = -1 + r() * 0.9, to = from + 0.5 + r() * 1.1;
        line(c, at(h) + half * from, y - h * s, at(h) + half * Math.min(1, to), y - (h + (r() - 0.5) * 0.5) * s, "#3f3f3d", (0.45 + r() * 0.4) * s);
        if (r() < 0.3) { const sx = at(h + 1.2) + half * (r() - 0.5) * 0.9, sy = y - (h + 1.2) * s; poly(c, [[sx - 0.9 * s, sy + 0.5 * s], [sx, sy - 0.6 * s], [sx + 0.9 * s, sy + 0.5 * s]], "#33312f"); }
      }
      if (r() < HOLLOW_CHANCE) trunkHollow(c, at, y, s, r, w, 4, 9);
      const [D, M, L] = flatTones(BIRCH_GREENS), RX = (7.4 + r() * 1.6) * size * s, RY = (12 + r() * 2.2) * size * s, cx = at(H), cy = y - 11 * s - RY;
      const inside = (a, d) => { const py = cy + Math.sin(a) * d * RY; return [cx + Math.cos(a) * d * RX * (1 - 0.3 * Math.max(0, (cy - py) / RY)), py]; };   // narrowing a little toward the top
      c.strokeStyle = "#544a42"; c.lineCap = "round";
      for (let i = 0, n = 5 + Math.floor(r() * 3); i < n; i++) {                                           // thin branches, each leaving the trunk steeply upward
        const h = 11 + (i + r()) * 12 / n, side = i % 2 ? 1 : -1, a = -Math.PI / 2 + side * (0.4 + r() * 0.35), len = (5 + r() * 5) * size * s, bx = at(h), by = y - h * s;
        c.lineWidth = (0.9 - i * 0.06) * s; c.beginPath(); c.moveTo(bx, by); c.quadraticCurveTo(bx + Math.cos(a) * len * 0.6, by + Math.sin(a) * len * 0.45, bx + Math.cos(a) * len, by + Math.sin(a) * len); c.stroke();
      }
      rimmed(c, [cx - 18 * s, cy - RY - 8 * s, cx + 18 * s, cy + RY + 12 * s], tone(D[0], -0.5), 0.42 * s, (k) => {   // its crown, rimmed in a darker shade of its own leaves
        k.fillStyle = "rgba(92,134,62,0.5)"; k.beginPath(); for (let n = 0; n < 28; n++) { const [px, py] = inside(n / 28 * 6.283, 0.86); n ? k.lineTo(px, py) : k.moveTo(px, py); } k.fill();   // the crown's own shade, thin enough for the branches to show through
        const leaf = (px, py, l, col) => leafDab(k, px, py, l, col, r() * 3.14, 0.6);
        const sprays = Array.from({ length: Math.round((30 + r() * 10) * size * size) }, (_, n) => [...inside(r() * 6.283, n < 2 ? 0.2 : Math.sqrt(r()) * 0.95), (2 + r() * 1.3) * s]);   // the first two sit over the trunk's top
        sprays.sort((a, b) => b[1] - a[1]);                                                                 // the lowest first
        for (const [kx, ky, kr] of sprays) {
          const lit = (cy - ky) / (RY * 0.7) + (cx - kx) / (RX * 2.4), pal = lit > 0.3 ? L : lit > -0.25 ? M : D;
          if (ky > cy + RY * 0.35 && r() < 0.55) {                                                          // a hanging twig under the low sprays, strung with leaves
            const drop = (3 + r() * 3.5) * s, sway = (r() - 0.5) * 1.6 * s;
            line(k, kx, ky, kx + sway, ky + drop, "#544a42", 0.35 * s);
            for (let n = 1; n <= 4; n++) leaf(kx + sway * n / 4 + (r() - 0.5) * 1.2 * s, ky + drop * n / 4, (0.75 + r() * 0.4) * s, (pal === L ? M : D)[Math.floor(r() * 3)]);
          }
          for (let n = 0; n < 11; n++) { const a = r() * 6.283, d = Math.sqrt(r()) * kr * 1.2, py = ky + Math.sin(a) * d * 0.85; leaf(kx + Math.cos(a) * d, py, (0.8 + r() * 0.5) * s, (py < ky ? pal : pal === L ? M : D)[Math.floor(r() * 3)]); }
        }
      });
    }
    grassFringe(c, x, y + 3.6 * s, 5.5 * s, r, 0.6);
  },
  leaves(c, x, y, s, v, r) {                                                 // a drift of fallen leaves lying flat on the grass
    const pal = [["#cf6424", "#dd8f3c", "#ad4a22", "#deae4c"], ["#d1a235", "#dcbd55", "#d2742c", "#b56a35"], ["#ab3f3a", "#c35f33", "#d6835a", "#d1a235"]][v];
    const n = 7 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = r() * 14 * s, lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d * 0.5;
      c.save(); c.translate(lx, ly); c.rotate(r() * Math.PI);
      ellipse(c, 0, 0, 1.9 * s, 1.1 * s, pal[Math.floor(r() * pal.length)]);
      c.restore();
    }
  },
  pebbles(c, x, y, s, v, r) {                                                // a few small stones lying together
    const greys = [["#8d8d8d", "#b0b0b0"], ["#9e9789", "#c4bcae"], ["#7d8a92", "#a6b3bb"]][v];
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const px = x + (i - (n - 1) / 2) * 6 * s + (r() - 0.5) * 4, py = y + (r() - 0.5) * 4, pr = (1.6 + r() * 1.6) * s;
      ellipse(c, px, py + 1, pr * 1.1, pr * 0.5, "rgba(20,50,15,0.25)");
      ellipse(c, px, py, pr, pr * 0.7, greys[0], "rgba(40,40,40,0.22)", 0.5);
      ellipse(c, px - pr * 0.25, py - pr * 0.25, pr * 0.45, pr * 0.3, greys[1]);
    }
  },
  rock(c, x, y, s, v, r) {                                                   // a boulder: a lumpy outline with a flat foot, lit on its upper left, shaded on its right and underside
    shadow(c, x, y + 5 * s, 12 * s, 4 * s);
    const [mid, dark, light] = [["#8d8d8d", "#5f5f5f", "#aaaaaa"], ["#9e9789", "#6b655a", "#bdb5a6"], ["#7d8a92", "#4f5a61", "#9fadb5"]][v];
    const n = 9, rx = (8.5 + r() * 3) * s, ry = (6 + r() * 2.5) * s, pts = [];
    for (let i = 0; i < n; i++) {                                              // round the stone from its left side, over the top, to the right and along the foot
      const a = -Math.PI + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.3, k = 0.82 + r() * 0.3;
      pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k * (Math.sin(a) > 0 ? 0.55 : 1)]);   // the underside is flattened where it sits in the grass
    }
    const ridge = [x + (0.5 + r() * 2.5) * s, y - (0.5 + r() * 2) * s];        // where its three faces meet
    const inward = ([px, py], f) => [px + (ridge[0] - px) * f, py + (ridge[1] - py) * f];
    poly(c, pts, mid);
    poly(c, [ridge, pts[4], pts[5], pts[6], pts[7]], dark);                    // the shaded right side and underside
    poly(c, [inward(pts[0], 0.18), inward(pts[1], 0.1), inward(pts[2], 0.1), inward(pts[3], 0.14), ridge], light);   // the sunlit upper face
    line(c, ridge[0], ridge[1], pts[8][0] + (ridge[0] - pts[8][0]) * 0.25, pts[8][1] + (ridge[1] - pts[8][1]) * 0.25, dark, 0.8 * s);   // the edge between the two front faces
    if (r() < 0.6) { const kx = ridge[0] - (2 + r() * 3) * s, ky = ridge[1] - (1 + r() * 2) * s; line(c, kx, ky, kx - 1.5 * s, ky + 2.5 * s, dark, 0.8); line(c, kx - 1.5 * s, ky + 2.5 * s, kx - 0.5 * s, ky + 4.5 * s, dark, 0.8); }   // a crack down the lit face
    for (let i = 0; i < 3; i++) circle(c, x + (r() - 0.5) * rx, y + (r() - 0.7) * ry * 0.7, (0.5 + r() * 0.5) * s, i ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)");   // flecks in the stone
    poly(c, pts, null, "rgba(45,45,45,0.4)", 0.7);                             // a soft outline round the whole of it
    if (r() < 0.55) { const mx = x - rx * (0.2 + r() * 0.5); circle(c, mx, y + ry * 0.3, 2.3 * s, "#5b8f33"); circle(c, mx + 2.4 * s, y + ry * 0.42, 1.7 * s, "#6ea83f"); circle(c, mx - 1 * s, y - ry * 0.55, 1.5 * s, "#6ea83f"); }   // moss at its foot and on its shoulder
    if (r() < 0.45) {                                                          // a smaller stone beside it, lit the same way
      const sx = x + rx + 2.5 * s, sy = y + 2.5 * s, small = [[sx - 3.4 * s, sy + 1.2 * s], [sx - 2.4 * s, sy - 1.8 * s], [sx + 0.6 * s, sy - 2.6 * s], [sx + 3.4 * s, sy - 0.4 * s], [sx + 2.6 * s, sy + 1.8 * s]];
      poly(c, small, mid);
      poly(c, [small[1], small[2], [sx + 0.4 * s, sy - 0.4 * s], [sx - 2 * s, sy + 0.2 * s]], light);
      poly(c, [[sx + 0.4 * s, sy - 0.4 * s], small[2], small[3], small[4]], dark);
      poly(c, small, null, "rgba(45,45,45,0.4)", 0.7);
    }
    grassFringe(c, x, y + ry * 0.55 + 1.2 * s, rx * 0.95, r, 0.7);
  },
  bush(c, x, y, s, v, r, kin) {
    // A shrub: a plump dome of one to three humps sitting on the ground, clothed in tufts of three rounded leaves that fan out from its
    // heart and scallop its outline. Some shrubs have turned russet; some carry berries or blossom among the leaves. Most of the
    // time one of the small plants above grows in its place
    s *= 1.2;                                                                // in scale with the trees: its leaves are the size of theirs
    const russet = kin() < 0.22, [dark, M, lit] = flatTones((russet ? AUTUMN_LEAVES : LEAF_GREENS)[v]), shade = russet ? "98,44,18" : "18,46,16";
    const D = dark.map((h) => tone(h, 0.14)), L = lit.map((h) => tone(h, -0.07));   // low in the grass a shrub is seen in a softer light than a tree's crown: its shaded and sunlit leaves stand less far apart
    const rim = tone(M[0], russet ? -0.32 : -0.22);                            // its outline: a darker shade of its plain leaves, not of its shaded ones, or it looks cut out and laid on the grass (turned leaves are pale and need a deeper one)
    if (kin() < 0.72) {
      const plant = pick(PLANTS, kin), foot = y + 4 * s;
      shadow(c, x + 1.5 * s, foot + 0.6 * s, 7.5 * s, 2.4 * s);
      ellipse(c, x, foot + 0.3 * s, 4.5 * s, 1.3 * s, "rgba(12,30,6,0.3)");                               // dark where it meets the ground
      const front = FINE_PLANTS.includes(plant) ? foot + 1 * s + (plant(c, x, foot, s, r, [D, M, L], shade) || 0) : rimmed(c, [x - 22 * s, y - 24 * s, x + 22 * s, y + 10 * s], rim, 0.22 * s, (k) => {
        plant(k, x, foot, s, r, [D, M, L], shade);
        const dusk = k.createLinearGradient(0, foot - 6 * s, 0, foot + 1 * s); dusk.addColorStop(0, `rgba(${shade},0)`); dusk.addColorStop(1, `rgba(${shade},0.55)`);
        onLeaves(k, () => { k.fillStyle = dusk; k.fillRect(x - 22 * s, foot - 6 * s, 44 * s, 12 * s); });       // darker toward its foot, down in the grass
        return paintedFoot(k, x - 3.4 * s, x + 3.4 * s, y - 24 * s, y + 10 * s, 0.22 * s);
      });
      grassFringe(c, x, front, 3.4 * s, r, 0.28);                          // rooted where its lowest leaves really reach, so no grass floats above them
      return;
    }
    const fine = s;                                                          // (its berries and blossom keep to the size they have on any shrub)
    s *= 1.2 + r() * 0.45;                                                   // a mound of leaves is the largest of the shrubs, and they differ widely
    shadow(c, x, y + 5 * s, 13.5 * s, 4.4 * s);
    const RX = (10 + r() * 3.5) * s, H = (14 + r() * 3.5) * s, base = y + 5 * s, count = 1 + Math.floor(r() * 3);
    const humps = Array.from({ length: count }, (_, i) => [(i + 0.5) / count - 0.5 + (r() - 0.5) * 0.15, 0.5 + r() * 0.15, 0.75 + r() * 0.25]);   // each: its middle, half its width, its height
    const top = (t) => base - H * Math.max(0.6 * Math.sqrt(Math.max(0, 1 - t * t)), ...humps.map(([mid, half, high]) => high * Math.sqrt(Math.max(0, 1 - ((t - mid) / half) ** 2))));   // the mound's outline, t from -1 at its left edge to 1 at its right
    const { sprays, front } = rimmed(c, [x - RX - 8 * s, base - H - 8 * s, x + RX + 8 * s, base + 6 * s], rim, 0.22 * s, (k) => {
      k.fillStyle = D[0]; k.beginPath(); k.moveTo(x - RX * 0.9, base); for (let n = 0; n <= 24; n++) k.lineTo(x + (n / 12 - 1) * RX * 0.9, top(n / 12 - 1) + 1.5 * s); k.fill();   // its shaded heart
      const sprays = Array.from({ length: Math.round((26 + r() * 6) * RX * H / (130 * s * s)) }, () => { const t = r() * 2 - 1; return [x + t * RX * 0.92, base - (0.1 + r() * 0.82) * (base - top(t))]; });
      sprays.sort((a, b) => b[1] - a[1]);                                                              // the lowest first: each tuft lies over the one below it
      for (const [kx, ky] of sprays) {
        const lit = (base - ky) / H * 1.4 - 0.5 + (x - kx) / (RX * 2.6), pal = lit > 0.35 ? L : lit > -0.2 ? M : D, out = Math.atan2(ky - base + H * 0.25, kx - x);   // lit from the upper left; out: the way the tuft points, away from the shrub's heart
        for (const [tones, drop] of [[pal === D ? [`rgb(${shade})`] : D, 0.9 * s], [pal, 0]])          // each tuft's own shade under it, then its leaves
          for (let n = -1; n <= 1; n++) { const a = out + n * 0.65 + (r() - 0.5) * 0.25, l = (2.1 + r() * 0.8) * s; leafDab(k, kx + Math.cos(a) * l * 0.7, ky + Math.sin(a) * l * 0.7 + drop, l, tones[Math.floor(r() * tones.length)], a, 0.58); }
      }
      return { sprays, front: paintedFoot(k, x - RX * 0.6, x + RX * 0.6, base - H - 8 * s, base + 6 * s, 0.22 * s) };
    });
    const fruit = r(), spot = () => sprays[Math.floor(r() * sprays.length)];
    if (fruit < 0.55) for (let i = 0, ripe = fruit < 0.35 ? "#d8402f" : "#3f4fa8"; i < 4; i++) {         // red berries, or blue ones
      const [fx, fy] = spot();
      circle(c, fx + 0.3 * fine, fy + 0.4 * fine, 1.3 * fine, `rgba(${shade},0.5)`); circle(c, fx, fy, 1.2 * fine, ripe); circle(c, fx - 0.35 * fine, fy - 0.35 * fine, 0.4 * fine, "rgba(255,255,255,0.5)");
    } else if (fruit < 0.75) for (let i = 0; i < 5; i++) {                                               // or small white blossom
      const [fx, fy] = spot();
      for (let k = 0; k < 5; k++) circle(c, fx + Math.cos(k * 1.257) * 0.85 * fine, fy + Math.sin(k * 1.257) * 0.85 * fine, 0.62 * fine, "#fbf5ee");
      circle(c, fx, fy, 0.45 * fine, "#f2c230");
    }
    grassFringe(c, x, front, RX * 0.6, r, 0.28);
  },
  flower(c, x, y, s, v, r) {
    beginSmallPlant(c, x, y);
    const palette = [["#f48fb1", "#ffeb3b"], ["#ffffff", "#ffb300"], ["#ffeb3b", "#ff8f00"], ["#b39ddb", "#ffeb3b"], ["#64b5f6", "#fff176"], ["#ff8a65", "#6d4c41"]][Math.floor(r() * 6)];
    const count = 1 + Math.floor(r() * 3);
    for (let k = 0; k < count; k++) {
      const fx = x + (k ? (r() - 0.5) * 14 : 0), fy = y + (k ? (r() - 0.5) * 8 : 0), fs = s * (0.7 + r() * 0.5);
      plantShade(c, fx + 1, fy + 6 * fs, 3.6 * fs);                                                         // its shadow where the stem meets the ground
      line(c, fx, fy + 1, fx + 1, fy + 6 * fs, "#4f7f2a", 1.3); line(c, fx + 0.5, fy + 1, fx + 1.5, fy + 6 * fs, "#39601f", 0.5);   // stem, its right side in shade
      leaf(c, fx + 1, fy + 5.6 * fs, fx + 4.4 * fs, fy + 2.4 * fs, 1.1 * fs, "#5b8f33");
      const petals = 4 + Math.floor(r() * 3), rot = r() * Math.PI;
      flowerHead(c, fx, fy, 3.5 * fs, petals, rot, palette[0], palette[1]);
    }
    c.restore();
  },
  tuft(c, x, y, s, v, r) { drawTuft(c, x, y, s, v % TUFT_KINDS, r); },
  weed(c, x, y, s, v, r) { drawWeed(c, x, y, s, v % WEED_KINDS, r); },
  mushroom(c, x, y, s, v, r) {
    // A few small mushrooms in the grass: a pale stem, thicker at the foot, under a domed cap with its pale gills showing along the lower
    // edge. The red and orange kinds are flecked with white. Lit from the upper left.
    const [cap, flecked] = [["#c9502c", true], ["#96735a", false], ["#b83227", true]][v], edge = tone(cap, -0.18);
    const group = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, k) => [x + (k ? (r() - 0.5) * 8 : 0) * s, y + (k ? (r() - 0.5) * 2.6 : 0) * s, s * (0.4 + r() * 0.3)]);
    group.sort((a, b) => a[1] - b[1]);                                         // the farthest first
    for (const [mx, my, m] of group) {
      const tx = mx + (r() - 0.5) * 1.6 * m, ty = my - (4 + r() * 2) * m, cw = (3.6 + r() * 1.2) * m, ch = cw * (0.6 + r() * 0.2);   // the top of its stem, and its cap's half width and height
      shadow(c, mx + 0.8 * m, my + 0.5 * m, 3 * m, 1.1 * m);
      poly(c, [[mx - 1.2 * m, my], [tx - 0.75 * m, ty], [tx + 0.75 * m, ty], [mx + 1.2 * m, my], [mx, my + 0.5 * m]], "#efe6d2", "#c4b79d", 0.28 * s);
      poly(c, [[tx + 0.15 * m, ty], [tx + 0.75 * m, ty], [mx + 1.2 * m, my], [mx + 0.3 * m, my + 0.3 * m]], "rgba(90,70,50,0.22)");   // the stem's shaded side
      ellipse(c, tx, ty + 0.1 * m, cw * 0.9, ch * 0.28, "#d8c8a8", edge, 0.28 * s);                       // the gills
      c.beginPath(); c.ellipse(tx, ty, cw, ch, 0, Math.PI, 0); c.quadraticCurveTo(tx, ty + ch * 0.3, tx - cw, ty);
      c.fillStyle = cap; c.fill(); c.strokeStyle = edge; c.lineWidth = 0.28 * s; c.stroke();
      ellipse(c, tx - cw * 0.34, ty - ch * 0.58, cw * 0.3, ch * 0.16, "rgba(255,255,255,0.28)");          // light on its crown
      if (flecked) for (let i = 0; i < 4; i++) { const up = 0.2 + r() * 0.6; circle(c, tx + (r() - 0.5) * 1.5 * cw * Math.sqrt(1 - up * up), ty - up * ch, (0.28 + r() * 0.2) * m, "#fbf3e4"); }
      grassFringe(c, mx, my + 0.8 * m, 2.4 * m, r, 0.4);
    }
  },
  stump(c, x, y, s, v, r) {
    // What is left of a felled tree: a short trunk in bark, spreading into roots, under a pale cut face with its rings, darker heartwood and
    // a crack. Often moss at its foot, a few bracket fungi up one side, or a shoot growing back
    shadow(c, x, y + 5 * s, 10 * s, 4 * s);
    const w = 10 + r() * 4, high = 5 + r() * 4, taper = 0.8 + r() * 0.1, bark = BARKS[Math.floor(r() * BARKS.length)], side = r() < 0.5 ? -1 : 1;
    treeTrunk(c, x, y, s, w, bark, { height: high, taper, flare: 1.35 + r() * 0.35 });
    const top = y - high * s, rx = w / 2 * taper * s, tilt = (r() - 0.5) * 0.2, crack = r() * 6.283;
    const face = (k, fill, ring) => {                                       // the cut face, or a part of it k times its size: filled, or drawn as a ring
      c.beginPath(); c.ellipse(x, top, rx * k, rx * 0.42 * k, tilt, 0, 6.3);
      if (ring) { c.strokeStyle = ring; c.lineWidth = 0.4 * s; c.stroke(); } else { c.fillStyle = fill; c.fill(); }
    };
    face(1.05, bark); face(0.93, "#cfb38c"); face(0.48 + r() * 0.15, "#b9976e");                          // bark round the rim, sapwood, heartwood
    for (let i = 1; i <= 4; i++) face(0.93 * (i + (r() - 0.5) * 0.4) / 5, null, "rgba(104,76,52,0.45)");   // growth rings, unevenly spaced
    line(c, x, top, x + Math.cos(crack) * rx * 0.85, top + Math.sin(crack) * rx * 0.36, "rgba(70,48,32,0.6)", 0.5 * s);
    if (r() < 0.5) for (let n = 0; n < 9; n++)                                                            // moss creeping up one side of its foot
      leafDab(c, x + side * (w * 0.3 + r() * w * 0.26) * s, y + (3.4 - r() * 4) * s, (1 + r() * 0.8) * s, ["#4f7a2e", "#5f8d36", "#73a044"][n % 3], r() * 3.14, 0.7);
    if (r() < 0.4) for (let i = 0, n = 2 + Math.floor(r() * 2); i < n; i++) {                              // bracket fungi up the other side, each a shelf with a pale lip
      const fx = x - side * (w * 0.5 + 0.9) * s, fy = y - (0.4 + i * 1.7 + r() * 0.5) * s, wide = (2.1 - i * 0.3) * s;
      ellipse(c, fx, fy, wide, 0.75 * s, "#b98350", "rgba(60,40,28,0.5)", 0.3 * s);
      line(c, fx - wide * 0.8, fy + 0.45 * s, fx + wide * 0.8, fy + 0.45 * s, "#ead8b6", 0.35 * s);
    }
    if (r() < 0.25) {                                                                                     // a shoot growing back from the foot
      const sx = x + side * w * 0.42 * s, tip = [sx + side * 1.6 * s, y - (5 + r() * 3) * s];
      line(c, sx, y + 2 * s, tip[0], tip[1], "#5a7a34", 0.5 * s);
      for (let n = 1; n <= 3; n++) leafDab(c, sx + (tip[0] - sx) * n / 3 + (n % 2 ? 1 : -1) * 1.1 * s, y + 2 * s + (tip[1] - y - 2 * s) * n / 3, 1.5 * s, ["#6a9c3c", "#7fae49", "#8fbc55"][n - 1], (n % 2 ? -0.6 : 0.6) - 1.57);
    }
    grassFringe(c, x, y + 3.6 * s, (w / 2 + 3) * s, r);
  },
};

// Wooden signpost at the monsters' entrance (drawn live, depth-sorted with everything else)
// The monster lair at an entrance: scorched earth at the mouth of the road, skull stakes either side,
// scattered bones and a dead tree. The glowing eyes and green mist are animated in draw.js.
export const LAIR_SCALE = 0.75;                                                // the stakes, the dead tree, the bones and the signpost are drawn at this size, in keeping with the things around them
export function lairStakes(e) {
  const px = -e.inn.y, py = e.inn.x;
  return postPair(e.rx, e.ry, px * gateSpan(e.ry), py * gateSpan(e.ry));
}
function drawLairGround(c, e, rand) {
  const ax = e.inn.x, ay = e.inn.y, px = -ay, py = ax;
  // (the chevrons on the road are animated, drawn each frame in draw.js)
  // Scorched, trampled earth where the monsters pour in
  const g = c.createRadialGradient(e.rx - ax * 10, e.ry - ay * 10, 4, e.rx - ax * 10, e.ry - ay * 10, 60);
  g.addColorStop(0, "rgba(30,20,25,0.55)"); g.addColorStop(1, "rgba(30,20,25,0)");
  c.fillStyle = g; c.beginPath(); c.ellipse(e.rx - ax * 10, e.ry - ay * 10, 60, 60, 0, 0, Math.PI * 2); c.fill();
  for (let i = 0; i < 6; i++) {                                                 // bones in the dirt
    const t = (rand() - 0.5) * 50, s = (rand() - 0.5) * 36, bx = e.rx + ax * (t * 0.3 + 12) + px * s, by = e.ry + ay * (t * 0.3 + 12) + py * s, a = rand() * Math.PI, l = (5 + rand() * 6) * LAIR_SCALE;
    line(c, bx - Math.cos(a) * l, by - Math.sin(a) * l, bx + Math.cos(a) * l, by + Math.sin(a) * l, "#e0e0e0", 2 * LAIR_SCALE);
    circle(c, bx - Math.cos(a) * l, by - Math.sin(a) * l, 1.6 * LAIR_SCALE, "#e0e0e0"); circle(c, bx + Math.cos(a) * l, by + Math.sin(a) * l, 1.6 * LAIR_SCALE, "#e0e0e0");
  }
}
// The lair's standing parts: skull stakes and the dead tree (drawn live, depth-sorted)
export function lairAnchorY(e) { const [s1, s2] = lairStakes(e); return Math.max(s1.y, s2.y, lairTreePos(e).y) + 2; }
function lairTreePos(e) {
  const ax = e.inn.x, ay = e.inn.y, px = -ay, py = ax;
  const side = (e.x - e.rx) * px + (e.y - e.ry) * py > 0 ? -1 : 1;
  return { x: e.rx + px * side * (gateSpan(e.ry) + 16) + ax * 6, y: e.ry + py * side * (gateSpan(e.ry) + 16) + ay * 6 };
}
export function lairParts(e) {                                                  // each piece sorts by its own feet
  const [a, b] = lairStakes(e), t = lairTreePos(e);
  const sized = (at, paint) => (c, T) => { c.save(); c.translate(at.x, at.y); c.scale(LAIR_SCALE, LAIR_SCALE); c.translate(-at.x, -at.y); paint(c, at, T); c.restore(); };   // each shrinks about its own foot
  return [{ y: a.y + 2, draw: sized(a, drawLairStake) }, { y: b.y + 2, draw: sized(b, drawLairStake) }, { y: t.y + 2, draw: sized(t, drawLairTree) }];
}
export function drawLairStructure(c, e) { for (const p of lairParts(e)) p.draw(c); }
function drawLairStake(c, s, T) {
  {                                                                             // skull stake
    postShadow(c, s.x, s.y + 2, 5, 22);
    line(c, s.x, s.y + 4, s.x, s.y - 30, "#4e342e", 4); line(c, s.x - 1, s.y + 4, s.x - 1, s.y - 30, "#6d4c41", 1.5);
    for (let k = 0; k < 3; k++) line(c, s.x - 5, s.y - 8 - k * 7, s.x + 5, s.y - 10 - k * 7, "#8d6e63", 1.2);   // rope wraps
    circle(c, s.x, s.y - 35, 6, "#eeeeee", "#9e9e9e", 1);
    circle(c, s.x - 2.2, s.y - 36, 1.6, "#1b1b1b"); circle(c, s.x + 2.2, s.y - 36, 1.6, "#1b1b1b");
    line(c, s.x - 2.5, s.y - 31, s.x + 2.5, s.y - 31, "#9e9e9e", 1); for (let k = -1; k <= 1; k++) line(c, s.x + k * 1.6, s.y - 32, s.x + k * 1.6, s.y - 30, "#9e9e9e", 1);
    if (T !== undefined) {                                                      // the eyes glow green: drawn here so the stake's depth order covers them like the rest of it
      const gl = 0.5 + Math.sin(T * 3 + s.x) * 0.4;
      circle(c, s.x - 2.2, s.y - 36, 1.4, `rgba(118,255,3,${gl})`); circle(c, s.x + 2.2, s.y - 36, 1.4, `rgba(118,255,3,${gl})`);
      addLight(c, s.x, s.y - 36, 7 + gl * 4, "green");
    }
  }
}
// A dead tree leaning over the road, on the signpost's far side
function drawLairTree(c, { x: tx, y: ty }) {
  postShadow(c, tx, ty, 8, 26);
  line(c, tx, ty, tx + 3, ty - 34, "#3e2723", 6);
  line(c, tx + 1, ty - 18, tx - 14, ty - 32, "#3e2723", 3.5); line(c, tx + 2, ty - 26, tx + 16, ty - 40, "#3e2723", 3);
  line(c, tx - 14, ty - 32, tx - 20, ty - 42, "#3e2723", 2); line(c, tx + 16, ty - 40, tx + 22, ty - 44, "#3e2723", 1.8); line(c, tx + 3, ty - 34, tx + 1, ty - 48, "#3e2723", 2.5);
  circle(c, tx - 20, ty - 42, 2.2, "#1b1b1b"); circle(c, tx + 23, ty - 45, 2.2, "#1b1b1b");                  // crows
}

// The exit gate: two stone pillars either side of the road where it leaves the map, with chevrons on the
// road pointing out through it. The torches and banner on top are animated, drawn each frame in draw.js.
export const STONE_GATE_TOP = 42;                                              // a stone gate post's top above its foot: six courses of 8 (the torch, rope and banner in draw.js stand on this)
export function gatePillars(g) {
  const px = -g.out.y, py = g.out.x;                                           // across the road
  if (g.style) return postPair(g.x, g.y, px * gateSpan(g.y), py * gateSpan(g.y));
  // The stone posts are broad at the foot (six courses, each a step wider) and grow with depth, so they stand a little farther out; the one
  // left of the road shows its shaded side to the road, and stands that much farther again: both feet end up the same way off the bank.
  const k = depthScale(g.y), span = gateSpan(g.y) + 4 + 14.5 * (k - 1);
  return postPair(g.x, g.y, px * span, py * span).map((p) => p.x < g.x - 1 ? { ...p, x: p.x - 4 * SLANT * k * Math.abs(px) } : p);
}
function drawGateGround(c, g) {
  // (the chevrons on the road are animated, drawn each frame in draw.js)
}
export function gateAnchorY(g) { const [a, b] = gatePillars(g); return Math.max(a.y, b.y) + 6; }
// Each post is drawn at its own depth's size, about its foot
const postScale = (c, p) => { const k = depthScale(p.y); c.save(); c.translate(p.x, p.y); c.scale(k, k); c.translate(-p.x, -p.y); };
// What spans two posts side by side keeps its width (the posts stand where they stand) and takes their height
const spanScale = (c, y) => { c.save(); c.translate(0, y); c.scale(1, depthScale(y)); c.translate(0, -y); };
export function drawGateStructure(c, g) {
  if (g.style === 1) drawPaifang(c, g); else if (g.style === 2) drawMoorishGate(c, g); else drawStoneGate(c, g);
  const [hw, top] = g.style === 1 ? [5, 40] : g.style === 2 ? [MOORISH_POST, 36] : [8, STONE_GATE_TOP], both = gatePillars(g);
  const posts = g.style === 1 && Math.abs(both[0].y - both[1].y) >= 1 ? [both[0].y > both[1].y ? both[0] : both[1]] : both;   // under the temple gate's long roof the far post is hidden: its marks and the grass at its foot go under the roof (drawPaifang lays that grass itself)
  const faces = posts.map((p) => { const k = depthScale(p.y); return [p.x - hw * k, p.y - top * k, hw * 2 * k, (top + 2) * k]; });
  c.save(); c.beginPath(); for (const f of faces) c.rect(...f); c.clip();          // the marks are sized for a castle wall: keep them on the posts
  battleWear(c, Math.floor(g.x * 13 + g.y * 7), faces, Math.round(livesLost() * 24));   // the monsters pass between the posts: they are battered a little more with each one that gets through
  c.restore();
  for (const p of posts) { const k = depthScale(p.y); footingOverKept(c, p.x, p.y + (g.style ? 5 : 8) * k, (g.style === 2 ? MOORISH_POST + 0.5 : g.style ? 7 : 11) * k); }   // grass only: the posts stand on the road's bank, which has no room for a patch of earth
}
const STONE_EDGE = "rgba(34,30,26,0.48)", STONE_LINE = 0.7;                     // one outline for every piece of grey stonework: the stone castle and its gate posts
function drawStoneGate(c, g) {
  for (const p of gatePillars(g)) {
    postScale(c, p);
    postShadow(c, p.x, p.y + 4, 10, 36);
    // Seen a little from above and from the right, like the castle: each course, the plinth and every merlon show a shaded right-hand side, and tops run back up and to the right.
    const D = 4, SX = D * SLANT, MS = 1.2 * SLANT, SIDE = "#625e57", TOP = "#c6c2b7";   // a top runs back D up and SX right; a merlon's, 1.2 up and MS right
    const merlon = (mx, my, tone) => {                                                                   // a small block: side, top, face
      poly(c, [[mx + 3, my - 5], [mx + 3 + MS, my - 6.2], [mx + 3 + MS, my - 0.2], [mx + 3, my + 1]], "#55514b", STONE_EDGE, STONE_LINE * 0.8);
      poly(c, [[mx, my - 5], [mx + 3, my - 5], [mx + 3 + MS, my - 6.2], [mx + MS, my - 6.2]], TOP, STONE_EDGE, STONE_LINE * 0.8);
      rect(c, mx, my - 5, 3, 6, tone, STONE_EDGE, STONE_LINE);
    };
    const grad = c.createLinearGradient(p.x - 12, 0, p.x + 12, 0);
    grad.addColorStop(0, "#b8b4ac"); grad.addColorStop(0.6, "#8f8b84"); grad.addColorStop(1, "#5a5650");
    for (let i = 5; i >= 0; i--) {                                                                       // six courses of stone, each a step wider than the one above
      const CH = 8, x0 = p.x - 8 - i, y0 = p.y - STONE_GATE_TOP + i * CH, w = 16 + i * 2;
      poly(c, [[x0 + w, y0], [x0 + w + SX, y0 - D], [x0 + w + SX, y0 - D + CH], [x0 + w, y0 + CH]], SIDE, STONE_EDGE, STONE_LINE);
      if (!i) {                                                                                          // the top of the post, between a far and a near row of merlons
        for (let n = 0; n < 4; n++) merlon(x0 + SX + n * 13 / 3, y0 - D, "#8d8981");
        poly(c, [[x0 + SX, y0 - D], [x0 + w + SX, y0 - D], [x0 + w, y0], [x0, y0]], TOP, STONE_EDGE, STONE_LINE);
        rect(c, p.x - 1.5, p.y - STONE_GATE_TOP - 12, 3, 10, "#4e342e");                                                  // torch bracket, standing on it
        for (let n = 0; n < 4; n++) merlon(x0 + n * 13 / 3, y0, "#a8a49c");
      }
      rect(c, x0, y0, w, CH, grad, STONE_EDGE, STONE_LINE);
      if (i) { rect(c, x0 + 0.5, y0 + 0.4, w - 1, 1.3, "rgba(255,255,250,0.3)"); rect(c, x0 + 1.5, y0 + 1.7, w - 3, 1.2, "rgba(0,0,0,0.12)"); }   // its ledge catches the light, under the shadow of the course above
    }
    poly(c, [[p.x + 14.5, p.y + 4.5], [p.x + 14.5 + 2.5 * SLANT, p.y + 2], [p.x + 14.5 + 2.5 * SLANT, p.y + 6], [p.x + 14.5, p.y + 8.5]], "#55514b", STONE_EDGE, STONE_LINE);   // plinth: its side, ...
    poly(c, [[p.x - 14.5 + 2.5 * SLANT, p.y + 2], [p.x + 14.5 + 2.5 * SLANT, p.y + 2], [p.x + 14.5, p.y + 4.5], [p.x - 14.5, p.y + 4.5]], "#aaa69d", STONE_EDGE, STONE_LINE);   // ... its top ...
    rect(c, p.x - 14.5, p.y + 4.5, 29, 4, "#7a766e", STONE_EDGE, STONE_LINE);                                      // ... and its face
    wearOut(c, rng(Math.floor(p.x * 13 + p.y * 7)), [[p.x - 8, p.y - STONE_GATE_TOP, 16, STONE_GATE_TOP + 6]]);   // old stone: cracks, stains, moss
    c.restore();
  }
}

// A Chinese paifang (牌坊): red lacquered posts on stone bases with green glazed roofs whose eaves sweep up at
// the corners, gold trim, and (when the posts stand side by side) a crossbeam with a roof over the road.
// Where the temple gate's posts stand one behind the other, its beam and long roof run back from the near post N to the far one F.
// at(t, off, down, lift): the point t of the way along, off to the right, `down` below a height of `lift` above the ground.
const PAIFANG_ROOF = 58, PAIFANG_ENDS = [-0.08, 1.07];           // how high the roof's ridge is, and how far past each post it runs
function paifangSpan(a, b) {
  const [N, F] = a.y > b.y ? [a, b] : [b, a], dn = depthScale(N.y), df = depthScale(F.y);
  return { N, F, dn, df, at: (t, off, down, lift) => { const k = dn + (df - dn) * t; return [N.x + (F.x - N.x) * t + off * k, N.y + (F.y - N.y) * t - (lift - down) * k]; } };
}
export function paifangRoofOutline(g) {                          // the long roof's outline on the screen (the lantern behind it is cut off by this, in draw.js)
  const [a, b] = gatePillars(g), { at } = paifangSpan(a, b), [t0, t1] = PAIFANG_ENDS, R = (t, off, down) => at(t, off, down, PAIFANG_ROOF);
  return [R(t0, -13, 8.9), R(t1, -12, 6.5), R(t1, 12, 6.5), R(t0, 13, 8.9)];
}
export const PAIFANG_SHEAR = SLANT * 0.8;                        // the gate's roof over a level pair of posts leans back to the right this much for every 1 up (its finial stays in the middle of the posts)
function drawPaifang(c, g) {
  const [a, b] = gatePillars(g), r = rng(Math.floor(a.x * 13 + a.y * 7) + 3);
  const across = Math.abs(a.y - b.y) < 1;                                 // posts left and right of the road: the beam and roof run across; otherwise they run back from the near post to the far one
  const tarnish = (x0, y0, w, h, n) => { for (let i = 0; i < n; i++) ellipse(c, x0 + r() * w, y0 + r() * h, 0.6 + r() * 1.2, 0.5 + r() * 0.7, "rgba(92,70,20,0.4)"); };   // dull spots on old gilding
  const roof = (cx, cy, hw) => {                                           // an up-swept tiled roof centred at (cx, cy) with half-width hw, its glaze dulled and patchy
    const shape = new Path2D(), glaze = c.createLinearGradient(cx - hw, 0, cx + hw, 0);
    c.save(); c.translate(cx - 2.5 * PAIFANG_SHEAR, cy); c.transform(1, 0, -PAIFANG_SHEAR, 1, 0, 0); c.translate(-cx, -cy);   // from the right: whatever lies farther back shows farther right; it is set a little left, so the roof still sits squarely over the posts
    // Seen from above, like the temple: the near eave runs along the bottom, each end eave runs back to a far corner, and the hips climb from the corners to the ridge.
    const ridge = hw < 12 ? 0.6 : hw * 0.55, top = cy - 10, near = (side) => [cx + side * (hw + 10), cy - 2.6], far = (side) => [cx + side * (hw + 4), cy - 8.2], end = (side) => [cx + side * ridge, top + 0.6];
    // Each corner sweeps up to a point (翘角): both eaves curve into it, and the eave's thickness tapers away toward it.
    const edge = (drop) => { const e = new Path2D(); e.moveTo(...far(-1)); e.quadraticCurveTo(cx - hw - 4.5, cy - 4.4, ...near(-1)); e.quadraticCurveTo(cx - hw - 1, cy + 3 + drop, cx - hw + 9, cy + 3 + drop);
      e.lineTo(cx + hw - 9, cy + 3 + drop); e.quadraticCurveTo(cx + hw + 1, cy + 3 + drop, ...near(1)); e.quadraticCurveTo(cx + hw + 4.5, cy - 4.4, ...far(1)); return e; };
    const eaves = edge(0), under = edge(2.4); under.lineTo(...end(1)); under.lineTo(...end(-1)); under.closePath();
    shape.addPath(eaves); shape.lineTo(...end(1)); shape.quadraticCurveTo(cx, top - 0.6, ...end(-1)); shape.closePath();
    glaze.addColorStop(0, "#3a8a3e"); glaze.addColorStop(0.5, "#2e7d32"); glaze.addColorStop(1, "#236428");
    const hip = (side) => [end(side), far(side), near(side)];                 // the roof is hipped: each end is a slope of its own, turned to one side
    c.fillStyle = "#17471c"; c.fill(under); c.strokeStyle = "#0f3513"; c.lineWidth = 0.8; c.stroke(under);   // the thickness of the eave, in shade under the tiles
    c.fillStyle = glaze; c.fill(shape);
    c.save(); c.clip(shape);
    c.save(); c.beginPath(); c.moveTo(...end(-1)); c.lineTo(...end(1)); c.lineTo(cx + hw + 8, cy + 4); c.lineTo(cx - hw - 8, cy + 4); c.closePath(); c.clip();   // the near slope
    for (let x = cx - hw - 6; x < cx + hw + 7; x += 3 + r() * 1.2) {                                 // rows of tiles: uneven, some faded, some dark with damp
      if (r() < 0.15) rect(c, x, cy - 11, 3.4, 15, r() < 0.5 ? "rgba(255,255,220,0.07)" : "rgba(0,20,0,0.09)");
      line(c, x + (r() - 0.5) * 0.6, cy - 10, x + (r() - 0.5) * 0.6, cy + 3, "rgba(20,74,26,0.6)", 0.7);
    }
    c.restore();
    for (let n = 0; n < 1 + hw / 25; n++) ellipse(c, cx + (r() - 0.5) * 2 * hw, cy - 1 - r() * 5, 1.5 + r() * 3, 1 + r() * 1.5, r() < 0.5 ? "rgba(150,165,90,0.2)" : "rgba(15,35,15,0.15)");   // lichen and soot
    poly(c, hip(-1), "rgba(255,255,220,0.13)"); poly(c, hip(1), "rgba(0,20,0,0.24)");   // the end facing the sun, and the one turned from it
    for (const side of [-1, 1]) {
      const [e, f, n] = hip(side), mx = (f[0] + n[0]) / 2 - e[0], my = (f[1] + n[1]) / 2 - e[1];
      c.save(); c.beginPath(); c.moveTo(...e); c.lineTo(...f); c.lineTo(...n); c.closePath(); c.clip();
      for (let t = -4; t <= 4; t++) line(c, e[0] + t * 2.6 * side * 0.25, e[1] + t * 2.6, e[0] + mx * 1.3 + t * 2.6 * side * 0.25, e[1] + my * 1.3 + t * 2.6, "rgba(20,74,26,0.6)", 0.7);   // its tiles run down toward the end eave
      c.restore();
    }
    c.translate(0, -1.1); c.strokeStyle = "#b8962a"; c.lineWidth = 1.2; c.stroke(eaves);   // gold trim along the eaves, worn through in places
    for (let n = 0; n < hw / 12; n++) { const x = cx + (r() - 0.5) * 2 * (hw - 8); line(c, x, cy + 3, x + 1 + r() * 2.5, cy + 3, "rgba(60,80,40,0.7)", 1.3); }
    c.restore();
    c.strokeStyle = "#1b5e20"; c.lineWidth = 0.9; c.stroke(shape);
    for (const side of [-1, 1]) for (const [color, lw, lift] of [["#174f1c", 2, 0], ["rgba(255,255,220,0.26)", 0.5, 0.6]]) {   // a raised beam down each hip, sagging a little and ending at the upswept tip
      const e = end(side), n = near(side);
      c.beginPath(); c.moveTo(e[0], e[1] - lift); c.quadraticCurveTo((e[0] + n[0]) / 2 + side * 1.5, (e[1] + n[1]) / 2 + 1.6 - lift, n[0], n[1] - lift); c.strokeStyle = color; c.lineWidth = lw; c.stroke();
    }
    for (const [color, lw, lift] of [["#174f1c", 2.4, 0], ["rgba(255,255,220,0.3)", 0.6, 0.8]]) {            // the ridge beam, lit along its top
      c.beginPath(); c.moveTo(cx - ridge, cy - 9.2 - lift); c.quadraticCurveTo(cx, cy - 10.6 - lift, cx + ridge, cy - 9.2 - lift); c.strokeStyle = color; c.lineWidth = lw; c.stroke();
    }
    c.restore();
    const fx = cx, fg = c.createRadialGradient(fx - 0.6, cy - 10.6, 0.3, fx, cy - 10, 2.4);   // outside the lean, so the ball stays round; dead centre between the posts, over the name board
    fg.addColorStop(0, "#fff8dc"); fg.addColorStop(0.6, "#ffd54f"); fg.addColorStop(1, "#c9a227");
    circle(c, fx, cy - 10, 2.4, fg, "#b8902a", 0.6);                     // bright ridge finial (glows live in draw.js)
  };
  for (const p of [a, b]) {
    postScale(c, p);
    postShadow(c, p.x, p.y + 4, 8, 28);
    const sx = 4.5 * SLANT, bx = p.x - sx / 2;                                    // the base stands so that its top, which runs back to the right, is centred under the post
    const stone = c.createLinearGradient(bx - 7, 0, bx + 7, 0); stone.addColorStop(0, "#9a9892"); stone.addColorStop(1, "#6f6d68");
    rect(c, bx - 7, p.y - 1, 14, 6, stone, "#56544f", 0.8);                                             // stone base: two rough blocks, chipped and mossy, ...
    poly(c, [[bx + 7, p.y - 1], [bx + 7 + sx, p.y - 5.5], [bx + 7 + sx, p.y + 0.5], [bx + 7, p.y + 5]], "#55514b", "#56544f", 0.8); poly(c, [[bx - 7 + sx, p.y - 5.5], [bx + 7 + sx, p.y - 5.5], [bx + 7, p.y - 1], [bx - 7, p.y - 1]], "#b9b7b0", "#56544f", 0.8);   // from the right: the top runs back to the right, and the right-hand side shows in shade
    line(c, bx - 1 + r() * 2, p.y - 1, bx - 1 + r() * 2, p.y + 5, "rgba(60,58,54,0.7)", 0.6);
    poly(c, [[bx - 7.4, p.y - 1.2], [bx - 5 - r() * 1.5, p.y - 1.2], [bx - 7.4, p.y + 0.8 + r()]], "rgba(60,58,54,0.55)");
    ellipse(c, p.x + 0.8, p.y - 2.8, 5.6, 1.5, "rgba(0,0,0,0.3)");                                       // the post's shadow on it
    ellipse(c, bx + (r() - 0.5) * 8, p.y + 3.6, 2 + r() * 2, 1.2, "rgba(84,130,54,0.5)");
    const grad = c.createLinearGradient(p.x - 5, 0, p.x + 5, 0);
    grad.addColorStop(0, "#c4544a"); grad.addColorStop(0.5, "#a8382f"); grad.addColorStop(1, "#7a2420");
    c.beginPath(); c.moveTo(p.x - 5, p.y - 40); c.lineTo(p.x + 5, p.y - 40); c.ellipse(p.x, p.y - 3.4, 5, 1.6, 0, 0, Math.PI); c.closePath();
    c.fillStyle = grad; c.fill(); c.strokeStyle = "#5f1e1a"; c.lineWidth = 0.8; c.stroke();   // red lacquered post: a round column, its foot curving toward the viewer
    line(c, p.x - 2.6, p.y - 37, p.x - 2.6, p.y - 5, "rgba(255,215,190,0.28)", 1);             // the gloss down its lit side
    for (let n = 0; n < 1; n++) {                                         // a flake of lacquer gone, down to the dark wood
      const fx = p.x - 3.5 + r() * 7, fy = p.y - 36 + r() * 30, fw = 0.8 + r() * 1.4, fh = 1.5 + r() * 3.5;
      poly(c, [[fx - fw, fy], [fx + fw * 0.6, fy - fh * 0.4], [fx + fw, fy + fh * 0.5], [fx - fw * 0.3, fy + fh]], "rgba(64,30,22,0.35)");
    }
    const grime = c.createLinearGradient(0, p.y - 12, 0, p.y - 2); grime.addColorStop(0, "rgba(40,20,10,0)"); grime.addColorStop(1, "rgba(40,20,10,0.2)");
    c.fillStyle = grime; c.fillRect(p.x - 5, p.y - 12, 10, 9);             // rain-splashed dirt at the foot
    const shade = c.createLinearGradient(0, p.y - 40, 0, p.y - 30); shade.addColorStop(0, "rgba(30,8,6,0.5)"); shade.addColorStop(1, "rgba(30,8,6,0)");
    c.fillStyle = shade; c.fillRect(p.x - 5, p.y - 40, 10, 10);            // the shadow of whatever the post carries
    const cap = c.createLinearGradient(p.x - 6, 0, p.x + 6, 0); cap.addColorStop(0, "#d6b23e"); cap.addColorStop(1, "#a07e1e");
    c.beginPath(); c.moveTo(p.x - 6, p.y - 44); c.lineTo(p.x + 6, p.y - 44); c.ellipse(p.x, p.y - 39.4, 6, 1.5, 0, 0, Math.PI); c.closePath();
    c.fillStyle = cap; c.fill(); c.strokeStyle = "#7a5f12"; c.lineWidth = 0.7; c.stroke();   // gold cap, tarnished: a collar round the column
    tarnish(p.x - 6, p.y - 44, 12, 5, 1);
    wearOut(c, rng(Math.floor(p.x * 13 + p.y * 7)), [[p.x - 5, p.y - 24, 10, 22]]);   // the lacquer has seen a few winters: short cracks and stains low on the post
    c.restore();
  }
  if (!across) {                                               // posts one behind the other: what joins them runs back from the near post to the far one, over the tops of both
    const { N, F, dn, df, at } = paifangSpan(a, b);
    const B = (t, off, down = 0) => at(t, off, down, 47);
    footingOver(c, F.x, F.y + 5 * df, 7 * df);                                                                  // the grass at the far post's foot, before the roof that passes in front of it
    poly(c, [B(0, 3.6), B(1, 3.6), B(1, 3.6, 3.4), B(0, 3.6, 3.4)], "#74211c", "#5f1e1a", 0.7);                 // the crossbeam: its right-hand side, in shade ...
    poly(c, [B(0, -3.6), B(1, -3.6), B(1, 3.6), B(0, 3.6)], "#cf6a5c", "#5f1e1a", 0.8);                         // ... and its top
    for (let t = 0.12; t < 0.9; t += 0.11) { const [sx, sy] = B(t, 0); rect(c, sx - 1.2, sy - 1, 2.4, 2, "#dcb845", "#7a5f12", 0.4); }   // gold studs along it
    {
      const R = (t, off, down = 0) => at(t, off, down, PAIFANG_ROOF), t0 = PAIFANG_ENDS[0], t1 = PAIFANG_ENDS[1], r0 = 0.04, r1 = 1.01, L = Math.hypot(F.x - N.x, F.y - N.y);
      const NL = R(t0, -13, 6.5), NR = R(t0, 13, 6.5), FL = R(t1, -12, 6.5), FR = R(t1, 12, 6.5), E0 = R(r0, 0), E1 = R(r1, 0);
      rect(c, N.x - 3.6 * dn, R(t0, 0, 7)[1], 7.2 * dn, 5 * dn, "#9c332b", "#5f1e1a", 0.7);                      // the beam's near end, under the eave
      poly(c, [[NL[0], NL[1] + 2.4], [NR[0], NR[1] + 2.4], NR, NL], "#17471c", "#0f3513", 0.8);                   // the near eave's thickness
      poly(c, [NL, FL, E1, E0], "#3a8a3e"); poly(c, [E0, E1, FR, NR], "#236428"); poly(c, [E0, NR, NL], "#2e7d32");   // the slope facing the sun, the one turned from it, and the near end
      for (let t = r0; t < r1; t += 3 / L) { const m = R(t, 0); line(c, ...m, ...R(t + (t0 - r0) * (1 - (t - r0) / (r1 - r0)), -12.6, 6.3), "rgba(20,74,26,0.6)", 0.7); line(c, ...m, ...R(t + (t0 - r0) * (1 - (t - r0) / (r1 - r0)), 12.6, 6.3), "rgba(20,74,26,0.6)", 0.7); }   // rows of tiles down both slopes
      for (let k = -4; k <= 4; k++) line(c, E0[0] + k * 0.5, E0[1] + 0.5, NL[0] + (NR[0] - NL[0]) * (k + 5) / 10, NL[1], "rgba(20,74,26,0.6)", 0.7);   // and down the near end
      for (const [P, Q, side] of [[FL, R(t1 - 0.05, -12, 5.5), -1], [FR, R(t1 - 0.05, 12, 5.5), 1]]) poly(c, [P, [P[0] + side * 4.5, P[1] - 3.2], Q], "#2e7d32", "#1b5e20", 0.7);   // each far corner sweeps up and back to a point (the near ones are plain)
      for (let n = 0; n < L / 9; n++) {                                                                           // old tiles: patches of lichen and soot, runs of faded or damp tiles, one slipped or gone here and there
        const t = 0.02 + r() * 0.96, off = (r() < 0.5 ? -1 : 1) * (2.5 + r() * 8), [px, py] = R(t, off, Math.abs(off) / 2), k = r();
        if (k < 0.45) ellipse(c, px, py, 1.5 + r() * 2.5, 2 + r() * 4, r() < 0.5 ? "rgba(150,165,90,0.22)" : "rgba(15,35,15,0.17)");
        else if (k < 0.8) line(c, ...R(t, off - 2.5, Math.abs(off - 2.5) / 2), ...R(t, off + 2.5, Math.abs(off + 2.5) / 2), r() < 0.5 ? "rgba(255,255,220,0.16)" : "rgba(0,20,0,0.2)", 2.4);
        else rect(c, px - 1.4, py - 1.1, 2.8, 2.2, "rgba(18,40,20,0.55)");
      }
      c.strokeStyle = "#b8962a"; c.lineWidth = 1.2; c.beginPath(); c.moveTo(...FL); c.lineTo(...NL); c.moveTo(...NR); c.lineTo(...FR); c.stroke();
      c.lineWidth = 0.7; c.beginPath(); c.moveTo(...NL); c.lineTo(...NR); c.stroke();                           // thinner across the near end, which is small   // gold trim along the eaves, worn through in places
      for (let n = 0; n < L / 22; n++) { const t = r(), side = r() < 0.5 ? -1 : 1, w = 0.02 + r() * 0.03; line(c, ...R(t, side * 12.6, 6.5), ...R(t + w, side * 12.6, 6.5), "rgba(60,80,40,0.75)", 1.4); }
      c.strokeStyle = "#1b5e20"; c.lineWidth = 0.9; c.beginPath(); c.moveTo(...FL); c.lineTo(...E1); c.lineTo(...FR); c.stroke();
      for (const P of [NL, NR]) line(c, ...E0, ...P, "#174f1c", 1.1);                                              // a raised beam down each hip
      line(c, ...E0, ...E1, "#174f1c", 2.4); line(c, E0[0] - 0.5, E0[1] - 0.4, E1[0] - 0.5, E1[1] - 0.4, "rgba(255,255,220,0.3)", 0.6);   // the ridge beam, lit along its top
      const [fx, fy] = R(0.5, 0, -0.6); circle(c, fx, fy, 2.4, "#ffd54f", "#b8902a", 0.6);                        // ridge finial
    }
  }
  if (across) {
    const lx = Math.min(a.x, b.x), rx = Math.max(a.x, b.x), cy = a.y, mx = (lx + rx) / 2;
    spanScale(c, cy);
    // The crossbeam is a squared timber seen from above: its top shows as a lighter strip running back under the eave, over a front face that darkens toward its underside.
    const x0 = lx - 8, x1 = rx + 8, beam = c.createLinearGradient(0, cy - 49, 0, cy - 43); beam.addColorStop(0, "#b8443a"); beam.addColorStop(0.55, "#9c332b"); beam.addColorStop(1, "#74211c");
    for (const p of [a, b]) rect(c, p.x - 6, cy - 43.4, 12, 1.8, "rgba(40,20,0,0.35)");   // its shadow on the gold caps that carry it
    { const sx = 3.2 * SLANT; poly(c, [[x1, cy - 49], [x1 + sx, cy - 52.2], [x1 + sx, cy - 45.8], [x1, cy - 42.6]], "#74211c", "#5f1e1a", 0.8); poly(c, [[x0 + sx, cy - 52.2], [x1 + sx, cy - 52.2], [x1, cy - 49], [x0, cy - 49]], "#cf6a5c", "#5f1e1a", 0.8); }   // from the right: its right-hand end shows, and its top runs back to the right
    rect(c, x0 + 1, cy - 52.2, x1 - x0 - 2, 1.8, "rgba(30,8,6,0.4)");                    // the eave's shadow on it
    rect(c, x0, cy - 49, x1 - x0, 6.4, beam, "#5f1e1a", 0.8);                              // front face
    line(c, x0 + 0.6, cy - 48.5, x1 - 0.6, cy - 48.5, "rgba(255,215,190,0.3)", 0.6);       // its top edge catches the light
    line(c, x0 + 0.5, cy - 43.1, x1 - 0.5, cy - 43.1, "rgba(30,8,6,0.5)", 1);              // and its underside is in shade
    for (let x = lx + 2; x < rx - 2; x += 8) {                                              // gold studs standing off the face, a few gone dull
      rect(c, x + 0.9, cy - 47.2, 2.4, 3.6, "rgba(30,8,6,0.45)");
      rect(c, x + 0.3, cy - 47.8, 2.4, 3.6, r() < 0.12 ? "#a58a3a" : "#dcb845", "#7a5f12", 0.4);
      line(c, x + 0.7, cy - 47.4, x + 2.3, cy - 47.4, "rgba(255,250,210,0.55)", 0.5);
    }
    // The name board hangs leaning out from the beam, so its top edge is nearer and a little wider; its thickness shows along the bottom and down one side.
    const board = (dx, dy) => [[mx - 13.6 + dx, cy - 52 + dy], [mx + 13.6 + dx, cy - 52 + dy], [mx + 12.4 + dx, cy - 41.6 + dy], [mx - 12.4 + dx, cy - 41.6 + dy]];
    ellipse(c, mx + 1, cy - 41.2, 12, 1.4, "rgba(30,8,6,0.3)");
    poly(c, board(0.7, 0.9), "#0d1545"); poly(c, board(0, 0), "#1f2a78", "#0d1545", 0.8);   // its paint scuffed and its gilt lettering half worn away
    line(c, mx - 12.8, cy - 51.4, mx + 12.8, cy - 51.4, "rgba(170,180,235,0.35)", 0.6);
    for (let n = 0; n < 2; n++) ellipse(c, mx - 11 + r() * 22, cy - 51 + r() * 8, 1 + r() * 2, 0.6 + r(), "rgba(150,160,210,0.13)");
    line(c, mx - 9, cy - 46.8, mx - 1.5, cy - 46.8, "#d9b443", 1.3); line(c, mx + 0.5, cy - 46.8, mx + 4, cy - 46.8, "rgba(217,180,67,0.55)", 1.3); line(c, mx + 6, cy - 46.8, mx + 9, cy - 46.8, "#d9b443", 1.3);
    roof(mx, cy - 56, (rx - lx) / 2 + 6);
    c.restore();
  }
}




// A Moorish gate for the desert palace: cream posts with turquoise tile bands and onion-dome caps tipped
// with gold; when the posts stand side by side a horseshoe arch spans the road between them.
const GOLD_EDGE = "#8a6a1e";                                     // the edge of the palace's gold: a deeper gold, so the tips and the crescent stand out crisply against the sky and the trees
// An onion dome of teal tile on a round foot, crowned with a gold tip (the palace and its gate): the foot curves toward the viewer at the buildings' tilt
function onionDome(c, cx, cy, r) {
  const teal = "#2a9d8f", tealDark = "#1b6f66", tealLight = "#5fc4b6", gold = "#e9c55a", goldDark = "#b8902a", ry = r * 0.16, g = c.createLinearGradient(cx - r, 0, cx + r, 0);
  g.addColorStop(0, tealLight); g.addColorStop(0.55, teal); g.addColorStop(1, tealDark);
  c.fillStyle = g; c.beginPath();
  c.moveTo(cx - r, cy); c.quadraticCurveTo(cx - r * 1.05, cy - r * 1.1, cx - r * 0.35, cy - r * 1.45);
  c.quadraticCurveTo(cx, cy - r * 1.7, cx, cy - r * 1.95); c.quadraticCurveTo(cx, cy - r * 1.7, cx + r * 0.35, cy - r * 1.45);
  c.quadraticCurveTo(cx + r * 1.05, cy - r * 1.1, cx + r, cy); c.ellipse(cx, cy, r, ry, 0, 0, Math.PI); c.closePath(); c.fill();
  c.strokeStyle = tealDark; c.lineWidth = 0.8; c.stroke();
  for (let k = -2; k <= 2; k++) line(c, cx + k * r * 0.3, cy - 1 + ry * Math.sqrt(1 - (k * 0.3) ** 2), cx + k * r * 0.12, cy - r * 1.4, "rgba(27,111,102,0.45)", Math.min(1, r / 8));   // ribs
  ellipse(c, cx - r * 0.42, cy - r * 0.75, r * 0.16, r * 0.42, "rgba(255,255,255,0.2)");                                       // the light on its near shoulder
  c.beginPath(); c.ellipse(cx, cy, r, ry, 0, 0, Math.PI); c.strokeStyle = goldDark; c.lineWidth = 1.2; c.stroke();            // gold band round its foot
  line(c, cx, cy - r * 1.95, cx, cy - r * 2.2, goldDark, 1.5); circle(c, cx, cy - r * 2.25, 1.6, gold, GOLD_EDGE, 0.7);  // gold tip, crisply edged ...
  c.save(); c.beginPath(); c.arc(cx, cy - r * 2.25, 1.6, 0, 6.3); c.clip(); circle(c, cx + 0.9, cy - r * 2.25 + 0.9, 1.6, "rgba(150,108,28,0.6)"); c.restore();   // ... and in shade below and to the right
}
export const MOORISH_POST = 8.5;                                 // half the width of a post of the palace's gate (its dome is as wide, and its glint follows in draw.js)
function drawMoorishGate(c, g) {
  const [a, b] = gatePillars(g);
  const across = Math.abs(a.y - b.y) < 1;
  const wall = "#f1e6d0", teal = "#2a9d8f", tealDark = "#1b6f66", gold = "#e9c55a", DARK = "#3e2a1a";
  // Seen a little from above and from the right, like the palace: each post shows its face, its shaded right-hand side and the tops of its
  // base and cap; the arch over a level pair shows its top running back; and where the posts stand one behind the other the arch runs back
  // from the near post to the far one, seen from above as a humped band.
  const D = 4, SX = D * SLANT, TOP = "#fbf5e6", SIDE = "#b3a17f", EDGE = "#a39274", LW = 0.8, HW = MOORISH_POST;
  const post = (p) => {
    postScale(c, p);
    postShadow(c, p.x, p.y + 4, HW + 1, 28);
    poly(c, [[p.x + HW + 2, p.y + 2.5], [p.x + HW + 2 + 2.5 * SLANT, p.y], [p.x + HW + 2 + 2.5 * SLANT, p.y + 3.5], [p.x + HW + 2, p.y + 6]], SIDE, EDGE, LW);                 // base: its side, ...
    poly(c, [[p.x - HW - 2 + 2.5 * SLANT, p.y], [p.x + HW + 2 + 2.5 * SLANT, p.y], [p.x + HW + 2, p.y + 2.5], [p.x - HW - 2, p.y + 2.5]], TOP, EDGE, LW);                      // ... its top, with the post standing on it ...
    poly(c, [[p.x + HW, p.y - 36], [p.x + HW + SX, p.y - 36 - D], [p.x + HW + SX, p.y + 1.5 - D], [p.x + HW, p.y + 1.5]], SIDE, EDGE, LW);                     // the post's right-hand side
    const gr = c.createLinearGradient(p.x - HW, 0, p.x + HW, 0); gr.addColorStop(0, "#f8efdc"); gr.addColorStop(1, "#d3c3a2");
    rect(c, p.x - HW, p.y - 36, 2 * HW, 37.5, gr, EDGE, LW);                                                                                                   // and its face
    rect(c, p.x - HW - 2, p.y + 2.5, 2 * HW + 4, 3.5, wall, EDGE, LW);                                                                                                 // ... and the base's face
    for (const yy of [-26, -12]) {                                                                                                                        // tile bands, running round the corner
      line(c, p.x - HW, p.y + yy, p.x + HW, p.y + yy, teal, 1.6); line(c, p.x + HW, p.y + yy, p.x + HW + SX, p.y + yy - D, tealDark, 1.6);
      for (const dx of [-5, 0, 5]) rect(c, p.x + dx - 0.8, p.y + yy - 0.8, 1.6, 1.6, gold);
    }
    const win = new Path2D(); win.moveTo(p.x - 2.5, p.y - 14); win.lineTo(p.x - 2.5, p.y - 20); win.arc(p.x, p.y - 20, 2.5, Math.PI, 0); win.lineTo(p.x + 2.5, p.y - 14); win.closePath();
    c.fillStyle = DARK; c.fill(win);                                                                                                                      // little arched window, its reveal and sill showing
    c.save(); c.clip(win); rect(c, p.x - 2.5, p.y - 23, 0.9, 9, "#b9a882"); rect(c, p.x - 2.5, p.y - 14.8, 5, 0.8, "#fff6e0"); c.restore();
    wearOut(c, rng(Math.floor(p.x * 13 + p.y * 7)), [[p.x - HW, p.y - 36, 2 * HW, 40]]);   // sun-bleached, stained plaster
    poly(c, [[p.x + HW + 1, p.y - 39], [p.x + HW + 1 + SX, p.y - 39 - D], [p.x + HW + 1 + SX, p.y - 36 - D], [p.x + HW + 1, p.y - 36]], SIDE, EDGE, LW);                       // cap ledge: its side, its top, its face
    poly(c, [[p.x - HW - 1 + SX, p.y - 39 - D], [p.x + HW + 1 + SX, p.y - 39 - D], [p.x + HW + 1, p.y - 39], [p.x - HW - 1, p.y - 39]], TOP, EDGE, LW);
    rect(c, p.x - HW - 1, p.y - 39, 2 * HW + 2, 3, wall, EDGE, LW);
    onionDome(c, p.x + SX / 2, p.y - 39 - D / 2, HW);                                                                                                      // on the middle of the cap (its tip glints in draw.js)
    c.restore();
  };
  if (across) {                                                            // a slender horseshoe arch over the road, in the same plane as the posts: it springs from the inner side of each, at its cap, off a small corbel
    post(a); post(b);
    const lx = Math.min(a.x, b.x), rx = Math.max(a.x, b.x), cx = (lx + rx) / 2, cy = a.y - 36, hw = (rx - lx) / 2, RO = hw - HW, RI = hw - HW - 5.5;
    spanScale(c, a.y);
    const AD = 2.5, AX = AD * SLANT;                                      // the arch is a slender thing: its top runs back less far than a post's
    const ring = (dx, dy) => { const s = new Path2D(); s.ellipse(cx + dx, cy + dy, RO, 22, 0, Math.PI, 0); s.ellipse(cx + dx, cy + dy, RI, 17, 0, 0, Math.PI, true); s.closePath(); return s; };
    const back = c.createLinearGradient(cx, 0, cx + RO + AX, 0); back.addColorStop(0, TOP); back.addColorStop(0.75, TOP); back.addColorStop(1, SIDE);
    c.fillStyle = back; c.fill(ring(AX, -AD)); c.strokeStyle = EDGE; c.lineWidth = LW; c.stroke(ring(AX, -AD));          // its top, running back: pale over the crown, in shade where it turns down on the right
    const opening = (dx, dy) => { const s = new Path2D(); s.ellipse(cx + dx, cy + dy, RI, 17, 0, Math.PI, 0); s.lineTo(cx + dx + RI, cy); s.lineTo(cx + dx - RI, cy); s.closePath(); return s; };
    const reveal = opening(0, 0); reveal.addPath(opening(AX, -AD));
    c.save(); c.clip(opening(0, 0)); c.fillStyle = "#b9a882"; c.fill(reveal, "evenodd"); c.restore();                    // the arch's thickness, showing inside it on the left
    for (const side of [-1, 1]) poly(c, [[cx + side * RO, cy + 7], [cx + side * RO, cy - 0.4], [cx + side * RI, cy - 0.4], [cx + side * RI, cy + 2]], "#e6d8bb", EDGE, LW);   // the corbel under each foot
    const front = c.createLinearGradient(lx, 0, rx, 0); front.addColorStop(0, "#f8efdc"); front.addColorStop(1, "#dccdae");
    c.fillStyle = front; c.fill(ring(0, 0)); c.strokeStyle = EDGE; c.lineWidth = LW; c.stroke(ring(0, 0));
    c.strokeStyle = teal; c.lineWidth = 1.5; c.beginPath(); c.ellipse(cx, cy, hw - HW - 2.75, 19.5, 0, Math.PI * 1.03, Math.PI * 1.97); c.stroke();   // tile band along the arch
    for (let t = 1.1; t < 1.92; t += 0.1) circle(c, cx + Math.cos(t * Math.PI) * (hw - HW - 2.75), cy + Math.sin(t * Math.PI) * 19.5, 0.9, gold);
    onionDome(c, cx + AX / 2, cy - 22 - AD / 2, 6);                         // a small dome crowns the arch, on the middle of its top
    c.restore();
    return;
  }
  // Posts one behind the other: the far post, then the arch running back to it over the road, then the near post in front of where the arch springs
  const [N, F] = a.y > b.y ? [a, b] : [b, a], dn = depthScale(N.y), df = depthScale(F.y);
  const at = (t, off, drop = 0) => { const k = dn + (df - dn) * t; return [N.x + (F.x - N.x) * t + off * k, N.y + (F.y - N.y) * t - (39 + 19 * Math.sin(Math.PI * t) ** 0.75 - drop) * k]; };
  post(F);
  const ts = Array.from({ length: 25 }, (_, n) => 0.05 + n * 0.9 / 24);
  poly(c, [...ts.map((t) => at(t, 6)), ...ts.slice().reverse().map((t) => at(t, 8, 2.6))], SIDE, EDGE, LW);                                               // the arch's right-hand side, a sliver from here
  const lit = c.createLinearGradient(0, at(0.05, 0)[1], 0, at(0.95, 0)[1]); lit.addColorStop(0, "#e6d9bc"); lit.addColorStop(0.5, TOP); lit.addColorStop(1, "#eadec3");
  poly(c, [...ts.map((t) => at(t, -6)), ...ts.slice().reverse().map((t) => at(t, 6))], lit, EDGE, LW);                                                    // its top: brightest over the crown
  for (const off of [-3.6, 3.6]) { c.beginPath(); ts.forEach((t, n) => { const q = at(t, off); n ? c.lineTo(...q) : c.moveTo(...q); }); c.strokeStyle = teal; c.lineWidth = 1.4; c.stroke(); }   // tile bands along it
  for (let t = 0.1; t < 0.92; t += 0.082) if (Math.abs(t - 0.5) > 0.07) { const q = at(t, 0); circle(c, q[0], q[1], 0.9, gold); }
  { const q = at(0.5, 0), k = (dn + df) / 2; onionDome(c, q[0], q[1], 6 * k); }                                                                            // a small dome on its crown
  post(N);
}

// A desert palace: cream walls with a scalloped parapet and horseshoe arches, two slender minaret towers with
// little balconies, and turquoise onion domes tipped with gold. The big central dome carries the banner.
export const FOUNTAIN_DX = -18 * SLANT * 0.15;                     // the palace's fountain stands before the door, toward the viewer: so down the screen and a little to the left
export const PALACE_BACK = 2.3;                                  // how far back the palace's drum and great dome stand from where they would on a shallow block (the crescent's glint follows in draw.js)
function drawPalace(c, x, y, r) {
  const wall = "#f1e6d0", teal = "#2a9d8f", tealDark = "#1b6f66", tealLight = "#5fc4b6", gold = "#e9c55a", goldDark = "#b8902a";
  // Seen a little from above and from the right, like the stone castle: every square part shows its face (lit on the left), its pale top
  // running back up and to the right, and its right-hand side in shade; round parts (the domes, the fountain) curve at the same tilt.
  const D = 4, SX = D * SLANT, PD = 14, PX = PD * SLANT, T = 0.16, MS = 1.2 * SLANT;
  const TOP = "#fbf5e6", SIDE = "#b3a17f", EDGE = "#a39274", LW = 0.7, DARK = "#3e2a1a";
  const face = (x0, y0, w, h, light = "#f8efdc", dark = "#dccdae") => { const g = c.createLinearGradient(x0, 0, x0 + w, 0); g.addColorStop(0, light); g.addColorStop(1, dark); rect(c, x0, y0, w, h, g, EDGE, LW); };
  const sideFace = (xr, top, h, sx = SX, dy = D) => poly(c, [[xr, top], [xr + sx, top - dy], [xr + sx, top - dy + h], [xr, top + h]], SIDE, EDGE, LW);
  const topFace = (x0, y0, w, sx = SX, dy = D) => poly(c, [[x0 + sx, y0 - dy], [x0 + w + sx, y0 - dy], [x0 + w, y0], [x0, y0]], TOP, EDGE, LW);
  const scallops = (x0, y0, w, fill, side) => {                            // a scalloped parapet: a row of rounded stones, each with its thickness showing behind it to the right
    for (let sx = x0 + 4; sx <= x0 + w - 3; sx += 8) {
      c.fillStyle = side; c.beginPath(); c.arc(sx + MS, y0 - 1.2, 4, Math.PI, 0); c.lineTo(sx + 4, y0); c.lineTo(sx - 4, y0); c.closePath(); c.fill();
      c.fillStyle = fill; c.beginPath(); c.arc(sx, y0, 4, Math.PI, 0); c.closePath(); c.fill(); c.strokeStyle = EDGE; c.lineWidth = LW; c.stroke();
    }
  };
  const dome = (cx, cy, r) => onionDome(c, cx, cy, r);
  const arch = (ax, ay, w, h, kind = 0) => {                              // a horseshoe arch cut through the wall: its thickness shows down the left-hand side and along the sill. kind 1: a studded double door set back in it; 2: a lattice screen
    const shape = new Path2D(); shape.moveTo(ax - w / 2, ay); shape.lineTo(ax - w / 2, ay - h + w / 2);
    shape.arc(ax, ay - h + w / 2, w / 2, Math.PI, 0); shape.lineTo(ax + w / 2, ay); shape.closePath();
    c.fillStyle = DARK; c.fill(shape);
    c.save(); c.clip(shape);
    if (kind === 1) {
      const wood = c.createLinearGradient(0, ay - h, 0, ay); wood.addColorStop(0, "#2e1c10"); wood.addColorStop(0.22, "#6b4226"); wood.addColorStop(1, "#7a4d2c");
      rect(c, ax - w / 2, ay - h, w, h, wood);
      for (let px = ax - w / 2 + 2.6; px < ax + w / 2; px += 2.6) line(c, px, ay - h, px, ay, "rgba(40,22,10,0.35)", 0.5);            // planks
      line(c, ax + 0.6, ay - h, ax + 0.6, ay, "#2a180c", 1);                                                                      // where the two leaves meet
      for (const yy of [ay - 4, ay - 10, ay - 16]) for (let px = ax - w / 2 + 2.4; px < ax + w / 2 - 1; px += 2.9) circle(c, px, yy, 0.45, gold);   // rows of brass studs
      for (const side of [-1, 1]) { c.beginPath(); c.arc(ax + 0.6 + side * 2, ay - 7, 1, 0, Math.PI * 2); c.strokeStyle = gold; c.lineWidth = 0.5; c.stroke(); }   // ring handles
    } else if (kind === 2) {
      c.strokeStyle = "rgba(233,197,90,0.4)"; c.lineWidth = 0.45;
      for (let k = -h; k < w + h; k += 1.8) { c.beginPath(); c.moveTo(ax - w / 2 + k, ay); c.lineTo(ax - w / 2 + k - h, ay - h); c.moveTo(ax - w / 2 + k - h, ay); c.lineTo(ax - w / 2 + k, ay - h); c.stroke(); }
    }
    rect(c, ax - w / 2, ay - h, Math.max(0.9, w * 0.15), h, "#b9a882"); rect(c, ax - w / 2, ay - 0.9, w, 0.9, "#fff6e0"); c.restore();
    c.strokeStyle = goldDark; c.lineWidth = 1; c.stroke(shape);
  };
  const courses = (x0, y0, w, h) => {                                      // dressed stone under the limewash: faint courses, staggered joints, the odd block a shade off
    c.save(); c.beginPath(); c.rect(x0, y0, w, h); c.clip();
    for (let yy = y0, row = 0; yy < y0 + h; yy += 6, row++) {
      for (let xx = x0 - r() * 10; xx < x0 + w;) { const len = 9 + r() * 6; if (r() < 0.22) { c.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.07)" : "rgba(120,95,55,0.06)"; c.fillRect(xx, yy, len, 6); } xx += len; line(c, xx, yy, xx, yy + 6, "rgba(141,122,88,0.2)", 0.5); }
      if (row) line(c, x0, yy, x0 + w, yy, "rgba(141,122,88,0.2)", 0.5);
    }
    c.restore();
  };
  const frieze = (x0, x1, yy, hgt) => {                                    // a band of glazed tile: teal, edged, set with gold lozenges and white points
    rect(c, x0, yy - hgt / 2, x1 - x0, hgt, teal, tealDark, 0.4);
    line(c, x0, yy - hgt / 2 + 0.5, x1, yy - hgt / 2 + 0.5, "rgba(255,255,255,0.3)", 0.5);
    for (let sx = x0 + 4, n = 0; sx <= x1 - 3; sx += 4, n++) { if (n % 2) circle(c, sx, yy, 0.5, "#f4fbf9"); else poly(c, [[sx - 1.5, yy], [sx, yy - hgt / 2 + 0.4], [sx + 1.5, yy], [sx, yy + hgt / 2 - 0.4]], gold); }
  };
  shadow(c, x, y + 6, 58, 11, 55);
  // The main block's roof is a terrace: the far parapet in shade, the terrace, and the block's right-hand side
  scallops(x - 44 + PX, y - 36 - PD, 91, "#d3c4a3", "#a8966f");
  sideFace(x + 47, y - 36, 40, PX, PD);                                   // the block's right-hand side stands flush with the minaret's, so the two run back along one line at the ground
  topFace(x - 44, y - 36, 91, PX, PD);
  for (let xx = x - 38 + r() * 4; xx < x + 42; xx += 8 + r() * 3) line(c, xx + PX, y - 36 - PD + 0.6, xx, y - 36 - 0.6, "rgba(141,122,88,0.28)", 0.5);   // the terrace's paving
  for (const f of [1 / 3, 2 / 3]) line(c, x - 44 + PX * f, y - 36 - PD * f, x + 44 + PX * f, y - 36 - PD * f, "rgba(141,122,88,0.22)", 0.5);
  { const sh = c.createLinearGradient(0, y - 36 - PD, 0, y - 36 - PD + 4); sh.addColorStop(0, "rgba(90,70,40,0.22)"); sh.addColorStop(1, "rgba(90,70,40,0)"); poly(c, [[x - 44 + PX, y - 36 - PD], [x + 47 + PX, y - 36 - PD], [x + 47, y - 36], [x - 44, y - 36]], sh); }
  // The central drum stands on the terrace, clear of both parapets, and carries the great dome on the middle of its top
  const DD = 7, DX = DD * SLANT;                                           // the drum is deeper than a wall is thick, and wide enough (DW) for the great dome's round foot to stand wholly on its top
  const gx = x + PALACE_BACK * SLANT, DW = 42, dx0 = gx - DW / 2 - DX / 2, dTop = y - 60 - PALACE_BACK + DD / 2, dFoot = dTop + 19.5;
  poly(c, [[dx0, dFoot], [dx0 + DW, dFoot], [dx0 + DW + DX + 7, dFoot - DD + 1.5], [dx0 + DW + DX, dFoot - DD]], "rgba(90,70,40,0.2)");   // its shadow on the terrace
  sideFace(dx0 + DW, dTop, dFoot - dTop, DX, DD); topFace(dx0, dTop, DW, DX, DD); face(dx0, dTop, DW, dFoot - dTop); courses(dx0, dTop, DW, dFoot - dTop);
  for (const ax of [-17.4, -5.8, 5.8, 17.4]) arch(dx0 + DW / 2 + ax, dFoot - 2.5, 6, 12, 2);
  frieze(dx0, dx0 + DW, dTop + 2.6, 2.4); line(c, dx0 + DW, dTop + 2.6, dx0 + DW + DX, dTop + 2.6 - DD, tealDark, 2.2);
  rect(c, dx0 - 0.6, dFoot - 1.6, DW + 1.2, 1.6, "#e6d8bb", EDGE, 0.5);                                // a low kerb round its foot
  dome(gx, y - 60 - PALACE_BACK, 20);
  // A gold crescent crowns the great dome (it glints live in draw.js)
  const cy0 = y - 60 - PALACE_BACK - 20 * 2.25 - 4;                                       // (draw.js puts the glint at this same height)
  c.fillStyle = gold; c.beginPath();
  c.arc(gx, cy0, 3.4, Math.PI * 0.25, Math.PI * 1.75);                     // outer edge of the crescent
  c.arc(gx + 1.8, cy0 - 0.8, 2.9, Math.PI * 1.6, Math.PI * 0.4, true);     // inner edge, curving back
  c.closePath(); c.fill(); c.strokeStyle = GOLD_EDGE; c.lineWidth = 0.8; c.stroke();
  line(c, gx, cy0 + 3.4, gx, cy0 + 7, GOLD_EDGE, 1.3);                         // its little stem
  // The near parapet, then the face of the main block over its foot
  scallops(x - 44, y - 36, 88, wall, SIDE);
  face(x - 44, y - 36, 88, 40); courses(x - 44, y - 36, 88, 40);
  frieze(x - 44, x + 44, y - 28.5, 3.6);                                   // tile band
  rect(c, x - 44, y - 1.5, 88, 5.5, "#e3d5b7", EDGE, LW); line(c, x - 43.5, y - 1, x + 43.5, y - 1, "rgba(255,255,255,0.45)", 0.6);   // a plinth course along the wall's foot
  rect(c, x - 11.5, y - 26, 23, 30, "rgba(42,157,143,0.2)", goldDark, 0.6);                        // the great door's frame (alfiz), its corners tiled
  for (const side of [-1, 1]) { poly(c, [[x + side * 8.6, y - 24.6], [x + side * 9.9, y - 23], [x + side * 8.6, y - 21.4], [x + side * 7.3, y - 23]], gold); circle(c, x + side * 8.6, y - 23, 0.45, "#f4fbf9"); }
  { const sh = c.createLinearGradient(x - 33, 0, x - 25, 0); sh.addColorStop(0, "rgba(90,70,40,0.28)"); sh.addColorStop(1, "rgba(90,70,40,0)"); c.fillStyle = sh; c.fillRect(x - 33, y - 36, 8, 40); }   // the left-hand minaret's shadow on the wall
  arch(x, y + 4, 16, 28, 1);                                               // great door
  for (const ax of [-22.25, 22.25]) { arch(x + ax, y - 8, 8, 16, 2); rect(c, x + ax - 5, y - 8, 10, 1.3, "#f6ecd8", EDGE, 0.5); }   // side arches, screened, each on a little sill
  // The step runs out toward the viewer: its top, its front and its right-hand end
  poly(c, [[x - 10, y + 4], [x + 10, y + 4], [x + 10 - 2 * SLANT, y + 6], [x - 10 - 2 * SLANT, y + 6]], TOP, EDGE, LW);
  poly(c, [[x + 10, y + 4], [x + 10, y + 6.6], [x + 10 - 2 * SLANT, y + 8.6], [x + 10 - 2 * SLANT, y + 6]], SIDE, EDGE, LW);
  rect(c, x - 10 - 2 * SLANT, y + 6, 20, 2.6, "#d9cbb0", EDGE, LW);
  for (const px of [x - 13.5, x + 13.5]) {                                 // a clipped orange tree in a terracotta pot either side of the door
    ellipse(c, px + 1, y + 6.3, 3.6, 1.2, "rgba(0,0,0,0.2)");
    poly(c, [[px - 3, y + 1.2], [px + 3, y + 1.2], [px + 2.2, y + 6], [px - 2.2, y + 6]], "#b5653a", "#7d4426", 0.6); ellipse(c, px, y + 1.2, 3.3, 1, "#c97a4a", "#7d4426", 0.5);
    line(c, px, y + 1, px, y - 1.5, "#5e432b", 1);
    circle(c, px, y - 4.3, 3.6, "#3f7a35", "#2c5a26", 0.6); circle(c, px - 1.1, y - 5.3, 2.3, "#56984a"); circle(c, px + 1.4, y - 3.1, 1.4, "#33682c");
    for (const [ox, oy] of [[-1.7, -3.5], [1.4, -5.5], [0.3, -2.3], [2.2, -3.8]]) circle(c, px + ox, y + oy, 0.65, "#f39c2b", "#b9651a", 0.3);
  }
  // A courtyard fountain before the door: a low round basin of blue tile
  const fy = y + 18;
  { const x0 = x; x = x0 + FOUNTAIN_DX;  ellipse(c, x, fy + 2.4, 15, 9, "#c9b891", EDGE, LW);                                           // the basin's wall, below its rim
  ellipse(c, x, fy, 15, 9, wall, EDGE, LW);                                                      // stone rim (squashed like the build pads)
  ellipse(c, x, fy, 12, 6.9, "#4a93c4", tealDark, 0.8);                                          // water
  c.save(); c.beginPath(); c.ellipse(x, fy, 12, 6.9, 0, 0, Math.PI * 2); c.clip(); ellipse(c, x, fy - 6.4, 13, 3.4, "rgba(20,50,80,0.3)"); c.restore();   // the far rim's shade on the water
  ellipse(c, x - 3, fy - 1, 4, 1.6, "rgba(255,255,255,0.35)");                                   // a glint on the water
  for (let n = 0; n < 16; n++) { const a = n / 16 * Math.PI * 2; rect(c, x + Math.cos(a) * 13.5 - 0.6, fy + Math.sin(a) * 7.9 - 0.4, 1.2, 0.8, n % 2 ? teal : gold); }   // tiles set round the rim
  ellipse(c, x, fy - 0.3, 2.6, 1.2, "#c9b891"); rect(c, x - 0.9, fy - 5, 1.8, 5, wall, EDGE, 0.5);  // central spout: a stem, a small upper bowl, a knob
  ellipse(c, x, fy - 4.4, 4.2, 1.5, "#c9b891", EDGE, 0.5); ellipse(c, x, fy - 5, 4.2, 1.5, wall, EDGE, 0.6); ellipse(c, x, fy - 5, 3, 0.9, "#6aa9d2"); circle(c, x, fy - 6.2, 1.1, wall, EDGE, 0.5);
  x = x0; }
  // Minarets: square towers at the front corners, each with a balcony and a small dome on the middle of its top
  for (const tx of [x - 40, x + 40]) {
    sideFace(tx + 7, y - 78, 82); topFace(tx - 7, y - 78, 14);
    face(tx - 7, y - 78, 14, 82, "#f8efdc", "#d3c3a2"); courses(tx - 7, y - 78, 14, 82);
    frieze(tx - 7, tx + 7, y - 62, 2.4); line(c, tx + 7, y - 62, tx + 7 + SX, y - 62 - D, tealDark, 2.2);
    line(c, tx - 7, y - 74.5, tx + 7, y - 74.5, teal, 0.9); line(c, tx + 7, y - 74.5, tx + 7 + SX, y - 74.5 - D, tealDark, 0.9);          // a thin band under the dome
    rect(c, tx - 7.6, y - 21, 15.2, 1.6, "#f6ecd8", EDGE, 0.5); line(c, tx + 7.6, y - 20.2, tx + 7 + SX, y - 20.2 - D, "#9d8c6b", 1.4);   // a string course lower down
    rect(c, tx - 1.2, y - 34, 2.4, 7, DARK); rect(c, tx - 1.2, y - 34, 0.7, 7, "#b9a882"); rect(c, tx - 1.2, y - 27.7, 2.4, 0.7, "#fff6e0");   // a slit window on the stair
    rect(c, tx - 8.4, y - 1.5, 16.8, 5.5, "#e3d5b7", EDGE, LW); line(c, tx + 8.4, y - 1.5, tx + 7 + SX, y - 1.5 - D + 1, "#9d8c6b", 1);     // its plinth
    for (let k = -1; k <= 1; k++) poly(c, [[tx + k * 5 - 2.3, y - 46], [tx + k * 5 + 2.3, y - 46], [tx + k * 5 + 1.1, y - 43.2], [tx + k * 5 - 1.1, y - 43.2]], "#e3d5b7", EDGE, 0.5);   // brackets under the balcony
    rect(c, tx - 2, y - 70, 4, 7, DARK); rect(c, tx - 2, y - 70, 0.8, 7, "#b9a882"); rect(c, tx - 2, y - 63.8, 4, 0.8, "#fff6e0");   // window, with its reveal and sill
    for (let k = -1; k <= 1; k++) rect(c, tx + k * 5 - 0.8, y - 56, 1.6, 6, EDGE);                 // balusters
    rect(c, tx - 9, y - 57.2, 18, 1.4, wall, EDGE, 0.6);                                           // their rail
    poly(c, [[tx + 9, y - 50], [tx + 9 + SX, y - 50 - D], [tx + 9 + SX, y - 46 - D], [tx + 9, y - 46]], SIDE, EDGE, LW);   // the balcony: its right-hand end, its face, the edge of its floor
    rect(c, tx - 9, y - 50, 18, 4, wall, EDGE, LW); line(c, tx - 8.4, y - 49.5, tx + 8.4, y - 49.5, TOP, 0.9);
    dome(tx + SX / 2, y - 78 - D / 2, 8);
  }
}

// The Temple of Heaven (祈年殿): a round hall on a wide three-tier white marble terrace with balustrades,
// soft vermilion walls with gold-framed doors, and three conical roofs of deep-blue glazed tiles whose
// eaves flare out at the bottom, crowned by a gold finial.
// The Temple of Heaven is round all the way up, seen a little from above and from the right. Every level circle on it
// (a terrace rim, the foot of a hall, a roof's eave) is therefore the same squashed ellipse, TILT times as tall as it
// is wide, and anything on a round wall sits lower and wider the nearer it is to the viewer.
const PAGODA_TILT = 0.145, PAGODA_TIERS = [[64, 3], [51, -4]];   // each marble tier: its radius, and its foot below the anchor
const PAGODA_TURN = 30;                                          // the temple is seen from the right: its front (the middle door, the main stair) lies this many degrees round to the left, and a second stair shows on the right
function drawPagoda(c, x, y, r) {
  const K = PAGODA_TILT, rad = (deg) => deg * Math.PI / 180;
  const red = "#a8382f", redDark = "#7a2420", redLight = "#c4503f", redEdge = "#6a231e", redDeep = "#8e2f29", gold = "#e9c55a", goldDark = "#b8902a";
  const blue = "#2d4e9e", blueDark = "#1c3470", blueLight = "#4a6fc2", blueEdge = "#1b2f60";
  const EDGE = "#8c877c", LINE = 0.7;                                         // the marble's outline
  // One shared shadow, sized for the broad marble foundation.
  shadow(c, x, y + 6, 66, 12, 70);
  // Marble terrace: two round tiers, each with a balustrade standing on its rim
  const rail = (hw, top, from, to, shade) => {                                // the stretch of balustrade between two angles round the rim
    const R = hw - 1, ry = R * K;
    c.beginPath(); c.ellipse(x, top, R, ry, 0, from, to); c.ellipse(x, top - 5, R, ry, 0, to, from, true); c.closePath();
    c.fillStyle = shade; c.fill(); c.strokeStyle = EDGE; c.lineWidth = LINE * 0.85; c.stroke();
    for (let n = 0; n < hw / 9; n++) { const a = from + (to - from) * r(); ellipse(c, x + Math.cos(a) * R, top + Math.sin(a) * ry - 2.5, 1.5 + r() * 3, 1.8, r() < 0.6 ? "rgba(96,86,66,0.14)" : "rgba(255,255,255,0.25)"); }   // weathered panels
    for (let i = 0, n = Math.round(hw / 4.2); i <= n; i++) {                   // posts evenly spaced round the rim, so they crowd and narrow toward the sides
      const a = from + (to - from) * i / n, w = 1.4 + 1.6 * Math.abs(Math.sin(a)), tall = r() < 0.15 ? 5.6 : 7;   // a post here and there has lost its cap
      rect(c, x + Math.cos(a) * R - w / 2, top + Math.sin(a) * ry - tall, w, tall, "#c3bcab", EDGE, LINE * 0.7);
    }
    for (const [color, lw] of [[EDGE, 2.6], ["#ece7da", 1.5]]) { c.beginPath(); c.ellipse(x, top - 5.6, R, ry, 0, from, to); c.strokeStyle = color; c.lineWidth = lw; c.stroke(); }   // the coping, catching the light
  };
  const tier = (hw, ty, h, railed) => {                                       // a round marble step with its foot at ty
    const wall = c.createLinearGradient(0, ty - h, 0, ty);                    // stone with a lit top and a shaded front: it has weight
    wall.addColorStop(0, "#d6d0c2"); wall.addColorStop(1, "#b3ab99");
    ellipse(c, x, ty, hw, hw * K, "#b3ab99", EDGE, LINE);
    rect(c, x - hw, ty - h, hw * 2, h, wall, EDGE, LINE);
    const face = (a) => [x + Math.cos(a) * hw, ty + Math.sin(a) * hw * K];    // a point at the foot of the wall, a radians round from its right-hand side
    for (let a = 0.15 + r() * 0.15; a < Math.PI - 0.15; a += 0.16 + r() * 0.16) {   // old marble: blocks of uneven length ...
      const [px, py] = face(a);
      if (r() < 0.3) ellipse(c, px, py - h / 2, 2 + r() * 4, h * 0.35, r() < 0.6 ? "rgba(96,86,66,0.13)" : "rgba(255,255,255,0.2)");   // ... some stained, some bleached ...
      line(c, px + (r() - 0.5) * 0.6, py - h + 0.6, px + (r() - 0.5) * 0.6, py - 0.6, "rgba(124,118,106,0.75)", 0.6);
      if (r() < 0.22) { const cx = px + 1 + r() * 3; c.strokeStyle = "rgba(70,64,54,0.5)"; c.lineWidth = 0.5; c.beginPath(); c.moveTo(cx, py - h + 0.5); c.lineTo(cx + (r() - 0.5) * 2, py - h * 0.55); c.lineTo(cx + (r() - 0.5) * 3, py - h * (0.1 + r() * 0.3)); c.stroke(); }   // ... a few cracked
    }
    c.beginPath(); c.ellipse(x, ty - 0.8, hw - 0.5, hw * K, 0, 0.1, Math.PI - 0.1); c.strokeStyle = "rgba(92,96,62,0.3)"; c.lineWidth = 1.6; c.stroke();   // damp and grime gathered along the foot
    if (railed) rail(hw, ty - h, Math.PI, Math.PI * 2, "#c9c3b4");            // the far half of the balustrade, behind whatever stands on the tier
    ellipse(c, x, ty - h, hw - 1.5, (hw - 1.5) * K, "#eeeadf", railed ? null : EDGE, LINE);   // the lit top
    for (let n = 0; n < hw / 12; n++) { const a = r() * Math.PI * 2, d = 0.75 + r() * 0.2; ellipse(c, x + Math.cos(a) * hw * d, ty - h + Math.sin(a) * hw * K * d, 2 + r() * 4, 0.8 + r() * 0.8, "rgba(96,86,66,0.12)"); }   // worn paving round its edge
  };
  for (const [hw, drop] of PAGODA_TIERS) tier(hw, y + drop, 6, true);
  // A round red hall of radius hw standing on the level at `foot`: lit from the left, with a painted beam under the
  // eave and columns between its openings, which are doors when `door` is set
  const hall = (hw, top, foot, openings, ow, oh, sill, door) => {
    const g = c.createLinearGradient(x - hw, 0, x + hw, 0), near = (deg) => hw * K * Math.cos(rad(deg)), across = (deg) => x + hw * Math.sin(rad(deg));
    g.addColorStop(0, redLight); g.addColorStop(0.45, red); g.addColorStop(1, redDark);
    c.beginPath(); c.moveTo(x - hw, top); c.lineTo(x + hw, top); c.ellipse(x, foot, hw, hw * K, 0, 0, Math.PI); c.closePath();
    c.fillStyle = g; c.fill(); c.strokeStyle = redEdge; c.lineWidth = 0.8; c.stroke();
    c.save(); c.clip();
    { const gap = openings[1] - openings[0], all = []; for (let d = -PAGODA_TURN - gap * 6; d < 90; d += gap) if (Math.abs(d) < 68) all.push(d); openings = all; }   // the openings go round the wall from its front, which is turned to the left
    for (const deg of ow ? openings : []) {
      const w = ow * Math.cos(rad(deg)), px = across(deg), xl = px - w / 2, xr = px + w / 2;
      const sillAt = (at) => foot + hw * K * Math.sqrt(Math.max(0, 1 - ((at - x) / hw) ** 2)) - sill;   // its sill and head run round the wall, level with the base, so off-centre they slope the way the base curves
      poly(c, [[xl, sillAt(xl) - oh], [xr, sillAt(xr) - oh], [xr, sillAt(xr)], [xl, sillAt(xl)]], "#5a1a16", "rgba(233,197,90,0.8)", 0.6);
      if (door) { line(c, px, sillAt(px) - oh, px, sillAt(px), gold, 0.6); line(c, xl, sillAt(xl) - oh * 0.55, xr, sillAt(xr) - oh * 0.55, gold, 0.6); }
    }
    const gap = openings[1] - openings[0];
    for (let deg = openings[0] - gap / 2 - gap; deg < 88; deg += gap) {        // a column between each pair of openings
      if (deg < -88) continue;
      const w = 0.8 + 1.5 * Math.cos(rad(deg)), px = across(deg);
      rect(c, px - w / 2, top, w, foot + near(deg) - top, redDeep, redEdge, 0.4); line(c, px - w / 2 + 0.4, top + 2, px - w / 2 + 0.4, foot, "rgba(255,200,170,0.25)", 0.5);
    }
    c.beginPath(); c.moveTo(x - hw, top); c.lineTo(x + hw, top); c.ellipse(x, top + 3.4, hw, hw * K, 0, 0, Math.PI); c.closePath();   // the painted beam, running round the wall under the eave
    c.fillStyle = "#1f6f6a"; c.fill(); c.strokeStyle = "#0f4744"; c.lineWidth = 0.5; c.stroke();
    for (let deg = -80; deg <= 80; deg += 10) circle(c, across(deg), top + 1.7 + near(deg), 0.75, gold);
    c.beginPath(); c.ellipse(x, top + 3.4, hw, hw * K, 0, 0, Math.PI); c.strokeStyle = goldDark; c.lineWidth = 0.8; c.stroke();
    for (let i = 0; i < 6; i++) { c.beginPath(); c.ellipse(x, top + 1 + i, hw, hw * K, 0, 0, Math.PI); c.strokeStyle = `rgba(20,5,5,${0.3 * (1 - i / 6)})`; c.lineWidth = 1.3; c.stroke(); }   // the roof's shadow on the wall, deepest under the eave
    c.restore();
  };
  // A conical roof over radius hw: its eave is a full circle, so the near edge hangs low in the middle; its sides
  // sweep in to a ring of radius topHw, and its tile ridges fan evenly round it, crowding toward the sides
  const cone = (base, hw, top, topHw) => {
    const R = hw + 5, eave = base - 2, g = c.createLinearGradient(x - hw, 0, x + hw, 0);
    const ridge = (deg, path = c) => {                                         // one ridge, from the ring down to the eave
      const sn = Math.sin(rad(deg)), cs = Math.cos(rad(deg)), mid = base - (base - top) * 0.55;
      path.lineTo(x + topHw * sn, top + topHw * K * cs); path.quadraticCurveTo(x + hw * 0.55 * sn, mid + hw * 0.55 * K * cs, x + R * sn, eave + R * K * cs);
    };
    g.addColorStop(0, blueLight); g.addColorStop(0.5, blue); g.addColorStop(1, blueDark);
    const shape = new Path2D();
    shape.moveTo(x - R, eave); shape.ellipse(x, eave, R, R * K, 0, Math.PI, 0, true);
    shape.quadraticCurveTo(x + hw * 0.55, base - (base - top) * 0.55, x + topHw, top); shape.lineTo(x - topHw, top);
    shape.quadraticCurveTo(x - hw * 0.55, base - (base - top) * 0.55, x - R, eave); shape.closePath();
    c.fillStyle = g; c.fill(shape);
    c.save(); c.clip(shape);
    c.strokeStyle = "rgba(28,52,112,0.5)"; c.lineWidth = 0.8;
    for (let deg = -84; deg <= 84; deg += 168 / Math.round(hw / 1.6)) { c.beginPath(); ridge(deg); c.stroke(); }
    c.beginPath(); ridge(-52); c.lineTo(x + R * Math.sin(rad(-30)), eave + R * K * Math.cos(rad(-30)));   // glaze catching the sun, between two ridges
    c.quadraticCurveTo(x + hw * 0.55 * Math.sin(rad(-30)), base - (base - top) * 0.55 + hw * 0.55 * K * Math.cos(rad(-30)), x + topHw * Math.sin(rad(-30)), top + topHw * K * Math.cos(rad(-30)));
    c.closePath(); c.fillStyle = "rgba(255,255,255,0.13)"; c.fill();
    c.restore();
    c.strokeStyle = blueEdge; c.lineWidth = 0.9; c.stroke(shape);
    c.beginPath(); c.ellipse(x, eave - 1, R - 1, (R - 1) * K, 0, 0, Math.PI); c.strokeStyle = goldDark; c.lineWidth = 1.2; c.stroke();   // gold eave
    for (let deg = -80; deg <= 80; deg += 10) circle(c, x + (R - 2) * Math.sin(rad(deg)), eave + 0.6 + (R - 2) * K * Math.cos(rad(deg)), 0.9, gold, "#8f6f1f", 0.3);   // round tile ends along it
    ellipse(c, x, top, topHw, topHw * K, goldDark);                            // the gold ring the next hall stands in
  };
  // Lower hall, raised on a plain plinth so its doors clear the balustrade: the near halves of the balustrades and the stair go in front of it
  const PLINTH = 40, floor = y + PAGODA_TIERS.at(-1)[1] - 13;
  tier(PLINTH, floor + 7, 7, false);
  hall(35, y - 34, floor, [-52, -26, 0, 26, 52], 9, 10.5, 1.2, true);
  for (const [hw, drop] of [...PAGODA_TIERS].reverse()) rail(hw, y + drop - 6, 0, Math.PI, "#d9d3c5");   // from the top tier down, each over the wall of the tier above
  const stair = (deg) => {                                                                          // one straight flight down from the plinth, cutting through the balustrades, at this angle round from the middle
    const sn = Math.sin(rad(deg)), cs = Math.cos(rad(deg)), R0 = PAGODA_TIERS[0][0] + 2;
    const P = [x + PLINTH * sn, floor + PLINTH * K * cs], Q = [x + R0 * sn, y + PAGODA_TIERS[0][1] + R0 * K * cs + 2];
    const wx = cs * 5, wy = -sn * 5 * K, at = (u, k) => [P[0] + (Q[0] - P[0]) * u + wx * k, P[1] + (Q[1] - P[1]) * u + wy * k];   // u down the flight, k across it
    poly(c, [at(0, -1), at(0, 1), at(1, 1), at(1, -1)], "#e4dfd3", EDGE, LINE);
    const n = Math.max(2, Math.round((Q[1] - P[1]) / 2.2));
    for (let i = 1; i < n; i++) {                                                                         // worn steps: each a slightly different shade, its edge dipped where feet have fallen, a corner chipped off here and there
      const u = i / n, u0 = (i - 1) / n, a = at(u, -1), b = at(u, 1), m = at(u, (r() - 0.5) * 0.6);
      if (r() < 0.5) poly(c, [at(u0, -1), at(u0, 1), b, a], r() < 0.5 ? "rgba(96,86,66,0.1)" : "rgba(255,255,255,0.22)");
      c.strokeStyle = "rgba(124,118,106,0.8)"; c.lineWidth = 0.6; c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo(m[0], m[1] + 0.3 + r() * 0.6, b[0], b[1]); c.stroke();
      if (r() < 0.3) { const [cx, cy] = at(u, (r() - 0.5) * 1.6); poly(c, [[cx - 1, cy], [cx + 1, cy], [cx + 0.3, cy + 0.9]], "rgba(110,102,88,0.7)"); }
    }
    for (const side of [-1, 1]) poly(c, [at(0, side), at(0, side * 1.4), at(1, side * 1.4), at(1, side)], "#d0cabb", EDGE, LINE * 0.85);   // its cheek walls
  };
  stair(82 - PAGODA_TURN);                                                                                // the stair on the building's right-hand side, a quarter of the way round (a little less, so it reads) ...
  stair(-PAGODA_TURN);                                                                                    // ... and the main one down the front
  cone(y - 36, 45, y - 50, 32);
  // Middle hall and roof
  hall(28, y - 60, y - 50, [-52, -26, 0, 26, 52], 5.5, 5, 1.5, false);
  cone(y - 62, 36, y - 75, 21);
  // Upper hall and the top cone
  hall(18, y - 83, y - 75, [-40, 0, 40], 0, 0, 0, false);
  cone(y - 85, 25, y - 99, 3.5);
  // The gilded 宝顶 on the real Temple of Heaven is a gourd-like stack: a flared base, a squat bulb, a smaller
  // bulb above it and a little pointed knob on top (it glints live in draw.js)
  const fg = c.createLinearGradient(x - 4, 0, x + 4, 0);
  fg.addColorStop(0, "#c9a227"); fg.addColorStop(0.45, "#fff3b0"); fg.addColorStop(1, "#b8902a");
  ellipse(c, x, y - 99.5, 4.6, 1.5, fg, "#b8902a", 0.6);                                                 // flared base plate
  c.fillStyle = fg; c.strokeStyle = "#b8902a"; c.lineWidth = 0.6; c.beginPath();                          // lower bulb: wide, slightly pear-shaped
  c.moveTo(x - 3.6, y - 100); c.bezierCurveTo(x - 4.6, y - 103.5, x - 2.6, y - 105.5, x - 1.4, y - 106);
  c.lineTo(x + 1.4, y - 106); c.bezierCurveTo(x + 2.6, y - 105.5, x + 4.6, y - 103.5, x + 3.6, y - 100); c.closePath(); c.fill(); c.stroke();
  ellipse(c, x, y - 106.2, 1.9, 0.7, "#c9a227");                                                           // waist ring
  c.beginPath();                                                                                            // upper bulb, smaller
  c.moveTo(x - 1.8, y - 106.6); c.bezierCurveTo(x - 2.9, y - 109, x - 1.6, y - 110.6, x - 0.7, y - 111);
  c.lineTo(x + 0.7, y - 111); c.bezierCurveTo(x + 1.6, y - 110.6, x + 2.9, y - 109, x + 1.8, y - 106.6); c.closePath(); c.fill(); c.stroke();
  poly(c, [[x - 0.9, y - 111], [x + 0.9, y - 111], [x, y - 114]], "#ffe082", "#b8902a", 0.5);             // the pointed knob
  circle(c, x - 1.3, y - 103.5, 0.9, "rgba(255,255,255,0.85)");                                            // highlight on the bulb                                                         // gold finial (the banner pole stands on it)
}

export function drawSign(c, x, y, face = { dc: 1, dr: 0 }) {
  const r = rng(Math.floor(x * 31 + y * 17));                                  // this post's own wear, the same every frame
  shadow(c, x, y + 12, 8, 3, 24);
  const lean = (r() - 0.5) * 0.12;                                             // the post leans a little
  c.save(); c.translate(x, y + 12); c.rotate(lean); c.translate(-x, -y - 12);
  rect(c, x - 2, y - 20, 4, 32, "#5d4037");
  line(c, x - 1, y - 14, x - 1, y + 2 + r() * 6, "rgba(40,25,18,0.5)", 0.8);  // a split running down the grain
  for (let i = 0; i < 3; i++) circle(c, x + (r() - 0.5) * 3, y - 16 + r() * 26, 0.9, "rgba(255,255,255,0.18)");   // weathered flecks
  circle(c, x, y + 9, 2.2, "rgba(90,140,60,0.5)"); circle(c, x + 2, y + 10, 1.4, "rgba(110,160,70,0.5)");         // moss at the foot
  const flip = face.dc < 0 ? -1 : 1;                                         // the board points the way the road goes
  const bx = (px) => x + (px + 3) * flip - 3;
  const tilt = (r() - 0.5) * 0.14, cx = bx(-3), cy = y - 17;                // the board hangs a touch crooked on one rusty nail
  c.translate(cx, cy); c.rotate(tilt); c.translate(-cx, -cy);
  const chip = r() < 0.8;                                                    // a corner has broken off
  const board = [[bx(-18), y - 24], [bx(12), y - 24], [bx(20), y - 17], [bx(12), y - 10], [bx(-18), y - 10]];
  if (chip) board[0] = [bx(-15), y - 24], board.splice(1, 0, [bx(-18), y - 21]);
  const grain = c.createLinearGradient(0, y - 24, 0, y - 10); grain.addColorStop(0, "#8d6e63"); grain.addColorStop(0.5, "#7e6155"); grain.addColorStop(1, "#8a6a5a");
  poly(c, board, grain, "rgba(60,36,28,0.6)", 0.9);
  for (let i = 0; i < 3; i++) line(c, bx(-16), y - 22 + i * 4.5 + r() * 2, bx(10 + r() * 6), y - 22 + i * 4.5 + (r() - 0.5) * 2, "rgba(60,36,28,0.25)", 0.7);   // wood grain
  ellipse(c, bx(-8 + r() * 14), y - 20 + r() * 7, 3 + r() * 3, 1.5 + r(), "rgba(40,25,15,0.12)");                 // a dark water stain
  { const kx = -6 + r() * 10; line(c, bx(kx), y - 24, bx(kx - 2 + r() * 2), y - 17 - r() * 5, "rgba(40,25,18,0.5)", 0.8); }   // a crack from the top edge ...
  { const kx = -12 + r() * 16; line(c, bx(kx), y - 10, bx(kx + 1.5), y - 13 - r() * 3, "rgba(40,25,18,0.45)", 0.8); }       // ... and a shorter one from the bottom
  for (let i = 0; i < 2; i++) ellipse(c, bx(-14 + r() * 24), y - 21 + r() * 8, 2.5 + r() * 3.5, 1.2 + r() * 1.2, "rgba(225,215,200,0.16)");   // patches bleached by the sun
  for (let i = 0; i < 3; i++) ellipse(c, bx(-16 + r() * 26), y - 10.6, 1.5 + r() * 2.2, 1 + r() * 0.8, "rgba(95,135,60,0.55)");             // moss along the lower edge
  poly(c, [[bx(-6 + r() * 12), y - 10], [bx(-4 + r() * 12), y - 10], [bx(-5 + r() * 12), y - 11.8]], "#6aa53c");                             // a notch broken out of the bottom, the grass showing through
  circle(c, bx(-3), y - 22, 0.9, "#4e342e"); circle(c, bx(-3), y - 12, 0.9, "#4e342e");                           // nails
  line(c, bx(-3), y - 21, bx(-3), y - 18 - r() * 2, "rgba(140,70,30,0.45)", 1);                                     // rust running from the nail
  line(c, bx(-12), y - 17, bx(6), y - 17, "rgba(62,39,35,0.7)", 2);                                                // the painted arrow lies along the board, pointing the way its end does
  poly(c, [[bx(4.5), y - 21], [bx(10.5), y - 17], [bx(4.5), y - 13]], "rgba(62,39,35,0.7)");
  for (let i = 0; i < 3; i++) { const sx = -10 + r() * 18; line(c, bx(sx), y - 19 + r() * 4, bx(sx + 1.5 + r() * 2), y - 18.4 + r() * 3, "#84655a", 0.9); }   // its paint is flaking, the bare wood showing in scratches
  c.restore();
  // (the red flag on top is animated, drawn each frame in draw.js)
}

// The castle you are defending
// Style 0: a weathered grey stone keep with round corner towers under slate roofs.
// Style 1: a warm sandstone palace with square towers, terracotta tiled roofs and a green banner.
// Both have a gatehouse, battlements, arrow slits and a portcullis. Lit from the left, shaded on the right.
const KEEP_TOP = 76, KEEP_DX = 0, GATE_DX = -1.5;                                  // the stone castle's central tower: how high it stands, and how far right of centre
export const KEEP_BACK = 2.3;                                        // and how far back on the platform (its banner follows, in draw.js)
export const CASTLE_STYLES = [
  { light: "#b0aca4", dark: "#6e6a63", keepLight: "#a8a49c", keepDark: "#66625b", gateLight: "#9e9a92", gateDark: "#605c56", towerLight: "#b8b4ac", towerMid: "#8f8b84", towerDark: "#5a5650", roof: "#3f4a56", roofEdge: "#2b333c", roofShine: "rgba(140,160,180,0.35)", banner: "#1565c0", square: false },
  { banner: "#2e7d32", palace: true },                                  // white desert palace with turquoise domes: drawn by drawPalace
  { banner: "#e53935", pagoda: true },                                 // Chinese palace: drawn by drawPagoda
];
function drawCastle(c, x, y, styleIndex, r) {
  const S = CASTLE_STYLES[styleIndex] || CASTLE_STYLES[0];
  if (S.pagoda) return drawPagoda(c, x, y, r);
  if (S.palace) return drawPalace(c, x, y, r);
  const stone = (x0, y0, w, h, light = S.light, dark = S.dark) => {
    const g = c.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, light); g.addColorStop(1, dark);
    rect(c, x0, y0, w, h, g, STONE_EDGE, STONE_LINE);
  };
  // A wall of rough masonry: no two stones the same length, some paler or darker than their neighbours, courses that
  // waver, and sides that step in and out a little with each course instead of running dead straight
  const wall = (x0, y0, w, h, light = S.light, dark = S.dark, mid = null, step = 6) => {
    const rows = Math.ceil(h / step), edge = () => Array.from({ length: rows }, () => (r() - 0.5) * 0.7), left = edge(), right = edge();
    const rowTop = (i) => y0 + i * step, rowEnd = (i) => Math.min(y0 + h, y0 + (i + 1) * step);
    const shape = new Path2D();
    for (let i = 0; i < rows; i++) { shape.lineTo(x0 + w + right[i], rowTop(i)); shape.lineTo(x0 + w + right[i], rowEnd(i)); }
    for (let i = rows - 1; i >= 0; i--) { shape.lineTo(x0 + left[i], rowEnd(i)); shape.lineTo(x0 + left[i], rowTop(i)); }
    shape.closePath();
    const g = c.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, light); if (mid) g.addColorStop(0.55, mid); g.addColorStop(1, dark);
    c.fillStyle = g; c.fill(shape);
    c.save(); c.clip(shape);
    c.strokeStyle = STONE_EDGE; c.lineWidth = STONE_LINE;
    for (let i = 0; i < rows; i++) {
      const joints = [];
      for (let xx = x0 - r() * 10; xx < x0 + w;) {                                          // the stones of this course, some a touch paler or darker
        const len = 10 + r() * 5;
        if (r() < 0.25) { c.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.045)"; c.fillRect(xx, rowTop(i), len, step); }
        xx += len;
        if (xx > x0 + 4 && xx < x0 + w - 4) joints.push(xx);                                  // never a sliver of stone against the wall's edge
      }
      for (const xx of joints) { c.beginPath(); c.moveTo(xx + (r() - 0.5) * 0.5, rowTop(i)); c.lineTo(xx + (r() - 0.5) * 0.5, rowEnd(i)); c.stroke(); }   // drawn over the tints, so every stone is outlined
      if (i) { c.beginPath(); for (let xx = x0 - 2; xx <= x0 + w + 12; xx += 12) c.lineTo(xx, rowTop(i) + (r() - 0.5) * 0.4); c.stroke(); }   // the bed under the course above
    }
    c.restore();
    c.strokeStyle = STONE_EDGE; c.lineWidth = STONE_LINE; c.stroke(shape);                              // the wall's own edge, in the same line as its stones
  };
  const slit = (sx, sy, k = 1) => {                           // an arrow slit cut through a thick wall: from above and from the right, its left-hand side and its sill show inside it (k: narrowed where the wall curves away)
    rect(c, sx - 1.2 * k, sy, 2.4 * k, 7, "#1b1b1b"); rect(c, sx - 2.5 * k, sy + 2.5, 5 * k, 2, "#1b1b1b");
    rect(c, sx - 1.2 * k, sy, 0.75, 7, "#7b776f"); rect(c, sx - 2.5 * k, sy + 2.5, 0.75, 2, "#7b776f");
    rect(c, sx - 1.2 * k, sy + 6.25, 2.4 * k, 0.75, "#bdb9ae"); rect(c, sx - 2.5 * k, sy + 3.85, 1.3 * k, 0.65, "#bdb9ae"); rect(c, sx + 1.2 * k, sy + 3.85, 1.3 * k, 0.65, "#bdb9ae");
  };
  // The castle is seen a little from above and from the right: wall tops show their walks, square parts show their right-hand side in shade, round towers curve.
  const D = 4, SX = D * SLANT, MS = 1.2 * SLANT, T = 0.16, WALK = "#c6c2b7", SIDE = "#625e57";   // D, SX: how far up and to the right a wall top runs back; T: how far a round tower's rings flatten
  const sideFace = (xr, top, h, sx = SX, dy = D) => {         // the right-hand side of a square part, running back
    poly(c, [[xr, top], [xr + sx, top - dy], [xr + sx, top - dy + h], [xr, top + h]], SIDE, STONE_EDGE, STONE_LINE);
    for (let yy = top + 6; yy < top + h - 1; yy += 6) line(c, xr, yy, xr + sx, yy - dy, STONE_EDGE, STONE_LINE * 0.8);
  };
  const MW = 3, MH = 5;                                       // a merlon's width and height
  const merlon = (mx, my, light, dark) => {                   // a small block: side, top, face
    poly(c, [[mx + MW, my - MH], [mx + MW + MS, my - MH - 1.2], [mx + MW + MS, my - 0.2], [mx + MW, my + 1]], "#55514b", STONE_EDGE, STONE_LINE * 0.8);
    poly(c, [[mx, my - MH], [mx + MW, my - MH], [mx + MW + MS, my - MH - 1.2], [mx + MS, my - MH - 1.2]], WALK, STONE_EDGE, STONE_LINE * 0.8);
    stone(mx, my - MH, MW, MH + 1, light, dark);
  };
  const merlons = (x0, y0, w, light, dark) => { const n = Math.max(3, Math.ceil(w / 6.5)), st = (w - MW) / (n - 1); for (let i = 0; i < n; i++) merlon(x0 + i * st, y0, light, dark); };
  const flatTop = (x0, y0, w, light, dark, sideH = 0, part = 0, d = D, sx = SX) => {   // far parapet, the walk between, near parapet (and the side below, where it shows); part 1, 2, 3: only the first, second or third of those
    if (part < 2) merlons(x0 + sx, y0 - d, w, "#8d8981", "#55514b");
    if (sideH) sideFace(x0 + w, y0, sideH, sx, d);
    if (part === 0 || part === 2) {
      const walk = [[x0 + sx, y0 - d], [x0 + w + sx, y0 - d], [x0 + w, y0], [x0, y0]];
      poly(c, walk, WALK, STONE_EDGE, STONE_LINE);
      for (let xx = x0 + 5 + r() * 6; xx < x0 + w - 4; xx += 8 + r() * 6) line(c, xx + sx, y0 - d + 0.6, xx + (r() - 0.5), y0 - 0.6, "rgba(34,30,26,0.25)", 0.6);
      const sh = c.createLinearGradient(0, y0 - d, 0, y0 - d + 4); sh.addColorStop(0, "rgba(0,0,0,0.22)"); sh.addColorStop(0.6, "rgba(0,0,0,0)"); poly(c, walk, sh);
    }
    if (part === 0 || part === 3) merlons(x0, y0, w, light, dark);
  };
  const gw = (wx, wy, w, h) => { const gg = c.createRadialGradient(wx + w / 2, wy + h / 2, 1, wx + w / 2, wy + h / 2, 9); gg.addColorStop(0, "rgba(255,210,120,0.45)"); gg.addColorStop(1, "rgba(255,210,120,0)"); c.fillStyle = gg; c.fillRect(wx - 8, wy - 8, w + 16, h + 16); rect(c, wx, wy, w, h, "#ffcc80", "#3a3733", 0.8); line(c, wx + w / 2, wy, wx + w / 2, wy + h, "#3a3733", 0.8); };
  const roundTower = (tx, top, foot, R, cr, ch) => {
    const ry = R * T, cry = cr * T, ey = top - 5;
    ellipse(c, tx, top, R, ry, "#4a4741", STONE_EDGE, STONE_LINE);
    for (const th of [-1.32, -0.88, -0.44, 0, 0.44, 0.88, 1.32]) { const w = 1.4 + 1.8 * Math.cos(th); stone(tx + R * Math.sin(th) - w / 2, top + ry * Math.cos(th) - MH, w, MH + 1, S.towerLight, S.towerDark); }
    const body = new Path2D(); body.moveTo(tx - R, top); body.lineTo(tx - R, foot); body.ellipse(tx, foot, R, ry, 0, Math.PI, 0, true); body.lineTo(tx + R, top); body.ellipse(tx, top, R, ry, 0, 0, Math.PI); body.closePath();
    const g = c.createLinearGradient(tx - R, 0, tx + R, 0); g.addColorStop(0, S.towerLight); g.addColorStop(0.55, S.towerMid); g.addColorStop(1, S.towerDark);
    c.fillStyle = g; c.fill(body); c.save(); c.clip(body); c.strokeStyle = STONE_EDGE; c.lineWidth = STONE_LINE;
    for (let yy = top; yy < foot + ry; yy += 6) {
      for (let th = -1.5 + r() * 0.5; th < 1.5; th += (10 + r() * 5) / R / 1.6) { const sx = tx + R * Math.sin(th), sy = yy + ry * Math.cos(th); c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx, sy + 6); c.stroke(); }
      c.beginPath(); c.ellipse(tx, yy + 6, R, ry, 0, 0, Math.PI); c.stroke();
    }
    const es = c.createLinearGradient(0, top, 0, top + 9); es.addColorStop(0, "rgba(0,0,0,0.3)"); es.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = es; c.fillRect(tx - R, top, R * 2, 12);
    c.restore(); c.stroke(body);
    const cone = new Path2D(); cone.moveTo(tx - cr, ey); cone.ellipse(tx, ey, cr, cry, 0, Math.PI, 0, true); cone.lineTo(tx, ey - ch); cone.closePath();
    c.fillStyle = S.roof; c.fill(cone); c.save(); c.clip(cone);
    poly(c, [[tx - cr, ey], [tx, ey - ch], [tx - cr * 0.2, ey + cry]], S.roofShine); poly(c, [[tx + cr, ey], [tx, ey - ch], [tx + cr * 0.45, ey + cry]], "rgba(0,0,0,0.22)");
    c.strokeStyle = "rgba(0,0,0,0.25)"; c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const f = 1 - i / 4; c.beginPath(); c.ellipse(tx, ey - ch * i / 4, cr * f, cry * f, 0, 0, Math.PI); c.stroke(); }
    for (const th of [-0.9, -0.3, 0.3, 0.9]) line(c, tx, ey - ch, tx + cr * Math.sin(th), ey + cry * Math.cos(th), "rgba(0,0,0,0.14)", 0.7);
    c.restore(); c.strokeStyle = S.roofEdge; c.lineWidth = 0.75; c.stroke(cone);
    circle(c, tx, ey - ch, 1.6, "#b0bec5");
  };
  const gateArt = () => {
  c.fillStyle = "#1b1b1b";
  c.beginPath(); c.arc(x, y - 12, 8, Math.PI, 0); c.lineTo(x + 8, y + 4); c.lineTo(x - 8, y + 4); c.closePath(); c.fill();
  c.fillStyle = "#4e342e";
  c.beginPath(); c.arc(x, y - 12, 6.5, Math.PI, 0); c.lineTo(x + 6.5, y + 4); c.lineTo(x - 6.5, y + 4); c.closePath(); c.fill();
  line(c, x, y - 18, x, y + 4, "#2b1b14", 1);                  // door seam
  for (let i = -5; i <= 5; i += 2.5) line(c, x + i, y - 19, x + i, y - 8, "#263238", 1.2);   // portcullis bars
  line(c, x - 6, y - 14, x + 6, y - 14, "#263238", 1.2);
  circle(c, x - 2.5, y - 6, 0.8, "#ffd54f"); circle(c, x + 2.5, y - 6, 0.8, "#ffd54f");    // door rings
  c.strokeStyle = "#8a8680"; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y - 12, 8.5, Math.PI, 0); c.stroke();   // arch stones
  // Heraldic shield above the gate in the banner colour, and a plank drawbridge laid down in front
  poly(c, [[x - 5, y - 29], [x + 5, y - 29], [x + 5, y - 24], [x, y - 20], [x - 5, y - 24]], S.banner, "#ffd54f", 1);
  line(c, x, y - 28, x, y - 21, "#ffd54f", 1); line(c, x - 4, y - 26, x + 4, y - 26, "#ffd54f", 1);
  poly(c, [[x - 8, y + 4], [x + 8, y + 4], [x + 8 - 7 * SLANT, y + 11], [x - 8 - 7 * SLANT, y + 11]], "#6d4c41", "#3e2723", 1); for (const px of [-5, -1.5, 2, 5.5]) line(c, x + px, y + 4, x + px - 7 * SLANT, y + 11, "#4e342e", 1);   // it runs toward the viewer, so down and to the left
  line(c, x - 7, y + 4, x - 9, y - 6, "#8d6e63", 1); line(c, x + 7, y + 4, x + 9, y - 6, "#8d6e63", 1);     // chains
  };
  shadow(c, x, y + 6, 58, 11, 55);
  // The curtain wall carries a broad platform, and the central tower stands on it, clear of both parapets.
  const PD = 14, PX = PD * SLANT, KD = 7, KDX = KD * SLANT;       // the platform runs back PD up and PX right; the tower on it is KD deep
  const kx = x + KEEP_DX + (KEEP_BACK - (KD - D) / 2) * SLANT, kT = y - KEEP_TOP - KEEP_BACK + (KD - D) / 2, kH = KEEP_TOP - 38, ky = kT + kH;   // the tower's face: its left-hand edge is at kx - 16, its top at kT, and it meets the platform at ky
  c.save(); c.beginPath(); c.rect(x - 60, y - 70, 100, 40); c.clip();   // its far corner lies behind the right-hand tower
  flatTop(x - 44, y - 36, 88, S.light, S.dark, 0, 1, PD, PX);
  flatTop(x - 44, y - 36, 88, S.light, S.dark, 0, 2, PD, PX);
  c.restore();
  poly(c, [[kx - 16, ky], [kx + 16, ky], [kx + 16 + KDX + 7, ky - KD + 1.5], [kx + 16 + KDX, ky - KD]], "rgba(0,0,0,0.2)");   // its shadow on the platform
  flatTop(kx - 16, kT, 32, S.keepLight, S.keepDark, kH, 1, KD, KDX);
  flatTop(kx - 16, kT, 32, S.keepLight, S.keepDark, 0, 2, KD, KDX);
  ellipse(c, kx + KDX / 2 + 0.8, kT - KD / 2 + 0.2, 2.2, 0.8, "rgba(0,0,0,0.3)");   // the banner's pole is rooted in the middle of the walk, behind the near merlons (draw.js carries it on up from their tops)
  rect(c, kx + KDX / 2 - 1, kT - 8, 2, 8 - KD / 2, "#3e2723");
  flatTop(kx - 16, kT, 32, S.keepLight, S.keepDark, 0, 3, KD, KDX);
  wall(kx - 16, kT, 32, kH, S.keepLight, S.keepDark);
  slit(kx - 7, kT + 8); slit(kx + 7, kT + 8); gw(kx - 3, kT + 19, 6, 7);
  flatTop(x - 44, y - 36, 88, S.light, S.dark, 0, 3);
  wall(x - 44, y - 36, 88, 40);
  slit(x - 20.5, y - 26); slit(x + 20.5, y - 26); gw(x - 36, y - 20, 5, 6); gw(x + 31, y - 20, 5, 6);
  for (const [sx, sw] of [[x - 28, 7], [x + 18 + GATE_DX - SX / 2, 6]]) { const sh = c.createLinearGradient(sx, 0, sx + sw, 0); sh.addColorStop(0, "rgba(0,0,0,0.3)"); sh.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = sh; c.fillRect(sx, sx < x ? y - 36 : y - 30, sw, sx < x ? 40 : 34); }
  c.save(); c.translate(GATE_DX - SX / 2, 0);                          // the gatehouse sits a touch left, so that with its side showing it reads as centred
  sideFace(x + 13, y - 30, 34);                               // it stands out from the wall: its side, its top, its face
  poly(c, [[x - 13 + SX, y - 30 - D], [x + 13 + SX, y - 30 - D], [x + 13, y - 30], [x - 13, y - 30]], WALK, STONE_EDGE, STONE_LINE);
  stone(x - 13, y - 30, 26, 34, S.gateLight, S.gateDark);
  gateArt();
  c.restore();
  for (const tx of [x - 40, x + 40]) { roundTower(tx, y - 64, y + 3, 12, 15, 26); slit(tx - 3, y - 52, 0.85); slit(tx - 3, y - 32, 0.85); }   // seen from the right, a round tower's front lies left of its middle
  for (const [ix, iy] of [[x - 36, y - 10], [x - 33, y - 20], [x + 38, y - 14]]) { circle(c, ix, iy, 2.5, "#4a7a2a"); circle(c, ix + 2, iy - 3, 2, "#5b8f33"); }

}
