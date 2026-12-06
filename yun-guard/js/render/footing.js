import { ellipse, line } from "./gfx.js";
import { rng } from "../util.js";

// How a building meets the ground: it stands on a patch of worn earth with a dark line where it touches, and grass
// and pebbles gather along its foot. The foot runs from x - half to x + half at height y, and on a round
// building bows toward the viewer by `bow` in the middle; the look is fixed by the spot it stands on.
// footingUnder is drawn before the building and footingOver after it.
const GRASS = ["#4f8a34", "#62a344", "#3f7a2c"], STONES = ["#8d8a82", "#b5b0a6", "#6f6b64"];
const seedOf = (x, y) => Math.floor(x * 13 + y * 7) + 1;

function patch(c, x, y, rx, ry, fill, r) {                    // an uneven oval, never the same twice
  const a0 = r() * 7, a1 = r() * 7;
  c.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = i / 20 * Math.PI * 2, k = 1 + (Math.sin(a * 3 + a0) + Math.sin(a * 5 + a1)) * 0.07;
    c.lineTo(x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k);
  }
  c.closePath(); c.fillStyle = fill; c.fill();
}

export function footingUnder(c, x, y, half, bow = 0) {
  const r = rng(seedOf(x, y));
  patch(c, x, y + 1, half + 8, 5 + half * 0.1 + bow, "rgba(52,92,30,0.4)", r);         // trampled grass round the edge
  patch(c, x, y + 1, half + 4.5, 3.4 + half * 0.08 + bow, "#96805a", r);               // bare earth
  patch(c, x + 1, y + 1, half * 0.8, 1.8 + half * 0.04 + bow * 0.8, "#a68f66", r);           // its drier middle
  ellipse(c, x, y, half + 1.5, 1.6 + half * 0.03 + bow, "rgba(20,14,8,0.4)");          // the dark line where the building touches
}

// gap: half the width of a doorway in the middle of the foot, left clear
export function footingOver(c, x, y, half, bow = 0, gap = 0) {
  const r = rng(seedOf(x, y) + 5), front = (dx) => y + bow * Math.sqrt(Math.max(0, 1 - (dx / half) ** 2));
  for (let n = 0; n < 3 + half / 6; n++) { const dx = (r() - 0.5) * 2 * (half + 4); ellipse(c, x + dx, front(dx) + 1.5 + r() * 3, 0.8 + r(), 0.6 + r() * 0.5, STONES[n % 3]); }              // pebbles on the earth
  for (let dx = -half - 2; dx < half + 3; dx += 4 + r() * 6) {                    // grass standing in front of the foot
    const tx = x + dx, ty = front(dx) + 0.5 + r() * 1.5;
    if (Math.abs(dx) < gap) continue;
    for (let i = 0; i < 5; i++) line(c, tx + (i - 2) * 0.9, ty, tx + (i - 2) * 1.8 + (r() - 0.5) * 1.6, ty - 2.5 - r() * 3.5, GRASS[i % 3], 0.8);
  }
  for (const side of [-1, 1]) {                                                   // a low clump of leaves at each corner
    ellipse(c, x + side * (half + 0.5), y - 0.5, 3.6, 2.8, "#3f7a2c");
    ellipse(c, x + side * (half + 0.5) + 1.2, y - 1.8, 2.4, 2, "#5c9a3f");
  }
}
