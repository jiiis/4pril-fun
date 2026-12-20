import { canvas, ctx, circle, ellipse, reachOval, rect, line, poly, SHADOW_STYLE } from "./gfx.js";
import { state } from "../state.js";
import { rng } from "../util.js";
import { view, viewport, pageW, pageH, zoomShare } from "../ui.js";
import { map } from "../map.js";
import { SPOT_RADIUS, SPOT_SQUASH, REACH_WIDE, W, H, TOWERS, FISH_BEACHED, FISH_DECAY, POST_SLANT, SLANT } from "../config.js";
import { towerRange, abilityDef } from "../towers.js";
import { buildBackground, setGround, drawSign, CASTLE_STYLES, gatePillars, STONE_GATE_TOP, MOORISH_POST, PALACE_BACK, FOUNTAIN_DX, KEEP_BACK, paifangRoofOutline, lairStakes, drawDecoItem, drawCastleAt, drawCastleDamage, drawGateStructure, gateAnchorY, drawLairStructure, lairAnchorY, lairParts, LAIR_SCALE, cherryToneOf } from "./background.js";
import { drawTower, drawRuin, flag } from "./towers.js";
import { drawTowerBadge } from "./tower-badges.js";
import { drawBramblePatches, drawArcherAir, drawMoonShot, roofColours } from "./archer.js";
import { drawEnemy, drawCorpse, drawBroodSac, drawBurstBody, ICHOR } from "./creatures.js";
import { drawSoldier } from "./soldiers.js";
import { drawCritter, drawWaterBird, drawButterfly, drawFrogs } from "./critters.js";
import { drawLegend, drawOrderMark, drawDog, drawEagle } from "./legend.js";
import { drawWeather, drawSnowCover } from "../weather.js";
import { addLight, beginLights } from "./lights.js";
import { requestBackground } from "../map-loader.js";
import { depthScale, decoScale } from "./scenery.js";
import { isPerformanceOption } from "../power.js";
export { depthScale } from "./scenery.js";

let background = null;   // received from the worker along with the generated map
// Resolution: the canvas keeps the world's own size on screen (W × H, which differs by level), but its pixel buffer follows the
// device pixel ratio and the current zoom (in quarter steps, capped) so nothing goes soft when zoomed in.
// The static background is re-rasterized to match, a moment after the zoom settles.
let res = 0, bgRes = 0, resChangedAt = 0, canvasPlace = "";   // res: how sharp the kept ground and scenery are (pixels to a world pixel); the canvas itself is as sharp as the screen
let backgroundRequest = 0, requestedRes = null, workerRendering = false;
let sceneryCache = null, sceneryActors = [];
const actors = [], actorPool = [];
const byDepth = (a, b) => a.y - b.y;
// What stands wholly off screen is left out: `side`, `up` and `down` are how far its picture (with its glow and shadow) can reach from (x, y).
function addActor(item, x, y, depth, paint, side = 0, up = 0, down = 0) {
  if (side && !seen(x, y, side, up, down)) return;
  const i = actors.length, actor = actorPool[i] || (actorPool[i] = {});
  actor.item = item; actor.x = x; actor.y = depth; actor.anchorY = y; actor.paint = paint;
  actors.push(actor);
}
function drawActor(actor) {
  const x = actor.x, y = actor.anchorY, ds = depthScale(y);
  ctx.save(); ctx.translate(x, y); ctx.scale(ds, ds); ctx.translate(-x, -y);
  actor.paint(actor.item); ctx.restore();
  actor.item = null;                                      // the pool must not keep removed units alive
}
function drawTowerWithLevel(t) {
  drawTower(t);
  drawTowerBadge(t);
}
// Falling blossom and leaves: cherry trees shed petals, autumn trees shed leaves. Both loosen from the
// canopy, flutter down on the breeze with a tumbling spin and fade as they reach the grass. Drawn with their
// tree, so whatever stands in front of the tree covers them too.
const AUTUMN = ["#e65100", "#f9a825", "#bf360c", "#ffb300", "#d84315"];
const sheds = d => d.type === "tree" && (d.variant === 3 || d.variant === 4);
function drawTreeFall(d) {
  const autumn = d.variant === 4, s = d.s, topY = d.y - 22 * s, h0 = (d.seed % 1000) / 1000, tone = autumn ? null : cherryToneOf(d.seed);
  const n = autumn ? 4 : 5, speed = autumn ? 0.16 : 0.22;                   // leaves are heavier and fewer
  for (let i = 0; i < n; i++) {
    const p = ((state.time * speed + i * 0.23 + h0) % 1);                   // 0 at the canopy, 1 on the ground
    const px = d.x + Math.sin(h0 * 6.3 + i * 2.1) * 12 * s + Math.sin(state.time * 1.6 + i) * 4 + p * 14;   // drifting on the breeze
    const py = topY + p * (d.y + 2 - topY), rot = state.time * (autumn ? 2.2 : 3) + i;
    ctx.save(); ctx.globalAlpha = Math.min(1, Math.sin(Math.min(1, p / 0.9) * Math.PI) * 1.4) * 0.9;
    ctx.translate(px, py); ctx.rotate(rot); ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(rot * 0.7)));
    if (autumn) ellipse(ctx, 0, 0, 1.9, 1.1, AUTUMN[(d.seed + i) % AUTUMN.length]);
    else ellipse(ctx, 0, 0, 1.6, 1, `hsl(${tone.hue},${tone.sat}%,${Math.min(97, tone.lit + (i % 2 ? 6 : -4))}%)`);
    ctx.restore();
  }
}
function drawScenery(actor) {
  if (fullMapVisible || !sceneryCache || !actor.bounds || inView(...actor.bounds)) actor.draw();
}
const drawBounds = { left: 0, top: 0, right: W, bottom: H };
let fullMapVisible = true;
function updateDrawBounds() {
  const margin = 128 / view.k;                              // screen-pixel margin for scenery entering the view
  drawBounds.left = viewport.left - margin; drawBounds.top = viewport.top - margin;
  drawBounds.right = viewport.right + margin; drawBounds.bottom = viewport.bottom + margin;
  fullMapVisible = drawBounds.left <= 0 && drawBounds.top <= 0 && drawBounds.right >= W && drawBounds.bottom >= H;
}
function inView(left, top, right, bottom) {
  return right >= drawBounds.left && bottom >= drawBounds.top && left <= drawBounds.right && top <= drawBounds.bottom;
}
const seen = (x, y, side, up = side, down = side) => fullMapVisible || inView(x - side, y - up, x + side, y + down);
// The picture is as sharp as the screen: the canvas holds only the part of the board that is on screen, one pixel of it to each of the
// screen's own (see fitResolution), so zooming in on a dense screen costs no more pixels than the screen has. What is painted once and kept
// (the ground, the standing scenery) is made at the same sharpness in quarter steps, but for the whole map, so it has a ceiling:
const BACKGROUND_PIXELS = 12e6;                           // the most pixels the kept ground may hold (a base-size world reaches 3.5 to a world pixel; the largest, 2.75)
const TOUCH_MAX_RES = 2.2;                                // phones and tablets keep the ground and scenery no sharper than this: beyond it their memory runs out while the map is made
const touchFirst = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const REDUCED_MAX_RES = 1.5, REDUCED_ZOOMED_RES = 2.2;    // "reduced resolution": fewer pixels to fill each frame, at some cost in sharpness; the cap rises as the view zooms in, where the stretch would show most
const reducedRes = () => REDUCED_MAX_RES + (REDUCED_ZOOMED_RES - REDUCED_MAX_RES) * zoomShare();
const reducedKept = () => REDUCED_MAX_RES + (REDUCED_ZOOMED_RES - REDUCED_MAX_RES) * Math.round(zoomShare() * 2) / 2;   // the kept ground and trees follow in three steps, so a zoom repaints them twice at most
const screenRes = () => (window.devicePixelRatio || 1) * view.k;   // screen pixels to a world pixel
const reduced = () => isPerformanceOption("reducedResolution");
// Automatic sharpness (set from the main loop): while frames run long the canvas keeps this share of its pixels each way and the screen stretches them,
// never below 1.5 to a world pixel; 1 is full sharpness. The kept ground and scenery are not remade for it.
let autoSharp = 1;
export const setSharpness = (share) => { autoSharp = share; };
export const backgroundResolution = () => Math.min(reduced() ? reducedKept() : Math.max(1, Math.floor(Math.sqrt(BACKGROUND_PIXELS / (W * H)) * 4) / 4), touchFirst ? TOUCH_MAX_RES : Infinity, Math.ceil(screenRes() * 4) / 4);
function showGround(image, resolution) {                         // the ground's picture from now on (background.js paints from it too)
  background?.close?.();
  background = image; bgRes = resolution; setGround(image);
}
export function setBackground(image, resolution, scenery = null) {
  backgroundRequest++; requestedRes = null;
  showGround(image, resolution); workerRendering = !!image;
  setScenery(scenery);
}
function setScenery(cache) {
  sceneryCache?.image.close(); sceneryCache = cache;
  const entries = new Map(cache?.entries.map(e => [`${e.kind}:${e.index}`, e]));
  const bounds = (kind, index) => {
    const e = entries.get(`${kind}:${index}`);
    return e ? [e.x - 2, e.y - 2, e.x + e.w / cache.res + 2, e.y + e.h / cache.res + 2] : null;
  };
  const cached = (kind, index, paint, after = null) => {
    const entry = entries.get(`${kind}:${index}`);
    return () => {
      if (!entry) { paint(); return; }
      const { sx, sy, w, h, x, y } = entry;
      ctx.drawImage(cache.image, sx, sy, w, h, x, y, w / cache.res, h / cache.res);   // (the pictures are as sharp as they were made, which may be less than the view: see the worker)
      after?.();
    };
  };
  sceneryActors = map.deco.map((d, i) => {
    const tree = cached("deco", i, () => {
      const scale = decoScale(d);
      ctx.save(); ctx.translate(d.x, d.y); ctx.scale(scale, scale); ctx.translate(-d.x, -d.y);
      drawDecoItem(ctx, d, scale); ctx.restore();
    });
    return { y: d.y + (d.type === "flower" ? 6 * d.s : 0), bounds: bounds("deco", i), draw: sheds(d) ? () => { tree(); drawTreeFall(d); } : tree };
  });
  map.castles.forEach((k, i) => sceneryActors.push({ y: k.y + 8 * k.scale, draw: cached("castle", i, () => drawCastleAt(ctx, k), () => drawCastleDamage(ctx, k)) }));
  map.exits.forEach(g => sceneryActors.push({ y: gateAnchorY(g), draw: () => drawGateStructure(ctx, g) }));
  map.entries.forEach((e, i) => { for (const p of lairParts(e)) sceneryActors.push({ y: p.y, draw: () => p.draw(ctx, state.time + i * 1.7) }); });
  for (const e of map.entries) sceneryActors.push({ y: e.y + 12, draw: () => {
    const ds = depthScale(e.y) * LAIR_SCALE; ctx.save(); ctx.translate(e.x, e.y + 12); ctx.scale(ds, ds); ctx.translate(-e.x, -e.y - 12);   // about the post's foot
    drawSign(ctx, e.x, e.y, e.face); flag(e.x, e.y - 40, 20, "#c62828", 2 + e.y); ctx.restore();
  } });
  sceneryActors.sort(byDepth);                             // their depths stay fixed for the lifetime of the map
  actors.length = 0; actorPool.length = 0;
}
function refreshBackground() {
  if (!workerRendering) {
    const image = buildBackground(res);
    showGround(image, res);
    return;
  }
  if (requestedRes === res) return;
  const request = ++backgroundRequest, resolution = res;
  requestedRes = resolution;
  requestBackground(map, resolution).then(({ background: image, scenery }) => {
    if (request !== backgroundRequest || resolution !== res) { image?.close(); scenery?.image.close(); return; }
    if (!image) { workerRendering = false; return; }
    showGround(image, resolution);
    setScenery(scenery);
  }).catch((error) => {
    if (request !== backgroundRequest) return;
    console.warn("Worker background refresh failed; using the page renderer", error);
    workerRendering = false;
  }).finally(() => { if (request === backgroundRequest) requestedRes = null; });
}
function fitResolution() {
  const want = backgroundResolution();
  if (want !== res) { res = want; resChangedAt = performance.now(); }   // the kept ground and scenery are remade once the view has settled
  if (!background || (bgRes !== res && performance.now() - resChangedAt > 150)) refreshBackground();
  // The canvas lies over just the part of the board that is on screen, its edges on whole screen pixels, with as many pixels of its own:
  // nothing is stretched, however far the view is zoomed in. (bx, by): the board's corner on the page; l, t, r, b: the part in view, in screen pixels.
  const dpr = window.devicePixelRatio || 1, k = view.k, pw = pageW(), ph = pageH();
  const bx = pw / 2 + view.panX - W / 2 * k, by = ph / 2 + view.panY - H / 2 * k;
  const l = Math.floor(Math.max(0, bx) * dpr), t = Math.floor(Math.max(0, by) * dpr);
  const r = Math.max(l + 1, Math.ceil(Math.min(pw, bx + W * k) * dpr)), b = Math.max(t + 1, Math.ceil(Math.min(ph, by + H * k) * dpr));
  const fewer = reduced() ? Math.min(1, reducedRes() / (dpr * k)) : 1;                 // "reduced resolution" keeps fewer pixels and lets the screen stretch them
  const less = fewer * Math.max(autoSharp, Math.min(1, 1.5 / (dpr * k * fewer)));      // and so does automatic sharpness, while frames run long
  const w = Math.max(1, Math.round((r - l) * less)), h = Math.max(1, Math.round((b - t) * less));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const left = (l / dpr - bx) / k, top = (t / dpr - by) / k, wide = (r - l) / dpr / k, high = (b - t) / dpr / k;   // the same part, in world pixels: where the canvas lies on the board
  const place = `${left}px ${top}px ${wide}px ${high}px`;
  if (canvasPlace !== place) { canvasPlace = place; canvas.style.left = `${left}px`; canvas.style.top = `${top}px`; canvas.style.width = `${wide}px`; canvas.style.height = `${high}px`; }
  ctx.setTransform(w / wide, 0, 0, h / high, -left * w / wide, -top * h / high);
}

