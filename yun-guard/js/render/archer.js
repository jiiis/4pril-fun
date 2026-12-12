import { ctx, rect, circle, ellipse, poly, line, createCanvas, withCtx } from "./gfx.js";
import { state } from "../state.js";
import { SPOT_SQUASH, REACH_WIDE, SLANT } from "../config.js";
import { rng } from "../util.js";
import { addLight } from "./lights.js";
import { depthScale } from "./scenery.js";
import { lantern } from "./tower-materials.js";
import { specializationDef, skillRank, archerHeight, crewSlots, clearSide, ARCHER_ART_SCALE, ROOST_ART_SCALE, falconPerch, roostSide, FALCONER_DECK, MOON_DECK, MOON_UPPER, MOON_PIN, MOON_SIZE, moonAim, moonAxes } from "../towers.js";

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
    { ladder.moveTo(x - half - 0.4, yy + a + rise); ladder.lineTo(x + half + 0.4, yy + b - rise); if (!rise && r() < 0.5) { const nx = x - half + 1 + r() * (half * 2 - 3); nicks.moveTo(nx, yy + (a + b) / 2); nicks.lineTo(nx + 1.2, yy + (a + b) / 2); } }
  }
  for (let i = 0; i < n; i++) { const s = i % 2 ? -1 : 1, nx = x + s * half, ny = top + 3 + r() * (bottom - top - 9) - s * rise; nicks.moveTo(nx, ny); nicks.lineTo(nx, ny + 1.5 + r() * 2); }
  return { ladder, nicks };
}
// A ladder seen from its side stands off a deck's end with a board bridging the gap. Its near pole (the left-hand one) stands in front of the board and its far
// pole behind it: so the board is drawn, then the ladder, then the board once more over everything to the right of the near pole.
function boardOverLadder(board, nearX) { ctx.save(); ctx.beginPath(); ctx.rect(nearX + 1.5, -1e5, 2e5, 2e5); ctx.clip(); board(); ctx.restore(); }
function drawLadder({ ladder, nicks }) {
  ctx.save(); ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = WOOD_EDGE; ctx.lineWidth = 1.9; ctx.stroke(ladder);
  ctx.strokeStyle = "#8b6b4a"; ctx.lineWidth = 1.1; ctx.stroke(ladder);
  ctx.strokeStyle = "#b89c78"; ctx.lineWidth = 0.45; ctx.stroke(nicks);
  ctx.restore();
}
// Which end of the deck the base tower's ladder stands off: 1 the right, -1 the left, 0 where there is none there (tier 1, the specializations).
// The left whenever the road lies nearer the tower's right-hand side than its left (see clearSide).
export const ladderEnd = (t, lv) => (lv < 2 || (t.specialization && t.specialization !== "moon") ? 0 : clearSide(t));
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
  drawArcherGirl(x, y - FALCONER_DECK, t.angle === -Math.PI / 2 ? -clearSide(t) : Math.cos(t.angle) >= 0 ? 1 : -1, t.anim, chosen(CREW_HAIR, who.hair), chosen(HAIR_STYLES, who.style), chosen(CREW_DRESSES, looks.roof)[0], t.anim > 0 ? t.bowAngle ?? t.angle : t.angle, true, state.time - (t.lastShot ?? -99) > 2.5, x * 0.01, true);
  for (let i = 0; i < 3 && flight === 3; i++) poly(ctx, [[tree.lantern[0] - 7 + i * 2.5, tree.lantern[1] - 7], [tree.lantern[0] - 5.5 + i * 2.5, tree.lantern[1] - 2], [tree.lantern[0] - 8 + i * 2.5, tree.lantern[1] - 3]], "#e4d6b2", "#75583a", 0.5);   // Hunting Flight at full strength: three feathers tied by the lantern
  rope(0, Math.PI); for (const u of [0, 0.25, 0.5, 0.75, 1]) post(u * Math.PI);                       // the near half of the rail, in front of her
  lantern(tree.lantern[0], tree.lantern[1], x, 23, true);                                            // hung from a twig of the middle limb
  ctx.restore();
}

// The Thornweavers: a timber post standing over a thorn cart. The cart carries, on uprights, a middle
// deck where the thorn is wound on a roller into tight bundles (the roller's wheel stands out past the post's right-hand side, by the
// ladder). A spring pole stepped into the cart's outrigger is hauled in over the cart by a windlass at the far end of the top deck and let go, to throw a
// bundle onto the road. Two archers keep the pole's end of the deck; the third of the crew works the windlass at the other.
// Everything that stands still is drawn once into a picture of its own (see thornPicture); only the pole, its rope, the crew and the lantern are drawn every frame.
const THORN_REACH = 29, THORN_POLE = [-36, -2, -38, -40, -41, -80, -44, -112];   // half the top deck; the pole at rest, from its foot (on the cart bed's outrigger) to its tip, about the back frame: it stands leaning a little away from the cart
const THORN_WIND = 1.5, THORN_HOLD = 0.25, THORN_SPRING = 0.6, THORN_FLIGHT = 0.7;   // seconds: to haul the pole back, to hold it there, for it to spring and settle, for a bundle to reach the road from the moment the pole is let go
const THORN_BOUNCE = 0.2, THORN_GRAVITY = 1100;                              // seconds a landed bundle takes to hop to rest; how fast a thrown one falls (world pixels a second, each second)
const THORN_DRAW = 1.15, THORN_LEAVES = 0.07;                                 // how far its tip is bent over the cart when hauled right back (radians); how long after it is let go the bundle leaves it, as it whips through where it stands at rest
const poleBend = (c) => { const tau = THORN_SPRING - c.sprung; return c.sprung > 0 ? Math.exp(-6 * tau) * Math.cos(22 * tau) : c.wind >= 1 ? 1 : 1 - (1 - c.wind) ** 2; };   // 1 hauled right back, 0 at rest. The hauling slows as the pole stiffens; let go, it whips past rest and settles
const POLE_BARK = ["#8a6f52", "#a88c6a", "#4f3b28"], ROPE = "#cdb98c", ROPE_EDGE = "#8f7d55", THORN_EDGE = "#3f321c";
const LEAVES = ["#6f9446", "#93b25c", "#557a38"];
const MAIN_CTX = ctx;                                                        // the game's own canvas: the only place the cart's picture is used
const carts = new WeakMap();                                                 // per tower: how far its pole is wound, and the picture of its standing parts

