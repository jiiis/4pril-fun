import { ctx, rect, circle, ellipse, reachOval, poly, line } from "./gfx.js";
import { state } from "../state.js";
import { SPOT_SQUASH, REACH_WIDE, SLANT, ROAD_EDGE } from "../config.js";
import { map, roadDistance } from "../map.js";
import { rng } from "../util.js";
import { addLight } from "./lights.js";
import { depthScale } from "./scenery.js";
import { masonry as stonework, timber as woodwork, tiledRoof as roofTiles, lantern, insetWindow } from "./tower-materials.js";
import { specializationDef, skillRank, archerHeight, archerSlots, ARCHER_ART_SCALE, ROOST_ART_SCALE, falconPerch, roostSide, FALCONER_DECK } from "../towers.js";

const FLAT = { flat: true };
const MOSS = { flat: true, tone: "moss" };
const masonry = (x, y, w, h, jade) => stonework(x, y, w, h, jade, jade ? MOSS : FLAT);
const timber = (x, y, w, h) => woodwork(x, y, w, h, FLAT);
const livingTimber = (x, y, w, h) => woodwork(x, y, w, h, MOSS);
const tiledRoof = (x, y, w, h, color) => roofTiles(x, y, w, h, color, FLAT);

function crescent(x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, Math.PI * 0.25, Math.PI * 1.75);
  ctx.quadraticCurveTo(x - radius * 0.2, y, x + radius * Math.SQRT1_2, y + radius * Math.SQRT1_2);
  ctx.fill();
}

function drawArcherSpecialization(t, x, y) {
  ctx.save();
  const frame = t.specialization === "thorn" ? livingTimber : timber;
  // Both paths keep the veteran archers' deck and firing positions.
  masonry(x - 20, y - 15, 40, 27, t.specialization === "thorn");
  for (const dx of [-16, 11]) frame(x + dx, y - 57, 5, 44);
  masonry(x - 12, y - 32, 24, 18, t.specialization === "thorn");
  insetWindow(x - 3, y - 26, 6, 9);
  frame(x - 24, y - 58, 48, 6);
  for (const dx of [-22, 20]) frame(x + dx, y - 69, 2, 11);
  line(ctx, x - 22, y - 69, x + 22, y - 69, "#c5ab7c", 1.1);
  if (t.specialization === "thorn") drawWeavers(t, x, y);
  else drawMoonShrine(t, x, y);
  ctx.restore();
}