// The fish that leap, each drawn nose to the right around its middle. s is the fish's size as rolled when it leapt
// (half the length of the silver one); the others are scaled from it so each kind keeps its own build.
const FISH = [
  (s) => {                                                                // a silver fish with an orange tail
    ellipse(ctx, 0, 0, s, s * 0.42, "#b0bec5");
    ellipse(ctx, 0, s * 0.12, s * 0.8, s * 0.2, "#eceff1");                                                              // pale belly
    poly(ctx, [[-s, 0], [-s * 1.6, -s * 0.5], [-s * 1.6, s * 0.5]], "#ff8a65", "#e64a19", 0.6);                          // tail
    poly(ctx, [[-s * 0.2, -s * 0.4], [s * 0.2, -s * 0.4], [0, -s * 0.9]], "#ff8a65");                                    // dorsal fin
    circle(ctx, s * 0.6, -s * 0.1, s * 0.12, "#212121");
  },
  (s) => {                                                                // a koi: shorter and rounder, orange with a white patch and a fan tail
    s *= 0.9;
    poly(ctx, [[-s * 0.85, 0], [-s * 1.7, -s * 0.7], [-s * 1.4, 0], [-s * 1.7, s * 0.7]], "#ffb74d", "#e65100", 0.6);    // fan tail
    ellipse(ctx, 0, 0, s, s * 0.52, "#ff8f3d");
    ellipse(ctx, 0, s * 0.2, s * 0.75, s * 0.2, "#ffd0a3");                                                              // pale belly
    ellipse(ctx, s * 0.05, -s * 0.16, s * 0.38, s * 0.22, "#fff3e0");                                                    // white patch
    poly(ctx, [[-s * 0.35, -s * 0.45], [s * 0.25, -s * 0.48], [-s * 0.1, -s * 0.9]], "#ffb74d");                         // dorsal fin
    circle(ctx, s * 0.62, -s * 0.1, s * 0.12, "#212121");
  },
  (s) => {                                                                // a pike: longer and slender, green with a dark back and a forked tail
    s *= 1.15;
    poly(ctx, [[-s * 0.9, 0], [-s * 1.5, -s * 0.42], [-s * 1.28, 0], [-s * 1.5, s * 0.42]], "#8f8a4e", "#5d5a30", 0.6);  // forked tail
    ellipse(ctx, 0, 0, s, s * 0.3, "#7f9d5c");
    ellipse(ctx, -s * 0.05, -s * 0.1, s * 0.85, s * 0.13, "#5a7343");                                                    // dark back
    ellipse(ctx, 0, s * 0.11, s * 0.8, s * 0.12, "#e6edd2");                                                             // pale belly
    poly(ctx, [[-s * 0.6, -s * 0.24], [-s * 0.25, -s * 0.27], [-s * 0.55, -s * 0.58]], "#8f8a4e");                       // dorsal fin, set well back
    circle(ctx, s * 0.68, -s * 0.06, s * 0.09, "#212121");
  },
  (s) => {                                                                // a perch: deep-bodied, yellow-green with dark bars, a spiny back fin and red fins below
    s *= 0.95;
    poly(ctx, [[-s * 0.9, 0], [-s * 1.5, -s * 0.5], [-s * 1.5, s * 0.5]], "#e0703a", "#a84a22", 0.6);                    // tail
    poly(ctx, [[-s * 0.45, -s * 0.4], [-s * 0.32, -s * 0.85], [-s * 0.12, -s * 0.5], [s * 0.04, -s * 0.9], [s * 0.22, -s * 0.5], [s * 0.34, -s * 0.78], [s * 0.46, -s * 0.38]], "#8a9a45");   // spiny dorsal fin
    poly(ctx, [[-s * 0.1, s * 0.4], [s * 0.22, s * 0.4], [-s * 0.04, s * 0.78]], "#e0703a");                             // belly fin
    ellipse(ctx, 0, 0, s, s * 0.5, "#c8c05a");
    ellipse(ctx, 0, s * 0.18, s * 0.75, s * 0.2, "#f0ebc0");                                                             // pale belly
    for (const x of [-0.5, -0.2, 0.1, 0.4]) line(ctx, s * x, -s * 0.4, s * x - s * 0.05, s * 0.08, "#5d6b34", 0.8);      // dark bars down its sides
    circle(ctx, s * 0.62, -s * 0.1, s * 0.12, "#212121");
  },
  (s) => {                                                                // a catfish: a broad head tapering to a slim tail, olive-brown, with whiskers trailing from its mouth
    s *= 1.1;
    poly(ctx, [[-s * 0.85, 0], [-s * 1.45, -s * 0.42], [-s * 1.28, 0], [-s * 1.45, s * 0.42]], "#5c4f38", "#3f3626", 0.6);   // tail fin
    poly(ctx, [[-s * 0.75, -s * 0.12], [s * 0.1, -s * 0.33], [-s * 0.3, -s * 0.52]], "#5c4f38");                         // low back fin
    poly(ctx, [[s * 0.55, -s * 0.37], [-s * 0.95, -s * 0.09], [-s * 0.95, s * 0.09], [s * 0.55, s * 0.37]], "#7d6c4b"); // the body, tapering back from the head
    ellipse(ctx, s * 0.55, 0, s * 0.45, s * 0.37, "#7d6c4b");                                                            // broad head
    poly(ctx, [[s * 0.75, s * 0.14], [-s * 0.8, s * 0.03], [-s * 0.8, s * 0.09], [s * 0.6, s * 0.33]], "#e0d6ba");       // pale belly
    for (const [x, y] of [[-0.45, -0.08], [-0.1, -0.14], [0.25, -0.1]]) circle(ctx, s * x, s * y, s * 0.07, "#5c4f38"); // a few dark spots
    for (const [x, y] of [[0.74, 0.44], [0.93, 0.5]]) {                                                                  // short, fine whiskers drooping back from the mouth
      ctx.strokeStyle = "#5c4f38"; ctx.lineWidth = 0.4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(s * 0.95, s * 0.1); ctx.quadraticCurveTo(s * (x + 0.2), s * (y - 0.1), s * x, s * y); ctx.stroke();
    }
    circle(ctx, s * 0.72, -s * 0.12, s * 0.08, "#212121");
  },
];

