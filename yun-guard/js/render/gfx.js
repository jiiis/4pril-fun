// The main canvas plus tiny shape helpers used by all the drawing code.
// Every helper takes the context first so the same code can draw to the
// offscreen background canvas too.

export const canvas = globalThis.document?.getElementById("c") ?? null;
export let ctx = canvas?.getContext("2d") ?? null;
// Background drawing uses the same helpers in the page and in its worker.
export function createCanvas(w = 300, h = 150) {
  if (!globalThis.document) return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  return c;
}
// Temporarily point every drawing helper at another context (used to draw a creature into a small
// scratch canvas so it can be tinted cheaply). Importers see the change because module bindings are live.
export function withCtx(c, fn) { const prev = ctx; ctx = c; try { fn(); } finally { ctx = prev; } }

export function rect(c, x, y, w, h, fill, stroke, lw = 2) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.strokeRect(x, y, w, h); }
}

export function circle(c, x, y, r, fill, stroke, lw = 1.5) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}

export function ellipse(c, x, y, rx, ry, fill, stroke, lw = 1.5) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}

export function poly(c, pts, fill, stroke, lw = 2) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.lineJoin = "round"; c.stroke(); }
}

export function line(c, x1, y1, x2, y2, color, lw = 2) {
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

// Shared shadow styling for units, scenery, buildings and flying companions.
// Two soft-edged tones: a darker core under the object, inside a lighter ring that leans to the lower right, away from the sun.
export const SHADOW_STYLE = {
  scale: 1.15,
  ring: [[0, "rgba(12,30,6,0.2)"], [0.92, "rgba(12,30,6,0.2)"], [1, "rgba(12,30,6,0)"]],
  core: [[0, "rgba(12,30,6,0.18)"], [0.82, "rgba(12,30,6,0.18)"], [1, "rgba(12,30,6,0)"]],
};
// Cache unit radial gradients per canvas, then scale them into place.
const unitGrads = new WeakMap();
function unitGradient(c, key, stops) {
  let m = unitGrads.get(c); if (!m) { m = {}; unitGrads.set(c, m); }
  if (!m[key]) { const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); for (const [t, col] of stops) g.addColorStop(t, col); m[key] = g; }
  return m[key];
}
function softBlob(c, x, y, rx, ry, key, stops) {
  c.save(); c.translate(x, y); c.scale(rx, ry);
  c.fillStyle = unitGradient(c, key, stops);
  c.beginPath(); c.arc(0, 0, 1, 0, Math.PI * 2); c.fill();
  c.restore();
}
function twoTone(c, x, y, rx, ry, reach = 0) {             // reach: taller things throw a slightly larger shadow
  const a = rx * 0.88 + reach * 0.08, b = ry * 0.88 + reach * 0.02;
  const cx = x + a * 0.26 + reach * 0.04, cy = y + b * 0.12;   // the core sits a touch to the lower right of the object
  // The ring is the core enlarged and nudged further the same way; its solid part still contains the core.
  softBlob(c, cx + a * 0.4, cy + b * 0.42, a * 1.78, b * 1.8, "ring", SHADOW_STYLE.ring);
  softBlob(c, cx, cy, a, b, "core", SHADOW_STYLE.core);
}
export function shadow(c, x, y, rx, ry = rx * 0.4, h = 0) {   // h: how tall the thing is, which enlarges the shadow a little
  const k = SHADOW_STYLE.scale;
  twoTone(c, x, y, rx * k, ry * k, h * k);
}

// Flying things touch nothing, so they throw only the ring tone, with no core.
export function airShadow(c, x, y, rx, ry = rx * 0.4) {
  const k = SHADOW_STYLE.scale;
  softBlob(c, x, y, rx * 1.4 * k, ry * 1.4 * k, "ring", SHADOW_STYLE.ring);
}

// A compact ground patch follows the torso of four-legged bodies.
export function bodyShadow(c, x, y, rx, ry) {
  const k = SHADOW_STYLE.scale;
  twoTone(c, x, y, rx * 1.1 * k, ry * 0.7 * k);
}
