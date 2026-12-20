import { ctx, withCtx, HEALTH_BAR, rect as rect0, circle as circle0, ellipse as ellipse0, poly as poly0, line, shadow, airShadow } from "./gfx.js";
import { drawArmorRend, CREW_DRESSES, DRESS_EDGE } from "./archer.js";

// Tinting (hit flash, frost, fresh corpses) used ctx.filter, which drops the whole canvas onto a slow software
// path and made the game stutter every time an arrow landed. Instead the creature is drawn into a small scratch
// canvas, tinted there with source-atop, and copied back: a few cheap GPU operations.
const scratch = document.createElement("canvas"), sctx = scratch.getContext("2d");
function drawTinted(size, tint, drawFn) {
  const m = ctx.getTransform(), scale = Math.hypot(m.a, m.b);
  const half = Math.ceil(size * 2.2 * scale), full = half * 2;
  if (scratch.width !== full || scratch.height !== full) { scratch.width = full; scratch.height = full; }
  else { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, full, full); }
  sctx.setTransform(m.a, m.b, m.c, m.d, half, half);
  withCtx(sctx, drawFn);
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalCompositeOperation = "source-atop";
  sctx.fillStyle = tint; sctx.fillRect(0, 0, full, full);
  sctx.globalCompositeOperation = "source-over";
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, Math.round(m.e) - half, Math.round(m.f) - half);
  ctx.restore();
}

// Monster outlines stay subtle: every shape helper used here softens its outline colour to ~45% and thins it,
// so the drawings below can keep naming plain colours.
const outlineColors = new Map();
function soft(c) {
  if (outlineColors.has(c)) return outlineColors.get(c);
  if (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c)) return c;
  const color = `rgba(${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)},0.45)`;
  outlineColors.set(c, color);
  return color;
}
const rect = (c, x, y, w, h, fill, stroke, lw = 2) => rect0(c, x, y, w, h, fill, soft(stroke), lw * 0.7);
const circle = (c, x, y, r, fill, stroke, lw = 1.5) => circle0(c, x, y, r, fill, soft(stroke), lw * 0.7);
const ellipse = (c, x, y, rx, ry, fill, stroke, lw = 1.5) => ellipse0(c, x, y, rx, ry, fill, soft(stroke), lw * 0.7);
const poly = (c, pts, fill, stroke, lw = 2) => poly0(c, pts, fill, soft(stroke), lw * 0.7);
import { state } from "../state.js";
import { addLight } from "./lights.js";
import { ENEMY_SCALE, FISH_DECAY, BURST_BODY_TIME, SAC_DROP, SAC_TIME, SAC_LIFE, HATCH_TIME, hatching, flightHeight } from "../config.js";
import { rng } from "../util.js";

// Monsters are drawn with shapes and animated by their walking "phase".
// Each drawing faces right; we flip the canvas when a monster walks left.
// How high each kind's head (or whatever it carries highest) stands above its feet, or above its middle if it flies: its health bar floats that far up, and a little more
const HEAD = { goblin: 10.4, wolf: 7.5, bat: 6.5, orc: 20, skeleton: 15.2, shaman: 17.3, golem: 18.4, troll: 23.6, spider: 7.5, spiderling: 1.5, thief: 10.4, necromancer: 25.5, wyvern: 23.5 }, BAR_GAP = 3;
const NOT_HATCHING = { climb: 0, away: 0 };
export function drawEnemy(e) {
  const flying = !!e.def.flying;
  const lift = flying ? flightHeight(e) + Math.sin(e.phase * 0.7) * 3 : 0;   // flyers hover above the road
  const bob = OWN_GAIT.has(e.type) ? 0 : Math.sin(e.phase) * 1.5;
  const { climb, away } = e.hatch > 0 ? hatching(e) : NOT_HATCHING;            // one just hatched climbs up out of the hole in its mother's sac, then crawls off
  const x = away ? e.x + (e.nest.x - e.x) * away : e.x, y = away ? e.y + (e.nest.y - e.y) * away : e.y, small = 1 - away * 0.3;
  if (flying) airShadow(ctx, x, y + e.def.size * 0.45, e.def.size * 0.3, e.def.size * 0.16);
  else if (!climb) shadow(ctx, x, y + e.def.size * 0.45, e.def.size * 0.45 * small, e.def.size * 0.16 * small, e.def.size * 0.9);

  ctx.save();
  if (climb) { ctx.beginPath(); ctx.rect(x - e.def.size, y - e.def.size * 2, e.def.size * 2, e.def.size * 2 + 3); ctx.clip(); }   // (only what is above the lip of the hole shows)
  ctx.translate(x, y - lift + climb * e.def.size * 0.45);
  ctx.scale(e.dir, 1);
  if (!e.wasBlocked && !flying && !away) dust(e.phase, e.def.size);   // little puffs of dust behind the feet while walking
  ctx.translate(0, bob);
  ctx.scale(ENEMY_SCALE * small, ENEMY_SCALE * small);                         // smaller monsters, same artwork
  const body = () => CREATURES[e.type](e.phase, e.wasBlocked, e);
  if (e.hitFlash > 0) drawTinted(e.def.size, "rgba(255,255,255,0.5)", body);
  else if (e.frost) drawTinted(e.def.size, "rgba(150,210,240,0.5)", body);   // chilled: a pale, bluish tint
  else body();
  ctx.restore();

  ctx.save(); ctx.translate(0, -lift);                                        // what clings to its body rides up with a flyer, off the ground
  if (e.frost) drawIce(e);
  if (e.poison) drawPoison(e);
  if (e.staticSlow > 0) drawStatic(e);
  if (e.burn) drawFlames(e);
  ctx.restore();
  if (e.cursed > 0) drawCurse(e);                                             // (these two place themselves, and vines grow from the ground)
  if (e.rooted > 0) drawVines(e);
  drawArmorRend(e);

  // Health bar
  if (climb) return;
  const w = e.def.size, bx = x - w / 2, by = y - lift - HEAD[e.type] - BAR_GAP - HEALTH_BAR;   // just over its head, whatever its kind and however high it flies
  const pct = Math.max(e.hp / e.maxHp, 0);
  rect(ctx, bx, by, w, HEALTH_BAR, "#222");
  rect(ctx, bx, by, w * pct, HEALTH_BAR, pct > 0.5 ? "#66bb6a" : pct > 0.25 ? "#ffa726" : "#ef5350");
}

// A monster that burst apart when slain (ENEMIES.bursts: the spiders): green ichor bursts out of its shell and splashes round (the stain it leaves is
// drawn with the blood), with her legs and the pieces of her shell thrown clear to lie a moment. The same every frame, different for each.
export const ICHOR = ["#7ea634", "#4a6b1e", "#a9c95a"];   // [plain, dark, lit]
// The pieces of a burst spider, each drawn about its own middle in her coat [plain, lit, shaded, edge, pale] and to her own measure: the two halves of
// her abdomen, the carapace with her eyes and the stumps of three legs, a few shards, and her legs, some curled as a dead spider's are.
// A half of the abdomen: its dome, where along the dome it broke (from, to), the far wall of the hollow seen through the break, and its lit patch
const shellHalf = (dome, from, to, wall, sheen) => ([plain, lit, shade, rim, pale]) => {
  const crack = dome.slice(from, to + 1), hollow = [...crack, ...wall], cx = hollow.reduce((n, p) => n + p[0], 0) / hollow.length, cy = hollow.reduce((n, p) => n + p[1], 0) / hollow.length;
  piece(hollow, shade, rim, 0.45); blob(hollow.map(([x, y]) => [cx + (x - cx) * 0.66, cy + (y - cy) * 0.66]), ICHOR[1]); circle0(ctx, cx - 0.5, cy - 0.9, 0.55, ICHOR[2]);   // wet inside
  piece(dome, plain); within(dome, () => blob(sheen, lit)); piece(dome, null, rim, 0.5); trace(crack, pale, 0.35);                    // (the pale line: the thickness of the shell)
};
const shard = (pts) => ([plain, lit, , rim, pale]) => { piece(pts, plain, rim, 0.45); piece([pts[0], pts[1], [(pts[1][0] + pts[3][0]) / 2, (pts[1][1] + pts[3][1]) / 2]], lit); trace(pts.slice(-2), pale, 0.3); };
const lostLeg = (joints, widths = [1.3, 1.1, 0.75, 0.3]) => ([plain, lit, , rim]) => {
  const leg = limb(joints, widths);
  piece(leg, plain); trace([...leg, leg[0]], rim, 0.4);
  for (const [x, y] of joints.slice(1, -1)) circle0(ctx, x, y, 0.55, lit);                                                           // its knees
  circle0(ctx, joints[0][0], joints[0][1], 0.9, ICHOR[0]); circle0(ctx, joints[0][0] - 0.2, joints[0][1] - 0.3, 0.35, ICHOR[2]);        // torn off at the hip
};
const carapace = ([plain, lit, shade, rim, pale]) => {
  for (const stump of [[[2.6, 2.6], [4.2, 5.2], [3.4, 6.6]], [[0.4, 3.4], [0.8, 6.2]], [[-2, 3], [-3.4, 5.4]]]) { const leg = limb(stump, [1.2, 1, 0.8]); piece(leg, shade); trace(leg, rim, 0.4); circle0(ctx, ...stump.at(-1), 0.7, ICHOR[0]); }
  const shell = [[-4.6, -2.6], [-3.2, -4], [1, -4.4], [4.6, -2.4], [5.6, 0.6], [3.8, 3.4], [-0.4, 4.2], [-4.2, 2.8], [-5.6, 1.4], [-4.4, 0], [-5.8, -1.2]];
  piece([[-4.6, -2.6], [-5.8, -1.2], [-4.4, 0], [-5.6, 1.4], [-4.2, 2.8], [-6.6, 1.8], [-7.2, -0.6], [-6.2, -2.4]], ICHOR[1]);          // what she was torn from
  piece(shell, plain); within(shell, () => { blob([[-3.4, -2.4], [-1, -4.2], [2.4, -3.6], [0, -2]], lit); blob([[-4.4, 1.8], [0, 2.4], [5, 1.2], [4.4, 4.6], [-1, 5.2]], shade); });
  piece([[-4, -1], [-0.4, -1.9], [3.2, -1.4], [-0.4, -0.4]], pale); piece(shell, null, rim, 0.5);
  for (const [x, y, w] of [[2.5, -1.1, 1.1], [4.6, -0.1, 1.05], [0.8, -2.9, 0.6], [3.3, -2.6, 0.55], [2, 0.7, 0.38], [3, 1, 0.38], [4, 1.2, 0.38]]) { circle0(ctx, x, y, w, "#17110d"); if (w > 1) circle0(ctx, x - 0.3, y - 0.35, 0.3, pale); }
  trace([[3.4, 2.4], [4.2, 3.6]], rim, 0.6); trace([[4.8, 1.8], [5.6, 3]], rim, 0.6);                                                    // her jaws
};
// (the first three are the heavy ones: they fall nearer)
const SHELL = [
  shellHalf([[-3.8, 0.2], [-2, -4.8], [2.4, -6.6], [3.8, -4.2], [2, -2.4], [4, -0.4], [2.2, 1.6], [3.8, 3.8], [2.6, 6.4], [-2, 4.8]], 2, 8, [[5, 4.6], [6, 0.4], [5, -4.4]], [[-2.6, -1.8], [-0.6, -5], [2.2, -5.2], [0.6, -2.2]]),
  shellHalf([[-3.2, -6.6], [-2, -4.2], [-3.8, -2.4], [-1.8, -0.4], [-3.6, 1.6], [-2, 3.8], [-3.2, 6.6], [1.6, 5], [3.8, 0], [1.6, -4.6]], 0, 6, [[-5.4, 4.6], [-6.2, 0.2], [-5.2, -4.6]], [[-1, -3.4], [1, -4.6], [2.6, -1.8], [0.4, -1.4]]),
  carapace,
  shard([[-2.6, -0.6], [0.4, -2.2], [2.6, -0.4], [1.4, 1.8], [-1.6, 1.4]]), shard([[-1.8, -1], [1.6, -1.4], [2.2, 0.6], [-0.4, 1.6]]), shard([[-1.4, -0.4], [0.8, -1.4], [1.6, 0.8], [-0.8, 1]]),
  lostLeg([[-8, 2], [-2.5, -3.2], [2.6, -0.6], [8, 3]]), lostLeg([[-7, 1.6], [-1.6, -2.8], [2.8, 0.4], [6.6, 3.2]]), lostLeg([[-6.5, -1], [-1, -2.6], [3.6, -0.6], [7.4, 2.2]]),
  lostLeg([[-4, -2], [1.6, -3], [3.4, 0.6], [0.4, 2.8]]), lostLeg([[-3.4, 2], [-0.6, -2.2], [2.6, -1.4], [1.6, 1.8]]), lostLeg([[-3.6, 0.6], [0.6, -1.6], [3.8, 0.8]], [1.1, 0.75, 0.3]),
];
function burstBody(b, draw) {
  const s = b.def.size / 19 * ENEMY_SCALE, r = rng(Math.floor(b.seed * 1e6) + 1);
  ctx.save(); ctx.translate(b.x, b.y); draw(s, r); ctx.restore(); ctx.globalAlpha = 1;
}
export function drawBurstBody(b) {
  if (b.age >= BURST_BODY_TIME) return;
  const coat = lookOf(b, spiderLook).coat, k = b.age / BURST_BODY_TIME;
  burstBody(b, (s, r) => {
    const air = Math.min(1, k / 0.35), flown = 1 - (1 - air) ** 2;                 // everything flies out, slowing, and has landed a third of the way through
    const flung = () => { const a = r() * 6.2832, far = (10 + r() * 30) * s * flown, up = (8 + r() * 26) * s * 4 * air * (1 - air); return [Math.cos(a) * far, Math.sin(a) * far * 0.55 - up, a]; };
    if (k < 0.16) { ctx.globalAlpha = 1 - k / 0.16; circle0(ctx, 0, -4 * s, (5 + k * 70) * s, ICHOR[2]); circle0(ctx, 0, -4 * s, (3 + k * 45) * s, ICHOR[0]); }   // the burst itself
    ctx.globalAlpha = 1;
    for (let i = 0; i < 26; i++) {                                                  // the ichor: gouts and drops, each gone into the stain as it lands
      const [x, y, a] = flung(), w = (0.9 + r() * 2.2) * s * (1 - air * 0.4);
      if (air < 1) held(x, y, a, () => { ctx.scale(1 + (1 - air) * 1.6, 1); circle0(ctx, 0, 0, w, i % 3 ? ICHOR[0] : ICHOR[1]); circle0(ctx, -w * 0.3, -w * 0.3, w * 0.4, ICHOR[2]); });
    }
    ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    const hop = Math.min(1, Math.max(0, k - 0.35) / 0.15), rolled = flown + hop * (2 - hop) * 0.12;   // each piece lands, skips once and rolls a little on
    SHELL.forEach((part, i) => {                                                    // what is left of her: thrown clear, to lie where it drops and fade
      const a = r() * 6.2832, far = (i < 3 ? 7 + r() * 9 : 12 + r() * 24) * s * rolled, high = (8 + r() * 22) * s * 4, turn = r() * 6.2832 + (r() - 0.5) * 9 * rolled;
      held(Math.cos(a) * far, Math.sin(a) * far * 0.55 - high * (air * (1 - air) + hop * (1 - hop) * 0.2), turn, () => { ctx.scale(s, s); part(coat); });
    });
  });
}
// The strands wound round a brood sac, each a bend from one edge to another (the last three lie low enough to show on the torn one too)
const SAC_WRAPS = [
  [[-7.6, -2.4], [-3, -1.6], [0.8, -6.4]], [[-4.6, -4.8], [0.6, -2.6], [6, -3.8]], [[-1.6, -4.8], [3, -2], [8.6, -1.2]], [[2.6, -6], [3.8, -1.4], [8, 1.6]],
  [[-8.4, 0.6], [-2.6, 1.6], [3.2, 4.8]], [[-6.4, 3.6], [-0.6, 0.8], [5.6, 3.2]], [[-3.6, 4.6], [1.6, 2.4], [8.4, 0.6]],
];
// The silk sac a brood spider drops as she bursts: her young stir inside it (SAC_TIME), then tear their way out, and the sac sags flat as they leave it and lies torn till it fades
export function drawBroodSac(b) {
  burstBody(b, (s) => {
    const drop = Math.min(1, b.age / SAC_DROP);                                // it falls out of her as she bursts, and settles
    ctx.globalAlpha = Math.min(1, (SAC_LIFE - b.age) / 1);
    const spent = Math.min(1, Math.max(0, b.age - SAC_TIME) / (HATCH_TIME * 1.3)), sag = spent * spent * (3 - 2 * spent);   // it sinks and shrinks as they leave it, to lie flat and empty
    shadow(ctx, 0, 4.5 * s, 9.5 * s * drop * (1 - sag * 0.2), 3.4 * s * drop * (1 - sag * 0.2), (9 - sag * 6) * s);
    ctx.scale(s * 1.25, s * 1.25); ctx.translate(0, 1 - (1 - drop) ** 2 * 7);
    for (const [x, y, tx, ty] of [[-7, 1], [7, 1.4], [-4, 4], [4.6, 4.2]].map(([x, y]) => [x, y, x * 1.7, y * 1.5 + 1])) trace([[x, y], [tx, ty]], SILK[3], 0.3);   // threads holding it to the ground
    if (b.age < SAC_TIME) {
      const stir = (n) => drop < 1 ? 0 : Math.sin(b.age * 30 + n * 2.1) * 0.8;                    // it bulges here and there as they push at it
      toned([[-8.8, 1 + stir(0)], [-8, -2.6], [-5.2, -5.2], [-2.4, -5 + stir(1)], [0.6, -6.8], [4.4, -6.2], [6.2, -3.6], [9, -2 + stir(2)], [8.6, 1.8], [5.8, 3.6], [3.4, 5.4 + stir(3)], [-1, 4.4], [-4.8, 5.2], [-7.6, 3.6]], SILK,
        [[-7, -1.8], [-4.8, -4.4], [-2.2, -4], [0.6, -5.8], [2.6, -5], [-0.6, -3], [-4.4, -1]], [[-8.6, 2], [-3, 2.6], [2, 3.6], [8.8, 0.8], [6, 4.4], [3.4, 5.6], [-4.8, 5.4]], 0.55);
      SAC_WRAPS.forEach(([a, mid, to], i) => bend(a, [mid[0], mid[1] + stir(i) * 0.5], to, SILK[3], 0.3));
    } else {
      ctx.translate(0, 5); ctx.scale(1 - sag * 0.2, 1.3 - sag * 0.6); ctx.translate(0, -5);
      toned([[-9, 1.4], [-7.8, -1.2], [-5, -2.8], [-2.2, -2.4], [0.8, -3.8], [4.4, -3.4], [6, -1.6], [9, -0.4], [8.6, 2.4], [5.8, 3.8], [3.4, 5.2], [-1, 4.4], [-4.8, 5.2], [-7.6, 3.8]], SILK, null, [[-9, 2.4], [-3, 3], [2, 3.8], [9, 1.6], [6, 4.4], [3.4, 5.4], [-4.8, 5.4]], 0.55);
      for (const [a, mid, to] of SAC_WRAPS.slice(4)) bend(a, mid, to, SILK[3], 0.3);
      piece([[-3.6, -0.6], [-1.4, -2], [0.4, -0.8], [2.4, -1.8], [4, 0.2], [2.4, 1.8], [0.2, 1], [-1.8, 2.2]], "#3a352c", SILK[3], 0.4);   // the hole they tore
      for (const flap of [[[-3.6, -0.6], [-5.4, -2.6], [-2.6, -2.2]], [[2.4, -1.8], [4.6, -3.2], [4.2, -0.6]], [[-1.8, 2.2], [-2.6, 4], [0, 2.4]]]) piece(flap, SILK[1], SILK[3], 0.35);
    }
  });
}

// A fallen monster: first it lies on the road, then only its bones remain, then it fades.
export function drawCorpse(c) {
  const age = c.maxLife - c.life;
  const s = c.def.size / 26;
  ctx.save();
  ctx.translate(c.x, c.y);
  if (c.type === "fish") {                                       // a stranded fish: a spine with fine ribs, a forked tail and a small pointed skull
    const z = c.def.size, bone = "#e0e0e0";
    ctx.globalAlpha = Math.min(1, age / FISH_DECAY, c.life / 1.5) * 0.95;   // they show through as the body fades, and fade in their turn
    ctx.scale(c.dir, 1);
    line(ctx, -z, 0, z * 0.55, 0, bone, 1);
    for (let i = 0; i < 5; i++) { const x = -z * 0.7 + i * z * 0.27, reach = z * (0.2 + 0.07 * Math.min(i, 4 - i) * 2); line(ctx, x, -reach, x + z * 0.08, reach, bone, 0.8); }
    line(ctx, -z, 0, -z * 1.5, -z * 0.45, bone, 0.9); line(ctx, -z, 0, -z * 1.5, z * 0.45, bone, 0.9);
    poly(ctx, [[z * 0.5, -z * 0.3], [z * 1.05, 0], [z * 0.5, z * 0.3]], "#eeeeee", "#9e9e9e", 0.6);
    circle(ctx, z * 0.68, -z * 0.05, z * 0.09, "#424242");
  } else if (age < 2 && !c.critter) {                            // animals go straight to bones
    // The body lies where it fell, turned a random way and in one of three poses
    ctx.globalAlpha = 0.9;
    ctx.rotate(c.angle);
    if (c.pose === 1) ctx.scale(1, -1);                        // face down
    if (c.pose === 2) { ctx.rotate(0.5); ctx.scale(1, 0.75); } // curled on its side
    ctx.scale(c.dir, 1);
    ctx.rotate(-Math.PI / 2);
    ctx.translate(-c.def.size * 0.2, 0);
    ctx.scale(ENEMY_SCALE, ENEMY_SCALE);
    drawTinted(c.def.size, "rgba(70,60,60,0.55)", () => CREATURES[c.type](c.phase, true, c));   // drained and greyed
  } else {
    // Skeleton: a crooked spine, a random number of ribs, the skull to one side, loose bones scattered about
    ctx.globalAlpha = Math.min(1, c.life / 1.5) * 0.95;
    ctx.rotate(c.angle);
    ctx.scale(c.dir * s, s);
    const bend = c.bend;
    line(ctx, -12, 2, -2, 2 + bend * 4, "#e0e0e0", 2.2);
    line(ctx, -2, 2 + bend * 4, 8, 2 + bend * 10, "#e0e0e0", 2.2);
    for (let i = 0; i < c.ribs; i++) {
      const rx = -9 + i * (14 / c.ribs), ry = 2 + bend * (rx > -2 ? (rx + 2) * 0.9 + 4 * 0 : 0) * 0.6;
      line(ctx, rx, ry - 6, rx + bend * 2, ry + 6, "#e0e0e0", 1.6);
    }
    const sx = 13, sy = 2 + bend * 10 + c.skullSide * 3;
    circle(ctx, sx, sy, 5, "#eeeeee", "#9e9e9e", 1);
    circle(ctx, sx + 1.5, sy - 1, 1.3, "#424242"); circle(ctx, sx - 1.5, sy - 1, 1.3, "#424242");
    line(ctx, sx - 2, sy + 3, sx + 3, sy + 3, "#9e9e9e", 1);
    for (const b of c.bones) {
      const dx = Math.cos(b.a) * b.len / 2, dy = Math.sin(b.a) * b.len / 2;
      line(ctx, b.x - dx, b.y - dy, b.x + dx, b.y + dy, "#e0e0e0", 2);
      circle(ctx, b.x - dx, b.y - dy, 1.6, "#e0e0e0"); circle(ctx, b.x + dx, b.y + dy, 1.6, "#e0e0e0");
    }
  }
  ctx.restore();
}

// Willow's vines: thorny tendrils curling up from the ground around a rooted monster
function drawVines(e) {
  const s = e.def.size, t = (state.time * 1000) / 300;
  const fade = Math.min(1, e.rooted / 0.4);
  ctx.globalAlpha = fade;
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.3, bx = e.x + Math.cos(a) * s * 0.35, by = e.y + s * 0.42;
    const h = s * (0.45 + 0.1 * Math.sin(t + i));
    ctx.strokeStyle = "#558b2f"; ctx.lineWidth = 2.2; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.bezierCurveTo(bx + Math.sin(a) * 6, by - h * 0.4, bx - Math.sin(a) * 6, by - h * 0.7, bx + Math.cos(t + i) * 3, by - h);
    ctx.stroke();
    circle(ctx, bx + Math.cos(t + i) * 3, by - h, 2, "#7cb342");                                      // leaf tip
    circle(ctx, bx + Math.sin(a) * 4, by - h * 0.45, 1.2, "#33691e");                                 // thorn
  }
  ctx.globalAlpha = 1;
}

// Venom: sickly green drips and bubbles around a poisoned monster
function drawPoison(e) {
  const s = e.def.size, t = (state.time * 1000) / 350;
  ctx.globalAlpha = 0.8;
  for (let i = 0; i < 4; i++) {
    const k = (t * 0.6 + i / 4) % 1, px = e.x + Math.sin(i * 2.1 + t * 0.3) * s * 0.35, py = e.y - s * 0.1 + k * s * 0.5;
    ctx.globalAlpha = 0.8 * (1 - k);
    ellipse(ctx, px, py, 1.4, 2.2 + k * 2, "#8bc34a");
  }
  ctx.globalAlpha = 0.5; circle(ctx, e.x, e.y - s * 0.55, s * 0.3, "rgba(139,195,74,0.35)"); ctx.globalAlpha = 1;
}

// Curse: a violet skull hovering over the monster, with dark motes orbiting it
function drawCurse(e) {
  const s = e.def.size, t = (state.time * 1000) / 400, sy = e.y - s * 0.95 - flightHeight(e) - 8 + Math.sin(t * 2) * 1.5;
  const fade = Math.min(1, e.cursed / 0.5);
  ctx.globalAlpha = 0.9 * fade;
  circle(ctx, e.x, sy, 4, "#ce93d8", "#7b1fa2", 0.8);
  circle(ctx, e.x - 1.4, sy - 0.6, 1, "#4a148c"); circle(ctx, e.x + 1.4, sy - 0.6, 1, "#4a148c"); line(ctx, e.x - 1.5, sy + 2.5, e.x + 1.5, sy + 2.5, "#7b1fa2", 1);
  for (let i = 0; i < 3; i++) { const a = t * 3 + i * 2.1; circle(ctx, e.x + Math.cos(a) * 8, sy + Math.sin(a) * 3, 1.2, "#7b1fa2"); }
  ctx.globalAlpha = 1;
}

// Static: little blue sparks jumping off a monster caught in the field
function drawStatic(e) {
  const s = e.def.size, t = Math.floor((state.time * 1000) / 60);
  for (let i = 0; i < 3; i++) {
    const a = (t * 0.9 + i * 2.1) % 6.28, px = e.x + Math.cos(a) * s * 0.4, py = e.y - s * 0.3 + Math.sin(a) * s * 0.3;
    line(ctx, px, py, px + Math.sin(t + i) * 4, py - 3 - Math.cos(t * 1.3 + i) * 3, "#e1f5fe", 1.2);
  }
}

// Ice crystals clinging to a chilled monster, with a few drifting snowflakes
function drawIce(e) {
  const s = e.def.size, t = (state.time * 1000) / 400;
  const fade = Math.min(1, e.frost.time / 0.5);
  ctx.globalAlpha = 0.85 * fade;
  for (let i = 0; i < 4; i++) {
    const a = i * 1.6 + 0.4, cx = e.x + Math.cos(a) * s * 0.42, cy = e.y + Math.sin(a) * s * 0.3 - s * 0.1;
    const h = s * 0.16 + (i % 2) * s * 0.06;
    poly(ctx, [[cx, cy - h], [cx + h * 0.45, cy], [cx, cy + h * 0.6], [cx - h * 0.45, cy]], "rgba(224,247,250,0.9)", "#4dd0e1", 0.8);
  }
  ctx.globalAlpha = 0.5 * fade;
  for (let i = 0; i < 3; i++) {
    const k = (t + i / 3) % 1;
    circle(ctx, e.x + Math.sin(t * 2 + i * 2) * s * 0.3, e.y - s * 0.3 - k * s * 0.5, 1.2, "#ffffff");
  }
  ctx.globalAlpha = 1;
}

// Flames licking over a burning monster, plus a wisp of smoke
function drawFlames(e) {
  const s = e.def.size, t = (state.time * 1000) / 90;
  for (let i = 0; i < 4; i++) {
    const fx = e.x + Math.sin(t * 0.9 + i * 2.1) * s * 0.3;
    const base = e.y + s * 0.2 - i * s * 0.12;
    const hgt = s * (0.35 + 0.15 * Math.sin(t + i * 1.7));
    ctx.globalAlpha = 0.85;
    poly(ctx, [[fx - s * 0.1, base], [fx + s * 0.1, base], [fx + Math.sin(t * 1.3 + i) * 2, base - hgt]], "#ff9800");
    poly(ctx, [[fx - s * 0.05, base], [fx + s * 0.05, base], [fx + Math.sin(t * 1.3 + i) * 1.5, base - hgt * 0.6]], "#ffeb3b");
  }
  addLight(ctx, e.x, e.y - s * 0.1, s * 1.1, "flame");
  ctx.globalAlpha = 0.3;
  circle(ctx, e.x + Math.sin(t * 0.5) * 3, e.y - s * 0.7 - (t % 10) * 1.5, 3 + (t % 10) * 0.4, "#9e9e9e");
  ctx.globalAlpha = 1;
}

// ---------- Shared helpers ----------
function dust(phase, size) {
  const k = (phase / (Math.PI * 2)) % 1;
  ctx.globalAlpha = 0.18 * (1 - k);
  circle(ctx, -size * 0.3 - k * 10, size * 0.5, 2 + k * 4, "#d7ccc8");
  ctx.globalAlpha = 0.12 * (1 - ((k + 0.5) % 1));
  circle(ctx, -size * 0.45 - ((k + 0.5) % 1) * 10, size * 0.48, 2 + ((k + 0.5) % 1) * 4, "#d7ccc8");
  ctx.globalAlpha = 1;
}

// Shapes for the redrawn monsters: closed outlines through a few points, hard-cornered (`piece`) or rounded (`blob`), filled flat and
// edged in a darker shade of their own colour. The edge colours are named outright, so these skip the softened outlines above.
const EDGE = 0.72;                                                // how heavy the outlines are, against the widths named below
function paint(fill, stroke, lw) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw * EDGE; ctx.lineJoin = "round"; ctx.stroke(); }
}
function piece(pts, fill, stroke, lw = 0.6) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) i ? ctx.lineTo(pts[i][0], pts[i][1]) : ctx.moveTo(pts[i][0], pts[i][1]);
  ctx.closePath(); paint(fill, stroke, lw);
}
function blob(pts, fill, stroke, lw = 0.6) {                      // the outline curves through the middle of each side
  const n = pts.length;
  ctx.beginPath(); ctx.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
  ctx.closePath(); paint(fill, stroke, lw);
}
// A hard-cornered shape in three flat tones, as `toned` is a rounded one: a rock, with a lit face and a shaded one (both drawn inside it)
function rock(pts, [base, lit, shade, edge], light, dark, lw = 0.7) { piece(pts, base); if (dark) piece(dark, shade); if (light) piece(light, lit); piece(pts, null, edge, lw); }
// A rounded shape in three flat tones: its own colour, a lit patch and a shaded one (both drawn inside it), then its edge
function edged(pts, from, to, stroke, lw) {                       // part of a blob's outline only: from the side after point `from` round to the side after point `to`, leaving the rest open where it joins another part
  const n = pts.length, mid = (i) => [(pts[i % n][0] + pts[(i + 1) % n][0]) / 2, (pts[i % n][1] + pts[(i + 1) % n][1]) / 2];
  ctx.beginPath(); ctx.moveTo(...mid(from));
  for (let i = from + 1; i <= to; i++) ctx.quadraticCurveTo(pts[i % n][0], pts[i % n][1], ...mid(i));   // (`to` may run past the last point, back round to the first ones)
  ctx.lineCap = "round"; paint(null, stroke, lw);
}
function within(pts, draw) { ctx.save(); blob(pts); ctx.clip(); draw(); ctx.restore(); }   // paint only inside a shape: its lit and shaded patches may run past its edge
function toned(pts, [base, lit, shade, edge], light, dark, lw = 0.7) { blob(pts, base); if (dark) blob(dark, shade); if (light) blob(light, lit); blob(pts, null, edge, lw); }
const along = ([a, b, c], t) => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1]];   // a point on the curve bend() draws
function trace(pts, color, lw) {                                  // an open line through the points
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); for (let i = 0; i < pts.length; i++) i ? ctx.lineTo(pts[i][0], pts[i][1]) : ctx.moveTo(pts[i][0], pts[i][1]); ctx.stroke();
}
function bend(a, b, d, color, lw) {                               // a curve from a to d, pulled toward b
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(b[0], b[1], d[0], d[1]); ctx.stroke();
}
function limb(pts, widths) {                                      // the outline of an arm or leg: a line of joints, each with its own half thickness
  const near = [], far = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l * widths[i], ny = (b[0] - a[0]) / l * widths[i];
    near.push([pts[i][0] + nx, pts[i][1] + ny]); far.unshift([pts[i][0] - nx, pts[i][1] - ny]);
  }
  return near.concat(far);
}
function bones(pts, w, fill, edge) {                              // a run of bones end to end, knobbed at each joint: drawn as one shape, so no line crosses a joint
  trace(pts, edge, w + 0.8); for (const [x, y] of pts) circle0(ctx, x, y, w * 0.62 + 0.4, edge);
  trace(pts, fill, w); for (const [x, y] of pts) circle0(ctx, x, y, w * 0.62, fill);
}
function held(x, y, angle, draw) { ctx.save(); ctx.translate(x, y); ctx.rotate(angle); draw(); ctx.restore(); }   // something in a hand: drawn along +x from the grip
const mirrored = (pts, axis) => pts.map(([x, y]) => [axis - x, y]);