function leaf(px, py, ang, len, tone = 0) {
  const c = Math.cos(ang), s = Math.sin(ang), w = len * 0.36, p = new Path2D();
  p.moveTo(px, py); p.quadraticCurveTo(px + c * len * 0.45 - s * w, py + s * len * 0.45 + c * w, px + c * len, py + s * len);
  p.quadraticCurveTo(px + c * len * 0.45 + s * w, py + s * len * 0.45 - c * w, px, py);
  ctx.fillStyle = LEAVES[tone]; ctx.fill(p); ctx.strokeStyle = "#3f5a28"; ctx.lineWidth = 0.5; ctx.stroke(p);
}
function spike(px, py, ang, len) {
  const c = Math.cos(ang), s = Math.sin(ang);
  poly(ctx, [[px - s * 1.1, py + c * 1.1], [px + c * len, py + s * len], [px + s * 1.1, py - c * 1.1]], "#c9b88a", "#6f6340", 0.45);
}
function fascine(r, cx, cy, len, rad) {   // cut thorn bound into a bundle with two ropes: a tangle of thorny stems, pinched where the ropes bite, ragged at both ends
  const x0 = cx - len / 2, top = [], bottom = [];
  [[0, 0.55], [0.12, 1.02], [0.27, 0.8], [0.42, 1.1], [0.58, 1.06], [0.73, 0.8], [0.88, 1.02], [1, 0.55]].forEach(([u, k], i) => {
    const jx = i % 7 ? (r() - 0.5) * 1.2 : 0;
    top.push([x0 + len * u + jx, cy - rad * k * (0.92 + r() * 0.18)]); bottom.push([x0 + len * u + jx, cy + rad * k * (0.92 + r() * 0.18)]);
  });
  poly(ctx, top.concat(bottom.slice().reverse()), "#4a4a2b", THORN_EDGE, 0.7);
  ctx.lineCap = "round";
  for (let i = 0, n = Math.round(len * rad / 5); i < n; i++) {         // the stems: long, crossing, none quite straight, green wood among the brown
    const px = x0 + r() * len, py = cy + (r() - 0.5) * rad * 1.5, a = (r() - 0.5) * 0.7, half = 2.5 + r() * 4, dx = Math.cos(a) * half, dy = Math.sin(a) * half;
    ctx.strokeStyle = ["#8d7a55", "#6b5a3c", "#7a8a4a", "#5f7a3d", "#a39468", "#566b36"][Math.floor(r() * 6)]; ctx.lineWidth = 0.6 + r() * 0.5;
    ctx.beginPath(); ctx.moveTo(Math.max(x0 - 2.5, px - dx), py - dy); ctx.quadraticCurveTo(px, py + (r() - 0.5) * 2, Math.min(x0 + len + 2.5, px + dx), py + dy); ctx.stroke();
  }
  for (let i = 0; i < len / 4; i++) {                                // stem ends sticking out of both ends
    const sd = i % 2 ? 1 : -1, px = sd < 0 ? x0 + 0.5 : x0 + len - 0.5, yy = cy + (r() - 0.5) * rad, ex = px + sd * (1.5 + r() * 3), ey = yy + (r() - 0.5) * 3.5;
    line(ctx, px, yy, ex, ey, r() < 0.5 ? "#6b5a3c" : "#5f7a3d", 0.8); spike(ex, ey, (sd > 0 ? 0 : Math.PI) + (r() - 0.5) * 1.6, 2);
  }
  for (let i = 0; i < len / 2.2; i++) {                              // thorns standing out all round it, and a few among the stems
    const px = x0 + 1 + r() * (len - 2), side = r() < 0.5 ? -1 : 1, edge = r() < 0.72;
    spike(px, cy + side * rad * (edge ? 0.9 : r() * 0.6), side * (Math.PI / 2 + (r() - 0.5) * 1.3), edge ? 2 + r() * 1.3 : 1.6);
  }
  for (let i = 0; i < len / 7; i++) leaf(x0 + 1 + r() * (len - 2), cy + (r() - 0.5) * rad * 1.6, r() * 6.28, 2.6 + r() * 1.4, Math.floor(r() * 3));   // a few leaves still on
  for (const u of [0.27, 0.73]) { line(ctx, x0 + len * u, cy - rad * 0.86, x0 + len * u, cy + rad * 0.86, ROPE_EDGE, 2); line(ctx, x0 + len * u, cy - rad * 0.86, x0 + len * u, cy + rad * 0.86, ROPE, 1); }
  ctx.lineCap = "butt";
}
function cartWheel(cx, cy, R, far = false) {
  ctx.lineCap = "butt";
  for (const [c, w] of [[WOOD_EDGE, 3.4], [far ? "#76553d" : "#946a4c", 1.9]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 4 + 0.2, dx = Math.cos(a) * R, dy = Math.sin(a) * R;
    line(ctx, cx - dx, cy - dy, cx + dx, cy + dy, WOOD_EDGE, 1.9); line(ctx, cx - dx, cy - dy, cx + dx, cy + dy, far ? "#76553d" : "#a37858", 0.9);
  }
  circle(ctx, cx, cy, 2.4, "#6f4f38", WOOD_EDGE, 0.6);
}
function roundPole(x0, y0, x1, y1, w) {
  ctx.lineCap = "round";
  line(ctx, x0, y0, x1, y1, WOOD_EDGE, w + 1.5); line(ctx, x0, y0, x1, y1, "#946a4c", w); line(ctx, x0 - w * 0.22, y0, x1 - w * 0.22, y1, "#b08a68", w * 0.3);
  ctx.lineCap = "butt";
}
function stake(x0, y0, x1, y1, w = 3, far = false) {   // a sharpened stake, its point pale where it was cut
  const dx = x1 - x0, dy = y1 - y0, n = Math.hypot(dx, dy) || 1, px = -dy / n * w / 2, py = dx / n * w / 2, mx = x0 + dx * 0.72, my = y0 + dy * 0.72;
  poly(ctx, [[x0 + px, y0 + py], [mx + px, my + py], [x1, y1], [mx - px, my - py], [x0 - px, y0 - py]], far ? "#76553d" : "#946a4c", WOOD_EDGE, 0.7);
  poly(ctx, [[mx + px, my + py], [x1, y1], [mx - px, my - py]], far ? "#b7a37c" : "#dcc9a2", WOOD_EDGE, 0.5);
}
const along = ([x0, y0, ax, ay, bx, by, x1, y1], u) => { const v = 1 - u; return [v * v * v * x0 + 3 * v * v * u * ax + 3 * v * u * u * bx + u * u * u * x1, v * v * v * y0 + 3 * v * v * u * ay + 3 * v * u * u * by + u * u * u * y1]; };
// The pole's line: the curve it has at rest, bent over by `bend` radians at its tip (stiff at its foot, whippy toward its tip) without growing or shrinking. Each point: x, y, the way the pole runs there.
function poleLine(curve, bend) {
  const N = 16, line = [];
  let prev = along(curve, 0), px = prev[0], py = prev[1];
  for (let i = 1; i <= N; i++) {
    const q = along(curve, i / N), a = Math.atan2(q[1] - prev[1], q[0] - prev[0]) + bend * ((i - 0.5) / N) ** 1.6, len = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    if (i === 1) line.push([px, py, a]);
    px += Math.cos(a) * len; py += Math.sin(a) * len; line.push([px, py, a]); prev = q;
  }
  return line;
}
function springPole(seed, points) {   // a green pole, thick at its foot and whippy at its tip, in its bark
  const r = rng(seed), [fill, lit, edge] = POLE_BARK, L = [], R = [], M = [], N = points.length - 1;
  points.forEach(([px, py, a], i) => {
    const dx = Math.cos(a), dy = Math.sin(a), half = (5.6 - 3.4 * i / N) / 2 * (i && i < N ? 0.85 + r() * 0.3 : 1);
    L.push([px + dy * half, py - dx * half]); R.push([px - dy * half, py + dx * half]); M.push([px, py, dx, dy, half]);
  });
  const shape = L.concat(R.slice().reverse());
  poly(ctx, shape, fill);
  poly(ctx, L.concat(L.map(([lx, ly], i) => [lx + (M[i][0] - lx) * 0.55, ly + (M[i][1] - ly) * 0.55]).reverse()), lit);
  for (let i = 2; i < N - 1; i += 2) { const [px, py, dx, dy, half] = M[i]; line(ctx, px - dx * 1.6 + dy * half * 0.2, py - dy * 1.6 - dx * half * 0.2, px + dx * 1.6 - dy * half * 0.3, py + dy * 1.6 + dx * half * 0.3, edge, 0.5); }
  poly(ctx, shape, null, edge, 0.85);
}

// How far the pole is wound: the crew hauls it back, holds it a moment and lets it go for as long as the brambles are growing or at work, and holds it where it is otherwise (a new tower's stands hauled back, ready).
function cartState(t) {
  let c = carts.get(t);
  if (!c) carts.set(t, c = { wind: 1, sprung: 0, turn: 0, at: state.time, thrown: -99, throws: 0, to: null, tip: [0, 0], key: "", seen: "", laid: new WeakSet() });
  const dt = Math.min(0.1, Math.max(0, state.time - c.at)), patches = t.patches || [], growth = specializationDef(t).growth; c.at = state.time;
  const fresh = patches.find((p) => p.age < growth * 0.2 && !c.laid.has(p));   // a trap just begun: its bundle is thrown at once, wherever the pole is, to land as the trap starts to spread
  const fling = (p) => { c.wind = 0; c.sprung = THORN_SPRING; c.thrown = state.time; c.to = { x: p.x, y: p.y }; };
  if (fresh) { c.laid.add(fresh); fling(fresh); }
  else if (c.sprung > 0) c.sprung = Math.max(0, c.sprung - dt);
  else if (patches.length && (state.time - (t.brambleHit ?? -99) < 1.2 || patches.some((p) => p.age < growth))) {
    c.wind += dt / THORN_WIND;
    if (c.wind >= 1 + THORN_HOLD / THORN_WIND) fling(patches[c.throws++ % patches.length]);
  }
  return c;
}

// The standing parts are drawn once into a picture at exactly the size and place they have on screen, and that picture is
// drawn each frame after. While the view is moving (or the tower is rising out of the ground) they are drawn directly instead,
// and the picture is made again once the view has stood still for a frame: nothing is ever shown scaled or softened.
// (While the cart rocks, the picture made for it standing still is drawn turned with it, for those few frames, rather than made again.)
let rocking = null;                                                  // while a rocking cart is being drawn: the view as it was before the cart was turned
function thornRock(t) {
  const c = carts.get(t), tau = c ? THORN_SPRING - c.sprung : 0;
  return c?.sprung > 0 ? clearSide(t) * 0.018 * Math.exp(-5 * tau) * Math.sin(24 * tau) : 0;   // it kicks back from the pole, then rocks to rest
}
function thornPicture(c, look, left, top, wide, high, draw) {   // look: whatever else the picture depends on; the rest: the room it takes, in the units being drawn in
  const m = rocking || ctx.getTransform(), key = [m.a, m.d, m.e, m.f, look].join();
  if (rocking && c.key === key && ctx === MAIN_CTX) { const now = ctx.getTransform(); ctx.save(); ctx.setTransform(now.multiply(m.inverse())); ctx.drawImage(c.canvas, c.x0, c.y0); ctx.restore(); return; }
  if (rocking) { draw(); return; }
  if (ctx !== MAIN_CTX || m.b || m.c || !(m.a > 0 && m.d > 0)) { draw(); return; }
  if (c.key !== key) {
    if (c.seen !== key) { c.seen = key; draw(); return; }
    const x0 = Math.floor(m.a * left + m.e), y0 = Math.floor(m.d * top + m.f), w = Math.ceil(m.a * wide) + 2, h = Math.ceil(m.d * high) + 2;
    if (!c.canvas || c.canvas.width !== w || c.canvas.height !== h) { c.canvas = createCanvas(w, h); c.pen = c.canvas.getContext("2d"); }
    else { c.pen.setTransform(1, 0, 0, 1, 0, 0); c.pen.clearRect(0, 0, w, h); }
    c.pen.setTransform(m.a, 0, 0, m.d, m.e - x0, m.f - y0);
    withCtx(c.pen, draw);
    c.key = key; c.x0 = x0; c.y0 = y0;
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(c.canvas, c.x0, c.y0); ctx.restore();
}

function thornCartParts(t, x, y, fx, fy, bx, by, h, D, s) {   // s: 1 as described above; -1 the other way round, the pole on the right and the ladder on the left
  const DX = D * SLANT, deck = fy - h - 6, reach = THORN_REACH, seed = Math.floor(x * 3 + y * 7), r = rng(seed + 5);
  const X = (dx) => fx + s * dx, XW = (dx, w) => (s > 0 ? fx + dx : fx - dx - w);   // a point, and the left-hand edge of something w wide, on whichever side they fall
  for (const dx of [-23, 21]) farBeam(bx + dx, by - h, 4, h + 5);   // the post: four timbers standing on the ground about the cart
  cartWheel(bx + s * 13, by + 1, 8, true); wheelStones(bx + s * 13, by + 10, true);   // (the other far wheel is under the pole's outrigger, drawn with it)
  cartAxle(X(13), fy, bx + s * 13, by);
  line(ctx, bx - s * 31, by - 1, bx + s * 13, by - 1, WOOD_EDGE, 3); line(ctx, bx - s * 31, by - 1, bx + s * 13, by - 1, "#76553d", 1.7);   // the undercarriage: an axle for each pair of wheels, and a pole along each side from wheel to wheel, just above their centres
  line(ctx, X(-31), fy + 1, X(13), fy + 1, WOOD_EDGE, 3.2); line(ctx, X(-31), fy + 1, X(13), fy + 1, "#946a4c", 1.8);
  if (s > 0) sideFace(fx + 22, fy - 7, 3.5, "#7a543b", WOOD_EDGE, D);
  const foot = s > 0 ? bx + THORN_POLE[0] : bx - DX - THORN_POLE[0];   // the pole's foot
  // The cart's bed runs on past its end as an outrigger, over the cart's wheels at that end and propped at its outer end: one deck of
  // old boards, no two alike, split, gouged, stained and scuffed pale where loads have been dragged over them. The pole's foot is stepped into the outrigger, between two cleats
  farBeam(s > 0 ? bx - 43 : bx + 40.4, by - 4, 2.6, 14); beam(XW(-43, 2.6), fy - 4, 2.6, 16);
  cartWheel(bx - s * 31, by + 1, 8, true); wheelStones(bx - s * 31, by + 10, true);
  cartAxle(fx - s * 31, fy, bx - s * 31, by);
  topFace(XW(-44, 66), fy - 7, 66, "#a98a69", WOOD_EDGE, D); wornBoards(XW(-44, 66), fy - 7, 66, D, seed + 41);
  rect(ctx, foot - 5.5, by + THORN_POLE[1] - 6, 11, 4, "#76553d", WOOD_EDGE, 0.7);
  if (s < 0) sideFace(fx + 44, fy - 7, 3.5, "#7a543b", WOOD_EDGE, D);
  beam(XW(-44, 22), fy - 7, 22, 3.5);
  beam(fx - 22, fy - 7, 44, 3.5);
  // The lowest third of the way up to the top deck stands empty: only the uprights that carry the middle deck, four at the back and four at the front
  for (const dx of [-22, -8, 7, 22]) { const px = fx + dx + DX, w = dx * dx > 100 ? 2.8 : 2.2; line(ctx, px, fy - 7 - D, px, fy - 22 - D, "#4b3525", w + 1.5); line(ctx, px, fy - 7 - D, px, fy - 22 - D, "#76553d", w); }
  for (const dx of [-22, -8, 7, 22]) roundPole(fx + dx, fy - 7, fx + dx, fy - 22, dx * dx > 100 ? 2.8 : 2.2);
  sideFace(fx + 24, fy - 22, 3, "#7a543b", WOOD_EDGE, D); topFace(fx - 24, fy - 22, 48, "#b08a68", WOOD_EDGE, D);
  for (const u of [0.2, 0.4, 0.6, 0.8]) line(ctx, fx - 24 + 48 * u, fy - 22.4, fx - 24 + 48 * u + DX, fy - 22 - D + 0.4, "#7d5a3f", 0.7);
  beam(fx - 24, fy - 22, 48, 3);
  fascine(r, fx - 11, fy - 30.5, 20, 5); fascine(r, fx + 11, fy - 30.5, 20, 5); fascine(r, X(-11), fy - 40.5, 20, 5);   // three bundles: two end to end, the third on top at the pole's end
  for (const dx of [-31, 13]) { rect(ctx, X(dx) - 1.6, fy - 3.5, 3.2, 5.5, "#8a6247", WOOD_EDGE, 0.7); cartWheel(X(dx), fy + 3, 8); wheelStones(X(dx), fy + 12, false); }   // (each axle hangs from the bed by a block at either end)   // the near wheels: one under the outrigger, one under the bed
  const sticks = () => {                                             // two sticks side by side from the cart out to the ladder's foot, one to each pole, to steady it
    for (const [u, tip] of [[0.95, 0.4], [0.55, -0.3]]) { const xa = s > 0 ? fx + 25 + DX * u : fx - 21, xb = X(reach + 8.5) + DX * u, y2 = fy - 2 - D * u; line(ctx, xa, y2, xb, y2 + tip, WOOD_EDGE, 1.9); line(ctx, xa, y2, xb, y2 + tip, "#8b6b4a", 1.1); }
  };
  if (s < 0) sticks();                                               // on the left they run in behind the post's near timber
  for (const dx of [-23, 21]) beam(fx + dx, fy - h, 4, h + 5);
  const yy = fy - 40.5;                                              // the roller, beside the top bundle and the same way round: a cheek on the load carries its inner end, the post the other
  rect(ctx, XW(-1.5, 3.4), yy - 5, 3.4, 10, "#8a6247", WOOD_EDGE, 0.8);
  line(ctx, fx, yy, X(26), yy, WOOD_EDGE, 2.6); line(ctx, fx, yy, X(26), yy, "#946a4c", 1.3);
  fascine(r, X(11), yy, 17, 5.6);
  ctx.lineCap = "round";
  for (const [dy0, dy1] of [[-3, -2], [0, 1.5], [3, -0.5]]) { line(ctx, X(-2), yy + dy0 + 0.5, X(3), yy + dy1, THORN_EDGE, 1.5); line(ctx, X(-2), yy + dy0 + 0.5, X(3), yy + dy1, "#8c6a48", 0.8); }   // thorn running from the top bundle onto the roller
  ctx.lineCap = "butt";
  rect(ctx, XW(19.5, 7), yy - 3.5, 7, 7, "#8a6247", WOOD_EDGE, 0.8);
  sideFace(fx + reach, deck, 6, "#7a543b", WOOD_EDGE, D); topFace(fx - reach, deck, reach * 2, "#b98f6c", WOOD_EDGE, D);   // the top deck
  const dr = wear(fx, deck); ctx.strokeStyle = "#7d5a3f"; ctx.lineWidth = 0.8; ctx.beginPath();
  for (let a = fx - reach + 5 + dr() * 4; a < fx + reach - 3; a += 5 + dr() * 4) { ctx.moveTo(a, deck - 0.5); ctx.lineTo(a + DX, deck - D + 0.5); }
  ctx.stroke(); beam(fx - reach, deck, reach * 2, 6);
  // The ladder hangs off the deck's end as tier 3's does (the end away from the pole), but toward the back, a rough board bridging the gap
  const u0 = 0.5, u1 = 0.98, uc = (u0 + u1) / 2, at = (xx, u, drop = 0) => [xx + DX * u, deck - D * u + drop], a0 = X(reach - 1), b0 = X(reach + 9.5);
  const board = () => {
  poly(ctx, [at(a0, u0), at(b0, u0 + 0.03), at(b0, u0 + 0.03, 1.6), at(a0, u0, 1.6)], "#7a543b", WOOD_EDGE, 0.7);
  if (s > 0) poly(ctx, [at(b0, u0 + 0.03), at(b0 - 0.5, u1), at(b0 - 0.5, u1, 1.6), at(b0, u0 + 0.03, 1.6)], "#64452f", WOOD_EDGE, 0.7);   // its end (hidden on the left)
  poly(ctx, [at(a0, u0), at(b0, u0 + 0.03), at(b0 - 0.5 * s, u1), at(a0, u1 - 0.04)], "#b08a68", WOOD_EDGE, 0.7);
  line(ctx, ...at(a0, uc), ...at(b0 - 0.2 * s, uc - 0.02), "#7d5a3f", 0.6);
  };
  board();
  if (s > 0) sticks();
  drawLadder(roughLadder(rng(seed + 23), X(reach + 8) + DX * uc, fy - h - 8.5 - D * uc, fy + 7 + D / 2 - D * uc, DX * (u1 - u0) / 2, fy - h - 1.5 - D * uc, 6, D * (u1 - u0) / 2));
  boardOverLadder(board, X(reach + 8) + DX * u0);
  // The roller's wheel stands close against the cart's end face and parallel to it, nearer the front than the ladder; a crank handle on its rim
  const wx = (s > 0 ? fx + 33.5 : fx - 31) + DX * 0.18, wy = yy - D * 0.18 + 1, ax = s > 0 ? fx + 25 : fx - 26.5;   // its wooden axle runs out past the post to carry it
  line(ctx, ax, yy, wx, wy, WOOD_EDGE, 3.2); line(ctx, ax, yy, wx, wy, "#946a4c", 1.8); line(ctx, ax, yy - 0.5, wx, wy - 0.5, "#b08a68", 0.6);
  for (const [ox, far] of [[-1.8, true], [0, false]]) { ctx.save(); ctx.translate(wx + ox, wy); ctx.transform(0.21, -0.364, 0, 1, 0, 0); cartWheel(0, 0, 8, far); ctx.restore(); }
  line(ctx, wx, wy, wx + 4 * s, wy - 0.5, WOOD_EDGE, 1.8); line(ctx, wx + 4 * s, wy - 3.5, wx + 4 * s, wy + 1.5, "#946a4c", 1.6);
  for (const dx of [-21, 19]) farBeam(bx + dx, by - h - 15, 2.4, 9);   // the far rail and the two side rails (the near one is drawn over the crew's feet)
  rail(bx - 22, by - h - 15, bx + 22, by - h - 15);
  for (const dx of [-19.8, 20.2]) rail(fx + dx, fy - h - 15, bx + dx, by - h - 15);
  // Seed Drift: spare bundles stacked ready on the deck's end by the pole, one for each rank
  for (const [dx, dy] of [[-24, -8], [-25.5, -11.5], [-24.5, -14.5]].slice(0, skillRank(t, "seeddrift"))) fascine(r, X(dx), deck + dy, 11, 3);
  // Deep Roots: long pegs to pin the thorn down, leaning ready against the outrigger, one for each rank
  for (let i = 0, n = skillRank(t, "deeproots"); i < n; i++) stake(X(-36 - i * 3.2), fy + 11.5, X(-32 - i * 1.6), fy - 6 + i * 1.5, 2.6);
}
function wornBoards(x0, y0, w, D, seed) {   // the wear on a deck of old boards whose near edge runs from (x0, y0), w long and D deep
  const DX = D * SLANT, br = rng(seed), seams = new Path2D(), marks = new Path2D(), x1 = x0 + w;
  for (let a = x0, b; a < x1 - 1; a = b) {
    b = Math.min(x1, a + 4 + br() * 4.5); if (x1 - b < 2.5) b = x1;
    poly(ctx, [[a, y0], [b, y0], [b + DX, y0 - D], [a + DX, y0 - D]], ["rgba(60,36,18,0.2)", "rgba(255,236,200,0.14)", "rgba(74,60,34,0.14)", "rgba(60,36,18,0.08)"][Math.floor(br() * 4)]);
    if (b < x1) { const j = (br() - 0.5) * 0.9; seams.moveTo(b, y0 - 0.4); seams.lineTo(b + DX + j, y0 - D + 0.4); }
    const m = (a + b) / 2;
    for (let k = 0; k < 2; k++) if (br() < 0.7) { const u = 0.08 + br() * 0.5, v = u + 0.12 + br() * 0.3, o = (br() - 0.5) * (b - a) * 0.6; marks.moveTo(m + o + DX * u, y0 - D * u); marks.lineTo(m + o + DX * v + (br() - 0.5), y0 - D * v); }   // splits along the grain
    if (br() < 0.35) { const u = 0.2 + br() * 0.6; marks.rect(m + DX * u - 0.6, y0 - D * u - 0.4, 1.2, 0.8); }   // a knot
    if (br() < 0.3) { const u = 0.15 + br() * 0.6; poly(ctx, [[b - 1.4 + DX * u, y0 - D * u], [b + DX * u, y0 - D * u - 0.9], [b + DX * u + 0.5, y0 - D * u + 0.6]], "#4b3525"); }   // a corner broken off at a seam
  }
  for (let i = 0; i < w / 11; i++) { const u = 0.2 + br() * 0.6; ellipse(ctx, x0 + 6 + br() * (w - 12) + DX * u, y0 - D * u, 2.5 + br() * 3.5, 0.9 + br() * 0.8, i % 2 ? "rgba(62,44,26,0.22)" : "rgba(226,206,170,0.2)"); }   // stains and pale scuffs
  ctx.strokeStyle = "#6f4f38"; ctx.lineWidth = 0.9; ctx.stroke(seams); ctx.strokeStyle = "rgba(70,46,28,0.8)"; ctx.lineWidth = 0.6; ctx.stroke(marks);
}
function cartAxle(nx, fy, farX, by) {   // from the near wheel's hub to the far one's
  line(ctx, nx, fy + 3, farX, by + 1, WOOD_EDGE, 3.2); line(ctx, nx, fy + 3, farX, by + 1, "#76553d", 1.8);
}
function wheelStones(cx, ground, far) {   // a stone wedged in on each side of a wheel, so the cart cannot roll
  for (const sd of [-1, 1]) poly(ctx, [[cx + sd * 10.8, ground], [cx + sd * 4.4, ground], [cx + sd * 5.2, ground - 3.2], [cx + sd * 7.6, ground - 4.4], [cx + sd * 9.8, ground - 2.6]], far ? "#857f75" : "#b3aea2", STONE_EDGE, 0.7);
}

// The cart, the post and the pole, up to the deck the crew stands on. Returns the pole's state for the crew's part (below).
function drawThornCart(t, x, y, fx, fy, bx, by, h, D, s) {
  const c = cartState(t), seed = Math.floor(x * 3 + y * 7), DX = D * SLANT, bend = poleBend(c), P = THORN_POLE;
  const px = (v) => (s > 0 ? bx + v : bx - DX - v), XW = (dx, w) => (s > 0 ? fx + dx : fx - dx - w);
  const curve = [px(P[0]), by + P[1], px(P[2]), by + P[3], px(P[4]), by + P[5], px(P[6]), by + P[7]];
  const pole = poleLine(curve, s * THORN_DRAW * bend), [tx, ty, ta] = pole[pole.length - 1];   // hauled back it bends in over the cart, toward the windlass; let go it whips out, away from the cart
  const loaded = c.sprung > 0 ? THORN_SPRING - c.sprung < THORN_LEAVES : c.wind > 0.15;   // a bundle rides on its tip from soon after the hauling begins until the pole whips through
  const lx = tx + Math.cos(ta) * 6.5, ly = ty + Math.sin(ta) * 6.5;   // the bundle is lashed across the very end of the pole
  if (loaded) { c.tip = [lx - x, ly - y]; c.turn = ta + Math.PI / 2; }   // where a bundle leaves it, and how it lies then
  thornPicture(c, skillRank(t, "deeproots") * 4 + skillRank(t, "seeddrift"), x - 52, y - 88, 106, 112, () => thornCartParts(t, x, y, fx, fy, bx, by, h, D, s));
  springPole(seed + 11, pole);                                       // (nothing of the cart stands in front of the pole, so it is drawn over the picture)
  rect(ctx, curve[0] - 6.5, curve[1] - 2.5, 11, 4.5, "#946a4c", WOOD_EDGE, 0.7);   // the near cleat, and the lashing above it
  for (const k of [-1, 0, 1]) line(ctx, curve[0] - 4.5, curve[1] - 8 + k * 1.3, curve[0] + 3.5, curve[1] - 9 + k * 1.3, ROPE, 0.8);
  // The hauling rope, from the pole across the deck and down to the windlass at its other end, so that it draws the pole in over the cart: taut as the pole is hauled back; let go, it is flung slack, a wave running down it that dies away, and hangs loose
  const hx = pole[15][0] * 0.4 + pole[16][0] * 0.6, hy = pole[15][1] * 0.4 + pole[16][1] * 0.6, wx = fx + s * 25.5, wy = fy - h - 19, tau = THORN_SPRING - c.sprung, sag = 7 * (1 - Math.max(0, bend));
  const whip = c.sprung > 0 ? Math.exp(-5 * tau) : 0, w1 = 9 * whip * Math.sin(30 * tau), w2 = -7 * whip * Math.sin(30 * tau - 1.3);
  for (const [color, w] of [[ROPE_EDGE, 1.3], [ROPE, 0.6]]) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.bezierCurveTo(hx + (wx - hx) / 3 + s * (sag + w1), hy + (wy - hy) / 3 + sag * 0.6, hx + (wx - hx) * 2 / 3 + s * (sag + w2), hy + (wy - hy) * 2 / 3 + sag, wx, wy); ctx.stroke();
  }
  if (loaded) { ctx.save(); ctx.translate(lx, ly); ctx.rotate(c.turn); fascine(rng(seed + 31), 0, 0, 19, 5.6); ctx.restore(); }   // lashed across its tip, it leans as the tip does
  fineLantern(fx - s * 15, fy - h + 12.6, x, 4, 0.85);             // the Moonbow's lantern, hung as that one is: on its chain under the top deck, toward the end away from the ladder
  return c;
}

// The third of the crew at the windlass, at the deck's end away from the pole; then the near rail, and the tools hung on it.
function drawThornCrew(t, x, y, fx, fy, h, c, looks, dresses, s) {
  const turn = c.sprung > 0 ? 0 : poleBend(c) * 12, hair = chosen(CREW_HAIR, looks.archers[2].hair), style = chosen(HAIR_STYLES, looks.archers[2].style), dress = dresses[2];
  const XW = (dx, w) => (s > 0 ? fx + dx : fx - dx - w);
  ctx.save(); ctx.translate(fx + s * 12.2, y - h - 6); ctx.scale(s * CREW_SCALE, CREW_SCALE);   // she faces the windlass, both hands on its crank
  line(ctx, -2, 0, -2, -5, "#5d4037", 2); line(ctx, 2, 0, 2, -5, "#5d4037", 2);
  poly(ctx, [[-4.5, -5], [4.5, -5], [3, -12], [-3, -12]], dress, DRESS_EDGE.get(dress), 0.8); rect(ctx, -3, -15, 6, 3.5, dress); rect(ctx, -3.5, -12, 7, 1.5, "#4e342e");
  circle(ctx, -0.5, -19, 4.4, hair); style(hair, 0); circle(ctx, 0, -18.5, 3.8, "#ffcc80");
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -18.5, 3.9, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  const off = c.sprung > 0 ? Math.min(1, (THORN_SPRING - c.sprung) / 0.08, c.sprung / 0.15) : 0;   // she lets go of the crank as the pole is let go, hands flung up, then takes it again
  const hx = 8.5 + Math.cos(turn) * 2.6 - 4.5 * off, hy = -9.5 + Math.sin(turn) * 2.6 - 7 * off;
  line(ctx, 1, -13.5, hx, hy, "#ffcc80", 2); line(ctx, -1, -12.5, hx, hy + 0.6, "#ffcc80", 1.8);
  ctx.restore();
  const wx = fx + s * 25.5, wy = fy - h - 10;                          // the windlass: a drum between two cheeks, the rope wound on it, a crank
  for (const dx of [-4, 4]) rect(ctx, wx + dx - 1.2, wy - 10, 2.4, 11, "#8a6247", WOOD_EDGE, 0.6);
  rect(ctx, wx - 3.4, wy - 9.4, 6.8, 5, "#a37858", WOOD_EDGE, 0.6); for (const k of [-1.8, 0, 1.8]) line(ctx, wx + k, wy - 9.4, wx + k, wy - 4.4, ROPE, 1);
  line(ctx, wx - s * 4.2, wy - 7, wx - s * (4.2 - Math.cos(turn) * 3), wy - 7 + Math.sin(turn) * 3, WOOD_EDGE, 1.7);
  for (const dx of [-21.4, 0.6]) beam(XW(dx, 2.4), fy - h - 15, 2.4, 9);   // the near rail stops short of the windlass
  rail(XW(-22, 26), fy - h - 15, XW(-22, 26) + 26, fy - h - 15);
  for (let i = 0, n = skillRank(t, "barbedgrowth"); i < n; i++) {    // Barbed Growth: billhooks for cutting heavier thorn, hung on the rail, one for each rank
    const px = fx - s * (3.5 + i * 6.5), py = fy - h - 14.5;
    line(ctx, px, py, px, py + 5.5, WOOD_EDGE, 1.7); line(ctx, px, py, px, py + 5.5, "#a37858", 0.8);
    ctx.strokeStyle = "#4c544f"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, py + 5); ctx.quadraticCurveTo(px + 0.4, py + 9.4, px + 3.2, py + 7.6); ctx.stroke();
    ctx.strokeStyle = "#c3cacb"; ctx.lineWidth = 0.8; ctx.stroke();
  }
}

