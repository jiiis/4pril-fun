// Home screen flourishes: hovering a legend's card plays that legend's own effect across the screen, behind the cards.
// So far: snow for Hán, embers over a low flame for Candice, and leaves on a breeze under hanging willow strands for Willow. Each effect is a set of particles with its own spawn,
// step and draw, and may paint a backdrop behind them.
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
// One layer of flame along the bottom edge: a wavering crest, filled from a hot base up to nothing at its tips.
function flames(c, w, h, time, strength, { height, speed, phase, base, tip }) {
  const top = (x) => height * (0.55 + 0.25 * Math.sin(x * 0.021 + time * speed + phase) + 0.14 * Math.sin(x * 0.057 - time * speed * 1.7 + phase * 2) + 0.06 * Math.sin(x * 0.13 + time * speed * 2.6));
  const fill = c.createLinearGradient(0, h, 0, h - height);
  fill.addColorStop(0, base); fill.addColorStop(1, tip);
  c.fillStyle = fill; c.globalAlpha = strength;
  c.beginPath(); c.moveTo(0, h);
  for (let x = 0; x <= w + 8; x += 8) c.lineTo(x, h - top(x));
  c.lineTo(w, h); c.closePath(); c.fill();
}
const embers = {
  count: 70,
  // Behind the sparks: a low glow, then a deep red flame with a brighter, quicker one in front of it.
  backdrop(c, w, h, time, strength) {
    const glow = c.createLinearGradient(0, h, 0, h * 0.62);
    glow.addColorStop(0, "rgba(255,98,0,0.3)"); glow.addColorStop(1, "rgba(255,98,0,0)");
    c.fillStyle = glow; c.globalAlpha = strength; c.fillRect(0, h * 0.62, w, h * 0.38);
    flames(c, w, h, time, strength, { height: Math.min(150, h * 0.24), speed: 1.3, phase: 0, base: "rgba(214,48,10,0.7)", tip: "rgba(214,48,10,0)" });
    flames(c, w, h, time, strength, { height: Math.min(100, h * 0.16), speed: 2.1, phase: 2.4, base: "rgba(255,170,40,0.75)", tip: "rgba(255,120,20,0)" });
  },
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
// Leaves carried across on a breeze, tumbling as they fall.
const LEAF_COLORS = ["#8bc34a", "#689f38", "#aed581", "#558b2f", "#c5e1a5"];
const hash = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };   // a steady 0..1 for each index
function leaf(c, x, y, size, angle, color) {
  c.save(); c.translate(x, y); c.rotate(angle); c.fillStyle = color;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(size * 0.5, -size * 0.45, size, 0); c.quadraticCurveTo(size * 0.5, size * 0.45, 0, 0); c.fill();
  c.restore();
}
const leaves = {
  count: 42,
  // Behind the falling leaves: a bough along the top edge with willow strands hanging from it, swaying in the same breeze.
  backdrop(c, w, h, time, strength) {
    c.globalAlpha = strength;
    c.fillStyle = "#4b3b24";
    c.beginPath(); c.moveTo(0, 0);
    for (let x = 0; x <= w + 12; x += 12) c.lineTo(x, 7 + 4 * Math.sin(x * 0.011) + 2.5 * Math.sin(x * 0.037 + 1.3));
    c.lineTo(w, 0); c.closePath(); c.fill();
    const strands = Math.max(6, Math.round(w / 58));
    for (let i = 0; i < strands; i++) {
      const x0 = (i + 0.15 + hash(i) * 0.7) * (w / strands), length = h * (0.1 + hash(i + 40) * 0.2), joints = 5 + Math.round(length / 22);
      const at = (t) => [x0 + Math.sin(time * 0.8 + i * 1.7) * 11 * t * t + Math.sin(time * 1.9 + i * 2.9) * 3 * t, 6 + length * t];   // sways more toward its tip
      c.strokeStyle = "#5d7a35"; c.lineWidth = 1.3; c.lineCap = "round";
      c.beginPath(); c.moveTo(...at(0));
      for (let j = 1; j <= joints; j++) c.lineTo(...at(j / joints));
      c.stroke();
      for (let j = 1; j <= joints; j++) {
        const [x, y] = at(j / joints), [px, py] = at((j - 1) / joints), down = Math.atan2(y - py, x - px), side = j % 2 ? 1 : -1;
        leaf(c, x, y, 7 + hash(i * 31 + j) * 4, down + side * 0.75, LEAF_COLORS[(i + j) % LEAF_COLORS.length]);   // paired off alternately down the strand
      }
    }
  },
  spawn(w, h, anywhere) {
    const fromTop = Math.random() < 0.7;                                      // the rest blow in from the left edge
    return { x: anywhere ? Math.random() * w : fromTop ? Math.random() * w : -12, y: anywhere ? Math.random() * h : fromTop ? -12 : Math.random() * h * 0.7,
      size: 5 + Math.random() * 6, fall: 22 + Math.random() * 30, wind: 26 + Math.random() * 34, sway: Math.random() * 6.3, spin: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.4),
      angle: Math.random() * 6.3, flip: 1.5 + Math.random() * 2, color: LEAF_COLORS[Math.floor(Math.random() * LEAF_COLORS.length)], alpha: 0.55 + Math.random() * 0.4 };
  },
  step(p, dt, time, w, h) {
    const gust = 0.7 + 0.5 * Math.sin(time * 0.6 + p.sway);                   // the breeze swells and drops
    p.x += p.wind * gust * dt; p.y += (p.fall + Math.sin(time * 1.8 + p.sway) * 14) * dt; p.angle += p.spin * dt;
    return p.y < h + 14 && p.x < w + 14;
  },
  draw(c, p, strength, time) {
    const s = p.size;
    c.save(); c.translate(p.x, p.y); c.rotate(p.angle); c.scale(1, Math.cos(time * p.flip + p.sway));   // turning over as it tumbles
    c.globalAlpha = p.alpha * strength; c.fillStyle = p.color;
    c.beginPath(); c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * 0.62, s, 0); c.quadraticCurveTo(0, s * 0.62, -s, 0); c.fill();
    c.globalAlpha *= 0.5; c.strokeStyle = "#33691e"; c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(-s * 0.85, 0); c.lineTo(s * 0.85, 0); c.stroke();                        // its midrib
    c.restore();
  },
};
const EFFECTS = { meilin: snow, ember: embers, willow: leaves };  // by legend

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
    effect.backdrop?.(c, w, h, now / 1000, strength);
    for (let i = 0; i < particles.length; i++) {
      if (!effect.step(particles[i], dt, now / 1000, w, h)) particles[i] = effect.spawn(w, h, false);
      effect.draw(c, particles[i], strength, now / 1000);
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