// Goblins differ: each has its own skin, vest, weapon, load and headgear, and a few marks of its own. Their cloth is dyed in the
// towers' palette (DYES). Skin colours are [plain, lit, shaded, edge].
const GOBLIN_SKINS = [["#7fae62", "#9cc67e", "#62904a", "#3d6630"], ["#86a85a", "#a2c074", "#688a44", "#445e2c"], ["#74a468", "#90be84", "#59884e", "#386034"], ["#8fb062", "#aac67c", "#70914a", "#4a6430"], ["#7aa85e", "#96c07a", "#5e8a46", "#3c622e"]];
const WOOD = "#8a6240", WOOD_LIT = "#a27a54", WOOD_EDGE = "#573a24", IRON = "#aab0ae", IRON_LIT = "#d2d7d5", IRON_EDGE = "#666c6a", HIDE = "#5a3d2a", HIDE_EDGE = "#33201a", TOOTH = "#f2ecd6";
const BELT = ["#4a3424", "#6a4c34", "#2c1e14"];   // [plain, lit, edge]
const SACK = ["#b39a72", "#c8b088", "#93794f", "#6e5a3c"], PLANKS = [WOOD, WOOD_LIT, "#70502f", IRON_EDGE], CAP = ["#7a5a40", "#94704f", "#5e4430", "#3e2a1c"];
// What a goblin fights with: the angle it is held at, and its drawing along +x from the grip
const GOBLIN_WEAPONS = [
  [-0.72, () => {                                                 // a dagger: pommel, grip, guard and a nicked blade
    blob([[-3.6, 0], [-2.8, -0.9], [-2, 0], [-2.8, 0.9]], IRON_EDGE, "#4c5250", 0.4); piece([[-2.2, -0.6], [1, -0.7], [1, 0.7], [-2.2, 0.6]], HIDE, HIDE_EDGE, 0.4);
    piece([[1.6, -1], [5, -1.5], [6.2, -1.1], [6.6, -1.5], [9.6, -0.9], [11.8, 0.1], [9.4, 0.9], [5, 1.3], [1.6, 1]], IRON, IRON_EDGE, 0.5); trace([[2.2, -0.2], [9.4, -0.1]], IRON_LIT, 0.45);
    piece([[0.7, -2.4], [1.7, -2.1], [1.9, 2.1], [0.9, 2.5], [0.4, 1.2], [0.4, -1.2]], "#8c7a46", "#5a4c26", 0.4);
  }],
  [-0.9, () => {                                                  // a club: thick at the head, grained, studded, bound at the grip
    piece([[-3, -0.7], [4, -1], [8, -2], [11, -2.4], [12.7, -1.4], [12.9, 1.2], [11, 2.4], [8, 2], [4, 1], [-3, 0.7]], WOOD, WOOD_EDGE, 0.6); piece([[4, -1], [8, -2], [11, -2.4], [11.6, -1.4], [8, -1], [4, -0.3]], WOOD_LIT);
    trace([[5, 0.4], [9, 0.8], [11.6, 0.6]], WOOD_EDGE, 0.3); trace([[6, -0.4], [10, -0.8]], WOOD_EDGE, 0.3);
    for (const [x, y] of [[9, -1.6], [11.2, 0.2], [9.6, 1.2], [11.8, -1.2]]) piece([[x - 0.5, y + 0.3], [x, y - 0.6], [x + 0.5, y + 0.3]], IRON_LIT, IRON_EDGE, 0.3);
    trace([[0.4, -0.9], [0.9, 0.9]], HIDE_EDGE, 0.45); trace([[1.4, -0.9], [1.9, 0.9]], HIDE_EDGE, 0.45);
  }],
  [-1.12, () => {                                                 // a hatchet with a bearded head
    piece([[-3.4, -0.6], [3, -0.8], [11.6, -0.7], [11.6, 0.7], [3, 0.8], [-3.4, 0.7]], WOOD, WOOD_EDGE, 0.5); trace([[-2.6, -0.2], [9, -0.2]], WOOD_LIT, 0.35);
    piece([[8.3, -1], [11.2, -1.1], [11.5, 0.9], [12.6, 4.8], [10, 5.8], [7.5, 4.7], [8.7, 2.4], [8.4, 0.9]], IRON, IRON_EDGE, 0.5); trace([[12.4, 4.6], [10, 5.5], [7.8, 4.6]], IRON_LIT, 0.5); trace([[8.6, 0.9], [11.4, 0.9]], IRON_EDGE, 0.35);
  }],
  [-1.3, () => {                                                  // a short spear: a leaf-shaped head bound to the shaft
    piece([[-9, -0.55], [13, -0.5], [13, 0.5], [-9, 0.55]], WOOD, WOOD_EDGE, 0.5); trace([[-8, -0.1], [12, -0.1]], WOOD_LIT, 0.3);
    piece([[12.6, -0.9], [14.8, -1.7], [19.2, 0], [14.8, 1.7], [12.6, 0.9]], IRON, IRON_EDGE, 0.5); trace([[13, 0], [18.4, 0]], IRON_LIT, 0.4);
    for (const x of [11, 11.7, 12.4]) trace([[x, -0.7], [x + 0.2, 0.7]], HIDE_EDGE, 0.4);
  }],
  [-0.86, () => {                                                 // a cleaver, with a hole to hang it by
    piece([[-2.8, -0.7], [1.6, -0.8], [1.6, 0.8], [-2.8, 0.7]], HIDE, HIDE_EDGE, 0.4);
    piece([[1.6, -0.9], [10.8, -1.3], [11.3, 3.6], [9.8, 4.5], [6.4, 4.2], [3, 4.1], [2.2, 1.2]], IRON, IRON_EDGE, 0.5); trace([[11.2, 3.5], [9.8, 4.3], [3.2, 3.9]], IRON_LIT, 0.5);
    blob([[9.2, -0.4], [10, -0.4], [10, 0.4], [9.2, 0.4]], IRON_EDGE); trace([[4, 0.6], [8, 0.4]], IRON_EDGE, 0.25);
  }],
];
// The parts of a goblin that never move. It stands turned 45 degrees toward us: the near half of its vest covers most of its chest and the far half
// shows as a sliver past its belly, where the buckle sits
const GOBLIN = (() => {
  const ear = [[-3.6, -12], [-8.4, -16.4], [-14.6, -18.8], [-11.4, -13.8], [-7.6, -9.8], [-4.4, -7.2]], fold = [[-5.4, -10.8], [-9, -14.8], [-12.4, -16.9], [-9.6, -12.8], [-5.8, -8.8]], crease = [[-5.6, -9.4], [-9.6, -13.4], [-12.6, -17]];
  const vest = [[-5.5, -2.4], [-4.2, -4.6], [0.6, -5.3], [1.6, -1], [1.4, 3.4], [0.4, 7], [-0.2, 9.6], [-1.6, 8.3], [-3, 9.6], [-4.6, 8.3], [-5.6, 9.2], [-6, 6.4], [-6.1, 2.4]];
  return {
    shoe: [[-2.6, -1.4], [-0.4, -1.8], [1.4, -0.8], [2.7, -0.7], [3.9, -1.7], [4.1, 0.3], [3.1, 1.6], [0.6, 1.8], [-2.2, 1.2], [-3, 0.2]],   // turned with the rest of it: shortened, its curled toe toward us
    ear, fold, crease, farEar: mirrored(ear, 5.4), farFold: mirrored(fold, 5.4), farCrease: mirrored(crease, 5.4),
    notched: [[-3.6, -12], [-8.4, -16.4], [-10.6, -17.2], [-10.2, -15.4], [-12, -16.2], [-14.6, -18.8], [-11.4, -13.8], [-7.6, -9.8], [-4.4, -7.2]],
    torso: [[-4.2, -4.6], [0.2, -5.6], [4.4, -4.4], [6.9, -0.6], [7.7, 4.6], [6, 8.8], [0.4, 10.2], [-4.8, 8.9], [-6, 4], [-5.4, -0.8]],
    vest, farVest: [[4.4, -4.4], [6.4, -1.4], [7.3, 3], [7, 6.8], [6.2, 9.2], [5.4, 8], [4.9, 9.3], [4.6, 6.6], [5, 2.6], [4.6, -1]], vestLit: [[-4.2, -4.6], [-1.6, -5], [-1, -1.4], [-1.6, 3], [-3.6, 3.4], [-3.4, -1]],
    belt: [[-5.4, 7.6], [0.6, 8.5], [6.6, 7.6], [6.4, 10], [0.6, 11], [-5.2, 10]], buckle: [[1.4, 8.2], [4.2, 8.2], [4.3, 11], [1.3, 11]], strap: [[5.2, 10.4], [6.6, 10], [6.2, 12.4], [5.4, 12.2]],
    nearArm: limb([[-4.8, -2.6], [-6.4, 0.4], [-8.2, 2.9], [-10.6, 4.6]], [2, 1.7, 1.3, 1]), nearHand: [[-11.4, 3.6], [-9.8, 3.4], [-9, 4.6], [-9.6, 6], [-11.2, 6.2], [-12, 4.9]],
    sackNeck: [[-12.4, 5.2], [-13, 3], [-11.4, 3.9], [-9.6, 2.8], [-9.6, 5.2]], sack: [[-11.8, 5], [-10.2, 5], [-8.4, 6.6], [-7.4, 9.2], [-8.4, 11.8], [-11, 12.6], [-13.8, 11.5], [-14.7, 8.8], [-13.4, 6.4]],
    sackLit: [[-13.8, 7], [-12, 5.8], [-11.4, 7.6], [-13.4, 9.6]], sackShade: [[-7.4, 9.2], [-8.4, 11.8], [-11, 12.6], [-13.8, 11.5], [-12, 11.2], [-9.6, 10.6], [-8.6, 8.6]],
    shield: [[-10.6, 0.4], [-8, 1], [-6.4, 3.4], [-6.2, 6.4], [-7.6, 9.4], [-10.4, 10.6], [-13.2, 9.6], [-14.8, 7], [-14.8, 3.8], [-13.2, 1.4]],
    shieldLit: [[-13.8, 3], [-11.4, 1.2], [-10, 3], [-12.6, 5.6]], shieldShade: [[-6.2, 6.4], [-7.6, 9.4], [-10.4, 10.6], [-13.2, 9.6], [-10.6, 9.2], [-8.4, 8], [-7.2, 5.6]], boss: [[-11.4, 4.4], [-9.6, 4.4], [-9, 5.8], [-10, 7], [-11.6, 6.6], [-12, 5.4]],
    head: [[-4.6, -11.5], [-3.2, -14.8], [0.5, -16.2], [4.5, -15.8], [8.2, -14], [10.2, -11.6], [10.6, -9], [10.4, -6.8], [9.4, -5.2], [7.6, -3.1], [4.6, -1.7], [1, -2.3], [-2.6, -4.6], [-4.8, -8]],   // (turned a little toward us: both eyes show, the far one past the nose)
    headLit: [[-4, -10.6], [-2.6, -14.4], [1, -15.6], [3.6, -15], [1, -13], [-1.6, -10], [-3.6, -8]], jaw: [[9.4, -5.2], [7.6, -3.1], [4.6, -1.7], [1, -2.3], [-2.6, -4.6], [-1, -5.4], [2.4, -3.7], [5.6, -3.7], [8.2, -5.4]],
    cap: [[-5.1, -10.6], [-3.9, -14.8], [0.4, -17], [4.8, -16.6], [8.6, -14.5], [10.2, -12.7], [12.6, -11.5], [9.6, -11.2], [2, -12.6], [-2, -12]], capLit: [[-4, -14], [0, -16.6], [3, -16.2], [-1, -13.6]], capShade: [[4, -12.4], [9.6, -11.6], [11.8, -11.7], [9, -13]],
    band: [[-4.9, -11.2], [-4.2, -13.3], [2, -14.8], [8.8, -13.7], [10.4, -11.8], [2, -12.9]], bandLit: [[-4.2, -13.3], [2, -14.8], [4, -14.4], [-2, -12.9], [-4.6, -12.2]], knot: [[-4.8, -12.6], [-8.4, -13.4], [-7.4, -11.6], [-9.6, -9.6], [-6.4, -10.2], [-4.6, -11]],
    brow: [[0.2, -13.4], [3.8, -13.4], [7, -12.1], [6.6, -11.1], [3.6, -12.2], [0.5, -12.2]], farBrow: [[7.6, -12], [9.2, -12.9], [10.3, -12.5], [9.7, -11.8], [8.4, -11.3]],
    eye: [[1.5, -10], [3, -11.7], [5.2, -11.5], [6.3, -10], [4.8, -8.6], [2.6, -8.5]], farEye: [[7.8, -10.1], [8.4, -11.3], [9.4, -11.2], [10, -10], [9.3, -8.9], [8.2, -8.9]],
    nose: [[7.4, -9.8], [8.6, -9.4], [10.2, -7.6], [10, -6.3], [8.6, -6.1], [7.4, -7]],
    fang: [[4.5, -4.6], [6.3, -4.6], [6.2, -3.4], [5.7, -2.3], [5.1, -3.5]], farFang: [[8.5, -5.3], [9.6, -5.7], [9.4, -4.5], [9, -3.8]], tongue: [[6.6, -4.3], [8, -4.5], [8.2, -3.7], [7.4, -3.2], [6.6, -3.5]],
  };
})();
// A walking monster's feet stay where they are planted: a foot reaches `stride` ahead of and behind its place, so the monster covers four
// strides to one turn of its legs. A monster's phase gains 1 for every 8 px it walks (update.js), which sets how fast the legs turn
// (size: how much smaller than the other monsters it is drawn).
const gaitOf = (stride, size = 1) => 2 * Math.PI * 8 / (4 * stride * ENEMY_SCALE * size);
// One foot at a point in the gait, `lead` of a turn ahead of the others: [how far ahead of its place across the screen, how high off the road].
// Planted and left behind as the body passes over it, then lifted and swung forward. These monsters are drawn turned to one side, so their legs
// swing only along the body, never up or down the screen, and keep at least a short step when the road runs up or down it (e.run: how much of
// its way lies across the screen).
const spell = (t, every, lasts) => Math.sin(Math.min(1, t % every / lasts) * Math.PI);   // something done now and then: rising from 0 to 1 and back over `lasts`, once every `every`
function footfall(gait, lead, stride, lift, e) {
  const u = (gait / (2 * Math.PI) + lead) % 1, ahead = stride * (u < 0.5 ? 1 - 4 * u : 4 * u - 3);
  return [ahead * Math.max(0.5, e.run ?? 1), u < 0.5 ? 0 : -Math.sin((u - 0.5) * 2 * Math.PI) * lift];
}
const GOBLIN_SIZE = 0.86, GOBLIN_GROUND = 16.4, GOBLIN_STRIDE = 3.7, GOBLIN_GAIT = gaitOf(GOBLIN_STRIDE, GOBLIN_SIZE);   // ground: how far below its middle its soles stand
const WOLF_SIZE = 1.08, WOLF_HEAD = 0.96, WOLF_GROUND = 8.4, WOLF_STRIDE = 5, WOLF_SLOPE = 0.12, WOLF_GIRTH = 4.6;   // slope: how far its back falls from the shoulders to the rump, as a real wolf's does (its forelegs are the longer). girth: how wide it is across the body. ground: how far below its middle its paws stand
// It is seen from the side, turned 45 degrees toward us: its length is that much shortened (narrow), and its front and its near side stand lower on
// the screen than its rump and its far side (turn: the sine of the angle. depth: how much of the ground's depth shows as height). pitch: how far
// its back climbs on the screen from rump to shoulders, which is its slope less the fall of its nearer front
const WOLF_TURN = 0.71, WOLF_NARROW = 0.71, WOLF_DEPTH = 0.4, WOLF_PITCH = WOLF_SLOPE - WOLF_TURN * WOLF_DEPTH, WOLF_GAIT = gaitOf(WOLF_STRIDE, WOLF_SIZE * WOLF_NARROW);
const OWN_GAIT = new Set(["goblin", "wolf", "orc", "skeleton", "shaman", "golem", "troll", "spider", "spiderling", "thief", "necromancer"]);                     // monsters whose drawing rises and falls with its own steps, not with the shared bob
// What one monster looks like among its kind, drawn once from its own number, so its corpse keeps the same look
const looks = new WeakMap();
const DYES = CREW_DRESSES.filter(([plain]) => plain !== "#d2a84a");   // what monsters dye their cloth with: the towers' palette but straw, which is too near the brown of the road
function lookFrom(n, make, e) { const r = rng(Math.floor((n || 0) * 1e6) + 1); return make(r, (list) => list[Math.floor(r() * list.length)], e); }   // the look that a number stands for
function lookOf(e, make) {
  let look = looks.get(e);
  if (!look) { look = lookFrom(e.look, make, e); looks.set(e, look); }
  return look;
}
const goblinLook = (r, pick) => {
  const load = r(), top = r();
  return {
    skin: pick(GOBLIN_SKINS), vest: pick(DYES), band: pick(DYES), weapon: pick(GOBLIN_WEAPONS), load: load < 0.5 ? "sack" : load < 0.7 ? "shield" : null,
    top: top < 0.35 ? "tufts" : top < 0.55 ? "cap" : top < 0.75 ? "band" : null, hair: r() < 0.5 ? ["#3a4a26", "#232e15"] : ["#5a4326", "#33240f"],
    notch: r() < 0.25, scar: r() < 0.2, ring: r() < 0.2, tongue: r() < 0.4, snaggle: r() < 0.25, warts: r() < 0.6, patch: r() < 0.3,
  };
};

// Orcs differ in skin, weapon, hair and outfit: a spiked iron pauldron, a fur mantle or a bare shoulder; one studded strap, two crossed through a ring, or a
// jerkin; a ragged cloth at the hips, some with leather strips over it. Its cloth is dyed in the towers' palette (DYES). A few have an ear ring, a notched ear, a scar,
// a chipped tusk or a skull on a cord.
const FUR = ["#7a6652", "#94806a", "#5e4e3e", "#43362a"];
const ORC_SKINS = [["#6f8f4e", "#8aa968", "#56733a", "#33491f"], ["#7b8c58", "#96a674", "#5f7042", "#3a4626"], ["#648a5a", "#80a676", "#4c6e44", "#2c4628"], ["#768a4a", "#92a664", "#5a6e36", "#38461e"]];
// What an orc fights with: the angle it is held at, and its drawing along +x from the grip
const ORC_WEAPONS = [
  [-1, () => {                                                    // a great club: thick at the head, grained and spiked
    piece([[-4.5, -1], [6, -1.4], [12, -3], [17, -3.8], [19.6, -2.2], [19.9, 2], [17, 3.8], [12, 3], [6, 1.4], [-4.5, 1]], WOOD, WOOD_EDGE, 0.7); piece([[6, -1.4], [12, -3], [17, -3.8], [18, -2.2], [12, -1.5], [6, -0.4]], WOOD_LIT);
    trace([[8, 0.6], [13, 1.2], [18, 0.8]], WOOD_EDGE, 0.35); trace([[9, -0.6], [15, -1.2]], WOOD_EDGE, 0.35);
    for (const [x, y, out] of [[12.6, -3], [16.4, -3.6], [13.6, 3.2], [17.2, 3.6]].map(([x, y]) => [x, y, Math.sign(y)])) piece([[x - 0.9, y], [x + 0.9, y], [x + 0.2, y + out * 2.6]], IRON_LIT, IRON_EDGE, 0.35);
    piece([[19.5, -1], [22.2, 0], [19.6, 1]], IRON_LIT, IRON_EDGE, 0.35);
    for (const [x, y] of [[14.6, -0.4], [17.4, 0.6], [11.4, 0.8]]) circle0(ctx, x, y, 0.55, IRON_LIT);
  }],
  [-1.14, () => {                                                 // a war axe with a bearded head and a spike behind it
    piece([[-5, -0.9], [20, -0.85], [20, 0.85], [-5, 0.9]], WOOD, WOOD_EDGE, 0.6); trace([[-4, -0.25], [18, -0.25]], WOOD_LIT, 0.4);
    piece([[13.4, -1.2], [18, -1.3], [18.4, 1], [20.2, 7.4], [15.8, 9], [11.6, 7.2], [13.6, 3.6], [13.2, 1]], IRON, IRON_EDGE, 0.6); trace([[20, 7.2], [15.8, 8.7], [12, 7.1]], IRON_LIT, 0.6);
    piece([[14, -1], [17.4, -1], [15.8, -4]], IRON, IRON_EDGE, 0.45); trace([[13.4, 1], [18.3, 1]], IRON_EDGE, 0.4);
  }],
  [-0.94, () => {                                                 // a maul: an iron-bound block of wood on a long haft
    piece([[-5, -0.9], [16, -0.85], [16, 0.85], [-5, 0.9]], WOOD, WOOD_EDGE, 0.6); trace([[-4, -0.25], [14, -0.25]], WOOD_LIT, 0.4);
    piece([[14, -4.4], [20.6, -4.6], [21, 4.4], [14.2, 4.6]], WOOD, WOOD_EDGE, 0.7); piece([[14, -4.4], [20.6, -4.6], [20.7, -2.8], [14, -2.6]], WOOD_LIT);
    for (const x of [14.6, 19]) { piece([[x, -4.7], [x + 1.6, -4.7], [x + 1.7, 4.7], [x + 0.1, 4.7]], IRON, IRON_EDGE, 0.4); trace([[x + 0.5, -4], [x + 0.6, 4]], IRON_LIT, 0.4); }
  }],
];
// The parts of an orc that never move
const ORC = {
  foot: [[-2.6, -2.2], [1.6, -2.3], [3, -0.9], [4.5, -0.1], [5, 1.4], [3.7, 2.7], [0.4, 2.9], [-2.8, 2], [-3.6, 0.4]], toes: [[4.7, 0.6], [3.9, 1.8], [2.4, 2.5]],   // a bare foot, turned the same way
  sandal: [[-3.6, -1.4], [2, -1.6], [5, -0.6], [6.2, 1.4], [4.7, 3.5], [0.4, 3.9], [-3.4, 3], [-4.4, 0.8]], weave: [[-3, 2.4], [-1.2, 3], [0.8, 3.3], [2.8, 3.2], [4.6, 2.6]],
  ties: [[[-3.3, 1.1], [0.2, -0.5], [3.4, 0.4]], [[1.3, 2.7], [2.9, 0.9], [4.8, 0.3]], [[-2.9, -1.5], [-0.4, -0.8], [2, -1.7]]],
  ear: [[-3.2, -17.4], [-6.6, -19.8], [-9, -22.4], [-7.6, -18], [-5.6, -15], [-3.8, -13.6]], notched: [[-3.2, -17.4], [-6.6, -19.8], [-7.6, -20.2], [-7.2, -18.8], [-9, -22.4], [-7.6, -18], [-5.6, -15], [-3.8, -13.6]], crease: [[-4.4, -15.8], [-6.4, -18.2], [-8, -21]],
  torso: [[-7, -8], [-1, -10.2], [6, -8.6], [10.2, -3], [11.2, 4], [9.2, 10], [1, 12.2], [-7, 10.4], [-9.2, 4], [-8.8, -3]],
  torsoShade: [[9, -6], [13, 3], [10.4, 12], [1, 14], [6.4, 8], [8, 1]], torsoLit: [[-7.4, -6.6], [-2, -9], [0.6, -5], [-2.6, 0.6], [-7.4, 0]],
  flap: [[-8.2, 9.4], [1, 11.4], [10, 9.2], [10.7, 14], [9.5, 17.4], [7.4, 16.2], [5.4, 18.4], [3, 16.8], [0.6, 18.8], [-2, 17.2], [-4.2, 19], [-6, 17.2], [-7.9, 18.2], [-9, 14]], flapLit: [[-7.8, 10], [-3, 11.2], [-3.6, 16.6], [-6, 16.8], [-8.4, 14]],
  folds: [[[-1, 12.6], [-1.7, 14.8], [-1.2, 17]], [[4, 12.6], [4.7, 14.6], [4.3, 16.6]], [[7.6, 12], [8.4, 13.8], [8.2, 15.8]]],
  jerkinLit: [[-8.6, -3], [-6.8, -8], [-3.4, -9.2], [-2.6, -4], [-3.6, 1.6], [-8.4, 2]],
  jerkin: [[-9.4, -3], [-7.4, -8.6], [-1.2, -10.6], [1.6, -4], [1.4, 2], [0.4, 9.4], [-8, 9.4], [-9.8, 4]], farJerkin: [[6, -9.2], [10.6, -3.4], [11.8, 4], [10, 9.4], [7.4, 9.4], [7.8, 3], [7, -2.6]],
  crossStrap: [[5.6, -8.8], [8.4, -6.4], [-7.4, 8.6], [-8.8, 5.6]], ring: [0.2, -1],   // (ring: where the two straps cross)
  tufts: [[[-12.4, -4.6], [-11.6, -1.6], [-10, -4]], [[-9.8, -3.8], [-8.6, -0.8], [-7.2, -4.2]], [[-6.8, -4.4], [-5.2, -1.8], [-4.2, -5.4]], [[-3.8, -6], [-2, -4.2], [-2.6, -7.4]]],   // the shaggy lower edge of a fur mantle
  strap: [[-7.8, -5.6], [-5.2, -8.2], [10.4, 6], [9.6, 9]], studs: [[-4.4, -4.8], [-0.2, -0.8], [4, 3.2], [8, 6.6]],
  belt: limb([[-8.4, 9.8], [-4, 11], [1, 11.6], [5.6, 11.1], [10.4, 9.7]], [1.5, 1.6, 1.7, 1.6, 1.5]), beltEnd: limb([[6.2, 11.6], [8, 13.6], [8.3, 16]], [1, 0.9, 0.45]), beltHoles: [[-5.4, 10.8], [-3, 11.4], [-0.6, 11.7], [7.9, 14.2]],
  buckle: [[3.4, 9], [5, 8.7], [6.8, 8.8], [7.2, 11], [6.9, 13.2], [5, 13.5], [3.4, 13.3], [3, 11.2]],
  skull: [[1.6, -5.8], [3.2, -6.6], [4.8, -5.8], [4.8, -4.2], [4, -3], [2.4, -3], [1.6, -4.2]],
  nearArm: limb([[-8, -5], [-10.6, 0], [-12.2, 4.6], [-12.8, 8.8]], [3.4, 3, 2.5, 2.1]), nearHand: [[-15, 8.4], [-12.6, 7.6], [-10.6, 8.8], [-10.4, 11.4], [-12.6, 12.6], [-15.2, 11.6]], fingers: [[-14.3, 11.6], [-12.6, 12.2], [-10.9, 11.6]],
  palm: [[-2.3, -2.8], [0, -3.6], [2.3, -2.8], [3, 0.4], [0, 2.2], [-3, 0.4]],   // drawn along the haft it holds, the wrist above it
  grip: [[-1.8, 2, -0.3], [-0.1, 2.1, -0.4], [1.6, 2, -0.3]],   // each finger: where along the haft, and from which edge of it to where on its front
  bracer: [[-15.6, 4.3], [-12.6, 5.4], [-9.4, 5], [-9.3, 6.9], [-9.9, 8.9], [-12.8, 9], [-15.8, 8.1], [-16, 6.2]], bracerLit: [[-15.6, 4.3], [-12.6, 5.4], [-9.4, 5], [-9.6, 6], [-12.6, 6.4], [-15.8, 5.6]], bracerShade: [[-9.3, 6.9], [-9.9, 8.9], [-12.8, 9], [-11.4, 7.4]], rivets: [[-14.2, 7.2], [-11, 7.6]],
  pauldron: [[-12.8, -5], [-11.8, -9.4], [-7.4, -11.4], [-3.2, -9.8], [-2.8, -6.2], [-6.6, -4.2], [-10.6, -3.4]], pauldronLit: [[-12, -8], [-9, -10.6], [-6.4, -10.4], [-8.6, -8], [-11.4, -6]], pauldronShade: [[-2.4, -8.6], [-2.4, -5], [-7, -3.4], [-11.6, -2.6], [-7.4, -5.2], [-4.2, -6.6]],
  spikes: [[[-12, -8.4], [-13.8, -12.6], [-10, -10]], [[-8.8, -10.8], [-8, -15.2], [-5.8, -10.8]], [[-4.6, -10], [-2.2, -13.4], [-2.8, -8.4]]],
  head: [[-4.4, -17.6], [-3, -21.2], [0.8, -23], [5, -22.6], [8.8, -20.6], [10.8, -18], [11.2, -15.4], [11.6, -12.6], [11, -9.8], [8.6, -7.6], [4.8, -6.4], [0.8, -7.4], [-2.8, -10], [-4.8, -13.6]],
  headLit: [[-3.8, -16.6], [-2.4, -20.6], [1.2, -22.4], [4, -21.6], [1.2, -19.4], [-1.4, -16], [-3.4, -13.6]], jaw: [[11, -9.8], [8.6, -7.6], [4.8, -6.4], [0.8, -7.4], [-2.8, -10], [-1, -11], [2.6, -9], [6, -9], [9.2, -10.8]],
  bun: [[-0.8, -22.4], [0.4, -24.8], [3, -25], [4.4, -22.8], [2, -21.8]], tail: [[0.6, -24.4], [2.8, -24.6], [3.6, -27.8], [1.2, -29.6], [-1.6, -28], [0.4, -27]],
  strip: [[7.9, -20.8], [7.6, -24.6], [5.8, -23.6], [5, -26.8], [3.2, -25.4], [2, -27.6], [0.4, -25.8], [-1.2, -26.8], [-2.2, -24.2], [-3.8, -23.8], [-3.6, -20.2], [0.8, -22.6], [5, -22.2]],   // a strip of hair standing high down the middle of a shaved head
  brow: [[-0.4, -19], [4, -19.4], [7.8, -17.8], [7.3, -16.5], [3.8, -17.8], [0, -17.5]], farBrow: [[8.3, -17.6], [10, -18.6], [11.2, -18], [10.6, -17.1], [9.2, -16.8]],
  eye: [[1.6, -15.6], [3, -17], [5.2, -16.8], [6.2, -15.6], [4.8, -14.4], [2.6, -14.4]], farEye: [[8.5, -15.8], [9.1, -16.8], [10.1, -16.7], [10.7, -15.7], [10, -14.8], [8.9, -14.8]],
  nose: [[7.6, -15], [9, -14.6], [11, -12.8], [10.8, -11.4], [9.2, -11.2], [7.8, -12.2]],
  // The tusks stand either side of the middle of its face, which is turned away with the nose: the near one well this side of it, the far one small and half behind it
  tusk: [[4.1, -9.8], [6.4, -9.3], [6.3, -11.8], [5.4, -14], [4.7, -11.8]], chippedTusk: [[4.1, -9.8], [6.4, -9.3], [6.3, -11.6], [5.6, -11.2], [4.7, -11.8]], farTusk: [[9.9, -10.1], [11.3, -10.6], [11.5, -11.9], [11.2, -13], [10.5, -11.7]],
};
const ORC_STRIDE = 4.4, ORC_GAIT = gaitOf(ORC_STRIDE);
const orcLook = (r, pick) => {
  const top = r(), wear = r(), gear = r();
  return {
    skin: pick(ORC_SKINS), cloth: pick(DYES), weapon: pick(ORC_WEAPONS), top: top < 0.3 ? "knot" : top < 0.55 ? "strip" : top < 0.8 ? "crest" : null, hair: r() < 0.6 ? ["#2c2f2e", "#151716"] : ["#4a3320", "#2a1c10"],
    notch: r() < 0.25, scar: r() < 0.35, ring: r() < 0.4, chipped: r() < 0.25, skull: r() < 0.5,
    shoulder: wear < 0.5 ? "iron" : wear < 0.8 ? "fur" : null, chest: gear < 0.4 ? "strap" : gear < 0.7 ? "cross" : "jerkin", strips: r() < 0.4, sandals: r() < 0.6,
  };
};

// Skeletons differ in the colour of their bones, weapon, helm (a pot helm, one with a nasal bar, a brimmed kettle hat, or a cracked bare skull) and shield
// (round and whole or chipped, a painted kite shield, or none), and in what is left of their clothes: a rag at the hips, short or long, and on some a
// tattered tabard, a scarf or a rusted pauldron, the cloth dyed in the towers' palette (DYES). Some have lost a rib, a few the jaw.
// Bone and old iron are [plain, lit, shaded, edge].
const BONES = [["#e2dac2", "#f3eddc", "#b9af95", "#776e57"], ["#d8c9a0", "#eadfbe", "#b0a078", "#6f6444"], ["#c9c6b8", "#dedccf", "#a19e90", "#66645a"]], OLD_IRON = ["#8f8a82", "#b0aba2", "#6c6760", "#55504a"], RUST = "#8a5232";
// What a skeleton fights with: the angle it is held at, and its drawing along +x from the grip
const SKELETON_WEAPONS = [
  [-0.95, () => {                                                 // a notched sword, pitted with rust
    piece([[-2.2, -0.55], [1, -0.55], [1, 0.55], [-2.2, 0.55]], HIDE, HIDE_EDGE, 0.4); blob([[-3.4, 0], [-2.7, -0.8], [-2, 0], [-2.7, 0.8]], OLD_IRON[2], OLD_IRON[3], 0.4);
    piece([[1.8, -1], [6, -1.1], [6.6, -0.4], [7.3, -1.1], [12, -0.8], [14.2, 0], [12, 0.8], [9.2, 1], [8.6, 0.3], [7.9, 1], [1.8, 1]], OLD_IRON[1], OLD_IRON[3], 0.5); trace([[2.4, -0.2], [12.4, -0.1]], "#c9c5bd", 0.4);
    for (const [x, y] of [[4, 0.4], [10.4, -0.4]]) blob([[x - 0.7, y - 0.3], [x + 0.6, y - 0.4], [x + 0.7, y + 0.3], [x - 0.5, y + 0.4]], RUST);
    piece([[0.9, -2.2], [1.9, -2.1], [1.9, 2.1], [0.9, 2.2]], OLD_IRON[0], OLD_IRON[3], 0.4);
  }],
  [-1.05, () => {                                                 // a flanged mace
    piece([[-3, -0.6], [9.4, -0.55], [9.4, 0.55], [-3, 0.6]], WOOD, WOOD_EDGE, 0.5); trace([[-2.4, -0.15], [8.6, -0.15]], WOOD_LIT, 0.3);
    for (const out of [-1, 1]) piece([[8.8, out * 0.5], [10, out * 2.5], [12.2, out * 2.7], [13.2, out * 0.5]], OLD_IRON[0], OLD_IRON[3], 0.45);
    piece([[8.6, -1], [13.4, -1], [14.4, 0], [13.4, 1], [8.6, 1]], OLD_IRON[1], OLD_IRON[3], 0.45); blob([[10.6, -0.5], [11.8, -0.6], [11.9, 0.4], [10.7, 0.5]], RUST);
  }],
  [-0.95, () => {                                                 // a sword snapped off short
    piece([[-2.2, -0.55], [1, -0.55], [1, 0.55], [-2.2, 0.55]], HIDE, HIDE_EDGE, 0.4); blob([[-3.4, 0], [-2.7, -0.8], [-2, 0], [-2.7, 0.8]], OLD_IRON[2], OLD_IRON[3], 0.4);
    piece([[1.8, -1], [6, -1.1], [7.6, -1], [8.8, -0.2], [7.7, 0.3], [8.4, 1], [1.8, 1]], OLD_IRON[1], OLD_IRON[3], 0.5); trace([[2.4, -0.2], [7.4, -0.2]], "#c9c5bd", 0.4);
    blob([[3.6, 0.1], [4.9, 0], [5, 0.7], [3.8, 0.8]], RUST); piece([[0.9, -2.2], [1.9, -2.1], [1.9, 2.1], [0.9, 2.2]], OLD_IRON[0], OLD_IRON[3], 0.4);
  }],
  [-1.1, () => {                                                  // a rusted axe with a bearded head
    piece([[-3.4, -0.55], [11.6, -0.5], [11.6, 0.5], [-3.4, 0.55]], WOOD, WOOD_EDGE, 0.5); trace([[-2.6, -0.15], [9, -0.15]], WOOD_LIT, 0.3);
    piece([[8.2, -0.9], [11.2, -1], [11.5, 0.9], [12.6, 4.8], [10, 5.8], [7.4, 4.6], [8.6, 2.4], [8.3, 0.9]], OLD_IRON[1], OLD_IRON[3], 0.5); trace([[12.4, 4.6], [10, 5.5], [7.7, 4.5]], "#c9c5bd", 0.45);
    blob([[9.4, 1.6], [10.8, 1.4], [11, 2.6], [9.6, 2.8]], RUST);
  }],
  [-1.3, () => {                                                  // a spear, its head pitted
    piece([[-8, -0.5], [13, -0.45], [13, 0.45], [-8, 0.5]], WOOD, WOOD_EDGE, 0.5); trace([[-7, -0.1], [12, -0.1]], WOOD_LIT, 0.3);
    piece([[12.6, -0.8], [14.6, -1.6], [18.6, 0], [14.6, 1.6], [12.6, 0.8]], OLD_IRON[1], OLD_IRON[3], 0.5); blob([[14.4, -0.4], [15.6, -0.5], [15.7, 0.4], [14.5, 0.5]], RUST);
  }],
];
// The parts of a skeleton that never move
const SKELETON = {
  spine: [[0.8, 5], [0.5, -5.4]], pelvis: [[-3.6, 4.6], [0.4, 4], [4.6, 4.8], [5.2, 6.6], [2.8, 8], [0.7, 7.2], [-1.6, 8], [-4, 6.6]], pelvisHole: [[1.6, 5.6], [3.4, 5.4], [3.8, 6.6], [2.6, 7.2], [1.6, 6.6]],
  rag: [[-0.8, 6], [3.8, 6.2], [3.6, 10.8], [2.4, 9.9], [1.4, 11.6], [0.2, 10.1], [-0.8, 11]], ragLit: [[-0.5, 6.4], [1.2, 6.5], [0.9, 9.4], [-0.5, 9.8]], belt: [[-4.2, 4.2], [0.6, 5], [5.4, 4.2], [5.2, 5.9], [0.6, 6.8], [-4, 5.9]],
  chest: [[-4.6, -4.4], [-1, -5.6], [3.6, -5], [5.8, -2.4], [5.6, 1.6], [3.6, 4], [0, 4.4], [-3.6, 3.4], [-5.2, 0.4]], sternum: [[2.3, -4.6], [2.7, 1.6]], collar: [[-4.6, -4.9], [0.6, -5.7], [5.4, -4.8]],
  shield: [[-10.4, -2.4], [-7.6, -1.4], [-6.2, 1.6], [-6.2, 5.2], [-7.6, 8.2], [-10.4, 9.2], [-13, 8.2], [-14.4, 5.4], [-14.4, 1.6], [-13, -1.2]],
  chipped: [[-10.4, -2.4], [-9, -2], [-8.6, -0.2], [-7.4, -0.8], [-6.2, 1.6], [-6.2, 5.2], [-7.6, 8.2], [-10.4, 9.2], [-11.4, 7.4], [-12.8, 8], [-14.4, 5.4], [-14.4, 1.6], [-13, -1.2]],
  shieldLit: [[-13.6, 0.8], [-11.2, -1.6], [-9.6, 0.6], [-12.4, 3.6]], shieldShade: [[-6.2, 5.2], [-7.6, 8.2], [-10.4, 9.2], [-13, 8.2], [-10.6, 7.8], [-8.4, 6.6], [-7.2, 4.2]],
  kite: [[-13.8, -1.8], [-10.4, -2.8], [-6.8, -1.8], [-6.2, 2.4], [-7.4, 6.2], [-10.2, 10.6], [-13, 6.4], [-14.4, 2.4]], kiteStripe: [[-11.1, -2.6], [-9.6, -2.6], [-9.5, 9.4], [-10.2, 10.6], [-11, 9.4]],
  tabard: [[-4.6, -5], [-0.6, -5.8], [2.3, -4.9], [2.7, 0], [2.3, 4.2], [1.1, 3.1], [0.1, 4.8], [-1.3, 3.3], [-2.5, 4.6], [-3.8, 3.1], [-4.8, -1]], tabardLit: [[-4.2, -4.6], [-1.6, -5.2], [-1.2, -1], [-2, 2], [-4.2, 1.6]], tear: [[-0.6, -1.6], [0.8, -2.6], [1.2, -0.4], [0.2, 1], [-0.8, 0.2]],
  scarf: [[-3.8, -6.6], [0.6, -5.4], [5.4, -6.4], [5.8, -4.6], [3, -3.4], [2.7, -0.6], [1.4, -1.7], [0.5, -3.4], [-3.6, -4.6]], scarfLit: [[-3.4, -6], [0, -5], [-0.2, -4], [-3.3, -4.9]],
  pauldron: [[-7.2, -4], [-6.6, -6.9], [-4.1, -8], [-1.8, -6.9], [-2, -4.6], [-4.4, -3.5]], pauldronLit: [[-6.6, -5.4], [-5.4, -7.2], [-3.8, -7.4], [-5, -5.6]], pauldronShade: [[-1.6, -6.4], [-1.8, -4.2], [-4.6, -3], [-3.6, -4.8]],
  longRag: [[-3.9, 5.7], [-0.7, 5.9], [-0.9, 9.8], [-1.9, 8.9], [-2.8, 10.3], [-3.9, 8.7]],
  boss: [[-11.4, 2.2], [-9.6, 2.2], [-8.9, 3.6], [-9.8, 4.9], [-11.5, 4.7], [-12, 3.4]], rivets: [[-10.4, -0.8], [-7.4, 3.4], [-10.4, 7.6], [-13.2, 3.4]],
  skull: [[-3.6, -11], [-2.6, -14.6], [0.6, -16.2], [4.2, -15.8], [6.6, -13.6], [7.2, -11], [6.8, -9], [5.6, -8.2], [5.4, -6.8], [2.4, -6.4], [0.4, -6.8], [-0.4, -8.4], [-2.8, -9]],
  skullLit: [[-3, -11], [-2, -14.2], [1, -15.6], [3, -15], [0.6, -13.4], [-1, -11], [-2.4, -9.6]], skullShade: [[7.6, -13], [7.8, -8.6], [5.4, -6], [1.6, -6], [4.4, -7.6], [6.2, -10]],
  socket: [[1, -11.6], [2.6, -12.8], [4.2, -12.2], [4.4, -10.6], [3, -9.8], [1.4, -10.2]], farSocket: [[5.5, -12], [6.3, -12.6], [7, -11.8], [6.8, -10.6], [5.8, -10.4]], nose: [[4.8, -9.5], [5.6, -9.9], [5.9, -8.5], [4.9, -8.4]],
  jaw: [[0.2, -6.8], [2.4, -5.9], [5.3, -6.4], [5.5, -4.8], [2.7, -4], [0.7, -4.8]],
  helm: [[-4, -11.4], [-3.1, -15.2], [0.6, -17.2], [4.6, -16.6], [7.1, -14.2], [7.7, -11.9], [5, -12.9], [1.6, -13.1], [-1.8, -12.4]], helmLit: [[-3.4, -12.6], [-2.4, -15.2], [0.8, -16.6], [2.6, -16], [0, -14.4], [-1.6, -12.4]], helmShade: [[5.2, -16.4], [8, -14], [8, -11.6], [5, -12.6], [5.8, -14]],
  band: [[-3.9, -11.7], [-1.8, -12.6], [1.6, -13.3], [5, -13.1], [7.6, -12.1]], nasal: [[5.4, -13], [6.6, -12.8], [6.5, -9.2], [5.6, -9.4]],
  brim: [[-5.8, -11.6], [-1.6, -13.2], [3, -13.9], [8, -13.3], [9.8, -12], [8.6, -11.3], [3, -12.3], [-1.6, -11.7], [-5, -10.5]],
  rust: [[[-1.6, -14.6], [-0.4, -15.2], [0.2, -14.2], [-1, -13.6]], [[3.6, -15.4], [4.8, -15.2], [4.6, -14.2], [3.6, -14.4]]],
};
const SKELETON_SIZE = 1.15, SKELETON_GROUND = 16.6, SKELETON_STRIDE = 3.6, SKELETON_GAIT = gaitOf(SKELETON_STRIDE, SKELETON_SIZE);   // ground: how far below its middle its feet stand
const skeletonLook = (r, pick) => {
  const helm = r(), shield = r();
  return {
    bone: pick(BONES), cloth: pick(DYES), paint: pick(DYES), weapon: pick(SKELETON_WEAPONS), helm: helm < 0.3 ? "pot" : helm < 0.55 ? "nasal" : helm < 0.8 ? "kettle" : null,
    shield: shield < 0.3 ? "whole" : shield < 0.5 ? "chipped" : shield < 0.75 ? "kite" : null, gap: r() < 0.35 ? 1 + Math.floor(r() * 3) : -1,   // paint: the colour of its scarf and its kite shield. gap: which rib is gone
    tabard: r() < 0.3, scarf: r() < 0.25, pauldron: r() < 0.25, longRag: r() < 0.35, jawless: r() < 0.12,
  };
};