// A bundle the pole has just thrown: it leaves the pole's tip, from wherever that is, as the pole whips through, flies as a thrown
// thing does (rising a little, then falling faster and faster), strikes the road just short of its mark in a puff of dust, and hops once onto it.
function drawThrownThorn(tower) {
  const c = carts.get(tower), T = THORN_FLIGHT - THORN_LEAVES, time = c?.to ? state.time - c.thrown - THORN_LEAVES : -1;
  if (time < 0 || time >= T + Math.max(THORN_BOUNCE, 0.45)) return;
  const k = ARCHER_ART_SCALE * depthScale(tower.y), x0 = tower.x + c.tip[0] * k, z0 = -c.tip[1] * k, y0 = tower.y;   // (x0, y0): the ground under the tip; z0: how high the tip stands over it
  const far = Math.hypot(c.to.x - x0, c.to.y - y0) || 1, short = Math.min(5, far * 0.2), ix = c.to.x - (c.to.x - x0) / far * short, iy = c.to.y - (c.to.y - y0) / far * short, way = Math.sign(c.to.x - x0) || 1;
  const hit = time - T;
  if (hit >= 0) for (let i = 0; i < 4; i++) {                        // dust, rolling out low over the road and thinning
    const q = hit / 0.45, side = i - 1.5;
    ellipse(ctx, ix + side * (3 + 7 * q) * k, iy - (1 + 3 * q + Math.abs(side)) * k, (2.5 + 5 * q) * k, (1.6 + 2.6 * q) * k, `rgba(236,226,200,${(0.5 * (1 - q)).toFixed(3)})`);
  }
  if (hit >= THORN_BOUNCE) return;
  let px, py, turn;
  if (hit < 0) {
    const u = time / T, lift = (THORN_GRAVITY * T * T / 2 - z0) / T;   // the speed upward it must leave with to come down on the road at the right moment
    px = x0 + (ix - x0) * u; py = y0 + (iy - y0) * u - (z0 + lift * time - THORN_GRAVITY * time * time / 2); turn = c.turn + way * 8 * time;
  } else {
    const v = hit / THORN_BOUNCE, struck = c.turn + way * 8 * T, rest = Math.round(struck / Math.PI) * Math.PI;   // it comes to rest lying flat
    px = ix + (c.to.x - ix) * v; py = iy + (c.to.y - iy) * v - 20 * v * (1 - v) * k; turn = struck + (rest - struck) * v;
  }
  ctx.save(); ctx.translate(px, py); ctx.rotate(turn); ctx.scale(k, k);
  fascine(rng(tower.spot + 31), 0, 0, 19, 5.6);
  ctx.restore();
}

