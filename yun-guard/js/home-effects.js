// Home screen flourishes: hovering a legend's card plays that legend's own effect across the screen, behind the cards.
// So far: snow, icicles and drifts for Hán, embers over a low flame for Candice, leaves on a breeze under vines and maple boughs for Willow, golden light, banners and rising motes for Adrien, a starry night with Saturn and frost arrows for Avril, and a campfire at dusk with Max, her sword and her shield for April. Each effect is a set of particles with its own spawn,
// step and draw, and may paint a backdrop behind them.
// These are for a mouse or trackpad only: no legend's effect ever plays on a touch device or from a touch.
import { isPerformanceOption } from "./power.js";

const FADE = 0.45;                 // seconds for an effect to fade in or out
const MAX_RES = 1.5;               // pixel density cap: these are soft shapes, and it keeps the layer cheap

// Five kinds of snow crystal, each drawn around the origin with six-fold symmetry, out to the given reach.
const CRYSTALS = [
  (c, reach) => {                                                              // a fern: six arms, each with a barb either side
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, x = Math.cos(a), y = Math.sin(a);
      c.moveTo(0, 0); c.lineTo(x * reach, y * reach);
      for (const side of [1, -1]) { const b = a + side * 0.9; c.moveTo(x * reach * 0.55, y * reach * 0.55); c.lineTo(x * reach * 0.55 + Math.cos(b) * reach * 0.3, y * reach * 0.55 + Math.sin(b) * reach * 0.3); }
    }
  },
  (c, reach) => {                                                              // a plate: a hexagon with a smaller one inside, joined corner to corner
    for (const size of [1, 0.48]) {
      for (let i = 0; i <= 6; i++) { const a = i * Math.PI / 3, x = Math.cos(a) * reach * size, y = Math.sin(a) * reach * size; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    }
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, x = Math.cos(a) * reach, y = Math.sin(a) * reach; c.moveTo(x * 0.48, y * 0.48); c.lineTo(x, y); }
  },
  (c, reach) => {                                                              // a star: six arms ending in arrowheads, with short spurs between them
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, x = Math.cos(a), y = Math.sin(a), between = a + Math.PI / 6;
      c.moveTo(0, 0); c.lineTo(x * reach, y * reach);
      for (const side of [1, -1]) { const b = a + Math.PI + side * 0.6; c.moveTo(x * reach, y * reach); c.lineTo(x * reach + Math.cos(b) * reach * 0.32, y * reach + Math.sin(b) * reach * 0.32); }
      c.moveTo(0, 0); c.lineTo(Math.cos(between) * reach * 0.34, Math.sin(between) * reach * 0.34);
    }
  },
  (c, reach) => {                                                              // petals: six slender diamonds meeting at the centre
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, across = a + Math.PI / 2, x = Math.cos(a), y = Math.sin(a), wide = reach * 0.17;
      c.moveTo(0, 0); c.lineTo(x * reach * 0.55 + Math.cos(across) * wide, y * reach * 0.55 + Math.sin(across) * wide);
      c.lineTo(x * reach, y * reach); c.lineTo(x * reach * 0.55 - Math.cos(across) * wide, y * reach * 0.55 - Math.sin(across) * wide); c.closePath();
    }
  },
  (c, reach) => {                                                              // a capped wheel: a small hexagon at the hub, and six spokes each ending in a crossbar
    for (let i = 0; i <= 6; i++) { const a = i * Math.PI / 3, x = Math.cos(a) * reach * 0.3, y = Math.sin(a) * reach * 0.3; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, across = a + Math.PI / 2, x = Math.cos(a), y = Math.sin(a), cap = reach * 0.2;
      c.moveTo(x * reach * 0.3, y * reach * 0.3); c.lineTo(x * reach, y * reach);
      c.moveTo(x * reach * 0.86 + Math.cos(across) * cap, y * reach * 0.86 + Math.sin(across) * cap); c.lineTo(x * reach * 0.86 - Math.cos(across) * cap, y * reach * 0.86 - Math.sin(across) * cap);
    }
  },
];
// One icicle hanging from the top edge at x: fat at the top and narrowing fast, like a carrot, with ridges down its sides,
// a slight lean, and a blunt tip. No two are alike.
function icicle(c, x, length, half, k, time) {
  const lean = (hash(k + 690) - 0.5) * length * 0.14, ridges = 2 + hash(k + 700) * 3, offset = hash(k + 710) * 6, blunt = 0.5 + hash(k + 720) * 1.1, steps = 9;
  const centre = (t) => x + lean * t * t;
  const girth = (t, side) => Math.max(blunt, half * (1 - t) ** 0.62 * (1 + 0.13 * Math.sin(t * ridges * 6.3 + offset + side)));   // the two sides ripple out of step
  const ice = c.createLinearGradient(0, 0, 0, length);
  ice.addColorStop(0, "rgba(214,234,255,0.75)"); ice.addColorStop(1, "rgba(255,255,255,0.22)");
  c.fillStyle = ice; c.beginPath(); c.moveTo(x - half, 0);
  for (let j = 1; j <= steps; j++) { const t = j / steps; c.lineTo(centre(t) - girth(t, 0), length * t); }
  c.arc(centre(1), length, blunt, Math.PI, 0, true);                          // rounded off underneath
  for (let j = steps; j >= 1; j--) { const t = j / steps; c.lineTo(centre(t) + girth(t, 1.9), length * t); }
  c.lineTo(x + half, 0); c.closePath(); c.fill();
  c.strokeStyle = `rgba(255,255,255,${0.35 + 0.3 * Math.sin(time * 1.8 + k * 2.3)})`; c.lineWidth = 0.8;   // a glint running down one side
  c.beginPath(); c.moveTo(x - half * 0.45, 2); c.lineTo(centre(0.8) - girth(0.8, 0) * 0.3, length * 0.8); c.stroke();
}
// Snow at every distance: the farthest flakes are small, slow, faint dots; all the rest are crystals of one of four kinds,
// larger and quicker the nearer they are, turning as they fall. A wind that swells and drops carries them all sideways together.
// The two drifts along the bottom: a far one, then a nearer, brighter one. Flakes land on them.
const DRIFTS = [{ max: 96, share: 0.15, phase: 1.7, color: "rgba(170,200,235,0.3)" }, { max: 62, share: 0.1, phase: 0, color: "rgba(236,244,255,0.5)" }];
const driftHeight = (drift, h) => Math.min(drift.max, h * drift.share);
const driftCrest = (drift, x, h) => driftHeight(drift, h) * (0.6 + 0.26 * Math.sin(x * 0.006 + drift.phase + hash(1) * 6) + 0.14 * Math.sin(x * 0.017 + drift.phase * 2.1));
const SPLASH = 0.7;               // seconds a landed flake takes to puff and vanish
const snow = {
  count: 130,
  // Behind the flakes: cold light from above, icicles along the top edge, and drifts along the bottom.
  backdrop(c, w, h, time, strength) {
    const light = c.createLinearGradient(0, 0, 0, h * 0.5);
    light.addColorStop(0, "rgba(150,200,255,0.2)"); light.addColorStop(1, "rgba(150,200,255,0)");
    c.globalAlpha = strength; c.fillStyle = light; c.fillRect(0, 0, w, h * 0.5);
    for (const drift of DRIFTS) {
      const fill = c.createLinearGradient(0, h - driftHeight(drift, h), 0, h);
      fill.addColorStop(0, drift.color); fill.addColorStop(1, drift.color.replace(/[\d.]+\)$/, "0.08)"));   // brightest along its crest
      c.fillStyle = fill; c.beginPath(); c.moveTo(0, h);
      for (let x = 0; x <= w + 10; x += 10) c.lineTo(x, h - driftCrest(drift, x, h));
      c.lineTo(w, h); c.closePath(); c.fill();
    }
    const icicles = Math.round(w / 24);                                       // hanging straight from the top edge, bunched in places and absent in others
    for (let i = 0; i < icicles; i++) {
      const bunch = hash(700 + Math.floor(hash(i + 600) * 6) * 3.7);             // one of six places they gather
      const x = (hash(i + 610) < 0.7 ? bunch + (hash(i + 615) - 0.5) * 0.11 : hash(i + 618)) * w;
      const length = h * (0.012 + hash(i + 620) ** 2.4 * 0.11), half = 2 + hash(i + 640) * 3 + length * 0.035;   // mostly short, a few long
      icicle(c, x, length, half, i, time);
      if (hash(i + 650) < 0.22) icicle(c, x + half * (hash(i + 655) < 0.5 ? -1.25 : 1.25), length * (0.5 + hash(i + 660) * 0.3), half * 0.8, i + 3000, time);   // one grown onto its side
      if (length > h * 0.055 && hash(i + 670) < 0.4) {                          // some of the long ones drip
        const cycle = (time * (0.16 + hash(i + 675) * 0.1) + hash(i + 680)) % 1, tipX = x + (hash(i + 690) - 0.5) * length * 0.14;
        const falling = Math.max(0, cycle - 0.7) / 0.3;                         // swells at the tip for most of the cycle, then lets go
        c.globalAlpha = strength * (1 - falling) * 0.8; c.fillStyle = "#e6f2ff";
        c.beginPath(); c.arc(tipX, length + 1 + falling * falling * h * 0.5, 0.6 + Math.min(1, cycle / 0.7) * 1.3, 0, Math.PI * 2); c.fill();
        c.globalAlpha = strength;
      }
    }
  },
  spawn(w, h, anywhere) {
    const depth = Math.random() ** 1.6;                                        // 0 far to 1 near; most are far
    return { x: Math.random() * (w + 160) - 80, y: anywhere ? Math.random() * h * 0.9 : -10, depth, sink: Math.random() * 0.55, r: 0.8 + depth * 2.6, fall: 22 + depth * 62 + Math.random() * 14, sway: Math.random() * 6.3,
      drift: 5 + depth * 14, alpha: 0.3 + depth * 0.55, crystal: depth < 0.14 ? null : CRYSTALS[Math.floor(Math.random() * CRYSTALS.length)], spin: (Math.random() - 0.5) * 1.6 };   // only the farthest are plain dots
  },
  step(p, dt, time, w, h) {
    if (p.landed !== undefined) { p.landed += dt; return p.landed < SPLASH; }   // down: it puffs where it lies, then a new flake takes its place
    const wind = (18 + 26 * Math.sin(time * 0.35) + 10 * Math.sin(time * 0.9 + 1.3)) * (0.4 + p.depth);   // nearer flakes are carried further
    p.y += p.fall * dt; p.x += (wind + Math.sin(time * 1.3 + p.sway) * p.drift) * dt;
    if (p.x > w + 80) p.x -= w + 160; else if (p.x < -80) p.x += w + 160;                    // blown off one side, it comes round the other
    const ground = h - driftCrest(DRIFTS[p.depth < 0.45 ? 0 : 1], p.x, h) * (1 - p.sink);   // far flakes land on the far drift, somewhere down its face
    if (p.y >= ground) { p.y = ground; p.landed = 0; p.rest = time * p.spin + p.sway; }   // it stops turning where it lands
    return true;
  },
  draw(c, p, strength, time) {
    if (p.landed !== undefined) {                                             // powder: soft puffs lifting off the snow, swelling and thinning as they drift, with no drops thrown
      const t = p.landed / SPLASH, ease = 1 - (1 - t) ** 2, fade = p.alpha * strength * (1 - t) ** 1.5;
      for (let j = 0; j < 3; j++) {
        const side = (j - 1) * (1.2 + p.depth * 3.2) + (hash(p.sway * 31 + j) - 0.5) * 2, lift = (1 + p.depth * 4.5) * (0.5 + hash(p.sway * 17 + j) * 0.8);
        const x = p.x + side * (0.4 + ease * 0.9) + ease * (1 + p.depth * 3), y = p.y - lift * ease, r = (1.2 + p.depth * 3.2) * (0.5 + ease * 0.9);
        const puff = c.createRadialGradient(x, y, 0, x, y, r);
        puff.addColorStop(0, "rgba(244,249,255,0.5)"); puff.addColorStop(1, "rgba(244,249,255,0)");
        c.globalAlpha = fade; c.fillStyle = puff; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = p.alpha * strength * Math.max(0, 1 - t * 2.2);            // the flake itself lies still and melts into the drift
      if (!c.globalAlpha) return;
    } else c.globalAlpha = p.alpha * strength;
    if (!p.crystal) { c.fillStyle = "#eef6ff"; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill(); return; }
    c.save(); c.translate(p.x, p.y); c.rotate(p.rest ?? time * p.spin + p.sway);
    c.strokeStyle = "#f4f9ff"; c.lineWidth = 0.55 + p.depth * 0.5; c.lineCap = "round"; c.lineJoin = "round";
    c.beginPath(); p.crystal(c, 2.6 + p.depth * 5);
    c.stroke(); c.restore();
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
const SHUFFLE = Math.random() * 1000;   // drawn once per page load, so fixed scenery is arranged afresh on each visit and then holds still
const hash = (n) => { const v = Math.sin((n + SHUFFLE) * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };   // a steady 0..1 for each index
function leaf(c, x, y, size, angle, color, width = 0.45) {      // width: how plump it is, as a share of its length
  c.save(); c.translate(x, y); c.rotate(angle); c.fillStyle = color;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(size * 0.5, -size * width, size, 0); c.quadraticCurveTo(size * 0.5, size * width, 0, 0); c.fill();
  c.restore();
}
// Where the i-th of a row of vines hangs along the top: each has its own share of the width but may stray well into its
// neighbours', so the spacing is uneven, with pairs and small gaps, yet no stretch is left empty.
function place(i, count, k, w) {
  const x = (i + 0.5 + (hash(k + 310) - 0.5) * 1.5) / count;
  return Math.max(0.01, Math.min(0.99, x)) * w;
}
// Willow strands hanging from the top edge, swaying more toward their tips, with leaves paired off alternately down each.
function hangingVines(c, w, h, time, { count, seed, shortest, longest, colors, stem, leafSize, sway }) {
  for (let i = 0; i < count; i++) {
    const k = i + seed, x0 = place(i, count, k, w), length = h * (shortest + hash(k + 40) * (longest - shortest)), joints = 5 + Math.round(length / 22);
    const at = (t) => [x0 + Math.sin(time * sway + k * 1.7) * 11 * t * t + Math.sin(time * sway * 2.4 + k * 2.9) * 3 * t, 6 + length * t];
    c.strokeStyle = stem; c.lineWidth = 1.3; c.lineCap = "round";
    c.beginPath(); c.moveTo(...at(0));
    for (let j = 1; j <= joints; j++) c.lineTo(...at(j / joints));
    c.stroke();
    for (let j = 1; j <= joints; j++) {
      const [x, y] = at(j / joints), [px, py] = at((j - 1) / joints), down = Math.atan2(y - py, x - px), side = j % 2 ? 1 : -1;
      leaf(c, x, y, leafSize * (0.8 + hash(k * 31 + j) * 0.45), down + side * 0.75, colors[(i + j) % colors.length]);
    }
  }
}
// A second kind of vine: ivy winding down from the top in lazy bends, with heart-shaped leaves on short stalks and
// the odd curling tendril.
function heartLeaf(c, x, y, size, angle, color) {
  c.save(); c.translate(x, y); c.rotate(angle);
  c.fillStyle = color;
  c.beginPath(); c.moveTo(0, 0);
  c.bezierCurveTo(-size * 0.75, -size * 0.25, -size * 0.6, size * 0.75, 0, size);          // one lobe down to the tip
  c.bezierCurveTo(size * 0.6, size * 0.75, size * 0.75, -size * 0.25, 0, 0);               // and back up the other
  c.fill();
  c.strokeStyle = "rgba(210,235,170,0.35)"; c.lineWidth = 0.6;
  c.beginPath(); c.moveTo(0, size * 0.12); c.lineTo(0, size * 0.85); c.stroke();           // its midrib
  c.restore();
}
function ivyVines(c, w, h, time, { count, seed, colors, stem }) {
  for (let i = 0; i < count; i++) {
    const k = i + seed, x0 = place(i, count, k, w), length = h * (0.12 + hash(k + 40) * 0.11), joints = 7 + Math.round(length / 16);
    const bend = 9 + hash(k + 60) * 8, turns = 2.2 + hash(k + 70) * 1.6;
    const at = (t) => [x0 + Math.sin(t * turns * Math.PI + k) * bend * (0.4 + 0.6 * t) + Math.sin(time * 0.7 + k * 1.3) * 9 * t * t, 5 + length * t];
    c.strokeStyle = stem; c.lineCap = "round"; c.lineJoin = "round"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(...at(0));
    for (let j = 1; j <= joints; j++) c.lineTo(...at(j / joints));
    c.stroke();
    for (let j = 1; j <= joints; j++) {
      const [x, y] = at(j / joints), side = j % 2 ? 1 : -1, size = 8 + hash(k * 29 + j) * 5 - 3 * (j / joints);
      const sx = x + side * 5, sy = y + 1;                                                  // a short stalk out to the side
      c.strokeStyle = stem; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.lineTo(sx, sy); c.stroke();
      heartLeaf(c, sx, sy, size, side * -0.55 + Math.sin(time * 1.4 + k + j) * 0.12, colors[(i + j) % colors.length]);
      if (hash(k * 53 + j) > 0.82) {                                                        // a tendril curling away on the other side
        c.strokeStyle = stem; c.lineWidth = 0.9; c.beginPath();
        for (let a = 0; a <= 9; a++) { const turn = a * 0.75, r = 6 - a * 0.55; c.lineTo(x - side * (4 + a * 0.9) + Math.cos(turn) * r * -side, y + 3 + Math.sin(turn) * r); }
        c.stroke();
      }
    }
  }
}
// Among the vines, turned for autumn: maple boughs reaching in from the top, forking into twigs hung with lobed leaves
// in reds, oranges and golds.
const AUTUMN_COLORS = ["#d9642a", "#e8962e", "#c0392b", "#f0c13c", "#a9451f", "#e07b39"];
const MAPLE = [[90, 0.2], [166, 0.8], [192, 0.42], [218, 1], [244, 0.48], [270, 1.08], [296, 0.48], [322, 1], [348, 0.42], [14, 0.8]]   // angle, reach: base, then lobe tips and the notches between
  .map(([degrees, reach]) => [Math.cos(degrees * Math.PI / 180) * reach, Math.sin(degrees * Math.PI / 180) * reach]);
function mapleShape(c, size) {                                                 // drawn around the origin, its base just below it and its tip above
  c.beginPath();
  MAPLE.forEach(([x, y], i) => (i ? c.lineTo(x * size, y * size) : c.moveTo(x * size, y * size)));
  c.closePath(); c.fill();
}
function mapleLeafOn(c, x, y, heading, size, color, wood) {                    // a leaf held out from a twig on a short stalk
  c.save(); c.translate(x, y); c.rotate(heading + Math.PI / 2);
  c.strokeStyle = wood; c.lineWidth = 0.9; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -size * 0.45); c.stroke();
  c.translate(0, -size * 0.65); c.fillStyle = color; mapleShape(c, size);
  c.restore();
}
// One limb: a tapering, slightly curved stroke that sends out smaller limbs along its length and ends in leaves.
// fullness: how leafy it is, from 0 to 1; limbs near the root of the bough are sparser than those toward its tip.
function mapleLimb(c, time, x, y, heading, length, width, depth, k, wood, fullness = 1) {
  // Joints are spaced evenly, so a shorter limb has fewer of them, and with them fewer twigs and leaves.
  const steps = depth === 2 ? Math.max(3, Math.min(9, Math.round(length / 17))) : Math.max(2, Math.min(6, Math.round(length / 10))), curve = (hash(k + 5) - 0.5) * 0.7, sway = Math.sin(time * 0.6 + k) * 0.05 + Math.sin(time * 1.5 + k * 1.7) * 0.02;
  const points = [[x, y, heading]];
  for (let j = 1; j <= steps; j++) {
    const t = j / steps, turn = heading + curve * t + sway * t * (3 - depth), [px, py] = points[j - 1];
    points.push([px + Math.cos(turn) * length / steps, py + Math.sin(turn) * length / steps, turn]);
  }
  c.strokeStyle = wood; c.lineCap = "round";
  for (let j = 1; j <= steps; j++) {
    c.lineWidth = width * (1 - 0.62 * (j / steps));
    c.beginPath(); c.moveTo(points[j - 1][0], points[j - 1][1]); c.lineTo(points[j][0], points[j][1]); c.stroke();
  }
  for (let j = 1; j <= steps; j++) {                                          // sparse near where it starts, fuller toward its tip
    const [px, py, turn] = points[j], side = j % 2 ? 1 : -1, n = k * 17 + j, flutter = Math.sin(time * 1.6 + n) * 0.16;
    const leafHere = (heading, size) => mapleLeafOn(c, px, py, heading + flutter, size, AUTUMN_COLORS[Math.floor(hash(n + size) * AUTUMN_COLORS.length)], wood);
    if (depth > 0 && j < steps) {
      const along = j / steps;                                                  // 0 at its root, 1 at its tip
      if (hash(n + 11) < 0.65 + 0.35 * along) mapleLimb(c, time, px, py, turn + side * (0.65 + hash(n) * 0.45), length * (0.46 - 0.025 * j), width * 0.5, depth - 1, n * 3 + 1, wood, fullness * (0.5 + 0.5 * along));   // a smaller limb off to one side
      if (hash(n + 13) < (0.35 + 0.5 * along) * fullness) leafHere(turn - side * (0.9 + hash(n + 2) * 0.4), 11 + hash(n + 3) * 6);   // and a leaf on the limb itself, off the other
    } else {
      if (j === steps || hash(n + 15) < fullness) leafHere(turn + side * (0.9 + hash(n + 2) * 0.4), 12 + hash(n + 4) * 7);
      if (j === steps && hash(n + 17) < 0.35 + 0.65 * fullness) leafHere(turn - side * 0.35, 13 + hash(n + 8) * 7);   // often a pair at the tip
    }
  }
}
// Where the maple boughs hang, among the vines, each leaning to one side: one to three, and only ever one big one. Screens
// with room for it add a much smaller one, and a wide screen sometimes a third small one, more often the wider it is. Each
// lands anywhere along the top that keeps it from overlapping the others, so they may sit close together or far apart.
// A smaller bough is shorter, thinner and more thinly leafed, so its full-size leaves do not crowd it.
function planMapleBoughs(w, h, seed) {
  const count = w < 640 ? 1 : hash(seed + 5) < Math.max(0, Math.min(0.75, (w - 900) / 900)) ? 3 : 2;   // a third: never under 900px wide, 3 in 5 at 1440px, 3 in 4 from 1575px
  const boughs = [];
  [1, 0.5, 0.6].slice(0, count).forEach((scale, i) => {
    const k = seed + i, side = hash(k + 20) < 0.5 ? -1 : 1, big = scale === 1;   // side: 1 leans it left, -1 right
    const length = h * (0.13 + hash(k + 40) * 0.09) * (big ? 1.3 : scale);    // the big one is longer and reaches out more sideways than down
    const lean = big ? 0.85 + hash(k + 30) * 0.4 : 0.45 + hash(k + 30) * 0.55;
    const ahead = length + 26, behind = 36;                                    // how far its twigs and leaves spread, the way it leans and the other way
    const span = (x) => (side > 0 ? [x - ahead, x + behind] : [x - behind, x + ahead]);
    const clearance = (x) => Math.min(...boughs.map((other) => { const [from, to] = span(x); return Math.max(other.span[0] - to, from - other.span[1]); }), Infinity);
    let x = 0, best = -Infinity;
    for (let attempt = 0; attempt < 30 && best < 12; attempt++) {              // the first spot clear of the others, else the clearest one tried
      const candidate = w * (0.06 + hash(k * 7 + attempt * 13) * 0.88), room = clearance(candidate);
      if (room > best) { best = room; x = candidate; }
    }
    boughs.push({ x, length, k: k * 101, fullness: scale < 1 ? 0.5 : 1, width: 4.5 * (0.4 + 0.6 * scale), heading: Math.PI / 2 + side * lean, span: span(x) });
  });
  return boughs;
}
const leaves = {
  count: 48,
  // Behind the falling leaves, far to near: a dim row of strands, the bough, the ivy and the maple boughs, then the near strands.
  backdrop(c, w, h, time, strength) {
    c.globalAlpha = strength * 0.5;
    hangingVines(c, w, h, time, { count: Math.max(5, Math.round(w / 82)), seed: 200, shortest: 0.06, longest: 0.16, colors: ["#3f6b2a", "#4f7d33", "#35591f"], stem: "#3d5524", leafSize: 6.5, sway: 0.6 });
    c.globalAlpha = strength;
    c.fillStyle = "#4b3b24";
    c.beginPath(); c.moveTo(0, 0);
    for (let x = 0; x <= w + 12; x += 12) c.lineTo(x, 7 + 4 * Math.sin(x * 0.011) + 2.5 * Math.sin(x * 0.037 + 1.3));
    c.lineTo(w, 0); c.closePath(); c.fill();
    c.globalAlpha = strength * 0.9;
    ivyVines(c, w, h, time, { count: Math.max(3, Math.round(w / 180)), seed: 700, colors: ["#3f7a34", "#2f6a2c", "#4f8f3e", "#2a5a26"], stem: "#5a4a2a" });
    for (const bough of planMapleBoughs(w, h, 900)) {
      mapleLimb(c, time, bough.x, 2, bough.heading, bough.length, bough.width, 2, bough.k, "#5b3d24", bough.fullness);
    }
    c.globalAlpha = strength;
    hangingVines(c, w, h, time, { count: Math.max(6, Math.round(w / 60)), seed: 0, shortest: 0.1, longest: 0.21, colors: LEAF_COLORS, stem: "#5d7a35", leafSize: 8.5, sway: 0.8 });
  },
  spawn(w, h, anywhere) {
    const fromTop = Math.random() < 0.7;                                      // the rest blow in from the left edge
    return { x: anywhere ? Math.random() * w : fromTop ? Math.random() * w : -12, y: anywhere ? Math.random() * h : fromTop ? -12 : Math.random() * h * 0.7,
      size: 5 + Math.random() * 6, fall: 22 + Math.random() * 30, wind: 26 + Math.random() * 34, sway: Math.random() * 6.3, spin: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.4),
      angle: Math.random() * 6.3, flip: 1.5 + Math.random() * 2, alpha: 0.55 + Math.random() * 0.4,
      ...(Math.random() < 0.35 ? { maple: true, color: AUTUMN_COLORS[Math.floor(Math.random() * AUTUMN_COLORS.length)] }      // about a third are shed by the maple boughs
        : { maple: false, color: LEAF_COLORS[Math.floor(Math.random() * LEAF_COLORS.length)] }) };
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
    if (p.maple) mapleShape(c, s * 1.6);
    else {
      c.beginPath(); c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * 0.62, s, 0); c.quadraticCurveTo(0, s * 0.62, -s, 0); c.fill();
      c.globalAlpha *= 0.5; c.strokeStyle = "#33691e"; c.lineWidth = 0.7;
      c.beginPath(); c.moveTo(-s * 0.85, 0); c.lineTo(s * 0.85, 0); c.stroke();                      // its midrib
    }
    c.restore();
  },
};
// A banner hanging from the top edge at x: a cream field with a gold border and a gold cross, swallow-tailed at the bottom,
// stirring a little as if in a draught.
function banner(c, x, width, height, time, k) {
  const sway = Math.sin(time * 0.9 + k) * 0.035 + Math.sin(time * 2.1 + k * 1.7) * 0.012, half = width / 2, notch = height * 0.16;
  c.save(); c.translate(x, 0); c.transform(1, 0, sway, 1, 0, 0);                // sheared from where it hangs, so only the foot moves
  const shape = (inset) => {
    c.beginPath(); c.moveTo(-half + inset, 0); c.lineTo(half - inset, 0); c.lineTo(half - inset, height - inset * 1.6);
    c.lineTo(0, height - notch - inset * 0.6); c.lineTo(-half + inset, height - inset * 1.6); c.closePath();
  };
  c.fillStyle = "#d9b24c"; shape(0); c.fill();                                   // the gold showing round the edge
  const cloth = c.createLinearGradient(-half, 0, half, 0);
  cloth.addColorStop(0, "#f4ead2"); cloth.addColorStop(0.5, "#fffaf0"); cloth.addColorStop(1, "#e9dcc0");   // a soft fold across it
  c.fillStyle = cloth; shape(3.5); c.fill();
  const arm = width * 0.26, bar = width * 0.085, cy = height * 0.4;
  c.fillStyle = "#d9b24c"; c.fillRect(-bar / 2, cy - arm, bar, arm * 2.3); c.fillRect(-arm * 0.8, cy - arm * 0.35 - bar / 2, arm * 1.6, bar);
  c.fillStyle = "#8a6a2a"; c.fillRect(-half - 5, -1, width + 10, 4);             // the rod it hangs from
  c.restore();
}
// Light for Adrien: golden rays fanning from one sun beyond the top-left corner and a pair of banners, with motes of gold rising through them, the larger ones
// catching the light as four-pointed glints.
const MOTE_COLORS = ["#ffe9a8", "#ffd766", "#fff4d0", "#f5c84c"];
const radiance = {
  count: 80,
  backdrop(c, w, h, time, strength) {
    // Everything is lit by one sun, just beyond the top-left corner: a warm glow around it, and every ray fanning out from it.
    const sunX = -w * 0.05, sunY = -h * 0.12, reach = Math.hypot(w, h) * 1.1, rays = 7;
    const glow = c.createRadialGradient(sunX, sunY, 0, sunX, sunY, reach * 0.62);
    glow.addColorStop(0, "rgba(255,214,120,0.34)"); glow.addColorStop(1, "rgba(255,214,120,0)");
    c.globalAlpha = strength; c.fillStyle = glow; c.fillRect(0, 0, w, h);
    const light = c.createRadialGradient(sunX, sunY, 0, sunX, sunY, reach);
    light.addColorStop(0, "rgba(255,230,160,0.34)"); light.addColorStop(0.5, "rgba(255,226,150,0.13)"); light.addColorStop(1, "rgba(255,226,150,0)");
    c.fillStyle = light;
    for (let i = 0; i < rays; i++) {
      // Spread across the screen, from along the top to down the side. The whole fan turns slowly about the sun: each ray
      // creeps round, fades out as it leaves one edge of the fan and fades back in at the other.
      const across = ((i + 0.5 + (hash(i + 810) - 0.5) * 0.5) / rays + time * 0.012) % 1, angle = Math.PI * (0.05 + 0.4 * across);
      const half = 0.032 + hash(i + 820) * 0.02;                                // some broader than others, none thin
      c.globalAlpha = strength * (0.5 + 0.22 * Math.sin(time * (0.35 + hash(i + 840) * 0.3) + i * 1.9)) * Math.min(1, across * 8, (1 - across) * 8);   // each brightens and dims a little in its own time, none standing out
      c.beginPath(); c.moveTo(sunX, sunY);
      c.lineTo(sunX + Math.cos(angle - half) * reach, sunY + Math.sin(angle - half) * reach);
      c.lineTo(sunX + Math.cos(angle + half) * reach, sunY + Math.sin(angle + half) * reach);
      c.closePath(); c.fill();
    }
    c.globalAlpha = strength * 0.92;
    const size = Math.max(34, Math.min(56, w * 0.045));
    banner(c, w * 0.17, size, size * 2.9, time, 1); banner(c, w * 0.83, size, size * 2.9, time, 2.6);
  },
  spawn(w, h, anywhere) {
    const size = Math.random() ** 2;                                           // most are specks
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : h + 8, r: 0.8 + size * 2, rise: 9 + Math.random() * 20, sway: Math.random() * 6.3, drift: 5 + Math.random() * 9,
      twinkle: 1.2 + Math.random() * 2.6, glint: size > 0.42, color: MOTE_COLORS[Math.floor(Math.random() * MOTE_COLORS.length)], alpha: 0 };
  },
  step(p, dt, time, w, h) {
    p.y -= p.rise * dt; p.x += Math.sin(time * 0.7 + p.sway) * p.drift * dt;
    p.alpha = (0.35 + 0.65 * Math.abs(Math.sin(time * p.twinkle + p.sway))) * Math.min(1, (h - p.y) / 60, (p.y + 40) / 120);   // fading in from the foot of the screen and out at its head
    return p.y > -12;
  },
  draw(c, p, strength) {
    c.fillStyle = p.color; c.globalAlpha = Math.max(0, p.alpha) * strength;
    c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
    if (!p.glint) return;
    const long = p.r * 4.2, thin = p.r * 0.5;                                    // four points: a long cross with pinched arms
    c.beginPath(); c.moveTo(p.x, p.y - long); c.lineTo(p.x + thin, p.y - thin); c.lineTo(p.x + long, p.y); c.lineTo(p.x + thin, p.y + thin);
    c.lineTo(p.x, p.y + long); c.lineTo(p.x - thin, p.y + thin); c.lineTo(p.x - long, p.y); c.lineTo(p.x - thin, p.y - thin); c.closePath(); c.fill();
  },
};
// A frost arrow in flight, its head at (x, y) and heading along the angle: a pale shaft fading out behind it, a bright head,
// and a few ice glints strung along its wake.
function frostArrow(c, x, y, angle, length, glitter) {
  const dx = Math.cos(angle), dy = Math.sin(angle), tailX = x - dx * length, tailY = y - dy * length;
  const shaft = c.createLinearGradient(tailX, tailY, x, y);
  shaft.addColorStop(0, "rgba(190,225,255,0)"); shaft.addColorStop(1, "rgba(225,242,255,0.95)");
  c.strokeStyle = shaft; c.lineWidth = 1.6; c.lineCap = "round";
  c.beginPath(); c.moveTo(tailX, tailY); c.lineTo(x, y); c.stroke();
  c.fillStyle = "#f2f9ff"; c.beginPath(); c.moveTo(x + dx * 7, y + dy * 7);
  c.lineTo(x - dx * 3 - dy * 3.2, y - dy * 3 + dx * 3.2); c.lineTo(x - dx * 3 + dy * 3.2, y - dy * 3 - dx * 3.2); c.closePath(); c.fill();
  for (let i = 0; i < 6; i++) {
    const back = length * (0.12 + i * 0.15), off = (hash(glitter + i) - 0.5) * 9, r = 0.7 + hash(glitter + i + 20) * 1.1;
    c.globalAlpha *= 0.82; c.beginPath(); c.arc(x - dx * back - dy * off, y - dy * back + dx * off, r, 0, Math.PI * 2); c.fill();
  }
}
// Saturn's rings from the inside out, as [reach in globe radii, opacity, colour]: the faint C ring, the broad bright B ring,
// the dark Cassini division, then the A ring with its thin Encke gap near the rim.
const RING_BANDS = [
  [1.24, 0.1, "190,170,140"], [1.31, 0.16, "196,176,144"], [1.38, 0.22, "200,180,146"], [1.45, 0.3, "206,186,150"],
  [1.52, 0.62, "222,202,160"], [1.59, 0.8, "232,212,168"], [1.66, 0.7, "226,205,160"], [1.73, 0.86, "238,218,174"], [1.8, 0.78, "230,208,164"], [1.87, 0.66, "222,200,158"],
  [1.94, 0.07, "120,104,88"],
  [2.01, 0.5, "214,194,156"], [2.08, 0.58, "220,200,160"], [2.15, 0.48, "210,190,152"], [2.2, 0.12, "150,132,108"], [2.25, 0.36, "204,184,148"], [2.31, 0.12, "196,176,142"],
];
// Saturn hanging in the sky at (x, y): a banded globe lit from the upper left, inside a tilted ring that passes behind it
// and then in front. The globe throws its shadow across the far side of the ring, and the ring a thin one across the globe.
function saturn(c, x, y, radius, time) {
  const tilt = 0.27;                                                          // how open the ring looks: its height against its width
  c.save(); c.translate(x + Math.sin(time * 0.31) * 4, y + Math.sin(time * 0.47) * 6.8);   // floating gently
  c.scale(-1, 1); c.rotate(-0.36 + Math.sin(time * 0.23) * 0.03);              // mirrored, so it tips the other way
  const reach = radius * 11, halo = c.createRadialGradient(0, 0, radius * 0.8, 0, 0, reach);
  for (let i = 0; i <= 8; i++) halo.addColorStop(i / 8, `rgba(240,220,170,${(0.34 * (1 - i / 8) ** 2).toFixed(4)})`);   // falling away ever more gently, so it has no edge
  c.fillStyle = halo; c.beginPath(); c.arc(0, 0, reach, 0, Math.PI * 2); c.fill();
  const ring = (from, to, shade) => {                                           // half of the ring at a time, band by band; shade paints it dark instead
    c.lineCap = "butt"; c.lineWidth = radius * 0.078;                           // just over the gap between bands, so they merge
    for (const [reach, opacity, color] of RING_BANDS) {
      c.strokeStyle = shade ? `rgba(5,9,20,${opacity * shade})` : `rgba(${color},${opacity})`;
      c.beginPath(); c.ellipse(0, 0, radius * reach, radius * reach * tilt, 0, from, to); c.stroke();
    }
  };
  ring(Math.PI, Math.PI * 2);                                                   // the far half, behind the globe
  // The globe's shadow on it: a band as wide as the globe, lying in the plane of the ring and running straight away from
  // the light, so it crosses the ring at a slant. A wider, fainter pass gives it a soft edge.
  for (const [width, shade] of [[1.12, 0.4], [0.9, 0.55]]) {
    c.save();
    c.save(); c.scale(1, tilt); c.rotate(-0.62);                                // into the ring's plane, turned to face away from the light
    c.beginPath(); c.rect(0, -radius * width, radius * 3, radius * width * 2);
    c.restore();
    c.clip(); ring(Math.PI, Math.PI * 2, shade);
    c.restore();
  }
  const globe = c.createRadialGradient(-radius * 0.4, -radius * 0.45, radius * 0.1, 0, 0, radius * 1.05);
  globe.addColorStop(0, "#f6e7bf"); globe.addColorStop(0.55, "#d3b276"); globe.addColorStop(1, "#6f5937");
  c.fillStyle = globe; c.beginPath(); c.arc(0, 0, radius, 0, Math.PI * 2); c.fill();
  c.save(); c.clip();                                                           // cloud bands and the ring's shadow, kept inside the globe
  for (const [at, width, color] of [[-0.5, 0.16, "rgba(150,112,70,0.3)"], [-0.12, 0.1, "rgba(255,240,205,0.28)"], [0.2, 0.2, "rgba(140,104,64,0.28)"], [0.6, 0.12, "rgba(110,84,54,0.3)"]]) {
    c.fillStyle = color; c.fillRect(-radius, radius * (at - width / 2) + Math.sin(time * 0.2 + at * 9) * radius * 0.012, radius * 2, radius * width);
  }
  c.strokeStyle = "rgba(40,30,22,0.38)"; c.lineWidth = radius * 0.16;
  c.beginPath(); c.ellipse(0, -radius * 0.12, radius * 1.7, radius * 1.7 * tilt, 0, 0, Math.PI); c.stroke();
  c.restore();
  ring(0, Math.PI);                                                             // the near half, across its face
  c.restore();
}
// Night for Avril: a dark sky of twinkling stars with Saturn hanging in it, and her frost arrows streaking across like
// shooting stars.
const STAR_COLORS = ["#ffffff", "#dcebff", "#fff1dc", "#ffe3ee", "#cfe0ff"];
const night = {
  count: 150,
  backdrop(c, w, h, time, strength) {
    const dark = c.createLinearGradient(0, 0, 0, h);
    dark.addColorStop(0, "rgba(3,7,18,0.88)"); dark.addColorStop(0.55, "rgba(6,14,30,0.72)"); dark.addColorStop(1, "rgba(10,24,42,0.5)");   // blue-black overhead, a little lighter and bluer toward the horizon
    c.globalAlpha = strength; c.fillStyle = dark; c.fillRect(0, 0, w, h);
    saturn(c, w * 0.2, h * 0.16, Math.max(19, Math.min(46, w * 0.033)), time);
    for (let i = 0; i < 3; i++) {                                               // three arrows, each loosed again and again on its own count
      const period = 3.6 + i * 1.3, shot = Math.floor(time / period + i * 0.37), flight = (time / period + i * 0.37) % 1;
      if (flight > 0.34) continue;                                              // in the air for the first third of its count
      const along = flight / 0.34, angle = 0.1 + hash(shot * 3 + i + 1000) * 0.32, startY = h * (0.04 + hash(shot * 5 + i + 1010) * 0.3);
      const x = -40 + along * (w + 260), y = startY + Math.tan(angle) * (x + 40);
      c.globalAlpha = strength * Math.min(1, along * 6, (1 - along) * 6);
      frostArrow(c, x, y, angle, 150, shot * 11 + i);
    }
  },
  spawn(w, h) {
    const size = Math.random() ** 2.4;                                          // nearly all are pinpricks
    return { x: Math.random() * w, y: Math.random() ** 1.35 * h, r: 0.5 + size * 1.5, twinkle: 0.6 + Math.random() * 2.4, sway: Math.random() * 6.3, glint: size > 0.5,
      color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)], alpha: 0 };   // thicker toward the top of the sky
  },
  step(p, dt, time, w) {
    p.x -= (0.6 + p.r) * dt; if (p.x < -4) p.x += w + 8;                          // the whole sky wheels very slowly
    p.alpha = 0.3 + 0.7 * Math.abs(Math.sin(time * p.twinkle + p.sway));
    return true;                                                               // stars never leave
  },
  draw(c, p, strength) {
    c.fillStyle = p.color; c.globalAlpha = p.alpha * strength;
    c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
    if (!p.glint) return;
    const long = p.r * 3.6, thin = p.r * 0.45;                                   // the brightest have four fine points
    c.beginPath(); c.moveTo(p.x, p.y - long); c.lineTo(p.x + thin, p.y - thin); c.lineTo(p.x + long, p.y); c.lineTo(p.x + thin, p.y + thin);
    c.lineTo(p.x, p.y + long); c.lineTo(p.x - thin, p.y + thin); c.lineTo(p.x - long, p.y); c.lineTo(p.x - thin, p.y - thin); c.closePath(); c.fill();
  },
};
// One tongue of flame standing on (x, y): a teardrop that leans at its tip.
function tongue(c, x, y, width, height, lean, color) {
  c.fillStyle = color; c.beginPath(); c.moveTo(x, y);
  c.bezierCurveTo(x - width * 0.85, y - height * 0.22, x - width * 0.32, y - height * 0.68, x + lean, y - height);
  c.bezierCurveTo(x + width * 0.32, y - height * 0.68, x + width * 0.85, y - height * 0.22, x, y);
  c.fill();
}
// April's sword planted point-down in the ground at (x, y), with her shield leaning against it. u is the scale.
function swordAndShield(c, x, y, u) {
  c.save(); c.translate(x, y); c.rotate(0.05);
  const steelBlade = c.createLinearGradient(-1.7 * u, 0, 1.7 * u, 0);
  steelBlade.addColorStop(0, "#8e9bb2"); steelBlade.addColorStop(0.45, "#e3eaf5"); steelBlade.addColorStop(1, "#a6b2c8");
  c.fillStyle = steelBlade; c.fillRect(-1.7 * u, -25 * u, 3.4 * u, 25 * u);
  c.fillStyle = "rgba(90,104,130,0.55)"; c.fillRect(-0.3 * u, -24 * u, 0.6 * u, 22 * u);                 // the groove down the blade
  c.fillStyle = "#d9b24c"; c.fillRect(-6 * u, -26.6 * u, 12 * u, 1.9 * u);                              // crossguard
  c.fillStyle = "#4a3324"; c.fillRect(-1.1 * u, -33 * u, 2.2 * u, 6.6 * u);                            // grip
  c.fillStyle = "#d9b24c"; c.beginPath(); c.arc(0, -34.2 * u, 1.7 * u, 0, Math.PI * 2); c.fill();        // pommel
  c.restore();
  c.save(); c.translate(x + 8.5 * u, y); c.rotate(-0.3);                        // the shield, tipped back against the blade
  const outline = () => { c.beginPath(); c.moveTo(-7 * u, -19 * u); c.lineTo(7 * u, -19 * u); c.lineTo(7 * u, -9 * u); c.quadraticCurveTo(7 * u, -2.5 * u, 0, 0); c.quadraticCurveTo(-7 * u, -2.5 * u, -7 * u, -9 * u); c.closePath(); };
  const face = c.createLinearGradient(-7 * u, -19 * u, 7 * u, 0);
  face.addColorStop(0, "#5a78cc"); face.addColorStop(1, "#27407f");              // sapphire, like her cape
  c.fillStyle = face; outline(); c.fill();
  c.strokeStyle = "#d9b24c"; c.lineWidth = 1.1 * u; c.lineJoin = "round"; outline(); c.stroke();
  c.fillStyle = "#d9b24c"; c.fillRect(-0.9 * u, -16 * u, 1.8 * u, 12 * u); c.fillRect(-4.2 * u, -12.4 * u, 8.4 * u, 1.8 * u);   // a gold cross
  c.restore();
}
// Max, April's German Shepherd, sitting on (x, y) and facing right, drawn at u pixels to the unit (he is about 59 tall):
// a black saddle over a tan coat, a dark mask and ears, a pale bib, a bushy tail laid out behind him and a red collar.
// He wags his tail, flicks an ear now and then, blinks, and pants for a few seconds every so often.
const COAT = { tan: "#c9995c", pale: "#e6cb9a", shade: "#a47a46", saddle: "#2b2724", black: "#191715" };
function sittingShepherd(c, x, y, u, time) {
  // His tail wags in spells: eagerly for a while, then slower, then not at all, never at one steady rate; sometimes
  // thumping up and down, sometimes sweeping from side to side, usually a mix of the two.
  const eager = Math.max(0, Math.min(1, Math.sin(time * 0.37) + 0.7 * Math.sin(time * 0.83 + 1.3)));   // 0 while it lies still, up to 1 at its liveliest
  const beat = Math.sin(time * 4.6 + 1.6 * Math.sin(time * 0.5)) * eager, sideways = 0.5 + 0.5 * Math.sin(time * 0.21 + 0.8);   // which way it is wagging just now: 0 up and down, 1 side to side
  const wag = beat * 0.24 * (1 - sideways);                                     // thumping up and down
  const sweep = beat * 1.05 * sideways;                                         // sweeping across the ground, toward us and away: the angle it has swung through
  const breath = Math.sin(time * 1.6) * 0.25;
  const flick = Math.max(0, Math.sin(time * 0.9) - 0.93) * 4, blink = (time % 4.3) < 0.13;     // an ear flick and a blink every few seconds
  const shape = (color, draw) => { c.fillStyle = color; c.beginPath(); draw(); c.fill(); };
  c.save(); c.translate(x, y); c.scale(u, u);
  shape("rgba(0,0,0,0.35)", () => c.ellipse(-8, 0.6, 27, 2.9, 0, 0, Math.PI * 2));                   // the ground under him
  c.save(); c.translate(-13, -5); c.rotate(wag + Math.sin(sweep) * 0.07); c.scale(1.6 * Math.cos(sweep), 1.3);   // his tail, long and swinging from where it joins; seen side-on, a sweep toward or away from us shortens it
  shape(COAT.saddle, () => { c.moveTo(1, -3.4); c.bezierCurveTo(-8, -6.5, -16, -3.5, -19.5, 3); c.bezierCurveTo(-14, 5.4, -6, 5.2, 1.5, 3); });
  shape(COAT.shade, () => { c.moveTo(0, 2.2); c.bezierCurveTo(-6, 4.4, -13, 4.4, -18.5, 3.1); c.bezierCurveTo(-13, 1.6, -7, 1.2, 0, 0.2); });
  c.restore();
  shape(COAT.shade, () => c.rect(13.2, -17, 3.4, 16.4));                        // the far foreleg, a step behind the near one
  shape(COAT.shade, () => c.ellipse(15.6, -0.9, 2.9, 1.4, 0, 0, Math.PI * 2));
  shape(COAT.tan, () => {                                                       // body: rump, sloping back, neck, chest, near foreleg and hind foot
    c.moveTo(-15, -3); c.bezierCurveTo(-18.5, -12, -13.5, -20, -6, -22); c.bezierCurveTo(-1, -27, 2, -31, 5, -33 - breath);
    c.bezierCurveTo(8, -36, 9, -39, 9, -41); c.lineTo(15.4, -37); c.bezierCurveTo(15.6, -32, 16.4, -27, 15.2, -22 - breath);
    c.bezierCurveTo(15, -14, 14.2, -6, 14.2, 0); c.lineTo(8, 0); c.bezierCurveTo(8.2, -6, 8, -10, 7, -13.5);
    c.bezierCurveTo(5.5, -11, 5, -7, 5.6, -3.4); c.lineTo(6.4, 0); c.lineTo(-4, 0); c.bezierCurveTo(-9, -0.6, -13, -1.2, -15, -3);
  });
  shape(COAT.saddle, () => {                                                    // the saddle: down his neck and back, and well down his flank
    c.moveTo(-15.6, -8); c.bezierCurveTo(-17.6, -14, -12.6, -20, -6, -22); c.bezierCurveTo(-1, -27, 2, -31, 5, -33 - breath);
    c.bezierCurveTo(7, -35.2, 8.2, -37.4, 9, -40.4); c.lineTo(11.4, -36); c.bezierCurveTo(9.6, -30, 8.4, -25, 5.4, -21);
    c.bezierCurveTo(1.4, -16.4, -4, -13, -9, -10.2); c.bezierCurveTo(-11.4, -9, -13.6, -8.2, -15.6, -8);
  });
  shape(COAT.tan, () => c.ellipse(-4.6, -8, 8.6, 7.8, -0.25, 0, Math.PI * 2));   // his thigh, folded under him
  c.strokeStyle = COAT.shade; c.lineWidth = 0.7; c.lineCap = "round";
  c.beginPath(); c.arc(-4.6, -8, 8.2, -1.1, 0.9); c.stroke();                    // the crease along its front
  shape(COAT.pale, () => c.ellipse(1.2, -1, 5.4, 1.8, 0, 0, Math.PI * 2));       // hind paw
  shape(COAT.pale, () => c.ellipse(11.2, -0.9, 3.7, 1.6, 0, 0, Math.PI * 2));    // near forepaw
  c.strokeStyle = COAT.shade; c.lineWidth = 0.4;
  for (const toe of [9.9, 11.4, 12.9, 0, 2.2, 4.2]) { c.beginPath(); c.moveTo(toe, -0.3); c.lineTo(toe, -1.5); c.stroke(); }
  shape(COAT.pale, () => { c.moveTo(13, -35.6); c.bezierCurveTo(16.2, -30.6, 16.6, -25.6, 15.2, -21); c.bezierCurveTo(12.8, -22.4, 11, -26.4, 11, -31.4); });   // his bib
  shape("#c62828", () => { c.moveTo(8.2, -38.9); c.lineTo(15.5, -34.6); c.lineTo(15.3, -32.2); c.lineTo(7.5, -36.4); });   // collar
  shape("#e0b64a", () => c.arc(13.8, -31.4, 1.35, 0, Math.PI * 2));              // and its tag
  c.save(); c.translate(11, -38.5 - breath * 0.6); c.scale(1.22, 1.22); c.translate(-11, 38.5);   // his head, a little large for his body, rising with each breath
  shape(COAT.saddle, () => { c.moveTo(12.4, -47.4); c.lineTo(15.4, -58.6); c.lineTo(17.8, -47.8); });   // far ear
  shape(COAT.tan, () => c.ellipse(13, -43, 6.7, 6.1, 0, 0, Math.PI * 2));        // skull
  shape(COAT.pale, () => c.ellipse(13.4, -39.5, 4.1, 2.6, 0.2, 0, Math.PI * 2)); // the ruff of his cheek
  // His muzzle, a little shorter: a wedge that narrows gently to a blunt, rounded nose, over a slim lower jaw. His mouth
  // is shut most of the time; every so often he pants for a few seconds, jaw dropped and tongue lolling out.
  const bout = (time % 9.5) / 9.5, open = Math.max(0, Math.min(1, (bout - 0.7) / 0.04, (1 - bout) / 0.04));   // 0 shut, 1 fully open
  const drop = open * (1.9 + 0.3 * Math.sin(time * 6.5));                       // how far his jaw hangs, bobbing as he pants
  shape(COAT.tan, () => { c.moveTo(14.8, -40.3); c.lineTo(17, -40.4); c.lineTo(22.9, -40.9 + drop); c.bezierCurveTo(23.4, -40.4 + drop, 23.2, -39.7 + drop, 22.5, -39.6 + drop);
    c.bezierCurveTo(20, -39.1 + drop * 0.6, 17.4, -38.5, 14.8, -38.4); });         // lower jaw, hinged at the cheek
  if (open > 0) {
    shape(COAT.black, () => { c.moveTo(16.8, -40.7); c.lineTo(24.3, -41.4); c.lineTo(22.9, -40.9 + drop); c.lineTo(17, -40.4); });   // the dark of his open mouth
    c.save(); c.translate(18.6, -40.3); c.scale(0.6 + 0.4 * open, open);          // his tongue, sliding out as the jaw drops
    shape("#e98a9a", () => { c.moveTo(0, 0); c.bezierCurveTo(1.6, 0.9, 3.4, 1.9, 4.3, 3.4); c.bezierCurveTo(4.4, 4.5, 3, 4.7, 2, 3.7); c.bezierCurveTo(1, 2.5, 0.1, 1.2, 0, 0); });
    c.restore();
  }
  shape(COAT.tan, () => { c.moveTo(15.5, -46.4); c.bezierCurveTo(18.5, -46.2, 21.6, -45.5, 23.6, -44.7); c.bezierCurveTo(25, -44.1, 25.4, -42.9, 24.9, -41.9);
    c.bezierCurveTo(24.7, -41.5, 24.4, -41.3, 24.1, -41.3); c.bezierCurveTo(21.5, -40.7, 18, -40.5, 14.6, -40.2); });   // upper jaw
  shape(COAT.saddle, () => { c.moveTo(17, -46.3); c.bezierCurveTo(19.5, -46, 21.8, -45.4, 23.6, -44.7); c.bezierCurveTo(25, -44.1, 25.4, -42.9, 24.9, -41.9);
    c.bezierCurveTo(22.6, -42.5, 20, -42.9, 17.3, -43.2); });                       // the dark mask over its top
  shape(COAT.black, () => c.ellipse(24.6, -43.4, 1.5, 1.25, 0, 0, Math.PI * 2));    // nose
  if (open < 1) { c.globalAlpha *= 1 - open; c.strokeStyle = COAT.black; c.lineWidth = 0.45; c.lineCap = "round";   // the line of his lips, when shut
    c.beginPath(); c.moveTo(24.3, -41.2); c.quadraticCurveTo(21.5, -40.6, 18.4, -40.5); c.stroke(); c.globalAlpha /= 1 - open; }
  shape(COAT.saddle, () => c.ellipse(11.4, -47.3, 4.3, 2.2, -0.1, 0, Math.PI * 2));   // the dark blaze over his brow
  shape(COAT.pale, () => c.ellipse(17, -46.3, 1.5, 0.7, 0.2, 0, Math.PI * 2));   // the pale spot above his eye
  if (blink) { c.strokeStyle = COAT.black; c.lineWidth = 0.5; c.beginPath(); c.moveTo(16, -44.4); c.lineTo(18.4, -44.3); c.stroke(); }
  else { shape("#2b1a10", () => c.ellipse(17.2, -44.4, 1.3, 1.1, 0, 0, Math.PI * 2)); shape("#fff", () => c.arc(17.6, -44.8, 0.36, 0, Math.PI * 2)); }
  c.save(); c.translate(11, -47.4); c.rotate(-flick * 0.25);                      // near ear, flicking back from its root
  shape(COAT.saddle, () => { c.moveTo(-3, 0.9); c.lineTo(-1, -11.4); c.lineTo(3, -0.8); });
  shape("#b98a66", () => { c.moveTo(-1.2, -1.1); c.lineTo(-0.4, -8.6); c.lineTo(1.8, -1.6); });
  c.restore();
  c.restore();
  c.restore();
}
// One firework from a series let off every `period` seconds: a rocket climbs from the ground on a fading trail, then bursts
// into a shell of sparks that spread, slow, sink and twinkle out, or now and then into a willow, whose few golden sparks
// arc over and droop on long trails, or into a tilted ring around a small heart of another colour, or into a
// crossette, whose few stars fly out and then each split four ways. Each in the series has its own place, height and colour.
const FIREWORK_COLORS = ["255,214,120", "255,150,110", "160,200,255", "190,255,190", "255,170,220", "235,235,255"];
function firework(c, w, h, time, strength, series, period, delay) {
  const n = Math.floor((time + delay) / period), t = (time + delay) - n * period, k = n * 7 + series * 400 + 1300;   // seconds since this one was lit
  const kind = hash(k + 7), willow = kind < 0.25, ring = !willow && kind < 0.5, crossette = kind >= 0.5 && kind < 0.72, climb = 0.9 + hash(k) * 0.3, fade = willow ? 2.9 : 2.1;
  if (t > climb + fade) return;                                                 // spent: the sky is dark until the next
  const x = w * (0.12 + hash(k + 1) * 0.76), top = h * (0.04 + hash(k + 2) * 0.15), color = willow ? "255,206,120" : FIREWORK_COLORS[Math.floor(hash(k + 3) * FIREWORK_COLORS.length)];
  if (t < climb) {
    const up = 1 - (1 - t / climb) ** 2.2, y = h * 0.9 + (top - h * 0.9) * up, lean = (hash(k + 4) - 0.5) * 50 * (1 - up);   // quick off the ground, slowing as it tops out
    const trail = c.createLinearGradient(0, y, 0, y + 46);
    trail.addColorStop(0, "rgba(255,235,190,0.9)"); trail.addColorStop(1, "rgba(255,200,120,0)");
    c.globalAlpha = strength; c.strokeStyle = trail; c.lineWidth = 1.6; c.lineCap = "round";
    c.beginPath(); c.moveTo(x + lean, y); c.lineTo(x + lean * 1.25, y + 46); c.stroke();
    return;
  }
  const b = t - climb, left = 1 - b / fade, sparks = 34 + Math.floor(hash(k + 5) * 20), size = Math.min(w, h) * (0.11 + hash(k + 6) * 0.08);
  if (b < 0.18) {                                                               // the flash as it bursts
    const flash = c.createRadialGradient(x, top, 0, x, top, size * 1.5);
    flash.addColorStop(0, `rgba(${color},0.5)`); flash.addColorStop(1, `rgba(${color},0)`);
    c.globalAlpha = strength * (1 - b / 0.18); c.fillStyle = flash; c.beginPath(); c.arc(x, top, size * 1.5, 0, Math.PI * 2); c.fill();
  }
  if (willow) {
    const arms = 16 + Math.floor(hash(k + 5) * 7);
    c.strokeStyle = `rgb(${color})`; c.fillStyle = "rgb(255,240,200)"; c.lineCap = "round"; c.lineWidth = 1.2;
    for (let i = 0; i < arms; i++) {
      const angle = i / arms * Math.PI * 2 + hash(k + 20 + i) * 0.35, far = size * (0.8 + hash(k + 80 + i) * 0.5);
      const at = (s) => { const out = far * (1 - Math.exp(-s * 2.4)); return [x + Math.cos(angle) * out, top + Math.sin(angle) * out * 0.8 + s * s * 13]; };   // out, then over and down
      let [px, py] = at(b);
      for (let j = 1; j <= 9; j++) {                                            // the trail it leaves, fading back along its path
        const s = b - j * 0.085; if (s < 0) break;
        const [qx, qy] = at(s);
        c.globalAlpha = strength * Math.max(0, left) ** 1.2 * (1 - j / 10) * 0.75;
        c.beginPath(); c.moveTo(px, py); c.lineTo(qx, qy); c.stroke(); px = qx; py = qy;
      }
      [px, py] = at(b);
      c.globalAlpha = strength * Math.max(0, left) * (0.6 + 0.4 * Math.sin(time * 26 + i * 2.3));
      c.beginPath(); c.arc(px, py, 1.1, 0, Math.PI * 2); c.fill();
    }
    return;
  }
  if (ring) {
    const tilt = (hash(k + 8) - 0.5) * 1.3, squash = 0.3 + hash(k + 9) * 0.4, open = 1 - Math.exp(-b * 3.4), sink = b * b * 18;
    const heart = FIREWORK_COLORS[Math.floor(hash(k + 10) * FIREWORK_COLORS.length)], dim = Math.max(0, left) ** 1.3;
    const dot = (dx, dy, r, i) => {                                             // a spark at this offset in the ring's own tilted plane
      c.globalAlpha = strength * dim * (b > fade * 0.4 ? 0.5 + 0.5 * Math.sin(time * 24 + i * 1.9) : 1);
      c.beginPath(); c.arc(x + dx * Math.cos(tilt) - dy * Math.sin(tilt), top + dx * Math.sin(tilt) + dy * Math.cos(tilt) + sink, r, 0, Math.PI * 2); c.fill();
    };
    c.fillStyle = `rgb(${color})`;
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; dot(Math.cos(a) * size * open, Math.sin(a) * size * squash * open, 1.35, i); }
    c.fillStyle = `rgb(${heart})`;
    for (let i = 0; i < 12; i++) { const a = hash(k + 20 + i) * Math.PI * 2, far = size * 0.32 * hash(k + 80 + i) * open; dot(Math.cos(a) * far, Math.sin(a) * far * squash, 1.1, i + 40); }
    return;
  }
  if (crossette) {
    const stars = 6 + Math.floor(hash(k + 5) * 3), split = 0.55, turn = hash(k + 8) * Math.PI * 2, dim = Math.max(0, left) ** 1.2;
    c.fillStyle = `rgb(${color})`; c.strokeStyle = `rgb(${color})`; c.lineCap = "round"; c.lineWidth = 1.4;
    for (let i = 0; i < stars; i++) {
      const angle = turn + i / stars * Math.PI * 2, far = size * (0.7 + hash(k + 80 + i) * 0.2);
      const out = far * (1 - Math.exp(-Math.min(b, split) * 3.4)), sx = x + Math.cos(angle) * out, sy = top + Math.sin(angle) * out;
      if (b < split) {                                                          // the star on its way out, with a short tail
        c.globalAlpha = strength;
        c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx - Math.cos(angle) * out * 0.3, sy - Math.sin(angle) * out * 0.3); c.stroke();
        c.beginPath(); c.arc(sx, sy, 1.6, 0, Math.PI * 2); c.fill();
        continue;
      }
      const since = b - split, burst = size * 0.34 * (1 - Math.exp(-since * 4.2)), sink = since * since * 22;
      if (since < 0.12) { c.globalAlpha = strength * (1 - since / 0.12) * 0.8; c.beginPath(); c.arc(sx, sy, 3.2, 0, Math.PI * 2); c.fill(); }   // the pop as it splits
      for (let j = 0; j < 4; j++) {                                             // four ways, square to the way it came
        const a = angle + Math.PI / 4 + j * Math.PI / 2, qx = sx + Math.cos(a) * burst, qy = sy + Math.sin(a) * burst + sink;
        c.globalAlpha = strength * dim * (since > 0.8 ? 0.55 + 0.45 * Math.sin(time * 23 + i * 2.1 + j) : 1);
        c.beginPath(); c.moveTo(qx, qy); c.lineTo(qx - Math.cos(a) * burst * 0.3 * Math.exp(-since * 2), qy - Math.sin(a) * burst * 0.3 * Math.exp(-since * 2)); c.stroke();
        c.beginPath(); c.arc(qx, qy, 1.15, 0, Math.PI * 2); c.fill();
      }
    }
    return;
  }
  const spread = 1 - Math.exp(-b * 3.2);                                        // out fast, then drag holds them
  c.fillStyle = `rgb(${color})`; c.strokeStyle = `rgb(${color})`; c.lineCap = "round";
  for (let i = 0; i < sparks; i++) {
    const angle = i / sparks * Math.PI * 2 + hash(k + 20 + i) * 0.3, reach = size * (0.55 + hash(k + 80 + i) * 0.45) * spread;
    const sx = x + Math.cos(angle) * reach, sy = top + Math.sin(angle) * reach + b * b * 26;   // sinking as they burn
    const twinkle = b > fade * 0.45 ? 0.55 + 0.45 * Math.sin(time * 22 + i * 1.7) : 1;
    c.globalAlpha = strength * Math.max(0, left) ** 1.3 * twinkle;
    c.lineWidth = 1.3; c.beginPath(); c.moveTo(sx, sy);                           // a short streak back toward where it burst
    c.lineTo(sx - Math.cos(angle) * reach * 0.16 * (1 - spread * 0.7), sy - Math.sin(angle) * reach * 0.16 * (1 - spread * 0.7) - b * 5); c.stroke();
    c.beginPath(); c.arc(sx, sy, 1.15, 0, Math.PI * 2); c.fill();
  }
}
// A campfire at dusk for April: the sky darkens and warms, and at the foot of the screen Max, her German Shepherd, sits by
// a crackling fire beside her planted sword and shield, with sparks drifting up into the evening and, now and then, a
// firework in the sky.
const camp = {
  count: 46,
  // Where the fire stands, the ground it stands on, and the scale everything by it is drawn at.
  site(w, h) { return { x: w * 0.5, y: h * 0.93, u: Math.max(2.2, Math.min(3.4, w * 0.0028)) }; },
  backdrop(c, w, h, time, strength) {
    const { x, y, u } = camp.site(w, h), flicker = 0.85 + 0.1 * Math.sin(time * 7.3) + 0.05 * Math.sin(time * 13.1);
    const dusk = c.createLinearGradient(0, 0, 0, h);
    dusk.addColorStop(0, "rgba(10,12,34,0.7)"); dusk.addColorStop(0.55, "rgba(34,22,44,0.5)"); dusk.addColorStop(1, "rgba(70,36,24,0.42)");   // night coming down on a warm horizon
    c.globalAlpha = strength; c.fillStyle = dusk; c.fillRect(0, 0, w, h);
    const glow = c.createRadialGradient(x, y - 8 * u, 0, x, y - 8 * u, h * 0.62);
    glow.addColorStop(0, "rgba(255,150,60,0.42)"); glow.addColorStop(0.4, "rgba(255,120,40,0.16)"); glow.addColorStop(1, "rgba(255,120,40,0)");
    c.globalAlpha = strength * flicker; c.fillStyle = glow; c.fillRect(0, 0, w, h);                    // firelight, wavering
    firework(c, w, h, time, strength, 0, 7.5, 0); firework(c, w, h, time, strength, 1, 12.5, 5);     // now and then, in the sky behind them: two series, out of step
    c.globalAlpha = strength; c.fillStyle = "rgba(18,14,12,0.62)";                                     // the dark ground they rest on
    c.beginPath(); c.moveTo(0, h);
    for (let gx = 0; gx <= w + 12; gx += 12) c.lineTo(gx, y - 2 + 3 * Math.sin(gx * 0.012 + hash(1200) * 6) + 1.5 * Math.sin(gx * 0.041));
    c.lineTo(w, h); c.closePath(); c.fill();
    // Max on one side and the sword and shield on the other, the same clear distance from the fire: measured from the ends
    // of the logs to the tip of his nose, and to the end of the sword's crossguard.
    const gap = 22 * u, logs = 10.6 * u, nose = 16.5 * u, crossguard = 6.2 * u;
    swordAndShield(c, x + logs + gap + crossguard, y + 1, u);
    sittingShepherd(c, x - logs - gap - nose, y + 1, u * 0.56, time);            // sitting, facing the fire
    c.lineCap = "round"; c.lineWidth = 3.2 * u;                                  // two logs, crossed
    c.strokeStyle = "#4a3120"; c.beginPath(); c.moveTo(x - 9 * u, y - 1.2 * u); c.lineTo(x + 8 * u, y - 4 * u); c.stroke();
    c.strokeStyle = "#5c3d27"; c.beginPath(); c.moveTo(x - 8 * u, y - 4 * u); c.lineTo(x + 9 * u, y - 1.2 * u); c.stroke();
    for (const [dx, width, height, speed, color] of [[-3, 9, 19, 8.1, "rgba(214,60,20,0.9)"], [3.4, 8, 17, 9.7, "rgba(226,84,24,0.9)"], [0, 8.5, 23, 7.3, "rgba(255,150,40,0.92)"], [0.6, 5, 14, 11.3, "rgba(255,222,120,0.95)"]]) {   // red and orange behind, yellow at the heart
      const tall = height * (0.8 + 0.2 * Math.sin(time * speed + dx) + 0.08 * Math.sin(time * speed * 2.3 + dx * 3));
      tongue(c, x + dx * u, y - 3.4 * u, width * u, tall * u, Math.sin(time * speed * 0.6 + dx) * width * u * 0.22, color);
    }
  },
  spawn(w, h) {                                                                 // every spark starts in the flames
    const { x, y, u } = camp.site(w, h);
    return { x: x + (Math.random() - 0.5) * 9 * u, y: y - (8 + Math.random() * 12) * u, r: 0.7 + Math.random() * 1.2, rise: 26 + Math.random() * 46, sway: Math.random() * 6.3, drift: 10 + Math.random() * 20,
      flicker: 5 + Math.random() * 6, span: 2 + Math.random() * 3.2, age: Math.random() * 2, color: EMBER_COLORS[Math.floor(Math.random() * EMBER_COLORS.length)], alpha: 0 };
  },
  step(p, dt, time) {
    p.age += dt; p.y -= p.rise * dt; p.x += Math.sin(time * 0.9 + p.sway) * p.drift * dt;
    p.alpha = Math.max(0, 1 - p.age / p.span) * (0.65 + 0.35 * Math.sin(time * p.flicker + p.sway));
    return p.age < p.span;
  },
  draw(c, p, strength) {
    c.fillStyle = p.color;
    c.globalAlpha = p.alpha * strength * 0.22; c.beginPath(); c.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2); c.fill();   // its glow
    c.globalAlpha = p.alpha * strength; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
  },
};
const EFFECTS = { april: camp, meilin: snow, ember: embers, willow: leaves, adrien: radiance, avril: night };  // by legend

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