// Shamans are goblins (their skins and ears) and differ in the robe and the feathers, dyed in the towers' palette (DYES), in the mask (plain, horned,
// toothed or painted), in what crowns the staff, what the near hand shakes and what is strung about the neck, and in the odds and ends: a fur mantle, a dyed band
// above the hem, a patch, a flask for the pouch, a beard, a tooth in the ear.
const GOURD = ["#b08a4a", "#c9a563", "#8c6a34", "#5e4520"];
// Something hung on a string of length l from (x, y), swinging by `swing` radians about straight down: `draw` draws it from the end of the string
const hung = (x, y, l, swing, draw) => held(x, y, swing, () => { trace([[0, 0], [0, l]], HIDE_EDGE, 0.25); ctx.translate(0, l); draw(); });
const hungTooth = () => piece([[-0.45, -0.1], [0.45, -0.1], [0, 1.6]], TOOTH, "#8c8672", 0.3);
// What crowns a shaman's staff, drawn from the top of the shaft upward (bone colours, its feathers to hang one from it, and the time t that stirs whatever hangs)
const SHAMAN_STAFFS = [
  (bone, boneLit, boneRim, feathers, t) => {                        // a small skull, lashed on, its sockets smouldering, with a feather swaying from the lashing
    const [plume] = feathers[0][2], glint = 0.55 + 0.45 * Math.sin(t * 1.3);
    held(-0.4, 0.6, Math.sin(t * 1.7) * 0.25, () => piece([[0, 0], [-1.8, 3], [-1.2, 5.4], [-0.2, 3.2], [0.6, 0.6]], plume, DRESS_EDGE.get(plume), 0.35));
    blob([[-2.6, -2.2], [-2, -4.8], [0.2, -5.8], [2.2, -4.8], [2.7, -2.6], [1.7, -0.8], [1.2, 0.5], [-0.8, 0.5], [-1.4, -0.8]], bone, boneRim, 0.5); blob([[-2, -3], [-1.4, -4.6], [0.2, -5.2], [-0.4, -3.6], [-1.2, -2.4]], boneLit);
    for (const [x, w] of [[-0.8, 0.62], [1.2, 0.5]]) { circle0(ctx, x, -2.8, w, "#211d18"); circle0(ctx, x, -2.8, w * 0.5, `rgba(182,216,106,${glint})`); }
    trace([[0.2, -1.6], [0.3, -1]], "#211d18", 0.35); for (const y of [0.6, 1.3]) trace([[-0.9, y], [0.9, y + 0.2]], HIDE_EDGE, 0.45);
  },
  (bone, boneLit, boneRim, feathers, t) => {                        // a forked branch, bones swinging from it on strings
    for (const tine of [[[0, 0.4], [-1.2, -2.4], [-3.4, -4.4], [-3.6, -6.8]], [[0, 0.4], [0.8, -2.8], [2.6, -4.8], [2.2, -7.4]], [[-1.2, -2.4], [-0.4, -5.4]]]) { trace(tine, WOOD_EDGE, 1.5); trace(tine, WOOD, 0.8); }
    for (const [i, [x, y]] of [[-3.5, -5], [2.5, -5.4], [-0.4, -4.6]].entries())
      hung(x, y, 2.4 + i * 0.7, Math.sin(t * 1.9 + i * 1.3) * 0.3, () => piece([[-0.5, 0], [0.5, 0], [0.3, 1.7], [-0.3, 1.7]], bone, boneRim, 0.3));
  },
  (bone, boneLit, boneRim, feathers, t) => {                        // a dried gourd, feathers bound under it and stirring
    for (const [i, [, , dye]] of feathers.slice(0, 2).entries()) { const side = i ? 1 : -1; held(0, 0.4, side * Math.sin(t * 1.6 + i) * 0.2, () => piece([[0, 0], [side * 2.6, 1.8], [side * 2.2, 4.4], [side * 0.9, 2.2]], dye[0], DRESS_EDGE.get(dye[0]), 0.35)); }
    toned([[-1, 0.4], [-2.6, -1.6], [-2.8, -4.2], [-1.2, -6], [0, -7.4], [1.2, -6], [2.8, -4.2], [2.6, -1.6], [1, 0.4]], GOURD, [[-2.2, -2], [-2.2, -4.2], [-0.8, -5.6], [-0.4, -3.4]], [[2.8, -4.2], [2.6, -1.6], [1, 0.4], [1.2, -1.6]], 0.5);
    for (const y of [0.5, 1.2]) trace([[-0.9, y], [0.9, y + 0.2]], HIDE_EDGE, 0.45); for (const [x, y] of [[-1, -3], [0.8, -2.2], [0.2, -4.6]]) circle0(ctx, x, y, 0.3, GOURD[3]);
  },
  (bone, boneLit, boneRim, feathers, t) => {                        // a pair of horns bound to the shaft, a tooth swinging from a cord strung between their tips
    for (const side of [-1, 1]) blob([[side * 0.3, 0.4], [side * 2.4, -1.2], [side * 3.4, -4], [side * 2.6, -7], [side * 2.2, -4.2], [side * 1.2, -2.2], [0, -1]], bone, boneRim, 0.45);
    for (const y of [0.4, 1.1]) trace([[-0.9, y], [0.9, y + 0.2]], HIDE_EDGE, 0.45);
    bend([-2.6, -6.6], [0, -4.4], [2.6, -6.6], HIDE_EDGE, 0.25); hung(0, -5.5, 0.9, Math.sin(t * 2.1) * 0.4, hungTooth);
  },
];
// What a shaman shakes in its near hand, drawn along +x from the grip (the time t stirs it)
const SHAMAN_CHARMS = [
  (t) => {                                                        // a gourd rattle, its tuft of quills flicking as it is shaken
    piece([[-1.6, -0.45], [3.2, -0.5], [3.2, 0.5], [-1.6, 0.45]], WOOD, WOOD_EDGE, 0.4);
    toned([[3, -1.5], [5.4, -2.3], [7.4, -1.3], [7.9, 0.6], [6.4, 2.1], [4, 1.9], [2.8, 0.4]], GOURD, [[3.6, -1.2], [5.4, -1.9], [6, -0.8], [4.2, -0.2]], [[7.9, 0.6], [6.4, 2.1], [4, 1.9], [5.8, 1], [7, -0.2]], 0.5);
    for (const [x, y] of [[4.6, 0.6], [6, -0.4], [6.4, 1]]) circle0(ctx, x, y, 0.28, GOURD[3]);
    for (const a of [-0.5, 0.3]) trace([[7.6, 0.2], [9.8, 0.2 + a * 2.6 + Math.sin(t * 4 + a) * 0.6]], TOOTH, 0.5);
  },
  (t) => {                                                        // a tied bundle of smouldering herbs: its ember breathes, and a thread of smoke wavers up from it in puffs
    const ember = 0.5 + 0.5 * Math.sin(t * 2.6), waver = Math.sin(t * 1.5) * 0.9;
    piece([[-1.6, -0.9], [6.4, -1.3], [7.4, -0.3], [6.6, 1.1], [-1.6, 0.9]], "#8a9466", "#4f5a34", 0.45); for (const x of [0.6, 2.6, 4.6]) trace([[x, -1], [x + 0.4, 1]], "#c9b88a", 0.4);
    blob([[6.6, -0.8], [7.8, -0.5], [7.8, 0.6], [6.8, 0.9]], "#3a342c"); circle0(ctx, 7.5, 0, 0.32 + ember * 0.12, "#e07a3a"); circle0(ctx, 7.5, 0, 0.16, `rgba(255,214,140,${ember})`);
    bend([7.8, 0], [10.4, -1.2 + waver], [11.6, 1.2 - waver * 0.5], "rgba(236,236,226,0.4)", 0.6); bend([11.6, 1.2 - waver * 0.5], [12.8, 3 - waver], [15, 2 + waver * 0.6], "rgba(236,236,226,0.25)", 0.5);
    for (const lead of [0, 0.5]) { const u = (t * 0.25 + lead) % 1; circle0(ctx, 9 + u * 8, Math.sin(u * 5 + lead * 4) * 1.4, 0.5 + u * 0.9, `rgba(236,236,226,${(1 - u) * 0.28})`); }
  },
  (t) => {                                                        // a long bone, teeth jangling from it on strings
    blob([[-1.6, -0.5], [5.6, -0.6], [6.4, -1.3], [7.4, -0.9], [7.3, 0], [7.5, 0.9], [6.5, 1.2], [5.6, 0.6], [-1.6, 0.5]], BONES[0][0], BONES[0][3], 0.4);
    for (const [i, [x, l]] of [[1.6, 1.6], [3.4, 2.4], [5.2, 1.8]].entries()) hung(x, 0.5, l, 1.5 + Math.sin(t * 4 + i * 1.7) * 0.35, hungTooth);   // 1.5: the bone is held upright, so down is along it
  },
];
// What a shaman strings about its neck: each is drawn at one place on the string (bone colours, and a dye for a bead)
const SHAMAN_STRINGS = [
  (x, y) => piece([[x - 0.5, y - 0.6], [x + 0.5, y - 0.5], [x + 0.1, y + 1.3]], TOOTH, "#8c8672", 0.3),
  (x, y, bone, boneRim, dye) => { circle0(ctx, x, y + 0.2, 0.75, DRESS_EDGE.get(dye)); circle0(ctx, x, y + 0.2, 0.5, dye); },
  (x, y, bone, boneRim) => piece([[x - 0.4, y - 0.4], [x + 0.4, y - 0.4], [x + 0.5, y + 1.5], [x - 0.5, y + 1.5]], bone, boneRim, 0.3),
];
// The parts of a shaman that never move, and are not the goblin's
const SHAMAN = {
  robe: [[-5.4, -3.6], [-1, -5.3], [4.6, -4.2], [7, 0], [8.2, 6], [8.7, 12.2], [6.6, 11.2], [4.9, 13.2], [2.6, 11.7], [0.6, 13.6], [-1.6, 11.9], [-3.8, 13.4], [-5.8, 11.7], [-6.9, 6], [-6.4, 0]],
  robeLit: [[-5.2, -3], [-1.6, -4.6], [-0.8, 0], [-1.6, 6], [-5.8, 6.4], [-5.8, 0]], robeShade: [[6, -3.6], [8.8, 2], [9.4, 13], [4.4, 14], [6, 8], [6.2, 2]],
  opening: [[1.6, -4.8], [2.6, 0], [3.6, 5], [4.2, 12.2]], rope: [[-6.9, 4.6], [0.6, 6], [8, 4.8]], pouch: [[3.2, 5.6], [5.8, 5.4], [6.4, 7.6], [5.6, 9.4], [3.6, 9.4], [2.8, 7.6]],
  teeth: [[-1.8, -3], [0, -2.2], [1.8, -2], [3.6, -2.6], [-3, -3.9]], trim: [[-7, 8.6], [0.6, 10.2], [9, 9]],
  flask: [[3.6, 5.6], [5, 5.6], [5.2, 6.6], [6.4, 7.8], [6.2, 9.6], [4.4, 10.2], [2.8, 9.4], [2.6, 7.8], [3.6, 6.6]], flaskLit: [[3.2, 7.6], [4, 7], [4.2, 8.6], [3.4, 9]], stopper: [[3.8, 4.8], [4.8, 4.8], [4.9, 5.7], [3.7, 5.7]],
  mantle: [[-6.4, -2.6], [-3.4, -5.2], [1, -5.9], [5.2, -4.7], [7.5, -1.8], [6.9, 0.3], [5.2, -0.5], [3.4, 0.9], [1.2, -0.5], [-1.2, 0.9], [-3.4, -0.3], [-5.4, 1], [-7, -0.6]],
  mantleLit: [[-5.8, -2.6], [-3.2, -4.6], [0.6, -5.2], [-0.6, -3.4], [-4, -2]], mantleTufts: [[-4.6, -2], [-2, -3], [0.8, -2.6], [3.4, -3], [5.6, -2], [-0.6, -1.2], [2.4, -1], [-3, -0.8]],
  beard: [[2.8, -4.5], [6.8, -4.3], [6.2, -2.4], [5.4, -0.6], [4.7, 0.6], [4.1, -0.8], [3.3, -2.6]],
  nearHand: [[-11.6, 3.2], [-9.9, 3], [-9.1, 4.2], [-9.7, 5.6], [-11.3, 5.8], [-12.1, 4.5]],
  mask: [[-1.4, -14.4], [3.4, -15.5], [8.2, -14.1], [10.6, -11.5], [10.9, -8.6], [10.2, -6.2], [8.6, -6], [7.4, -7], [5, -7.4], [2, -7.8], [0, -9.2], [-1.6, -11.6]],
  maskLit: [[-1, -13.6], [2.6, -14.8], [4.6, -14], [1.6, -12.4], [-0.6, -10.4]], maskShade: [[8.6, -14.4], [11.4, -11.4], [11.2, -5.6], [8.6, -5.6], [9.6, -9]],
  slit: [[8.2, -8.6], [9, -8.9], [9.3, -7.4], [8.5, -7.2]], crack: [[2.4, -15.2], [2.9, -13.8], [2.3, -12.8]],
  horns: [[[-0.6, -13.8], [-2.4, -17.2], [-1.8, -19.8], [-0.4, -17.2], [1.2, -14.6]], [[6.8, -14.5], [8.2, -17.4], [9.8, -19], [9.2, -16.4], [8.6, -14]]],
  stripes: [[[0.2, -9], [2.2, -8.2]], [[0.4, -10.2], [1.4, -9.8]], [[5.6, -13.8], [6, -12.6]], [[6.8, -13.6], [7.2, -12.5]]],
  band: [[-4.9, -11.4], [-4.3, -13.5], [2, -15], [8.8, -13.9], [10.4, -12], [10.2, -11.2], [8.4, -12.6], [2, -13.6], [-4.4, -12.2]],
};
const SHAMAN_STRIDE = 3.3, SHAMAN_GAIT = gaitOf(SHAMAN_STRIDE);
const shamanLook = (r, pick) => {
  const mask = r(), plumes = 2 + Math.floor(r() * 3);
  return {
    skin: pick(GOBLIN_SKINS), cloth: pick(DYES), staff: pick(SHAMAN_STAFFS), charm: pick(SHAMAN_CHARMS), string: pick(SHAMAN_STRINGS),
    mask: mask < 0.3 ? "plain" : mask < 0.55 ? "horned" : mask < 0.75 ? "toothed" : "painted",
    feathers: Array.from({ length: plumes }, (_, i) => [-1.6 + i * (7.4 / plumes) + r(), (r() - 0.7) * 2.4, pick(DYES)]),   // each: where it stands in the band, how it leans, its dye
    strung: 3 + Math.floor(r() * 3), patch: r() < 0.35, mantle: r() < 0.35, trim: r() < 0.4 ? pick(DYES)[0] : null, flask: r() < 0.4, beard: r() < 0.3, earring: r() < 0.4,
  };
};

// Golems differ in their stone (a few bedded in seams), in the colour of the fire inside, in where they have cracked, in the shape of the head, in how
// much moss has taken (green or dried), and in what else has grown on them: lichen, ivy, something rooted on the near shoulder, quartz on the far one.
// A few have a chipped shoulder, carved marks, an old iron band on the arm with or without its chain, or an eye gone out.
const STONES = [["#8f9290", "#aaadab", "#6d706f", "#444746"], ["#a3927c", "#bcab94", "#7f6f5b", "#51463a"], ["#6d7178", "#878c93", "#4f5359", "#303338"], ["#8c9384", "#a6ad9d", "#6a7162", "#434a3e"]];   // granite, sandstone, basalt, weathered limestone
const FIRES = [["255,152,0", "255,235,59"], ["255,112,40", "255,214,120"], ["255,190,70", "255,244,170"]];   // [the glow, its bright heart], as r,g,b
const MOSS = ["#5f8038", "#7f9f4c", "#405c26"], DRY_MOSS = ["#8c8a44", "#a9a55a", "#5e5c2c"], QUARTZ = ["#c3d8da", "#e8f3f3", "#6f888c"];
// What has rooted on a golem's near shoulder (the time t stirs it)
const GOLEM_GROWTHS = [
  (t) => { for (const [x, l, lean] of [[-15.6, 3.4, -1], [-14.6, 4.6, -0.3], [-13.6, 4, 0.5], [-12.6, 3, 1.1]]) bend([x, -12.4], [x + lean * 0.3, -12.4 - l * 0.6], [x + lean + Math.sin(t * 1.4 + x) * 0.4, -12.4 - l], MOSS[x > -14 ? 1 : 0], 0.5); },   // a tuft of grass
  (t) => {                                                         // a sapling, two leaves on it
    const sway = Math.sin(t * 1.2) * 0.5; bend([-14.4, -12.4], [-14.8, -15], [-14 + sway, -17.6], "#6b4f33", 0.6);
    for (const [x, y, side] of [[-14.5, -15.2, -1], [-14 + sway, -17.4, 1]]) blob([[x, y], [x + side * 1.6, y - 1.5], [x + side * 3, y - 0.9], [x + side * 1.6, y + 0.4]], MOSS[1], MOSS[2], 0.35);
  },
  () => { for (const [x, y, w] of [[-15.4, -12.6, 1.5], [-12.8, -12.9, 1.1]]) { trace([[x, y + 0.4], [x, y - 1.2]], "#e6dcc0", 0.7); blob([[x - w, y - 1.2], [x - w * 0.6, y - 2.6], [x + w * 0.6, y - 2.6], [x + w, y - 1.2]], "#b9805a", "#6e4630", 0.35); } },   // two mushrooms
];
// The parts of a golem (the legs and arms are drawn where its stride puts them)
const GOLEM = {
  belly: [[-9.4, 6], [9.4, 5], [11.4, 9.6], [8.6, 14], [1, 15.2], [-6.4, 14.6], [-10.4, 10.6]], bellyLit: [[-9.4, 6], [-3, 5.8], [-4.4, 10.4], [-10.4, 10.6]], bellyShade: [[9.4, 5], [11.4, 9.6], [8.6, 14], [1, 15.2], [3.4, 10]],
  chest: [[-12.4, -8.6], [-9, -11.6], [-5, -13.2], [0.6, -12.6], [5.4, -13.4], [9.6, -11.4], [12.6, -8.4], [14.4, -4], [15.2, 0.4], [13.4, 4.6], [10.4, 8], [4, 9.6], [-3, 9], [-9.6, 8.4], [-13, 5], [-15, 0], [-14, -5]],
  chestLit: [[-12.4, -8.6], [-9, -11.6], [-5, -13.2], [0.6, -12.6], [5.4, -13.4], [1, -7], [-8, -3], [-15, 0], [-14, -5]], chestShade: [[14.4, -4], [15.2, 0.4], [13.4, 4.6], [10.4, 8], [4, 9.6], [-3, 9], [1, 5.6], [9, 3]],
  facets: [[[1, -7], [9, 3]], [[-8, -3], [1, 5.6]], [[1, -7], [12.6, -8.4]], [[-8, -3], [-13, 5]], [[9, 3], [15.2, 0.4]], [[-8, -3], [-9, -11.6]]],
  chips: [[[-5, -13.2], [-2.4, -11.2], [0.6, -12.6]], [[13.4, 4.6], [11.2, 4.6], [10.4, 8]], [[-15, 0], [-12.8, 1.6], [-13, 5]]],
  pits: [[-10.4, -5.6, 0], [-3.6, -9.4, 0], [-11, 2.4, 1], [6.4, 6.4, 0], [11.4, -3.4, 1], [-1.4, 3.4, 0], [7.6, -9.6, 1]],
  cracks: [[[1, -7], [2.6, -3.6], [4, -1]], [[4, -1], [7, 0.6], [9, 3], [10.6, 6.4]], [[4, -1], [2.6, 2.6], [1, 5.6]], [[-8, -3], [-5.4, -0.6], [-4.6, 2.6]], [[4, -1], [-0.6, -1.4], [-3, -3.6]], [[9, 3], [12.6, 2]]],
  runes: [[[-10.6, 2.2], [-9, 4], [-10.6, 5.8]], [[-7.4, 2.4], [-7.4, 6.4]], [[-5.6, 2.8], [-4.2, 4.6], [-5.6, 6.4]], [[-5.6, 4.6], [-4.2, 4.6]]],
  leg: [[-4.6, 12.2], [4.6, 11.8], [5.2, 20.4], [-4.2, 20.8]], legLit: [[-4.6, 12.2], [-1.4, 12.1], [-1.2, 20.7], [-4.2, 20.8]], legShade: [[2.6, 11.9], [4.6, 11.8], [5.2, 20.4], [3, 20.5]],
  knee: [[-5.6, 14.6], [-1, 13.8], [3.4, 14], [6, 15.2], [5.8, 17.6], [2.6, 18.6], [-5.2, 18]], kneeLit: [[-5.6, 14.6], [-1, 13.8], [3.4, 14], [6, 15.2], [2.4, 16], [-5.5, 16]], kneeShade: [[6, 15.2], [5.8, 17.6], [2.6, 18.6], [2.4, 16]],
  foot: [[-5.4, 19.4], [2.6, 18.8], [6.8, 19.8], [9.4, 21.6], [9, 23.6], [5.4, 24.6], [-2, 24.2], [-5.8, 23]], footLit: [[-5.4, 19.4], [2.6, 18.8], [6.8, 19.8], [9.4, 21.6], [4.6, 22], [-5.7, 21.4]], footShade: [[9.4, 21.6], [9, 23.6], [5.4, 24.6], [4.6, 22]],
  toes: [[[4.6, 22], [5.4, 24.6]], [[6.3, 21.9], [6.8, 24.2]], [[7.9, 21.8], [8.2, 23.9]]],
  collar: [[-0.4, -13.8], [9.4, -14], [10.6, -11.2], [-1, -10.8]], jaw: [[0.4, -14.4], [11.6, -14.8], [11.4, -12.2], [8.4, -10.6], [3, -10.4], [-0.2, -12]], jawShade: [[11.6, -14.8], [11.4, -12.2], [8.4, -10.6], [7.6, -13]],
  heads: [
    { pts: [[-2, -21], [0.6, -22.6], [3, -23.5], [6.4, -22.6], [9, -22.5], [11.2, -20.8], [12, -18.5], [11.8, -14.2], [5, -13.4], [-1, -13.8], [-3, -17]], lit: [[-2, -21], [0.6, -22.6], [3, -23.5], [6.4, -22.6], [9, -22.5], [5, -19.6], [-3, -17]] },                            // a block
    { pts: [[-2.4, -20], [0.6, -23.2], [5.6, -24.4], [10, -22.6], [12, -18.5], [11.8, -14.2], [5, -13.4], [-1, -13.8], [-3, -17]], lit: [[-2.4, -20], [0.6, -23.2], [5.6, -24.4], [10, -22.6], [5, -19.6], [-3, -17]] },   // a dome
    { pts: [[-2, -21], [1.4, -23], [3.4, -20.8], [5.8, -23.2], [9, -22.5], [12, -18.5], [11.8, -14.2], [5, -13.4], [-1, -13.8], [-3, -17]], lit: [[-2, -21], [1.4, -23], [3.4, -20.8], [5.8, -23.2], [9, -22.5], [5, -19.6], [-3, -17]] },   // a block with a piece knocked out of its crown
  ],
  headShade: [[12, -18.5], [11.8, -14.2], [7.6, -13.7], [7.4, -16]], cheek: [[5, -19.6], [7.4, -16]], mouth: [[1.4, -13.7], [5, -13.3], [11, -14.1]],
  brow: [[-0.8, -19], [4, -19.6], [8, -19.2], [12.4, -19.4], [12.6, -17.2], [8.4, -16.8], [6.4, -17.4], [0, -16.6]],
  shoulder: [[-19, -8], [-18, -11], [-16, -12.5], [-10, -12.5], [-7.6, -10.4], [-7, -8], [-8, -4.6], [-9, -3], [-15, -2], [-18, -4.4]],
  chippedShoulder: [[-19, -8], [-18, -11], [-16, -12.5], [-12.6, -12.5], [-11.4, -10.4], [-8.6, -10.2], [-7, -8], [-8, -4.6], [-9, -3], [-15, -2], [-18, -4.4]],
  shoulderLit: [[-19, -8], [-18, -11], [-16, -12.5], [-12.6, -12.5], [-12.4, -8.2]], shoulderShade: [[-7, -8], [-8, -4.6], [-9, -3], [-15, -2], [-12, -5.8]], shoulderFacet: [[-12.4, -8.2], [-12, -5.8], [-18, -4.4]],
  nearArm: [[-17.6, -3.4], [-10.4, -3.2], [-10.8, 1], [-11.8, 7.2], [-19.2, 6.6], [-18.6, 1.4]], nearArmShade: [[-13.6, -3.3], [-10.4, -3.2], [-10.8, 1], [-11.8, 7.2], [-14.6, 7]], band: [[-18.6, 1.2], [-11.2, 1.5], [-11.5, 3.7], [-18.8, 3.3]],
  fist: [[-22, 7], [-19, 5.8], [-16, 5.5], [-13.4, 6.4], [-11.5, 8], [-10.8, 11], [-11, 13.6], [-14, 15], [-20.6, 15.4], [-22.8, 14], [-23.5, 12], [-23, 9]],
  fistLit: [[-22, 7], [-19, 5.8], [-16, 5.5], [-13.4, 6.4], [-14.6, 9.6], [-20.4, 11], [-23.5, 12], [-23, 9]], fistShade: [[-10.8, 11], [-11, 13.6], [-14, 15], [-20.6, 15.4], [-17, 12.6]],
  fingers: [[[-19.4, 14], [-16.6, 14.2], [-16.2, 17.6], [-19, 17.4]], [[-16.4, 14], [-13.6, 13.6], [-13.2, 17.2], [-16, 17.8]], [[-13.4, 13.2], [-10.8, 12.6], [-10.4, 16], [-13, 16.8]]],   // each from its knuckle down
  thumb: [[-12.4, 7.6], [-9.6, 9], [-9.4, 12.4], [-11.6, 12.8]],
  farShoulder: [[9, -9], [12, -12], [15, -12.2], [17, -11], [19, -7], [18, -4.6], [16, -3.5], [11, -4]], farShoulderLit: [[9, -9], [12, -12], [15, -12.2], [14, -8.6]], farArm: [[11.4, -4.6], [16.6, -4.4], [17.8, 0.6], [18.4, 6], [13, 6.6]],
  farFist: [[12, 7], [14.6, 5.8], [17, 5.5], [19.6, 6.6], [21, 8.5], [21.6, 11.4], [21, 14], [17.5, 17], [12.5, 15.5], [11, 11]], farFistShade: [[21, 8.5], [21.6, 11.4], [21, 14], [17.5, 17], [17, 12]],
  farFingers: [[[14, 12.4], [14.4, 16]], [[17, 12], [17.5, 17]], [[14, 12.4], [21.6, 11.4]]],
  strata: [[[-13.4, -6.4], [-6, -7.8], [0.4, -9]], [[-14.4, 1.6], [-8.4, 0.2], [-2.6, 1.2]], [[-9.8, 11.4], [-3, 10.4], [4, 11.8]], [[5, 7.6], [10, 6.4], [12.6, 6.8]]],
  crystals: [[[12.6, -11.4], [14.4, -16.6], [16, -11.6]], [[15.2, -11.4], [18, -15], [17.8, -10.6]], [[10.8, -11], [11.4, -14], [13, -11.4]]],   // each: a foot, the tip, the other foot
  lichen: [[[6.6, -8.4], [9, -9.4], [10.8, -7.4], [8.4, -5.8]], [[-13.2, -1.6], [-10.6, -2.2], [-9.8, 0], [-12.4, 0.8]], [[7.8, -21.6], [10, -21.6], [10.6, -19.8], [8.4, -19.6]]],
  ivy: [[-9.6, -11.4], [-4.6, -8], [-6.4, -3], [-8.6, 2.4], [-3.4, 6.4]], ivyLeaves: [[-7.6, -9.6, 1], [-5.6, -6.4, -1], [-6.4, -2.6, 1], [-7.4, 1, -1], [-5, 5, 1]],
  moss: [   // each: the patch, then the strands hanging from it [x, y, length]
    [[[-18, -10.4], [-15.8, -13], [-11.6, -12.9], [-10.4, -11.2], [-13.6, -10]], [[-17, -10.4, 2.2], [-14.4, -10.2, 1.6]]],
    [[[-11.4, -8.8], [-6.2, -12.8], [-0.8, -13], [-2.8, -10.2], [-8, -7.6]], [[-9.4, -8, 2.4], [-5.6, -9.4, 1.8], [-3.4, -10, 1.4]]],
    [[[-0.6, -21.4], [2.6, -23.8], [7, -23.2], [5.4, -21.6], [2, -20.6]], [[1, -21, 1.4]]],
    [[[10.6, 5.6], [13.6, 4.4], [13.4, 7.6], [11, 9.4]], [[12.4, 8.2, 1.6]]],
  ],
};
const GOLEM_SIZE = 1.1, GOLEM_GROUND = 24, GOLEM_STRIDE = 3.6, GOLEM_GAIT = gaitOf(GOLEM_STRIDE, GOLEM_SIZE);
const golemLook = (r, pick) => {
  const growth = r(), band = r(), eye = r(), split = [0, 1, 2, 3, 4, 5].filter(() => r() < 0.55);
  return {
    stone: pick(STONES), fire: pick(FIRES), head: Math.floor(r() * 3), cracks: (split.length ? split : [0]).map((i) => GOLEM.cracks[i]),
    moss: Math.floor(r() * 5), mossy: r() < 0.7 ? MOSS : DRY_MOSS, growth: growth < 0.55 ? GOLEM_GROWTHS[Math.floor(growth / 0.55 * 3)] : null, chipped: r() < 0.3, runes: r() < 0.3,
    band: band < 0.2 ? "band" : band < 0.38 ? "chain" : null, deadEye: eye < 0.08 ? 0 : eye < 0.16 ? 1 : -1, strata: r() < 0.3, lichen: r() < 0.4, ivy: r() < 0.25, crystals: r() < 0.25,
  };
};