// The Moonbow: the veterans' tower with its roof taken off and a second deck built over the first. On the upper deck a great wheel lies flat, and on it a
// stock carries a pale bow lying flat across its nose, a springald. The stock hangs on a pin between the two cheeks of a yoke, so its tail can be raised or lowered. The wheel
// is turned from the lower deck, by the four bars of the king post that carries it. The engine is drawn from where its aim really lies (see moonAim and
// moonAxes), so the stock always points straight at what it is aimed at. No rail stands on either deck.
const MOON_BOW = 37;     // half the bow's length along its curve, in the engine's own units (it was 25.5)
const MOON_WIND = 0.6;   // seconds to wind the string back after a shot
const BOW = "#e4dfd0", BOW_EDGE = "#8f8a78", IRON = "#9aa2a3", IRON_EDGE = "#565d5e";
const moonLadders = new WeakMap();
// One of the crew without her bow, her feet at (px, py), her near hand held out to (hx, hy) and her far hand to (fx, fy), the same place unless given
// (measured from her feet, in her own size, the way she faces). Her arms are straight and as long as the other archers' (7): a hand stops short of what is farther
function crewGirl(px, py, dir, who, dress, hx, hy, bob = 0, fx = hx, fy = hy) {
  const hair = chosen(CREW_HAIR, who.hair), style = chosen(HAIR_STYLES, who.style), ARM = 7;
  const arm = (sx, sy, tx, ty, wide) => { const far = Math.hypot(tx - sx, ty - sy), k = far > ARM ? ARM / far : 1; line(ctx, sx, sy, sx + (tx - sx) * k, sy + (ty - sy) * k, "#ffcc80", wide); };
  ctx.save(); ctx.translate(px, py - bob); ctx.scale(dir * CREW_SCALE, CREW_SCALE);
  line(ctx, -2, 0, -2, -5 + bob, "#5d4037", 2); line(ctx, 2, 0, 2, -5 + bob, "#5d4037", 2);
  arm(-1, -12.5, fx, fy + 0.6, 1.8);                                 // her far arm, behind her
  poly(ctx, [[-4.5, -5], [4.5, -5], [3, -12], [-3, -12]], dress, DRESS_EDGE.get(dress), 0.8); rect(ctx, -3, -15, 6, 3.5, dress); rect(ctx, -3.5, -12, 7, 1.5, "#4e342e");
  rect(ctx, -5.5, -16, 2.5, 7, "#6d4c41"); line(ctx, -4.5, -16, -4.5, -19, "#eeeeee", 1);   // her quiver
  circle(ctx, -0.5, -19, 4.4, hair); style(hair, Math.sin((state.time + px * 0.1) * 2.6) * 0.6); circle(ctx, 0, -18.5, 3.8, "#ffcc80");
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -18.5, 3.9, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  arm(1, -13.5, hx, hy, 2);
  ctx.restore();
}
function drawMoonTower(t, x, y, looks) {
  const D = AD + 2 + MOON_DEEPER, DX = D * SLANT, lu = ladderSpan(D), h = MOON_DECK, reach = 29, fx = x - DX / 2, fy = y + D / 2, bx = x + DX / 2, by = y - D / 2, seed = Math.floor(x * 3 + y * 7);
  const dresses = chosen(CREW_DRESSES, looks.roof), thread = skillRank(t, "temperedheads");
  const e = clearSide(t), sticks = (from = 0, to = 2) => {           // the two sticks that steady the main ladder's foot, as tier 3's: on the left the far one is drawn before the base, the near one after the ladder, across its far pole
    for (const [u, tip] of [[0.5 + lu, 0], [0.5 - lu, 0]].slice(from, to)) {
      const xa = e > 0 ? fx + 25 + DX * u : fx - 25 - 3 * SLANT + 4 + DX * u, xb = fx + e * (reach + 8.5) + DX * u, yy = fy - 2 - D * u;
      line(ctx, xa, yy, xb, yy + tip, WOOD_EDGE, 1.9); line(ctx, xa, yy, xb, yy + tip, "#8b6b4a", 1.1);
    }
  };
  if (e < 0) sticks(0, 1);
  // Tier 3's stone base and core, exactly; six posts carry the deck, a pair of them rising out of the core's top
  block(fx - 25 - 3 * SLANT, fy - 13, 50, 27, true, D + 6);
  farBeam(bx - 22, by - h + 12, 44, 3.5);                            // the back rail runs behind the back posts
  for (const dx of [-16, 11]) farBeam(bx + dx, by - h, 5, h - 16);
  for (const dx of [-21.5, 17.5]) farBeam(bx + dx, by - h, 4, h - 16);
  block(fx - 16, fy - 34, 32, 18, false, D);
  rect(ctx, fx - 3, fy - 26, 6, 10, "#27332f", STONE_EDGE, 0.9); rect(ctx, fx - 2.5, fy - 25.5, 1.2, 9, "#8e897e"); rect(ctx, fx - 2.5, fy - 17.6, 5, 1.1, "#d0cbbf");
  for (const dx of [-16, 11]) beam(fx + dx, fy - h, 5, h - 34);
  for (const dx of [-21.5, 17.5]) beam(fx + dx, fy - h, 4, h - 16);
  // The lower deck is tier 3's, built out a little at both ends, so it stands centred over the stone base: at the end away from the main ladder the upper ladder stands
  // and the pennant flies, and at the ladder's end the upper deck's posts stand on its corners (so the main ladder stands close against it)
  const out = 3, end = reach + out, low = fx - end, lowWide = end * 2;
  for (const sd of [-1, 1]) brace(fx + sd * 20, fy - h + 12, fx + sd * 27, fy - h + 1);   // the knee braces are tier 3's at both ends, at one angle: each built-out end stands on past its brace
  beam(fx - 22, fy - h + 12, 44, 3.5);
  const deck = fy - h - 6, dm = y - h - 6;
  // The ladder off the deck's end, as tier 3's, on the side away from the road. It stands so close to the deck's end that no board is laid across: two short sticks
  // tie it to the deck, one to each pole, leaving the middle of the deck's end face (as the upper ladder's do)
  let rungs = moonLadders.get(t);
  if (!rungs || rungs.fx !== fx || rungs.fy !== fy) moonLadders.set(t, rungs = { fx, fy, ...roughLadder(wear(fx + 3, fy), fx + e * (reach + 8) + DX / 2, fy - h - 8.5 - D / 2, fy + 7, DX * lu, fy - h - 1.5 - D / 2, 6, D * lu) });
  const ties = () => { for (const u of [0.5 + lu, 0.5 - lu]) { const yy = deck + 3 - D * u, x0 = fx + e * end + DX * u, x1 = fx + e * (reach + 8) + DX * u; line(ctx, x0, yy, x1, yy, WOOD_EDGE, 1.7); line(ctx, x0, yy, x1, yy, "#8b6b4a", 0.9); } };
  const ladder = () => {
  ties();
  if (e > 0) sticks();
  drawLadder(rungs);
  if (e < 0) { ctx.save(); ctx.beginPath(); ctx.rect(-1e5, -1e5, 1e5 + fx - 25 - 3 * SLANT - 0.4, 2e5); ctx.clip(); sticks(1); ctx.restore(); }   // the near one crosses in front of the far pole, and runs in behind the base's front face
  };
  // Off the left-hand end the ladder stands behind the deck's front edge, which runs out almost to its poles: it is drawn first, and the deck over it.
  // Off the right-hand end it stands in front of the deck's end face, and is drawn after
  if (e < 0) ladder();
  sideFace(low + lowWide, deck, 6, "#7a543b", WOOD_EDGE, D); topFace(low, deck, lowWide, "#b98f6c", WOOD_EDGE, D); wornBoards(low, deck, lowWide, D, seed + 3);
  beam(low, deck, lowWide, 6);
  if (e > 0) ladder();
  const fp = (e > 0 ? low + 3 : low + lowWide - 3) + DX * FLAG_BACK, fpy = deck - D * FLAG_BACK;   // a pennant on a pole standing inside the deck's far corner, at the built-out end, clear of the far edge
  farBeam(fp - 1.2, by - h - 80, 2.4, fpy - (by - h - 80)); pennant(fp, by - h - 80, 12, chosen(ROOFS, looks.roof), x);   // it flies the colour of the roof the tower had at tier 3
  // The engine (no rail stands on this deck: nothing may foul the bow as it swings)
  const aim = moonAim(t), phi = aim.phi, since = state.time - (t.moonFired ?? -99), kick = since < 0.6 ? 0.05 * Math.exp(-7 * since) * Math.cos(26 * since) : 0;   // loosed, the stock jumps on its pin and settles
  const [A, U] = moonAxes(phi, aim.eps - kick), cp = Math.cos(phi), sp = Math.sin(phi), walk = t.moonTurning ? Math.abs(Math.sin(state.time * 12)) * 0.7 : 0;
  const girl = (i, gx, gy, dir, hand, bob = 0, other = hand) => crewGirl(gx, gy, dir, looks.archers[i], dresses[i], (hand[0] - gx) * dir / CREW_SCALE, (hand[1] - gy) / CREW_SCALE, bob, (other[0] - gx) * dir / CREW_SCALE, (other[1] - gy) / CREW_SCALE);
  // The bow, its stock and its yoke, standing on (x, foot) with its pin pinUp above that. Asked for "grips", it draws nothing and returns how to find a hold on the stock
  const engine = (foot, pinUp, part) => {
    const T0 = [x, foot - pinUp], P = (p, q) => [T0[0] + (p * A[0] + q * U[0]) * MOON_SIZE, T0[1] + (p * A[1] + q * U[1]) * MOON_SIZE], Hp = P(-16, -9);
    const sx = -sp, sy = cp * 0.3, front = sy >= 0 ? 1 : -1;
    const cheek = (sd) => { const cx = x + sd * sx * 3.2, c0 = foot + sd * sy * 3.2; line(ctx, cx, c0, cx, T0[1] + sd * sy * 3.2 - 2.5, WOOD_EDGE, 3.6); line(ctx, cx, c0 - 0.4, cx, T0[1] + sd * sy * 3.2 - 2.1, "#a37858", 2.2); };
    if (part === "grips") return (sx, sy, want) => {                 // where a hand from a shoulder at (sx, sy) takes hold: the place on the stock's tail, or down the tiller under it, nearest to `want` away, so her arm keeps its length whichever way the stock is turned and tipped
      let hold, gap = Infinity;
      const holds = []; for (let p = -28; p <= -10; p += 0.5) holds.push(P(p, -1)); for (let k = 0.1; k < 1.01; k += 0.1) holds.push(P(-22 + 6 * k, -2 - 7 * k));
      for (const g of holds) { const d = Math.abs(Math.hypot(g[0] - sx, g[1] - sy) - want); if (d < gap) { gap = d; hold = g; } }
      return hold;
    };
    cheek(-front);
    const quad = [];                                                 // an iron quadrant on the yoke, behind the pin: the stock is pinned to it at the height it is aimed
    for (let a = 0.15; a <= 1.36; a += 0.2) quad.push([T0[0] - Math.cos(a) * cp * 7.5, T0[1] - Math.cos(a) * sp * SPOT_SQUASH * 7.5 + Math.sin(a) * 7.5]);
    for (const [c, w] of [[IRON_EDGE, 2.2], [IRON, 1]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); quad.forEach(([qx, qy], i) => (i ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy))); ctx.stroke(); }
    for (const p of [-10, -22]) { line(ctx, ...P(p, -2), ...Hp, WOOD_EDGE, 2.4); line(ctx, ...P(p, -2), ...Hp, "#946a4c", 1.2); }   // the tiller under its tail
    circle(ctx, Hp[0], Hp[1], 1.5, "#946a4c", WOOD_EDGE, 0.6);
    poly(ctx, [P(-24, -2), P(29, -2), P(29, 2), P(-24, 2)], "#a37858"); poly(ctx, [P(-24, -2), P(29, -2), P(29, -0.4), P(-24, -0.4)], "#875f44"); poly(ctx, [P(-24, -2), P(29, -2), P(29, 2), P(-24, 2)], null, WOOD_EDGE, 0.85);   // the stock runs on past the bow, which passes through it
    const wind = Math.min(1, Math.max(0, (since - 0.1) / MOON_WIND)), pull = 1 - (1 - wind) ** 3;   // loosed, the string flies forward and the limbs straighten; then it is wound back, fast at first and easing to a stop
    poly(ctx, [P(-29.5, -3.6), P(-24, -3.6), P(-24, 3.6), P(-29.5, 3.6)], "#8a6247", WOOD_EDGE, 0.8);
    const W0 = P(-26.8, 0), turn = pull < 1 ? state.time * 10 : 0.6;
    line(ctx, W0[0], W0[1], W0[0] + Math.cos(turn) * 4, W0[1] + Math.sin(turn) * 4, WOOD_EDGE, 1.8);

    cheek(front);
    circle(ctx, x + front * sx * 3.2, T0[1] + front * sy * 3.2, 1.2, IRON, IRON_EDGE, 0.5);   // the pin
    // The pale bow lies flat across the top of the stock at its nose, bent forward with its tips swept back: thick at its grip and fine at its tips.
    // F: a point p along the stock and r out to its side, on its top
    const S = [-sp, cp * SPOT_SQUASH], F = (p, r, q = 1.4) => [T0[0] + (p * A[0] + q * U[0] + r * S[0]) * MOON_SIZE, T0[1] + (p * A[1] + q * U[1] + r * S[1]) * MOON_SIZE];
    const sweep = 0.9 + 0.12 * pull, R = MOON_BOW / sweep, cx = 24 - R, outer = [], inner = [];   // loosed, the limbs straighten
    // It has a body: its shaded side shows under its pale top (drawn as slices from the stock's top up), and a light ridge runs along its back
    const rim = (q) => { const o = [], n = []; for (let i = 0; i <= 14; i++) { const a = -sweep + i * sweep / 7, w = 3.4 * (1 - 0.6 * Math.abs(a) / sweep); o.push(F(cx + (R + w) * Math.cos(a), (R + w) * Math.sin(a), q)); n.push(F(cx + (R - w) * Math.cos(a), (R - w) * Math.sin(a), q)); } return o.concat(n.reverse()); };
    poly(ctx, rim(0.2), "#c2bba6", BOW_EDGE, 0.85);
    poly(ctx, rim(0.8), "#c2bba6");
    poly(ctx, rim(1.4), BOW, BOW_EDGE, 0.7);
    ctx.strokeStyle = "#f3f0e4"; ctx.lineWidth = 0.5; ctx.beginPath(); for (let i = 0; i <= 12; i++) { const a = (i / 6 - 1) * sweep * 0.85; ctx.lineTo(...F(cx + (R + 0.9) * Math.cos(a), (R + 0.9) * Math.sin(a))); } ctx.stroke();
    for (let i = 0; i < thread; i++) for (const sd of [-1, 1]) { const a = sd * (0.3 + i * 0.2); line(ctx, ...F(cx + (R + 3.2) * Math.cos(a), (R + 3.2) * Math.sin(a)), ...F(cx + (R - 3.2) * Math.cos(a), (R - 3.2) * Math.sin(a)), "#b4c4c9", 1.3); }   // Tempered Heads: its limbs bound with wire, a binding on each for every rank
    poly(ctx, [P(19.5, -2), P(29, -2), P(29, 2), P(19.5, 2)], "#a37858"); poly(ctx, [P(19.5, -2), P(29, -2), P(29, -0.4), P(19.5, -0.4)], "#875f44");   // the bow passes through the stock, which is one timber from tail to nose: its side shows over the bow's middle
    ctx.strokeStyle = WOOD_EDGE; ctx.lineWidth = 0.85; ctx.beginPath(); ctx.moveTo(...P(19.5, 2)); ctx.lineTo(...P(29, 2)); ctx.lineTo(...P(29, -2)); ctx.lineTo(...P(19.5, -2)); ctx.stroke();   // lashed down to the stock
    const tipP = cx + R * Math.cos(sweep), tipR = R * Math.sin(sweep), nock = tipP + (-16 - tipP) * pull;
    ctx.strokeStyle = "#f4f1e6"; ctx.lineWidth = 0.8; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(...F(tipP, tipR)); ctx.lineTo(...F(nock, 0, 2.6)); ctx.lineTo(...F(tipP, -tipR)); ctx.stroke();
    if (pull >= 1) {                                                 // a bolt lies on the stock once the string is back: the one it will loose
      line(ctx, ...P(-16, 3.2), ...P(27, 3.2), WOOD_EDGE, 2.2); line(ctx, ...P(-16, 3.2), ...P(27, 3.2), "#c9a57c", 1.1);
      poly(ctx, [P(27, 5.2), P(33.5, 3.2), P(27, 1.2)], "#d9dee0", "#6f7678", 0.5); poly(ctx, [P(-16, 3.2), P(-11.5, 5.8), P(-9, 3.2)], "#eeeadb", BOW_EDGE, 0.4);
    }
  };
  // Two decks. On the lower stands a king post with four bars through it: one of the crew walks it round. The post runs up through the upper deck, which is
  // built out as far as the lower one at the ladder's end, and carries a great wheel lying on it. The yoke stands on the wheel, and so does the one at the tiller,
  // carried round with the bow. The third stands on the deck clear of the wheel, by the bolts, and lays a fresh one on the stock when the string is back.
  const way = A[0] >= 0 ? 1 : -1, up = MOON_UPPER, d2 = deck - up, m2 = dm - up, wr = 16, tilt = 0.3, wy = m2 - 2.5;
  // The upper deck. At the main ladder's end it is built out as far as the lower deck, to give the loader room clear of the wheel: the two decks' ends stand one above
  // the other there. Four posts carry it, each a little in from a corner of the upper deck, so the pair at the ladder's end stand on the lower deck's corners
  const half = 21.5, more = end - half, left = fx - half - (e < 0 ? more : 0), wide = half * 2 + more, right = left + wide;
  const posts = [left + 1, right - 4], post = (px, u, far) => (far ? farBeam : beam)(px + DX * u, d2 + 4 - D * u, 3, up - 4);
  for (const px of posts) post(px, 0.94, true);
  { const x0 = fp + e * 1.2, x1 = (e > 0 ? posts[0] : posts[1] + 3) + DX * 0.94, yy = deck - D * 0.94 - (up - 4) * 0.68; line(ctx, x0, yy, x1, yy, WOOD_EDGE, 1.7); line(ctx, x0, yy, x1, yy, "#8b6b4a", 0.9); }   // a stick ties the pennant's pole to the upper deck's far post beside it, about two thirds of the way up the post: level, between the upper ladder's own two ties
  // The bars pass through the king post: the arms that point away from us are drawn before it, the ones that point toward us after it, coming out of its face
  const ends = [], arm = (k, from = 0, to = 15) => {
    const a = phi + Math.PI / 4 + k * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a) * 0.3, ex = x + ca * to, ey = dm - 8 + sa * to;
    const r0 = Math.max(from, 2.6 / Math.max(Math.abs(ca), Math.abs(Math.sin(a)))), sx0 = x + ca * r0, sy0 = dm - 8 + sa * r0;   // where it comes out of the square post
    line(ctx, sx0, sy0, ex, ey, WOOD_EDGE, 2.6); line(ctx, sx0, sy0 - 0.3, ex, ey - 0.3, "#b08a68", 1.3);
    if (!from) ends[k] = [ex, ey];
  }, toward = (k) => Math.sin(phi + Math.PI / 4 + k * Math.PI / 2) > 0;
  for (let k = 0; k < 4; k++) if (!toward(k)) arm(k);
  beam(x - 2.6, m2, 5.2, up - 1);                                  // the king post
  rect(ctx, x - 3.1, dm - 10.4, 6.2, 1.2, IRON, IRON_EDGE, 0.5); rect(ctx, x - 3.1, dm - 6.6, 6.2, 1.2, IRON, IRON_EDGE, 0.5);   // banded with iron above and below the bars
  for (let k = 0; k < 4; k++) if (toward(k)) arm(k);
  // A second, shorter ladder of the same make climbs from the lower deck to the upper, standing off the upper deck's other end and lying along it:
  // its two poles stand one behind the other, as far apart as the main ladder's, their feet on the built-out end of the lower deck
  const le = e > 0 ? left : right, upperLadder = () => {
  if (!rungs.upper) rungs.upper = roughLadder(() => 0.5, le - e * 4.5 + DX / 2, d2 - 4 - D / 2, deck - D / 2, DX * lu, d2 + 3 - D / 2, 6, D * lu);
  for (const u of [0.5 + lu, 0.5 - lu]) { const yy = d2 + 3 - D * u, x0 = le + DX * u + (e > 0 ? 1 : 0); line(ctx, x0, yy, le - e * 4.5 + DX * u, yy, WOOD_EDGE, 1.7); line(ctx, x0, yy, le - e * 4.5 + DX * u, yy, "#8b6b4a", 0.9); }   // (they leave the middle of the deck's end face, as far apart as the poles)   // two thin sticks tie it to the deck, one to each pole
  drawLadder(rungs.upper);
  };
  if (e > 0) upperLadder();                                        // off the left-hand end it stands behind the deck's near corner and the near post: drawn before them
  for (const px of posts) post(px, 0.06, false);
  const held = ends.reduce((b, q, k) => (e * q[0] + q[1] * 2 > e * ends[b][0] + ends[b][1] * 2 ? k : b), 0);
  girl(2, x + e * 8.5, dm + 4, -e, ends[held], walk);                // she works the bars from in front of the king post
  if (toward(held)) arm(held, 0.01);                                 // the bar she holds comes out toward us past her: it passes in front of her
  sideFace(right, d2, 4, "#7a543b", WOOD_EDGE, D); topFace(left, d2, wide, "#b98f6c", WOOD_EDGE, D); wornBoards(left, d2, wide, D, seed + 9); beam(left, d2, wide, 4);
  if (e < 0) upperLadder();
  ellipse(ctx, x, wy + 2, wr, wr * tilt, "#7a543b", WOOD_EDGE, 0.85); rect(ctx, x - wr, wy, wr * 2, 2, "#7a543b");   // the wheel
  line(ctx, x - wr, wy, x - wr, wy + 2, WOOD_EDGE, 0.85); line(ctx, x + wr, wy, x + wr, wy + 2, WOOD_EDGE, 0.85);
  ellipse(ctx, x, wy, wr, wr * tilt, "#c29c78", WOOD_EDGE, 0.85); ellipse(ctx, x, wy, wr - 2.4, (wr - 2.4) * tilt, null, "#7d5a3f", 0.7);
  for (let k = 0; k < 8; k++) { const a = phi + k * Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a) * tilt; line(ctx, x + ca * 2.5, wy + sa * 2.5, x + ca * (wr - 2.4), wy + sa * (wr - 2.4), "#7d5a3f", k % 2 ? 0.7 : 1.3); }
  const lx = x + e * 24, ly = m2 - 0.5, loading = since > 0.1 && since < 0.1 + MOON_WIND, spare = since > 0.1 && since < 0.9 + MOON_WIND ? 2 : 3;   // the loader, and the spare bolts standing against the deck's far edge: three, or two from when she takes one until 0.8s after it is laid on the stock
  const bolt = (x0, y0, x1, y1) => { const n = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / n, uy = (y1 - y0) / n; line(ctx, x0, y0, x1, y1, WOOD_EDGE, 2); line(ctx, x0, y0, x1, y1, "#c9a57c", 1); poly(ctx, [[x1 - uy * 1.6, y1 + ux * 1.6], [x1 + ux * 4.4, y1 + uy * 4.4], [x1 + uy * 1.6, y1 - ux * 1.6]], "#d9dee0", "#6f7678", 0.5); };
  const r0 = end - 10, rk = (dx) => fx + e * (r0 + dx) + DX * 0.82, rky = d2 - D * 0.82;        // they stand in a small rack near the deck's end (r0: where it begins, a little in from the end): two stubs and a bar to lean on, and a turn of rope to keep them there
  for (const dx of [0, 8.2]) beam(rk(dx) - 1, rky - 11, 2, 11);
  line(ctx, rk(0), rky - 10, rk(8.2), rky - 10, WOOD_EDGE, 2.2); line(ctx, rk(0), rky - 10.2, rk(8.2), rky - 10.2, "#b08a68", 1.1);
  for (let i = 0; i < spare; i++) { const rx = rk(2 + i * 2.1); bolt(rx, rky, rx + 0.4 * e, rky - 25); }
  line(ctx, rk(0.6), rky - 8.4, rk(7.6), rky - 8.4, ROPE_EDGE, 1.3); line(ctx, rk(0.6), rky - 8.4, rk(7.6), rky - 8.4, ROPE, 0.6);
  const rx = x - cp * 9.5, ry = wy - sp * 9.5 * tilt, holdOn = engine(wy, MOON_PIN, "grips");
  const grip = holdOn(rx + way * CREW_SCALE, ry - 13.5 * CREW_SCALE, 6.4 * CREW_SCALE), hold = holdOn(rx - way * CREW_SCALE, ry - 12.5 * CREW_SCALE, 6 * CREW_SCALE);   // (from each of her shoulders: see crewGirl)   // the one at the tiller stands on the wheel behind the bow's tail, wherever that swings
  if (ry <= wy) girl(0, rx, ry, way, grip, 0, hold);
  engine(wy, MOON_PIN);
  if (ry > wy) girl(0, rx, ry, way, grip, 0, hold);
  girl(1, lx, ly, -e, loading ? [lx - e * 6, ly - 13] : [lx - e * 5, ly - 7]);
  if (loading) bolt(lx - e * 4.5, ly - 2, lx - e * 9, ly - 28);       // the next bolt, in her hands while the string is wound back
  fineLantern(fx - e * 14, fy - h + 12.6, x, 4, 0.85);   // its chain is made fast to the underside of the lower deck, toward the end where the upper ladder stands (away from the main ladder)
}