// The Falcon Roost: a dead tree, bare and weathered, whose trunk forks into three limbs: a tall one, a middle one and a low
// one (always those three, ending where the falcons perch; how they bend on the way there is each tree's own). A lone falconer stands in a round crow's nest about the fork, and the falcons rest on the tips of the limbs, one each (see
// falconPerch). No two roosts are quite alike: each grows its own bends, twigs and wear when it is built.
// Its weathered bark: about hsl(31, 19%, 51%) in the light, darker in shade and darker again round the edge. Each tree's is a little
// warmer or greyer, paler or deeper, and stronger or flatter in contrast than the next (rolled apart from its shape).
function roostBark(seed) {
  const r = rng(seed), hue = 31 + (r() - 0.5) * 10, sat = 19 * (0.75 + r() * 0.55), lit = 51 + (r() - 0.5) * 9, depth = 0.85 + r() * 0.35;
  const tone = (s, l) => `hsl(${hue.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%)`;
  return { bark: tone(sat, lit), shade: tone(sat + 1, lit - 11 * depth), edge: tone(sat + 10, lit - 25 * depth), fissure: tone(sat + 4, lit - 19 * depth), ridge: tone(sat + 3, lit + 11) };
}
// The roots, the trunk and the three limbs, each a curve tapering from its thick end to its thin one:
// [from, bend, bend, to, widths, how far its bends may wander, how far its tip may]. The limbs keep their tips, where the falcons stand.
const ROOST_LIMBS = [
  [-2, -6, -8, 2, -12, 6, -19, 9, 6, 1.6, 3, 4.5], [2, -6, 8, 2, 13, 6, 21, 9, 6, 1.6, 3, 4.5], [-1, -4, -3, 4, -4, 7, -6, 11, 4, 1.4, 2.5, 3.5], [2, -4, 4, 5, 6, 7, 9, 11, 4, 1.4, 2.5, 3.5],
  [0, 5, -1.5, -12, 1.5, -30, 0, -46, 12.5, 9.5, 3.2, 0],
  [1, -42, 4, -56, 10, -70, 8, -88, 5.6, 2.4, 6, 0], [-2, -30, -8, -52, -18, -82, -13, -106, 7.2, 2.6, 5, 0], [2, -28, 5, -45, 20, -46, 33, -62, 5.6, 2.4, 4, 0],
  [2, -1, 8, -1, 13, 1, 19, 2, 5, 1.4, 1, 1.2], [-1, 2, -3, 8, -6, 12, -10, 16, 6, 1.6, 1.5, 2],   // two more roots, both lying on the ground: one running off to the right, one toward the viewer
];
// What grows from them: [which limb, how far along it, reach, widths, kind]. A twig may be missing; a stub is a limb long since snapped off; the lantern's twig is always there.
const TWIG = 0, STUB = 1, LANTERN_TWIG = 2;
const ROOST_TWIGS = [
  [6, 0.66, -11, -12, 2.6, 0.8, TWIG], [6, 0.42, -9, -8, 2, 0.7, TWIG], [6, 0.84, -7, -9, 1.6, 0.6, TWIG],
  [5, 0.84, 7, -8, 2, 0.7, TWIG], [5, 0.74, -6, -8, 1.8, 0.6, TWIG], [5, 0.62, 9, -6, 2, 0.8, LANTERN_TWIG],
  [7, 0.62, 6, 8, 2, 0.7, TWIG], [7, 0.36, 3, -8, 1.6, 0.6, TWIG],
  [4, 0.44, 8, -6, 3.2, 2.4, STUB], [6, 0.3, -6, -2, 2.6, 2, STUB],
];
// A worn wooden ladder: two crooked poles and rungs of the same old wood, none quite level, one or two snapped, with pale nicks where it has
// worn. Worked out once (r: the owner's own chance), then drawn each frame. half: half its width; first: its top rung; step: between rungs.
function roughLadder(r, x, top, bottom, half, first, step, rise = 0) {   // rise: for a ladder seen from its side, how much higher its far (right-hand) pole stands than its middle
  const ladder = new Path2D(), nicks = new Path2D(), n = Math.max(2, Math.round((bottom - top) / 9));
  for (const s of [-1, 1]) for (let i = 0; i <= n; i++) { const px = x + s * half + (i && i < n ? (r() - 0.5) * 0.9 : 0), py = top + (bottom - top) * i / n - s * rise; if (i) ladder.lineTo(px, py); else ladder.moveTo(px, py); }
  for (let yy = first; yy < bottom - 2; yy += step) {
    const a = (r() - 0.5) * 1.3, b = (r() - 0.5) * 1.3;
    if (r() < 0.14) { ladder.moveTo(x - half, yy + a + rise); ladder.lineTo(x - half + (2 + r()) * (rise ? 0.5 : 1), yy + a + rise * 0.4 + 1.3); }
    else { ladder.moveTo(x - half - 0.4, yy + a + rise); ladder.lineTo(x + half + 0.4, yy + b - rise); if (!rise && r() < 0.5) { const nx = x - half + 1 + r() * (half * 2 - 3); nicks.moveTo(nx, yy + (a + b) / 2); nicks.lineTo(nx + 1.2, yy + (a + b) / 2); } }
  }
  for (let i = 0; i < n; i++) { const s = i % 2 ? -1 : 1, nx = x + s * half, ny = top + 3 + r() * (bottom - top - 9) - s * rise; nicks.moveTo(nx, ny); nicks.lineTo(nx, ny + 1.5 + r() * 2); }
  return { ladder, nicks };
}
function drawLadder({ ladder, nicks }) {
  ctx.save(); ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = WOOD_EDGE; ctx.lineWidth = 1.9; ctx.stroke(ladder);
  ctx.strokeStyle = "#8b6b4a"; ctx.lineWidth = 1.1; ctx.stroke(ladder);
  ctx.strokeStyle = "#b89c78"; ctx.lineWidth = 0.45; ctx.stroke(nicks);
  ctx.restore();
}
// Which end of the deck the base tower's ladder stands off: 1 the right, -1 the left, 0 where there is none there (tier 1, the specializations).
// The right, unless its foot would land on a road there and the left is clearer. Worked out once per tower.
const ladderEnds = new WeakMap();
export function ladderEnd(t, lv) {
  if (lv < 2 || t.specialization) return 0;
  let end = ladderEnds.get(t);
  if (!end) {
    const foot = (s) => (map.paths?.length ? roadDistance({ x: t.x + s * 30 * depthScale(t.y), y: t.y + 3 }) : Infinity);
    ladderEnds.set(t, end = foot(1) < ROAD_EDGE + 6 && foot(-1) > foot(1) ? -1 : 1);
  }
  return end;
}
const towerLadders = new WeakMap();                                   // the base tower's ladder, worked out once per tower and tier
const roosts = new WeakMap();                                         // worked out once per tower
function roostTree(t) {
  let tree = roosts.get(t);
  if (tree) return tree;
  const r = rng(Math.floor((t.looks?.roof ?? 0) * 1e6) + t.spot * 131 + 7), sway = (by) => (r() - 0.5) * 2 * by;
  const tones = roostBark(Math.floor((t.looks?.roof ?? 0) * 1e6) + t.spot * 53 + 19);
  const wood = new Path2D(), lit = new Path2D(), marks = [], stubs = [], m = roostSide(t);
  const core = new Path2D(), rings = new Path2D(), own = {};         // core: the far side of each thick piece; rings: the bark round the trunk; own: the two outer limbs, each on its own   // m: -1 for a tree grown the other way round, its tall limb on the right
  const at = ([x0, y0, ax, ay, bx, by, x1, y1], u) => { const v = 1 - u; return [v * v * v * x0 + 3 * v * v * u * ax + 3 * v * u * u * bx + u * u * u * x1, v * v * v * y0 + 3 * v * v * u * ay + 3 * v * u * u * by + u * u * u * y1]; };
  function grow(curve, thick, thin, mine = null, flare = 0) {      // flare: how much it swells where it leaves the trunk
    const [x0, y0, ax, ay, bx, by, x1, y1] = curve, left = [], inner = [], right = [], mid = [], steps = 12;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, v = 1 - u, [cx, cy] = at(curve, u), px = t.x + cx, py = t.y + cy;
      let dx = 3 * v * v * (ax - x0) + 6 * v * u * (bx - ax) + 3 * u * u * (x1 - bx), dy = 3 * v * v * (ay - y0) + 6 * v * u * (by - ay) + 3 * u * u * (y1 - by);
      const length = Math.hypot(dx, dy) || 1; dx /= length; dy /= length;
      const half = (thick + (thin - thick) * u) / 2 * (i && i < steps ? 0.82 + r() * 0.36 : 1) * (1 + flare * v ** 2.5 * Math.min(1, u / 0.1));   // it starts inside the trunk, then swells as it leaves   // an uneven edge: old wood is lumpy
      const side = dy < 0 || (dy === 0 && dx > 0) ? 1 : -1;                                     // which way is the tree's left, whichever way the piece runs
      left.push([px + dy * half * side, py - dx * half * side]); right.push([px - dy * half * side, py + dx * half * side]);
      inner.push([px - dy * half * side * 0.15, py + dx * half * side * 0.15]); mid.push([px - dy * half * side * 0.5, py + dx * half * side * 0.5]);
      if (thick >= 9 && i > 1 && i < steps && i % 2 === 0) { rings.moveTo(px + dy * half * side, py - dx * half * side); rings.quadraticCurveTo(px, py + half * 0.6, px - dy * half * side, py + dx * half * side); }
      if (thick >= 3 && i && i < steps && r() < 0.75) {                                         // bark: dark fissures and paler weathered ridges, along the grain
        const across = (r() - 0.5) * 1.5 * half, reach = 1.5 + r() * 2.5, mx = px - dy * across, my = py + dx * across;
        marks.push([mx - dx * reach, my - dy * reach, mx + dx * reach, my + dy * reach, r() < 0.65 ? tones.fissure : tones.ridge, 0.7]);
        if (mine) mine.marks.push(marks[marks.length - 1]);
      }
    }
    for (const [path, far, near = left] of [[wood, right], [lit, inner], ...(thick >= 4 ? [[core, right, mid]] : []), ...(mine ? [[mine.wood, right], [mine.lit, inner], [mine.core, right, mid]] : [])]) {
      near.forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
      for (let i = far.length - 1; i >= 0; i--) path.lineTo(far[i][0], far[i][1]);
      path.closePath();
    }
    if (mine) {                                                        // its outline, left open where it grows out of the trunk, so no line cuts across the joint
      const crook = x1 > x0 ? [2, 1] : [1, 2];                         // the line on the side of the crook starts a little way out, the outer one at the trunk
      left.forEach(([px, py], i) => (i > crook[0] ? mine.edge.lineTo(px, py) : i === crook[0] && mine.edge.moveTo(px, py)));
      for (let i = right.length - 1; i >= crook[1]; i--) mine.edge.lineTo(right[i][0], right[i][1]);
      for (let i = 3; i <= steps; i++) (i > 3 ? mine.far.lineTo(left[i][0], left[i][1]) : mine.far.moveTo(left[i][0], left[i][1]));   // what is shaded when it stands back: all but the joint
      for (let i = steps; i >= 3; i--) mine.far.lineTo(right[i][0], right[i][1]);
      for (let i = 1; flare && i <= 4; i++) {                          // the collar: bark bunched up in creases round the joint, each sagging toward the trunk
        const [lx, ly] = left[i], [rx, ry] = right[i], sag = 2.6 - i * 0.35 + r() * 0.8, dx = (ry - ly), dy = (lx - rx), n = Math.hypot(dx, dy) || 1, u = 0.12 + r() * 0.1, v = 0.88 - r() * 0.1;
        const cx = (lx + rx) / 2 + dx / n * sag + (r() - 0.5), cy = (ly + ry) / 2 + dy / n * sag;
        mine.creases.moveTo(lx + (rx - lx) * u, ly + (ry - ly) * u); mine.creases.quadraticCurveTo(cx, cy, lx + (rx - lx) * v, ly + (ry - ly) * v);
      }
    }
  }
  let trunk;
  const limbs = ROOST_LIMBS.map(([x0, y0, ax, ay, bx, by, x1, y1, thick, thin, bend, tip], index) => {
    const k = index >= 8 ? 1 : m;                                    // the two roots that show depth run the same way on every tree
    let curve = [x0 * k, y0, ax * k + sway(bend), ay + sway(bend), bx * k + sway(bend), by + sway(bend), x1 * k + sway(tip), y1 + sway(tip)], wide = thick * (0.82 + r() * 0.36);
    const slim = thin * (0.85 + r() * 0.3);
    if (index === 4) trunk = { curve, thick: wide, thin: slim };
    if (index === 6 || index === 7) {                                // the two outer limbs grow from inside the trunk, wherever it has wandered to, and no wider than it there
      const [tx, ty] = at(trunk.curve, 0.76), off = (index === 7 ? 1.5 : -1.5) * m;
      curve = [tx + off, ty, curve[2] + tx, curve[3], curve[4], curve[5], curve[6], curve[7]];
      wide = Math.min(wide, (trunk.thick + (trunk.thin - trunk.thick) * 0.76) - 3.6);
    }
    grow(curve, wide, slim, index === 6 || index === 7 ? (own[index] = { wood: new Path2D(), lit: new Path2D(), core: new Path2D(), edge: new Path2D(), creases: new Path2D(), far: new Path2D(), marks: [] }) : null, index === 7 ? 0.65 : index === 6 ? 0.5 : 0);   // a stout tree or a spindly one
    return curve;
  });
  let lantern;
  for (const [limb, along, reachX, reachY, thick, thin, kind] of ROOST_TWIGS) {
    const long = kind === TWIG ? 0.7 + r() * 0.65 : 1;              // twigs of every length, and more of them missing
    const [sx, sy] = at(limbs[limb], Math.min(1, along + sway(kind === TWIG ? 0.09 : 0.05))), ex = sx + reachX * m * long + sway(kind === TWIG ? 4 : 1), ey = sy + reachY * long + sway(kind === TWIG ? 4 : 1);
    if (kind === TWIG && r() < 0.28) continue;
    grow([sx, sy, sx + (ex - sx) / 3 + sway(1.2), sy + (ey - sy) / 3 + sway(1.2), sx + (ex - sx) * 2 / 3 + sway(1.2), sy + (ey - sy) * 2 / 3 + sway(1.2), ex, ey], thick, thin);
    if (kind === STUB) stubs.push([t.x + ex, t.y + ey]);
    if (kind === LANTERN_TWIG) lantern = [t.x + ex, t.y + ey + 8];
  }
  const [hx, hy] = at(limbs[4], 0.48 + sway(0.08)), [bx, by] = at(limbs[4], 0.22 + sway(0.05)), flip = r() < 0.5 ? -1 : 1, lean = 0.5 + r() * 2;
  // The crow's nest: rough boards laid side by side, no two as wide or as long, so its round edge is ragged; split, nailed and butted
  const dl = -15 + sway(1.5), dr = 17 + sway(1.5), cx = t.x + (dl + dr) / 2 * m, top = t.y - FALCONER_DECK, rx = (dr - dl) / 2 + 3, ry = rx * 0.3;
  const deck = { cx, top, rx, ry, boards: [new Path2D(), new Path2D(), new Path2D()], under: new Path2D(), seams: new Path2D(), wear: new Path2D() };
  const cuts = [-1];
  while (cuts[cuts.length - 1] < 1) cuts.push(Math.min(1, cuts[cuts.length - 1] + 0.26 + r() * 0.16));
  if (cuts.length > 2 && 1 - cuts[cuts.length - 2] < 0.16) cuts.splice(-2, 1);
  for (let i = 0, was = null; i < cuts.length - 1; i++) {
    const b0 = cuts[i], b1 = cuts[i + 1], bm = (b0 + b1) / 2, w = Math.sqrt(1 - Math.min(0.72, bm * bm));
    const l = cx - rx * w * (0.9 + r() * 0.16), e = cx + rx * w * (0.9 + r() * 0.16), y0 = top + b0 * ry, y1 = top + b1 * ry, ym = (y0 + y1) / 2;
    deck.boards[Math.floor(r() * 3)].rect(l, y0, e - l, y1 - y0); deck.under.rect(l, y0, e - l, y1 - y0 + 2.6);
    if (was) { deck.seams.moveTo(Math.max(l, was[0]), y0); deck.seams.lineTo(Math.min(e, was[1]), y0); }
    if (r() < 0.5) { const jx = l + (e - l) * (0.3 + r() * 0.4); deck.seams.moveTo(jx, y0); deck.seams.lineTo(jx, y1); }   // two short boards butted end to end
    for (let n = 0; n < 2; n++) if (r() < 0.7) { const sx = l + (e - l) * (0.1 + r() * 0.6), sy = ym + (r() - 0.5) * 0.8; deck.wear.moveTo(sx, sy); deck.wear.lineTo(sx + 3 + r() * 6, sy + (r() - 0.5) * 0.5); }   // splits along the grain
    for (const nx of [l + 1.2, e - 1.8]) deck.wear.rect(nx, ym - 0.3, 0.6, 0.6);                                           // a nail at each end
    was = [l, e];
  }
  const { ladder, nicks } = roughLadder(r, t.x + 13.5, t.y - 45, t.y + 8, 2.5, t.y - 39, 7);
  roosts.set(t, tree = { core, rings, own, tones, wood, lit, marks, stubs, lantern, hollow: [t.x + hx - flip * lean, t.y + hy], bare: [t.x + bx + flip * 3, t.y + by], flip, deck, ladder, nicks });
  return tree;
}
function drawRoost(t, x, y) {
  const quarry = skillRank(t, "quarry"), rend = skillRank(t, "talonrend"), flight = skillRank(t, "huntingflight"), tree = roostTree(t);
  ctx.save();
  ctx.lineJoin = "round"; ctx.strokeStyle = tree.tones.edge; ctx.lineWidth = 1.8; ctx.stroke(tree.wood);     // one outline round the whole tree, with no seams where its pieces meet
  ctx.fillStyle = tree.tones.shade; ctx.fill(tree.wood);
  ctx.fillStyle = tree.tones.bark; ctx.fill(tree.lit);                                                           // lit from the left
  // Seen a little from above and from the right, like the buildings: the trunk is round (its far side in deeper shade, its bark ringing it),
  // the limb on the left stands back in shade and the one on the right comes forward, in front of the nest.
  const side = roostSide(t), back = side > 0 ? 6 : 7, fore = 13 - back;
  ctx.fillStyle = "rgba(30,20,10,0.16)"; ctx.fill(tree.core); ctx.strokeStyle = "rgba(50,36,22,0.38)"; ctx.lineWidth = 0.6; ctx.stroke(tree.rings);
  ctx.fillStyle = "rgba(24,16,8,0.2)"; ctx.fill(tree.own[back].far);
  for (const [x1, y1, x2, y2, color, width] of tree.marks) line(ctx, x1, y1, x2, y2, color, width);
  for (const [sx, sy] of tree.stubs) { ellipse(ctx, sx, sy, 2, 1.2, "#c7b392", tree.tones.edge, 0.5); ellipse(ctx, sx, sy, 0.9, 0.5, null, "#9c8763", 0.4); }   // pale heartwood where they broke: the cut face, seen from above
  const [hx, hy] = tree.hollow, [bx, by] = tree.bare, f = tree.flip;
  ellipse(ctx, hx, hy, 2.1, 4, "#35281f");                                                            // a hollow, and bare wood where the bark has come away
  poly(ctx, [[bx - f * 1.5, by - 5], [bx + f, by - 8], [bx + f * 1.5, by + 1], [bx - f, by + 4]], "#b9a688", "#6e5a45", 0.5);
  for (let i = 0; i < rend; i++) line(ctx, x + 1 + i * 2, y - 19, x + 2.5 + i * 2, y - 12, "#e6d6b8", 0.9);   // Talon Rend: gouges raked into the bark
  ctx.save(); ctx.translate(x, 0); ctx.scale(roostSide(t), 1); ctx.translate(-x, 0);                  // the ladder, the catch and the plank turn round with the tree
  drawLadder(tree);                                                                                   // a worn wooden ladder up to the nest
  for (let i = 0; i < quarry; i++) {                                                                  // Quarry: the day's catch hung under the plank
    const xx = x - 12 + i * 4;
    line(ctx, xx, y - 45, xx, y - 41, "#cdb98c", 0.7);
    ellipse(ctx, xx, y - 39, 1.6, 2.6, "#a8825a", "#6f5237", 0.6);
  }
  ctx.restore();
  // A round crow's nest of rough boards about the fork, seen from above, with a rope rail on short posts: the far half of the rail here, the near half after the falconer
  const { cx, top, rx, ry, boards, under, seams, wear } = tree.deck;
  const post = (a) => line(ctx, cx + Math.cos(a) * rx, top + Math.sin(a) * ry, cx + Math.cos(a) * rx, top + Math.sin(a) * ry - 6, WOOD_EDGE, 1.2);
  const rope = (from, to) => { ctx.strokeStyle = "#cdb98c"; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.ellipse(cx, top - 6, rx, ry, 0, from, to); ctx.stroke(); };
  ctx.lineJoin = "miter"; ctx.strokeStyle = WOOD_EDGE; ctx.lineWidth = 1.5; ctx.stroke(under);
  ctx.fillStyle = "#64492f"; ctx.fill(under);                                                         // the boards' ends and edges, below their tops
  ["#a98a69", "#93775a", "#b89b79"].forEach((tone, i) => { ctx.fillStyle = tone; ctx.fill(boards[i]); });
  ctx.strokeStyle = "#63482f"; ctx.lineWidth = 0.6; ctx.stroke(seams); ctx.strokeStyle = "rgba(74,50,30,0.75)"; ctx.lineWidth = 0.5; ctx.stroke(wear);
  rope(Math.PI, Math.PI * 2); for (const u of [0.15, 0.5, 0.85]) post(Math.PI + u * Math.PI);
  const limb = tree.own[fore];                                                                        // the forward limb passes in front of the nest, growing out of the trunk with no line across the joint
  ctx.lineJoin = ctx.lineCap = "round"; ctx.strokeStyle = tree.tones.edge; ctx.lineWidth = 1.8; ctx.stroke(limb.edge);
  ctx.fillStyle = tree.tones.shade; ctx.fill(limb.wood); ctx.fillStyle = tree.tones.bark; ctx.fill(limb.lit);
  ctx.fillStyle = "rgba(30,20,10,0.16)"; ctx.fill(limb.core);
  for (const [x1, y1, x2, y2, color, width] of limb.marks) line(ctx, x1, y1, x2, y2, color, width);
  ctx.strokeStyle = tree.tones.fissure; ctx.lineWidth = 0.7; ctx.stroke(limb.creases);
  const looks = t.looks ?? GHOST_LOOKS, who = looks.archers[0];
  drawArcherGirl(x, y - FALCONER_DECK, Math.cos(t.angle) >= 0 ? 1 : -1, t.anim, chosen(CREW_HAIR, who.hair), chosen(HAIR_STYLES, who.style), chosen(CREW_DRESSES, looks.dress)[0], t.angle, true, state.time - (t.lastShot ?? -99) > 2.5, x * 0.01, true);
  for (let i = 0; i < 3 && flight === 3; i++) poly(ctx, [[tree.lantern[0] - 7 + i * 2.5, tree.lantern[1] - 7], [tree.lantern[0] - 5.5 + i * 2.5, tree.lantern[1] - 2], [tree.lantern[0] - 8 + i * 2.5, tree.lantern[1] - 3]], "#e4d6b2", "#75583a", 0.5);   // Hunting Flight at full strength: three feathers tied by the lantern
  rope(0, Math.PI); for (const u of [0, 0.25, 0.5, 0.75, 1]) post(u * Math.PI);                       // the near half of the rail, in front of her
  lantern(tree.lantern[0], tree.lantern[1], x, 23, true);                                            // hung from a twig of the middle limb
  ctx.restore();
}

