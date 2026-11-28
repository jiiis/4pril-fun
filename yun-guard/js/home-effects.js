// Home screen flourishes: hovering a legend's card plays that legend's own effect across the screen, behind the cards.
// So far: snow for Hán and embers for Candice. Each effect is a set of particles with its own spawn, step and draw.
// These are for a mouse or trackpad only: no legend's effect ever plays on a touch device or from a touch.
import { isPerformanceOption } from "./power.js";

const FADE = 0.45;                 // seconds for an effect to fade in or out
const MAX_RES = 1.5;               // pixel density cap: these are soft shapes, and it keeps the layer cheap

const snow = {
  count: 90,
  spawn(w, h, anywhere) {
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : -6, r: 1 + Math.random() * 1.8, fall: 28 + Math.random() * 46, sway: Math.random() * 6.3, drift: 6 + Math.random() * 12, alpha: 0.45 + Math.random() * 0.45 };
  },
  step(p, dt, time, w, h) {
    p.y += p.fall * dt; p.x += Math.sin(time * 1.3 + p.sway) * p.drift * dt;
    return p.y < h + 6;                                                      // false once it has left the screen
  },
  draw(c, p, strength) {
    c.fillStyle = "#eef6ff"; c.globalAlpha = p.alpha * strength;
    c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
  },
};
// Sparks drifting up from below the screen, flickering and dying away as they climb.
const EMBER_COLORS = ["#ff5722", "#ff7043", "#ffa726", "#ffcc80"];
const embers = {
  count: 70,
  spawn(w, h, anywhere) {
    return { x: Math.random() * w, y: anywhere ? h * (0.25 + Math.random() * 0.75) : h + 6, r: 0.9 + Math.random() * 1.7, rise: 26 + Math.random() * 52, sway: Math.random() * 6.3, drift: 10 + Math.random() * 18,
      flicker: 5 + Math.random() * 6, reach: h * (0.45 + Math.random() * 0.5), color: EMBER_COLORS[Math.floor(Math.random() * EMBER_COLORS.length)], alpha: 0 };
  },
  step(p, dt, time, w, h) {
    p.y -= p.rise * dt; p.x += Math.sin(time * 0.9 + p.sway) * p.drift * dt;
    const climbed = (h - p.y) / p.reach;                                      // 0 at the bottom edge, 1 where this spark burns out
    p.alpha = Math.max(0, 1 - climbed) * (0.65 + 0.35 * Math.sin(time * p.flicker + p.sway));
    return climbed < 1;
  },
  draw(c, p, strength) {
    c.fillStyle = p.color;
    c.globalAlpha = p.alpha * strength * 0.22; c.beginPath(); c.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2); c.fill();   // its glow
    c.globalAlpha = p.alpha * strength; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
  },
};
const EFFECTS = { meilin: snow, ember: embers };  // by legend

export function initHomeEffects(home) {
  if (!window.matchMedia("(hover: hover)").matches) return;                  // nothing to hover with: set nothing up
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
  canvas.className = "home-effect"; canvas.setAttribute("aria-hidden", "true");
  home.prepend(canvas);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let effect = null, particles = [], strength = 0, wanted = false, running = false, last = 0;

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    const visible = home.style.display !== "none";
    strength = Math.max(0, Math.min(1, strength + (wanted && visible ? dt : -dt) / FADE));
    const res = Math.min(MAX_RES, window.devicePixelRatio || 1), w = home.clientWidth, h = home.clientHeight;
    if (canvas.width !== Math.round(w * res) || canvas.height !== Math.round(h * res)) { canvas.width = Math.round(w * res); canvas.height = Math.round(h * res); }
    c.setTransform(res, 0, 0, res, 0, 0);
    c.clearRect(0, 0, w, h);
    if (strength <= 0 && !wanted) { running = false; particles = []; return; }   // faded out: stop until the next hover
    for (let i = 0; i < particles.length; i++) {
      if (!effect.step(particles[i], dt, now / 1000, w, h)) particles[i] = effect.spawn(w, h, false);
      effect.draw(c, particles[i], strength);
    }
    c.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  function play(kind) {
    const next = EFFECTS[kind];
    if (!next || still.matches || isPerformanceOption("stillWhenIdle")) return;   // battery saver and reduced motion keep the screen still
    wanted = true;
    if (effect !== next || !particles.length) {
      effect = next;
      particles = Array.from({ length: effect.count }, () => effect.spawn(home.clientWidth, home.clientHeight, true));
    }
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  }
  const stop = () => { wanted = false; };

  for (const card of home.querySelectorAll(".card[data-legend]")) {
    card.addEventListener("pointerenter", (ev) => { if (ev.pointerType === "mouse") play(card.dataset.legend); });   // not a finger or a pen
    card.addEventListener("pointerleave", stop);
    card.addEventListener("click", stop);
  }
}