// Trolls differ in their hide ([plain, lit, shaded, edge, the pale of the belly]), in their hair, in the club they drag, in what they wear at the hips (a
// ragged hide, a torn cloth dyed in the towers' palette (DYES), dry grass or strips of leather) and what hangs from the rope there, in how warty
// they are, in the thin hair on their backs, and a few in an old shackle. Each has a face of its own: its mood (a grin, a scowl, or dull and slack), the
// shape of the nose, two teeth or three, and perhaps a beard, a ring in the nose, a bone through the ear, a scar or a torn ear. One in five has a second,
// smaller head on the far shoulder, in another mood and with a tuft of hair left on its crown.
const TROLL_SKINS = [["#a9b8be", "#c3cfd3", "#8496a0", "#55656e", "#d3dcdf"], ["#9fae98", "#b9c6b1", "#7c8c78", "#4f5c4d", "#cbd4c0"], ["#b3a898", "#cabfae", "#8f8474", "#5d5448", "#dbd1c0"], ["#8f9aa8", "#a9b3bf", "#6c7786", "#454e5a", "#bec6cf"]];
const TROLL_HAIR = [["#66733f", "#3f4a26"], ["#4d3d2e", "#2c2118"], ["#8a5a36", "#5a3820"], ["#8d8f88", "#5c5e58"]];   // mossy, dark, rust, grey
// The uprooted tree some drag: its roots (each a line of joints and their half thicknesses, the forks before the roots they leave), the hairs at their
// tips, and the grooves of its bark
const TREE_ROOTS = [
  [[[28.6, -2.4], [30.2, -5.2], [32.4, -6.2]], [0.8, 0.5, 0.25]], [[[28, 6.6], [30.6, 6.8], [32.2, 8.4]], [0.7, 0.45, 0.25]],
  [[[24.6, -3.6], [27.6, -6], [29.6, -9.4], [32, -10.6]], [1.7, 1.2, 0.8, 0.3]], [[[25.6, -1.4], [29, -2.6], [32.6, -2.2], [34.8, -3.6]], [1.6, 1.1, 0.7, 0.3]],
  [[[25.8, 1.2], [29.4, 1.8], [32, 4], [34.6, 4]], [1.6, 1.1, 0.7, 0.3]], [[[24.6, 3.6], [27, 6.4], [28.4, 9.6], [30.6, 11]], [1.7, 1.2, 0.8, 0.3]],
];
const TREE_ROOTLETS = [[[32, -10.6], [33.6, -10.2], [34.4, -11.4]], [[34.8, -3.6], [36, -3], [36.4, -4.4]], [[34.6, 4], [36, 4.8]], [[30.6, 11], [32, 11], [32.6, 12.2]], [[32.4, -6.2], [33.6, -7.4]]];
const TREE_BARK = [[[-4, 0.4], [0, 0.9], [4, 0.5]], [[5, -0.6], [8, -0.1], [11.6, -0.5]], [[7, 1.2], [11, 1.6], [14, 1.2]], [[18, 0.6], [21, 1.6], [24.4, 1.4]], [[17.6, -1.4], [21, -1.9], [24.6, -2.8]], [[20, 2.4], [23, 3], [25, 3.9]], [[-2, -0.6], [1, -0.9], [3, -0.6]]];
const TREE_BREAK = [[12.76, -6.04], [13.5, -6.9], [14.2, -8.8], [14.7, -7.5], [15.9, -8.6], [15.6, -7], [16.8, -6.7], [15, -5.7], [14.04, -4.76]];   // the splintered end of its snapped limb, from one side of the limb round to the other
const TROLL_CLUBS = [   // each drawn along +x from the grip
  () => {                                                         // a knotted log, thick at the head: hooped with iron and driven through with spikes
    const log = [[-6, -1.3], [2, -1.8], [9, -1.9], [13.6, -3.2], [18, -5.2], [23, -5.9], [27.2, -4.6], [29, 0.2], [27.2, 4.7], [22.6, 5.7], [17.6, 4.9], [13.4, 3], [9, 2.2], [2, 1.6], [-6, 1.3], [-7, 0]];
    for (const [x, y, a] of [[19, -4.6, -1.75], [24.4, -4.6, -1.3], [28, -0.4, 0.05], [24.6, 4.6, 1.3], [19, 4.4, 1.7]]) held(x, y, a, () => { piece([[-0.6, -1], [4.8, 0], [-0.6, 1]], IRON, IRON_EDGE, 0.4); trace([[0, -0.4], [3.6, -0.1]], IRON_LIT, 0.4); });   // the spikes that stand out of it, their roots in the wood
    blob(log, WOOD); within(log, () => { blob([[-7, -3], [9, -3], [18, -6.4], [28, -6], [27, -3], [20, -3.4], [12, -1], [-7, -0.3]], WOOD_LIT); blob([[10, 2.6], [18, 3.4], [25, 3.6], [29, 1.4], [29, 6.4], [10, 6.4]], WOOD_EDGE + "66"); });
    blob(log, null, WOOD_EDGE, 0.8);
    for (const groove of [[[-3, 0.4], [1, 0.8], [5, 0.4]], [[6, -0.6], [9, -0.2], [12, -0.8]], [[19.6, 1.8], [22.6, 2.6], [26, 2]], [[20, -2.2], [23, -2.8], [26.4, -2.2]], [[22, 0], [24.6, 0.4], [27.4, -0.2]]]) bend(...groove, WOOD_EDGE, 0.4);
    blob([[20.2, -0.6], [21.6, -1.6], [23.2, -1], [22.8, 0.4], [21, 0.6]], WOOD_EDGE); blob([[21, -0.6], [21.8, -1.1], [22.6, -0.7], [22.3, 0], [21.4, 0.1]], WOOD_LIT);   // a knot
    const hoop = [[14.4, -3.9], [16.6, -4.8], [17.2, 4.8], [15, 3.9]];                                              // the hoop, rusted where it bites
    piece(hoop, OLD_IRON[0], OLD_IRON[3], 0.5); piece([[14.6, -3.6], [16.4, -4.4], [16.5, -2.4], [14.8, -1.9]], OLD_IRON[1]); for (const y of [-2.6, 0.2, 2.8]) circle0(ctx, 15.8, y, 0.42, OLD_IRON[3]); trace([[15, 2.2], [16.8, 3.2]], RUST, 0.6);
    for (const [x, y] of [[19.4, -0.8], [24.8, 1.6], [25.4, -1.6]]) { piece([[x - 1, y], [x, y - 1.2], [x + 1, y], [x, y + 1.2]], IRON, IRON_EDGE, 0.35); piece([[x - 0.6, y - 0.1], [x, y - 0.8], [x + 0.3, y - 0.1]], IRON_LIT); }   // ... and the ones that point at us
    for (const x of [-4.6, -2.6, -0.6, 1.4]) bend([x, -1.6], [x + 1.2, 0], [x + 0.6, 1.6], HIDE_EDGE, 1.3); for (const x of [-4.6, -2.6, -0.6, 1.4]) bend([x, -1.4], [x + 1.2, 0], [x + 0.6, 1.4], HIDE, 0.7);   // a hide wound round the grip, its end hanging
    bend([1.6, 1.4], [3, 3.4], [2.4, 5.4], HIDE_EDGE, 1.1); bend([1.6, 1.4], [3, 3.4], [2.4, 5.4], HIDE, 0.5);
  },
  () => {                                                         // a young tree torn up by the roots: a bowed trunk in rough bark, a snapped limb, a twig still in leaf, earth in its roots
    const trunk = [[-6, -1.2], [2, -1.9], [10, -1.5], [17, -2.5], [22, -3.3], [25.6, -5.2], [26.6, 0], [25.6, 5.2], [22, 3.5], [16, 2.5], [9, 2.3], [2, 1.5], [-6, 1.2], [-7, 0]];
    for (const [joints, widths] of TREE_ROOTS) blob(limb(joints, widths), WOOD, WOOD_EDGE, 0.5);
    for (const hair of TREE_ROOTLETS) trace(hair, WOOD_EDGE, 0.3);
    for (const [x, y, w] of [[27.8, -2.6, 1], [28.4, 2.4, 1.1], [27, 4.8, 0.8], [29.6, -0.2, 0.7]]) { circle0(ctx, x, y, w, "#5a4630"); circle0(ctx, x - w * 0.3, y - w * 0.3, w * 0.45, "#7a6344"); }
    trace([[4, 1.4], [5.2, 4.2], [7.6, 5.6]], WOOD_EDGE, 0.7); for (const [x, y, a] of [[5.2, 4.4, 2.2], [7.8, 5.7, 0.4], [6.6, 5.2, 1.3]]) held(x, y, a, () => blob([[0, -0.2], [1.4, -1], [3, 0], [1.4, 1]], MOSS[0], MOSS[2], 0.3));
    blob(trunk, WOOD); within(trunk, () => blob([[-7, -3], [10, -3], [22, -5], [27, -6], [26, -2.6], [21, -1.8], [10, -0.4], [-7, -0.2]], WOOD_LIT));
    edged(trunk, 7, 18, WOOD_EDGE, 0.8);                                                                         // (no line where the roots run out of the trunk)
    for (const groove of TREE_BARK) bend(...groove, WOOD_EDGE, 0.4);
    const stub = limb([[10, 0.8], [11.2, -2.4], [12.4, -4.4], [14.4, -6.4]], [3.2, 1.8, 1.2, 0.9]);              // a limb, snapped off short: it swells into the trunk, with no line across its foot, ...
    blob(stub, WOOD); piece(TREE_BREAK, WOOD); edged(stub, 0, 2, WOOD_EDGE, 0.5); edged(stub, 4, 6, WOOD_EDGE, 0.5); bend([10.2, -2.6], [11.2, -4.4], [13, -6], WOOD_LIT, 0.5);
    piece([[14.1, -7.1], [15.1, -7.4], [15.4, -6.4], [14.7, -5.9]], WOOD_LIT); trace(TREE_BREAK, WOOD_EDGE, 0.45);   // ... and ending in splinters round the pale wood of the break
    blob([[14, 0.2], [15.4, -0.9], [17.4, -0.4], [17, 1], [15, 1.3]], WOOD_EDGE); blob([[14.9, 0.2], [15.7, -0.4], [16.7, -0.1], [16.4, 0.6], [15.3, 0.8]], WOOD_LIT);   // a knot
  },
  () => {                                                         // the thigh bone of something greater than itself: old, cracked and stained, held by its ball end
    const [bone, lit, shade, rim] = BONES[0], shaft = limb([[-5, 0], [4, -0.6], [13, -0.4], [21, 0.5]], [1.7, 1.3, 1.45, 2.6]);
    const knuckles = [[19.6, -2], [21.4, -4.9], [24.6, -5.6], [27.2, -3.8], [27.4, -1.4], [26, -0.2], [27.6, 1.6], [27.6, 4], [25.4, 5.6], [22.2, 5.2], [19.8, 2.8]];   // the two knuckles of its knee end
    const ball = [[-4, -1.8], [-5.6, -3.6], [-8.4, -3.9], [-10.2, -2], [-9.6, 0.4], [-8.6, 2.2], [-6.2, 2.6], [-4, 1.7]];                                            // the ball of its hip end, and the knob beside it
    blob(knuckles, bone); blob(ball, bone); blob(shaft, bone);
    within(shaft, () => blob([[-6, 0.5], [6, 0.3], [20, 1.4], [20, 3.4], [-6, 2.4]], shade));
    within(knuckles, () => { blob([[19, 1.6], [24, 2.6], [28, 1.4], [28, 6], [19, 6]], shade); blob([[20.6, -3.6], [22.4, -5], [25, -4.9], [23.6, -3.4]], lit); });
    within(ball, () => { blob([[-10.4, 0.4], [-7, 1.2], [-4, 0.8], [-4, 3], [-10, 3]], shade); blob([[-9.4, -2.2], [-7.8, -3.4], [-6, -3.2], [-7.4, -2]], lit); });
    edged(knuckles, 0, 9, rim, 0.6); edged(ball, 0, 6, rim, 0.6); edged(shaft, 0, 2, rim, 0.6); edged(shaft, 4, 6, rim, 0.6);   // (no line where the shaft runs into its ends)
    bend([-3, -0.9], [6, -1.3], [18, -1], lit, 0.5); bend([25.4, -0.4], [24, 0.2], [22.6, 0], rim, 0.4);
    for (const crack of [[[7, -1.2], [8, -0.2], [7.6, 0.4], [8.6, 1.1]], [[14.6, 1.2], [15.6, 0.4], [16.8, 0.6]], [[22.4, -3.6], [23.4, -2.6], [23, -1.8]]]) trace(crack, rim, 0.3);
    for (const [x, y, w] of [[2, 0.3, 0.35], [11, -0.4, 0.3], [24.6, 3, 0.4], [-7.6, -0.8, 0.35]]) circle0(ctx, x, y, w, shade);
    piece([[17.2, -1.9], [18.4, -1.7], [17.9, -0.9]], rim);                                                        // a chip out of its edge
  },
  () => {                                                         // a boulder lashed into the fork of a rough pole
    const pole = limb([[-6, 0], [3, -0.5], [11, 0.2], [17.6, -0.2]], [1.4, 1.55, 1.7, 2.3]);
    for (const tine of [[[15.6, -1.4], [18.6, -5.4], [22.4, -7.6]], [[15.6, 1.4], [18.4, 5.2], [22, 7]]]) { const horn = limb(tine, [1.5, 1.2, 0.8]); blob(horn, WOOD); edged(horn, 0, 4, WOOD_EDGE, 0.5); }   // the fork that cradles it
    blob(pole, WOOD); within(pole, () => blob([[-7, -2], [17, -2.6], [17, -0.6], [-7, -0.2]], WOOD_LIT)); edged(pole, 0, 2, WOOD_EDGE, 0.7); edged(pole, 4, 7, WOOD_EDGE, 0.7);
    for (const groove of [[[-3, 0.5], [0, 0.9], [3, 0.5]], [[5, -0.5], [8, -0.1], [11, -0.6]], [[8, 1.1], [11, 1.5], [14, 1.1]]]) bend(...groove, WOOD_EDGE, 0.4);
    const stone = [[16.8, -2.6], [17.4, -5.6], [20.2, -7.4], [23.6, -7.9], [26.8, -6.4], [28.9, -3.2], [29.5, 0.4], [28.3, 3.9], [25.5, 6.6], [21.7, 7.3], [18.2, 5.7], [16.6, 2.6]];
    rock(stone, STONES[0], [[17.4, -5.6], [20.2, -7.4], [23.6, -7.9], [26.8, -6.4], [23.6, -4.4], [19.6, -3.6]], [[29.5, 0.4], [28.3, 3.9], [25.5, 6.6], [21.7, 7.3], [18.2, 5.7], [21.6, 4], [25.6, 2.8]]);
    piece([[23.6, -4.4], [26.8, -6.4], [28.9, -3.2], [26.2, -1.6]], STONES[0][0]); trace([[19.6, -3.6], [23.6, -4.4], [26.2, -1.6], [25.6, 2.8], [21.6, 4]], STONES[0][3], 0.35);   // its facets
    for (const crack of [[[20.4, -1.6], [21.6, -0.2], [21.2, 1], [22.4, 2.4]], [[26.4, -1.4], [27.4, -0.2], [27, 1]]]) trace(crack, STONES[0][3], 0.3);
    blob([[18.4, 4.6], [19.8, 3.6], [21.6, 4.4], [21.2, 5.9], [19.4, 6]], MOSS[0]); blob([[19, 4.6], [19.9, 4], [20.8, 4.5]], MOSS[1]);
    const cord = (a, b, c) => { bend(a, b, c, "#3e2c1c", 1.3); bend(a, b, c, "#a58a5c", 0.7); };                    // the lashing: round the stone, crossed over its face, and bound to the pole
    cord([19, -7], [20.6, 0], [18.8, 6.2]); cord([23.4, -7.9], [25.2, -0.4], [23, 7.2]); cord([17.2, -4.6], [22.6, -1.6], [28.4, 3.6]); cord([17, 3], [22.4, 0.6], [28.2, -4.2]);
    for (const x of [12.6, 13.8, 15]) cord([x, -2], [x + 0.9, 0], [x + 0.3, 2]);
    circle0(ctx, 22.5, -0.5, 1.15, "#3e2c1c"); circle0(ctx, 22.5, -0.5, 0.7, "#a58a5c"); cord([22.6, 0.4], [23.6, 2.6], [22.8, 4.4]); cord([22, 0.4], [20.8, 2], [21.2, 3.8]);   // the knot, its ends hanging
  },
];
// What hangs from the rope at a troll's hips
const TROLL_TROPHIES = [
  () => { trace([[-4.4, 17.4], [-4.6, 19.6]], HIDE_EDGE, 0.4); blob([[-6.6, 20.4], [-4.6, 19.2], [-2.6, 20.4], [-2.6, 22.6], [-3.6, 24], [-5.6, 24], [-6.6, 22.6]], TOOTH, "#8c8672", 0.5); for (const x of [-5.5, -3.7]) circle0(ctx, x, 21.6, 0.6, "#3a342a"); trace([[-5, 23.2], [-4.2, 23.2]], "#8c8672", 0.35); },   // a skull
  () => { for (const [x, l] of [[-6, 4.6], [-3.6, 5.6], [-1.2, 4.2]]) { trace([[x, 17.2 + (x + 6) * 0.14], [x, 18.6]], HIDE_EDGE, 0.4); blob([[x - 0.9, 18.6], [x + 0.9, 18.6], [x + 0.6, 18.6 + l], [x + 1, 19.6 + l], [x - 1, 19.6 + l], [x - 0.6, 18.6 + l]], BONES[0][0], BONES[0][3], 0.4); } },   // a few bones
  () => {                                                         // a pouch, gathered and tied at the neck
    trace([[8.6, 16.6], [8.6, 17.6]], HIDE_EDGE, 0.4); piece([[7.3, 17.4], [9.8, 17.2], [10.1, 18.4], [9.4, 19.4], [7.8, 19.5], [7, 18.5]], SACK[0], SACK[3], 0.4);
    blob([[6.4, 19.6], [8.6, 18.9], [10.8, 19.5], [12.1, 21.8], [11.5, 24.4], [8.8, 25.5], [6.2, 24.6], [5.3, 22]], SACK[0], SACK[3], 0.5); blob([[6.4, 20.4], [8, 19.8], [8.4, 22], [7, 23.6], [5.9, 22.2]], SACK[1]);
    for (const fold of [[[8, 19.6], [7.6, 21.4], [8, 23.6]], [[9.4, 19.6], [10, 21.2], [9.8, 23.2]], [[10.4, 19.8], [11.2, 21], [11.2, 22.4]]]) bend(...fold, SACK[3], 0.3);
    trace([[7, 19], [10.2, 18.8]], HIDE_EDGE, 0.6);
  },
];
// The parts of a troll that never move (its head is drawn about a point of its own and moved into place)
const TROLL = {
  foot: [[-4.6, -2.6], [1.6, -3], [4.4, -1.8], [7, -0.4], [7.6, 1.6], [5.6, 3], [0.6, 3.2], [-4, 2.2], [-5.4, 0.4]], toes: [[7, 0.4], [5.8, 1.9], [3.6, 2.7]],   // turned with the rest of it, the toes toward us
  torso: [[-13, -8], [-9, -16], [-2, -21], [6, -21], [12, -16], [15, -8], [17, 2], [16, 12], [11, 19], [1, 21.5], [-9, 19.5], [-14, 12], [-15, 2]],
  torsoLit: [[-14.6, 2], [-13, -8], [-9, -16], [-2, -21], [2, -18], [-3, -10], [-9, -2]], torsoShade: [[15, -10], [19, 2], [18, 13], [12, 21], [1, 23.5], [-9, 21.5], [-3, 18], [7, 15], [12, 7], [12, -2]],
  sags: [[[-1, -5.6], [5, -2.6], [12.6, -5.4]], [[-12.6, -1], [-10.6, 2.6], [-11.4, 6.4]]],
  belly: [[0, 0], [8.6, -1], [14, 5], [13.6, 13], [8, 18], [0.6, 17.4], [-3.4, 10.6], [-2.6, 4]],
  warts: [[-9.6, -3, 1.3], [-11.6, 7, 1.5], [-6, 13.6, 1.3], [-12.4, 1.6, 1], [14.6, 9, 1.1], [-5, 4, 1.1], [13.6, -2, 1]],
  hide: [[-12.6, 14.6], [1, 17.6], [14.6, 14], [15, 19.6], [11.6, 24.6], [8.4, 21.4], [4.8, 26.2], [1.4, 22.6], [-2.8, 26.6], [-6, 22.4], [-9.8, 24.8], [-12.8, 19.4]], hideLit: [[-12.2, 15.2], [-4, 17], [-5, 21], [-9.6, 23.4], [-12.4, 19.2]],
  hideTufts: [[-9, 18.6], [-5.4, 19.4], [-0.6, 20.4], [3.6, 20.4], [7.6, 19.6], [11.6, 18.6], [1.6, 23], [9, 22.4]], rope: [[-13, 14.4], [1, 18.2], [15, 13.8]],
  hand: [[-22.4, 19], [-18, 17.6], [-13.6, 19.2], [-13, 22.8], [-15.8, 25], [-21.2, 24.4]], farHand: [[-3.4, -3], [0.6, -3.8], [3.6, -2], [4, 1.4], [1.6, 3.2], [-2.6, 2.6]],
  back: [[-14, -3], [-11, -12], [-5.5, -18.5], [2, -21]],   // the line of its back and shoulders, where its hair grows
  ear: [[12.8, -9.4], [9.6, -10.2], [8.2, -8.2], [8.2, -5], [9.6, -3], [12.8, -3.6]], tornEar: [[12.8, -9.4], [9.6, -10.2], [8.6, -8.8], [9.8, -7.4], [8.2, -6.6], [8.2, -5], [9.6, -3], [12.8, -3.6]], earFold: [[10.8, -8.6], [9.2, -6.8], [10.4, -4.6]],
  fringe: [[9.4, -9.6, 7], [9.2, -6, 6.4], [10.4, -12.6, 5.6]],   // each: where a lock of hair hangs from, and how far
  head: [[9, -8], [10, -13.5], [13.6, -17.4], [18.6, -18.4], [22.8, -16.6], [25, -12.6], [25.2, -8.4], [26, -4.6], [25.6, 0.6], [24.2, 5.6], [20, 8.2], [15.2, 7.6], [11.4, 3.4], [9.2, -3]],
  headLit: [[9.4, -8], [10.4, -13.2], [13.8, -16.9], [18.4, -17.9], [21.6, -17], [17, -14.6], [12.6, -10.6]],
  jaw: [[26, -4.6], [25.6, 0.6], [24.2, 5.6], [20, 8.2], [15.2, 7.6], [11.4, 3.4], [13.4, 3.6], [16.4, 6.2], [20, 6.8], [23, 5], [24.4, 0]],
  socket: [[14.4, -9.4], [19.6, -9.8], [24.8, -9.4], [24.8, -6.4], [20, -5.8], [14.8, -5.9]],
  folds: [[[13.4, -13.6], [17.6, -14.8], [22.4, -13.4]], [[14.6, -11.9], [18, -12.9], [22.6, -11.7]], [[18.4, -1.6], [16.4, 0.6], [15.2, 3]], [[15.4, -5.6], [17, -4.8], [18.8, -5.4]]],
  tuft: [[14.6, -17.4, 3.4, -1.6], [16.4, -18, 4.2, -0.8], [18.2, -18.3, 4.6, 0.1], [20, -17.9, 3.8, 0.9], [21.4, -17.2, 3, 1.6]],   // each hair: its root, its length, and its lean
  lids: [[[15.2, -7.5], [16.4, -8.8], [18.1, -8.7], [19.1, -7.5]], [[22, -7.6], [22.8, -8.6], [23.9, -8.5], [24.5, -7.6]]],
  moods: {   // each: its brows (near, far), its open mouth and where the teeth stand in it (or the line of a shut one), and the light on its lower lip
    grin: { brows: [[[13.6, -9.6], [15, -11.4], [18.4, -11.6], [20, -10.2], [19.6, -9.1], [16.6, -9.8], [14.2, -8.6]], [[21.6, -9.7], [23, -11], [25, -10.2], [24.8, -9], [22.6, -9]]], mouth: [[14.8, 2.4], [19.4, 3.2], [24.2, 2.6], [23.6, 4.3], [19.6, 4.9], [15.6, 4.1]], gum: 4.8, lip: [[16, 5.4], [19.8, 6.3], [23.2, 5.5]] },
    scowl: { brows: [[[13.4, -10.8], [15, -12.2], [18.4, -11], [20.4, -9], [19.8, -8], [16.6, -9.6], [14, -9.6]], [[21.4, -8.7], [23, -10.7], [25.2, -11.2], [25, -10], [22.8, -8.6]]], frown: [[14.8, 4.6], [19.4, 2.4], [24, 4.4]], lip: [[16.6, 5.8], [19.8, 5.1], [22.8, 5.8]] },
    dull: { brows: [[[13.6, -10.2], [15, -12], [18.4, -12.4], [20, -11.2], [19.6, -10.1], [16.6, -10.6], [14.2, -9.2]], [[21.6, -10.5], [23, -11.8], [25, -11], [24.8, -9.8], [22.6, -9.8]]], mouth: [[15.8, 2.6], [19.6, 2.4], [23.2, 2.8], [22.8, 5.1], [19.6, 5.9], [16.2, 5.1]], gum: 5.7, lip: [[16.6, 6.2], [19.8, 7], [22.8, 6.3]], lids: true },
  },
  eye: [[15.2, -7.6], [16.4, -8.6], [18, -8.5], [19, -7.6], [18, -6.8], [16.2, -6.8]], farEye: [[22, -7.7], [22.8, -8.5], [23.9, -8.4], [24.5, -7.7], [23.8, -7], [22.7, -7]],
  teeth: [17, 21.4, 19.6],
  beard: [[12.4, 4.2, 4.6, -0.8, 1.3], [24, 5, 4, 0.6, 1.2], [14.2, 6, 6.4, -0.5, 1.5], [22.2, 6.6, 6, 0.5, 1.4], [16.2, 7, 5.2, 0.3, 1.5], [20.4, 7.2, 7.4, -0.3, 1.6], [18.2, 7.4, 6.2, 0.2, 1.7]],   // each lock: its root, its length, its lean, and its half thickness
  noses: [   // each: its outline (open at the top), its shaded underside, the light down its ridge, a wart, and where a ring would hang
    { pts: [[19.8, -9], [19.2, -4.6], [18.4, -2.4], [19.6, -0.6], [22, -0.2], [24.4, -0.8], [25.4, -3], [24.2, -5.6], [22.4, -9]], shade: [[18.4, -2.4], [19.6, -0.6], [22, -0.2], [24.4, -0.8], [25.4, -3], [22.8, -1.8], [20, -1.9]], lit: [[21, -8], [22.2, -5], [23.6, -3.4]], wart: [20.2, -3.2], tip: [22.2, -0.2] },   // bulbous
    { pts: [[19.8, -9], [19.4, -4.4], [18.8, -2], [20.2, -0.6], [22.4, -0.4], [24.2, 0.8], [25.6, -0.8], [26, -4], [24.4, -6.8], [22.4, -9]], shade: [[18.8, -2], [20.2, -0.6], [22.4, -0.4], [24.2, 0.8], [25.6, -0.8], [23.4, -1.6], [20.6, -1.8]], lit: [[21.2, -8], [23, -5.6], [24.6, -2.6]], wart: [24.6, -4.6], tip: [23.2, 0.2] },   // hooked
    { pts: [[19.6, -9], [20.4, -6.2], [19, -4.2], [18.2, -1.8], [19.8, -0.2], [22.6, 0], [25, -0.8], [25.6, -3], [23.8, -4.6], [23.4, -6.6], [22.2, -9]], shade: [[18.2, -1.8], [19.8, -0.2], [22.6, 0], [25, -0.8], [25.6, -3], [22.8, -1.6], [20, -1.7]], lit: [[21.4, -8], [21.8, -5.6], [23.2, -3.4]], wart: [19.8, -2.6], tip: [22.4, 0.1] },   // broken, and set flat
  ],
};
// What a troll wears at its hips, hung from the rope: each is given the troll's dye, [plain, lit]
const STRAW = ["#b89a52", "#d3b96e", "#84692f"];
const TROLL_SKIRTS = [
  () => { piece(TROLL.hide, CAP[0], CAP[3], 0.7); piece(TROLL.hideLit, CAP[1]); for (const [x, y] of TROLL.hideTufts) trace([[x, y], [x - 0.5, y + 1.8]], CAP[3], 0.4); },   // a ragged hide
  ([cloth, clothLit]) => {                                        // a torn cloth, dyed, patched and hemmed
    const rim = DRESS_EDGE.get(cloth);
    piece(TROLL.hide, cloth, rim, 0.7); piece(TROLL.hideLit, clothLit);
    piece([[3.4, 19.4], [7.6, 19], [7.9, 22.6], [5, 23.6], [3.2, 22.4]], SACK[0], SACK[3], 0.4); for (const [x, y] of [[3.9, 20.2], [7.1, 19.8], [7.3, 22], [3.8, 21.8]]) trace([[x - 0.4, y], [x + 0.4, y + 0.1]], SACK[3], 0.3);
    for (const fold of [[[-8.4, 16.4], [-8.8, 19.6], [-8, 22.6]], [[-1.4, 18], [-1.8, 21.6], [-2.6, 24.6]], [[10.6, 16.6], [11, 19.6], [10.6, 22.4]]]) bend(...fold, rim, 0.4);
  },
  () => {                                                         // a skirt of dry grass
    for (let i = 0; i < 27; i++) {
      const [x, y] = along(TROLL.rope, (i + 0.5) / 27), l = 6.4 + (i * 7 % 5) * 0.8, lean = ((i * 5) % 7 - 3) * 0.3;
      piece([[x - 0.75, y], [x + 0.75, y], [x + lean + 0.3, y + l], [x + lean - 0.4, y + l - 0.6]], STRAW[i % 3 === 1 ? 1 : 0], STRAW[2], 0.3);
    }
  },
  () => {                                                         // strips of leather, some studded
    for (let i = 0; i < 8; i++) {
      const [x, y] = along(TROLL.rope, (i + 0.5) / 8), l = 6 + (i * 3 % 4) * 1.1, strip = [[x - 1.5, y - 0.6], [x + 1.5, y - 0.6], [x + 1.4, y + l - 1], [x, y + l], [x - 1.4, y + l - 1]];
      piece(strip, i % 2 ? HIDE : CAP[0], HIDE_EDGE, 0.5); trace([[x - 0.8, y + 0.6], [x - 0.8, y + l - 1.6]], i % 2 ? CAP[0] : CAP[1], 0.4);
      if (i % 3 === 0) circle0(ctx, x, y + l - 2, 0.6, IRON_LIT);
    }
  },
];
const TROLL_SIZE = 1.15, TROLL_GROUND = 34, TROLL_STRIDE = 5, TROLL_GAIT = gaitOf(TROLL_STRIDE, TROLL_SIZE);
const trollLook = (r, pick) => {
  const twin = r() < 0.2, trophy = r();
  const face = (tuft, not) => ({ mood: pick(Object.keys(TROLL.moods).filter((mood) => mood !== not)), tuft, nose: Math.floor(r() * 3), teeth: r() < 0.5 ? 2 : 1, beard: r() < 0.5, ring: r() < 0.3, earBone: r() < 0.3, scar: r() < 0.3, torn: r() < 0.3 });
  const first = face(false);
  return {
    skin: pick(TROLL_SKINS), hair: pick(TROLL_HAIR), club: pick(TROLL_CLUBS), skirt: pick(TROLL_SKIRTS), cloth: pick(DYES), warts: 2 + Math.floor(r() * 6),
    trophy: trophy < 0.6 ? TROLL_TROPHIES[Math.floor(trophy / 0.6 * 3)] : null, shackle: r() < 0.25, heads: twin ? [first, face(true, first.mood)] : [first],
    hairs: Array.from({ length: 16 + Math.floor(r() * 12) }, () => {   // each: its root (on the back or a little way in from it), its length, and how far it leans back
      const u = r() * 2.999, i = Math.floor(u), [ax, ay] = TROLL.back[i], [bx, by] = TROLL.back[i + 1], x = ax + (bx - ax) * (u - i), y = ay + (by - ay) * (u - i), inset = 0.02 + r() * r() * 0.3;
      return [x + (3 - x) * inset, y + (-2 - y) * inset, 1.6 + r() * 3, -0.3 - r() * 2.2];
    }),
  };
};