function drawWeavers(t, x, y) {
  const roots = skillRank(t, "deeproots"), barbs = skillRank(t, "barbedgrowth"), drift = skillRank(t, "seeddrift");
  for (const dx of [-27, 24]) livingTimber(x + dx, y - 91, 3, 37);
  tiledRoof(x, y - 92, 33, 19, "green");
  // Living vines climb the fixed trellis; leaves move lightly in the wind, never the load-bearing frame.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = "#667c48"; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(x + side * 24, y + 6);
    ctx.bezierCurveTo(x + side * 36, y - 25, x + side * 30, y - 47, x + side * 27, y - 91); ctx.stroke();
    line(ctx, x + side * 24 - 0.6, y - 12, x + side * 24 - 0.6, y - 23, "#a7af73", 0.7);
    for (let i = 0; i < 7; i++) {
      const yy = y - 8 - i * 12, xx = x + side * (25 + Math.sin(i * 2) * 3), sway = Math.sin(state.time * 1.6 + i + x) * 0.7;
      poly(ctx, [[xx, yy], [xx + side * (9 + sway), yy - 7], [xx + side * 8, yy - 1]], i % 2 ? "#7c9558" : "#a0af6f");
      line(ctx, xx + side, yy - 1, xx + side * 7, yy - 5, "#c0c691", 0.55);
      if (barbs && i % 2 === 0) poly(ctx, [[xx, yy + 2], [xx + side * (3 + barbs), yy - 1], [xx + side, yy + 4]], "#b9ab7c");
    }
  }
  livingTimber(x - 16, y + 5, 32, 6);
  for (let i = 0; i < 3 + roots; i++) {
    const xx = x - 12 + i * 5;
    ellipse(ctx, xx, y + 4, 3, 1.4, "#45543a");
    line(ctx, xx, y + 4, xx - 1, y - 1 - roots, "#97a969", 1);
  }
  lantern(x - 25, y - 45, x, 23, true);
  for (let i = 0; i < drift; i++) {
    const xx = x + 8 + i * 5;
    line(ctx, xx, y - 83, xx, y - 76, "#8e9569", 0.6);
    ellipse(ctx, xx, y - 74, 2, 3, "#c0bd8e");
  }
}