// How far a stranded fish is thrown at this moment, from -1 to 1: it thrashes in a few bursts of its own, each
// a different length and speed and weaker than the last, with pauses of stillness between, all inside FLOP_TIME.
const FLOP_TIME = 2.6;
function strandedFlop(f, lain) {
  const r = rng(Math.floor(f.kind * 1e6));                               // the same bursts every frame, different for every fish
  let start = 0.05 + r() * 0.15, strength = 1;
  while (start < FLOP_TIME - 0.3) {
    const length = Math.min(0.25 + r() * 0.45, FLOP_TIME - start), speed = 15 + r() * 11, pause = 0.1 + r() * 0.45, weaker = 0.55 + r() * 0.3;
    if (lain < start) return 0;                                           // lying still, between bursts
    if (lain < start + length) return Math.sin((lain - start) * speed) * Math.sin((lain - start) / length * Math.PI) * strength;
    start += length + pause; strength *= weaker;
  }
  return 0;
}

// Living water: glints drifting along the current, and fish leaping out
function drawWater() {
  const T = state.time;
  for (const r of state.fewAnimals ? [] : map.rivers) {                    // battery saver: no glints either
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      for (let k = 0; k < 2; k++) {
        const t = ((T * 0.25 + i * 0.37 + k * 0.5) % 1);
        const nx = -(b.y - a.y), ny = b.x - a.x, nl = Math.hypot(nx, ny) || 1;
        const off = Math.sin(T * 1.3 + i + k * 2) * ((a.w + b.w) / 2) * 0.25;
        const gx = a.x + (b.x - a.x) * t + (nx / nl) * off, gy = a.y + (b.y - a.y) * t + (ny / nl) * off;
        if (map.bridges.some((br) => Math.hypot(br.x - gx, br.y - gy) < br.span / 2 + 14)) continue;   // not under a bridge
        ctx.globalAlpha = 0.35 + Math.sin(T * 4 + i + k) * 0.2;
        line(ctx, gx - (b.x - a.x) * 0.08, gy - (b.y - a.y) * 0.08, gx + (b.x - a.x) * 0.08, gy + (b.y - a.y) * 0.08, "#e3f2fd", 1.5);
      }
    }
  }
  for (const p of state.fewAnimals ? [] : map.ponds) {                     // slow sparkles drifting on the still water
    for (let k = 0; k < 3; k++) {
      const a = T * 0.3 + k * 2.1 + p.seed, r = 0.3 + 0.35 * Math.sin(T * 0.7 + k);
      const gx = p.x + Math.cos(a) * p.rx * r, gy = p.y + Math.sin(a) * p.ry * r;
      ctx.globalAlpha = 0.3 + Math.sin(T * 3 + k * 1.3 + p.seed) * 0.25;
      line(ctx, gx - 3, gy, gx + 3, gy, "#e3f2fd", 1.5);
    }
  }
  ctx.globalAlpha = 1;
  // Ducks paddle slowly around the bigger ponds
  for (const p of map.ponds) for (const b of (p.birds || []).filter((b) => state.wildlife.has(b.kind)).slice(0, state.fewAnimals ? 1 : Infinity)) {   // only this map's kinds of ambient life, and one bird a pond with fewer animals
    const a = b.a0 + T * b.speed, x = p.x + Math.cos(a) * p.rx * b.ring, y = p.y + Math.sin(a) * p.ry * b.ring;
    const dir = -Math.sin(a) * b.speed >= 0 ? 1 : -1;                     // facing the way it drifts
    const ds = depthScale(y);                                             // nearer birds are bigger, as the animals on the grass are
    ctx.save(); ctx.translate(x, y); ctx.scale(ds, ds); ctx.translate(-x, -y);
    drawWaterBird(b.kind, x, y, dir, T + b.a0, b.black);
    ctx.restore();
  }
  drawFrogs();
  for (const f of state.fish) {
    const p = Math.min(1, f.t / f.dur);
    if (f.t < 0.15 || (!f.beached && f.t > f.dur - 0.05 && f.t < f.dur + 0.4)) {   // splash rings on the way out and, if it lands in the water, back in
      const k = f.t < 0.15 ? f.t / 0.15 : (f.t - (f.dur - 0.05)) / 0.45;
      const sx = f.x + (f.t < 0.15 ? 0 : f.dir * f.size * 4);
      ctx.globalAlpha = (1 - k) * 0.8;
      circle(ctx, sx, f.y, 2 + k * 5, null, "#e3f2fd", 1.2);
      if (k < 0.5) for (let d = 0; d < 3; d++) circle(ctx, sx + (d - 1) * 3, f.y - 2 - k * 6, 0.8, "#e3f2fd");
      ctx.globalAlpha = 1;
    }
    if (p >= 1 && !f.beached) continue;
    const x = f.x + f.dir * p * f.size * 4, y = f.y - Math.sin(p * Math.PI) * f.hop;
    if (p < 1) ellipse(ctx, x + 1, f.y + 0.5, f.size * 1.15, f.size * 0.32, `rgba(10,36,60,${(0.28 / (1 + (f.y - y) * 0.05)).toFixed(3)})`);   // its shadow on the water below, fainter the higher it leaps
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(f.dir, 1);
    if (p < 1) ctx.rotate((0.5 - p) * 1.9);                                 // nose up leaving the water, nose down diving back
    else {                                                                  // stranded on the bank: it flops, ever more weakly, then lies still and fades away over its bones (see drawCorpse)
      const lain = f.t - f.dur, flop = strandedFlop(f, lain);
      ctx.globalAlpha = Math.min(1, (FISH_BEACHED - lain) / FISH_DECAY);
      ellipse(ctx, 0, f.size * 0.5, f.size * 1.2, f.size * 0.3, "rgba(20,30,10,0.25)");
      ctx.translate(flop * 1.5, -Math.abs(flop) * 3.5); ctx.rotate(flop * 0.7);   // thrown up and a little along, and twisted
    }
    FISH[Math.floor(f.kind * FISH.length)](f.size);
    ctx.restore();
  }
}

// The blue rally flag where a barracks' soldiers gather
function drawRallyFlag(p, moving) {
  const wave = Math.sin(state.time * 6) * 1.5;
  ctx.globalAlpha = moving ? 0.6 + Math.sin(state.time * 8) * 0.3 : 1;
  ellipse(ctx, p.x, p.y + 1, 7, 7 * SPOT_SQUASH, "rgba(21,101,192,0.35)", "#90caf9", 1.5);
  line(ctx, p.x, p.y, p.x, p.y - 18, "#3e2723", 2);
  poly(ctx, [[p.x, p.y - 18], [p.x + 12 + wave, p.y - 14], [p.x, p.y - 9]], "#1565c0", "#0d47a1", 1);
  ctx.globalAlpha = 1;
}

// Each pad's own rough look, worked out once per spot: an uneven rim, blotches of weathering, pits,
// cracks and the grass at its edge. Points are offsets from the pad's centre.
const padLooks = new WeakMap();
function padLook(s, i) {
  if (!padLooks.has(s)) {
    const r = rng(i * 7919 + 13), R = SPOT_RADIUS, at = (a, d) => [Math.cos(a) * d, Math.sin(a) * d], some = (n, make) => Array.from({ length: n }, make);
    const turn = r() * 6.28;
    padLooks.set(s, {
      rim: some(13, (_, k) => at(turn + k / 13 * Math.PI * 2, R * (0.9 + r() * 0.14))),
      blotches: some(4, () => [...at(r() * 6.28, R * r() * 0.55), R * (0.2 + r() * 0.2), r() < 0.5]),
      pits: some(6 + Math.floor(r() * 5), () => [...at(r() * 6.28, R * Math.sqrt(r()) * 0.78), 0.5 + r() * 1.1]),
      cracks: some(2 + Math.floor(r() * 3), () => {
        const a = r() * 6.28, kink = (r() - 0.5) * 0.9;
        return [at(a, R * (0.2 + r() * 0.25)), at(a + kink, R * (0.45 + r() * 0.2)), at(a + kink * 0.3, R * (0.68 + r() * 0.22))];
      }),
      tufts: some(5 + Math.floor(r() * 4), () => {                                   // [x, y, size, kind, seed], on the ground as seen: rooted round the slab, those in front below its front edge
        const [px, py] = at(r() * 6.28, R * 1.04);
        return [px, py * SPOT_SQUASH + 2.6 * Math.max(0, py / R), 0.5 + r() * 0.3, Math.floor(r() * 4), Math.floor(r() * 1e6)];
      }).sort((a, b) => a[1] - b[1]),
    });
  }
  return padLooks.get(s);
}
// The tufts growing round a pad, drawn once into a small picture of their own (they are far too detailed to redraw every frame)
const PAD_GRASS = 4;                                               // its pixels per map pixel: sharp at the closest zoom
function padGrass(look) {
  if (!look.grass) {
    const w = SPOT_RADIUS * 2 + 28, up = SPOT_RADIUS * SPOT_SQUASH + 16, h = up + SPOT_RADIUS * SPOT_SQUASH + 12, image = document.createElement("canvas");
    image.width = w * PAD_GRASS; image.height = h * PAD_GRASS;
    const c = image.getContext("2d"); c.scale(PAD_GRASS, PAD_GRASS); c.translate(w / 2, up);
    for (const [x, y, size, variant, seed] of look.tufts) drawDecoItem(c, { type: "tuft", x, y, s: size, variant, seed });
    look.grass = { image, w, h, up };
  }
  return look.grass;
}