// Spiders differ in coat, in the marks on their backs and in bristles and joints, and a mother in her brood: her young riding on her back, a few
// or many, or a sac of eggs still slung behind her. Coats are [plain, lit, shaded, edge, pale marks].
const SPIDER_COATS = [["#3f3d42", "#5b5960", "#2c2a2f", "#17161a", "#c9c6bd"], ["#6f6e6c", "#8e8d8a", "#535250", "#333230", "#d8d5cc"], ["#56606b", "#73808c", "#3f4851", "#262c33", "#c2cbd2"], ["#2e2b2d", "#4a4649", "#1f1c1e", "#0e0c0d", "#b5472f"]];   // greys and blacks, never brown: they must show on the road
const SILK = ["#e9e3d2", "#f6f2e6", "#cfc7b0", "#a39a82"];
const SPIDER_SIZE = 1, YOUNG_SPIDER = 0.56, SPIDER_STRIDE = 2.6;
// It stands turned toward us: its head lower on the screen than its abdomen, its near legs before it and its far legs arching over its back
const SPIDER = {
  abdomen: [[-15.4, -9.4], [-13.6, -14.4], [-8, -16.4], [-2.6, -14.2], [-0.4, -9.6], [-2.6, -4.6], [-8, -2.8], [-13.6, -4.8]],
  abdomenLit: [[-13.4, -12], [-10, -15.4], [-5, -15], [-6.4, -12], [-11, -10.6]], abdomenShade: [[-16, -6.4], [-8, -5.4], [0, -8], [0, -2], [-8, -1], [-16, -3]],
  thorax: [[-0.6, -7.4], [1.8, -10.6], [6, -11], [9.6, -9], [10.6, -6], [8.8, -3.2], [4.6, -2.4], [0.8, -3.8]],
  thoraxLit: [[1.6, -9], [4, -10.8], [7.4, -10.2], [5, -8.6]], thoraxShade: [[0.6, -4.8], [5, -4.2], [10, -5.4], [9.4, -2], [4, -1.4]],
  stripe: [[1, -7.6], [4.6, -8.5], [8.2, -8], [4.6, -7]],
  lance: [[-1.6, -9.8], [-6, -11.8], [-12.6, -10.4], [-6.4, -9]], chevrons: [[-3.4, -9.6], [-6.4, -9.8], [-9.4, -9.9], [-12, -9.8]], spots: [[-4.4, -11.4], [-4, -7.8], [-8, -12.6], [-7.8, -7], [-11.6, -12], [-11.4, -7.6]],
  bristles: [[-15, -11.4], [-13.8, -13.8], [-11.6, -15.6], [-8.8, -16.5], [-6, -16.2], [-3.6, -14.8]],
  seats: [[-7.8, -14.4], [-11, -13], [-4.6, -13.2], [-9.2, -11.4], [-12.6, -10.2], [-5.8, -10.6], [-2.8, -10.2], [-10.4, -8], [-6.8, -8.2]],
  sac: [[-20.6, -6.6], [-18.8, -10], [-15, -10.2], [-13, -7], [-14.8, -3.6], [-18.6, -3.4]],
  // each leg: where it leaves the body, where its foot stands, how high its knee rides, and when in the step it moves
  far: [[7, -9.2, 18, -3.5, -15, 0.5], [5.2, -10, 14.5, -6.5, -17.5, 0], [3, -10.2, -7, -5, -19.5, 0.56], [1.2, -9.6, -20, -3.5, -18, 0.06]],
  near: [[7.4, -4, 17.5, 2.5, -11, 0], [5.4, -3.2, 10.5, 4, -10.6, 0.5], [3.2, -3.1, -3, 4, -10, 0.06], [1.2, -3.6, -13.5, 2.5, -10.6, 0.56]],
  jaws: [[7.2, -4.8], [9.4, -4.4]], palps: [[[9.8, -5.2], [12, -5.4], [13.4, -3.4]], [[8.2, -3.6], [10.2, -2.8], [11.4, -0.8]]],
  eyes: [[7.5, -7.7, 1.1], [9.6, -6.7, 1.05], [5.8, -9.5, 0.6], [8.3, -9.2, 0.55], [7, -5.9, 0.38], [8, -5.6, 0.38], [9, -5.4, 0.38], [9.9, -5.4, 0.36]],
};
const spiderLook = (r, pick, e) => {                                // (her young wear her coat: `kin` is their mother's look)
  const brood = r(), own = pick(SPIDER_COATS);
  return { coat: e?.kin === undefined ? own : lookFrom(e.kin, spiderLook).coat, mark: pick(["lance", "chevrons", "spots", "plain"]), bristly: r() < 0.5, knees: r() < 0.5, sac: brood < 0.25, young: 4 + Math.floor(r() * 6), stir: r() * 9 };
};
function drawSpider(phase, still, e, young) {
  const look = lookOf(e, spiderLook), S = SPIDER, [coat, lit, shade, rim, pale] = look.coat, size = young ? YOUNG_SPIDER : SPIDER_SIZE;
  const gait = still ? 0 : phase * gaitOf(SPIDER_STRIDE, size), sway = still ? Math.sin(phase * 1.5) * 0.25 : Math.sin(gait * 2) * 0.35;
  const leg = ([hx, hy, fx, fy, ky, lead], fur) => {
    const [d, up] = still ? [0, 0] : footfall(gait, lead, SPIDER_STRIDE, 1.6, e), tx = fx + d, ty = fy + up, kx = hx + (tx - hx) * 0.45;
    const shape = limb([[hx, hy + sway], [kx, ky + sway], [kx + (tx - kx) * 0.62, ky + (ty - ky) * 0.5], [tx, ty]], [1.3, 1.1, 0.75, 0.3]);
    piece(shape, fur); trace(shape, rim, 0.45 * EDGE);                                                     // open where it leaves the body
    if (look.knees) circle0(ctx, kx, ky + sway, 1.15, fur === coat ? shade : rim);
  };
  // one of her young, clinging on: a speck of a spider
  const rider = ([x, y], i) => {
    const jx = x + Math.sin(phase * 1.7 + look.stir + i * 2.3) * 0.35, jy = y + Math.cos(phase * 1.3 + i * 1.7) * 0.25;
    for (const side of [-1, 1]) for (const k of [-0.8, 0, 0.8]) trace([[jx + k * 0.5, jy], [jx + k * 1.3 + 0.3, jy + side * 1.5]], rim, 0.28);
    ellipse(ctx, jx - 0.7, jy - 0.2, 1.25, 1, pale); ellipse(ctx, jx + 0.7, jy + 0.2, 0.8, 0.7, lit);
  };
  ctx.save(); ctx.translate(0, 13 - 4 * size); ctx.scale(size, size);                                       // its feet on the road, whatever its size
  for (const l of S.far) leg(l, shade);
  ctx.save(); ctx.translate(0, sway);
  if (!young && look.sac) { toned(S.sac, SILK, [[-19.4, -8], [-17.6, -9.6], [-15.4, -9], [-17.4, -7.4]], [[-20, -5], [-14, -5.6], [-14, -2.6], [-20, -2.6]], 0.55); for (const [x, y] of [[-18.6, -6.2], [-16.4, -7.6], [-16, -5]]) trace([[x, y], [x + 1.2, y + 0.5]], SILK[3], 0.3); }
  blob(S.abdomen, coat);
  within(S.abdomen, () => {
    blob(S.abdomenShade, shade); blob(S.abdomenLit, lit);
    if (look.mark === "lance") blob(S.lance, pale);
    else if (look.mark === "chevrons") for (const [x, y] of S.chevrons) trace([[x + 1, y - 2.2], [x, y], [x + 1, y + 2.2]], pale, 0.7);
    else if (look.mark === "spots") for (const [x, y] of S.spots) ellipse(ctx, x, y, 0.9, 0.7, pale);
  });
  blob(S.abdomen, null, rim, 0.7);
  if (look.bristly) for (const [x, y] of S.bristles) trace([[x, y], [x - 0.9, y - 1.3]], rim, 0.35);
  blob(S.thorax, coat);
  within(S.thorax, () => { blob(S.thoraxShade, shade); blob(S.thoraxLit, lit); if (look.mark !== "plain") blob(S.stripe, pale); });
  edged(S.thorax, 0, 7, rim, 0.7);                                                                         // open at the back, where it joins the abdomen
  if (!young && !look.sac) S.seats.slice(0, look.young).forEach(rider);
  for (const [x, y] of S.jaws) {                                                                            // her jaws, each ending in a fang
    const jaw = [[x - 1, y - 0.6], [x + 1.2, y - 0.4], [x + 1.5, y + 2], [x + 0.2, y + 3], [x - 0.9, y + 1.8]];
    blob(jaw, shade); edged(jaw, 1, 4, rim, 0.5); bend([x + 0.3, y + 2.6], [x + 0.9, y + 4.2], [x - 0.5, y + 4.6], "#1c1410", 0.6);
  }
  for (const palp of S.palps) { const shape = limb(palp, [0.8, 0.7, 0.45]); piece(shape, coat); trace(shape, rim, 0.4 * EDGE); }
  for (const [x, y, rad] of S.eyes) { circle0(ctx, x, y, rad, "#17110d"); if (rad > 0.5) circle0(ctx, x - rad * 0.3, y - rad * 0.35, rad * 0.32, "#f4efe2"); }
  ctx.restore();
  for (const l of S.near) leg(l, coat);
  ctx.restore();
}
// Thieves are goblins, and differ as they do in skin and marks, and in the colour of their clothes and of their sash and kerchief (two different
// dyes of the towers' palette, CREW_DRESSES), their mask (a kerchief over the nose and mouth, a band across the eyes, or a bare face) and what
// they have stolen.
const GOLD = ["#d9b23c", "#f1d671", "#8a6a1c"], MASK = ["#2b2a2e", "#151417"];
const THIEF_SIZE = GOBLIN_SIZE, THIEF_STRIDE = 4.6, THIEF_GAIT = gaitOf(THIEF_STRIDE, THIEF_SIZE);
const coin = (x, y) => { ctx.beginPath(); ctx.ellipse(x, y, 1, 0.7, -0.3, 0, 6.2832); paint(GOLD[0], GOLD[2], 0.4); trace([[x - 0.4, y - 0.1], [x + 0.3, y - 0.3]], GOLD[1], 0.3); };
const THIEF_LOOT = [
  (phase) => {                                                    // coins showing through a tear, one dropping now and then
    const fall = phase * 0.6 % 5; if (fall < 1) coin(-13.6 - fall * 2.5, 5.6 + fall * fall * 8);
    piece([[-14, 3.4], [-11.6, 4.2], [-10.8, 6], [-12.6, 6.8], [-14.4, 5.6]], "#4a3c26"); for (const [x, y] of [[-13.2, 4.6], [-11.9, 5.3], [-12.9, 5.9]]) coin(x, y);
  },
  () => {                                                         // a gilt goblet standing out of the mouth of the sack
    trace([[-7.6, -6], [-8.6, -8.6]], GOLD[2], 1.1); trace([[-7.6, -6], [-8.6, -8.6]], GOLD[0], 0.6);
    piece([[-11, -11.2], [-7.2, -12.4], [-7, -10.4], [-7.8, -8.9], [-9.2, -8.5], [-10.4, -9.2]], GOLD[0], GOLD[2], 0.45); trace([[-10.4, -11], [-7.8, -11.8]], GOLD[1], 0.45);
  },
  () => {                                                         // a brass candlestick, its candle burnt down
    trace([[-7.2, -5.6], [-10, -12]], GOLD[2], 1.2); trace([[-7.2, -5.6], [-10, -12]], GOLD[0], 0.7);
    piece([[-11.6, -11.6], [-8.6, -12.8], [-8.4, -11.9], [-11.3, -10.7]], GOLD[0], GOLD[2], 0.4); piece([[-10.9, -12.2], [-9.7, -12.7], [-10.3, -14.4], [-11.5, -13.9]], TOOTH, "#8c8672", 0.35);
  },
  () => {                                                         // a string of pearls hanging out of it
    const string = [[-6.4, -5.4], [-4.6, -2], [-6.2, 1.4]]; bend(...string, "#8c8672", 0.3);
    for (let i = 1; i < 6; i++) circle0(ctx, ...along(string, i / 6), 0.5, TOOTH);
  },
];
// The parts of a thief that are not a goblin's
const THIEF = {
  sack: [[-9, -7.4], [-5.2, -5.6], [-3.4, -1], [-4.4, 4], [-8, 7.2], [-12.8, 6.8], [-15.6, 3.2], [-15.9, -2], [-13.2, -6.2]],
  sackLit: [[-14.6, -3.6], [-11.6, -6.4], [-8.6, -6.4], [-10.6, -2.6], [-13.8, 0.2]], sackShade: [[-3.4, -1], [-4.4, 4], [-8, 7.2], [-12.8, 6.8], [-15.6, 3.2], [-12, 4.4], [-8, 4], [-5.6, 0.6]],
  sackFolds: [[[-8.2, -6], [-9.6, -3.4], [-9, -0.8]], [[-6, -4.6], [-6.6, -2], [-5.8, 0.6]], [[-12.6, 1.6], [-10.6, 3.6], [-8, 3.8]]],
  patch: [[-13.6, -2.6], [-11, -3.2], [-10.6, -0.6], [-13.2, 0]], stitches: [[-13.8, -1.6], [-12.4, -3.2], [-10.8, -1.6], [-12.2, 0]],
  sackNeck: [[-8.4, -6.2], [-7, -8.4], [-5.2, -7], [-3.6, -7.6], [-4.4, -4.8], [-6.2, -3.8]],
  torso: [[-3.8, -4.6], [0.2, -5.6], [4, -4.4], [5.8, -0.6], [6.2, 4.4], [5, 8.6], [0.4, 9.8], [-4.2, 8.7], [-5.2, 4], [-4.8, -0.8]],
  torsoLit: [[-4, -4], [-1, -5], [-0.6, 0], [-1.6, 4.6], [-4.6, 4]], torsoShade: [[4, -4.4], [5.8, -0.6], [6.2, 4.4], [5, 8.6], [3.4, 9], [4, 3], [3, -2]],
  hem: [[-4.6, 8], [0.4, 9.2], [5.4, 7.8], [5.8, 11.2], [4.2, 10.4], [3, 12], [1, 10.8], [-1, 12.2], [-2.8, 10.8], [-4.4, 11.8]],
  sash: limb([[-5, 7], [-2.4, 8], [0.4, 8.5], [3.2, 8.1], [5.8, 6.8]], [1.1, 1.25, 1.3, 1.25, 1.1]), sashLit: limb([[-4.8, 6.5], [-2.4, 7.4], [0, 7.8]], [0.35, 0.4, 0.3]), sashFolds: [[[-1.4, 8.9], [0.8, 9.3], [3.2, 8.8]], [[1.4, 7.6], [3.4, 7.4], [5.2, 6.6]]],
  sashKnot: [[-4, 7.3], [-2.4, 7.4], [-1.9, 8.8], [-3, 9.7], [-4.3, 8.8]], sashEnds: [limb([[-3.5, 9], [-4, 11], [-3.4, 13]], [0.8, 0.75, 0.6]), limb([[-2.6, 9], [-2, 10.6], [-2.5, 12.2]], [0.7, 0.65, 0.5])],
  purse: [[2.6, 10.9], [3.4, 10.2], [5, 10.1], [5.9, 10.8], [6.4, 12.4], [5.6, 13.9], [4.2, 14.3], [2.9, 13.8], [2.2, 12.4]], purseLit: [[2.6, 10.9], [3.4, 10.2], [4.6, 10.4], [3.8, 12], [2.4, 12.6]], purseShade: [[6.4, 12.4], [5.6, 13.9], [4.2, 14.3], [2.9, 13.8], [4.6, 13.2], [5.6, 11.8]],
  purseNeck: [[3, 10.6], [3.2, 9.3], [3.9, 9.9], [4.5, 9.1], [5, 9.9], [5.7, 9.3], [5.7, 10.6]],
  mantle: [[-5.6, -5], [0, -6.6], [5.2, -4.8], [6.6, -2.2], [4.6, -1], [2.2, -2.2], [0, -0.8], [-2.4, -2.4], [-4.6, -1], [-6.4, -2.8]], mantleLit: [[-5.6, -5], [-1.6, -6.2], [-2.4, -3], [-4.6, -1.6], [-6.2, -3]],
  nearArm: limb([[-4.2, -2.8], [-7.6, -0.2], [-7.6, -3.6], [-6.4, -5.4]], [1.9, 1.7, 1.3, 1.1]), nearHand: [[-7.6, -6.4], [-5.8, -7], [-4.6, -5.8], [-5, -4.2], [-6.8, -3.8], [-7.9, -4.9]],
  band: [[-4.7, -9.2], [-3.6, -12.2], [2, -13.2], [7, -12.4], [10.4, -11], [10.6, -9], [7, -8.2], [2, -8], [-2, -8.4]],
  kerchief: [[-4.6, -7.4], [0, -8], [4, -7.9], [7.4, -8.4], [9.4, -9.3], [10.9, -8], [10.8, -6.4], [9.8, -4.6], [7.8, -2.6], [4.6, -1.2], [0.8, -1.8], [-3, -4.4]],
  kerchiefLit: [[-4.6, -7.4], [0, -8], [4, -7.9], [3, -5.4], [-1, -5], [-4, -6]], kerchiefFolds: [[[7.6, -8.2], [8.6, -6], [7.8, -3.4]], [[1, -7.4], [2.6, -5], [1.6, -2.6]]],
  corner: [[1.6, -2.2], [7.6, -2.8], [5.6, 1.2]], knot: [[[-4.4, -7], [-4.6, -5.8], [-8, -4.6], [-7.6, -6.4]], [[-4.4, -6.6], [-4.2, -5.6], [-6.8, -3], [-7.2, -4.6]]],
  hood: [[-5.9, -6.6], [-6.8, -11.6], [-4.8, -15.8], [0.4, -18], [5.2, -17.4], [9.2, -15.2], [11.2, -13], [9.4, -13.3], [4, -14.8], [-0.6, -13.9], [-3, -11.4], [-3.7, -6.4]],
  hoodLit: [[-5.6, -14], [-1.6, -17.2], [3, -17.4], [0, -15.4], [-3.4, -12.6]], hoodShade: [[-5.9, -6.6], [-6.8, -11.6], [-5.2, -12.4], [-4, -9], [-3.7, -6.4]],
  tip: [[-4.6, -15.8], [-8.6, -16.6], [-12.6, -14], [-9.8, -13.6], [-6.6, -11.6]],
};
const thiefLook = (r, pick) => {
  const mask = r(), garb = pick(DYES);
  return {
    skin: pick(GOBLIN_SKINS), garb, dye: pick(DYES.filter((d) => d !== garb)), mask: mask < 0.5 ? "kerchief" : mask < 0.85 ? "band" : null, loot: pick(THIEF_LOOT),
    notch: r() < 0.3, ring: r() < 0.3, scar: r() < 0.25, snaggle: r() < 0.3, patch: r() < 0.5, gold: r() < 0.4,
  };
};
// Necromancers differ in the dye of the robe and of the stole (if any), in pallor, in the bone they carry, in what crowns the staff, in what hangs
// from the cord, in what the near hand does, in the hood (a few have a tail down the back), and a few in a beard, a scar, a clasp, a muddy hem or a raven.
const NECRO_SKINS = [["#c9c1b0", "#ddd6c6", "#a39b8a", "#6a6254"], ["#d2c2ac", "#e4d6c2", "#ab9b85", "#70624f"], ["#bfc0b6", "#d5d6cc", "#989a90", "#606258"]];
const NECRO_DUSK = "rgba(26,20,34,0.46)", GHOST = "190,236,214";   // the gloom laid over the robe's dye; the colour of corpse-light, as r,g,b
const STAFF = ["#4f3a2a", "#6e5540", "#2c1e14"];   // blackthorn: [plain, lit, edge]
const NECRO_SIZE = 1.12, NECRO_STRIDE = 2.6, NECRO_GAIT = gaitOf(NECRO_STRIDE, NECRO_SIZE);
let weaving = null;
const weave = () => {                                                  // the coarse weave of his cloth, laid over whatever shape is being painted
  if (!weaving) { weaving = new Path2D(); const r = rng(7); for (let y = -22; y < 17; y += 1.5) for (let x = -12 + (y % 3 ? 0.8 : 0); x < 12; x += 1.6) { const a = x + r() * 0.9, b = y + r() * 0.9, l = 0.5 + r() * 0.6; weaving.moveTo(a, b); weaving.lineTo(a + l, b - l * 0.6); } }
  ctx.strokeStyle = "rgba(10,8,14,0.3)"; ctx.lineWidth = 0.3; ctx.lineCap = "round"; ctx.stroke(weaving);
};
const skull = (x, y, s, [bone, boneLit, boneShade, boneRim]) => {      // a human skull without its jaw, turned as its bearer is
  blob([[x - 2.6 * s, y - 2.4 * s], [x - 0.6 * s, y - 3.4 * s], [x + 2 * s, y - 2.8 * s], [x + 3 * s, y - 0.6 * s], [x + 2.6 * s, y + 1.4 * s], [x + 1.8 * s, y + 2.6 * s], [x - 0.2 * s, y + 2.6 * s], [x - 1 * s, y + 1.2 * s], [x - 2.8 * s, y + 0.2 * s]], bone, boneRim, 0.45);
  blob([[x - 2.2 * s, y - 2 * s], [x - 0.6 * s, y - 2.9 * s], [x + 0.6 * s, y - 2.4 * s], [x - 0.8 * s, y - 1.2 * s]], boneLit);
  blob([[x - 0.2 * s, y - 0.9 * s], [x + 0.9 * s, y - 1.1 * s], [x + 1.1 * s, y + 0.1 * s], [x + 0.1 * s, y + 0.3 * s]], "#1c1a20"); blob([[x + 1.7 * s, y - 0.9 * s], [x + 2.5 * s, y - 0.9 * s], [x + 2.6 * s, y + 0.1 * s], [x + 1.8 * s, y + 0.2 * s]], "#1c1a20");
  piece([[x + 1.2 * s, y + 0.5 * s], [x + 1.7 * s, y + 0.5 * s], [x + 1.5 * s, y + 1.3 * s]], "#1c1a20");
  for (const dx of [0.3, 1, 1.7]) trace([[x + dx * s, y + 1.9 * s], [x + dx * s, y + 2.6 * s]], boneRim, 0.25);
};
const corpseLight = (x, y, phase, r) => {                              // a pale flame, wavering, with motes of it drifting up and fading
  const f = Math.sin(phase * 5) * 0.3, g = 0.5 + 0.5 * Math.sin(phase * 1.3);
  circle0(ctx, x, y - 1, r * 3 + g, `rgba(${GHOST},${0.07 + g * 0.05})`);
  blob([[x - r * 0.7, y], [x - r * 0.5, y - r * 1.2], [x + f, y - r * 2.6 - g * 0.4], [x + r * 0.6, y - r * 1.1], [x + r * 0.6, y]], `rgba(${GHOST},0.85)`);
  blob([[x - r * 0.3, y], [x - r * 0.2, y - r * 0.8], [x + f * 0.5, y - r * 1.5], [x + r * 0.3, y - r * 0.6]], "rgba(244,255,248,0.95)");
  for (let i = 0; i < 3; i++) { const u = (phase * 0.17 + i / 3) % 1; circle0(ctx, x + Math.sin(u * 6.3 + i * 2.1) * 2, y - r * 2 - u * 8, 0.45 - u * 0.2, `rgba(${GHOST},${Math.sin(u * Math.PI) * 0.7})`); }
  addLight(ctx, x, y - 1, r * 5, "green");
};
// What crowns a necromancer's staff, drawn from its top (the time t stirs it; `bone` is its bearer's)
const NECRO_STAFFS = [
  (t, bone) => {                                                    // a skull lashed on, a candle guttering on its crown
    trace([[-0.9, 1.6], [0.9, 2.2]], HIDE_EDGE, 0.5); trace([[-0.9, 2.6], [0.9, 3.1]], HIDE_EDGE, 0.5); skull(-0.4, -2.2, 1, bone);
    piece([[-1.1, -6.6], [0.1, -6.6], [0.2, -5.2], [-1.2, -5.2]], "#e6dfc6", "#8c8672", 0.3); trace([[-1.2, -5.6], [-1.5, -4.6]], "#e6dfc6", 0.4);
    corpseLight(-0.5, -6.8, t, 0.75);
  },
  (t) => {                                                          // an iron lantern swinging from a crook, a pale flame in it
    bend([0, 1], [-0.6, -5], [3.4, -4.2], "#2c1e14", 1.5); bend([0, 1], [-0.6, -5], [3.4, -4.2], "#4f3a2a", 0.8);
    hung(3.4, -4.2, 1.2, Math.sin(t * 1.1) * 0.16, () => {
      blob([[-1.5, 0.4], [1.5, 0.4], [1.7, 4.2], [-1.7, 4.2]], "rgba(190,236,214,0.22)"); corpseLight(0, 3.8, t, 0.6);
      piece([[-1.9, 0], [1.9, 0], [1.3, -0.9], [-1.3, -0.9]], OLD_IRON[2], OLD_IRON[3], 0.35); piece([[-1.9, 4.2], [1.9, 4.2], [1.6, 5], [-1.6, 5]], OLD_IRON[2], OLD_IRON[3], 0.35);
      for (const x of [-1.6, 0, 1.6]) trace([[x, 0], [x, 4.2]], OLD_IRON[3], 0.4);
      piece([[-0.9, -0.9], [0.9, -0.9], [0.3, -1.7], [-0.3, -1.7]], OLD_IRON[2], OLD_IRON[3], 0.3); trace([[-1.2, -0.75], [0.2, -0.75]], OLD_IRON[1], 0.25); trace([[-1.7, 2.1], [1.7, 2.1]], OLD_IRON[3], 0.3);
    });
  },
  (t, bone) => {                                                    // a ram's skull, its horns curled, a light far back in its eye
    const [b, lit, shade, rim] = bone;
    blob([[-2.4, -3.6], [0.4, -4.4], [2.6, -3.4], [3.4, -1], [3.6, 2], [2.6, 3.4], [1.4, 2.6], [0.6, 0.4], [-1.6, -0.6]], b, rim, 0.45); blob([[-1.8, -3.2], [0.2, -3.9], [1.2, -3.2], [-0.6, -2.2]], lit);
    for (const [ox, k] of [[-1.6, 1], [1.6, 0.8]]) { bend([ox, -3.4], [ox - 4.6 * k, -6.6], [ox - 4.4 * k, -1.6], rim, 1.9 * k); bend([ox, -3.4], [ox - 4.6 * k, -6.6], [ox - 4.4 * k, -1.6], shade, 1.2 * k); bend([ox - 4.4 * k, -1.6], [ox - 3.8 * k, 0.6], [ox - 2.4 * k, -0.8], shade, 0.9 * k); }
    blob([[0.6, -2.2], [1.8, -2.4], [2, -1.2], [0.9, -1]], "#1c1a20"); circle0(ctx, 1.4, -1.7, 0.4, `rgba(${GHOST},${0.55 + Math.sin(t * 1.3) * 0.3})`);
    trace([[2.8, 1.4], [3.3, 2.6]], rim, 0.3); addLight(ctx, 1.4, -1.7, 4, "green");
  },
  (t, bone) => {                                                    // a crook hung with a bell and a string of finger bones, swinging as he walks
    bend([0, 1], [-0.4, -5.6], [3.8, -3.8], "#2c1e14", 1.5); bend([0, 1], [-0.4, -5.6], [3.8, -3.8], "#4f3a2a", 0.8);
    hung(3.8, -3.8, 1, Math.sin(t * 1.4) * 0.3, () => { blob([[-0.6, 0], [0.6, 0], [1.5, 2.4], [-1.5, 2.4]], "#9a7a3a", "#5e4520", 0.4); trace([[-0.9, 1.2], [-0.5, 0.4]], "#c9a563", 0.3); circle0(ctx, 0, 2.8, 0.45, "#5e4520"); });
    hung(1.6, -4.6, 0.6, Math.sin(t * 1.4 + 1) * 0.2, () => { for (const y of [0, 1.5, 3]) piece([[-0.35, y], [0.35, y], [0.3, y + 1.2], [-0.3, y + 1.2]], bone[0], bone[3], 0.25); });
  },
];
// What hangs from a necromancer's cord (drawn from the end of its string), and what the near hand may hold instead of beckoning
const NECRO_TRINKETS = [
  (bone) => skull(-0.6, 1.4, 0.55, bone),
  () => { blob([[-0.7, 0], [0.7, 0], [0.7, 0.9], [1.4, 2], [1.2, 3.6], [-1.2, 3.6], [-1.4, 2], [-0.7, 0.9]], "#5d7a70", "#2e4038", 0.4); blob([[-0.9, 2.2], [0.9, 2.2], [0.9, 3.3], [-0.9, 3.3]], `rgba(${GHOST},0.7)`); piece([[-0.5, -0.6], [0.5, -0.6], [0.5, 0.1], [-0.5, 0.1]], WOOD, WOOD_EDGE, 0.3); },   // a phial
  () => { circle0(ctx, 0, 0.9, 0.9, OLD_IRON[3]); circle0(ctx, 0, 0.9, 0.5, "#3a3440"); for (const [a, l] of [[-0.3, 3.6], [0.25, 3]]) { trace([[a, 1.7], [a * 3, 1.7 + l]], OLD_IRON[3], 0.6); trace([[a * 3, 1.7 + l], [a * 3 + 0.7, 1.5 + l]], OLD_IRON[3], 0.5); } },   // keys on a ring
];
const NECRO_HOLDS = [
  null, null,
  (x, y, t, bone, dye, dyeRim, fist) => {                           // an open book, held up before him and read from as he walks
    blob([[x + 0.6, y - 3], [x + 4.6, y - 1.9], [x + 4.4, y + 1.4], [x + 0.4, y + 0.4]], dye, dyeRim, 0.45); blob([[x + 0.9, y - 3.5], [x + 4.3, y - 2.5], [x + 4.1, y + 0.7], [x + 0.7, y - 0.3]], "#e2dac2", "#776e57", 0.35);
    trace([[x + 2.6, y - 3], [x + 2.4, y + 0.2]], "#776e57", 0.3); for (const d of [0, 0.8, 1.6]) { trace([[x + 1.2, y - 2.6 + d], [x + 2.2, y - 2.3 + d]], "#776e57", 0.22); trace([[x + 3, y - 2.1 + d], [x + 3.9, y - 1.8 + d]], "#776e57", 0.22); }
    fist(x + 1.2, y + 0.6);
  },
  (x, y, t, bone, dye, dyeRim, fist) => {                           // a string of knuckle bones hanging from his fist, told over as he walks
    hung(x + 1.5, y + 0.9, 0.9, Math.sin(t * 1.5) * 0.22, () => { for (const d of [0, 1.3, 2.6]) piece([[-0.4, d], [0.4, d], [0.35, d + 1], [-0.35, d + 1]], bone[0], bone[3], 0.25); skull(-0.3, 4.8, 0.4, bone); });
    fist(x + 1.4, y + 0.1);
  },
];
// The parts of a necromancer that never move
const NECRO = {
  shoe: [[-2.2, -1.5], [0.6, -1.7], [2.8, -0.6], [3.2, 0.3], [-2.2, 0.4]],
  robe: [[-5.6, -8.6], [-1, -10], [4.6, -9], [6.6, -4], [7.2, 2], [8.4, 8], [9.2, 13], [7.6, 12.2], [6, 13.8], [4, 12.4], [2.2, 14], [0, 12.6], [-2, 14], [-4, 12.4], [-6, 13.6], [-7.6, 12.6], [-7.4, 8], [-6.6, 2], [-6.4, -4]],
  robeShade: [[5.4, -8.6], [7.6, -3], [8.8, 6], [10.4, 15], [5.2, 15.4], [6.2, 8], [5.8, 0]],
  folds: [[[-2.8, 3.6], [-3.2, 8], [-3.9, 12.8]], [[0.8, 4], [1, 9], [0.7, 13.2]], [[5, 3], [5.9, 8], [6.9, 12.6]]], mud: [[-8, 12], [-3, 11.4], [3, 12.4], [10, 11.6], [10, 16], [-8, 16]],
  stole: [[0.8, -8], [3.4, -8.4], [4.4, -2], [5.4, 4], [5.9, 10.4], [2.4, 10], [2, 4], [1.4, -2]], stoleLit: [[0.8, -8], [2, -8.2], [2.8, 0], [3.6, 10], [2.2, 10], [1.6, 0]],
  cord: [[-6.6, 0.4], [0.4, 1.9], [7.2, 0.7]],
  cowl: [[-6.8, -7.4], [-4, -10.4], [0.8, -11.2], [5.4, -10], [7.8, -7], [7, -4.8], [4.8, -5.8], [2.2, -4.4], [-0.6, -5.6], [-3.4, -4.2], [-6.2, -5.4]],
  staff: [[11.3, 15], [13, 15], [12.7, 9], [13.1, 2], [12.6, -6], [12.9, -13], [12.7, -19.6], [11.7, -19.6], [11.6, -13], [11.2, -6], [11.7, 2], [11.2, 9]],
  staffLit: [[11.9, 14], [11.8, 9], [12.2, 2], [11.8, -6], [12.1, -13], [12, -18.6]], knots: [[12.9, 6.6], [11.3, -8.8], [13, -14.6]], split: [[12.4, 13.6], [12.2, 11], [12.5, 9.4]],
  farCuff: [[9.4, -6.2], [10.8, -5.6], [11, -3], [10, -1.2], [8.8, -2.6]], farHand: [[10.8, -5.6], [12.3, -5.7], [13, -3.8], [12.6, -1.8], [11.2, -1.4], [10.2, -3.2]],
  under: [[-7, 9], [9, 9], [10, 14.4], [8.6, 13.8], [7.4, 15.2], [5.4, 14], [3.4, 15.4], [1.2, 14.2], [-1, 15.4], [-3, 14], [-5.2, 15.2], [-7, 14], [-8.2, 14.8]],
  wrap: [[2.6, -8.6], [1.2, -3], [-0.4, 1.4], [-1.6, 7], [-2.2, 13.6]], patch: [[-5.6, 6], [-3.2, 5.4], [-2.8, 8.4], [-5.4, 9]], patchStitches: [[-5.4, 6.6], [-4.2, 5.8], [-3.3, 7], [-4.6, 8.7], [-5.5, 8]],
  tears: [[-4.9, 13], [-0.9, 13.2], [3.1, 13.2], [6.9, 13], [8.4, 12.6]].map(([x, y], i) => [x, y, 1.6 + (i % 2) * 1.2]), knot: [[-3.2, 0.6], [-1.6, 0.9], [-1.2, 2.2], [-2.6, 2.6], [-3.6, 1.8]],
  cowlFolds: [[[-4.6, -8], [-3.2, -6], [-3.4, -4.6]], [[-0.4, -10.6], [0.6, -7.6], [-0.6, -5.8]], [[4.4, -9.6], [5.2, -7.4], [4.8, -6]]],
  hoodFolds: [[[-1.2, -20], [0.4, -18.6], [0.6, -17.2]], [[-3, -16], [-1.6, -13], [-0.6, -10.4]], [[-2.6, -10.2], [-0.2, -8.6], [2.4, -7.6]], [[10, -12], [10.3, -14.6], [10.1, -16.6]]],
  browLine: [[3.5, -15.5], [4.9, -16], [6.1, -15.4]], farBrowLine: [[7.3, -15.5], [8.1, -15.8], [8.8, -15.3]], cheekLine: [[5.9, -11.9], [5.5, -11], [5.7, -10.3]], nostril: [[6.3, -12.2], [6.6, -11.7], [7.2, -11.6], [7.8, -11.8], [7.9, -12.3]],
  wrinkles: [[[3.4, -16.6], [5.2, -17], [7.2, -16.7]], [[4.2, -13.3], [5.2, -13.1], [6, -13.4]], [[8.1, -11.9], [8.3, -11]], [[3.4, -11.6], [3.9, -10.4]]],
  hood: [[-3.6, -8.2], [-3.9, -11.8], [-3.6, -15.6], [-2.6, -19], [-1.4, -20.8], [-1, -20.8], [1.6, -21], [4.6, -20.7], [8.4, -19.6], [10.6, -17.4], [10.5, -14.6], [10.7, -11.6], [9.8, -8.6], [8, -6.4], [6, -5], [3, -6.6], [-1.2, -7.6]],
  hoodShade: [[8.6, -19.6], [11.4, -17], [11, -8], [6.6, -5], [8.6, -9], [9.6, -13]],
  peak: [[-2.7, -18.8], [-4.2, -18.6], [-5.2, -15.6], [-5.4, -11.4], [-4.4, -12.4], [-3.6, -14], [-3.1, -16]],
  mouth: [[0.9, -17.4], [2.6, -18.9], [4.8, -19.2], [5.5, -19.9], [6.3, -19.1], [8.6, -18.2], [9.9, -16.4], [9.7, -13.6], [9.9, -11.4], [9.2, -9.2], [7.7, -7.3], [6, -5.9], [4.6, -7.2], [2.4, -8], [1, -10.2], [0.6, -12.8], [0.2, -15.2]],
  face: [[2.2, -17], [4.6, -17.8], [7, -17.4], [8.5, -16.2], [9, -14.8], [8.8, -13.4], [8.9, -12.2], [8.6, -10.6], [7.8, -9], [6.4, -8.3], [4.6, -8.8], [3, -10.1], [2, -12.6], [1.8, -15]],
  cheek: [[1.6, -14], [3.4, -13], [4.6, -11.4], [5.4, -9.6], [4, -8.4], [1.6, -10.4]], gloom: [[0, -20], [10, -19.4], [9.6, -16.2], [5.6, -16.9], [1, -15.8]],
  socket: [[3.9, -14.9], [5.3, -15.2], [6.1, -14.6], [5.2, -13.8], [4, -13.9]], farSocket: [[7.4, -14.8], [8.2, -15], [8.7, -14.4], [8.2, -13.8], [7.5, -13.9]],
  nose: [[6.3, -15], [6.9, -15], [7.6, -13], [8, -12.2], [7.4, -11.5], [6.5, -11.6], [6.1, -12.2], [6.4, -13.2]], noseShade: [[6.9, -14.8], [7.6, -13], [8, -12.2], [7.5, -11.7], [7.2, -12.6]],
  hair: [[2.6, -16.4, 3], [3.2, -16.9, 2.2], [2.2, -15, 3.4]],
  beard: [[4.7, -9], [8.1, -9.2], [7.8, -6.8], [6.7, -4.2], [5.7, -6.4], [4.8, -7.8]],
  raven: [[-9.6, -8.4], [-8.6, -11.4], [-6, -12.6], [-4.6, -11.2], [-5.2, -9], [-7.4, -8]], ravenWing: [[-9.2, -8.8], [-8.2, -11], [-6.2, -10.8], [-6.8, -8.8]], ravenHead: [[-6, -12.4], [-5.2, -14], [-3.9, -13.6], [-3.9, -12.2], [-5, -11.6]],
};
const necroLook = (r, pick) => {
  const cloth = pick(DYES);
  return {
    skin: pick(NECRO_SKINS), cloth, dye: pick(DYES.filter((d) => d !== cloth)), bone: Math.floor(r() * BONES.length), staff: pick(NECRO_STAFFS), trinket: pick(NECRO_TRINKETS), hold: pick(NECRO_HOLDS),
    glint: r() < 0.7 ? GHOST : "236,226,170", stole: r() < 0.6, peak: r() < 0.5, beard: r() < 0.4, scar: r() < 0.2, clasp: r() < 0.4, mud: r() < 0.35, patch: r() < 0.4, raven: r() < 0.2,
  };
};
// Wyverns differ in hide (the towers' colours but straw, which is lost against the road), in their horns, in how tall the crest
// stands, in the eye, and a few in dark bands, a torn wing, a scarred brow or a breath of smoke. Hides are [plain, lit, shaded, edge, belly, wing skin, far wing skin].
const WYVERN_HIDES = [
  ["#c9503a", "#db6a52", "#9c3a2b", "#5c1f17", "#e6cfa2", "#a8443a", "#83342e"],   // terracotta
  ["#5f7f9c", "#7c9ab4", "#48637c", "#293a4a", "#d6d8c8", "#52708c", "#40586f"],   // slate blue
  ["#4f7a52", "#699568", "#3a5d3e", "#213824", "#d8d2a4", "#456b4c", "#36543c"],   // pine green
  ["#6b6f78", "#878b94", "#50545c", "#2c2f35", "#cfc7ae", "#5d6068", "#494c53"],   // charcoal
  ["#3f8f87", "#5aaaa1", "#2e6f69", "#184340", "#d6dcc0", "#377d77", "#2b625d"],   // teal
  ["#e6dcc3", "#f4ecd8", "#bfb497", "#7d745c", "#f6f0de", "#cbbfa2", "#a89d82"],   // ivory
];
const HORN = ["#3d3632", "#5e544d", "#1e1a18"];   // [plain, lit, edge]
const WYVERN_SIZE = 1.26, WYVERN_HEAD = 1.14, WYVERN_NEAR_WING = 1.2, WYVERN_FAR_WING = 0.7, WYVERN_TILT = 0.28, WYVERN_BEAT = 1.7, WYVERN_SWEEP = 1.4, WYVERN_LEAN = 0.2;
// A wyvern's horns: called behind the head for the far horn and over it for the near one. Each grows out of the head with no line across its root
const spike = (line, widths, fill, edge) => { const pts = limb(line, widths); blob(pts, fill); edged(pts, 0, pts.length - 2, edge, 0.45); };   // a horn tapering to a point, edged all round but its root
const WYVERN_HORNS = [
  (nub, bend, [horn, lit, rim], far) => {                           // swept back
    if (far) nub([[18.4, -21], [20.4, -21.4], [18, -24.2], [14.6, -26.6], [16.6, -23.4]], rim, rim);
    else { nub([[15.2, -19.6], [17.6, -20.8], [14.6, -23.6], [10.4, -25.6], [12.6, -22.4]], horn, rim, 0.45); bend([15.8, -20.8], [13.6, -23], [11.6, -24.6], lit, 0.4); }
  },
  (nub, bend, [horn, lit, rim], far) => {                           // curled forward to a sharp point
    if (far) spike([[19.4, -21], [17.8, -24.8], [19.2, -27.2], [23, -27.4]], [1, 0.9, 0.6, 0.1], rim, rim);
    else { spike([[16.4, -20.2], [12.8, -24.4], [14, -27.8], [19.4, -28.4]], [1.5, 1.3, 0.9, 0.1], horn, rim); bend([15.6, -21.4], [12.8, -24.6], [14.4, -27.2], lit, 0.4); }
  },
  (nub, bend, [horn, lit, rim], far) => {                           // the far one broken short
    if (far) nub([[18.4, -21], [20.4, -21.4], [19, -23.2], [17.4, -23.4], [17.2, -22.6]], rim, rim);
    else { nub([[15.2, -19.6], [17.6, -20.8], [14.6, -23.6], [10.4, -25.6], [12.6, -22.4]], horn, rim, 0.45); bend([15.8, -20.8], [13.6, -23], [11.6, -24.6], lit, 0.4); }
  },
];
// The parts of a wyvern that never change shape
const WYVERN = {
  shoulder: [2.4, -5.6], farShoulder: [6.6, -6.4], tip: [[0, -0.8], [2, -0.75], [4, -0.5], [6.4, 0], [4, 0.5], [2, 0.75], [0, 0.8]],   // tip: the tapering end of the tail, along +x from where the rest of it stops
  body: [[-10, 0.6], [-6.4, -4.4], [-0.6, -6.6], [5.6, -6.4], [10.2, -3.6], [11.6, 0.4], [9.4, 4.6], [4.4, 7.4], [-1.6, 8], [-6.8, 6.2], [-10.4, 3.6]],
  bodyShade: [[-11.6, 2.4], [-5, 5], [3, 5.6], [10, 2.6], [12.6, 6], [4, 9.6], [-11, 8]], bodyLit: [[-9, -0.8], [-5.8, -4.2], [-0.4, -6.2], [4.6, -5.8], [1.6, -3.6], [-4.4, -2.2]],
  belly: [[0.6, 8.4], [5.4, 7], [9.6, 4.2], [11.6, 0.6], [11, -3], [8.6, 0.2], [5.6, 3.6], [1.6, 5.8], [-3.6, 6.8], [-3, 8.6]],
  plates: [[8.9, 0.6], [7, 3], [4.6, 4.8], [1.8, 6], [-1.2, 6.8]], scales: [[-5.6, -1.2], [-2, -2.8], [2, -3.2], [-3.6, 1.2], [0.6, 0.2], [4.6, -0.8]],
  bands: [[-6.6, -1], [-2.6, -2.6], [1.6, -3.2], [5.6, -3]], spines: [[-5.6, -4.2, 1.8], [-1.8, -5.9, 2.2], [2.2, -6.2, 2.4]],
  toes: [[2.8, 0.6, 1], [2.3, 2, 1], [0.9, 2.7, 0.6], [-1.7, 0.9, 0]],   // toes: [how far across, how far down, how much it is curled]
  head: [[14.6, -17.2], [15.4, -20.4], [18.4, -22], [21.6, -21.4], [24, -19.8], [26.4, -18.6], [28, -17.2], [28.2, -15.6], [26.8, -14.6], [23, -14.2], [19.4, -13.9], [16.2, -14.8]],
  headShade: [[14, -15.4], [19, -14.6], [24, -15.2], [28.8, -15.8], [28.4, -13], [16, -12.4]], headLit: [[15.2, -19.8], [18.2, -21.5], [21.4, -20.9], [23.6, -19.6], [21.6, -19.4], [17.4, -19.6]],
  jaw: [[17.6, -14.6], [19.2, -13.5], [22, -13.1], [25.2, -13.5], [26.8, -14.2], [25.4, -14.7], [21, -14.7]],
  ridge: [[22.9, -18.9], [24.2, -18.7], [25.7, -18.3]], snout: [[22.4, -18.7], [24.2, -18.75], [25.9, -18.4], [27, -18], [25.6, -17], [22.6, -17.2]],
  cheeks: [[[16, -17.4], [15.8, -15.4], [12.8, -16.8]], [[16.2, -15.2], [16.8, -13.8], [13.8, -13.6]]],
};
const wyvernLook = (r, pick) => ({
  coat: pick(WYVERN_HIDES), horns: pick(WYVERN_HORNS), crest: 0.6 + r() * 0.8, eye: pick(["#e8b63a", "#d8d24a", "#e07a2e"]),
  banded: r() < 0.35, torn: r() < 0.3, scar: r() < 0.25, smoke: r() < 0.6, beat: r() * 30,
});
// Wolves differ in coat, and a few in a torn ear, a scar, pale paws or the tip of the tail. Coats are [plain, dark back, pale belly, edge].
const WOLF_COATS = [["#9a9c9e", "#626466", "#c6c7c5", "#3c3e40"], ["#cfcabc", "#a6a192", "#f0ede3", "#6f6a5c"], ["#887261", "#59493e", "#c6b7a5", "#3a2f27"]];
const wolfLook = (r, pick) => ({ coat: pick(WOLF_COATS), paleTip: r() < 0.5, torn: r() < 0.25, scar: r() < 0.3, socks: r() < 0.3, eye: r() < 0.5 ? "#f5bd2a" : "#e8d24a", beat: r() * 30 });   // beat: when in its own time it pants and wags
// Bats differ in coat, and a few in a torn wing or a nicked ear. Coats are [fur, lit, shaded, edge, wing, far wing].
const BAT_COATS = [["#6a5289", "#8870a6", "#4f3c6c", "#33254a", "#5b4680", "#49386a"], ["#74606f", "#927d8c", "#574553", "#392b36", "#66535f", "#52424d"], ["#5c5a76", "#7a7894", "#45435b", "#2c2a3d", "#525069", "#413f56"]];
const batLook = (r, pick) => ({ coat: pick(BAT_COATS), torn: r() < 0.25, nick: r() < 0.25 });
const BAT_SIZE = 0.8, BAT_NEAR_WING = 0.9, BAT_FAR_WING = 0.44, BAT_BEAT = 1.5, BAT_FOLD = 0.34;  // it flies turned 45 degrees to the side, as the wolf and the goblin stand: both wings are shortened, the far one much more, and its snout, chest and near ear lie toward the side it is heading. beat: how deep its wings sweep. fold: how far they draw in toward the body at the bottom of the stroke, as a real bat's do before it lifts them
// The parts of a bat that never change shape (its wings beat)
const BAT = {
  tailWeb: [[-2.4, 7], [0, 6.2], [2.4, 7], [2.2, 9.2], [0, 10.6], [-2.2, 9.2]], tufts: [[-3.5, 0.4, -1], [-3.2, 3.4, -1], [4.4, 0.6, 1], [4.1, 3.6, 1]],   // tufts: where each roots, just inside the body's edge, and which way out
  body: [[0.3, -5.8], [3.4, -5], [4.9, -0.8], [4.5, 4.4], [2, 7.6], [-1.4, 7.6], [-3.5, 4.4], [-4, -0.8], [-2.8, -5]],
  bodyShade: [[4.2, -5.4], [5.8, -2.4], [5.4, 4.6], [3.8, 8.6], [4.5, 1.4]], chest: [[-0.8, -4.2], [2.2, -2.6], [3.4, 1.2], [1.8, 4.6], [-0.8, 2.4], [-1.4, -1]],
  locks: [[-0.4, -2.2], [1.2, -1.4], [2.7, -2], [0.2, 0.4], [2, 1.2], [1, 3]],
  farEar: [[4.9, -12.2], [5.6, -13.9], [6.6, -14.6], [6.9, -13], [6.4, -11.2]], farHeart: [[5.5, -12.2], [5.9, -13.3], [6.4, -13.6], [6.4, -12.6], [6, -11.8]],
  head: [[1.9, -13], [4.9, -12.3], [6.2, -9.4], [5.3, -6.2], [2.4, -4.8], [-1.2, -6], [-2.5, -9.2], [-1.3, -12.2]],
  headShade: [[5.4, -12.8], [7.6, -9.6], [6.2, -5.2], [4.8, -4.4], [5.8, -8.6]], brow: [[-2.1, -11.6], [0.7, -12.6], [1.5, -10.6], [-0.7, -9.4], [-2.5, -9.8]],
  ear: [[-1.3, -10.8], [-2.5, -13.4], [-2.1, -16.4], [0.1, -14.6], [1.3, -12.2]], nickedEar: [[-1.3, -10.8], [-2.5, -13.4], [-2.3, -15.2], [-1.4, -14.4], [-1.1, -15.6], [0.2, -14.4], [1.3, -12.2]],
  earHeart: [[-1, -11.6], [-1.7, -13.4], [-1.5, -14.9], [-0.3, -13.9], [0.4, -12.4]],
  muzzle: [[3.6, -8.6], [5.8, -8.5], [7.1, -7.3], [6.5, -5.6], [4.2, -5], [2, -6], [2, -7.8]], nose: [[5.7, -8.6], [6.9, -8.1], [7, -7.1], [5.9, -7.3]],
  mouth: [[2.6, -6], [4.4, -5.5], [6.3, -6]], fangs: [3.4, 5],                             // (fangs: where each hangs along the mouth)
  eyes: [[1, -9.7, 0.75], [5.3, -9.9, 0.4]],                                                     // [x, y, size]: the near one, then the far
};
// The parts of a wolf that never change shape
const WOLF = {
  tail: [[-9.6, -4.6], [-14, -5.2], [-19.4, -3.4], [-23.8, 0.8], [-25.8, 5], [-23.6, 7.2], [-18, 5], [-12.6, 2], [-10, 0.8]], tip: [[-21.4, 2.2], [-23.8, 0.8], [-25.8, 5], [-23.6, 7.2], [-20.2, 5.8]],
  body: [[-11.2, -0.8], [-10.9, -3.4], [-9.8, -5], [-3.5, -7.2], [4.5, -7.6], [11.8, -6.8], [14.4, -2.4], [11.8, 3.2], [5, 4.8], [-3, 3.2], [-9.6, 1.8]],
  back: [[-10.8, -2.8], [-10.2, -4.8], [-3.5, -7.2], [4.5, -7.6], [11.4, -6.8], [8.6, -3.8], [-1, -3.4], [-7, -3]], belly: [[-7.4, 1.2], [-3, 0.6], [4, 1.4], [10.2, 1], [12.8, -1.8], [13.8, 0.4], [11.6, 3.2], [5, 4.8], [-3, 3.2]],   // (the pale underside, running up the front of the chest)
  // The head, from its own place on the neck. It is drawn as it looks turned toward us, both eyes showing, the far one past the bridge of the muzzle
  ear: [[0.2, -5], [0.4, -8.4], [1.8, -11], [3.6, -8.6], [4.6, -6.4]], tornEar: [[0.2, -5], [0.4, -8], [1.1, -9.4], [2, -8.2], [2.8, -9.8], [3.9, -8], [4.6, -6.4]], earHeart: [[1.4, -6.2], [1.4, -8.4], [2, -9.6], [2.9, -8.2], [3.5, -6.8]],
  farEar: [[5.6, -6.6], [6.4, -9.8], [8, -11.6], [9, -9], [9.6, -6]], farHeart: [[7, -7.6], [7.4, -9.6], [8, -10.4], [8.5, -8.8], [8.7, -7.2]],
  head: [[-1, -1], [-0.4, -5.6], [3, -7.6], [7.4, -7.2], [10, -4.6], [10.4, -1], [8.6, 2.6], [5, 4.6], [1.6, 3.6]],
  crown: [[-1, -1], [-0.4, -5.6], [3, -7.6], [7.4, -7.2], [9.9, -4.8], [9, -4.7], [7.2, -4.5], [6.6, -3.4], [5.6, -4.2], [3.4, -4.2], [1.8, -2.8], [0.8, -0.6]],   // (the dark fur comes down to just over the eyes, and down the nape to the dark of the back)
  snout: [[6.2, -2.2], [9.4, -3], [12.6, -1.6], [13.6, 0.6], [12.4, 2.6], [9, 3.4], [6, 2.2]], chin: [[6.2, 1.4], [9, 3.4], [12.4, 2.6], [13.4, 1], [10, 0.8], [7, 0.6]],
  nose: [[11.7, -1.7], [13.6, -1.3], [14, 0.6], [12.2, 0.8]], eye: [[2.8, -2.4], [3.8, -3.6], [5.4, -3.6], [6.4, -2.4], [5.4, -1.5], [3.6, -1.5]], farEye: [[7.6, -3.5], [8.3, -4.4], [9.2, -4.2], [9.6, -3.3], [8.9, -2.6], [8, -2.7]],
};