function drawMoonShrine(t, x, y) {
  const marks = skillRank(t, "lunarmarks"), thread = skillRank(t, "silverthread");
  for (const side of [-1, 1]) {
    const xx = x + side * 25;
    masonry(xx - 3, y - 91, 6, 38);
    line(ctx, xx - 1, y - 89, xx - 1, y - 57, "#dce0cd", 0.7);
  }
  tiledRoof(x, y - 95, 32, 19);
  timber(x - 26, y - 93, 52, 3);
  // The crescent is an actual silver bow mounted above the crew; its string recoils on a ricochet launch.
  const recoil = Math.max(0, 0.18 - (state.time - (t.moonFired ?? -99))) / 0.18;
  ctx.save(); ctx.translate(34, 9);
  line(ctx, x - 10, y - 69, x - 22, y - 64, "#8b9d97", 2);
  ctx.strokeStyle = "#bdcfd4"; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.arc(x, y - 77, 13, -Math.PI * 0.8, Math.PI * 0.8); ctx.stroke();
  ctx.strokeStyle = "#d7e6dc"; ctx.lineWidth = 0.65;
  ctx.beginPath(); ctx.moveTo(x - 10.5, y - 84.5); ctx.lineTo(x - 10.5 - recoil * 3, y - 77); ctx.lineTo(x - 10.5, y - 69.5); ctx.stroke();
  for (let i = 0; i <= marks; i++) {
    const xx = x - 12 + i * 8;
    poly(ctx, [[xx, y - 90], [xx + 1.6, y - 87], [xx, y - 84], [xx - 1.6, y - 87]], "#cedfdf");
  }
  circle(ctx, x + 1, y - 77, 2.1, "#e4efed");
  addLight(ctx, x + 1, y - 77, 23, "arc");
  ctx.restore();
  for (let i = 0; i < thread; i++) {
    const yy = y - 43 + i * 6;
    line(ctx, x - 12, yy, x + 12, yy, "#b4c4b9", 0.8);
    circle(ctx, x - 12, yy, 1.2, "#d5cfab"); circle(ctx, x + 12, yy, 1.2, "#d5cfab");
  }
}

// =====================================================================
//  ARCHER TOWER
// =====================================================================
export function drawArcherTower(t, x, y, lv) {
  const D = AD + Math.min(lv, 3) - 1, DX = D * SLANT, reach = 20 + Math.min(lv, 3) * 3;   // each tier is broader than the last (reach: half its deck), and as much deeper: the deck is square
  const h = archerHeight(lv), g = lv > 1 && !t.specialization ? 3 : 0, looks = t.looks ?? GHOST_LOOKS;   // g: how much farther out the rails and inner posts of tiers 2 and 3 stand than tier 1's (its height is already as much greater)
  const fx = x - DX / 2, fy = y + D / 2, bx = x + DX / 2, by = y - D / 2;
  if (t.specialization === "falcon") { drawRoost(t, x, y); return; }   // a tree of its own, with its own crew of one
  if (t.specialization) drawArcherSpecialization(t, x, y);
  else {
    // Seen a little from above and from the right, like the castles: the tower is D deep, standing evenly about its spot, so its
    // front frame sits down and to the left (fx, fy) and its back frame up and to the right (bx, by). The crew stands on the middle of the deck.
    if (lv === 1) {
      for (const dx of [-21, 9]) pad(bx + dx, by + 5);                 // each of the four posts stands on a stone of its own
      for (const dx of [-17, 13]) farBeam(bx + dx, by - h, 4, h + 5);
      brace(bx - 14, by - h + 6, bx + 14, by + 2, true); brace(bx + 14, by - h + 6, bx - 14, by + 2, true);
      for (const dx of [-15, 15]) brace(fx + dx, fy - h * 0.45, bx + dx, by - h * 0.45, dx < 0);   // a tie from each front post to the one behind it
      for (const dx of [-21, 9]) pad(fx + dx, fy + 5);
      for (const dx of [-17, 13]) beam(fx + dx, fy - h, 4, h + 5);
      brace(fx - 14, fy - h + 6, fx + 14, fy + 2); brace(fx + 14, fy - h + 6, fx - 14, fy + 2);
    } else {
      if (lv === 3) block(fx - 25 - 3 * SLANT, fy - 13, 50, 27, true, D + 6);   // tier 3's base is broader and deeper than the frame all round, so no post stands on its edge
      else block(fx - 21 - 2 * SLANT, fy - 14, 42, 27, true, D + 4);   // tier 2's too, by less
      for (const dx of [-13 - g, 8 + g]) farBeam(bx + dx, by - h, 5, h - 16);
      if (lv === 3) {                                                // six posts carry the deck: the stone core with its window (reveal and sill), a pair rising out of its top, and an outer pair from the base
        for (const dx of [-21.5, 17.5]) farBeam(bx + dx, by - h, 4, h - 16);
        block(fx - 16, fy - h + 18, 32, h - 34, false, D);
        rect(ctx, fx - 3, fy - 26, 6, 10, "#27332f", STONE_EDGE, 0.9); rect(ctx, fx - 2.5, fy - 25.5, 1.2, 9, "#8e897e"); rect(ctx, fx - 2.5, fy - 17.6, 5, 1.1, "#d0cbbf");
        for (const dx of [-16, 11]) beam(fx + dx, fy - h, 5, 18);
        for (const dx of [-21.5, 17.5]) beam(fx + dx, fy - h, 4, h - 16);
        for (const s of [-1, 1]) brace(fx + s * 20, fy - h + 12, fx + s * 27, fy - h + 1);   // a knee brace out to each end of the deck
        beam(fx - 22, fy - h + 12, 44, 3.5);                         // and a rail tying all four front posts together
      } else {
        brace(bx + 9 + g, by - h + 5, bx - 9 - g, by - 18, true);
        for (const dx of [-13 - g, 8 + g]) beam(fx + dx, fy - h, 5, h - 16);
        brace(fx - 9 - g, fy - h + 5, fx + 9 + g, fy - 18);
      }
    }
    let rungs = towerLadders.get(t);                                  // a worn ladder up to the deck: at tier 1 at its front, down to the grass between the sills; at tiers 2 and 3 off its right-hand end (below)
    if (!rungs || rungs.lv !== lv || rungs.fx !== fx || rungs.fy !== fy) {
      const top = fy - h + 2, bottom = fy + 9, side = [fy - h - 8.5 - D / 2, fy + 7];   // side: the middle of that ladder, from the deck's end to the ground beside the base
      // The ladder stands off the deck's right-hand end, unless its foot would land on a road there and the left is clearer: then it stands off the left-hand end
      const end = ladderEnd(t, lv) || 1;
      rungs = { lv, fx, fy, end, ...(lv > 1 ? roughLadder(wear(fx + 3, fy), fx + end * (reach + 8) + DX / 2, side[0], side[1], DX * 0.4, side[0] + 7, 6, D * 0.4)
        : roughLadder(wear(fx + 3, fy), fx, top, bottom, 3.5, bottom - 4 - 6 * Math.floor((bottom - 6 - top) / 6), 6)) };
      towerLadders.set(t, rungs);
    }
    if (lv === 1) drawLadder(rungs);
    const deck = fy - h - 6;             // the deck: wider at tier 3, to carry the roof posts. Its right-hand end, its planked top, its front
    sideFace(fx + reach, deck, 6, "#7a543b", WOOD_EDGE, D);
    topFace(fx - reach, deck, reach * 2, "#b98f6c", WOOD_EDGE, D);
    const dr = wear(fx, deck), seams = new Path2D(), marks = new Path2D();   // rough planks: no two as wide, some paler or darker, split, nicked, knotted and nailed
    for (let a = fx - reach, b; a < fx + reach - 1; a = b) {
      b = Math.min(fx + reach, a + 5 + dr() * 4); if (fx + reach - b < 3) b = fx + reach;
      if (dr() < 0.45) poly(ctx, [[a, deck], [b, deck], [b + DX, deck - D], [a + DX, deck - D]], dr() < 0.5 ? "rgba(60,36,18,0.13)" : "rgba(255,236,200,0.12)");
      if (b < fx + reach) { const j = (dr() - 0.5) * 0.7; seams.moveTo(b, deck - 0.5); seams.lineTo(b + DX + j, deck - D + 0.5); }
      const m = (a + b) / 2, u = 0.2 + dr() * 0.4, v = u + 0.15 + dr() * 0.25;                       // a split along the grain
      if (dr() < 0.6) { marks.moveTo(m + DX * u, deck - D * u); marks.lineTo(m + DX * v, deck - D * v); }
      if (dr() < 0.3) { const k = 0.25 + dr() * 0.5; marks.rect(m + DX * k - 0.5, deck - D * k - 0.4, 1, 0.8); }   // a knot
      for (const e of [0.12, 0.88]) marks.rect(m + DX * e - 0.3, deck - D * e - 0.3, 0.6, 0.6);     // a nail at each end
    }
    ctx.strokeStyle = "#7d5a3f"; ctx.lineWidth = 0.8; ctx.stroke(seams); ctx.strokeStyle = "rgba(84,56,34,0.7)"; ctx.lineWidth = 0.6; ctx.stroke(marks);
    beam(fx - reach, deck, reach * 2, 6);
    if (lv > 1) {                                                    // the ladder stands off one end of the deck, seen from its side (its far pole higher, its rungs running back), with a rough board across the gap
      const e = rungs.end, a = fx + e * (reach - 1), b = fx + e * (reach + 9.5), u0 = 0.12, u1 = 0.88, at = (xx, u, drop = 0) => [xx + DX * u, deck - D * u + drop];
      poly(ctx, [at(a, u0), at(b, u0 + 0.03), at(b, u0 + 0.03, 1.6), at(a, u0, 1.6)], "#7a543b", WOOD_EDGE, 0.7);                 // its front edge
      if (e > 0) poly(ctx, [at(b, u0 + 0.03), at(b - 0.5, u1), at(b - 0.5, u1, 1.6), at(b, u0 + 0.03, 1.6)], "#64452f", WOOD_EDGE, 0.7);     // its end (hidden on the left)
      poly(ctx, [at(a, u0), at(b, u0 + 0.03), at(b - 0.5 * e, u1), at(a, u1 - 0.04)], "#b08a68", WOOD_EDGE, 0.7);                 // its top: two planks, not quite square, split and nailed
      line(ctx, ...at(a, 0.5), ...at(b - 0.2 * e, 0.47), "#7d5a3f", 0.6);
      line(ctx, ...at(a + 2 * e, 0.3), ...at(a + 5.5 * e, 0.31), "rgba(84,56,34,0.7)", 0.5); line(ctx, ...at(a + 3.5 * e, 0.7), ...at(a + 7 * e, 0.69), "rgba(84,56,34,0.7)", 0.5);
      for (const [xx, u] of [[a + 1.2 * e, 0.28], [a + 1.2 * e, 0.72], [b - 1.6 * e, 0.28], [b - 1.6 * e, 0.72]]) rect(ctx, at(xx, u)[0] - 0.3, at(xx, u)[1] - 0.3, 0.6, 0.6, "#5e432e");
      for (const [u, tip] of [[0.9, 0.4], [0.1, -0.3]]) {              // two sticks side by side from the stone base out to the ladder's foot, one to each pole (the far one first), to steady it
        const x0 = e > 0 ? fx + (lv === 3 ? 25 : 21) + DX * u : fx - (lv === 3 ? 25 + 3 * SLANT : 21 + 2 * SLANT);   // on the left they come out from behind the base's front edge
        const x1 = fx + e * (reach + 8.5) + DX * u, yy = fy - 2 - D * u;
        line(ctx, x0, yy, x1, yy + tip, WOOD_EDGE, 1.9); line(ctx, x0, yy, x1, yy + tip, "#8b6b4a", 1.1);
      }
      drawLadder(rungs);
    }
    for (const dx of [-20 - g, 18 + g]) farBeam(bx + dx, by - h - 15, 2.4, 9);   // the far rail and the two side rails (the near one is drawn over the crew's feet, below)
    rail(bx - 21 - g, by - h - 15, bx + 21 + g, by - h - 15);
    for (const dx of [-18.8 - g, 19.2 + g]) rail(fx + dx, fy - h - 15, bx + dx, by - h - 15);
    if (lv === 3) {
      for (const dx of [-27, 24]) farBeam(bx + dx, by - h - 38, 3, 32);
      for (const dx of [-27, 24]) beam(fx + dx, fy - h - 44, 3, 38);
      hipRoof(x, y - h - 43, 33, 21, chosen(ROOFS, looks.roof), D);
      pennant(x, y - h - 78, 15, chosen(ROOFS, looks.roof), x);       // a flag on the roof's tip, the size of tier 2's
    }
    if (lv === 2) pennant(bx - 20 - g, by - h - 31, 16, chosen(ROOFS, looks.roof), x);   // the pennant flies the colour the roof will have
    if (lv === 3) fineLantern(fx + 19 + g, fy - h + 1, x); else lantern(fx + 19 + g, fy - h - 2, x, 22, true);
  }
  const dir = Math.cos(t.angle) >= 0 ? 1 : -1, idle = state.time - (t.lastShot ?? -99) > 2.5;
  const dresses = chosen(CREW_DRESSES, looks.dress);
  const slots = archerSlots(lv, !t.specialization);
  for (let i = slots.length - 1; i >= 0; i--) {                   // back to front: the third archer stands behind the first two
    const s = slots[i], who = looks.archers[i];
    drawArcherGirl(x + s.dx, y - h - 6 + s.dy, dir, t.shooter === i ? t.anim : 0, chosen(CREW_HAIR, who.hair), chosen(HAIR_STYLES, who.style), dresses[i], t.angle, lv === 3, idle, i * 2.1 + x * 0.01);
  }
  if (!t.specialization) {                                         // the near rail, in front of the crew's feet
    for (const dx of [-20 - g, 18 + g]) beam(fx + dx, fy - h - 15, 2.4, 9);
    rail(fx - 21 - g, fy - h - 15, fx + 21 + g, fy - h - 15);
  }
}