// The pad's uneven outline as a path, scaled by k about its centre
function padPath(x, y, rim, k = 1) {
  const n = rim.length, mid = (j) => [x + (rim[j % n][0] + rim[(j + 1) % n][0]) / 2 * k, y + (rim[j % n][1] + rim[(j + 1) % n][1]) / 2 * k];
  ctx.beginPath(); ctx.moveTo(...mid(0));
  for (let j = 1; j <= n; j++) ctx.quadraticCurveTo(x + rim[j % n][0] * k, y + rim[j % n][1] * k, ...mid(j));
  ctx.closePath();
}

// An empty build spot: a weathered stone pad half-sunk in the grass, kept muted so it reads as
// scenery until the mouse is over it. Once a tower stands there, the pad is gone.
function drawSpot(s, i, occupied, hovered) {
  if (occupied) return;
  const { x, y } = s, R = SPOT_RADIUS, look = padLook(s, i);
  ctx.save();
  const ds = depthScale(y); ctx.translate(x, y); ctx.scale(ds, ds); ctx.translate(-x, -y);
  // Seen from the front and above: the pad is a foreshortened slab with a visible front edge
  ctx.translate(x, y); ctx.scale(1, SPOT_SQUASH); ctx.translate(-x, -y);
  ellipse(ctx, x + 2, y + 5.5, R * 1.08, R * 1.08, `rgba(${SHADOW_STYLE.color},0.22)`);   // a slab this low throws only a sliver of shadow, to its lower right: an oval as other shadows are (squashed with the pad)
  ctx.globalAlpha = 0.5; padPath(x, y + 3, look.rim, 1 + 1 / R); ctx.fillStyle = "#2e4a1c"; ctx.fill();
  ctx.globalAlpha = 1;
  padPath(x, y + 3, look.rim); ctx.fillStyle = "#6f7a62"; ctx.fill();   // the slab's front edge, showing below the top face
  const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.4, 2, x, y, R + 1);
  g.addColorStop(0, hovered ? "#d0cabf" : "#b0b2a0");                  // greener, duller stone when idle
  g.addColorStop(1, hovered ? "#a8a297" : "#8c9280");
  padPath(x, y, look.rim, 1 - 1 / R); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "rgba(70,75,60,0.45)"; ctx.lineWidth = 1; ctx.stroke();
  // Weathering: lighter and darker blotches, then pits with a lit lower lip
  for (const [bx, by, br, pale] of look.blotches) circle(ctx, x + bx, y + by, br, pale ? "rgba(226,222,206,0.16)" : "rgba(64,70,54,0.16)");
  for (const [px, py, pr] of look.pits) {
    circle(ctx, x + px, y + py + pr * 0.5, pr, "rgba(236,232,218,0.3)");
    circle(ctx, x + px, y + py, pr, "rgba(62,60,52,0.5)");
  }
  // Cracks, each pad's own
  ctx.strokeStyle = "rgba(62,58,50,0.5)"; ctx.lineCap = "round"; ctx.lineJoin = "round";
  look.cracks.forEach((pts, k) => {
    ctx.lineWidth = 0.8 + (k % 2) * 0.5;
    ctx.beginPath();
    pts.forEach(([px, py], j) => (j ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
    ctx.stroke();
  });
  // Grass growing against the slab
  const grass = padGrass(look);
  ctx.save(); ctx.translate(x, y); ctx.scale(1, 1 / SPOT_SQUASH); ctx.drawImage(grass.image, -grass.w / 2, -grass.up, grass.w, grass.h); ctx.restore();   // upright: only the slab is foreshortened
  // Small engraved plus; a soft gold ring only when hovered
  const m = R * 0.22;
  if (hovered) circle(ctx, x, y, R * 0.65, null, "#ffd54f", 1.3);
  line(ctx, x - m, y + 1, x + m, y + 1, "rgba(255,255,255,0.35)", 2);
  line(ctx, x, y - m + 1, x, y + m + 1, "rgba(255,255,255,0.35)", 2);
  line(ctx, x - m, y, x + m, y, hovered ? "#8d6e2a" : "rgba(80,85,70,0.8)", 2);
  line(ctx, x, y - m, x, y + m, hovered ? "#8d6e2a" : "rgba(80,85,70,0.8)", 2);
  // The old stones hold a little magic: every few seconds a glint of light sweeps across the pad,
  // and now and then a golden mote lifts off and fades into the air. Each pad keeps its own rhythm.
  const T = state.time + i * 1.37;
  const sweep = (T % 4.2) / 4.2;                                           // 0..1 across the stone, then a long rest
  if (sweep < 0.35) {
    const u = sweep / 0.35, sx = x - R + u * 2 * R;
    ctx.save(); padPath(x, y, look.rim, 1 - 1 / R); ctx.clip();
    ctx.globalAlpha *= Math.sin(u * Math.PI) * 0.55;
    const g2 = ctx.createLinearGradient(sx - 7, 0, sx + 7, 0);
    g2.addColorStop(0, "rgba(255,245,200,0)"); g2.addColorStop(0.5, "rgba(255,245,200,0.9)"); g2.addColorStop(1, "rgba(255,245,200,0)");
    ctx.fillStyle = g2; ctx.beginPath(); ctx.moveTo(sx - 12, y + R + 2); ctx.lineTo(sx + 2, y - R - 2); ctx.lineTo(sx + 16, y - R - 2); ctx.lineTo(sx + 2, y + R + 2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  for (let k = 0; k < 2; k++) {                                            // motes: rise about 14px over 2.4s, drifting a little
    const life = ((T * 0.42 + k * 0.5 + i * 0.21) % 1), a = Math.sin(life * Math.PI);
    if (life > 0.98) continue;
    const mx = x + Math.sin(i * 2.3 + k * 4.1) * R * 0.45 + Math.sin(T * 2 + k) * 1.5, my = y - life * 14 / SPOT_SQUASH;   // counter the squash so they rise straight up
    ctx.globalAlpha = a * 0.7; circle(ctx, mx, my, 1.1, "#ffe08a"); ctx.globalAlpha = a * 0.25; circle(ctx, mx, my, 2.6, "#ffd54f");
  }
  ctx.restore();
}

// A splash of blood, or of a burst spider's green ichor, soaking into the ground
function drawStain(b) {
  if (!seen(b.x, b.y, 50)) return;
  const fade = Math.min(1, b.life / 3, b.seep ? (b.maxLife - b.life) / b.seep : 1), [wet, dark] = b.ichor ? ICHOR : ["#8e1b1b", "#5a0f0f"];
  ctx.globalAlpha = 0.55 * fade;
  for (const d of b.drops) circle(ctx, b.x + d.x, b.y + d.y, d.r, wet);
  ctx.globalAlpha = 0.35 * fade;                                   // darker centres so the drops look wet
  for (const d of b.drops) circle(ctx, b.x + d.x, b.y + d.y, d.r * 0.55, dark);
  ctx.globalAlpha = 1;
}

const ARROW_SIZE = 0.5;    // an arrow in flight beside the art it was drawn for: about three quarters of an archer's bow
const STUCK_FADE = 0.2;    // seconds an arrow takes to fade out of the monster it stuck in
export function draw() {
  fitResolution();
  updateDrawBounds();
  beginLights();
  ctx.drawImage(background, 0, 0, W, H);
  // Arrows worn into the dirt at the map edges: soft filled wedges, no outlines. A gentle wave
  // runs along the three of them so each swells, brightens and nudges forward in turn.
  const wave = (k) => { const p = ((state.time * 0.55 - k * 0.22) % 1 + 1) % 1; return Math.pow(Math.sin(p * Math.PI), 3); };
  const chevron = (cx, cy, ax, ay, glow, seed = 0) => {
    const px = -ay, py = ax;
    // Wayside marker: pale stones set into the dirt roughly in an arrowhead, the way villagers mark a path. Each
    // marker is its own loose arrangement: three to six stones on each arm, unevenly spaced and of all sizes, a
    // touch off the line, the whole thing a little askew, and a stray pebble or two beside it. A stone always
    // sits at the point, so the way it points still reads. The wave brightens them.
    const j = (n) => Math.sin(seed * 12.9898 + n * 78.233) * 0.5;
    const rot = j(0) * 0.36, cs = Math.cos(rot), sn = Math.sin(rot);
    const SIZE = 0.82;                                                                             // of the marker as a whole, and of each stone in it
    const at = (a, b) => [cx + ((ax * cs - px * sn) * a + (px * cs + ax * sn) * b) * SIZE, cy + ((ay * cs - py * sn) * a + (py * cs + ay * sn) * b) * SIZE];
    const stones = [];
    for (const side of [1, -1]) {
      const n = 3 + (j(3 + side) > -0.1 ? 1 : 0) + (j(5 + side) > 0.2 ? 1 : 0) + (j(6 + side) > 0.4 ? 1 : 0), L = 15 + j(7 + side) * 6, spread = 13 + j(9 + side) * 4;
      for (let i = 1; i <= n; i++) {
        const t = (i + j(20 + i * 3 + side) * 0.55) / n, [x, y] = at(6 - t * L + j(30 + i + side * 7) * 3.2, side * t * spread + j(40 + i + side * 7) * 3.2);
        stones.push({ x, y, r: (1.9 + Math.abs(j(50 + i + side * 7)) * 3.1) * SIZE });
      }
    }
    const [tx, ty] = at(6.5 + j(60) * 2.4, j(61) * 2.6); stones.push({ x: tx, y: ty, r: (3.1 + Math.abs(j(62)) * 1.8) * SIZE });   // the stone at the point
    for (let k = 0; k < 2; k++) if (j(63 + k * 5) > -0.1) { const [sx, sy] = at(-10 + j(64 + k * 5) * 14, j(65 + k * 5) * 36); stones.push({ x: sx, y: sy, r: (1.4 + Math.abs(j(66 + k * 5)) * 1.5) * SIZE }); }   // stray pebbles
    for (const st of stones) {
      const squash = 0.7 + Math.abs(j(70 + st.x)) * 0.3, tilt = j(80 + st.y) * 1.2;
      ctx.fillStyle = "rgba(50,32,16,0.35)"; ctx.beginPath(); ctx.ellipse(st.x + 0.6, st.y + 1.1, st.r + 0.5, st.r * squash + 0.4, tilt, 0, Math.PI * 2); ctx.fill();   // the dent it sits in
      const g = ctx.createRadialGradient(st.x - st.r * 0.35, st.y - st.r * 0.4, 0.3, st.x, st.y, st.r);
      const lit = 0.15 + glow * 0.35, warm = j(90 + st.x) * 12;                                   // each stone its own slight tint
      g.addColorStop(0, `rgb(${Math.round(205 + lit * 50 + warm)},${Math.round(190 + lit * 50)},${Math.round(165 + lit * 45 - warm)})`);
      g.addColorStop(1, `rgb(${Math.round(140 + lit * 40 + warm)},${Math.round(125 + lit * 40)},${Math.round(105 + lit * 35 - warm)})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(st.x, st.y, st.r, st.r * squash, tilt, 0, Math.PI * 2); ctx.fill();
    }
  };
  for (const g of map.exits) for (let k = 0; k < 3; k++) {                 // beyond the gate, on the way out
    const glow = wave(k);
    const off = (g.out.y < 0 ? 84 : 36) + k * 24;                        // a gate on the top edge towers over the road behind it
    chevron(g.x + g.out.x * off, g.y + g.out.y * off, g.out.x, g.out.y, glow, g.x + g.y + k * 7);
  }
  for (const e of map.entries) for (let k = 0; k < 3; k++) {               // before the lair, on the way in
    const glow = wave(k);
    chevron(e.rx - e.inn.x * (34 + k * 24), e.ry - e.inn.y * (34 + k * 24), e.inn.x, e.inn.y, glow, e.rx + e.ry + k * 7);
  }

  drawSnowCover(ctx);                                        // settled snow lies on the ground
  drawWater();
  for (const tower of state.towers) drawBramblePatches(tower);
  // Fallen monsters lie on the road under everything else
  for (const c of state.corpses) if (seen(c.x, c.y, 90)) drawCorpse(c);
  for (const b of state.blood) if (b.ichor) drawStain(b);                                   // (a burst spider's ichor lies under the sac she drops, and under her young)
  for (const b of state.burstBodies) if (b.sac && seen(b.x, b.y, 60)) drawBroodSac(b);

  // Build spots: stone pads set into the grass
  map.spots.forEach((s, i) => drawSpot(s, i, state.towers.some((t) => t.spot === i), state.hover === i));

  // A ghost of the tower being considered in the build menu, with the range it would have
  if (state.preview && state.selected !== null && !state.towers.some((t) => t.spot === state.selected) && TOWERS[state.preview]) {
    const s = map.spots[state.selected], ghost = { spot: state.selected, type: state.preview, x: s.x, y: s.y, def: TOWERS[state.preview], level: 1, cd: 0, soldiers: [], angle: -Math.PI / 2, anim: 0, recoil: 0, shooter: 0 };
    const r = towerRange(ghost), pulse = 0.5 + 0.5 * Math.sin(state.time * 4);
    reachOval(ctx, s.x, s.y, r, "rgba(255,255,255,0.1)", `rgba(255,255,255,${0.45 + pulse * 0.25})`, 1.5);
    ctx.save(); ctx.globalAlpha = 0.45 + pulse * 0.1;
    const ds = depthScale(s.y); ctx.translate(s.x, s.y); ctx.scale(ds, ds); ctx.translate(-s.x, -s.y);
    drawTower(ghost);
    ctx.restore();
  }
  // Range preview for the selected tower, or for the barracks whose flag is being moved
  const focus = state.rallyFor || (state.selected !== null && state.towers.find((t) => t.spot === state.selected));
  if (focus) {
    const r = towerRange(focus);
    reachOval(ctx, focus.x, focus.y, r, "rgba(255,255,255,0.12)", "rgba(255,255,255,0.6)", 2);
    if (state.previewUpgrade && !state.rallyFor && focus.level < 4) {    // the reach it would gain: a dashed gold ring, with the gained band lightly filled
      const r2 = towerRange({ ...focus, level: focus.level + 1 }), pulse = 0.5 + 0.5 * Math.sin(state.time * 4);
      ctx.save();
      const wide = REACH_WIDE, deep = REACH_WIDE * SPOT_SQUASH;
      ctx.beginPath(); ctx.ellipse(focus.x, focus.y, r2 * wide, r2 * deep, 0, 0, Math.PI * 2); ctx.ellipse(focus.x, focus.y, r * wide, r * deep, 0, 0, Math.PI * 2, true);
      ctx.fillStyle = `rgba(255,213,79,${0.08 + pulse * 0.06})`; ctx.fill("evenodd");
      ctx.setLineDash([8, 6]); ctx.lineDashOffset = -state.time * 20;
      reachOval(ctx, focus.x, focus.y, r2, null, `rgba(255,213,79,${0.6 + pulse * 0.3})`, 2);
      ctx.restore();
    }
    if (focus.rally) drawRallyFlag(focus.rally, !!state.rallyFor);
  }

  // Droppings left by the animals, fading away
  for (const p of state.poops) {
    if (!seen(p.x, p.y, 40)) continue;
    const t = Math.min(1, (p.age || 0) / 0.35), fall = 1 - t;                  // drops in and settles with a tiny bounce
    const bounce = p.age > 0.35 && p.age < 0.6 ? Math.sin(((p.age - 0.35) / 0.25) * Math.PI) * 1.2 : 0;
    const sz = p.size * (0.6 + 0.4 * t);
    ctx.globalAlpha = Math.min(1, p.life / 6) * 0.9;
    for (let i = 0; i < p.n; i++) ellipse(ctx, p.x + Math.sin(p.seed + i * 2.1) * sz * 1.6, p.y + Math.cos(p.seed + i * 1.7) * sz * 0.8 - fall * fall * 7 - bounce, sz, sz * 0.7, "#4e342e", "#3e2723", 0.5);
    if (p.age > 0.4 && p.age < 2.4) {                                            // a few wavy whiffs rise and fade
      const a = (p.age - 0.4) / 2;
      ctx.globalAlpha = (1 - a) * 0.35; ctx.strokeStyle = "#9e9d8a"; ctx.lineWidth = 0.9; ctx.lineCap = "round";
      for (let i = -1; i <= 1; i++) {
        const x0 = p.x + i * 3 * p.size, y0 = p.y - 2 - a * 14;
        ctx.beginPath(); ctx.moveTo(x0, y0 + 6);
        ctx.quadraticCurveTo(x0 + 2, y0 + 3 + Math.sin(state.time * 6 + i) * 1.2, x0, y0);
        ctx.quadraticCurveTo(x0 - 2, y0 - 3 - Math.sin(state.time * 6 + i) * 1.2, x0, y0 - 6);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;

  // Napalm: patches of burning ground
  for (const f of state.fires) {
    if (!seen(f.x, f.y, f.r + 60)) continue;
    const k = Math.min(1, f.life / 0.8), T = state.time * 9 + f.seed;
    ctx.globalAlpha = 0.45 * k; reachOval(ctx, f.x, f.y + 2, f.r, "rgba(255,112,67,0.6)"); ctx.globalAlpha = 1;
    addLight(ctx, f.x, f.y, (f.r + 18) * k, "flame");                                         // burning ground
    for (let i = 0; i < 9; i++) {
      const a = f.seed + i * 0.7, rr = f.r * (0.2 + ((i * 0.37) % 0.75)), fx = f.x + Math.cos(a) * rr, fy = f.y + Math.sin(a) * rr * 0.5;
      const h = (6 + 4 * Math.sin(T + i * 1.3)) * k;
      ctx.globalAlpha = 0.9 * k;
      poly(ctx, [[fx - 3, fy], [fx + 3, fy], [fx + Math.sin(T * 1.4 + i) * 2, fy - h]], "#ff9800");
      poly(ctx, [[fx - 1.5, fy], [fx + 1.5, fy], [fx + Math.sin(T * 1.4 + i) * 1.5, fy - h * 0.6]], "#ffeb3b");
    }
    ctx.globalAlpha = 0.25 * k; circle(ctx, f.x + Math.sin(T * 0.3) * 4, f.y - 14 - (T % 8) * 1.5, 4 + (T % 8) * 0.5, "#9e9e9e"); ctx.globalAlpha = 1;
  }

  // Shots: drawn over the towers and monsters (called below), so one is seen from the moment it leaves the bow to where it sticks in its target
  const drawShots = () => { for (const s of state.shots) {
    if (s.kind === "moon") { drawMoonShot(s); continue; }
    if (!seen(s.x, s.y, 90, 240, 90)) continue;                // off screen, trail and glow included (a cannonball climbs to 150)
    const a = s.angle ?? Math.atan2(s.ty - s.y, s.tx - s.x);
    if (s.ballistic) {
      // Shadow on the ground shrinks as the ball climbs; the ball grows as it gets closer to the camera
      const k = s.z / 150;
      ctx.globalAlpha = 0.3 * (1 - k * 0.6);
      circle(ctx, s.x, s.y + 3, 5 * (1 - k * 0.5), "#000");
      ctx.globalAlpha = 1;
      const r = 5 * (1 + k * 0.6);
      circle(ctx, s.x, s.y - s.z, r, "#212121", "#000", 1);
      circle(ctx, s.x - r * 0.3, s.y - s.z - r * 0.3, r * 0.3, "#757575");
    } else if (s.fireball) {                                 // a roaring fireball with a flame trail
      s.trail.forEach((p, i) => {
        ctx.globalAlpha = ((i + 1) / s.trail.length) * 0.6;
        circle(ctx, p.x + (Math.random() - 0.5) * 3, p.y + (Math.random() - 0.5) * 3, 2 + i * 0.7, i % 2 ? "#ff9800" : "#ffeb3b");
      });
      ctx.globalAlpha = 1;
      const r = 6 + Math.min(6, s.fireball.splash * 0.12);
      const glow = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, r * 1.8);
      glow.addColorStop(0, "rgba(255,255,255,0.95)"); glow.addColorStop(0.35, "rgba(255,193,7,0.9)"); glow.addColorStop(0.7, "rgba(255,87,34,0.6)"); glow.addColorStop(1, "rgba(255,87,34,0)");
      circle(ctx, s.x, s.y, r * 1.8, glow);
      circle(ctx, s.x, s.y, r * 0.5, "#fff8e1");
      addLight(ctx, s.x, s.y, 26, "flame");                                                      // a fireball in flight
    } else if (s.def.type === "magic") {
      s.trail.forEach((p, i) => {                            // fading trail behind the bolt
        ctx.globalAlpha = ((i + 1) / s.trail.length) * 0.5;
        circle(ctx, p.x, p.y, 2 + i * 0.4, "#ce93d8");
      });
      ctx.globalAlpha = 1;
      const glow = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, 10);
      glow.addColorStop(0, "rgba(255,255,255,0.95)");
      glow.addColorStop(0.4, "rgba(206,147,216,0.8)");
      glow.addColorStop(1, "rgba(206,147,216,0)");
      circle(ctx, s.x, s.y, 10, glow);
      circle(ctx, s.x, s.y, 3, "#f3e5f5");
      addLight(ctx, s.x, s.y, 16, "magic");
    } else {
      // Arrow: tilted along its flight, and small beside the bow that shot it (ARROW_SIZE).
      // One that has struck stays in its target a moment: only its tail end shows, the rest is in the wound, and it fades out at the last.
      const y = s.y - s.z, cx = Math.cos(a) * ARROW_SIZE, cy = Math.sin(a) * ARROW_SIZE, stuck = s.stuck;
      if (stuck) ctx.globalAlpha = Math.min(1, stuck.life / STUCK_FADE);
      else { ctx.globalAlpha = 0.25; circle(ctx, s.x, s.y + 2, 1, "#000"); ctx.globalAlpha = 1; }
      if (s.poison && !stuck) {                              // venom: the fire arrow's green twin, a glow at the tip and a trail of fading puffs
        s.trail.forEach((p, i) => {
          ctx.globalAlpha = ((i + 1) / s.trail.length) * 0.6;
          circle(ctx, p.x, p.y - 0.6, 0.9 + i * 0.35, i % 2 ? "#7cb342" : "#c5e86c");
        });
        ctx.globalAlpha = 1;
        const tipX = s.x + cx * 8, tipY = y + cy * 8;
        const glow = ctx.createRadialGradient(tipX, tipY, 0.5, tipX, tipY, 5.5);
        glow.addColorStop(0, "rgba(212,240,138,0.9)"); glow.addColorStop(0.5, "rgba(124,179,66,0.6)"); glow.addColorStop(1, "rgba(124,179,66,0)");
        circle(ctx, tipX, tipY, 5.5, glow);
        addLight(ctx, tipX, tipY, 10, "green");
      }
      if (s.frost && !stuck) {                               // icy tip with a sparkling frost trail
        s.trail.forEach((p, i) => {
          ctx.globalAlpha = ((i + 1) / s.trail.length) * 0.5;
          circle(ctx, p.x + (Math.random() - 0.5) * 2, p.y + (Math.random() - 0.5) * 2, 0.6 + i * 0.2, i % 2 ? "#e0f7fa" : "#80deea");
        });
        ctx.globalAlpha = 1;
        const tipX = s.x + cx * 8, tipY = y + cy * 8;
        const glow = ctx.createRadialGradient(tipX, tipY, 0.5, tipX, tipY, 5);
        glow.addColorStop(0, "rgba(255,255,255,0.95)"); glow.addColorStop(0.5, "rgba(128,222,234,0.6)"); glow.addColorStop(1, "rgba(128,222,234,0)");
        circle(ctx, tipX, tipY, 5, glow);
        addLight(ctx, tipX, tipY, 10, "arc");
      }
      if (s.fire && !stuck) {                                // burning tip with a flickering flame trail
        s.trail.forEach((p, i) => {
          ctx.globalAlpha = ((i + 1) / s.trail.length) * 0.6;
          circle(ctx, p.x + (Math.random() - 0.5) * 1.4, p.y - 0.6 + (Math.random() - 0.5) * 1.4, 0.9 + i * 0.35, i % 2 ? "#ff9800" : "#ffeb3b");
        });
        ctx.globalAlpha = 1;
        const glow = ctx.createRadialGradient(s.x + cx * 8, y + cy * 8, 0.5, s.x + cx * 8, y + cy * 8, 5.5);
        glow.addColorStop(0, "rgba(255,235,59,0.9)"); glow.addColorStop(0.5, "rgba(255,152,0,0.6)"); glow.addColorStop(1, "rgba(255,152,0,0)");
        circle(ctx, s.x + cx * 8, y + cy * 8, 5.5, glow);
        addLight(ctx, s.x + cx * 8, y + cy * 8, 12, "flame");
      }
      // A thin ash shaft with a dark nock, two low feathers bound on at the tail (dyed in its tower's roof colour; natural goose otherwise) and a narrow iron point
      const at = (p, q) => [s.x + cx * p - cy * q, y + cy * p + cx * q];
      const [vane, under] = s.tower?.looks && s.tower.type === "archer" ? roofColours(s.tower) : ["#e8e2d0", "#cfc8b2"];
      line(ctx, ...at(-9.6, 0), ...at(stuck ? 0 : 8, 0), "#c9a57c", 0.8);
      poly(ctx, [at(-9.2, -0.4), at(-8.4, -2.3), at(-5.2, -2.3), at(-4.2, -0.4)], vane);
      poly(ctx, [at(-9.2, 0.4), at(-8.4, 2.3), at(-5.2, 2.3), at(-4.2, 0.4)], under);
      line(ctx, ...at(-10, 0), ...at(-9.2, 0), "#5a4332", 0.9);
      if (!stuck) { line(ctx, ...at(7, 0), ...at(8.2, 0), "#3f4245", 1); poly(ctx, [at(8, -1), at(9.8, 0), at(8, 1)], "#4a4d50"); }
      ctx.globalAlpha = 1;
    }
  } };

  // Towers, soldiers, monsters and animals, sorted so things lower on screen are drawn in front.
  // A tower's "feet" are the bottom of its stone pad, so monsters walking above it go behind it.
  // Everything standing on the ground is scaled about its feet by depthScale (buildings excepted)
  actors.length = 0;
  for (const t of state.towers) addActor(t, t.x, t.y, t.y + 12, drawTowerWithLevel, 130, 210, 80);
  for (const r of state.ruins) addActor(r, r.x, r.y, r.y + 12, drawRuin, 130, 210, 80);
  for (const t of state.towers) for (const s of t.soldiers) if (s.hp > 0) addActor(s, s.x, s.y, s.y + 9, drawSoldier, 70, 100, 50);   // sorted by where their feet stand, not their middles
  for (const e of state.enemies) addActor(e, e.x, e.y, e.y, drawEnemy, 110, 170, 70);
  for (const c of state.critters) addActor(c, c.x, c.y, c.y, drawCritter, 70, 100, 50);
  for (const b of state.butterflies) addActor(b, b.x, b.y, b.y + 1, drawButterfly, 50, 80, 40);   // sorted by the ground they fly over, so a nearer tree, tower or home covers them
  for (const h of state.legends) {
    const x = h.hp > 0 ? h.x : h.spawn.x, y = h.hp > 0 ? h.y : h.spawn.y;
    addActor(h, x, y, y + 12, drawLegend);
  }
  if (state.dog && state.dog.hp > 0) addActor(state.dog, state.dog.x, state.dog.y, state.dog.y + (state.dog.def.kind === "bear" ? 10 : 8), drawDog);
  for (const h of state.legends) drawOrderMark(h);              // on the ground, under everyone
  actors.sort(byDepth);
  // Merge fixed scenery with moving units. Scenery wins equal depths, matching the original stable sort.
  let sceneryIndex = 0;
  for (const actor of actors) {
    while (sceneryIndex < sceneryActors.length && sceneryActors[sceneryIndex].y <= actor.y) drawScenery(sceneryActors[sceneryIndex++]);
    drawActor(actor);
  }
  while (sceneryIndex < sceneryActors.length) drawScenery(sceneryActors[sceneryIndex++]);
  for (const tower of state.towers) drawArcherAir(tower);
  drawShots();
  ctx.globalAlpha = 1;
  // Living details on the structures, drawn over them: lantern glows, torches, banners, the temple's glint, the fountain
  // Lairs: the skulls' eyes glow and green mist seeps out of the entrance
  map.entries.forEach((e, i) => {
    const T = state.time + i * 1.7;
    for (let k = 0; k < 5; k++) {
      const p = (T * 0.25 + k / 5) % 1, spread = Math.sin(T * 0.7 + k * 2.3) * 22;
      const mx = e.rx + e.inn.x * p * 70 - e.inn.y * spread, my = e.ry + e.inn.y * p * 70 + e.inn.x * spread - p * 6;
      ctx.globalAlpha = 0.22 * (1 - p) * (0.6 + 0.4 * Math.sin(T * 2 + k));
      circle(ctx, mx, my, 10 + p * 16, "#8bc34a");
    }
    ctx.globalAlpha = 1;
    addLight(ctx, e.rx + e.inn.x * 20, e.ry + e.inn.y * 20, 26, "green");                   // the mist itself glows faintly
  });
  // Bridges: a few rail-post tips glow faintly at night, each with its own slow flicker
  const night = state.weather && state.weather.type === "night" ? state.weather.intensity : 0;
  if (night > 0) for (const br of map.bridges) for (const l of br.lamps || []) {
    const f = 0.75 + 0.25 * Math.sin(state.time * 2.3 + l.ph) * Math.sin(state.time * 0.9 + l.ph * 2);
    ctx.globalAlpha = 0.22 * night * f; circle(ctx, l.x, l.y, 5, "rgba(255,190,110,0.7)");
    ctx.globalAlpha = 0.75 * night * f; circle(ctx, l.x, l.y, 1.3, "#ffe2a8");
    ctx.globalAlpha = 1; addLight(ctx, l.x, l.y, 13 * (0.6 + 0.4 * night * f), "lantern");
  }
  // Exit gates: torches burn on the pillars and a chain with the castle's banner hangs across the road
  map.exits.forEach((g, i) => {
    const [a, b] = gatePillars(g), T = state.time * 9 + i, da = depthScale(a.y), db = depthScale(b.y), dm = (da + db) / 2;   // each post is drawn at its own depth's size, and what it carries with it
    const about = (p, fn) => { const k = depthScale(p.y); ctx.save(); ctx.translate(p.x, p.y); ctx.scale(k, k); ctx.translate(-p.x, -p.y); fn(); ctx.restore(); };
    if (g.style === 2) {                                                    // Moorish gate: the gold tips of the domes catch the sun
      const tw = 0.5 + 0.5 * Math.sin(state.time * 2.2 + i + 2);
      const tips = [{ x: a.x + 2 * SLANT * da, y: a.y - (41 + MOORISH_POST * 2.25) * da }, { x: b.x + 2 * SLANT * db, y: b.y - (41 + MOORISH_POST * 2.25) * db }];   // each dome stands on the middle of its cap, a little right of and above the post's face
      tips.push(Math.abs(a.y - b.y) < 1 ? { x: (a.x + b.x) / 2 + 1.25 * SLANT, y: a.y - (36 + 22 + 1.25 + 6 * 2.25) * da } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - (39 + 19 + 6 * 2.25) * dm });   // and the one on the arch's crown, whichever way it runs
      for (const f of tips) { ctx.globalAlpha = 0.12 + tw * 0.18; circle(ctx, f.x, f.y, 4 + tw * 3, "rgba(255,225,130,0.7)"); ctx.globalAlpha = 0.3 + tw * 0.5; circle(ctx, f.x - 0.4, f.y - 0.4, 0.8, "#fffbe6"); ctx.globalAlpha = 1; addLight(ctx, f.x, f.y, 9, "gold"); }
      for (const p of [a, b]) addLight(ctx, p.x, p.y - 17 * depthScale(p.y), 9, "lantern");   // the little arched windows
      return;
    }
    if (g.style === 1) {                                                    // paifang: red lanterns swing from the posts with a warm glow
      // The gold finials on the roofs catch the sun with a soft pulsing glow
      const tw = 0.5 + 0.5 * Math.sin(state.time * 2.2 + i + 1);
      const finials = [Math.abs(a.y - b.y) < 1 ? { x: (a.x + b.x) / 2, y: a.y - 66 * da } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 58.6 * dm }];   // one finial, in the middle of the roof whichever way it runs
      for (const f of finials) { ctx.globalAlpha = 0.12 + tw * 0.18; circle(ctx, f.x, f.y, 4 + tw * 3, "rgba(255,225,130,0.7)"); ctx.globalAlpha = 0.3 + tw * 0.5; circle(ctx, f.x - 0.5, f.y - 0.5, 0.9, "#fffbe6"); ctx.globalAlpha = 1; addLight(ctx, f.x, f.y, 9, "gold"); }
      // One lantern on each post. Under the long roof both hang the same way: under the roof, on the side of the post away from the screen's edge.
      // The far post stands behind the roof, so the roof cuts across its lantern as it does the post
      const level = Math.abs(a.y - b.y) < 1, near = a.y > b.y ? a : b, far = near === a ? b : a, inward = g.out.x < 0 ? 1 : -1;
      // (hx, hy: where its string is tied, out from the post and up; out: how far the lantern hangs out from there; drop: how long the string is.
      // Under the long roof the string comes straight down from the roof's underside)
      for (const [p, side, hx, hy, out, drop, swing] of level ? [[a, 1, 5, 42, 2, 6, 2.5], [b, 1, 5, 42, 2, 6, 2.5]] : [[far, inward, 8, 46, 0, 19, 1.2], [near, inward, 8, 46, 0, 19, 1.2]]) {
        const sway = Math.sin(state.time * 1.6 + p.x + side) * swing, lx = p.x + side * (hx + out) + sway, ly = p.y - hy + drop, k = depthScale(p.y);
        addLight(ctx, p.x + (side * (hx + out) + sway) * k, p.y - (hy - drop) * k, 30 * k, "lantern");
        const behind = !level;   // the string is tied up under the roof, so the roof hides its top (and, at the far post, part of the lantern)
        if (behind) { ctx.save(); ctx.beginPath(); ctx.rect(p.x - 80, p.y - 120, 160, 160); const o = paifangRoofOutline(g); ctx.moveTo(...o[0]); for (const q of o.slice(1)) ctx.lineTo(...q); ctx.closePath(); ctx.clip("evenodd"); }
        about(p, () => {
        line(ctx, p.x + side * hx, p.y - hy, lx, ly - 6, "#5d0000", 1);
        ctx.globalAlpha = 0.3; circle(ctx, lx, ly, 13, "rgba(255,120,60,0.6)"); ctx.globalAlpha = 1;
        ellipse(ctx, lx, ly, 4, 5.5, "#c84a3f", "#7a2420", 0.8);
        line(ctx, lx - 3, ly - 2, lx + 3, ly - 2, "rgba(255,255,255,0.25)", 1); line(ctx, lx - 3, ly + 2, lx + 3, ly + 2, "rgba(0,0,0,0.25)", 1);
        rect(ctx, lx - 2, ly - 7, 4, 1.6, "#ffd54f"); rect(ctx, lx - 2, ly + 5.4, 4, 1.6, "#ffd54f");
        line(ctx, lx, ly + 7, lx + sway * 0.3, ly + 12, "#ffd54f", 1);      // tassel
        });
        if (behind) ctx.restore();
      }
      return;
    }
    const style = CASTLE_STYLES[(map.castles[i] || map.castles[0]).style];
    // The banner hangs from the rope: its top edge runs along the rope and the cloth drops straight down from it, so it turns with the gate.
    const up = STONE_GATE_TOP - 34, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - (40 + up) * dm, flip = b.x < a.x ? -1 : 1, dx = Math.max((b.x - a.x) * flip, Math.abs(b.y - a.y) * POST_SLANT), dy = (b.y - a.y) * flip, len = Math.hypot(dx, dy) || 1, ux = dx / len * 5.2 * dm, uy = dy / len * 5.2 * dm;   // (never quite edge-on: across a level road it leans as the posts do, and no less where a bend holds a post back)
    const sw = Math.sin(state.time * 4) * 1.5, sw2 = Math.sin(state.time * 5) * 2, drop = 8.7 * dm, tip = 13 * dm;
    poly(ctx, [[mx - ux, my - uy], [mx + ux, my + uy], [mx + ux * 0.86, my + uy + drop + sw], [mx, my + tip + sw2], [mx - ux * 0.86, my - uy + drop + sw]], style.banner, "rgba(0,0,0,0.3)", 0.8);
    ctx.strokeStyle = "#4e342e"; ctx.lineWidth = 2 * dm; ctx.beginPath(); ctx.moveTo(a.x, a.y - (44 + up) * da); ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - (36 + up) * dm, b.x, b.y - (44 + up) * db); ctx.stroke();   // the rope, over the banner's top edge
    for (const p of [a, b]) {
      const fl = Math.sin(T + p.x) * 1.5, fl2 = Math.sin(T * 1.7 + p.y) * 1.2, k = depthScale(p.y);
      about(p, () => {
      poly(ctx, [[p.x - 3, p.y - 46 - up], [p.x + 3, p.y - 46 - up], [p.x + fl, p.y - 56 - up - fl2]], "#ff9800");
      poly(ctx, [[p.x - 1.5, p.y - 46 - up], [p.x + 1.5, p.y - 46 - up], [p.x + fl * 0.6, p.y - 52 - up - fl2]], "#ffeb3b");
      ctx.globalAlpha = 0.25; circle(ctx, p.x, p.y - 50 - up, 14, "rgba(255,180,60,0.6)"); ctx.globalAlpha = 1;
      });
      addLight(ctx, p.x + fl * 0.5 * k, p.y - (51 + up) * k, 36 * k, "flame");
    }
  });
  map.castles.forEach((k, i) => {
    if (k.style === 2) {                                                    // the temple flies no flag: lanterns sway gently by the doors
      // The gold finial catches the sun: a soft glow and a four-point glint that pulses
      const fx = k.x, fy = k.y - 107 * k.scale, tw = 0.5 + 0.5 * Math.sin(state.time * 2.2 + i);
      ctx.globalAlpha = 0.12 + tw * 0.18; circle(ctx, fx, fy, (5 + tw * 3) * k.scale, "rgba(255,225,130,0.7)"); ctx.globalAlpha = 1;
      const r = (2 + tw * 3.5) * k.scale;
      ctx.strokeStyle = `rgba(255,250,220,${0.25 + tw * 0.45})`; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(fx - r, fy); ctx.lineTo(fx + r, fy); ctx.moveTo(fx, fy - r); ctx.lineTo(fx, fy + r); ctx.stroke();
      addLight(ctx, fx, fy, 12 * k.scale, "gold");
      for (const [side, ox, oy, drop] of [[-1, -43, -26.5, 6.5], [1, 43, -26.5, 6.5], [0, -20, -20.4, 11]]) {   // one at each side of the lower eave, and one at its front, which is turned to the left (PAGODA_TURN in background.js)
        const sway = Math.sin(state.time * 1.4 + i + side) * 1 * k.scale, lx = k.x + ox * k.scale + sway, ly = k.y + oy * k.scale;
        line(ctx, k.x + ox * k.scale, ly - drop * k.scale, lx, ly - 3.6 * k.scale, "rgba(90,26,22,0.3)", 0.5);   // a barely-there string, from the eave
        ctx.globalAlpha = 0.28; circle(ctx, lx, ly, 8 * k.scale, "rgba(255,120,60,0.6)"); ctx.globalAlpha = 1;
        addLight(ctx, lx, ly, 24 * k.scale, "lantern");
        ellipse(ctx, lx, ly, 2.3 * k.scale, 3 * k.scale, "#c84a3f", "#7a2420", 0.7);
        rect(ctx, lx - 1.15 * k.scale, ly - 3.9 * k.scale, 2.3 * k.scale, 0.9, "#e9c55a"); rect(ctx, lx - 1.15 * k.scale, ly + 3 * k.scale, 2.3 * k.scale, 0.9, "#e9c55a");
      }
      return;
    }
    if (k.style === 1) {                                                    // the palace flies no flag: the crescent glints and the fountain plays
      const sc = k.scale, tw = 0.5 + 0.35 * Math.sin(state.time * 1.7 + i + 3) + 0.15 * Math.sin(state.time * 5.3 + i);   // a slow swell with a quick shimmer over it
      const cx = k.x + PALACE_BACK * SLANT * sc, cy = k.y - (60 + PALACE_BACK + 20 * 2.25 + 4) * sc;
      // The gold crescent catches the sun: a halo that swells and fades, a four-point flare at its brightest, and a spark running along its curve
      const reach = (7 + tw * 4.5) * sc, halo = ctx.createRadialGradient(cx, cy, 1, cx, cy, reach);
      halo.addColorStop(0, "rgba(255,245,200,0.3)"); halo.addColorStop(0.35, "rgba(255,220,120,0.2)"); halo.addColorStop(1, "rgba(255,200,90,0)");
      ctx.globalAlpha = 0.5 + tw * 0.5; circle(ctx, cx, cy, reach, halo);
      const flare = Math.max(0, tw - 0.7) / 0.3, ray = (2.5 + flare * 4.5) * sc;
      if (flare > 0) { ctx.globalAlpha = flare * 0.8; line(ctx, cx - ray, cy, cx + ray, cy, "#fff6d0", 0.5); line(ctx, cx, cy - ray, cx, cy + ray, "#fff6d0", 0.5); }
      const run = (state.time * 0.3 + i * 0.37) % 1, a = Math.PI * (0.25 + 1.5 * run);   // the spark's place along the crescent, end to end
      ctx.globalAlpha = Math.sin(run * Math.PI); circle(ctx, cx + Math.cos(a) * 3 * sc, cy + Math.sin(a) * 3 * sc, 0.9, "#fffbe6"); ctx.globalAlpha = 1;
      addLight(ctx, cx, cy, 22 * sc, "gold");
      for (const tx of [k.x - 40 * sc, k.x + 40 * sc]) addLight(ctx, tx, k.y - 66.5 * sc, 11 * sc, "lantern");   // minaret windows
      [-1, 1].forEach((side, n) => {                                        // the gold tip of each minaret's dome catches the sun, the two out of step
        const gx = k.x + (side * 40 + 2 * SLANT) * sc, gy = k.y - 98 * sc, gw = 0.5 + 0.5 * Math.sin(state.time * 2.2 + i + n * 2.1);
        ctx.globalAlpha = 0.08 + gw * 0.14; circle(ctx, gx, gy, (3 + gw * 2.2) * sc, "rgba(255,225,130,0.7)");
        ctx.globalAlpha = 0.3 + gw * 0.5; circle(ctx, gx - 0.5 * sc, gy - 0.5 * sc, 0.8, "#fffbe6"); ctx.globalAlpha = 1;
        addLight(ctx, gx, gy, 8 * sc, "gold");
      });
      const fx = k.x + FOUNTAIN_DX * sc, fy = k.y + 17 * sc;
      for (let j = 0; j < 6; j++) {                                         // water droplets arcing out of the spout
        const p = (state.time * 0.9 + j / 6) % 1, side = j % 2 ? 1 : -1, dx = side * p * 7 * sc, dy = -(Math.sin(p * Math.PI) * 10 + 2) * sc;
        ctx.globalAlpha = 0.85 * (1 - p * 0.6); circle(ctx, fx + dx, fy - 1 * sc + dy, 1 * sc, "#e3f2fd");
      }
      for (let j = 0; j < 2; j++) { const p = (state.time * 0.6 + j / 2) % 1; ctx.globalAlpha = (1 - p) * 0.5; ctx.strokeStyle = "#e3f2fd"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(fx, fy, (2 + p * 6) * sc, (1 + p * 2.8) * sc, 0, 0, Math.PI * 2); ctx.stroke(); }   // ripples
      ctx.globalAlpha = 1;
      return;
    }
    const sc = k.scale;
    flag(k.x + (k.style ? 0 : (1.15 + KEEP_BACK * SLANT) * sc), k.y - (k.style ? 98 : 103 + KEEP_BACK) * sc, (k.style ? 22 : 21.5) * sc,   /* the stone tower's pole is rooted in the middle of its walk, behind the near row of merlons: that foot is part of the castle's picture, and this carries it on up from the merlons' tops */ CASTLE_STYLES[k.style].banner, 1 + i);
    for (const side of [-1, 1]) flag(k.x + side * 40 * sc, k.y - 106 * sc, 12 * sc, CASTLE_STYLES[k.style].banner, 1 + i + side * 1.7, 0.7);   // a smaller pennant on each corner tower
    addLight(ctx, k.x, k.y - 46.5 * sc, 16 * sc, "lantern");                                                 // keep window
    addLight(ctx, k.x - 33.5 * sc, k.y - 17 * sc, 14 * sc, "lantern"); addLight(ctx, k.x + 33.5 * sc, k.y - 17 * sc, 14 * sc, "lantern");   // wall windows
  });

  // Scorch marks from cannonballs slowly fade away
  for (const sc of state.scorches) {
    if (!seen(sc.x, sc.y, sc.r + 4)) continue;
    ctx.globalAlpha = 0.45 * (sc.life / sc.maxLife);
    circle(ctx, sc.x, sc.y, sc.r, "#2b1d14");
    circle(ctx, sc.x, sc.y, sc.r * 0.55, "#140c08");
    ctx.globalAlpha = 1;
  }

  // Blood splashes soak into the ground
  for (const b of state.blood) if (!b.ichor) drawStain(b);

  drawEagle();                                               // airborne, so always on top

  // Chain lightning from the spires: jagged white bolts with a blue glow, gone in a flash
  for (const b of state.bolts) {
    if (b.kind === "spear") {                                                              // a heavy ballista bolt: a thick dark streak with a bright head that fades fast
      const q = 1 - b.life / b.maxLife, p = 1 - 0.3 * q - 0.7 * q * q, [a, c] = b.pts, dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy) || 1, raw = q * 1.7, head = Math.min(1, raw);   // p: fading from the moment it is shot, faster toward the end
      const hx = a.x + dx * head, hy = a.y + dy * head, tail = Math.min(1, Math.max(0, raw - 0.3)), tx = a.x + dx * tail, ty = a.y + dy * tail;   // the whole bolt travels the line, tail following the head
      ctx.lineCap = "round";
      ctx.globalAlpha = p * 0.35; ctx.strokeStyle = "#fff3d0"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = p; ctx.strokeStyle = "#4e342e"; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = p; ctx.strokeStyle = "#eceff1"; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(hx - dx / len * 6, hy - dy / len * 6); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }
    const p = b.life / b.maxLife, jit = Math.floor(state.time * 40);
    for (let i = 0; i < b.pts.length - 1; i++) {
      const a = b.pts[i], c = b.pts[i + 1], segs = 6, pts = [[a.x, a.y]];
      for (let k = 1; k < segs; k++) {
        const f = k / segs, nx = -(c.y - a.y), ny = c.x - a.x, len = Math.hypot(nx, ny) || 1;
        const off = Math.sin(b.seed * 13 + jit * 7 + k * 5 + i * 3) * 7;
        pts.push([a.x + (c.x - a.x) * f + (nx / len) * off, a.y + (c.y - a.y) * f + (ny / len) * off]);
      }
      pts.push([c.x, c.y]);
      ctx.globalAlpha = p * 0.6; ctx.strokeStyle = "#4fc3f7"; ctx.lineWidth = 6; ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.beginPath(); pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke();
      ctx.globalAlpha = p; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.8;
      ctx.beginPath(); pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke();
      for (const [px, py] of [pts[0], pts[3], pts[6]]) addLight(ctx, px, py, 26 * p, "arc");   // the bolt lights the ground along its path
    }
    ctx.globalAlpha = 1;
  }

  // Bursts (explosions, hits, deaths)
  for (const b of state.burstBodies) if (seen(b.x, b.y, 60)) drawBurstBody(b);
  for (const b of state.bursts) {
    const p = 1 - b.life / b.maxLife;
    ctx.globalAlpha = 1 - p;
    (b.ground ? reachOval : circle)(ctx, b.x, b.y, b.maxR * (0.3 + 0.7 * p), null, b.color, 3);
    ctx.globalAlpha = 1;
  }

  // Smoke
  for (const p of state.smoke) {
    if (p.wait > 0) continue;                                   // not yet kicked up
    ctx.globalAlpha = 0.5 * (p.life / p.maxLife);
    circle(ctx, p.x, p.y, p.r, p.color || "#9e9e9e");
    ctx.globalAlpha = 1;
  }

  // Floating text
  for (const f of state.floaters) {
    ctx.globalAlpha = Math.min(f.life, 1);
    ctx.fillStyle = f.color;
    ctx.font = `bold ${f.size}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }

  drawWeather(ctx);                                          // rain or snow falls over everything
}