// =====================================================================
//  ARCHER TOWER
// =====================================================================
export function drawArcherTower(t, x, y, lv) {
  const D = AD + Math.min(lv, 3) - 1, DX = D * SLANT, lu = ladderSpan(D), reach = 20 + Math.min(lv, 3) * 3;   // each tier is broader than the last (reach: half its deck), and as much deeper: the deck is square
  const h = archerHeight(lv), g = lv > 1 && !t.specialization ? 3 : 0, looks = t.looks ?? GHOST_LOOKS;   // g: how much farther out the rails and inner posts of tiers 2 and 3 stand than tier 1's (its height is already as much greater)
  const fx = x - DX / 2, fy = y + D / 2, bx = x + DX / 2, by = y - D / 2;
  if (t.specialization === "falcon") { drawRoost(t, x, y); return; }   // a tree of its own, with its own crew of one
  if (t.specialization === "moon") { drawMoonTower(t, x, y, looks); return; }   // a taller tower of its own, its crew at the great bow
  let sticks = () => {};                                             // tiers 2 and 3: the sticks that steady the ladder's foot (set below)
  const rock = t.specialization === "thorn" ? thornRock(t) : 0;       // the Thornweavers' cart rocks on its wheels as its pole is let go: everything on it with it
  if (rock) { rocking = ctx.getTransform(); ctx.save(); ctx.translate(x, y + 14); ctx.rotate(rock); ctx.translate(-x, -y - 14); }
  const cart = t.specialization === "thorn" ? drawThornCart(t, x, y, fx, fy, bx, by, h, D, clearSide(t)) : null;   // a cart and a post of its own, with a crew of three
  if (!t.specialization) {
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
      // Two sticks side by side run from the stone base out to the ladder's foot, one to each pole (the far one first), to steady it. On the right they leave the
      // base's end face, which shows. On the left they leave its other end, which does not: they are drawn first, so the base stands in front of where they join it
      const side = ladderEnd(t, lv) || 1; sticks = (from = 0, to = 2) => {
        for (const [u, tip] of [[0.5 + lu, 0], [0.5 - lu, 0]].slice(from, to)) {
          const x0 = side > 0 ? fx + (lv === 3 ? 25 : 21) + DX * u : fx - (lv === 3 ? 25 + 3 * SLANT : 21 + 2 * SLANT) + 4 + DX * u, x1 = fx + side * (reach + LADDER_OFF + 0.5) + DX * u, yy = fy - 2 - D * u;
          line(ctx, x0, yy, x1, yy + tip, WOOD_EDGE, 1.9); line(ctx, x0, yy, x1, yy + tip, "#8b6b4a", 1.1);
        }
      };
      if (side < 0) sticks(0, 1);                                    // (the near one waits for the ladder: it crosses in front of the far pole to reach the near one)
      if (lv === 3) block(fx - 25 - 3 * SLANT, fy - 13, 50, 27, true, D + 6);   // tier 3's base is broader and deeper than the frame all round, so no post stands on its edge
      else block(fx - 21 - 2 * SLANT, fy - 14, 42, 27, true, D + 4);   // tier 2's too, by less
      if (lv === 3) farBeam(bx - 22, by - h + 12, 44, 3.5);         // a rail tying the four back posts together, as the front ones are: it runs behind them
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
    if (!rungs || rungs.lv !== lv || rungs.fx !== fx || rungs.fy !== fy || rungs.off !== LADDER_OFF) {
      const top = fy - h + 2, bottom = fy + 9, side = [fy - h - 8.5 - D / 2, fy + 7];   // side: the middle of that ladder, from the deck's end to the ground beside the base
      // The ladder stands off the deck's right-hand end, unless its foot would land on a road there and the left is clearer: then it stands off the left-hand end
      const end = ladderEnd(t, lv) || 1;
      rungs = { lv, fx, fy, end, off: LADDER_OFF, ...(lv > 1 ? roughLadder(wear(fx + 3, fy), fx + end * (reach + LADDER_OFF) + DX / 2, side[0], side[1], DX * lu, side[0] + 7, 6, D * lu)
        : roughLadder(wear(fx + 3, fy), fx, top, bottom, 3.5, bottom - 4 - 6 * Math.floor((bottom - 6 - top) / 6), 6)) };
      towerLadders.set(t, rungs);
    }
    if (lv === 1) drawLadder(rungs);
    const deck = fy - h - 6;             // the deck: wider at tier 3, to carry the roof posts. Its right-hand end, its planked top, its front
    const ladderOff = () => {                                                    // the ladder stands off one end of the deck, seen from its side (its far pole higher, its rungs running back), with a rough board across the gap
      const e = rungs.end, a = fx + e * reach, b = fx + e * (reach + LADDER_OFF + 1.5), u0 = 0.12, u1 = 0.88, at = (xx, u, drop = 0, v = 0.5 + (u - 0.5) * lu / 0.4) => [xx + DX * v, deck - D * v + drop];
      const board = () => {
      if (e < 0) { ctx.save(); ctx.beginPath(); ctx.moveTo(fx - reach - 50 * SLANT, deck + 50); ctx.lineTo(fx - reach + 50 * SLANT, deck - 50); ctx.lineTo(fx - reach - 200, deck - 50); ctx.lineTo(fx - reach - 200, deck + 50); ctx.clip(); }   // on the left its front edge stands off the deck's end, behind the deck's near corner
      poly(ctx, [at(fx + e * reach, u0), at(b, u0 + 0.03), at(b, u0 + 0.03, 1.6), at(fx + e * reach, u0, 1.6)], "#7a543b", WOOD_EDGE, 0.7);
      if (e < 0) ctx.restore();                 // its front edge
      if (e > 0) poly(ctx, [at(b, u0 + 0.03), at(b - 0.5, u1), at(b - 0.5, u1, 1.6), at(b, u0 + 0.03, 1.6)], "#64452f", WOOD_EDGE, 0.7);     // its end (hidden on the left)
      poly(ctx, [at(a, u0), at(b, u0 + 0.03), at(b - 0.5 * e, u1), at(a, u1 - 0.04)], "#b08a68", WOOD_EDGE, 0.7);                 // its top: two planks, not quite square, split and nailed
      line(ctx, ...at(a, 0.5), ...at(b - 0.2 * e, 0.47), "#7d5a3f", 0.6);
      line(ctx, ...at(a + 1.5 * e, 0.3), ...at(a + 4 * e, 0.31), "rgba(84,56,34,0.7)", 0.5); line(ctx, ...at(a + 2.6 * e, 0.7), ...at(a + 5.2 * e, 0.69), "rgba(84,56,34,0.7)", 0.5);
      for (const [xx, u] of [[a + 1.2 * e, 0.28], [a + 1.2 * e, 0.72], [b - 1.6 * e, 0.28], [b - 1.6 * e, 0.72]]) rect(ctx, at(xx, u)[0] - 0.3, at(xx, u)[1] - 0.3, 0.6, 0.6, "#5e432e");
      };
      board();
      if (e > 0) sticks();
      drawLadder(rungs);
      if (e < 0) { ctx.save(); ctx.beginPath(); ctx.rect(-1e5, -1e5, 1e5 + fx - (lv === 3 ? 25 + 3 * SLANT : 21 + 2 * SLANT) - 0.4, 2e5); ctx.clip(); sticks(1); ctx.restore(); }   // the near one crosses in front of the far pole, and runs in behind the base's front face
      boardOverLadder(board, fx + e * (reach + LADDER_OFF) + DX * (0.5 - lu));
    };
    // Off the left-hand end the ladder stands behind the deck's near corner, which its far pole all but touches: it is drawn first, and the deck over it.
    // Off the right-hand end it stands in front of the deck's end face, and is drawn after
    if (lv > 1 && rungs.end < 0) ladderOff();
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
    if (lv > 1 && rungs.end > 0) ladderOff();
    for (const dx of [-20 - g, 18 + g]) farBeam(bx + dx, by - h - 15, 2.4, 9);   // the far rail and the two side rails (the near one is drawn over the crew's feet, below)
    rail(bx - 21 - g, by - h - 15, bx + 21 + g, by - h - 15);
    for (const dx of [-18.8 - g, 19.2 + g]) rail(fx + dx, fy - h - 15, bx + dx, by - h - 15);
    if (lv === 3) {
      for (const dx of [-27, 24]) farBeam(bx + dx, by - h - 38, 3, 32);
      for (const dx of [-27, 24]) beam(fx + dx, fy - h - 44, 3, 38);
      hipRoof(x, y - h - 43, 33, 21, chosen(ROOFS, looks.roof), D);
      pennant(x, y - h - 78, 15, chosen(ROOFS, looks.roof), x);       // a flag on the roof's tip, the size of tier 2's
    }
    if (lv === 2) { const px = bx + (rungs.end > 0 ? 18 + g : -20 - g); const top = by - h - 44, foot = by - h - 14.5; poly(ctx, [[px, foot], [px + 2.4, foot], [px + 1.9, top], [px + 0.5, top]], "#a37858"); poly(ctx, [[px + 1.32, foot], [px + 2.4, foot], [px + 1.9, top], [px + 1.27, top]], "#875f44"); poly(ctx, [[px, foot], [px + 2.4, foot], [px + 1.9, top], [px + 0.5, top]], "rgba(46,30,16,0.24)"); pennant(px + 0.9, top, 0, chosen(ROOFS, looks.roof), x); }   // the pennant flies the colour the roof will have: its pole is the far rail post on the ladder's side, carried on up and tapering a little toward its top
    if (lv === 3) fineLantern(fx + 17, fy - h + 12.6, x, 4, 0.85);   // its chain is made fast to the underside of the deck
    else { const lx = fx - (ladderEnd(t, 2) || clearSide(t)) * (19 + g), ly = fy - h + 8; line(ctx, lx, fy - h + 0.3, lx, ly - 7, "#4a3b2a", 0.6); lantern(lx, ly, x, 22, true); }   // tiers 1 and 2: it hangs a little below the deck on a thin string made fast to the deck's underside, at the end away from the ladder (at tier 1, away from where the ladder will stand)
  }
  const dir = t.angle === -Math.PI / 2 ? -clearSide(t) : Math.cos(t.angle) >= 0 ? 1 : -1,   // until they have had something to aim at, the archers look out toward the road
  idle = state.time - (t.lastShot ?? -99) > 2.5;
  const dresses = chosen(CREW_DRESSES, looks.roof);
  const slots = crewSlots(t, lv);
  for (let i = slots.length - 1; i >= 0; i--) {                   // back to front: the third archer stands behind the first two
    const s = slots[i], who = looks.archers[i];
    drawArcherGirl(x + s.dx, y - h - 6 + s.dy, dir, t.shooter === i ? t.anim : 0, chosen(CREW_HAIR, who.hair), chosen(HAIR_STYLES, who.style), dresses[i], t.shooter === i && t.anim > 0 ? t.bowAngle ?? t.angle : t.angle, lv === 3, idle, i * 2.1 + x * 0.01);
  }
  if (cart) drawThornCrew(t, x, y, fx, fy, h, cart, looks, dresses, clearSide(t));
  if (rock) { ctx.restore(); rocking = null; }
  if (!t.specialization) {                                         // the near rail, in front of the crew's feet
    for (const dx of [-20 - g, 18 + g]) beam(fx + dx, fy - h - 15, 2.4, 9);
    rail(fx - 21 - g, fy - h - 15, fx + 21 + g, fy - h - 15);
  }
}