// A tower's looks are picked by chance when it is built (see createTower) and never change: its roof has one colour,
// its crew wears another in three close shades, and each archer has her own hair colour and style.
const chosen = (list, chance) => list[Math.floor(chance * list.length)];
const GHOST_LOOKS = { roof: 0, dress: 0, archers: [0, 1, 2].map(() => ({ hair: 0, style: 0 })) };   // the build-menu ghost has no looks yet
const ROOFS = [   // each: the tiles, the lines between their courses, the outline
  ["#c9503a", "#a83f2d", "#8f3626"],   // terracotta
  ["#5f7f9c", "#4d6a85", "#3f566d"],   // slate blue
  ["#4f7a52", "#3f6443", "#325036"],   // pine green
  ["#d2a84a", "#b58c36", "#8f6d28"],   // straw
  ["#6b6f78", "#575b63", "#44474e"],   // charcoal
  ["#3f8f87", "#327770", "#285e59"],   // teal
];
const CREW_HAIR = ["#5d4037", "#3e2723", "#2b2422", "#7b4a2a", "#a5502c", "#d98a3d", "#f0b84a", "#e6d9b8"];   // brown, dark brown, black, chestnut, auburn, ginger, blonde, platinum
// Each style draws the hair behind the head (she faces right; sway is the wind): the cap over the top of the head is shared.
const HAIR_STYLES = [
  (hair, sway) => ellipse(ctx, -5 + sway, -16.5, 2, 3.5, hair),                                                                                   // ponytail
  (hair) => circle(ctx, -3.6, -22.2, 2.4, hair),                                                                                                  // bun
  (hair, sway) => { ellipse(ctx, -3.4 + sway * 0.4, -15, 2.7, 5.6, hair); },                                                                      // long, down her back
  (hair, sway) => { circle(ctx, -4.7, -16.6, 1.6, hair); circle(ctx, -5 + sway * 0.5, -14.2, 1.4, hair); circle(ctx, -5.2 + sway, -12, 1.2, hair); },   // braid
  (hair) => ellipse(ctx, -2.4, -17.2, 3, 4, hair),                                                                                                // bob
];
const CREW_DRESSES = [
  ["#2e7d32", "#388e3c", "#1b5e20"],   // forest green
  ["#b03a3a", "#bd4646", "#9b3131"],   // soft crimson
  ["#3f6fa8", "#4a7cb6", "#345f93"],   // denim
  ["#00796b", "#00897b", "#00695c"],   // teal
  ["#e08a1e", "#ef9a2b", "#c97612"],   // amber
  ["#e6dcc3", "#f1e9d2", "#d6caa9"],   // ivory
];
// Every dress is outlined in a darker shade of its own colour, as the tower's materials are.
const DRESS_EDGE = new Map(CREW_DRESSES.flat().map((color) => [color, "#" + [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * 0.6).toString(16).padStart(2, "0")).join("")]));

const CREW_SCALE = 1.07;   // the archers stand about 20 world pixels tall, nearer the other towers' crews, on a tower drawn at ARCHER_ART_SCALE
// A small archer girl standing with her feet at (px, py). anim > 0 = just fired. A falconer also holds up a gloved arm.
// When idle she shifts her weight and lets her bow hang loose.
function drawArcherGirl(px, py, dir, anim, hair, style, dress, angle, fire = false, idle = false, seed = 0, falconer = false) {
  const T = state.time + seed;
  const bob = idle ? Math.sin(T * 2) * 0.6 : 0;
  const hairSway = Math.sin(T * 2.6) * 0.6;
  ctx.save();
  ctx.translate(px, py - bob);
  ctx.scale(dir * CREW_SCALE, CREW_SCALE);
  line(ctx, -2, 0, -2, -5 + bob, "#5d4037", 2);
  line(ctx, 2, 0, 2, -5 + bob, "#5d4037", 2);
  poly(ctx, [[-4.5, -5], [4.5, -5], [3, -12], [-3, -12]], dress, DRESS_EDGE.get(dress), 0.8);
  rect(ctx, -3, -15, 6, 3.5, dress);
  rect(ctx, -3.5, -12, 7, 1.5, "#4e342e");
  rect(ctx, -5.5, -16, 2.5, 7, "#6d4c41");
  line(ctx, -4.5, -16, -4.5, -19, "#eeeeee", 1);
  if (falconer) { line(ctx, -3, -14, -7.5, -18.5, "#ffcc80", 1.8); line(ctx, -6.5, -17.5, -9.5, -20.5, "#6d4c41", 3); }   // her other arm is raised, in the leather glove the falcons land on
  circle(ctx, -0.5, -19, 4.4, hair);
  style(hair, hairSway);
  circle(ctx, 0, -18.5, 3.8, "#ffcc80");
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -18.5, 3.9, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  // Bow arm: aimed at the target, or hanging loose and swaying when nothing is about
  let a;
  if (idle && anim <= 0) a = 0.75 + Math.sin(T * 1.3) * 0.08;
  else { a = dir === 1 ? angle : Math.PI - angle; a = Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(a), Math.cos(a)))); }
  ctx.save();
  ctx.translate(0, -13);
  ctx.rotate(a);
  const drawn = anim > 0.25;
  line(ctx, 0, 0, 7, 0, "#ffcc80", 2);
  ctx.strokeStyle = "#6d4c41"; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(7, 0, 7, -1.25, 1.25); ctx.stroke();
  const ex = 7 + 7 * Math.cos(1.25), ey = 7 * Math.sin(1.25);
  ctx.strokeStyle = "#eeeeee"; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(ex, -ey);
  if (drawn) ctx.lineTo(1, 0); ctx.lineTo(ex, ey); ctx.stroke();
  if (drawn) {
    line(ctx, 1, 0, 15, 0, "#cfd8dc", 1.2);
    if (fire) { circle(ctx, 16, 0, 3, "rgba(255,152,0,0.8)"); circle(ctx, 16, -0.5, 1.5, "#ffeb3b"); addLight(ctx, 16, 0, 9, "flame"); }
  }
  ctx.restore();
  ctx.restore();
}