// A goblin's face on its head: brows, eyes, nose and, unless it is `covered`, its tusked grin
function goblinFace(look, phase, covered) {
  const G = GOBLIN, [skin, lit, shaded, rim] = look.skin;
  piece(G.brow, rim); piece(G.farBrow, rim);
  if (phase % 9 < 0.35) { bend([1.5, -10], [3.8, -9], [6.3, -10], rim, 0.7); bend([7.9, -10], [9, -9.3], [10, -10], rim, 0.6); }   // a blink
  else {
    blob(G.eye, TOOTH); circle0(ctx, 4.3, -10, 1.3, "#dcc24a"); circle0(ctx, 4.55, -10, 0.62, "#5a1c16"); circle0(ctx, 3.9, -10.7, 0.32, "#fff"); blob(G.eye, null, rim, 0.5);
    blob(G.farEye, TOOTH); circle0(ctx, 9.1, -10, 0.9, "#dcc24a"); circle0(ctx, 9.3, -10, 0.45, "#5a1c16"); blob(G.farEye, null, rim, 0.45);
  }
  bend([2, -8.2], [3.8, -7.6], [5.4, -8.2], shaded, 0.4);
  blob(G.nose, skin); edged(G.nose, 1, 5, rim, 0.5);                                                          // the nose, open at the top where it runs up between the eyes
  bend([8.5, -7], [9.1, -6.6], [9.7, -7], rim, 0.35); bend([7.8, -9.4], [8.8, -8.8], [9.5, -7.6], lit, 0.45);  // nostril, and the light down the nose
  if (covered) return;                                                                                        // (a thief's kerchief hides the rest)
  bend([0.4, -5.6], [4.4, -3.8], [9, -5.4], rim, 0.85);                                                     // grin, with tusks
  piece(G.fang, TOOTH, "#8c8672", 0.4); if (!look.snaggle) piece(G.farFang, TOOTH, "#8c8672", 0.4);
  if (look.tongue) blob(G.tongue, "#c9736a", "#8e4a44", 0.3);
}
const CREATURES = {
  // A sneaky green goblin in a ragged vest, turned 45 degrees toward us as the wolf is (its belly leads, its near side shows broad and its far side as a sliver): a big-eared head with a heavy brow and tusks, a pot belly, curled shoes. No two are quite alike (see goblinLook).
  goblin(phase, still, e) {
    const gait = still ? 0 : phase * GOBLIN_GAIT, arm = still ? Math.sin(phase * 2) * 2 : Math.sin(gait) * 1.2;   // fidgets when held in place
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, GOBLIN_STRIDE, 1.8, e));
    const look = lookOf(e, goblinLook), G = GOBLIN, [skin, lit, shaded, rim] = look.skin, [cloth, clothLit] = look.vest, clothRim = DRESS_EDGE.get(cloth);
    ctx.save(); ctx.translate(0, GOBLIN_GROUND * (1 - GOBLIN_SIZE)); ctx.scale(GOBLIN_SIZE, GOBLIN_SIZE);       // its soles on the road, whatever its size
    for (const [x, hip, lead, deep] of [[3.4, 2.5, 0.5, -0.8], [-1.8, -2.7, 0, 0.8]]) {                                // legs, each ending in a curled-toe shoe: the far one first, standing a little higher on the screen than the near one (deep)
      ctx.save(); ctx.translate(0, deep);
      const [d, up] = step(lead), fx = x + d, knee = d * 0.5 - up * 0.9;                                                                  // the knee leads a lifted foot
      piece([[hip - 1.5, 8.6], [hip + 1.5, 8.6], [hip + 1.3 + knee, 11 + up * 0.4], [fx + 0.6, 13.6 + up], [fx - 1.6, 13.6 + up], [hip - 1.7 + knee, 11.2 + up * 0.4]], shaded, rim);
      blob(G.shoe.map(([a, b]) => [fx + a, 14.7 + up + b]), HIDE, HIDE_EDGE, 0.5);
      bend([fx - 2.6, 13.6 + up], [fx - 0.6, 14.2 + up], [fx + 1, 13.6 + up], "#7a5a40", 0.4);
      ctx.restore();
    }
    ctx.save(); ctx.translate(0, 9 - Math.sin(gait) ** 2 * 0.8);                                                // the body rises over each planted foot and sinks between steps, ...
    if (!still) ctx.rotate(0.035 + Math.sin(gait) * 0.018); ctx.translate(0, -9);                                 // ... leaning into its walk and rolling a little from the hips
    piece(look.notch ? G.notched : G.ear, skin, rim, 0.7); piece(G.fold, lit); trace(G.crease, shaded, 0.4);    // ears, behind the head
    piece(G.farEar, skin, rim, 0.7); piece(G.farFold, lit); trace(G.farCrease, shaded, 0.4);
    if (look.ring) { ctx.beginPath(); ctx.ellipse(13.8, -11.2, 0.9, 1.2, 0, 0, 6.2832); ctx.strokeStyle = "#b89a4a"; ctx.lineWidth = 0.45; ctx.stroke(); }
    const hx = 11, hy = 1 + arm;                                                                                // the far arm and its weapon, reaching out from behind the chest
    const farArm = limb([[4.4, -2.4], [6.2, 0.5 + arm * 0.2], [8.2, 2.6 + arm * 0.6], [hx, hy]], [2, 1.7, 1.4, 1.1]);
    blob(farArm, shaded); edged(farArm, 0, 7, rim, 0.6);
    held(hx, hy, look.weapon[0], look.weapon[1]);
    blob([[hx - 1.3, hy - 1.6], [hx + 0.9, hy - 1.8], [hx + 1.9, hy - 0.6], [hx + 1.6, hy + 1.1], [hx + 0.1, hy + 1.8], [hx - 1.5, hy + 1]], skin, rim, 0.5);   // its fist
    trace([[hx - 0.2, hy - 1.4], [hx - 0.5, hy + 1.4]], rim, 0.25); trace([[hx + 0.8, hy - 1.4], [hx + 0.5, hy + 1.4]], rim, 0.25);
    blob(G.torso, skin, rim, 0.7); bend([0.2, 5], [1.8, 6.2], [3.6, 5.2], shaded, 0.45);                         // pot belly
    piece(G.vest, cloth, clothRim, 0.7); piece(G.farVest, cloth, clothRim, 0.7); piece(G.vestLit, clothLit);   // ragged vest, stitched down its edges
    for (let i = 0; i < 4; i++) { const y = -3 + i * 2.6; trace([[1.3 - i * 0.2, y], [0.5 - i * 0.2, y + 0.4]], clothRim, 0.35); trace([[5 + i * 0.15, y + 1], [5.8 + i * 0.15, y + 1.4]], clothRim, 0.35); }
    if (look.patch) { piece([[-5.6, 4.6], [-3.8, 4.2], [-3.6, 6.4], [-5.4, 6.8]], "#7f6a4c", clothRim, 0.4); trace([[-5.2, 5.1], [-4.6, 4.9]], "#d9cfae", 0.3); trace([[-4.6, 6.2], [-4, 6]], "#d9cfae", 0.3); }
    piece(G.belt, "#4a3424", "#2c1e14", 0.5); piece(G.buckle, null, "#cbb260", 0.75); trace([[2.8, 9.6], [4.3, 9.6]], "#cbb260", 0.45); piece(G.strap, "#4a3424", "#2c1e14", 0.4);
    blob(G.nearArm, skin); edged(G.nearArm, 7, 14, rim, 0.6);                                                   // the near arm and what it carries (no line across the inner side of a shoulder: the arms grow out of the body)
    if (look.load === "sack") {
      piece(G.sackNeck, SACK[0], SACK[3], 0.5); toned(G.sack, SACK, G.sackLit, G.sackShade, 0.6); trace([[-12.2, 5], [-9.8, 5]], "#4a3424", 0.7); bend([-10.6, 6.2], [-9.4, 8.6], [-10, 11], SACK[3], 0.35);
    } else if (look.load === "shield") {
      toned(G.shield, PLANKS, G.shieldLit, G.shieldShade, 1); trace([[-12.6, 1.6], [-12, 9.8]], WOOD_EDGE, 0.35); trace([[-9.4, 0.8], [-8.8, 10]], WOOD_EDGE, 0.35); blob(G.boss, IRON, IRON_EDGE, 0.5);
    }
    if (look.load !== "shield") blob(G.nearHand, skin, rim, 0.5);
    blob(G.head, skin); blob(G.jaw, shaded); blob(G.headLit, lit); edged(G.head, 12, 25, rim, 0.7);             // head: brow ridge, nose, lip and chin (no line where it sits on the shoulders)
    if (look.top === "tufts") for (const [x, y] of [[-1.6, -15.2], [1.4, -16], [4.4, -15.6]]) piece([[x - 0.8, y], [x + 0.8, y + 0.1], [x - 0.1, y - 2.2], [x - 1.6, y - 3.8], [x - 1, y - 1.9]], look.hair[0], look.hair[1], 0.3);
    else if (look.top === "cap") { toned(G.cap, CAP, G.capLit, G.capShade); bend([0.4, -16.8], [1.4, -14.6], [2, -12.7], CAP[3], 0.35); }
    else if (look.top === "band") { const [dye, dyeLit] = look.band, dyeRim = DRESS_EDGE.get(dye); piece(G.knot, dye, dyeRim, 0.5); piece(G.band, dye, dyeRim, 0.6); piece(G.bandLit, dyeLit); }
    if (look.warts && look.top !== "cap" && look.top !== "band") { blob([[-2.8, -13.4], [-1.6, -13.8], [-1.2, -12.6], [-2.4, -12.2]], shaded); blob([[5.6, -14.6], [6.6, -14.4], [6.4, -13.6], [5.6, -13.8]], shaded); }
    if (look.scar) { trace([[0, -8], [1.6, -5.6]], rim, 0.4); trace([[0.4, -6.6], [1.2, -7]], rim, 0.3); trace([[0.9, -5.9], [1.7, -6.3]], rim, 0.3); }
    goblinFace(look, phase);
    ctx.restore(); ctx.restore();
  },

  // A lean wolf: a dark saddle along its back, a bushy tail, a yellow eye under its dark crown, fangs bared. It walks simply, its legs
  // swinging straight from the body with every paw staying where it is planted. No two are quite alike (see wolfLook).
  wolf(phase, still, e) {
    const look = lookOf(e, wolfLook), W = WOLF, [coat, dark, pale, rim] = look.coat, t = phase + look.beat;
    const gait = still ? 0 : phase * WOLF_GAIT, open = 0.2 + spell(t, 26, 7) * (0.6 + 0.4 * Math.sin(t * 2)), wag = spell(t + 11, 19, 6) * Math.sin(t * 2.6);   // now and then it pants, and now and then wags its tail ...
    const leg = (hip, lead, thigh, haunch, far) => {                                                       // thigh: how thick it is where it leaves the body. haunch: how far a hind leg's thigh curves forward below that, and its hock back
      const [d, up] = still ? [0, 0] : footfall(gait, lead, WOLF_STRIDE, 1.6, e), fx = hip + d;
      const fur = far ? dark : coat, paw = far ? dark : look.socks ? pale : coat, ground = WOLF_GROUND + (hip * WOLF_TURN - (far ? WOLF_GIRTH : 0)) * WOLF_DEPTH, fy = ground + up;
      const top = -0.5 - hip * WOLF_PITCH, drop = ground - top;
      const shape = limb([[hip, top], [hip + haunch + d * 0.3, top + drop * 0.3], [hip - haunch * 0.8 + d * 0.62, top + drop * 0.62 + up * 0.5], [fx, fy + 0.8]], [thigh, thigh * 0.92, 1 + thigh * 0.3, 1.35]);
      blob(shape, fur); edged(shape, 0, 6, rim, 0.7);                                                           // no line across its top: it grows out of the body (its lower end lies under the paw)
      const foot = [[fx - 1.7, fy + 1.5], [fx - 1.4, fy - 0.6], [fx + 0.6, fy - 0.9], [fx + 2.8, fy + 0.2], [fx + 2.8, fy + 1.5]];
      blob(foot, paw); edged(foot, 2, 5, rim, 0.6);                                                             // nor across the top of its paw
    };
    ctx.save(); ctx.scale(WOLF_SIZE * WOLF_NARROW, WOLF_SIZE); ctx.translate(0, 13 / WOLF_SIZE - WOLF_GROUND - 1.6);   // its paws on the road, whatever its size
    leg(-4.2, 0, 4.2, 1.3, true); leg(10.4, 0.5, 2.2, 0, true);                                                    // each foreleg steps with the hind leg of the other side
    ctx.save(); ctx.rotate(-WOLF_PITCH);
    ctx.save(); ctx.translate(-10, -2);                                                                         // ... up and down one time, from side to side (seen as the tail shortening) another
    if (Math.sin(Math.floor((t + 11) / 19) * 12.9898 + look.beat) > 0) ctx.rotate(wag * 0.34); else ctx.scale(1 - Math.abs(wag) * 0.45, 1);
    ctx.translate(10, 2);
    blob(W.tail, coat); blob(W.tip, look.paleTip ? pale : rim); blob(W.tail, null, rim, 0.8);
    ctx.restore();
    blob(W.body, coat); blob(W.back, dark); blob(W.belly, pale); edged(W.body, 1, 10, rim, 0.85);                // (open at the rump, where the tail grows out of it)
    for (const [x, y] of [[6, -6.4], [-0.4, -6.2]]) bend([x, y], [x - 1.4, y - 0.4], [x - 2.4, y + 0.9], rim, 0.3);   // a couple of locks lying back
    if (look.scar) { trace([[-3.4, -2.6], [0.6, 0.2]], rim, 0.6); trace([[-3.2, -0.1], [0.2, -2.4]], rim, 0.6); }
    ctx.restore();
    leg(-7.4, 0.5, 4.2, 1.3); leg(7, 0, 2.2, 0);
    ctx.translate(10, -4.8 - 12 * WOLF_PITCH); ctx.scale(WOLF_HEAD / WOLF_NARROW, WOLF_HEAD);                   // the head, on the neck (drawn as it looks turned, so not narrowed with the body)
    blob(W.farEar, dark, rim, 0.65); blob(W.farHeart, "#8a6d68");
    blob(W.head, coat); blob(W.crown, dark); edged(W.head, 0, 8, rim, 0.85);                                    // (open at the back, where it joins the neck)
    if (phase % 9 < 0.35) { bend([2.8, -2.4], [4.6, -1.6], [6.4, -2.4], rim, 0.7); bend([7.6, -3.4], [8.6, -2.8], [9.6, -3.3], rim, 0.6); }   // a blink
    else {
      blob(W.eye, look.eye, rim, 0.5); blob(W.farEye, look.eye, rim, 0.45); ctx.fillStyle = "#141414";
      for (const [x, y, w] of [[4.9, -2.5, 0.72], [8.8, -3.4, 0.52]]) { ctx.beginPath(); ctx.ellipse(x, y, w, w * 1.1, 0, 0, 6.2832); ctx.fill(); }
    }
    blob([[7, 2.2], [9.2, 2.2 + open * 0.6], [11.4, 2.2 + open], [11, 3.8 + open], [7.2, 4.2]], coat, rim, 0.6);   // the jaw drops when it pants
    if (open > 0.7) blob([[8.4, 3 + open * 0.3], [10.4, 2.8 + open], [10.4, 5.2 + open], [9, 5.4 + open], [8.6, 4.2 + open * 0.6]], "#d9767a", "#8e3b40", 0.4);   // its tongue hanging out
    blob(W.snout, coat); blob(W.chin, pale); edged(W.snout, 0, 5, rim, 0.7);
    piece([[11.8, 2.5], [12.4, 3.9], [12.9, 2.2]], TOOTH, rim, 0.35); piece([[10, 2.9], [10.8, 5], [11.6, 2.7]], TOOTH, rim, 0.35);   // fangs, one each side of the muzzle's tip, the far one mostly behind it
    blob(W.nose, "#1c1b1a");
    const ear = look.torn ? W.tornEar : W.ear;
    blob(ear, coat); edged(ear, 0, ear.length - 2, rim, 0.65); blob(W.earHeart, "#b9968c");
    ctx.restore();
  },

  // A dusky cave bat, turned to the side it is heading: its far wing, ear and eye are the smaller and darker. Each wing is an arm (shoulder, elbow,
  // wrist) with a thumb and four long fingers, its skin stretched between them and down to the ankle, scalloped from tip to tip
  bat(phase, still, e) {
    const look = lookOf(e, batLook), B = BAT, [fur, lit, shaded, rim, skin, farSkin] = look.coat, reach = Math.abs(Math.sin(phase * 1.6)), f = Math.sin(phase * 1.6) * BAT_BEAT, span = 1 - Math.max(0, -Math.sin(phase * 1.6)) * BAT_FOLD;   // f: the wings' beat, highest at the top. span: how wide they are spread. reach: the tips pull in at the top and bottom of it
    const wing = (side, width, tone, torn) => {
      const at = (x, y) => [side * x * width * span, y], toward = (a, b, to, pull) => [(a[0] + b[0]) / 2 * (1 - pull) + to[0] * pull, (a[1] + b[1]) / 2 * (1 - pull) + to[1] * pull];
      const shoulder = at(2.4, -3.2), upper = at(4.4, -5.2 - f), elbow = at(6.6, -4.4 - f * 1.8), fore = at(8, -7.6 - f * 2.8), wrist = at(10.4, -8.8 - f * 3.8);
      const edge = [at(19.6 - reach * 5, -6.4 - f * 9), at(18.2 - reach * 3, 0.6 - f * 6.4), at(14.2, 4.4 - f * 3.8), at(9.2, 5.8 - f * 1.8), at(2.4, 8.4)];   // the four finger tips, then the ankle
      const web = new Path2D();
      web.moveTo(...shoulder); web.quadraticCurveTo(...upper, ...elbow); web.quadraticCurveTo(...fore, ...wrist); web.quadraticCurveTo(...at(15, -10.4 - f * 6.6), ...edge[0]);
      for (let i = 1; i < edge.length; i++) {
        const from = i < 4 ? wrist : elbow;                                                                       // each scallop sags toward the joint its skin hangs from
        if (torn && i === 2) { web.lineTo(...toward(edge[1], edge[2], from, 0.55)); web.lineTo(...edge[2]); }   // a tear in the trailing edge
        else web.quadraticCurveTo(...toward(edge[i - 1], edge[i], from, 0.3), ...edge[i]);
      }
      web.closePath(); ctx.fillStyle = tone; ctx.fill(web);
      piece([wrist, edge[1], toward(edge[1], edge[2], wrist, 0.2), edge[2]], "rgba(255,255,255,0.06)");            // one panel catches the light, and the skin by the body lies in its shade
      piece([shoulder, elbow, edge[3], toward(edge[3], edge[4], elbow, 0.25), edge[4]], "rgba(20,10,30,0.16)");
      ctx.strokeStyle = rim; ctx.lineWidth = 0.8 * EDGE; ctx.lineJoin = "round"; ctx.stroke(web);
      for (const tip of edge.slice(1, 4)) bend(wrist, [(wrist[0] + tip[0]) / 2 + side * 0.5, (wrist[1] + tip[1]) / 2 - 0.7], tip, rim, 0.42);   // the fingers
      bend(shoulder, upper, elbow, rim, 1.5); bend(elbow, fore, wrist, rim, 1.2); bend(shoulder, upper, elbow, fur, 0.8); bend(elbow, fore, wrist, fur, 0.55);   // the arm, furred
      bend(wrist, [wrist[0] + side * 0.2, wrist[1] - 1.2], [wrist[0] + side, wrist[1] - 1.8], rim, 0.45);         // its thumb
    };
    ctx.save(); ctx.scale(BAT_SIZE, BAT_SIZE);
    wing(1, BAT_FAR_WING, farSkin); wing(-1, BAT_NEAR_WING, skin, look.torn);
    blob(B.tailWeb, farSkin, rim, 0.6);                                                                         // the skin between its legs
    for (const side of [-1, 1]) { trace([[side * 1.5, 6.8], [side * 2.3, 8.6]], shaded, 1); for (const toe of [-0.6, 0, 0.6]) trace([[side * 2.3, 8.6], [side * 2.3 + toe, 9.7]], rim, 0.3); }
    blob(B.body, fur); within(B.body, () => { blob(B.bodyShade, shaded); blob(B.chest, lit); }); blob(B.body, null, rim, 0.9);
    for (const [x, y, out] of B.tufts) { const tuft = [[x, y - 0.7], [x + out * 1.3, y + 0.5], [x, y + 0.7]]; piece(tuft, out < 0 ? fur : shaded); trace(tuft, rim, 0.45 * EDGE); }   // fur standing off its sides, growing out of it with no line between
    for (const [x, y] of B.locks) trace([[x, y], [x - 0.25, y + 1]], fur, 0.3);
    blob(B.farEar, shaded, rim, 0.7); blob(B.farHeart, "#8f6c78");
    blob(B.head, fur); within(B.head, () => { blob(B.headShade, shaded); blob(B.brow, lit); }); edged(B.head, 4, 11, rim, 0.9);   // (open underneath, where it sits on the body)
    const ear = look.nick ? B.nickedEar : B.ear;
    blob(ear, fur); edged(ear, 0, ear.length - 2, rim, 0.7); blob(B.earHeart, "#b08692");                      // (open at its root)
    blob(B.muzzle, lit); edged(B.muzzle, 0, 3, rim, 0.7); blob(B.nose, rim); bend(...B.mouth, rim, 0.35);       // (its snout stands out past the head, so that much of it is edged)
    for (const x of B.fangs) piece([[x - 0.35, -6], [x + 0.35, -6], [x + 0.05, -4.7]], TOOTH, rim, 0.3);       // fangs
    for (const [x, y, w] of B.eyes) {
      if (phase % 9 < 0.35) { bend([x - w, y], [x, y + w * 0.6], [x + w, y], rim, 0.4); continue; }               // a blink
      for (const [dx, dy, r, tone] of [[0, 0, 1, "#1b1220"], [0.1, 0.05, 0.5, "#c9453c"], [0.15, 0.05, 0.24, "#1b1220"], [-0.2, -0.25, 0.22, "#fff"]]) { ctx.fillStyle = tone; ctx.beginPath(); ctx.arc(x + dx, y + dy, w * r, 0, 6.2832); ctx.fill(); }   // a dark bead, a dull red iris, a glint
      bend([x - w * 1.2, y - w * 0.9], [x, y - w * 1.6], [x + w * 1.2, y - w * 0.8], rim, 0.3);
    }
    ctx.restore();
  },

  // An undead warrior, turned 45 degrees toward us as the goblin is: bare bones that rattle as it walks, a rag at its hips, a rusted helm, a battered round
  // shield on its near arm and a pitted weapon in its far hand. No two are quite alike (see skeletonLook).
  skeleton(phase, still, e) {
    const gait = still ? 0 : phase * SKELETON_GAIT, rattle = Math.sin(phase * 3) * 0.5, arm = still ? Math.sin(phase * 2) * 1.2 : Math.sin(gait) * 1.4;   // rattle: its joints jiggle
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, SKELETON_STRIDE, 1.8, e));
    const look = lookOf(e, skeletonLook), K = SKELETON, [bone, lit, shaded, rim] = look.bone, [cloth, clothLit] = look.cloth, clothRim = DRESS_EDGE.get(cloth);
    ctx.save(); ctx.translate(0, SKELETON_GROUND * (1 - SKELETON_SIZE)); ctx.scale(SKELETON_SIZE, SKELETON_SIZE);   // its feet on the road, whatever its size
    for (const [x, hip, lead, deep] of [[3.2, 2.4, 0.5, -0.7], [-1.4, -2, 0, 0.7]]) {                                  // leg bones: the far one first, standing a little higher on the screen than the near one (deep)
      ctx.save(); ctx.translate(0, deep);
      const [d, up] = step(lead), fx = x + d, tone = deep < 0 ? shaded : bone;
      bones([[hip, 6.6], [(hip + fx) / 2 + 1 - up * 0.8, 10.4 + up * 0.4], [fx, 14.4 + up]], 1.5, tone, rim);   // the knee leads a lifted foot
      piece([[fx - 1.3, 13.9 + up], [fx + 0.6, 13.7 + up], [fx + 3.1, 15.3 + up], [fx + 2.7, 16.2 + up], [fx - 1.5, 16.1 + up]], tone, rim, 0.5);
      ctx.restore();
    }
    ctx.save(); ctx.translate(0, 7 - Math.sin(gait) ** 2 * 0.7);                                                // the body rises over each planted foot and sinks between steps, ...
    if (!still) ctx.rotate(0.03 + Math.sin(gait) * 0.02); ctx.translate(0, -7);                                   // ... leaning into its walk
    const hx = 10.6, hy = 1.4 + arm + rattle;                                                                   // the far arm and its weapon
    bones([[5.4, -4.8], [8.2, -1.4 + arm * 0.3], [hx, hy]], 1.3, shaded, rim);
    held(hx, hy, look.weapon[0], look.weapon[1]); circle0(ctx, hx, hy, 1.25, bone, rim, 0.45);
    trace(K.spine, rim, 2.5); trace(K.spine, shaded, 1.6); for (let y = -3.6; y < 4.6; y += 1.5) trace([[-0.2, y], [1.5, y - 0.1]], rim, 0.3);   // its spine, showing through the ribs
    blob(K.pelvis, bone, rim, 0.6); blob(K.pelvisHole, "rgba(34,28,22,0.55)");
    if (look.longRag) piece(K.longRag, cloth, clothRim, 0.5);
    piece(K.rag, cloth, clothRim, 0.5); piece(K.ragLit, clothLit); piece(K.belt, "#4a3424", "#2c1e14", 0.5);   // a rag of cloth under a belt
    blob(K.chest, "rgba(34,28,22,0.5)");                                                                        // the hollow of its chest, and the ribs round it
    for (let i = 0; i < 4; i++) {
      if (i === look.gap) continue;                                                                             // (one may be missing)
      const y = -3.8 + i * 2.1 + rattle * 0.3, rib = [[-4.4 + i * 0.35, y - 0.3], [1.6, y + 1.5], [5.2 - i * 0.4, y - 0.5]];
      bend(...rib, rim, 1.65); bend(...rib, bone, 0.95);
    }
    trace(K.sternum, rim, 1.9); trace(K.sternum, lit, 1.15); bones(K.collar, 1.2, bone, rim);
    if (look.tabard) { piece(K.tabard, cloth, clothRim, 0.6); piece(K.tabardLit, clothLit); blob(K.tear, "rgba(34,28,22,0.55)"); bend([-0.4, -0.9], [0.4, -0.5], [1, -1.1], bone, 0.7); }   // what is left of a tabard, a rib showing through the tear in it
    bones([[-4.6, -4.9], [-6.8, -0.8 + rattle], [-9, 3 + rattle]], 1.3, bone, rim);                              // the near arm, and its shield
    if (look.pauldron) { toned(K.pauldron, OLD_IRON, K.pauldronLit, K.pauldronShade, 0.6); blob([[-4.6, -6.4], [-3.4, -6.6], [-3.2, -5.6], [-4.4, -5.4]], RUST); }
    const [paint, paintLit] = look.paint;
    if (look.shield === "kite") {                                                                               // a kite shield, its paint faded, ...
      blob(K.kite, paint); within(K.kite, () => { piece(K.kiteStripe, "rgba(232,224,200,0.75)"); blob(K.shieldLit, paintLit); blob(K.shieldShade, "rgba(30,24,18,0.28)"); }); blob(K.kite, null, OLD_IRON[3], 1);
      trace([[-12.6, 1], [-11.4, 2.6]], OLD_IRON[3], 0.3); trace([[-8.6, 4.4], [-7.8, 5.8]], OLD_IRON[3], 0.3);
    } else if (look.shield) {                                                                                   // ... or a round one of planks
      toned(look.shield === "chipped" ? K.chipped : K.shield, PLANKS, K.shieldLit, K.shieldShade, 0.9); trace([[-12.2, -0.8], [-12, 8.2]], WOOD_EDGE, 0.35); trace([[-8.6, -1.4], [-8.4, 8]], WOOD_EDGE, 0.35);
      blob(K.boss, OLD_IRON[0], OLD_IRON[3], 0.5); for (const [x, y] of K.rivets) circle0(ctx, x, y, 0.45, OLD_IRON[1]);
    } else circle0(ctx, -9, 3 + rattle, 1.25, bone, rim, 0.45);
    if (look.scarf) { piece(K.scarf, paint, DRESS_EDGE.get(paint), 0.55); piece(K.scarfLit, paintLit); }      // a ragged scarf
    if (!look.jawless) {                                                                                        // its jaw hangs loose and chatters
      piece(K.jaw.map(([x, y]) => [x, y + 0.3 + rattle * 0.6]), shaded, rim, 0.5);
      for (const x of [1.6, 2.6, 3.6, 4.6]) trace([[x, -5.9 + rattle * 0.6], [x + 0.1, -5 + rattle * 0.6]], rim, 0.3);
    }
    blob(K.skull, bone); within(K.skull, () => { blob(K.skullShade, shaded); blob(K.skullLit, lit); }); blob(K.skull, null, rim, 0.75);
    blob(K.socket, "#211d18"); blob(K.farSocket, "#211d18"); piece(K.nose, "#211d18");
    circle0(ctx, 2.9, -11.2, 0.6, "#a9d95a"); circle0(ctx, 6.2, -11.4, 0.42, "#a9d95a"); addLight(ctx, 2.9, -11.2, 4, "green");   // a dull green glint deep in each socket
    trace([[0.9, -7.2], [5.3, -7.5]], rim, 0.4); for (const x of [1.6, 2.5, 3.4, 4.3]) trace([[x, -7.2], [x + 0.05, -6.4]], rim, 0.3);   // teeth
    if (!look.helm) trace([[0.4, -15.8], [1.2, -14.4], [0.6, -13.4], [1.6, -12.4]], rim, 0.35);                  // a cracked bare skull, or a rusted helm
    else {
      toned(K.helm, OLD_IRON, K.helmLit, K.helmShade, 0.7); for (const blot of K.rust) blob(blot, RUST);
      if (look.helm === "nasal") piece(K.nasal, OLD_IRON[0], OLD_IRON[3], 0.5);
      if (look.helm === "kettle") { blob(K.brim, OLD_IRON[0], OLD_IRON[3], 0.6); bend([-4.6, -11.4], [2.6, -13.4], [9, -12.2], OLD_IRON[1], 0.5); }
      else { trace(K.band, OLD_IRON[3], 1.1); trace(K.band, OLD_IRON[1], 0.4); }
    }
    ctx.restore(); ctx.restore();
  },

  // A goblin shaman, turned 45 degrees toward us as the goblin is: an old goblin in a ragged robe, a bone mask over its eyes and feathers in its headband,
  // chanting as it walks with a charm-hung staff in its far hand and a rattle or a smoking bundle of herbs in its near one. No two are quite alike (see shamanLook).
  shaman(phase, still, e) {
    const gait = still ? 0 : phase * SHAMAN_GAIT, chant = Math.sin(phase * 1.2), shake = Math.sin(phase * 4) * 0.5;   // chant: its staff rises and falls as it chants. shake: its near hand
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, SHAMAN_STRIDE, 1.5, e));
    const look = lookOf(e, shamanLook), G = GOBLIN, H = SHAMAN, [skin, lit, shaded, rim] = look.skin, [cloth, clothLit] = look.cloth, clothRim = DRESS_EDGE.get(cloth), [bone, boneLit, boneShade, boneRim] = BONES[0];
    for (const [x, lead, deep] of [[3.4, 0.5, -0.8], [-1.8, 0, 0.8]]) {                                               // its feet, in the goblins' curled shoes, under the hem of the robe: the far one first
      const [d, up] = step(lead), fx = x + d, fy = 14.7 + up + deep;
      piece([[fx - 1.4, fy - 4], [fx + 0.8, fy - 4], [fx + 0.6, fy - 1.1], [fx - 1.6, fy - 1.1]], shaded, rim);
      blob(G.shoe.map(([a, b]) => [fx + a, fy + b]), HIDE, HIDE_EDGE, 0.5);
    }
    ctx.save(); ctx.translate(0, 9 - Math.sin(gait) ** 2 * 0.7);                                                // the body rises over each planted foot and sinks between steps, ...
    if (!still) ctx.rotate(0.03 + Math.sin(gait) * 0.015); ctx.translate(0, -9);                                  // ... leaning into its walk
    piece(G.ear, skin, rim, 0.7); piece(G.fold, lit); trace(G.crease, shaded, 0.4);                              // ears, behind the head, a tooth hung from the near one
    if (look.earring) { trace([[-6.5, -16.2], [-6.7, -14.6]], HIDE_EDGE, 0.3); piece([[-7.2, -14.7], [-6.2, -14.6], [-6.6, -12.6]], TOOTH, "#8c8672", 0.3); }
    piece(G.farEar, skin, rim, 0.7); piece(G.farFold, lit); trace(G.farCrease, shaded, 0.4);
    const sx = 11.8, top = -15 - chant * 1.2, hx = 11, hy = 1.2 - chant * 0.5;                                  // the staff, held upright in its far hand, and what crowns it
    piece([[sx - 0.75, 14.2], [sx + 0.75, 14.2], [sx + 0.55, top], [sx - 0.55, top]], WOOD, WOOD_EDGE, 0.5); trace([[sx - 0.2, 13], [sx - 0.15, top + 1]], WOOD_LIT, 0.3);
    for (const y of [6.4, -4.2]) trace([[sx - 0.8, y], [sx + 0.7, y + 0.5]], WOOD_EDGE, 0.4);
    ctx.save(); ctx.translate(sx, top); look.staff(bone, boneLit, boneRim, look.feathers, phase); ctx.restore();
    const glow = 0.5 + 0.5 * Math.sin(phase * 1.2);                                                             // a faint green glow about it, swelling as it chants, ...
    circle0(ctx, sx, top - 2.6, 6 + glow, `rgba(150,220,90,${0.07 + glow * 0.06})`); circle0(ctx, sx, top - 2.6, 3.4 + glow * 0.5, `rgba(170,230,110,${0.12 + glow * 0.08})`);
    for (let i = 0; i < 3; i++) {                                                                              // ... and motes of it drifting up and fading
      const u = (phase * 0.2 + i / 3) % 1;
      circle0(ctx, sx + Math.sin(u * 6.3 + i * 2.1) * 2.4, top - 3 - u * 9, 0.5 - u * 0.2, `rgba(196,238,128,${Math.sin(u * Math.PI) * 0.75})`);
    }
    addLight(ctx, sx, top - 2.6, 8, "green");
    const farArm = limb([[4.4, -2.6], [6.6, 0.2], [8.6, 1.2], [hx, hy]], [2.1, 1.9, 1.6, 1.2]);
    blob(farArm, cloth); blob(farArm, "rgba(20,14,10,0.18)"); edged(farArm, 0, 7, clothRim, 0.6);               // its far sleeve, in shade
    blob([[hx - 1.2, hy - 1.5], [hx + 1, hy - 1.7], [hx + 1.9, hy - 0.4], [hx + 1.5, hy + 1.2], [hx, hy + 1.7], [hx - 1.4, hy + 0.9]], skin, rim, 0.5);
    piece(H.robe, cloth, clothRim, 0.7); within(H.robe, () => { blob(H.robeShade, "rgba(20,14,10,0.2)"); blob(H.robeLit, clothLit); });   // a ragged robe, frayed at the hem, ...
    trace(H.opening, clothRim, 0.45); for (let i = 0; i < 4; i++) trace([[2.2 + i * 0.35, -1.6 + i * 3], [3.3 + i * 0.35, -1.2 + i * 3]], clothRim, 0.35);   // ... sewn up its front
    if (look.trim) within(H.robe, () => { trace(H.trim, look.trim, 1); trace(H.trim.map(([x, y]) => [x, y - 1.3]), look.trim, 0.35); });   // a dyed band above the hem
    if (look.patch) { piece([[-4.6, 5.4], [-2.4, 5], [-2.2, 7.6], [-4.4, 8]], "#7f6a4c", clothRim, 0.4); trace([[-4.2, 5.9], [-3.4, 5.7]], "#d9cfae", 0.3); trace([[-3.4, 7.4], [-2.6, 7.2]], "#d9cfae", 0.3); }
    trace(H.rope, "#3e2c1c", 1.5); trace(H.rope, "#a58a5c", 0.8);                                               // a rope belt, and a pouch or a gourd flask on it
    if (look.flask) { toned(H.flask, GOURD, H.flaskLit, null, 0.45); piece(H.stopper, WOOD, WOOD_EDGE, 0.3); }
    else { blob(H.pouch, SACK[0], SACK[3], 0.45); trace([[3.6, 5.6], [5.4, 5.4]], SACK[3], 0.4); }
    if (look.mantle) {                                                                                         // a mantle of fur over its shoulders
      toned(H.mantle, FUR, H.mantleLit, null, 0.6);
      for (const [x, y] of H.mantleTufts) trace([[x, y], [x - 0.4, y + 1.3]], FUR[3], 0.35);
    }
    bend([-3.4, -4.6], [1.4, -1], [5.4, -3.8], HIDE_EDGE, 0.4);                                                 // a string of teeth, of beads or of small bones
    for (const [i, [x, y]] of H.teeth.slice(0, look.strung).entries()) look.string(x, y, bone, boneRim, look.feathers[i % look.feathers.length][2][0]);
    const nearArm = limb([[-4.8, -2.8], [-6.6, 0.2], [-8.6, 2.6], [-10.6, 4 + shake]], [2.1, 1.9, 1.6, 1.2]);
    blob(nearArm, cloth); edged(nearArm, 7, 14, clothRim, 0.6);                                                 // its near sleeve, and what it shakes as it chants
    held(-10.8, 4.2 + shake, -2 + shake * 0.2, () => look.charm(phase));
    blob(H.nearHand.map(([x, y]) => [x, y + shake]), skin, rim, 0.5);
    blob(G.head, skin); blob(G.jaw, shaded); edged(G.head, 12, 25, rim, 0.7);                                   // the goblin's head, its mouth working under the mask
    bend([0.4, -5.6], [4.4, -3.8 - Math.max(0, chant) * 0.5], [9, -5.4], rim, 0.85); piece(G.fang, TOOTH, "#8c8672", 0.4); piece(G.farFang, TOOTH, "#8c8672", 0.4);
    if (look.beard) { piece(H.beard, "#d8d4c4", "#8c8672", 0.4); for (const x of [3.9, 4.8, 5.6]) trace([[x, -3.6], [x + 0.1, -1.4]], "#a8a494", 0.25); }   // a wisp of white beard
    for (const [x, lean, dye] of look.feathers) {                                                              // feathers standing in its headband
      const [plume, plumeLit] = dye, quill = [[x, -13.4], [x - 0.4 + lean * 0.5, -18.6], [x - 0.6 + lean, -23.4]];
      piece([[x - 0.6, -13.4], [x - 1.9 + lean * 0.5, -18.4], [x - 0.6 + lean, -23.6], [x + 1 + lean * 0.6, -18.8], [x + 0.6, -13.4]], plume, DRESS_EDGE.get(plume), 0.4);
      trace(quill, plumeLit, 0.4); for (const t of [0.35, 0.6]) trace([[x - 1.5 + lean * t, -13.4 - 10 * t], [x - 0.5 + lean * t, -13.9 - 10 * t]], DRESS_EDGE.get(plume), 0.25);
    }
    blob(H.mask, bone); within(H.mask, () => { blob(H.maskShade, boneShade); blob(H.maskLit, boneLit); }); blob(H.mask, null, boneRim, 0.6);   // a bone mask over its eyes and nose
    if (look.mask === "horned") for (const horn of H.horns) piece(horn, boneShade, boneRim, 0.45);
    if (look.mask === "toothed") for (const x of [2.6, 4.4, 6.2]) piece([[x - 0.6, -7.8 + (x - 2.6) * 0.1], [x + 0.6, -7.6 + (x - 2.6) * 0.1], [x + 0.1, -5.9 + (x - 2.6) * 0.1]], boneLit, boneRim, 0.3);
    if (look.mask === "painted") { const [paint] = look.feathers[0][2]; for (const stripe of H.stripes) trace(stripe, paint, 0.7); }
    blob(G.eye, "#211d18"); blob(G.farEye, "#211d18"); piece(H.slit, "#211d18");
    if (phase % 9 >= 0.35) { circle0(ctx, 4.3, -10, 0.62, "#b6d86a"); circle0(ctx, 9.1, -10, 0.45, "#b6d86a"); }  // its eyes, deep in the mask (it blinks)
    trace(H.crack, boneRim, 0.3);
    piece(H.band, HIDE, HIDE_EDGE, 0.5); for (const x of [-2.4, 1, 4.6, 7.8]) circle0(ctx, x, -13.4 + Math.abs(x - 2.6) * 0.09, 0.4, TOOTH);   // a hide headband sewn with beads
    ctx.restore();
  },

  // A stone golem, turned 45 degrees toward us as the others are: split and chipped boulders for a body, slab legs with a block for each knee, great stone
  // fists, a fire banked inside it that shows at its eyes, its mouth, its heart and along its cracks, and moss and weeds grown on it while it stood idle.
  // No two are quite alike (see golemLook).
  golem(phase, still, e) {
    const gait = still ? 0 : phase * GOLEM_GAIT, arm = still ? 0 : Math.sin(gait) * 2.2, pulse = 0.5 + 0.5 * Math.sin(phase * 2);
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, GOLEM_STRIDE, 1.5, e));
    const look = lookOf(e, golemLook), S = GOLEM, tones = look.stone, [base, lit, shade, rim] = tones, far = [shade, base, rim, rim], [fire, heart] = look.fire;
    const ember = `rgba(${fire},${0.55 + pulse * 0.45})`, moved = (pts, dx, dy = 0) => pts.map(([x, y]) => [x + dx, y + dy]);
    const crack = (pts, w) => { trace(pts, rim, w + 0.9); trace(pts, ember, w); };                                // a crack with the fire showing through it
    const leg = (x, [d, up], deep, stone) => {                                                                   // a slab leg: thigh and shin in one, a block for the knee, a foot turned as the body is
      const at = (pts) => moved(pts, x + d, up + deep);
      rock(at(S.leg), stone, at(S.legLit), at(S.legShade)); rock(at(S.knee), stone, at(S.kneeLit), at(S.kneeShade));
      rock(at(S.foot), stone, at(S.footLit), at(S.footShade)); for (const toe of S.toes) trace(at(toe), stone[3], 0.45);
    };
    ctx.save(); ctx.translate(0, GOLEM_GROUND * (1 - GOLEM_SIZE)); ctx.scale(GOLEM_SIZE, GOLEM_SIZE);                 // its feet on the road, whatever its size
    rock(moved(S.farFist, -arm * 0.8), far, null, moved(S.farFistShade, -arm * 0.8)); for (const line of S.farFingers) trace(moved(line, -arm * 0.8), rim, 0.45);   // its far arm, behind the body
    rock(moved(S.farArm, -arm * 0.4), far);
    if (look.crystals) for (const shard of S.crystals) { piece(shard, QUARTZ[0], QUARTZ[2], 0.45); piece([shard[0], shard[1], [(shard[0][0] + shard[2][0]) / 2, shard[0][1]]], QUARTZ[1]); }   // quartz grown out of its far shoulder
    rock(S.farShoulder, far, S.farShoulderLit);
    leg(6.5, step(0.5), -0.8, far); leg(-4.5, step(0), 0.6, tones);                                               // the far leg first
    crack(moved([[-1.4, 14.2], [0.2, 15.4]], -4.5 + step(0)[0], step(0)[1] + 0.6), 0.5);
    ctx.save(); ctx.translate(0, 12 - Math.sin(gait) ** 2 * 0.8); if (!still) ctx.rotate(Math.sin(gait) * 0.025); ctx.translate(0, -12);   // it rocks from foot to foot as it lumbers
    rock(S.belly, tones, S.bellyLit, S.bellyShade);                                                              // a boulder for its belly, a greater one for its chest, split into facets, ...
    rock(S.chest, tones, S.chestLit, S.chestShade);
    if (look.strata) for (const seam of S.strata) trace(seam, shade, 0.5);                                       // (some are of bedded stone, its seams showing)
    for (const facet of S.facets) trace(facet, rim, 0.45);
    for (const chip of S.chips) piece(chip, shade, rim, 0.45);                                                  // ... chipped and pitted, ...
    for (const [x, y, bright] of S.pits) circle0(ctx, x, y, 0.4, bright ? lit : rim);
    for (const line of look.cracks) crack(line, 0.7);                                                           // ... and cracked, the fire at its heart showing through
    if (look.runes) for (const rune of S.runes) trace(rune, rim, 0.55);
    circle0(ctx, 4, -1, 6.4 + pulse * 1.6, `rgba(${fire},${0.1 + pulse * 0.1})`); circle0(ctx, 4, -1, 4.4 + pulse * 0.8, `rgba(${fire},${0.16 + pulse * 0.14})`);   // its heart, a soft glow breathing about it
    circle0(ctx, 4, -1, 3.3, rim); circle0(ctx, 4, -1, 2.8, ember); circle0(ctx, 4, -1, 1.5, `rgba(${heart},${0.7 + pulse * 0.3})`);
    addLight(ctx, 4, -1, 12 + pulse * 3, "flame");
    const head = S.heads[look.head];
    rock(S.collar, far); rock(S.jaw, tones, null, S.jawShade);                                                   // its head: a block on a collar of stone, a slab of a jaw, ...
    rock(head.pts, tones, head.lit, S.headShade); trace(S.cheek, rim, 0.45);
    trace(S.mouth, rim, 1.3); trace(S.mouth, ember, 0.45);                                                      // ... the fire showing between its jaws, ...
    piece(S.brow, shade, rim, 0.6); trace([S.brow[0], S.brow[1], S.brow[2], S.brow[3]], base, 0.4);              // ... and two coals for eyes, deep under a heavy brow
    for (const [i, [x, w]] of [[4, 1.5], [9.3, 1.1]].entries()) {                                                // (one may have gone out)
      circle0(ctx, x, -15.5, w + 0.45, rim); if (i === look.deadEye) continue;
      circle0(ctx, x, -15.5, w, ember); circle0(ctx, x, -15.5, w * 0.45, `rgba(${heart},0.9)`); addLight(ctx, x, -15.5, 4, "flame");
    }
    rock(moved(S.nearArm, arm * 0.4), tones, null, moved(S.nearArmShade, arm * 0.4));                             // its near arm: shoulder, arm and a fist like a boulder
    if (look.band) {                                                                                           // an old iron band on the arm, a few links of broken chain swinging from some
      const band = moved(S.band, arm * 0.4); piece(band, OLD_IRON[0], OLD_IRON[3], 0.5); trace([band[0], band[1]], OLD_IRON[1], 0.4); for (const x of [-17, -14.6, -12.4]) circle0(ctx, x + arm * 0.4, 2.4, 0.4, OLD_IRON[3]);
      if (look.band === "chain") for (let i = 0; i < 3; i++) { const cx = -18 + arm * (0.4 - i * 0.22), cy = 4.4 + i * 1.9; blob([[cx - 0.75, cy], [cx, cy - 1.2], [cx + 0.75, cy], [cx, cy + 1.2]], null, OLD_IRON[3], 0.9); blob([[cx - 0.75, cy], [cx, cy - 1.2], [cx + 0.75, cy], [cx, cy + 1.2]], null, OLD_IRON[0], 0.4); }
    }
    rock(look.chipped ? S.chippedShoulder : S.shoulder, tones, S.shoulderLit, S.shoulderShade); trace(S.shoulderFacet, rim, 0.45);
    rock(moved(S.thumb, arm), far); rock(moved(S.fist, arm), tones, moved(S.fistLit, arm), moved(S.fistShade, arm));
    for (const finger of S.fingers) rock(moved(finger, arm), tones, moved([finger[0], finger[1], [finger[1][0], finger[1][1] + 1.2], [finger[0][0], finger[0][1] + 1.2]], arm));
    crack(moved([[-19.6, 9.4], [-17.6, 10.8], [-18, 13]], arm), 0.5);
    if (look.lichen) for (const patch of S.lichen) { blob(patch, "rgba(214,206,136,0.8)"); circle0(ctx, patch[1][0], patch[1][1] + 1, 0.45, "rgba(226,150,74,0.85)"); }   // lichen, ...
    const [moss, mossLit, mossRim] = look.mossy;
    for (const [patch, strands] of S.moss.slice(0, look.moss)) {                                                 // ... moss on its upper faces, hanging in strands, ...
      blob(patch, moss, mossRim, 0.4); blob(patch.map(([x, y]) => [x * 0.5 + patch[1][0] * 0.5, y * 0.5 + patch[1][1] * 0.5 - 0.2]), mossLit);
      for (const [x, y, l] of strands) trace([[x, y], [x + 0.3, y + l]], mossRim, 0.45);
    }
    if (look.ivy) {                                                                                            // ... ivy creeping down its chest, ...
      bend(S.ivy[0], S.ivy[1], S.ivy[2], MOSS[2], 0.5); bend(S.ivy[2], S.ivy[3], S.ivy[4], MOSS[2], 0.5);
      for (const [x, y, side] of S.ivyLeaves) blob([[x, y], [x + side * 1.1, y - 1.3], [x + side * 2.3, y - 0.5], [x + side * 1.5, y + 0.9]], MOSS[1], MOSS[2], 0.3);
    }
    if (look.growth) look.growth(phase);                                                                       // ... and whatever has rooted on its near shoulder
    ctx.restore(); ctx.restore();
  },

  // A brute of an orc, turned 45 degrees toward us as the goblin is: a barrel chest under a studded strap, a spiked iron pauldron on its near shoulder,
  // bare clawed feet or straw sandals, a heavy underbitten jaw with tusks, and a great weapon in its far hand. No two are quite alike (see orcLook).
  orc(phase, still, e) {
    const gait = still ? 0 : phase * ORC_GAIT, arm = still ? Math.sin(phase * 2) * 1.2 : Math.sin(gait) * 1.6;
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, ORC_STRIDE, 2.2, e));
    const look = lookOf(e, orcLook), O = ORC, [skin, lit, shaded, rim] = look.skin, [cloth, clothLit] = look.cloth, clothRim = DRESS_EDGE.get(cloth);
    const digit = (pts, tone, claw) => { blob(pts, tone); edged(pts, 1, pts.length - 1, rim, 0.4); piece(claw, HIDE_EDGE); };   // a clawed finger or toe, its outline left open where it grows out of the hand or foot
    for (const [x, hip, lead, deep] of [[5.4, 3.8, 0.5, -1], [-3, -4.2, 0, 1]]) {                                  // legs, on bare feet or in straw sandals: the far one first, standing a little higher on the screen than the near one (deep)
      ctx.save(); ctx.translate(0, deep);
      const [d, up] = step(lead), fx = x + d, knee = d * 0.5 - up * 0.9;             // the knee leads a lifted foot
      const leg = limb([[hip, 8.4], [hip - 0.3 + knee, 13.8 + up * 0.4], [fx - 0.3, 19 + up]], [3, 2.9, 2.2]);
      blob(leg, shaded); edged(leg, 0, 2, rim, 0.7); edged(leg, 3, 5, rim, 0.7);                                // a thick rounded leg: no line across its top, under the cloth, nor across the ankle
      const place = ([a, b]) => [fx + a, 19.4 + up + b], foot = O.foot.map(place);
      if (look.sandals) { blob(O.sandal.map(place), STRAW[0], STRAW[2], 0.5); for (const [wx, wy] of O.weave.map(place)) trace([[wx, wy], [wx + 0.3, wy + 0.7]], STRAW[2], 0.3); }   // a straw sandal: its sole under the foot ...
      blob(foot, shaded); edged(foot, 1, 8, rim, 0.6);                                                          // a broad foot with three clawed toes, in the leg's own tone and with no line across the ankle
      for (const [tx, ty] of O.toes.map(place)) digit([[tx - 0.9, ty + 0.7], [tx - 1, ty - 0.9], [tx + 0.7, ty - 1.1], [tx + 1.6, ty], [tx + 0.7, ty + 0.9]], shaded, [[tx + 1.1, ty - 0.55], [tx + 2.5, ty + 0.3], [tx + 1.1, ty + 0.6]]);
      if (look.sandals) for (const tie of O.ties) { bend(...tie.map(place), STRAW[2], 1.2); bend(...tie.map(place), STRAW[1], 0.6); }   // ... and its plaited ties over the foot and round the ankle
      ctx.restore();
    }
    ctx.save(); ctx.translate(0, 12 - Math.sin(gait) ** 2 * 1);                                                 // the body rises over each planted foot and sinks between steps, ...
    if (!still) ctx.rotate(0.03 + Math.sin(gait) * 0.022); ctx.translate(0, -12);                                 // ... leaning into its walk and rolling from the hips
    piece(look.notch ? O.notched : O.ear, skin, rim, 0.7); trace(O.crease, shaded, 0.45);                        // its near ear, behind the head
    if (look.ring) { ctx.beginPath(); ctx.ellipse(-6.4, -15.6, 1, 1.4, 0, 0, 6.2832); ctx.strokeStyle = "#b89a4a"; ctx.lineWidth = 0.5; ctx.stroke(); }
    const hx = 15.6, hy = 3 + arm;                                                                              // the far arm and its weapon, reaching out from behind the chest
    const farArm = limb([[7, -6], [10.6, -2 + arm * 0.2], [13.2, 1.4 + arm * 0.6], [hx, hy]], [3.3, 2.9, 2.4, 2]);
    blob(farArm, shaded); edged(farArm, 0, 7, rim, 0.7);
    held(hx, hy, look.weapon[0], () => {                                                                         // its hand round the haft, palm toward us and in the arm's own tone: ...
      blob(O.palm, shaded); edged(O.palm, 2, 6, rim, 0.6);                                                       // ... the palm behind the haft, with no line across the wrist, ...
      look.weapon[1]();
      for (const [x, from, to] of O.grip) {                                                                      // ... and three fingers closed over the front of it, clawed
        const tip = Math.sign(to - from);
        blob([[x - 0.85, from], [x + 0.85, from], [x + 0.9, to - tip * 0.6], [x, to + tip * 0.2], [x - 0.9, to - tip * 0.6]], shaded, rim, 0.4);
        piece([[x - 0.5, to - tip * 0.3], [x + 0.5, to - tip * 0.3], [x - 0.1, to + tip * 1.1]], HIDE_EDGE);
      }
    });
    blob(O.torso, skin); within(O.torso, () => { blob(O.torsoShade, shaded); blob(O.torsoLit, lit); }); blob(O.torso, null, rim, 0.8);   // a barrel chest
    bend([-3.4, -3.6], [0.4, -1.8], [4.6, -3.4], shaded, 0.5); bend([1, 4.4], [3.4, 6.2], [6.2, 4.8], shaded, 0.5);   // the fold under its chest, and its belly
    if (look.chest === "jerkin") within(O.torso, () => { piece(O.jerkin, cloth, clothRim, 0.7); piece(O.farJerkin, cloth, clothRim, 0.7); piece(O.jerkinLit, clothLit); for (let i = 0; i < 5; i++) trace([[1.2 - i * 0.1, -3 + i * 2.6], [0.2 - i * 0.1, -2.6 + i * 2.6]], clothRim, 0.4); });   // an open jerkin of the same cloth as at its hips, stitched down its edge
    piece(O.flap, cloth, clothRim, 0.6); piece(O.flapLit, clothLit); for (const fold of O.folds) bend(...fold, clothRim, 0.35);   // a ragged cloth wrapped round its hips, ...
    if (look.strips) for (const x of [-5.4, -2.4, 0.8, 4, 7]) { piece([[x - 1.3, 11], [x + 1.3, 11], [x + 1.1, 15.4], [x, 16.4], [x - 1.1, 15.2]], HIDE, HIDE_EDGE, 0.45); circle0(ctx, x, 14.4, 0.45, IRON_LIT); }   // ... some with leather strips over it
    if (look.chest === "cross") piece(O.crossStrap, HIDE, HIDE_EDGE, 0.5);
    if (look.chest !== "jerkin") { piece(O.strap, HIDE, HIDE_EDGE, 0.5); for (const [x, y] of O.studs) blob([[x - 0.7, y - 0.6], [x + 0.6, y - 0.7], [x + 0.7, y + 0.6], [x - 0.6, y + 0.7]], IRON_LIT, IRON_EDGE, 0.3); }
    if (look.chest === "cross") { ctx.beginPath(); ctx.arc(...O.ring, 1.7, 0, 6.2832); ctx.strokeStyle = IRON_EDGE; ctx.lineWidth = 1.3; ctx.stroke(); ctx.strokeStyle = IRON_LIT; ctx.lineWidth = 0.6; ctx.stroke(); }
    piece(O.beltEnd, BELT[0], BELT[2], 0.45); piece(O.belt, BELT[0], BELT[2], 0.55); trace(O.belt.slice(0, 5).map(([x, y]) => [x, y + 0.7]), BELT[1], 0.4);   // a belt curving round its belly, its loose end hanging, ...
    for (const [x, y] of O.beltHoles) circle0(ctx, x, y, 0.3, BELT[2]);
    blob(O.buckle, null, IRON_EDGE, 1.5); blob(O.buckle, null, IRON_LIT, 0.7); trace([[3.6, 11.3], [6.5, 11]], IRON_EDGE, 0.5);                 // ... through a worn iron buckle
    if (look.skull) { bend([-2.6, -8.6], [3, -3.6], [8.4, -7.4], HIDE_EDGE, 0.45); blob(O.skull, TOOTH, "#8c8672", 0.45); for (const x of [2.4, 4]) circle0(ctx, x, -4.9, 0.5, "#3a342a"); trace([[2.8, -3.4], [3.6, -3.4]], "#8c8672", 0.3); }   // a small skull on a cord
    blob(O.nearArm, skin); edged(O.nearArm, 7, 14, rim, 0.7);                                                   // the near arm, hanging (no line across the inner side of the shoulder)
    bend([-11.4, -1], [-12.6, 1.6], [-12.4, 4], shaded, 0.45);
    blob(O.nearHand, skin); edged(O.nearHand, 2, 6, rim, 0.6);                                                  // the near hand, hanging open: no line across the wrist
    for (const [x, y] of O.fingers) digit([[x + 0.85, y - 0.6], [x - 0.85, y - 0.6], [x - 0.9, y + 1.1], [x, y + 2], [x + 0.9, y + 1.1]], skin, [[x - 0.55, y + 1.5], [x + 0.55, y + 1.5], [x, y + 3]]);
    toned(O.bracer, [IRON, IRON_LIT, "#868c8a", IRON_EDGE], O.bracerLit, O.bracerShade, 0.5); for (const [x, y] of O.rivets) circle0(ctx, x, y, 0.35, IRON_EDGE);   // an iron cuff bent round its wrist, riveted, over the top of the hand
    if (look.shoulder === "iron") {                                                                             // a spiked pauldron, ...
      for (const spike of O.spikes) piece(spike, IRON_LIT, IRON_EDGE, 0.4);
      blob(O.pauldron, IRON); within(O.pauldron, () => { blob(O.pauldronShade, "#868c8a"); blob(O.pauldronLit, IRON_LIT); }); blob(O.pauldron, null, IRON_EDGE, 0.7);
      bend([-11.6, -5], [-7, -6.4], [-3.4, -7.4], IRON_EDGE, 0.4); for (const [x, y] of [[-10.2, -5.6], [-7, -6.6], [-4.4, -7.5]]) circle0(ctx, x, y - 0.9, 0.42, IRON_EDGE);
    } else if (look.shoulder === "fur") {                                                                       // ... or a shaggy fur mantle
      for (const tuft of O.tufts) piece(tuft, FUR[2], FUR[3], 0.4);
      toned(O.pauldron, FUR, O.pauldronLit, O.pauldronShade, 0.7); for (const [x, y] of [[-10.6, -7.4], [-8.2, -9], [-5.6, -8.6], [-8.6, -6], [-5.4, -6.2]]) trace([[x, y], [x - 0.5, y + 1.3]], FUR[3], 0.35);
    }
    blob(O.head, skin); blob(O.jaw, shaded); blob(O.headLit, lit); edged(O.head, 12, 25, rim, 0.8);             // head: a low brow over small eyes, a flat nose, and a jaw that juts past the lip (no line where it sits on the shoulders)
    if (look.top === "knot") { blob(O.bun, look.hair[0], look.hair[1], 0.4); piece(O.tail, look.hair[0], look.hair[1], 0.4); trace([[0.2, -24.2], [3.2, -24.4]], "#8a5a3a", 0.6); }
    else if (look.top === "strip") { piece(O.strip, look.hair[0], look.hair[1], 0.4); for (const [x, y] of [[6.4, -22], [3.8, -22.6], [1.2, -22.8], [-1.6, -21.8]]) trace([[x, y], [x - 0.5, y - 2.6]], look.hair[1], 0.3); }
    else if (look.top === "crest") for (const [x, y] of [[-1.8, -21.6], [1.2, -22.8], [4.4, -22.6], [7.2, -21.4]]) piece([[x - 1, y], [x + 1, y + 0.1], [x + 0.2, y - 2.4], [x - 1.4, y - 4.2], [x - 0.9, y - 2]], look.hair[0], look.hair[1], 0.3);
    if (look.scar) { trace([[0.6, -19.4], [2.6, -12.2]], rim, 0.45); for (const y of [-17.8, -15.2, -13.4]) trace([[0.5 + (y + 19.4) * 0.28, y + 0.3], [1.6 + (y + 19.4) * 0.28, y - 0.2]], rim, 0.3); }
    piece(O.brow, rim); piece(O.farBrow, rim);
    if (phase % 9 < 0.35) { bend([1.6, -15.6], [3.8, -14.8], [6.2, -15.6], rim, 0.7); bend([8.5, -15.7], [9.5, -15.1], [10.5, -15.7], rim, 0.6); }   // a blink
    else {
      blob(O.eye, TOOTH); circle0(ctx, 4.2, -15.7, 1.1, "#b8402c"); circle0(ctx, 4.4, -15.7, 0.5, "#2a0f0c"); circle0(ctx, 3.8, -16.3, 0.28, "#fff"); blob(O.eye, null, rim, 0.5);
      blob(O.farEye, TOOTH); circle0(ctx, 9.6, -15.8, 0.75, "#b8402c"); circle0(ctx, 9.8, -15.8, 0.36, "#2a0f0c"); blob(O.farEye, null, rim, 0.45);
    }
    piece(O.farTusk, TOOTH, "#8c8672", 0.45);                                                                // the far tusk, behind the nose
    blob(O.nose, skin); edged(O.nose, 1, 5, rim, 0.5);                                                          // the nose, open at the top where it runs up between the eyes
    bend([8.9, -12.3], [9.6, -11.8], [10.3, -12.3], rim, 0.4); bend([8, -14.6], [9.2, -14], [10.2, -12.8], lit, 0.45);
    bend([0.4, -10.6], [5, -8.6], [10.2, -10.4], rim, 0.9);                                                   // its mouth, and the near tusk standing up out of the lower jaw
    piece(look.chipped ? O.chippedTusk : O.tusk, TOOTH, "#8c8672", 0.45);
    bend([3.4, -7.6], [5.4, -7], [7.6, -7.8], shaded, 0.4);
    ctx.restore();
  },

  // A troll, turned 45 degrees toward us as the others are. It walks upright but stooped: a great warty body on short legs, its pale belly heaving,
  // shoulders humped as high as its head with thin hair left on them, arms long enough for its knuckles to swing by its knees, the bald, craggy face of an
  // old man, and a club the size of a tree dragging on the ground behind it. No two are quite alike (see trollLook).
  troll(phase, still, e) {
    const gait = still ? 0 : phase * TROLL_GAIT, arm = still ? Math.sin(phase * 1.2) * 0.8 : Math.sin(gait) * 2.6, heave = Math.sin(phase * 0.6), sway = Math.sin(phase * 0.9);
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, TROLL_STRIDE, 2.4, e));
    const look = lookOf(e, trollLook), T = TROLL, [skin, lit, shaded, rim, pale] = look.skin, [hair, hairRim] = look.hair, [first, second] = look.heads;
    const hump = (pts) => (second ? pts.map(([x, y, ...rest]) => [x, y < -12 ? -12 + (y + 12) * (x > 0 ? 0.2 : 0.5) : y, ...rest]) : pts);   // with two heads to carry, its shoulders are humped lower, and lowest behind the small one
    const torso = hump(T.torso);
    ctx.save(); ctx.translate(0, TROLL_GROUND * (1 - TROLL_SIZE)); ctx.scale(TROLL_SIZE, TROLL_SIZE);                 // its feet on the road, whatever its size
    const digit = (pts, tone) => { blob(pts, tone); edged(pts, 1, pts.length - 1, rim, 0.4); };                // a finger or toe, its outline left open where it grows out of the hand or foot, ...
    const nail = (pts) => piece(pts, TOOTH, "#8c8672", 0.3);                                                    // ... and its nail
    const finger = (x, y, l, tone) => { digit([[x + 0.9, y], [x - 0.9, y], [x - 0.85, y + l - 0.8], [x, y + l], [x + 0.85, y + l - 0.8]], tone); nail([[x - 0.55, y + l - 1.1], [x + 0.55, y + l - 1.1], [x, y + l + 0.3]]); };
    for (const [x, hip, lead, deep, tone] of [[8, 6, 0.5, -1.2, shaded], [-5, -5.4, 0, 1.2, skin]]) {            // short thick legs on broad feet: the far one first
      const [d, up] = step(lead), fx = x + d, fy = 32 + up + deep, knee = d * 0.5 - up * 0.9, ky = 22 + up * 0.4, foot = T.foot.map(([a, b]) => [fx + a, fy + b]);
      blob([[hip - 4.6, 13], [hip + 4.6, 13], [hip + 5 + knee, ky], [fx + 3.6, fy - 3.6], [fx + 3.2, fy], [fx - 3.4, fy], [fx - 3.8, fy - 3.6], [hip - 5.2 + knee, ky + 0.4]], tone, rim, 0.8);
      bend([hip - 1.4 + knee, ky + 0.8], [hip + 1.2 + knee, ky + 1.8], [hip + 3.6 + knee, ky + 0.6], tone === skin ? shaded : rim, 0.45);   // the fold of the knee
      blob(foot, tone); edged(foot, 1, 8, rim, 0.7);                                                            // (no line across the ankle)
      for (const [a, b] of T.toes) { const tx = fx + a, ty = fy + b; digit([[tx - 1.2, ty + 0.9], [tx - 1.4, ty - 1.3], [tx + 1, ty - 1.6], [tx + 2.3, ty], [tx + 1, ty + 1.3]], tone); nail([[tx + 1.5, ty - 0.8], [tx + 3, ty + 0.3], [tx + 1.5, ty + 0.9]]); }
    }
    ctx.save(); ctx.translate(0, 16 - Math.sin(gait) ** 2 * 1.2);                                               // the body rises over each planted foot and sinks between steps, ...
    if (!still) ctx.rotate(0.03 + Math.sin(gait) * 0.025); ctx.translate(0, -16);                                 // ... rolling from side to side
    const fy = 22.6 - arm, farArm = limb([[11, -10], [16, 2 - arm * 0.2], [18.6, 12 - arm * 0.5], [19, fy - 1.4]], [4.4, 4, 3.4, 2.9]);   // the far arm, hanging before it
    blob(farArm, shaded); edged(farArm, 0, 7, rim, 0.8);
    const farHand = T.farHand.map(([x, y]) => [19 + x, fy + y]);
    blob(farHand, shaded); edged(farHand, 1, 3, rim, 0.7); edged(farHand, 4, 5, rim, 0.7);                      // its hand, hanging open (no line across the wrist, nor where the fingers leave the palm)
    for (const dx of [2.2, 0.3, -1.6]) finger(19 + dx, fy + 0.8, 4.4 - Math.abs(dx - 0.3) * 0.4, shaded);
    blob(torso, skin);                                                                                        // the body, ...
    within(torso, () => { blob(T.torsoShade, shaded); blob(T.torsoLit, lit); blob(T.belly.map(([x, y]) => [x, y + (y - 9) * heave * 0.035]), pale); });   // ... its pale belly heaving, ...
    blob(torso, null, rim, 0.9);
    bend([4, 12.8], [5.8, 14], [7.8, 13], shaded, 0.55); for (const fold of T.sags) bend(...fold, shaded, 0.5);   // ... its navel, the sag of its chest and a fold at its side, ...
    for (const [x, y, w] of T.warts.slice(0, look.warts)) { circle0(ctx, x, y, w, shaded); circle0(ctx, x - w * 0.25, y - w * 0.25, w * 0.5, lit); }   // ... and its warts
    look.skirt(look.cloth);                                                                                     // what it wears at its hips, on a rope
    bend(...T.rope, "#3e2c1c", 2.2); bend(...T.rope, "#a58a5c", 1.2);
    for (let t = 0.06; t < 0.96; t += 0.06) { const [x, y] = along(T.rope, t); trace([[x - 0.3, y - 0.6], [x + 0.3, y + 0.6]], "#3e2c1c", 0.3); }   // the twist of the rope
    if (look.trophy) look.trophy();
    for (const [x, y, l, lean] of hump(look.hairs)) bend([x, y], [x + lean * 0.3, y - l * 0.6], [x + lean + sway * 0.3, y - l], hair, 0.55);   // the thin hair left on its shoulders and back
    const nx = -18 + arm * 0.5, nearArm = limb([[-11, -8], [-15.6, 2], [-17.6, 11], [nx, 20.4]], [4.8, 4.4, 3.7, 3.1]), hand = T.hand.map(([x, y]) => [x + arm * 0.5, y]);
    held(nx, 21.6, 2.7 + Math.sin(gait * 2) * 0.03, () => { ctx.scale(0.85, -0.85); look.club(); });             // its club, dragged behind it by the near hand (flipped, to keep its lit side up)
    blob(nearArm, skin); edged(nearArm, 7, 14, rim, 0.8); bend([-15, -4], [-17.4, 1], [-17.4, 6], shaded, 0.5);   // the near arm (no line across the inner side of the shoulder)
    if (look.shackle) { piece([[nx - 3.6, 13], [nx + 3.4, 13.6], [nx + 3.2, 16.6], [nx - 3.6, 16]], OLD_IRON[0], OLD_IRON[3], 0.5); trace([[nx - 3.4, 13.8], [nx + 3.2, 14.4]], OLD_IRON[1], 0.4); }
    blob(hand, skin); edged(hand, 2, 3, rim, 0.7); edged(hand, 4, 5, rim, 0.7); for (const dx of [2, -0.2, -2.4]) finger(nx + dx, 21.6, 4.8 - Math.abs(dx + 0.2) * 0.3, skin);   // its fist, closed over the club
    const head = (face, x, y, tilt, at, size) => {                                                                    // a head, sunk between its shoulders and thrust forward, nodding as it breathes:
      ctx.save(); ctx.translate(x + 14, y + 2 + Math.sin(phase * 0.6 + at) * 0.5); ctx.rotate(tilt); ctx.scale(size, size); ctx.translate(-14, -2);   // (tilted and sized about its neck)
      const mood = T.moods[face.mood];
      for (const [x, y, l] of T.fringe) { bend([x, y], [x - 1.4, y + l * 0.5], [x - 0.4 + sway * 0.3, y + l], hairRim, 1.3); bend([x, y], [x - 1.4, y + l * 0.5], [x - 0.4 + sway * 0.3, y + l], hair, 0.7); }   // lank hair off the back of a bald skull
      blob(T.head, skin); within(T.head, () => { blob(T.jaw, shaded); blob(T.headLit, lit); blob(T.socket, shaded); });   // the face of a craggy old man: a bald dome, a heavy brow, a great jaw
      edged(T.head, 0, 12, rim, 0.9);                                                                             // (no line where the head runs back into the neck)
      const ear = face.torn ? T.tornEar : T.ear;
      blob(ear, skin); edged(ear, 0, ear.length - 2, rim, 0.6); bend(...T.earFold, shaded, 0.5);                  // a small round ear, open where it grows out of the side of the head
      if (face.earBone) blob([[6.6, -3.6], [7.6, -4.6], [8.4, -3.8], [11.4, -2.2], [12.6, -2.2], [12.2, -1], [11, -1.2], [8, -2.8]], TOOTH, "#8c8672", 0.35);
      for (const fold of T.folds) bend(...fold, shaded, 0.45);                                                    // the lines of its forehead and cheek, the bag under its eye
      if (face.beard) for (const [x, y, l, lean, w] of T.beard) {                                                 // a straggling beard: locks of hair, each open where it grows out of the jaw
        const lock = limb([[x, y], [x + lean * 0.4, y + l * 0.55], [x + lean + sway * 0.5, y + l]], [w, w * 0.75, 0.15]);
        blob(lock, hair); edged(lock, 0, 4, hairRim, 0.35);
      }
      if (face.scar) { trace([[12.6, -14.6], [14.6, -5]], rim, 0.5); for (const y of [-12.4, -9.6]) trace([[12.4 + (y + 14.6) * 0.2, y + 0.4], [13.8 + (y + 14.6) * 0.2, y - 0.3]], rim, 0.35); }
      if (face.tuft) for (const [hx, hy, l, lean] of T.tuft) bend([hx, hy], [hx + lean * 0.3, hy - l * 0.6], [hx + lean + sway * 0.3, hy - l], hair, 0.6);   // a tuft of hair left on its crown
      for (const brow of mood.brows) piece(brow, hair, hairRim, 0.4);                                             // small tired eyes under bushy brows, drawn down in a scowl
      if ((phase + at * 3) % 9 < 0.35) { bend([15.2, -7.6], [17, -6.9], [19, -7.6], rim, 0.7); bend([22, -7.7], [23.2, -7.1], [24.5, -7.7], rim, 0.6); }   // a blink
      else {
        blob(T.eye, "#ece6d2"); circle0(ctx, 17.4, -7.6, 0.95, "#5c4426"); circle0(ctx, 17.5, -7.6, 0.42, "#1e140a"); blob(T.eye, null, rim, 0.5);
        blob(T.farEye, "#ece6d2"); circle0(ctx, 23.5, -7.7, 0.7, "#5c4426"); circle0(ctx, 23.6, -7.7, 0.3, "#1e140a"); blob(T.farEye, null, rim, 0.45);
      }
      if (mood.lids) for (const lid of T.lids) { piece(lid, shaded); trace([lid[0], lid[lid.length - 1]], rim, 0.5); }   // heavy lids, on the dull one
      if (mood.mouth) {                                                                                         // a wide mouth of flat, gappy teeth (shut tight in a scowl, hanging open on the dull one) over a heavy lower lip, ...
        blob(mood.mouth, "#4a2c26");
        within(mood.mouth, () => { for (const tx of T.teeth.slice(0, face.teeth + 1)) piece([[tx - 1, mood.gum], [tx - 0.9, mood.gum - 1.9], [tx + 0.9, mood.gum - 1.8], [tx + 1, mood.gum]], TOOTH, "#8c8672", 0.35); });
        blob(mood.mouth, null, rim, 0.6);
      } else bend(...mood.frown, rim, 0.8);
      bend(...mood.lip, lit, 0.7); trace([[19.9, 7.2], [20, 8]], shaded, 0.4);
      const nose = T.noses[face.nose];
      blob(nose.pts, skin); blob(nose.shade, shaded); edged(nose.pts, 1, nose.pts.length - 1, rim, 0.6); bend(...nose.lit, lit, 0.6);   // ... and a great nose, open at the top where it runs up between the eyes
      circle0(ctx, nose.wart[0], nose.wart[1], 0.7, shaded);
      if (face.ring) { ctx.beginPath(); ctx.arc(nose.tip[0], nose.tip[1], 1.4, 0.3, 3); ctx.strokeStyle = "#8a6e2e"; ctx.lineWidth = 1; ctx.stroke(); ctx.strokeStyle = "#c9a64e"; ctx.lineWidth = 0.5; ctx.stroke(); }
      ctx.restore();
    };
    if (second) { head(second, 0.6, -8.4, 0.18, 2.6, 0.76); head(first, -14.4, -4.6, -0.16, 1, 1); } else head(first, -5, -6, 0, 1, 1);   // one in five has two: a small one on the far shoulder, drawn first, and the great one leaning away to make room
    ctx.restore(); ctx.restore();
  },

  // A wolf spider carrying her brood, and one of her half-grown young
  spider(phase, still, e) { drawSpider(phase, still, e, false); },
  spiderling(phase, still, e) { drawSpider(phase, still, e, true); },

  // A goblin thief making off with its loot, turned 45 degrees toward us as the goblin is: hooded and masked, in dark clothes, a full sack over its
  // near shoulder and a dagger in its far hand. It runs leaning into it, the sack bouncing on its back. No two are quite alike (see thiefLook).
  thief(phase, still, e) {
    const gait = still ? 0 : phase * THIEF_GAIT, arm = still ? Math.sin(phase * 2) * 1.6 : Math.sin(gait) * 2, bounce = still ? 0 : Math.sin(gait * 2) * 0.7;
    const step = (lead) => (still ? [0, 0] : footfall(gait, lead, THIEF_STRIDE, 2.4, e));
    const look = lookOf(e, thiefLook), G = GOBLIN, T = THIEF, [skin, lit, shaded, rim] = look.skin, [garb, garbLit, garbShade] = look.garb, garbRim = DRESS_EDGE.get(garb), [dye, dyeLit] = look.dye, dyeRim = DRESS_EDGE.get(dye);
    ctx.save(); ctx.translate(0, GOBLIN_GROUND * (1 - THIEF_SIZE)); ctx.scale(THIEF_SIZE, THIEF_SIZE);          // its soles on the road, whatever its size
    for (const [x, hip, lead, deep] of [[3.4, 2.3, 0.5, -0.8], [-1.8, -2.5, 0, 0.8]]) {                            // legs in dark hose and soft shoes: the far one first, standing a little higher on the screen than the near one (deep)
      ctx.save(); ctx.translate(0, deep);
      const [d, up] = step(lead), fx = x + d, knee = d * 0.5 - up * 0.9, leg = limb([[hip, 7.4], [hip + knee, 11 + up * 0.4], [fx - 0.4, 14.4 + up]], [1.8, 1.6, 1.2]);
      blob(leg, garbShade); edged(leg, 0, 2, garbRim, 0.6); edged(leg, 3, 5, garbRim, 0.6);
      blob(G.shoe.map(([a, b]) => [fx + a, 14.7 + up + b]), HIDE, HIDE_EDGE, 0.5);
      ctx.restore();
    }
    ctx.save(); ctx.translate(0, 9 - Math.sin(gait) ** 2 * 0.9);                                                // the body rises over each planted foot and sinks between steps, ...
    ctx.rotate(still ? 0.03 : 0.11 + Math.sin(gait) * 0.02); ctx.translate(0, -9);                              // ... and leans hard into its run
    ctx.save(); ctx.translate(0, bounce);                                                                       // the sack on its back, heavy with loot, ...
    toned(T.sack, SACK, T.sackLit, T.sackShade, 0.7); for (const fold of T.sackFolds) bend(...fold, SACK[3], 0.35);
    if (look.patch) { piece(T.patch, SACK[2], SACK[3], 0.4); for (const [x, y] of T.stitches) trace([[x, y], [x + 0.7, y - 0.3]], SACK[1], 0.3); }
    look.loot(phase);                                                                                           // ... some of it showing
    piece(T.sackNeck, SACK[0], SACK[3], 0.5); trace([[-7.6, -5.2], [-5.4, -4.2]], HIDE_EDGE, 0.7);
    ctx.restore();
    piece(look.notch ? G.notched : G.ear, skin, rim, 0.7); piece(G.fold, lit); trace(G.crease, shaded, 0.4);    // ears, behind the head
    piece(G.farEar, skin, rim, 0.7); piece(G.farFold, lit); trace(G.farCrease, shaded, 0.4);
    if (look.ring) { ctx.beginPath(); ctx.ellipse(13.8, -11.2, 0.9, 1.2, 0, 0, 6.2832); ctx.strokeStyle = GOLD[0]; ctx.lineWidth = 0.45; ctx.stroke(); }
    const hx = 10.4, hy = 1 + arm, farArm = limb([[4, -2.4], [5.8, 0.5 + arm * 0.2], [7.8, 2.6 + arm * 0.6], [hx, hy]], [1.8, 1.6, 1.3, 1.1]);   // the far arm, its dagger held low
    blob(farArm, garbShade); edged(farArm, 0, 7, garbRim, 0.6);
    held(hx, hy, ...GOBLIN_WEAPONS[0]);
    blob([[hx - 1.3, hy - 1.6], [hx + 0.9, hy - 1.8], [hx + 1.9, hy - 0.6], [hx + 1.6, hy + 1.1], [hx + 0.1, hy + 1.8], [hx - 1.5, hy + 1]], shaded, rim, 0.5);
    trace([[hx - 0.2, hy - 1.4], [hx - 0.5, hy + 1.4]], rim, 0.25); trace([[hx + 0.8, hy - 1.4], [hx + 0.5, hy + 1.4]], rim, 0.25);
    piece(T.hem, garbShade, garbRim, 0.5);                                                                      // a lean body in a dark tunic, ragged at the hem, ...
    blob(T.torso, garb); within(T.torso, () => { blob(T.torsoShade, garbShade); blob(T.torsoLit, garbLit); }); blob(T.torso, null, garbRim, 0.7);
    for (const end of T.sashEnds) { piece(end, dye, dyeRim, 0.45); const [x, y] = end[2]; for (const dx of [-0.5, 0, 0.5]) trace([[x + dx, y - 0.2], [x + dx * 1.5, y + 0.9]], dyeRim, 0.25); }   // ... a dyed sash wound round its waist, its fringed ends hanging from the knot, ...
    piece(T.sash, dye, dyeRim, 0.5); piece(T.sashLit, dyeLit); for (const fold of T.sashFolds) bend(...fold, dyeRim, 0.3); blob(T.sashKnot, dye, dyeRim, 0.45);
    ctx.save(); ctx.translate(still ? 0 : Math.sin(gait) * 0.5, 0);                                             // ... and a drawstring purse swinging from it
    for (const x of [3.5, 5.2]) trace([[x, 9.6], [x + 0.1, 8]], HIDE_EDGE, 0.35);
    toned(T.purse, SACK, T.purseLit, T.purseShade, 0.45); bend([3.3, 12.2], [3.8, 13.2], [4.8, 13.5], SACK[3], 0.3);
    piece(T.purseNeck, SACK[1], SACK[3], 0.4); bend([2.9, 10.5], [4.3, 11], [5.8, 10.4], HIDE_EDGE, 0.5);
    ctx.restore();
    piece(T.mantle, garb, garbRim, 0.6); piece(T.mantleLit, garbLit);                                           // the cape of its hood over its shoulders
    blob(T.nearArm, garb); edged(T.nearArm, 7, 14, garbRim, 0.6);                                               // the near arm, bent up to grip the neck of the sack
    blob(T.nearHand.map(([x, y]) => [x, y + bounce * 0.6]), skin, rim, 0.5);
    blob(G.head, skin); blob(G.jaw, shaded); blob(G.headLit, lit); edged(G.head, 12, 25, rim, 0.7);
    if (look.scar) { trace([[0, -8], [1.6, -5.6]], rim, 0.4); trace([[0.4, -6.6], [1.2, -7]], rim, 0.3); trace([[0.9, -5.9], [1.7, -6.3]], rim, 0.3); }
    if (look.mask === "band") blob(T.band, MASK[0], MASK[1], 0.5);                                               // a mask across its eyes, ...
    goblinFace(look, phase, look.mask === "kerchief");
    if (look.mask === "kerchief") {                                                                             // ... or a kerchief over its nose and mouth, knotted behind
      for (const tail of T.knot) piece(tail.map(([x, y], i) => [x - (i > 1 ? Math.sin(phase * 2.2 + x) * 0.5 : 0), y]), dye, dyeRim, 0.4);
      piece(T.corner, dye, dyeRim, 0.5); blob(T.kerchief, dye); within(T.kerchief, () => blob(T.kerchiefLit, dyeLit)); blob(T.kerchief, null, dyeRim, 0.55);
      for (const fold of T.kerchiefFolds) bend(...fold, dyeRim, 0.35);
    } else if (look.gold) piece(G.fang, GOLD[0], GOLD[2], 0.4);                                                 // (one or two show a gold tusk)
    const flap = still ? 0 : Math.sin(phase * 2.4) * 0.8;
    piece(T.tip.map(([x, y], i) => [x, y + (i === 2 || i === 3 ? flap : 0)]), garbShade, garbRim, 0.5);         // its hood, the point of it trailing behind
    blob(T.hood, garb); within(T.hood, () => { blob(T.hoodShade, garbShade); blob(T.hoodLit, garbLit); }); blob(T.hood, null, garbRim, 0.65);
    ctx.restore(); ctx.restore();
  },

  // A necromancer, turned 45 degrees toward us: a gaunt old man deep in a hooded robe, shuffling along behind a tall staff, his near hand
  // raised and beckoning to the dead (or holding a book or a string of bones). No two are quite alike (see necroLook).
  necromancer(phase, still, e) {
    const gait = still ? 0 : phase * NECRO_GAIT, breath = Math.sin(phase * 0.9), beckon = Math.sin(phase * 1.6);
    const look = lookOf(e, necroLook), N = NECRO, [skin, skinLit, skinShade, skinRim] = look.skin, [cloth, clothLit] = look.cloth, clothRim = DRESS_EDGE.get(cloth), [dye, dyeLit] = look.dye, dyeRim = DRESS_EDGE.get(dye);
    const finger = (pts) => { trace(pts, skinRim, 1.1); trace(pts, skin, 0.6); };
    ctx.save(); ctx.scale(NECRO_SIZE, NECRO_SIZE); ctx.translate(0, 15 / NECRO_SIZE - 15);
    for (const [x, lead, deep] of [[3.6, 0.5, -0.7], [-2.2, 0, 0.7]]) {                                           // the toes of his shoes, under the hem: the far one first
      const [d, up] = still ? [0, 0] : footfall(gait, lead, NECRO_STRIDE, 1.1, e);
      blob(N.shoe.map(([a, b]) => [x + d + a, 15.5 + up + deep + b]), HIDE, HIDE_EDGE, 0.5);
    }
    ctx.save(); ctx.translate(0, 12 - Math.sin(gait) ** 2 * 0.5); ctx.rotate(still ? 0 : 0.015 + Math.sin(gait) * 0.012); ctx.translate(0, -12);   // stooped, rising over each planted foot
    const sx = 12.2, top = -19.5, hx = 11.6, hy = -3.4;                                                         // the staff, planted ahead of him in his far hand, and what crowns it
    blob(N.staff, STAFF[0], STAFF[2], 0.5); trace(N.staffLit, STAFF[1], 0.3);                                    // a gnarled length of blackthorn, knotted and split
    for (const [x, y] of N.knots) { blob([[x - 0.7, y - 0.5], [x + 0.5, y - 0.7], [x + 0.8, y + 0.4], [x - 0.4, y + 0.7]], STAFF[0], STAFF[2], 0.35); circle0(ctx, x, y, 0.25, STAFF[2]); }
    trace(N.split, STAFF[2], 0.3);
    ctx.save(); ctx.translate(sx, top); look.staff(phase, BONES[look.bone]); ctx.restore();
    const farArm = limb([[4.6, -8.2], [7.4, -5.6], [9.6, -3.6], [hx, hy]], [2.6, 2.6, 2.2, 1.5]);
    blob(farArm, cloth); blob(farArm, NECRO_DUSK); blob(farArm, "rgba(14,10,18,0.2)"); edged(farArm, 0, 7, clothRim, 0.6);   // his far sleeve, in shade
    blob(N.farCuff, "#17141c"); blob(N.farHand, skinShade); edged(N.farHand, 1, 5, skinRim, 0.5);               // the dark mouth of the sleeve, and the hand out of it, its thin fingers round the staff
    for (const [i, y] of [-5, -4, -3, -2.1].entries()) finger([[hx + 0.1, y + 0.2], [hx + 1.3, y - 0.2], [hx + 1.8 - i * 0.1, y + 0.5]]);
    blob(N.under, cloth, clothRim, 0.6); blob(N.under, "rgba(14,10,18,0.62)");                                  // the hem of an older robe under it
    blob(N.robe, cloth); within(N.robe, () => {                                                                // a long robe, dusky and ragged at the hem, ...
      blob(N.robe, NECRO_DUSK); blob(N.robeShade, "rgba(14,10,18,0.26)"); weave();
      for (const fold of N.folds) trace(fold, clothRim, 0.4);
      trace(N.wrap, clothRim, 0.5);   // where it wraps over itself
      if (look.patch) { blob(N.patch, cloth); blob(N.patch, "rgba(14,10,18,0.22)", clothRim, 0.4); for (const [x, y] of N.patchStitches) trace([[x, y], [x + 0.7, y - 0.3]], "#b9af95", 0.25); }
      for (const [x, y, l] of N.tears) trace([[x, y], [x + 0.2, y - l]], "#17141c", 0.45);                         // rents in the hem
      if (look.mud) blob(N.mud, "rgba(86,66,44,0.5)");
    });
    blob(N.robe, null, clothRim, 0.7);
    if (look.stole) {                                                                                          // ... a stole in another dye hung down the front of it, banded and fringed, ...
      blob(N.stole, dye, dyeRim, 0.5); within(N.stole, () => { blob(N.stoleLit, dyeLit); for (const y of [4.4, 6.2]) trace([[1, y], [5.6, y + 0.5]], TOOTH, 0.45); });
      for (const x of [2.6, 3.4, 4.2, 5]) trace([[x, 10.2 + (x - 2.6) * 0.14], [x + 0.1, 11.5 + (x - 2.6) * 0.14]], dyeRim, 0.3);
    }
    trace(N.cord, "#2c1e14", 1.5); trace(N.cord, "#8a7650", 0.8); blob(N.knot, "#8a7650", "#2c1e14", 0.35);
    for (const [x, l] of [[-2.9, 3.4], [-1.9, 2.6]]) { trace([[x + 0.4, 1.9], [x, 1.5 + l]], "#2c1e14", 1.1); trace([[x + 0.4, 1.9], [x, 1.5 + l]], "#8a7650", 0.6); for (const d of [-0.4, 0, 0.4]) trace([[x, 1.5 + l], [x + d, 2.5 + l]], "#8a7650", 0.25); }   // ... and a knotted cord about his waist, with something hung from it
    hung(4.6, 1.8, 1.6, Math.sin(gait + 1) * 0.12, () => look.trinket(BONES[look.bone]));
    toned(N.cowl, [cloth, clothLit, cloth, clothRim], null, null, 0.6); within(N.cowl, () => { blob(N.cowl, NECRO_DUSK); weave(); for (const fold of N.cowlFolds) trace(fold, clothRim, 0.35); });   // the cowl over his shoulders, in heavy folds
    if (look.clasp) { circle0(ctx, 3.4, -7.2, 1.1, OLD_IRON[3]); circle0(ctx, 3.4, -7.2, 0.7, OLD_IRON[1]); }
    if (look.raven) {                                                                                          // a raven on his near shoulder, looking about
      const nod = Math.sin(phase * 0.7) > 0.6 ? 0.5 : 0;
      blob(N.raven, "#26262c", "#0e0e12", 0.5); blob(N.ravenWing, "#34343c"); trace([[-8.6, -8.6], [-9.4, -7.2]], "#0e0e12", 0.4);
      blob(N.ravenHead.map(([x, y]) => [x + nod, y + nod * 0.4]), "#26262c", "#0e0e12", 0.45); piece([[-4 + nod, -13.2 + nod * 0.4], [-2.2 + nod, -12.6 + nod * 0.4], [-4 + nod, -12.2 + nod * 0.4]], "#4a4a52", "#0e0e12", 0.3);
      circle0(ctx, -4.7 + nod, -13.3 + nod * 0.4, 0.3, "#d8d8dc");
    }
    const lift = look.hold ? 0 : beckon * 0.6, nx = -6.2, ny = 0.2 - lift;                                      // his near arm, bent forward at the elbow in a wide ragged sleeve, ...
    const sleeve = [[-3.4, -9], [-6.2, -8.2], [-8.8, -5.2], [-9.8, -1.4], [-9, 2.2 - lift * 0.4], [-7.4, 4.8 - lift * 0.6], [-5.6, 5.2 - lift], [nx + 0.7, ny + 3], [nx + 0.5, ny - 2.1], [-4.6, -3.6]];
    blob(sleeve, cloth); within(sleeve, () => { blob(sleeve, NECRO_DUSK); weave(); bend([-5.6, -6.6], [-8.4, -3], [-7.6, 1.6 - lift * 0.4], clothRim, 0.35); bend([-4.6, -5], [-7, -1.6], [-6.4, 3.4 - lift * 0.6], clothRim, 0.35); });
    edged(sleeve, 0, 8, clothRim, 0.6);
    blob([[nx + 0.3, ny - 2.2], [nx + 1.1, ny], [nx + 0.7, ny + 3], [nx - 0.5, ny + 4.6], [nx - 1.2, ny + 1], [nx - 0.8, ny - 1.4]], "#17141c");   // ... the dark mouth of the sleeve, frayed below, ...
    for (const dx of [0.4, 1.2, 2]) trace([[nx - dx, ny + 4.8 - dx * 0.1], [nx - dx - 0.1, ny + 6 - dx * 0.1]], clothRim, 0.35);
    const fist = (x, y) => {                                                                                   // a hand closed on something: the fingers wrap over it toward us
      const hand = [[x - 1.4, y - 1.1], [x + 0.5, y - 1.5], [x + 1.7, y - 0.7], [x + 1.8, y + 0.7], [x + 0.5, y + 1.5], [x - 1.4, y + 1.1]];
      blob(hand, skin); edged(hand, 0, 4, skinRim, 0.5);
      for (const dy of [-0.8, -0.1, 0.6]) finger([[x + 0.1, y + dy + 0.1], [x + 1.5, y + dy - 0.1], [x + 1.2, y + dy + 0.6]]);
      finger([[x - 0.6, y - 1.1], [x + 0.4, y - 1.9], [x + 1.3, y - 1.5]]);
    };
    if (look.hold) look.hold(nx, ny, phase, BONES[look.bone], dye, dyeRim, fist);                                // ... and what its hand holds,
    else {                                                                                                     // or a long bony hand held out palm up, its fingers curling back to beckon
      const palm = [[nx - 0.2, ny - 1.1], [nx + 1.6, ny - 1.5], [nx + 3, ny - 0.9], [nx + 3.2, ny + 0.6], [nx + 1.6, ny + 1.5], [nx - 0.2, ny + 1.2]];
      blob(palm, skin); edged(palm, 0, 4, skinRim, 0.5); trace([[nx + 1, ny - 0.6], [nx + 2.2, ny + 0.5]], skinShade, 0.3);
      for (let i = 0; i < 4; i++) { const curl = (1 + Math.sin(phase * 1.6 - i * 0.5)) * 0.5, y = ny - 0.9 + i * 0.5; finger([[nx + 2.8, y], [nx + 4.5, y - 0.3 - curl * 0.5], [nx + 5.3 - curl * 1.3, y - 1.7 - curl * 0.9]]); }
      finger([[nx + 1, ny - 1.3], [nx + 1.8, ny - 2.5], [nx + 2.9, ny - 2.4]]);                                   // the thumb
    }
    blob(N.hood, cloth); within(N.hood, () => { blob(N.hood, NECRO_DUSK); blob(N.hoodShade, "rgba(14,10,18,0.22)"); weave(); });   // the hood: a deep cowl drawn forward over his face, creased from its point, a few with a tail hanging down the back, ...
    if (look.peak) { blob(N.peak, cloth); within(N.peak, () => blob(N.peak, NECRO_DUSK)); edged(N.peak, 0, 4, clothRim, 0.6); }
    within(N.hood, () => { for (const fold of N.hoodFolds) trace(fold, clothRim, 0.35); });
    blob(N.hood, null, clothRim, 0.7);
    piece(N.mouth, "#17141c", clothRim, 1.5); piece(N.mouth, null, cloth, 0.9); piece(N.mouth, null, "rgba(26,20,34,0.3)", 0.9);   // its turned-back rim,                                                                                  // ... the dark inside it, and his face far back in there
    blob(N.face, skin); within(N.face, () => { blob(N.cheek, skinShade); blob(N.gloom, "rgba(14,10,18,0.3)"); });
    edged(N.face, 3, 15, skinRim, 0.5);
    for (const [x, y, l] of N.hair) trace([[x, y], [x - 0.3, y + l * 0.5], [x + 0.1, y + l]], "#c9c6b8", 0.3);       // thin grey hair at his temple
    blob(N.socket, skinShade); blob(N.farSocket, skinShade);                                                   // deep-set eyes under grey brows: he blinks slowly
    if (phase % 11 >= 0.4) {
      for (const [x, y, w] of [[5, -14.4, 0.62], [8, -14.3, 0.44]]) { ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.6, -0.1, 0, 6.2832); paint("#e9e6da"); circle0(ctx, x + w * 0.3, y, w * 0.55, "#2a2622"); circle0(ctx, x + w * 0.35, y - 0.05, w * 0.22, `rgba(${look.glint},${0.75 + breath * 0.2})`); }
      trace([[4.1, -14.6], [5, -15], [5.9, -14.6]], skinRim, 0.35); trace([[7.5, -14.6], [8, -14.8], [8.5, -14.5]], skinRim, 0.3);
    } else { trace([[4.2, -14.3], [5, -14.1], [5.8, -14.3]], skinRim, 0.35); trace([[7.6, -14.2], [8.4, -14.2]], skinRim, 0.3); }
    trace(N.browLine, "#c9c6b8", 0.75); trace(N.farBrowLine, "#c9c6b8", 0.6);
    blob(N.nose, skin); blob(N.noseShade, skinShade); edged(N.nose, 1, 4, skinRim, 0.4); trace(N.nostril, skinRim, 0.35);   // a long nose down the middle of his face, its far side in shade, ...
    trace(N.cheekLine, skinRim, 0.3); bend([5.8, -10.2], [6.9, -9.9 + Math.max(0, beckon) * 0.25], [8, -10.3], skinRim, 0.45);   // ... the line down from it, and a thin mouth muttering
    for (const line of N.wrinkles) trace(line, skinShade, 0.25);
    if (look.beard) { blob(N.beard, "#c9c6b8", "#77746a", 0.4); for (const x of [5.5, 6.4, 7.3]) trace([[x, -8.6], [x - 0.2, -5.4 + Math.abs(x - 6.4)]], "#9a978a", 0.25); }
    if (look.scar) trace([[3.2, -14.4], [3.8, -12.6], [3.4, -11.4]], skinRim, 0.3);
    ctx.restore(); ctx.restore();
  },

  // A wyvern, turned 45 degrees toward us as it flies: a two-legged dragon on great skin wings (the far one the smaller and darker), its long neck
  // carried ahead, hind legs tucked under it and a barbed tail trailing. Its parts run into one another with no line between. No two are quite alike (see wyvernLook).
  wyvern(phase, still, e) {
    const look = lookOf(e, wyvernLook), W = WYVERN, [hide, lit, shaded, rim, belly, skin, farSkin] = look.coat, [horn, hornLit, hornRim] = HORN;
    const turn = phase * WYVERN_BEAT, stroke = turn - 0.4 * Math.sin(turn), beat = Math.sin(stroke);                // the wings' beat: up slowly, down fast
    const [arm, hand, tips, skirt] = [0, 0.35, 0.8, 1.4].map((lag) => Math.sin(stroke - lag) * WYVERN_SWEEP);   // each part of the wing follows the one inside it: the arm leads, the hand and then the finger tips trail, and the skin's loose edge comes last
    const reach = Math.abs(tips) / WYVERN_SWEEP, fold = Math.max(0, Math.cos(stroke - 0.3)), span = 1 - fold * 0.4, tuck = 1 - fold * 0.08, sweep = Math.max(0, Math.cos(stroke + 0.1)) * 0.36 - 0.06;   // as they rise they fold: the whole wing drawn in toward the body (span) and the fingers in toward the wrist (tuck); full spread as they beat down. sweep: from the moment they start to fold they lunge forward into the wind, then spread and beat down and a little back
    const sway = Math.sin(stroke - 1.2), nod = Math.sin(stroke - 0.6) * 0.7, gape = Math.max(0, Math.sin(phase * 0.45)) ** 6 * 2;   // the tail and the head follow the body's heave; now and then it opens its jaws
    const spell = phase * 0.09 + look.beat + Math.sin(phase * 0.05 + look.beat) * 0.35, facing = (k) => Math.sin(k * 12.9898 + look.beat * 78.233);   // it holds its head one way for a few seconds (spells of uneven length), then
    const ease = Math.min(1, (spell % 1) / 0.25), turned = facing(Math.floor(spell) - 1) + (facing(Math.floor(spell)) - facing(Math.floor(spell) - 1)) * ease * ease * (3 - 2 * ease);   // turns it a little to face another: toward us (1) or away (-1)
    const nub = (pts, fill, edge, lw = 0.4) => { blob(pts, fill); edged(pts, 1, pts.length - 1, edge, lw); };    // something growing out of it: edged all round but its root (the side from the first point to the second)
    const claw = (x, y, dx, dy) => nub([[x - dy * 0.35, y + dx * 0.35], [x + dy * 0.35, y - dx * 0.35], [x + dx, y + dy]], TOOTH, "#8c8672", 0.3);
    const fin = (x, y, h, lean = 0) => nub([[x - 1.1, y + 0.6], [x + 1.1, y + 0.5], [x - 0.6 + lean, y - h]], horn, hornRim);   // one of the crest down its back
    const wing = (side, width, root, tone, torn) => {
      const at = (x, y) => [root[0] + side * x * width * span + x * sweep, root[1] + y - x * WYVERN_TILT], toward = (a, b, to, pull) => [(a[0] + b[0]) / 2 * (1 - pull) + to[0] * pull, (a[1] + b[1]) / 2 * (1 - pull) + to[1] * pull];
      const shoulder = at(0, 0), upper = at(4, -3 - arm), elbow = at(8.4, -3.4 - arm * 2.4), fore = at(10.4, -8.6 - hand * 4.4), wrist = at(14.4, -11.4 - hand * 6.4);
      const edge = [at((30 - reach * 8) * tuck, -8 - tips * 15), at((27 - reach * 5) * tuck, 3.4 - tips * 7 - skirt * 4), at(20 * tuck, 9.6 - skirt * 6), at(11.6, 10.4 - hand * 3.4), at(2.6, 8.6)];   // the three finger tips, the elbow's spur, then where the skin joins the flank
      const web = new Path2D();                                                                                  // left open from the flank back to the shoulder, where it joins the body
      web.moveTo(...shoulder); web.quadraticCurveTo(...upper, ...elbow); web.quadraticCurveTo(...fore, ...wrist); web.quadraticCurveTo(...at(22 * tuck, -13.6 - (hand + tips) * 5.5), ...edge[0]);
      for (let i = 1; i < edge.length; i++) {
        const from = i < 3 ? wrist : elbow;                                                                       // each scallop sags toward the joint its skin hangs from
        if (torn && i === 2) { web.lineTo(...toward(edge[1], edge[2], from, 0.5)); web.lineTo(...edge[2]); }      // a rent in the trailing edge
        else web.quadraticCurveTo(...toward(edge[i - 1], edge[i], from, 0.28), ...edge[i]);
      }
      ctx.fillStyle = tone; ctx.fill(web);
      piece([wrist, edge[1], toward(edge[1], edge[2], wrist, 0.2), edge[2]], "rgba(255,255,255,0.07)");            // one panel catches the light, and the skin by the body lies in its shade
      piece([shoulder, elbow, edge[3], toward(edge[3], edge[4], elbow, 0.25), edge[4]], "rgba(20,10,10,0.18)");
      ctx.strokeStyle = rim; ctx.lineWidth = 0.7; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke(web);
      for (const tip of edge.slice(0, 3)) { const mid = [(wrist[0] + tip[0]) / 2 + side * 0.8, (wrist[1] + tip[1]) / 2 - 1]; bend(wrist, mid, tip, rim, 1); bend(wrist, mid, tip, shaded, 0.5); }   // the fingers
      bend(elbow, [(elbow[0] + edge[3][0]) / 2 + side, (elbow[1] + edge[3][1]) / 2], edge[3], rim, 0.45);
      claw(wrist[0], wrist[1] - 0.6, side * 1.4, -2);                                                             // the claw at its wrist
      bend(shoulder, upper, elbow, rim, 3.4); bend(elbow, fore, wrist, rim, 2.7); bend(shoulder, upper, elbow, hide, 2.4); bend(elbow, fore, wrist, hide, 1.8);   // the arm, ...
      circle0(ctx, ...elbow, 1.2, hide); circle0(ctx, ...wrist, 0.9, hide); circle0(ctx, ...shoulder, 2.4, hide);   // ... running into the shoulder and through its joints with no line across
      bend(shoulder, [upper[0], upper[1] - 0.5], elbow, lit, 0.7);
    };
    ctx.save(); ctx.scale(WYVERN_SIZE, WYVERN_SIZE); ctx.translate(0, beat * 0.9); ctx.rotate(WYVERN_LEAN);   // it sinks as its wings rise and lifts as they beat down, and flies leaning forward, its body near level
    wing(1, WYVERN_FAR_WING, W.farShoulder, farSkin);
    const tailLine = [[-5, 0.9], [-9.6, 1.9], [-15.4, 4.4 + sway * 0.4], [-21.4, 4.4 + sway * 1.1], [-27.4, 0.6 + sway * 2]], tail = limb(tailLine, [3.4, 3.4, 2.5, 1.6, 0.8]), [tx, ty] = tailLine[4];
    for (const [i, t] of [0.22, 0.4, 0.58].entries()) { const [x, y] = along([[-8.6, -0.6], [-17, 3.4 + sway * 0.6], [-27.4, -0.2 + sway * 2]], t); fin(x, y, (1.9 - i * 0.4) * look.crest, -0.5); }
    blob(tail, hide); within(tail, () => {                                                                     // the tail, as thick as the rump where it leaves it, a low crest along it, tapering to a point
      blob([[-4, 2.4], [-10, 3.6], [-16, 6 + sway * 0.4], [-22, 5.6 + sway], [-28, 1.8 + sway * 2], [-28, 7 + sway * 2], [-4, 9]], shaded);
      if (look.banded) for (const t of [0.25, 0.45, 0.65, 0.82]) { const [x, y] = along([tailLine[1], [-17, 6.4 + sway * 0.6], tailLine[4]], t); trace([[x + 0.6, y - 3.4], [x - 0.6, y + 3.4]], rim, 0.9); }
    });
    edged(tail, 0, 3, rim, 0.7); edged(tail, 5, 8, rim, 0.7);
    held(tx, ty, Math.atan2(ty - tailLine[3][1], tx - tailLine[3][0]), () => { piece(W.tip, hide); trace(W.tip, rim, 0.45); trace([[0.4, 0], [5.6, 0]], shaded, 0.4); });
    const leg = (x, lead, tone) => {                                                                           // a hind leg, drawn up under it: one line from a heavy thigh through the knee and the hock to a foot of three curled toes and a hind one, each clawed
      const hang = Math.sin(stroke + lead * 2) * 0.6, fx = x + 2.2, fy = 13.6 + hang;
      const limbs = limb([[x - 0.6, 3.6], [x + 0.9, 7], [x + 1.5, 9.6], [x + 0.3, 11.8 + hang * 0.6], [fx, fy]], [3.7, 3.3, 2.2, 1.5, 1.2]);
      const toes = W.toes.map(([dx, dy, curl]) => limb([[fx, fy], [fx + dx * 0.55, fy + dy * 0.55 - curl * 0.3], [fx + dx, fy + dy]], [0.85, 0.7, 0.5]));
      for (const toe of toes) blob(toe, tone, rim, 0.6);
      blob(limbs, tone); within(limbs, () => blob(limbs.map(([a, b]) => [a - 1.7, b - 1.2]), "rgba(255,255,255,0.08)")); edged(limbs, 0, 3, rim, 0.65); edged(limbs, 5, 8, rim, 0.65);   // (open above, where it leaves the body, and below, at the foot)
      circle0(ctx, fx, fy, 1.25, tone);
      for (const [i, toe] of toes.entries()) { const [dx, dy] = W.toes[i]; blob(toe, tone); nub([[fx + dx - 0.5, fy + dy - 0.4], [fx + dx + 0.4, fy + dy + 0.4], [fx + dx + (dx > 0 ? 0.5 : -0.9), fy + dy + 1.7]], TOOTH, "#8c8672", 0.3); }
    };
    leg(6.2, 0.5, shaded);
    for (const [i, [x, y, h]] of W.spines.entries()) fin(x, y, h * look.crest, -0.4 + i * 0.1);
    blob(W.body, hide); within(W.body, () => {                                                                 // the body: scaled above, plated below
      blob(W.bodyShade, shaded); blob(W.bodyLit, lit); blob(W.belly, belly);
      for (const [x, y] of W.plates) bend([x - 1.4, y - 1.6], [x + 0.4, y - 0.2], [x - 0.6, y + 2.2], "rgba(60,40,20,0.35)", 0.4);
      for (const [x, y] of W.scales) bend([x - 0.9, y], [x, y + 0.9], [x + 0.9, y], rim, 0.3);
      if (look.banded) for (const [x, y] of W.bands) bend([x - 1, y - 2.6], [x + 0.6, y], [x - 0.6, y + 2.6], rim, 1);
    });
    edged(W.body, 0, 3, rim, 0.8); edged(W.body, 5, 9, rim, 0.8);                                               // (open where the tail and the neck leave it)
    leg(-0.6, 0, hide);
    const hx = nod * 0.6, hy = nod, neckLine = [[8.4, -3.2], [12.6, -7.4 + hy * 0.3], [14.6, -11.8 + hy * 0.7], [17 + hx, -15 + hy]], neck = limb(neckLine, [3.7, 3, 2.5, 2.3]);
    for (const [i, t] of [0.3, 0.55, 0.8].entries()) { const [x, y] = along([[6.6, -6.4], [10.4, -9.6 + hy * 0.4], [14.8 + hx, -17 + hy]], t); fin(x, y, (2 - i * 0.3) * look.crest, -0.9); }
    blob(neck, hide); within(neck, () => {                                                                     // the neck, pale down its throat
      blob(limb(neckLine.map(([x, y]) => [x + 1.9, y + 1.1]), [1.6, 1.3, 1.2, 1.1]), belly); blob(limb(neckLine.map(([x, y]) => [x - 2.2, y - 0.8]), [1.2, 1, 0.9, 0.8]), lit);
      for (const t of [0.2, 0.4, 0.6, 0.8]) { const [x, y] = along([neckLine[0], neckLine[1], neckLine[3]], t); trace([[x + 0.6, y + 1.2], [x + 3.4, y + 0.2]], "rgba(60,40,20,0.35)", 0.35); }
    });
    edged(neck, 0, 2, rim, 0.75); edged(neck, 4, 6, rim, 0.75);
    ctx.save(); ctx.translate(17 + hx, -15 + hy); ctx.rotate(-WYVERN_LEAN * 0.6); ctx.scale(WYVERN_HEAD * (1 - turned * (turned > 0 ? 0.2 : 0.08)), WYVERN_HEAD); ctx.translate(-17, 15);   // the head: horned, round-eyed, its jaws opening now and then (turned toward us the muzzle is foreshortened, turned away it lengthens a little)
    look.horns(nub, bend, HORN, true);
    for (const frill of W.cheeks) nub(frill, horn, hornRim);
    const jaw = W.jaw.map(([x, y], i) => [x, y + (i > 0 && i < 5 ? gape * (i === 2 || i === 3 ? 1 : 0.5) : 0)]);
    if (gape > 0.3) blob([[19, -14.3], [25.4, -14.6], [26.4, -13.6 + gape], [21.6, -13 + gape * 0.7]], "#5a1e22");
    blob(jaw, shaded); edged(jaw, 0, 4, rim, 0.65);
    blob(W.head, hide); within(W.head, () => { blob(W.headShade, shaded); blob(W.headLit, lit); }); edged(W.head, 0, 10, rim, 0.75);   // (open behind, where it sits on the neck)
    for (const x of [24.6, 26.2]) piece([[x - 0.5, -14.5], [x + 0.5, -14.6], [x + 0.1, -13.4]], TOOTH, "#8c8672", 0.25);   // two fangs
    look.horns(nub, bend, HORN, false);
    bend([18.6, -19.4], [20.6, -20.5], [22.6, -19.5], rim, 0.5);                                                // its brow
    const eye = (x, y, w) => {                                                                                 // an eye of width w: both close together when it blinks
      if (phase % 13 < 0.4) return bend([x - w, y + 0.1 * w], [x, y + 0.55 * w], [x + w, y - 0.1 * w], rim, 0.5);
      ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.88, 0.1, 0, 6.2832); paint(look.eye, rim, 0.4);
      ctx.beginPath(); ctx.ellipse(x + w * 0.2, y + 0.05, w * 0.34, w * 0.66, 0.1, 0, 6.2832); paint("#17110c"); circle0(ctx, x - w * 0.25, y - w * 0.4, w * 0.25, "#fff");
    };
    eye(24.3, -19, 0.85); blob(W.snout, hide);                                                               // the far eye, half hidden past the ridge of its snout, ...
    eye(20.7, -17.7, 1.6);                                                                                     // ... and the near one
    trace(W.ridge, rim, 0.4); circle0(ctx, 26.15, -17.4, 0.4, "#17110c"); circle0(ctx, 26.95, -17.9, 0.27, "#17110c");   // its nostrils, side by side across the end of its snout: the far one the smaller, up past the ridge
    if (look.scar) { trace([[19.4, -20.4], [20.4, -19.4]], "#e8d8cc", 0.35); trace([[21.6, -15.8], [22.4, -15]], "#e8d8cc", 0.35); }
    if (look.smoke) for (let i = 0; i < 4; i++) { const k = (phase * 0.3 + i / 4) % 1; circle0(ctx, 28.2 + k * 6.5, -17.4 - k * 5.5 + Math.sin(k * 5 + i) * 0.9, 0.8 + k * 2, `rgba(132,128,124,${0.62 * (1 - k)})`); }   // smoke curling from its nostrils
    ctx.restore();
    wing(-1, WYVERN_NEAR_WING, W.shoulder, skin, look.torn);
    ctx.restore();
  },
};