// A tower's looks are picked by chance when it is built (see createTower) and never change: its roof has one colour,
// its crew wears another in three close shades, and each archer has her own hair colour and style.
const chosen = (list, chance) => list[Math.floor(chance * list.length)];
export const roofColours = (t) => chosen(ROOFS, (t.looks ?? GHOST_LOOKS).roof);   // [tiles, course lines, outline]: an archer tower's arrows are fletched in them
const GHOST_LOOKS = { roof: 0, archers: [0, 1, 2].map(() => ({ hair: 0, style: 0 })) };   // the build-menu ghost has no looks yet
const ROOFS = [   // each: the tiles, the lines between their courses, the outline
  ["#c9503a", "#a83f2d", "#8f3626"],   // terracotta
  ["#5f7f9c", "#4d6a85", "#3f566d"],   // slate blue
  ["#4f7a52", "#3f6443", "#325036"],   // pine green
  ["#d2a84a", "#b58c36", "#8f6d28"],   // straw
  ["#6b6f78", "#575b63", "#44474e"],   // charcoal
  ["#3f8f87", "#327770", "#285e59"],   // teal
  ["#e6dcc3", "#cdbf9d", "#9c8c68"],   // ivory: pale limestone tiles, their joints weathered tan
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
// The crew dress in their tower's own colour: one set of dresses for each roof, in the same order (a tower's roof roll picks both), and so does its pennant.
// Each set is the roof's tile colour and a slightly lighter and a slightly darker shade of it, one for each archer.
const CREW_DRESSES = [
  ["#c9503a", "#d35d47", "#b24531"],   // terracotta
  ["#5f7f9c", "#6b8aa6", "#537089"],   // slate blue
  ["#4f7a52", "#5a865d", "#446b47"],   // pine green
  ["#d2a84a", "#dbb35a", "#bd963e"],   // straw
  ["#6b6f78", "#777b84", "#5e6269"],   // charcoal
  ["#3f8f87", "#4a9a92", "#367d76"],   // teal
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
  else { a = dir === 1 ? angle : Math.PI - angle; const swing = anim > 0 ? 1.35 : 0.8; a = Math.max(-swing, Math.min(swing, Math.atan2(Math.sin(a), Math.cos(a)))); }   // (she swings it further while she looses, up along her arrow's line)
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
function fineLantern(x, y, seed, links = 3, size = 1) {   // links: how long its chain is; size: how large it is drawn
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.translate(-x, -y);
  const flicker = Math.sin(state.time * 8 + seed) * 0.15 + Math.sin(state.time * 13 + seed) * 0.07, BRASS = "#a8843a", BRASS_EDGE = "#5f4719";
  const reach = 17 + flicker * 6, halo = ctx.createRadialGradient(x, y, 0.5, x, y, reach);
  halo.addColorStop(0, "rgba(255,226,146,0.95)"); halo.addColorStop(0.4, "rgba(255,206,112,0.46)"); halo.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, reach, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#4c544f"; ctx.lineWidth = 0.6; ctx.beginPath();                                   // the chain
  for (let i = 0, yy = -9.4; i < links; i++, yy -= 1.5) { ctx.moveTo(x + 0.6, y + yy); ctx.ellipse(x, y + yy, 0.6, 0.9, 0, 0, Math.PI * 2); }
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
  ctx.restore();
  addLight(ctx, x, y, (31 + flicker) * size, "lantern");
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
const LADDER_OFF = 5.5;                        // how far off the deck's end the ladder of tiers 2 and 3 stands (a short board bridges the gap)
const FLAG_BACK = 0.81;                         // how far back across the Moonbow's lower deck its pennant's pole stands (3 short of the far edge)
const MOON_DEEPER = 6;                          // the Moonbow stands this much deeper than tier 3: its decks are twice as deep as the ladder is wide
const ladderSpan = (D) => Math.min(0.4, 4 / D); // how far either side of a deck's middle (as a share of its depth D) a ladder's two poles stand: the ladder is no wider on a deeper deck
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

// The Thornweavers' traps: each is one bundle of cut thorn thrown onto the road, which bursts its ropes where it lands and
// spreads into a mat of thorny stems over the trap's whole ground. Nothing is scaled: the stems slide out from the bundle to
// where they will lie. Once the trap is laid it is drawn from a picture (see thornPicture).
const TRAP_LANDS = (THORN_FLIGHT + THORN_BOUNCE) / 1.5;   // how far through a trap's laying its bundle has landed and come to rest (the pole throws it as the laying begins)
const trapPictures = new WeakMap();
export function drawBramblePatches(tower) {
  if (tower.specialization !== "thorn") return;
  const spec = specializationDef(tower), barbs = skillRank(tower, "barbedgrowth"), K = ARCHER_ART_SCALE;
  for (const [index, patch] of (tower.patches || []).entries()) {
    const growth = Math.min(1, patch.age / spec.growth), R = patch.radius * REACH_WIDE, RY = R * SPOT_SQUASH, seed = tower.spot * 31 + index * 7 + 3;
    if (growth < TRAP_LANDS) continue;                               // its bundle is still in the air
    const draw = () => {
      const r = rng(seed), n = Math.round(70 * (patch.radius / 40) ** 2), out = 1 - (1 - Math.max(0, (growth - TRAP_LANDS - 0.04) / (0.96 - TRAP_LANDS))) ** 3;   // out: how far the stems have spread, quickly at first
      if (out < 0.6) { ctx.save(); ctx.globalAlpha *= 1 - out / 0.6; ctx.translate(patch.x, patch.y); ctx.scale(K, K); fascine(rng(seed + 31), 0, 0, 19, 5.6); ctx.restore(); }   // the bundle as it landed, coming apart
      ctx.lineCap = "round";
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + seed, d = Math.sqrt((i + 0.5) / n) * 0.93, turn = r() * 3.14 * out + (r() - 0.5) * 0.3, half = (3.5 + r() * 4.5) * K, bow = (r() - 0.5) * 3 * K;
        const px = patch.x + ((r() - 0.5) * 15 * K) * (1 - out) + Math.cos(a) * d * R * out, py = patch.y + ((r() - 0.5) * 7 * K) * (1 - out) + Math.sin(a) * d * RY * out;
        const dx = Math.cos(turn) * half, dy = Math.sin(turn) * half * 0.55;
        ctx.strokeStyle = ["#8d7a55", "#6b5a3c", "#7a8a4a", "#5f7a3d", "#a39468", "#566b36"][Math.floor(r() * 6)]; ctx.lineWidth = 0.8 + r() * 0.5;
        ctx.beginPath(); ctx.moveTo(px - dx, py - dy); ctx.quadraticCurveTo(px, py - Math.abs(bow) - 1, px + dx, py + dy); ctx.stroke();
        spike(px - dx * 0.4, py - dy * 0.4 - 0.6, -1.57 + (r() - 0.5) * 1.4, 2.2 * K + 0.6); spike(px + dx * 0.5, py + dy * 0.5 - 0.6, -1.57 + (r() - 0.5) * 1.4, 2 * K + 0.4);
        if (r() < 0.14) leaf(px + dx * 0.2, py + dy * 0.2 - 0.5, r() * 6.28, 3, Math.floor(r() * 3));
      }
      if (out > 0.3) for (const sd of [-1, 1]) {                     // its two ropes, burst, lying where it landed
        ctx.strokeStyle = ROPE_EDGE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(patch.x + sd * 3, patch.y - 2); ctx.quadraticCurveTo(patch.x + sd * 7, patch.y + 2.5, patch.x + sd * 4, patch.y + 4); ctx.stroke();
        ctx.strokeStyle = ROPE; ctx.lineWidth = 0.7; ctx.stroke();
      }
      ctx.lineCap = "butt";
      for (let i = 0; i < barbs * 2 && growth >= 1; i++) {           // Barbed Growth: sharpened stakes set among the stems, two for each rank
        const a = i * 2.4 + seed + 1.2, d = 0.3 + (i % 3) * 0.2, px = patch.x + Math.cos(a) * d * R, py = patch.y + Math.sin(a) * d * RY;
        stake(px, py + 1, px + (i % 2 ? 1.5 : -1.5), py - 7, 2);
      }
    };
    if (growth < 1) { draw(); continue; }
    let c = trapPictures.get(patch);
    if (!c) trapPictures.set(patch, c = { key: "", seen: "" });
    thornPicture(c, barbs * 100 + patch.radius, patch.x - R - 14, patch.y - RY - 14, R * 2 + 28, RY * 2 + 26, draw);
  }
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
  if (tower.specialization === "thorn") drawThrownThorn(tower);
  if (!tower.falcons?.length) return;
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
  ctx.restore();
}

// The bolt in flight: the very one that lay on the stock, as long and as heavy, its shadow on the ground under it; struck home, it stands in the ground a moment and fades.
export function drawMoonShot(shot) {
  const k = ARCHER_ART_SCALE * depthScale(shot.tower.y), x = shot.x + shot.sx * shot.z / shot.z0, y = shot.y - shot.z, dx = Math.cos(shot.angle), dy = Math.sin(shot.angle);
  const at = (p, q) => [x + (dx * p - dy * q) * k * MOON_SIZE, y + (dy * p + dx * q) * k * MOON_SIZE];
  ctx.save();
  if (shot.stuck) ctx.globalAlpha = Math.min(1, shot.stuck / 0.2);
  else { ellipse(ctx, shot.x, shot.y, 9 * k, 1.6 * k, "rgba(30,40,20,0.22)"); line(ctx, ...at(-58, 0), ...at(-22, 0), "rgba(255,255,255,0.28)", 1.2 * k); }
  line(ctx, ...at(-22, 0), ...at(15, 0), WOOD_EDGE, 2.2 * k); line(ctx, ...at(-22, 0), ...at(15, 0), "#c9a57c", 1.1 * k);
  poly(ctx, [at(15, 2), at(21.5, 0), at(15, -2)], "#d9dee0", "#6f7678", 0.5);
  poly(ctx, [at(-22, 0), at(-17.5, 2.6), at(-15, 0)], "#eeeadb", BOW_EDGE, 0.4); poly(ctx, [at(-22, 0), at(-17.5, -2.6), at(-15, 0)], "#eeeadb", BOW_EDGE, 0.4);
  ctx.restore();
}

export function drawArmorRend(enemy) {
  if (!enemy.armorRend) return;
  const x = enemy.x + enemy.def.size * 0.5 + 4, y = enemy.y - enemy.def.size * 0.6 - (enemy.def.flying ? 18 : 0);
  for (let i = 0; i < 3; i++) line(ctx, x - 3 + i * 3, y + 3, x + i * 3, y - 3, "#edc786", 1.3);
}