// Tier 3's lantern: larger and finer than the plain one, on a chain, with a brass cap and finial, a tapered glass between brass bars and a red tassel. It glows further.
function fineLantern(x, y, seed) {
  const flicker = Math.sin(state.time * 8 + seed) * 0.15 + Math.sin(state.time * 13 + seed) * 0.07, BRASS = "#a8843a", BRASS_EDGE = "#5f4719";
  const reach = 17 + flicker * 6, halo = ctx.createRadialGradient(x, y, 0.5, x, y, reach);
  halo.addColorStop(0, "rgba(255,226,146,0.95)"); halo.addColorStop(0.4, "rgba(255,206,112,0.46)"); halo.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, reach, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#4c544f"; ctx.lineWidth = 0.6; ctx.beginPath();                                   // the chain
  for (const yy of [-12.4, -10.9, -9.4]) { ctx.moveTo(x + 0.6, y + yy); ctx.ellipse(x, y + yy, 0.6, 0.9, 0, 0, Math.PI * 2); }
  ctx.stroke();
  poly(ctx, [[x - 5.4, y - 5], [x - 3.2, y - 6.3], [x - 1, y - 8.2], [x + 1, y - 8.2], [x + 3.2, y - 6.3], [x + 5.4, y - 5]], BRASS, BRASS_EDGE, 0.6);   // the cap, swept out at its eaves
  line(ctx, x - 3.6, y - 6, x + 3.6, y - 6, "#d8b866", 0.5);
  circle(ctx, x, y - 8.7, 1, "#d8b866");
  poly(ctx, [[x - 3.6, y - 5], [x + 3.6, y - 5], [x + 2.7, y + 5], [x - 2.7, y + 5]], "#f3bf63", BRASS_EDGE, 0.6);          // the glass, narrowing downward
  ellipse(ctx, x, y - 0.2, 2.1, 4, "#ffe8a4"); ellipse(ctx, x, y + 0.9, 1.1, 2.4 + flicker * 1.5, "#fffbe2");            // the glow inside and the flame
  for (const u of [-1, -0.34, 0.34, 1]) line(ctx, x + u * 3.6, y - 5, x + u * 2.7, y + 5, u * u === 1 ? BRASS_EDGE : "rgba(122,92,36,0.75)", u * u === 1 ? 0.8 : 0.55);   // brass bars
  line(ctx, x - 3.1, y, x + 3.1, y, "rgba(122,92,36,0.6)", 0.5);
  rect(ctx, x - 3.5, y + 5, 7, 1.6, BRASS, BRASS_EDGE, 0.6);                                           // the foot, a drop under it and a tassel that stirs
  poly(ctx, [[x - 1.6, y + 6.6], [x + 1.6, y + 6.6], [x, y + 8.6]], BRASS, BRASS_EDGE, 0.5);
  const stir = Math.sin(state.time * 2.1 + seed) * 0.6;
  line(ctx, x, y + 8.6, x + stir, y + 12, "#b5483a", 1.1); circle(ctx, x, y + 8.9, 0.7, "#d8b866");
  addLight(ctx, x, y, 31 + flicker, "lantern");
}
function pennant(x, y, length, [color, , edge], seed) {
  rect(ctx, x - 1, y, 2, length, WOOD_EDGE);
  const wave = Math.sin(state.time * 5 + seed) * 2;
  poly(ctx, [[x + 1, y], [x + 12, y + 3 + wave], [x + 8, y + 7 + wave], [x + 1, y + 9]], color, edge, 0.8);
}

// The base tower's materials: flat fills, one shaded side and a dark outline of the same hue, as the rest of the map.
// Nothing is drawn thinner than about a screen pixel, so the tower stays crisp at its small size.
const STONE_EDGE = "#5f5a53", WOOD_EDGE = "#5e432e";
const outline = (x, y, w, h, color, width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "miter"; ctx.strokeRect(x, y, w, h); };
// A little wear, the same every frame because it is rolled from where the piece stands: stained and cracked stone with
// moss at its foot, nicked and knotted timber, a few weathered tiles.
const wear = (x, y) => rng(Math.floor(x * 7 + y * 13));
function stone(x, y, w, h, footing = false) {                      // rough masonry, like the castle's: sides that step in and out a little with each course, beds that waver, stones of no two lengths
  const rows = Math.max(1, Math.round(h / 6)), step = h / rows, r = wear(x, y), right = [], left = [], shade = [[x + w * 0.7, y]];
  for (let i = 0; i < rows; i++) {
    const a = (r() - 0.5) * 0.45, b = (r() - 0.5) * 0.45, top = y + i * step, end = top + step;
    right.push([x + w + a, top], [x + w + a, end]); left.unshift([x + b, end], [x + b, top]); shade.push([x + w + a, top], [x + w + a, end]);
  }
  const shape = right.concat(left);
  poly(ctx, shape, "#b3aea2");
  shade.push([x + w * 0.7, y + h]); poly(ctx, shade, "#948f84");     // the shaded side
  for (let i = 0; i < 2; i++) {                                      // a couple of darker, stained blocks
    const row = Math.floor(r() * rows), bx = x + (row % 2 ? 4 : 8) + Math.floor(r() * Math.max(1, (w - 12) / 8)) * 8;
    rect(ctx, bx, y + row * step, Math.min(8, x + w - bx), step, "rgba(70,62,50,0.16)");
  }
  ctx.strokeStyle = "#7f7a70"; ctx.lineWidth = 0.8; ctx.beginPath();
  for (let i = 0; i < rows; i++) {
    const top = y + i * step;
    if (i) { ctx.moveTo(x + 1, top + (r() - 0.5) * 0.4); ctx.lineTo(x + w * (0.35 + r() * 0.3), top + (r() - 0.5) * 0.4); ctx.lineTo(x + w - 1, top + (r() - 0.5) * 0.4); }   // the bed under the course above
    for (let xx = x + 3.5 + r() * 5; xx < x + w - 3; xx += 6 + r() * 4) { ctx.moveTo(xx + (r() - 0.5) * 0.35, top + 0.8); ctx.lineTo(xx + (r() - 0.5) * 0.35, top + step - 0.8); }
  }
  ctx.stroke();
  let cx = x + w * (0.2 + r() * 0.5), cy = y + 1;                      // a crack wandering down from the top
  for (let i = 0; i < 3; i++) { const nx = cx + (r() - 0.5) * 5, ny = cy + h * (0.12 + r() * 0.12); line(ctx, cx, cy, nx, ny, "#6c675f", 0.8); cx = nx; cy = ny; }
  ctx.fillStyle = "rgba(60,54,46,0.32)"; ctx.beginPath();            // weather: pits in the faces, and corners knocked off where two stones meet
  for (let i = 0, n = Math.round(w * h / 90); i < n; i++) { const px = x + 2 + r() * (w - 4), py = y + 1.5 + r() * (h - 3); ctx.rect(px, py, 0.7 + r() * 0.8, 0.7 + r() * 0.6); }
  for (let i = 0, n = rows > 1 ? 3 : 0; i < n; i++) { const px = x + 3 + r() * (w - 6), py = y + (1 + Math.floor(r() * (rows - 1))) * step, d = 1.2 + r() * 1.2; ctx.moveTo(px - d, py); ctx.lineTo(px + d, py); ctx.lineTo(px + (r() - 0.5) * d, py + (r() < 0.5 ? -d : d) * 0.8); ctx.closePath(); }
  ctx.fill();
  if (h >= 12) for (let i = 0; i < 2; i++) ellipse(ctx, x + 4 + r() * (w - 8), y + 2 + r() * (h * 0.6), 2 + r() * 2.5, 1 + r() * 1.2, i ? "rgba(186,190,150,0.4)" : "rgba(122,140,84,0.32)");   // patches of lichen
  if (footing) for (let i = 0; i < 3; i++) ellipse(ctx, x + 2 + r() * (w - 4), y + h - 1, 2.5 + r() * 3, 1.4 + r(), "#6f8f4c");   // moss creeping up from the grass
  poly(ctx, shape, null, STONE_EDGE, 0.9);
  if (h >= 12) {                                                     // creepers climbing the stone, drawn over its edge: a wandering stem, leaves either side of it
    const dark = new Path2D(), pale = new Path2D();
    ctx.strokeStyle = "#47702f"; ctx.lineWidth = 0.8; ctx.lineJoin = "round"; ctx.beginPath();
    for (let v = 0, vines = footing ? 2 : 1; v < vines; v++) {
      let vx = x + (v ? w * (0.62 + r() * 0.3) : w * (0.06 + r() * 0.22)), vy = y + h + (footing ? -1 : 0);
      const reach = h * (0.45 + r() * 0.45), lean = (r() - 0.5) * 0.5;
      ctx.moveTo(vx, vy);
      for (let n = Math.max(3, Math.round(reach / 3.2)), k = 0; k < n; k++) {
        vx = Math.min(x + w - 1.5, Math.max(x + 1.5, vx + (r() - 0.5 + lean) * 2.6)); vy -= reach / n; ctx.lineTo(vx, vy);
        const side = k % 2 ? 1 : -1, lr = 1 + r() * 0.7, leaf = r() < 0.45 ? pale : dark, lx = vx + side * (1.2 + r()), ly = vy + (r() - 0.5);
        leaf.moveTo(lx + lr, ly); leaf.ellipse(lx, ly, lr, lr * 0.75, side * 0.5, 0, Math.PI * 2);
      }
    }
    ctx.stroke(); ctx.fillStyle = "#4f8234"; ctx.fill(dark); ctx.fillStyle = "#74a84a"; ctx.fill(pale);
  }
}
function beam(x, y, w, h) {
  rect(ctx, x, y, w, h, "#a37858");
  if (w > h) rect(ctx, x, y + h * 0.55, w, h * 0.45, "#875f44"); else rect(ctx, x + w * 0.55, y, w * 0.45, h, "#875f44");   // the shaded side
  if (Math.max(w, h) >= 20 && Math.min(w, h) >= 3) {                 // nicks along the grain and a knot, on the big timbers only
    const r = wear(x, y), along = w > h;
    for (let i = 0; i < 3; i++) {
      const u = 0.1 + r() * 0.7, v = 0.2 + r() * 0.6, len = 3 + r() * 4;
      if (along) line(ctx, x + w * u, y + h * v, x + w * u + len, y + h * v, "#6f4f38", 0.8); else line(ctx, x + w * v, y + h * u, x + w * v, y + h * u + len, "#6f4f38", 0.8);
    }
    const u = 0.15 + r() * 0.7;
    circle(ctx, along ? x + w * u : x + w * 0.4, along ? y + h * 0.4 : y + h * u, 0.9, "#6f4f38");
  }
  outline(x, y, w, h, WOOD_EDGE, 0.85);
}
function brace(x1, y1, x2, y2, far = false) { line(ctx, x1, y1, x2, y2, far ? "#4b3525" : WOOD_EDGE, 3.3); line(ctx, x1, y1, x2, y2, far ? "#76553d" : "#946a4c", 1.8); }
// The base tower's depth: how far its back stands behind its front (up AD, right AX), and the pieces that show it.
const AD = 8, AX = AD * SLANT;
const topFace = (x0, y0, w, fill, edge, d = AD) => poly(ctx, [[x0, y0], [x0 + w, y0], [x0 + w + d * SLANT, y0 - d], [x0 + d * SLANT, y0 - d]], fill, edge, 0.85);
const sideFace = (xr, y0, h, fill, edge, d = AD) => poly(ctx, [[xr, y0], [xr + d * SLANT, y0 - d], [xr + d * SLANT, y0 - d + h], [xr, y0 + h]], fill, edge, 0.85);
const farBeam = (x, y, w, h) => { beam(x, y, w, h); rect(ctx, x, y, w, h, "rgba(46,30,16,0.24)"); };   // a timber of the back frame, in shade
const rail = (x1, y1, x2, y2) => { line(ctx, x1, y1, x2, y2, WOOD_EDGE, 2.4); line(ctx, x1, y1 - 0.2, x2, y2 - 0.2, "#c29c78", 1.2); };
function pad(x, y) {                                                // a small stone under one post (which stands 4 to 8 right of x, its foot at y, on the middle of the stone's top): PW wide, PH high, PAD deep
  const PW = 9, PH = 3.5, PAD = 4, px = PAD * SLANT, x0 = x + 6 - PW / 2 - px / 2, top = y + PAD / 2 - 0.5;
  poly(ctx, [[x0 + PW, top], [x0 + PW + px, top - PAD], [x0 + PW + px, top - PAD + PH], [x0 + PW, top + PH]], "#857f75", STONE_EDGE, 0.85);
  poly(ctx, [[x0, top], [x0 + PW, top], [x0 + PW + px, top - PAD], [x0 + px, top - PAD]], "#cbc6ba", STONE_EDGE, 0.85);
  stone(x0, top, PW, PH, true);
}
function block(x, y, w, h, footing = false, AD = 8) {             // AD: how deep it is (the tower's own depth unless given)
  const AX = AD * SLANT;                        // a block of stone: its shaded right-hand side, its pale top, its face. The side and the top are as worn as the face
  const r = wear(x + 3, y + 1), rows = Math.max(1, Math.round(h / 6)), step = h / rows;
  sideFace(x + w, y, h, "#857f75", STONE_EDGE, AD);
  ctx.strokeStyle = "#6c675f"; ctx.lineWidth = 0.8; ctx.beginPath();
  for (let i = 0; i < rows; i++) {
    const top = y + i * step, u = 0.3 + r() * 0.4;                     // each course's bed, and one joint in it
    if (i) { ctx.moveTo(x + w, top + (r() - 0.5) * 0.3); ctx.lineTo(x + w + AX, top - AD + (r() - 0.5) * 0.3); }
    if (step > 4) { ctx.moveTo(x + w + AX * u, top - AD * u + 1); ctx.lineTo(x + w + AX * u, top - AD * u + step - 1); }
  }
  ctx.stroke();
  topFace(x, y, w, "#cbc6ba", STONE_EDGE, AD);
  ctx.strokeStyle = "#a39e92"; ctx.beginPath();                      // the top's stones: a wavering bed along it, joints running back across it
  if (w > 20) { ctx.moveTo(x + AX * 0.5 + 1, y - AD * 0.5 + (r() - 0.5) * 0.4); ctx.lineTo(x + w * 0.5 + AX * 0.5, y - AD * 0.5 + (r() - 0.5) * 0.4); ctx.lineTo(x + w + AX * 0.5 - 1, y - AD * 0.5 + (r() - 0.5) * 0.4); }
  for (let xx = x + 3.5 + r() * 4; xx < x + w - 3; xx += 6 + r() * 4) { const far = r() < 0.5 || w <= 20, u0 = w <= 20 ? 0 : far ? 0.5 : 0, u1 = w <= 20 ? 1 : far ? 1 : 0.5; ctx.moveTo(xx + AX * u0, y - AD * u0 - (u0 ? 0 : 0.6)); ctx.lineTo(xx + AX * u1 + (r() - 0.5) * 0.3, y - AD * u1 + (u1 === 1 ? 0.6 : 0)); }
  ctx.stroke();
  ctx.fillStyle = "rgba(60,54,46,0.28)"; ctx.beginPath();            // pits in both
  for (let i = 0, n = Math.round(w / 7); i < n; i++) { const u = 0.15 + r() * 0.7; ctx.rect(x + 2 + r() * (w - 4) + AX * u, y - AD * u, 0.8 + r() * 0.8, 0.6 + r() * 0.4); }
  for (let i = 0, n = Math.round(h / 6); i < n; i++) { const u = 0.15 + r() * 0.7; ctx.rect(x + w + AX * u, y - AD * u + 1.5 + r() * (h - 3), 0.7 + r() * 0.6, 0.7 + r() * 0.7); }
  ctx.fill();
  if (w > 20) for (let i = 0; i < 2; i++) { const u = 0.2 + r() * 0.6; ellipse(ctx, x + 4 + r() * (w - 8) + AX * u, y - AD * u, 2 + r() * 2.5, 0.8 + r() * 0.7, i ? "rgba(111,143,76,0.5)" : "rgba(150,160,110,0.45)"); }   // moss and lichen lying on the top
  stone(x, y, w, h, footing);
}
// A tiled roof coming to a point, seen from above and from the right: its front slope (eave from fl to fr) and its shaded right-hand slope (eave from fr back to br)
function hipRoof(x, y, halfWidth, height, [tiles, courses, edge], depth = AD) {
  const RD = depth + 3, RX = RD * SLANT, top = [x, y - height], fl = [x - halfWidth - RX / 2, y + RD / 2], fr = [x + halfWidth - RX / 2, y + RD / 2], br = [x + halfWidth + RX / 2, y - RD / 2];
  const at = (c, u, v) => [c[0] + (top[0] - c[0]) * u, c[1] + (top[1] - c[1]) * v];
  const up = (p, c) => { p.quadraticCurveTo(...at(c, 0.22, 0.1), ...at(c, 0.5, 0.48)); p.quadraticCurveTo(...at(c, 0.84, 0.87), ...top); };   // a swept hip, from an eave corner up to the point
  const down = (p, c) => { p.quadraticCurveTo(...at(c, 0.84, 0.87), ...at(c, 0.5, 0.48)); p.quadraticCurveTo(...at(c, 0.22, 0.1), ...c); };
  const course = (a, b, f) => line(ctx, ...at(a, 1 - f * 0.9, 1 - f), ...at(b, 1 - f * 0.9, 1 - f), courses, 0.9);
  ctx.lineJoin = "round";
  const side = new Path2D(); side.moveTo(...fr); up(side, fr); down(side, br); side.closePath();
  ctx.fillStyle = tiles; ctx.fill(side); ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fill(side);
  for (const f of [0.42, 0.72]) course(fr, br, f);
  ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke(side);
  const front = new Path2D(); front.moveTo(...fl); up(front, fl); down(front, fr); front.closePath();
  ctx.fillStyle = tiles; ctx.fill(front);
  ctx.save(); ctx.clip(front);                                       // a few weathered tiles
  for (let i = 0, r = wear(x, y); i < 4; i++) rect(ctx, x + (r() - 0.5) * halfWidth * 1.3, fl[1] - (height + RD / 2) * (0.08 + r() * 0.6), 4 + r() * 3, 3, i % 2 ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.13)");
  ctx.restore();
  for (const f of [0.42, 0.72]) course(fl, fr, f);
  ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke(front);
}

export function drawBramblePatches(tower) {
  if (tower.specialization !== "thorn") return;
  const spec = specializationDef(tower), barbs = skillRank(tower, "barbedgrowth");
  ctx.save();
  for (const patch of tower.patches || []) {
    const growth = Math.min(1, patch.age / spec.growth), radius = patch.radius * (0.2 + growth * 0.8);
    reachOval(ctx, patch.x, patch.y, radius, "rgba(78,114,47,0.14)", state.selected === tower.spot ? "rgba(178,209,119,0.65)" : null, 1);
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4 + tower.spot, reach = radius * (0.35 + i % 4 * 0.18);
      const dx = Math.cos(angle), dy = Math.sin(angle), x = patch.x + dx * reach * REACH_WIDE, y = patch.y + dy * reach * REACH_WIDE * SPOT_SQUASH;
      ctx.strokeStyle = i % 2 ? "#5f7a3d" : "#748b49"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(patch.x + dx * 4, patch.y + dy * 4);
      ctx.quadraticCurveTo(x - dy * 7, y + dx * 7 - 4 * growth, x, y); ctx.stroke();
      poly(ctx, [[x, y], [x - dx * 5 - dy * 4, y - dy * 5 + dx * 4], [x + dx * 3, y + dy * 3]], barbs ? "#a59a68" : "#92ad5c", "#4d6634", 0.5);
      if (barbs && i % 2 === 0) line(ctx, x - dx * 3, y - dy * 3, x - dy * (3 + barbs), y + dx * (3 + barbs), "#cbbd89", 1);
    }
  }
  ctx.restore();
}

// A falcon at rest stands upright on the tip of its limb, feet at (x, y) and as large as its tree is drawn, looking out from the tree; now and then it turns its head.
function drawPerchedFalcon(x, y, dir, phase, depth) {             // phase runs on at 2 a second while it stands, so each bird keeps its own time
  const look = Math.sin(phase * 0.35) > 0.6 ? -1 : 1;
  const breath = Math.sin(phase * 1.5), sway = Math.sin(phase * 0.45) * 0.25;                            // it breathes, and shifts its weight from foot to foot
  const cock = Math.max(0, Math.sin(phase * 0.23 + 1) - 0.75) * 4 * 0.3 * look;                          // now and then it cocks its head
  const flick = Math.max(0, Math.sin(phase * 0.31 + 2) - 0.85) / 0.15 * Math.sin(phase * 6) * 0.22;      // ... flicks its tail
  const rouse = Math.max(0, Math.sin(phase * 0.17 + 4) - 0.9) / 0.1 * Math.abs(Math.sin(phase * 5));     // ... or rouses, shaking its wing loose
  const blink = (phase * 0.37 + Math.sin(phase * 0.11) * 2) % 1 < 0.045;
  ctx.save(); ctx.translate(x, y); ctx.scale(dir * ROOST_ART_SCALE * depth, ROOST_ART_SCALE * depth);   // the size of the tree it stands on
  ctx.save(); ctx.translate(-1, -2.4); ctx.rotate(flick); ctx.translate(1, 2.4);
  poly(ctx, [[-1.4, -3], [-3.4, 3.6], [-0.8, 2.8], [0.6, -2]], "#806044", "#5a4330", 0.5);            // the tail, hanging behind the limb
  ctx.restore();
  for (const dx of [-0.9, 0.9]) line(ctx, dx, -1.6, dx, 0, "#d9a441", 0.9);                             // its feet on the wood
  ctx.translate(sway, -rouse * 0.4);
  ellipse(ctx, 0, -6.4, 3.1 + breath * 0.1 + rouse * 0.3, 5.3 + breath * 0.12, "#bd9a65", "#694d37", 0.7);
  ellipse(ctx, 1, -5.6, 1.9 + breath * 0.08, 3.8, "#e4d6b2");
  for (const dy of [-6.8, -5, -3.2]) line(ctx, 0.2, dy, 1.9, dy, "#b89a70", 0.5);                       // a barred breast
  poly(ctx, [[-2.6 - rouse * 0.5, -9.6], [-3.5 - rouse * 1.3, -3.4], [-1.7 - rouse * 0.9, 0.4], [-0.5, -5.4]], "#9c7a4e", "#694d37", 0.5);       // the folded wing
  ctx.translate(0.6, -12.3 - breath * 0.15); ctx.rotate(cock);                                          // the head, on its own pivot
  circle(ctx, 0, 0, 2.5, "#eadbb8", "#75583a", 0.6);
  ctx.fillStyle = "#806044"; ctx.beginPath(); ctx.arc(0, 0, 2.5, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();   // a dark cap
  if (blink) line(ctx, look * 0.6, -0.3, look * 1.6, -0.3, "#31271e", 0.5); else circle(ctx, look * 1.1, -0.3, 0.6, "#31271e");
  poly(ctx, [[look * 2.3, -0.1], [look * 4.2, 0.8], [look * 2.3, 1.4]], "#bd914d");
  ctx.restore();
}

export function drawArcherAir(tower) {
  if (!tower.falcons?.length && !tower.moonMarks?.size) return;
  ctx.save();
  for (const [index, bird] of (tower.falcons || []).entries()) {
    const flying = bird.target || bird.returning;
    if (!flying) { drawPerchedFalcon(bird.x, bird.y, (index === 1 ? 1 : -1) * roostSide(tower), bird.phase + index * 2, depthScale(tower.y)); continue; }
    const aim = bird.target || falconPerch(tower, index);
    const angle = flying ? Math.atan2(aim.y - bird.y, aim.x - bird.x) : 0;
    const wing = flying ? 5 + Math.sin(bird.phase) * 5 : 2;
    ctx.save(); ctx.translate(bird.x, bird.y); ctx.rotate(angle); ctx.scale(ROOST_ART_SCALE, ROOST_ART_SCALE);
    poly(ctx, [[-2, -1], [-8, -wing - 2], [2, -4], [5, -1]], "#bd9a65", "#694d37", 0.8);
    poly(ctx, [[-2, 1], [-8, wing + 2], [2, 4], [5, 1]], "#decb9d", "#75583a", 0.8);
    ellipse(ctx, 0, 0, 5, 2.5, "#e4d6b2", "#75583a", 0.7);
    poly(ctx, [[-4, -1.5], [-10, -2], [-9, 2], [-4, 1.5]], "#806044");
    circle(ctx, 4, -0.5, 2.4, "#eadbb8"); circle(ctx, 4.8, -1.2, 0.6, "#31271e");
    poly(ctx, [[6, -1], [9, 0], [6, 1]], "#bd914d");
    ctx.restore();
  }
  for (const [enemy, life] of tower.moonMarks || []) {
    if (enemy.dead || enemy.reached) continue;
    ctx.globalAlpha = Math.min(1, life);
    crescent(enemy.x, enemy.y - enemy.def.size - (enemy.def.flying ? 18 : 0) - 8, 5, "#d3e4ff");
  }
  ctx.restore();
}

export function drawMoonShot(shot) {
  ctx.save();
  shot.trail.forEach((point, index) => {
    ctx.globalAlpha = (index + 1) / shot.trail.length * 0.45;
    circle(ctx, point.x, point.y, 1.4, "#b9d4ff");
  });
  ctx.globalAlpha = 1;
  const angle = Math.atan2(shot.ty - shot.y, shot.tx - shot.x), dx = Math.cos(angle), dy = Math.sin(angle), y = shot.y - shot.z;
  line(ctx, shot.x - dx * 9, y - dy * 9, shot.x + dx * 6, y + dy * 6, "#cbdcf2", 1.5);
  poly(ctx, [[shot.x + dx * 10, y + dy * 10], [shot.x + dx * 4 - dy * 2.5, y + dy * 4 + dx * 2.5], [shot.x + dx * 4 + dy * 2.5, y + dy * 4 - dx * 2.5]], "#f3f7ff");
  line(ctx, shot.x - dx * 8, y - dy * 8, shot.x - dx * 12 - dy * 3, y - dy * 12 + dx * 3, "#7ca4d5", 1.5);
  ctx.restore();
}

export function drawArmorRend(enemy) {
  if (!enemy.armorRend) return;
  const x = enemy.x + enemy.def.size * 0.5 + 4, y = enemy.y - enemy.def.size * 0.6 - (enemy.def.flying ? 18 : 0);
  for (let i = 0; i < 3; i++) line(ctx, x - 3 + i * 3, y + 3, x + i * 3, y - 3, "#edc786", 1.3);
}
