import { ctx, rect, circle, ellipse, poly, line, shadow, standingShadow, withCtx, createCanvas } from "./gfx.js";
import { TOWERS, SLANT, ROAD_WIDTH } from "../config.js";
import { map } from "../map.js";
import { closestPointOnPath } from "../util.js";
import { depthScale } from "./scenery.js";
import { state } from "../state.js";
import { BUILD_TIME, SELL_TIME } from "../combat.js";
import { drawArcherTower, ladderEnd } from "./archer.js";
import { addLight } from "./lights.js";
import { masonry, timber, tiledRoof, lantern, insetWindow } from "./tower-materials.js";
import { footingUnder, footingOverKept } from "./background.js";
import { drawSummoningHall, BARRACKS_ART_SCALE, BARRACKS_MATERIAL_STYLE } from "./barracks.js";
import { archerHeight, mageHeight, teslaHeight, ballistaHeight, visLevel, towerSize, clearSide, ARCHER_ART_SCALE, ROOST_ART_SCALE } from "../towers.js";

// Simple structural shapes gain material shading, equipment and detail at each tier.
// (x, y) is the centre of its build spot, t.angle points at the last target,
// t.anim counts down after a shot, t.lastShot is when the crew last fired.
const TOWER_FOOT = { archer: [16, 9], mage: [13, 10], cannon: [17, 12], tesla: [20, 12], ballista: [18, 12], barracks: [17, 12] };   // half the width of each tower's foot, and how far below its build spot it stands
// How much grows against a tower's foot: it grows with the base tiers (almost nothing at tier 1, so the foot shows), and is full on every specialization.
// Only the redesigned towers follow this yet (see "Tower foot growth" in AGENTS.md); the rest draw the full growth.
const FOOT_GROWTH = [0.12, 0.5, 1], GROWS_WITH_TIER = new Set(["archer"]);
const footGrowth = (t, lv) => (GROWS_WITH_TIER.has(t.type) && !t.specialization ? FOOT_GROWTH[Math.min(lv, 3) - 1] : 1);
// The archer towers' feet also give where the middle of what stands on the ground lies below the build spot, and how much deeper than a plain patch their earth is:
// the patch is centred under the building and only grows to cover a deeper base (the Moonbow's), never shifts
// (deep enough that the base's far right-hand corner, which stands furthest back, is on the earth however rough the patch's edge)
const ARCHER_BASE_FOOT = [17, 12, 5, 2], ARCHER_MID_FOOT = [24, 14, 9, 5], ARCHER_TOP_FOOT = [29, 16, 9, 7], MOON_FOOT = [33, 18.5, 9, 9.5], THORN_FOOT = [28, 14], THORN_FOOT_OFF = 7, THORN_FOOT_BACK = 4;   // the Thornweavers' cart with its outrigger: broader than tier 3, and standing off-centre toward its pole (by THORN_FOOT_OFF)   // the base archer tower stands deeper than the trees and shrines it grows into; tier 3's stone base is broader and deeper still
// Where a tower's earth would lie over the road it fades out across the road's edge instead, so the worn ground runs up to the road and stops: the patch is drawn once
// into a small picture with the road rubbed out of it, soft-edged, and that picture is kept (one per patch and view scale, all dropped with the map).
// ROAD_FADE: how far past the road's surface each rubbing reaches, and how much it takes.
// Water does the same, with a tighter edge: the earth stops at a river's or a pond's bank.
const ROAD_FADE = [[15, 0.3], [10, 0.45], [5, 0.6], [0, 1]], WATER_FADE = [[7, 0.4], [3.5, 0.6], [0, 1]], footPictures = new Map();
let footRoads = null;
function footing(t, fx, fy, half, deep, lobe, thin) {
  if (footRoads !== map.paths) { footPictures.clear(); footRoads = map.paths; }
  const m = ctx.getTransform(), S = Math.ceil(Math.hypot(m.a, m.b) * 4) / 4, key = [fx, fy, half, deep, lobe?.[0], thin, S.toFixed(3)].join();   // (sharpness in quarter steps: the view's scale now changes smoothly as it zooms, and each step is a picture kept)
  let pic = footPictures.get(key);
  if (pic === undefined) {
    const ax = t.x, ay = t.y + 12, ds = depthScale(ay);              // a tower is drawn scaled for its depth about this point: the road is brought into the same measure
    const reach = half * 1.05 + 13 + (lobe ? 22 : 0), at = { x: ax + (fx - ax) * ds, y: ay + (fy - ay) * ds };
    const near = map.paths.map((path) => closestPointOnPath(path, at)).filter((q) => q.d < reach * ds + ROAD_WIDTH * depthScale(q.y) / 2 + ROAD_FADE[0][0]);
    const rivers = map.rivers.filter((r) => closestPointOnPath(r.points, at).d < reach * ds + r.width / 2 + WATER_FADE[0][0]);
    const ponds = map.ponds.filter((q) => Math.abs(q.x - at.x) < reach * ds + q.rx * (q.kmax || 1) + WATER_FADE[0][0] && Math.abs(q.y - at.y) < reach * ds + q.ry * (q.kmax || 1) + WATER_FADE[0][0]);
    pic = null;
    if (S > 0) {                                                     // kept as a picture even clear of road and water: the earth and its grass never change, and are not painted again each frame
      const W = Math.ceil((reach + 8) * 2 * S), H = Math.ceil((30 + half * 0.13 + deep + (lobe ? 12 : 0)) * 2 * S), canvas = createCanvas(W, H), c = canvas.getContext("2d");
      c.setTransform(S, 0, 0, S, W / 2 - fx * S, H / 2 - fy * S);
      footingUnder(c, fx, fy, half, deep, lobe, undefined, thin);
      c.globalCompositeOperation = "destination-out"; c.lineJoin = c.lineCap = "round";
      const trace = (points) => points.forEach((q, i) => { const lx = ax + (q.x - ax) / ds, ly = ay + (q.y - ay) / ds; if (i) c.lineTo(lx, ly); else c.moveTo(lx, ly); });
      const rub = (width, fade) => { for (const [past, takes] of fade) { if (width + past <= 0) continue; c.lineWidth = width + past * 2; c.strokeStyle = c.fillStyle = `rgba(0,0,0,${takes})`; c.stroke(); } };
      if (near.length) { c.beginPath(); for (const path of map.paths) trace(path); rub(ROAD_WIDTH * depthScale(near.reduce((a, b) => (b.d < a.d ? b : a)).y) / ds, ROAD_FADE); }
      for (const r of rivers) { c.beginPath(); trace(r.points); rub(r.width / ds, WATER_FADE); }
      for (const q of ponds) { const k = (q.kmax || 1) / ds; c.beginPath(); c.ellipse(ax + (q.x - ax) / ds, ay + (q.y - ay) / ds, q.rx * k, q.ry * k, 0, 0, Math.PI * 2); c.fill(); rub(0, WATER_FADE); }
      pic = { canvas, w: W / S, h: H / S };
    }
    footPictures.set(key, pic);
  }
  if (pic) ctx.drawImage(pic.canvas, fx - pic.w / 2, fy - pic.h / 2, pic.w, pic.h);
  else footingUnder(ctx, fx, fy, half, deep, lobe, undefined, thin);
}
export function drawTower(t) {
  const { x, y } = t, [footHalf, footDrop, footMid, footDeep] = t.specialization === "moon" ? MOON_FOOT : t.def === TOWERS.archer && !t.specialization ? (visLevel(t) >= 3 ? ARCHER_TOP_FOOT : visLevel(t) === 2 ? ARCHER_MID_FOOT : ARCHER_BASE_FOOT) : t.specialization === "thorn" ? THORN_FOOT : TOWER_FOOT[t.type];   // the Thornweavers' cart and post stand as broad as tier 3
  const lean = t.specialization === "thorn" ? clearSide(t) : t.def === TOWERS.archer ? ladderEnd(t, visLevel(t)) : 0;   // (their ladder hangs off whichever side is clear, too)   // the worn earth reaches a little further out on the side the ladder stands, under its foot
  const thorn = t.specialization === "thorn", footX = thorn ? x - lean * THORN_FOOT_OFF : x;   // the middle of what stands on the ground
  const back = thorn ? THORN_FOOT_BACK : 0;
  footing(t, footX, y + (footMid ?? footDrop - back), footHalf, footDeep ?? back, lean ? [lean * (thorn ? 33 : footHalf - 0.5), 0, 13, 6, 7] : null, footGrowth(t, visLevel(t)));   // (the cart is deep: its earth reaches as far back as its far wheels and posts, its front edge where it was)
  const art = t.def === TOWERS.archer ? (t.specialization === "falcon" ? ROOST_ART_SCALE : ARCHER_ART_SCALE) : t.def === TOWERS.barracks ? BARRACKS_ART_SCALE : 1;
  ctx.save();
  ctx.translate(x, y); ctx.scale(art, art); ctx.translate(-x, -y);
  const lv = visLevel(t);                                      // specializations supply their own buildings; legacy abilities add ornaments
  // The shadow is sized from the building itself (its declared half-width and height, see TOWER_SIZES), by the same measure as a tree's:
  // a tower as tall as a tree throws a shadow as large, and every tier and specialization throws one to its own size.
  const size = towerSize(t);
  standingShadow(ctx, x, y + 10, size.half / art, size.height / art);   // (the sizes are in world pixels; this is drawn inside the art scale)
  ctx.save(); ctx.translate(x, y); ctx.scale(1 / art, 1 / art); ctx.translate(-x, -y);   // the scaffold stands outside the art scaling: every one is built of the same timber
  const built = (state.time - (t.builtAt ?? -BUILD_TIME)) / BUILD_TIME, rise = Math.min(1, built / 0.25), strip = Math.max(0, (built - 0.7) / 0.3);   // just built or upgraded: the scaffold goes up, stands, then is taken apart
  if (built < 1) drawScaffold(t, x, y, true, rise, strip);           // its back frame, behind the building
  ctx.restore();
  if (t.raised && built < 0.7) {                               // a new tower rises straight up out of the ground inside the scaffold, and is whole before it is stripped
    const sunk = (1 - Math.max(0, (built - 0.15) / 0.55)) ** 2;
    ctx.beginPath(); ctx.rect(x - 200, y - 600, 400, 614); ctx.clip();   // nothing shows below the ground line
    const shake = built > 0.15 ? Math.min(1, sunk * 6) * 1.8 / art : 0;   // it judders as it is forced up, and steadies as it settles
    ctx.translate((Math.sin(state.time * 97) + Math.sin(state.time * 61 + 2)) * 0.5 * shake, sunk * (towerSize(t).height / art + 26) + Math.sin(state.time * 83 + 1) * 0.4 * shake);
  }
  if (t.def === TOWERS.archer) drawArcherTower(t, x, y, lv);
  else if (t.def === TOWERS.mage) drawMage(t, x, y, lv);
  else if (t.def === TOWERS.barracks) drawBarracks(t, x, y, lv);
  else if (t.def === TOWERS.tesla) drawTesla(t, x, y, lv);
  else if (t.def === TOWERS.ballista) drawBallista(t, x, y, lv);
  else drawCannon(t, x, y, lv);
  if (t.ability) drawAbility(t, x, y);
  ctx.restore();
  footingOverKept(ctx, footX, y + footDrop, footHalf, 0, 0, footGrowth(t, lv));
  if (built < 1) drawScaffold(t, x, y, false, rise, strip, strip ? -1 : built / 0.7);   // its front frame, over the building; the hammer is put down when the taking apart begins
}

// A tower just sold: inside a wreckers' scaffold it breaks into courses that drop and tumble, the top one first, while coins fountain up out of it.
// The courses are slices of one picture of the tower, taken as it stood when it was sold.
const RUIN_COURSES = 6, RUIN_COINS = 12;
export function drawRuin(r) {
  const t = r.tower, { half, height } = towerSize(t), wide = half + 16, course = Math.ceil((height + 38) / RUIN_COURSES), top = t.y - course * RUIN_COURSES + 16, ground = t.y + 12, sharp = 2;
  if (!r.picture) {
    r.picture = document.createElement("canvas"); r.picture.width = wide * 2 * sharp; r.picture.height = course * RUIN_COURSES * sharp;
    const c = r.picture.getContext("2d");
    c.scale(sharp, sharp); c.translate(wide - t.x, -top);
    withCtx(c, () => drawTower({ ...t, builtAt: undefined }));   // without any scaffold it was sold in
  }
  const sold = (state.time - r.soldAt) / SELL_TIME;
  if (sold >= 1) return;
  const rise = Math.min(1, sold / 0.2), p = Math.max(0, (sold - 0.2) / 0.8);   // the wreckers' scaffold goes up first; p is how far the pulling down has got
  const at = n => { const v = Math.sin((t.spot + 1) * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
  const strip = Math.max(0, (p - 0.12) / 0.88);                // it is stripped a step behind the courses it brings down
  drawScaffold(t, t.x, t.y, true, rise, strip);
  for (let i = RUIN_COURSES - 1; i >= 0; i--) {
    const q = Math.max(0, Math.min(1, p * 1.9 - i * 0.13)), y = top + i * course;   // how far gone this course is; each waits for the one above
    if (q >= 1) continue;
    ctx.save(); ctx.globalAlpha = q > 0.6 ? 1 - (q - 0.6) / 0.4 : 1;
    const loose = i < RUIN_COURSES - 1 ? q : 0;                 // the bottom course, with the tower's shadow, stays where it is and fades
    ctx.translate(t.x + (at(i) - 0.5) * 22 * loose, y + course / 2 + loose * loose * Math.max(0, ground - y - course)); ctx.rotate((at(i + 9) - 0.5) * 1.1 * loose);
    ctx.drawImage(r.picture, 0, i * course * sharp, wide * 2 * sharp, course * sharp, -wide, -course / 2, wide * 2, course);
    ctx.restore();
  }
  drawScaffold(t, t.x, t.y, false, rise, strip, p > 0 && p < 0.7 ? p / 0.7 : -1, true);   // the mallet is put down once the last courses are falling
  for (let i = 0; i < RUIN_COINS; i++) {
    const q = p * 1.5 - at(40 + i) * 0.5;                       // each coin leaves at its own moment, flies up and out, and falls back
    if (q <= 0 || q >= 1) continue;
    ctx.globalAlpha = q > 0.8 ? (1 - q) * 5 : 1;
    ellipse(ctx, t.x + (at(50 + i) - 0.5) * 60 * q, t.y - height * 0.45 - (70 + at(60 + i) * 30) * q + 120 * q * q, Math.max(0.5, 2.6 * Math.abs(Math.cos(q * 9 + i))), 2.6, "#f5c842", "#a87a12", 0.7);
  }
  ctx.globalAlpha = 1;
}

// The builders' scaffold round a tower being built, upgraded or pulled down: a box of poles, ledgers and braces, with a tool at work on it
// while `work` runs from 0 to 1: the builders' hammer, or the wreckers' mallet.
// It is two frames, a darker one behind the building and one in front, tied together at the corners; drawTower paints each in turn.
// It is fitted to the tower (towerSize): the poles stand just clear of its walls, and a taller tower gets more bays, never bigger ones.
// `rise` runs from 0 to 1 as it is put up, then `fall` from 0 (standing) to 1 as it is taken apart by hand: piece by piece from the top down, each at its own moment, and the bare poles one at a time last.
const BAY = 15;                                                // how far apart the scaffold's ledgers are
const SCAFFOLD_DEPTH = { x: 8 * SLANT, y: 8 };                 // the back frame stands this far to the right and higher up the screen: seen from the right like the buildings, what is farther back shows up and to the right
function drawScaffold(t, x, y, back, rise, fall, work = -1, wrecking = false) {
  const foot = y + 11, { half, height } = towerSize(t), reach = half + 6, top = y - height - 10, NICK = "#7a5a3a";
  const EDGE = back ? "#4a3521" : "#5e432b", ROPE = back ? "#a8986f" : "#d9c79c";
  const WOODS = back ? ["#8f7350", "#80653f", "#977a57", "#735a3c"] : ["#b89466", "#a5825a", "#c2a077", "#94754f"];   // weathered poles, no two quite the same
  const at = n => { const v = Math.sin((t.spot + 1) * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };   // this tower's own unevenness
  const bx = v => v + SCAFFOLD_DEPTH.x;                           // where a point of the front frame falls on the back one
  const seg = (x1, y1, x2, y2, color, w) => back ? line(ctx, bx(x1), y1 - SCAFFOLD_DEPTH.y, bx(x2), y2 - SCAFFOLD_DEPTH.y, color, w) : line(ctx, x1, y1, x2, y2, color, w);
  const beam = (x1, y1, x2, y2, w, n) => { seg(x1, y1, x2, y2, EDGE, w + 1.4); seg(x1, y1, x2, y2, WOODS[Math.floor(at(n) * 4)], w); };
  const poles = (reach > 27 ? [-1, 1, 0] : [-1, 1]).map((side, i) => ({ fx: x + side * reach + (at(i) - 0.5) * 1.5, tx: x + side * reach + (at(i + 2) - 0.5) * 2.5, ty: top - at(i + 4) * 4 }));   // crooked, and cut to no particular length; a wide frame gets a third pole up its middle
  const poleX = (pole, yy) => pole.fx + (pole.tx - pole.fx) * (foot - yy) / (foot - pole.ty);
  const bays = Math.ceil((foot - top - 4) / BAY) - 1;
  // Nothing fades: a piece is there, then it is gone. The top bay is stripped first, but the pieces of a bay (0 brace, 1 ledger, 2 and 3 corner ties)
  // come off at scattered moments that run into the next bay's, and the two frames do not keep time with each other.
  // It goes up the same way in reverse while `rise` runs from 0 to 1: the poles one at a time, then the pieces from the bottom bay up.
  const pieceUp = (bay, piece, rear = back) => {
    const own = bay * 9 + piece + (rear ? 4 : 0);
    return rise >= 0.2 + (bay + at(400 + own) * 1.4) / (bays + 0.4) * 0.78 && (!fall || fall < (bays - 1 - bay + at(200 + own) * 1.4) / (bays + 0.4) * 0.78);
  };
  const poleUp = (i, rear = back) => rise >= at(320 + i + (rear ? 3 : 0)) * 0.18 && fall < 0.8 + at(300 + i + (rear ? 3 : 0)) * 0.18;
  ctx.save();
  if (back) poles.forEach((pole, i) => {                        // every pole of both frames stands on the ground
    if (poleUp(i, false)) ellipse(ctx, pole.fx, foot + 1, 4.5, 1.6, "rgba(0, 0, 0, 0.2)");
    if (poleUp(i, true)) ellipse(ctx, bx(pole.fx), foot - SCAFFOLD_DEPTH.y + 1, 4.5, 1.6, "rgba(0, 0, 0, 0.2)");
  });
  poles.forEach((pole, i) => {
    if (!poleUp(i)) return;
    beam(pole.fx, foot, pole.tx, pole.ty, 1.7 + at(i + 6) * 0.7, i + 8);
    if (!back) for (let k = 0; k < 3; k++) { const ny = foot - (foot - pole.ty) * (0.15 + at(i * 3 + k + 10) * 0.75), nx = poleX(pole, ny); line(ctx, nx - 0.9, ny, nx + 0.5, ny + 2.2, NICK, 0.6); }   // nicks and splits
  });
  const joints = [];
  for (let yy = foot - BAY, bay = 0; yy > top + 4; yy -= BAY, bay++) {
    const lean = bay % 2 ? 1 : -1, n = 20 + bay * 7, ly = yy + (at(n) - 0.5) * 2, ry = yy + (at(n + 1) - 0.5) * 2, lx = poleX(poles[0], ly), rx = poleX(poles[1], ry);
    if (at(n + 2) > 0.12 && !(back && bay % 2) && pieceUp(bay, 0)) {   // the braces zigzag up the frame, though a builder may have left one out; the back frame makes do with half as many
      const [sx, sy, ex, ey] = lean > 0 ? [poleX(poles[0], ly + BAY), ly + BAY, rx, ry] : [poleX(poles[1], ry + BAY), ry + BAY, lx, ly], over = (2 + at(n + 3) * 2.5) / Math.hypot(ex - sx, ey - sy);   // its ends pass their poles by a few pixels
      beam(sx - (ex - sx) * over, sy - (ey - sy) * over, ex + (ex - sx) * over, ey + (ey - sy) * over, 0.9, n + 4);
    }
    if (!pieceUp(bay, 1)) continue;                             // the ledger is down, and its ties and lashings with it
    const tilt = (ry - ly) / (rx - lx), outL = 2.5 + at(n + 5) * 2, outR = 2.5 + at(n + 6) * 2;   // ledgers stick out past the poles by whatever was left over
    beam(lx - outL, ly - outL * tilt, rx + outR, ry + outR * tilt, 1.5 + at(n + 5) * 0.6, n + 6);
    if (!back) [[lx, ly], [rx, ry]].forEach(([jx, jy], k) => {   // a short tie at each corner joins the two frames into a box
      if (!pieceUp(bay, 2 + k)) return;
      line(ctx, jx, jy, bx(jx), jy - SCAFFOLD_DEPTH.y, EDGE, 2.6); line(ctx, jx, jy, bx(jx), jy - SCAFFOLD_DEPTH.y, WOODS[Math.floor(at(n + 7) * 4)], 1.2);
    });
    joints.push([lx, ly], [rx, ry]);
    if (poles[2]) joints.push([poleX(poles[2], (ly + ry) / 2), (ly + ry) / 2]);
  }
  for (const [jx, jy] of joints) { seg(jx - 2.2, jy - 2.4, jx + 2.2, jy + 2.4, ROPE, 0.9); seg(jx + 2.2, jy - 2.4, jx - 2.2, jy + 2.4, ROPE, 0.9); }   // rope lashings, over every piece they bind
  if (!back && work >= 0) {
    // The builders' hammer strikes twice at each of three places: low right, halfway up the left, high right.
    // The wreckers' mallet works downward instead: twice high on the right, then twice halfway up the left.
    const places = wrecking ? [0.75, 0.45] : [0.3, 0.55, 0.8];
    const turn = Math.min(places.length - 0.001, work * places.length), place = Math.floor(turn), side = place % 2 ? -1 : 1;
    ctx.translate(x + side * (reach + 4), foot - (foot - top) * places[place]); ctx.scale(side, 1); ctx.rotate(-1.9 + Math.abs(Math.sin((turn - place) * Math.PI * 2)) * 1.1);
    if (wrecking) {
      line(ctx, 0, 0, 0, -10, EDGE, 1.6);
      rect(ctx, -5.5, -15, 11, 5.6, "#a5825a", EDGE, 0.7);        // a heavy wooden head, bound at each end
      rect(ctx, -5.5, -15, 1.8, 5.6, "#735a3c"); rect(ctx, 3.7, -15, 1.8, 5.6, "#735a3c");
    } else { line(ctx, 0, 0, 0, -9, EDGE, 1.6); rect(ctx, -3, -12.4, 6, 3.4, "#78838a", "#3f474c", 0.7); }
  }
  ctx.restore();
}

// Level-4 ornaments: each ability dresses the tower differently so you can tell them apart at a glance
function drawAbility(t, x, y) {
  const T = state.time + x * 0.013;
  const topY = t.def === TOWERS.archer ? y - archerHeight(3) - 30 : t.def === TOWERS.mage ? y - mageHeight(3) - 44 : t.def === TOWERS.tesla ? y - teslaHeight(3) - 26 : t.def === TOWERS.ballista ? y - ballistaHeight(3) - 14 : y - 30;
  switch (t.ability) {
    case "storm":                                                                        // a dark storm cloud circling the spire, flickering
      for (let i = 0; i < 4; i++) { const a = T * 1.2 + i * 1.57; ctx.globalAlpha = 0.65; circle(ctx, x + Math.cos(a) * 16, topY + Math.sin(a) * 5, 6 + (i % 2) * 2, "#4a3f7a"); }
      ctx.globalAlpha = 1;
      if (Math.sin(T * 9) > 0.92) { const lx = x + Math.sin(T * 7) * 10; line(ctx, lx, topY + 4, lx + 3, topY + 12, "#e1bee7", 1.5); line(ctx, lx + 3, topY + 12, lx - 1, topY + 20, "#e1bee7", 1.5); }
      break;
    case "curse":                                                                        // skull totems on the walls with a violet glow
      for (const sx of [-14, 14]) { line(ctx, x + sx, y + 2, x + sx, y - 12, "#3e2723", 2); circle(ctx, x + sx, y - 15, 3.5, "#eeeeee", "#9e9e9e", 0.8); circle(ctx, x + sx - 1.2, y - 15.5, 0.9, `rgba(156,39,176,${0.6 + Math.sin(T * 4) * 0.4})`); circle(ctx, x + sx + 1.2, y - 15.5, 0.9, `rgba(156,39,176,${0.6 + Math.sin(T * 4) * 0.4})`); }
      ctx.globalAlpha = 0.18 + Math.sin(T * 2.5) * 0.06; circle(ctx, x, y - 20, 26, "#7b1fa2"); ctx.globalAlpha = 1;
      for (const sx of [-14, 14]) addLight(ctx, x + sx, y - 15.5, 9, "magic");
      break;
    case "cluster":                                                                      // racks of extra shells beside the gun
      for (const sx of [-15, 15]) { rect(ctx, x + sx - 5, y + 2, 10, 5, "#5d4037", "#3e2723", 1); for (let i = 0; i < 3; i++) circle(ctx, x + sx - 3 + i * 3, y + 1, 1.7, "#263238", "#000", 0.5); }
      break;
    case "napalm":                                                                       // braziers burning on the corners
      for (const bx of [-16, 16]) { rect(ctx, x + bx - 3, y - 4, 6, 5, "#424242", "#212121", 1); fire(x + bx, y - 4, 4, bx); }
      break;
    case "executioner": {                                                                // skulls hung on the fascia and a black banner above
      const fy = y - ballistaHeight(3) + 8 + 8.5;
      for (const sx of [-7.5, 7.5]) { circle(ctx, x + sx, fy, 3.4, "#eeeeee", "#9e9e9e", 0.8); circle(ctx, x + sx - 1.1, fy - 0.4, 0.8, "#212121"); circle(ctx, x + sx + 1.1, fy - 0.4, 0.8, "#212121"); line(ctx, x + sx - 1, fy + 2.4, x + sx + 1, fy + 2.4, "#9e9e9e", 0.8); }
      flag(x - 23, y - ballistaHeight(3) - 22, 24, "#212121", 4);
      circle(ctx, x - 17.5, y - ballistaHeight(3) - 17, 1.6, "#e53935");
      break;
    }
    case "harpoon": {                                                                    // a rack of barbed harpoons and coiled line on the deck, an anchor on the plinth
      const dy = y - ballistaHeight(3) + 8;
      for (let i = 0; i < 3; i++) { line(ctx, x + 12 + i * 3.4, dy, x + 14 + i * 3.4, dy - 20, "#8d6e63", 1.7); poly(ctx, [[x + 14 + i * 3.4, dy - 20], [x + 11.5 + i * 3.4, dy - 15], [x + 17.5 + i * 3.4, dy - 15]], "#90a4ae", "#37474f", 0.6); }
      circle(ctx, x - 27, y + 2, 4, null, "#78909c", 1.8); line(ctx, x - 27, y - 2, x - 27, y + 9, "#78909c", 1.8); line(ctx, x - 31, y + 6, x - 23, y + 6, "#78909c", 1.8);
      break;
    }
    case "overcharge":                                                                   // a second ring of golden arcs around the orb
      for (let i = 0; i < 5; i++) { const a = T * 7 + i * 1.26, r = 16 + Math.sin(T * 11 + i) * 2; line(ctx, x + Math.cos(a) * r, topY + Math.sin(a) * r * 0.6, x + Math.cos(a + 0.6) * r, topY + Math.sin(a + 0.6) * r * 0.6, "#ffeb3b", 1.4); }
      break;
    case "field": {                                                                      // a crackling ring on the ground marking the field
      ctx.globalAlpha = 0.35; circle(ctx, x, y + 6, 24, null, "#4fc3f7", 1.5); ctx.globalAlpha = 1;
      for (let i = 0; i < 6; i++) { const a = T * 3 + i * 1.05; const px = x + Math.cos(a) * 24, py = y + 6 + Math.sin(a) * 24 * 0.4; line(ctx, px, py, px + Math.sin(T * 20 + i) * 3, py - 4 - Math.cos(T * 17 + i) * 2, "#e1f5fe", 1.2); }
      break;
    }
  }
}

// Monsters to the left of the tower? Then the crew turns to face left.
const facing = (t) => (Math.cos(t.angle) >= 0 ? 1 : -1);
// Has the crew been idle for a while? Then they relax.
const relaxed = (t) => state.time - (t.lastShot ?? -99) > 2.5;

function bricks(x, y, w, h, rows, color) {
  for (let i = 1; i < rows; i++) line(ctx, x, y + (h * i) / rows, x + w, y + (h * i) / rows, color, 1);
  for (let i = 1; i < rows; i++) line(ctx, x + w * (i % 2 ? 0.33 : 0.66), y + (h * (i - 1)) / rows, x + w * (i % 2 ? 0.33 : 0.66), y + (h * i) / rows, color, 1);
}

// A pennant on a pole that ripples in the wind (shared with the castle banner and signpost flag)
export function flag(px, py, len, color, seed = 0, size = 1) {
  const T = state.time * 5 + seed;
  rect(ctx, px - 1, py, 2, len, "#3e2723");
  const w1 = Math.sin(T) * 2 * size, w2 = Math.sin(T + 1.2) * 3 * size;
  poly(ctx, [[px + 1, py], [px + 1 + 6 * size, py + 2 * size + w1], [px + 1 + 12 * size, py + 4 * size + w2], [px + 1 + 6 * size, py + 6 * size + w1], [px + 1, py + 8 * size]], color, "rgba(0,0,0,0.25)", 0.8);
}

// A little flame and a wisp of smoke
function fire(px, py, size, seed = 0) {
  const T = state.time * 11 + seed;
  const fl = Math.sin(T) * size * 0.25, fl2 = Math.sin(T * 1.7 + 1) * size * 0.2;
  poly(ctx, [[px - size * 0.5, py], [px + size * 0.5, py], [px + fl, py - size * 1.4 - fl2]], "#ff9800");
  poly(ctx, [[px - size * 0.25, py], [px + size * 0.25, py], [px + fl * 0.6, py - size * 0.9 - fl2]], "#ffeb3b");
  addLight(ctx, px, py - size * 0.7, size * 6.5, "flame");
  const k = (((state.time * 0.6 + seed) % 1) + 1) % 1;
  ctx.globalAlpha = 0.25 * (1 - k);
  circle(ctx, px + Math.sin(state.time * 2 + seed) * 2, py - size * 1.6 - k * 14, 2 + k * 3, "#9e9e9e");
  ctx.globalAlpha = 1;
}

// Chimney smoke puffs
function smokeColumn(px, py, seed = 0) {
  for (let i = 0; i < 3; i++) {
    const k = (state.time * 0.35 + seed + i / 3) % 1;
    ctx.globalAlpha = 0.28 * (1 - k);
    circle(ctx, px + Math.sin(state.time + i * 2) * 2 + k * 4, py - k * 22, 2.5 + k * 4, "#cfd8dc");
  }
  ctx.globalAlpha = 1;
}

// =====================================================================
//  MAGE TOWER
// =====================================================================
function drawMage(t, x, y, lv) {
  const h = mageHeight(lv);
  const body = ["#a1887f", "#9c8fc4", "#5e4b9e"][lv - 1];
  const trim = ["#5d4037", "#3f2b7a", "#ffd54f"][lv - 1];
  const mortar = ["#8d6e63", "#7e6fae", "#4a3a85"][lv - 1];
  rect(ctx, x - 13, y - h, 26, h + 8, body, trim);
  bricks(x - 13, y - h, 26, h + 8, 5, mortar);
  for (let i = 0; i < lv; i++) {                                              // windows glow and flicker
    const wy = y - h * (0.25 + i * 0.3);
    ctx.fillStyle = "#2a1a5e";
    ctx.beginPath(); ctx.arc(x, wy, 3.5, Math.PI, 0); ctx.lineTo(x + 3.5, wy + 6); ctx.lineTo(x - 3.5, wy + 6); ctx.closePath(); ctx.fill();
    const glow = 0.6 + Math.sin(state.time * 4 + i * 2 + x) * 0.3;
    circle(ctx, x, wy + 1, 1.5 + glow * 0.6, lv === 1 ? `rgba(255,213,79,${glow})` : `rgba(186,104,200,${glow})`);
    addLight(ctx, x, wy + 1, 11, lv === 1 ? "lantern" : "magic");
  }
  if (lv === 1) {
    rect(ctx, x - 16, y - h - 4, 32, 5, "#6d4c41", "#3e2723");
    line(ctx, x - 15, y - h - 12, x + 15, y - h - 12, "#5d4037", 1.5);
    for (const px of [-15, -5, 5, 15]) line(ctx, x + px, y - h - 12, x + px, y - h - 4, "#5d4037", 1.5);
  } else {
    poly(ctx, [[x - 9, y - h - 2], [x, y - h - 30], [x + 9, y - h - 2]], lv === 3 ? "#1a237e" : "#283593", "#1a237e");
    if (lv === 3) { line(ctx, x, y - h - 30, x, y - h - 38, "#ffd54f", 2); circle(ctx, x, y - h - 39, 2.5 + Math.sin(state.time * 5) * 0.5, "#ffd54f"); }
    ellipse(ctx, x, y - h, 17, 5, lv === 3 ? "#3f2b7a" : "#6d5aa8", trim, 1.5);
    ctx.strokeStyle = trim; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(x, y - h - 8, 17, 5, 0, Math.PI, 0, true); ctx.stroke();
    for (const px of [-15, -8, 0, 8, 15]) line(ctx, x + px, y - h - 8 - Math.sqrt(1 - (px / 17) ** 2) * 5, x + px, y - h, trim, 1.5);
    for (let i = 0; i < lv; i++) {                                            // runes pulse in turn
      const p = 0.45 + Math.sin(state.time * 3 + i * 1.5) * 0.45;
      circle(ctx, x - 8 + i * 8, y - h + 12, 1.4 + p, `rgba(186,104,200,${0.4 + p * 0.6})`);
    }
  }
  if (lv === 3) {
    for (let i = 0; i < 3; i++) {
      const a = state.time * 1.6 + (i * Math.PI * 2) / 3;
      const cx = x + Math.cos(a) * 24, cy = y - h - 16 + Math.sin(a) * 7;
      ctx.globalAlpha = 0.5; circle(ctx, cx, cy, 6, "rgba(186,104,200,0.6)"); ctx.globalAlpha = 1;
      poly(ctx, [[cx, cy - 5], [cx + 3, cy], [cx, cy + 5], [cx - 3, cy]], "#e1bee7", "#8e24aa", 1);
    }
  }
  drawWizard(x, y - h - 2, facing(t), t.anim, lv, relaxed(t), x * 0.01);
}

// The wizard sways, his robe and beard stir, his staff drifts while he waits
function drawWizard(px, py, dir, anim, lv, idle, seed) {
  const T = state.time + seed;
  const raise = anim > 0 ? Math.sin((anim / 0.4) * Math.PI) * 6 : 0;
  const sway = idle ? Math.sin(T * 1.4) * 1.2 : 0;
  const hem = Math.sin(T * 2.3) * 1;
  const robe = ["#5c6bc0", "#4527a0", "#311b92"][lv - 1];
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(dir, 1);
  poly(ctx, [[-6 - hem, 0], [6 + hem, 0], [3.5 + sway * 0.3, -14], [-3.5 + sway * 0.3, -14]], robe, "#1a1047", 1);
  if (lv === 3) { line(ctx, -5.5, -1, 5.5, -1, "#ffd54f", 1.2); line(ctx, sway * 0.3, -1, sway * 0.3, -13, "#ffd54f", 1); }
  else for (const sy of [-4, -9]) circle(ctx, sway * 0.3, sy, 0.8, "#ffd54f");
  ctx.translate(sway * 0.5, 0);
  circle(ctx, 0, -17, 3.8, "#ffcc80");
  if (lv === 2) ellipse(ctx, 0.5 + hem * 0.3, -14.5, 2.5, 3, "#eeeeee");
  if (lv === 3) poly(ctx, [[-3, -15], [3, -15], [1.5 + hem * 0.6, -6], [-1.5 + hem * 0.6, -6]], "#eeeeee", "#bdbdbd", 0.5);
  if (lv === 1) ellipse(ctx, -2, -19, 4, 2.5, "#6d4c41");
  const tip = Math.sin(T * 1.8) * 1.2;                                            // hat tip nods
  poly(ctx, [[-6, -19.5], [6, -19.5], [1 + tip, -31 - lv]], robe, "#1a1047", 1);
  if (lv >= 2) circle(ctx, -1, -24, 1, "#ffd54f");
  if (lv === 3) { circle(ctx, 2.5, -27, 0.8, "#ffd54f"); circle(ctx, -3, -21, 0.7, "#ffd54f"); }
  circle(ctx, 1.4 + (idle ? Math.sin(T * 0.8) * 0.5 : 0), -17.5, 0.7, "#212121");
  const drift = idle ? Math.sin(T * 1.1) * 1.5 : 0;
  line(ctx, 2, -12, 10 + drift, -14 - raise, "#ffcc80", 2);
  line(ctx, 10 + drift, 0, 10 + drift, -28 - raise, lv === 3 ? "#ffd54f" : "#5d4037", 2.5);
  const oy = -32 - raise + Math.sin(T * 2.5) * 1, r = 5 + lv * 2 + (anim > 0 ? 4 : 0) + Math.sin(T * 3) * 0.6;
  const glow = ctx.createRadialGradient(10 + drift, oy, 1, 10 + drift, oy, r);
  glow.addColorStop(0, "rgba(255,255,255,0.95)");
  glow.addColorStop(0.4, lv === 1 ? "rgba(255,213,79,0.85)" : "rgba(186,104,200,0.85)");
  glow.addColorStop(1, "rgba(186,104,200,0)");
  circle(ctx, 10 + drift, oy, r, glow);
  circle(ctx, 10 + drift, oy, 2.8, "#f3e5f5");
  addLight(ctx, 10 + drift, oy, 30 + lv * 6, "magic");
  ctx.restore();
}

// =====================================================================
//  LIGHTNING SPIRE
//  A stone plinth, an iron mast wound with copper coils, and a crackling crystal orb on top.
//  Level 2 adds a second coil and a brass cage; level 3 a tall spire with three floating crystals.
// =====================================================================
function drawTesla(t, x, y, lv) {
  const h = teslaHeight(lv), T = state.time + x * 0.01;
  const charged = t.anim > 0 ? t.anim / 0.4 : 0;
  const hum = 0.5 + Math.sin(T * 6) * 0.2;
  // Plinth
  poly(ctx, [[x - 17, y + 8], [x + 17, y + 8], [x + 12, y - 4], [x - 12, y - 4]], lv === 3 ? "#546e7a" : "#78909c", "#37474f", 1.2);
  line(ctx, x - 14, y + 2, x + 14, y + 2, "#455a64", 1);
  for (const px of [-8, 0, 8]) { circle(ctx, x + px, y + 5, 1.2, `rgba(79,195,247,${hum})`); addLight(ctx, x + px, y + 5, 5, "arc"); }   // glowing studs
  // Mast
  const mast = ctx.createLinearGradient(x - 5, 0, x + 5, 0);
  mast.addColorStop(0, "#90a4ae"); mast.addColorStop(0.5, "#37474f"); mast.addColorStop(1, "#263238");
  rect(ctx, x - 5, y - h, 10, h - 4, mast, "#1b1b1b", 1);
  // Copper coils (one per level), with a bright wire wrap
  for (let i = 0; i < lv; i++) {
    const cy = y - 12 - i * (h - 24) / Math.max(1, lv - 1) * 0.8 - (lv === 1 ? 6 : 0);
    rect(ctx, x - 9, cy - 7, 18, 14, "#b87333", "#5d2e0a", 1);
    for (let k = 0; k < 5; k++) line(ctx, x - 9, cy - 6 + k * 3, x + 9, cy - 5 + k * 3, "#e6a15a", 0.9);
    line(ctx, x - 9, cy - 7, x - 9, cy + 7, "#ffcc80", 0.8);
  }
  if (lv >= 2) {                                                                                  // brass cage around the top
    for (const px of [-13, 13]) { line(ctx, x + px, y - h + 2, x + px * 0.75, y - h - 22, "#c9a227", 1.6); circle(ctx, x + px * 0.75, y - h - 22, 1.6, "#ffe082"); }
    ctx.strokeStyle = "#c9a227"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(x, y - h + 2, 13, 3.5, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // The orb
  const oy = y - h - 10, r = 7 + lv + charged * 3;
  const halo = ctx.createRadialGradient(x, oy, 1, x, oy, r * 2.2);
  halo.addColorStop(0, `rgba(129,212,250,${0.5 + charged * 0.4})`); halo.addColorStop(1, "rgba(129,212,250,0)");
  circle(ctx, x, oy, r * 2.2, halo);
  const orb = ctx.createRadialGradient(x - r * 0.3, oy - r * 0.3, 1, x, oy, r);
  orb.addColorStop(0, "#ffffff"); orb.addColorStop(0.4, "#81d4fa"); orb.addColorStop(1, "#0277bd");
  circle(ctx, x, oy, r, orb, "#01579b", 1);
  addLight(ctx, x, oy, 34 + lv * 6 + charged * 16, "arc");
  // Arcs crawling over the orb, wilder right after a shot
  const arcs = 2 + lv + Math.round(charged * 3);
  for (let i = 0; i < arcs; i++) {
    const a0 = T * 5 + i * 2.1, a1 = a0 + 1.2 + Math.sin(T * 9 + i) * 0.5;
    const p0 = { x: x + Math.cos(a0) * r, y: oy + Math.sin(a0) * r }, p1 = { x: x + Math.cos(a1) * r * 1.1, y: oy + Math.sin(a1) * r * 1.1 };
    const mx = (p0.x + p1.x) / 2 + Math.sin(T * 23 + i) * 4, my = (p0.y + p1.y) / 2 + Math.cos(T * 19 + i) * 4;
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(mx, my); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
  if (lv === 3) {                                                                                  // three crystals orbit the orb
    for (let i = 0; i < 3; i++) {
      const a = T * 1.8 + (i * Math.PI * 2) / 3, cx = x + Math.cos(a) * 22, cy = oy + 2 + Math.sin(a) * 7;
      ctx.globalAlpha = 0.6; circle(ctx, cx, cy, 5, "rgba(129,212,250,0.5)"); ctx.globalAlpha = 1;
      poly(ctx, [[cx, cy - 6], [cx + 3, cy], [cx, cy + 6], [cx - 3, cy]], "#e1f5fe", "#0288d1", 1);
      line(ctx, cx, cy, x + (cx - x) * 0.3, oy + (cy - oy) * 0.3, `rgba(129,212,250,${0.3 + Math.sin(T * 7 + i) * 0.2})`, 1);
    }
  }
}

// =====================================================================
//  CANNON
// =====================================================================
// A siege ballista on a timber lookout: four braced posts carry a plank deck with a shielded fascia, and on it a
// heavy crossbow on a swivel with twisted-rope torsion bundles, a slider that snaps forward when it looses, a winch
// and a crew member. Bigger and more armoured with each level; level 3 sits on a stone plinth.
function drawBallista(t, x, y, lv) {
  const T = state.time + x * 0.01, H = ballistaHeight(lv), deckY = y - H + 8, r = t.recoil > 0 ? Math.min(1, t.recoil / 0.32) : 0;
  const wood = lv === 1 ? "#8d6e63" : lv === 2 ? "#795548" : "#6d4c41", dark = "#3e2723", iron = "#78909c", ironDark = "#37474f";
  // footings and posts
  for (const fx of [-17, 17]) ellipse(ctx, x + fx, y + 9, 6.5, 2.6, "#8a847a", "rgba(40,36,30,0.5)", 0.8);
  for (const bx of [-12, 12]) line(ctx, x + bx, y + 3, x + bx, deckY + 4, "#4e342e", 3.2);              // the back posts, in shade
  if (lv === 3) {                                                                                      // a stone plinth the whole way up
    rect(ctx, x - 23, deckY + 6, 46, y + 9 - deckY - 6, "#9e9e9e", "#546e7a", 1);
    bricks(x - 23, deckY + 6, 46, y + 9 - deckY - 6, Math.max(3, Math.round((y + 9 - deckY - 6) / 7)), "#757575");
    rect(ctx, x - 25, y + 5, 50, 5, "#8d8d8d", "#546e7a", 0.8);
  } else {
    for (const fx of [-17, 17]) { line(ctx, x + fx, y + 9, x + fx, deckY + 5, wood, 4.6); line(ctx, x + fx - 1.2, y + 9, x + fx - 1.2, deckY + 5, "rgba(255,255,255,0.14)", 1.2); }
    line(ctx, x - 17, y + 7, x + 17, deckY + 9, "#5d4037", 2.2); line(ctx, x + 17, y + 7, x - 17, deckY + 9, "#5d4037", 2.2);   // cross bracing
    line(ctx, x - 17, (y + deckY) / 2 + 6, x + 17, (y + deckY) / 2 + 6, "#5d4037", 2);
    if (lv === 2) for (const fx of [-17, 17]) for (const k of [0.3, 0.7]) rect(ctx, x + fx - 2.6, y + 9 - (y + 9 - deckY) * k - 1.3, 5.2, 2.6, iron, ironDark, 0.6);   // iron bands
  }
  // the deck: planks with a shielded fascia in front
  rect(ctx, x - 24, deckY, 48, 6, wood, dark, 1);
  for (const px of [-16, -8, 0, 8, 16]) line(ctx, x + px, deckY, x + px, deckY + 6, "rgba(0,0,0,0.25)", 0.9);
  line(ctx, x - 23, deckY + 1.2, x + 23, deckY + 1.2, "rgba(255,255,255,0.2)", 1);
  rect(ctx, x - 24, deckY + 6, 48, 5, lv === 1 ? "#6d4c41" : "#5d4037", dark, 1);
  if (lv >= 2) for (const [sx, col] of [[-15, "#c62828"], [0, lv === 3 ? "#ffd54f" : "#f5f5f5"], [15, "#c62828"]]) { circle(ctx, x + sx, deckY + 8.5, 4, col, dark, 1); circle(ctx, x + sx, deckY + 8.5, 1.3, "#b0bec5", ironDark, 0.6); }   // painted shields
  // rails at the corners, a bolt barrel on the left and a coil of rope on the right
  for (const cx of [-22.5, 22.5]) line(ctx, x + cx, deckY, x + cx, deckY - 9, wood, 2.2);
  line(ctx, x - 22.5, deckY - 8, x - 12, deckY - 8, wood, 1.6); line(ctx, x + 12, deckY - 8, x + 22.5, deckY - 8, wood, 1.6);
  rect(ctx, x - 21, deckY - 9, 7, 9, "#6d4c41", dark, 0.8); line(ctx, x - 21, deckY - 5, x - 14, deckY - 5, ironDark, 1);
  for (let i = 0; i < 3; i++) { line(ctx, x - 19.5 + i * 2.4, deckY - 9, x - 20.5 + i * 2.8, deckY - 17, "#d7ccc8", 1.1); poly(ctx, [[x - 20.5 + i * 2.8, deckY - 17], [x - 22 + i * 2.8, deckY - 14.5], [x - 19 + i * 2.8, deckY - 14.5]], "#cfd8dc", ironDark, 0.4); }
  ellipse(ctx, x + 18, deckY - 1.5, 4.8, 2.2, null, "#c2a77a", 1.6); ellipse(ctx, x + 18, deckY - 3.3, 4.8, 2.2, null, "#c2a77a", 1.6);
  // the weapon on its swivel
  const idle = relaxed(t) ? Math.sin(T * 0.5) * 0.12 : 0, pivotY = deckY - 8;
  rect(ctx, x - 3.4, pivotY, 6.8, 8, "#5d4037", dark, 1);                                              // pedestal
  ctx.save(); ctx.translate(x, pivotY); ctx.rotate(t.angle + idle); ctx.scale(0.76, 0.76);                // the weapon is sized to the deck, not bigger than the tower under it
  const len = 24 + lv * 4, arm = 14 + lv * 2.4, slide = -6 + (len * 0.46 + 6) * r;                    // the slider flies forward on a shot, then is wound back
  rect(ctx, -12, -2.8, len + 12, 5.6, "#a1887f", dark, 1);                                             // the stock
  line(ctx, -11, -0.6, len - 2, -0.6, "rgba(0,0,0,0.3)", 0.9); line(ctx, -11, 1.2, len - 2, 1.2, "rgba(255,255,255,0.2)", 0.8);
  const tx = len * 0.52, torsion = lv === 3 ? "#cfd8dc" : "#e0cfa8";
  for (const s of [-1, 1]) {                                                                           // torsion bundles: twisted rope skeins in iron frames
    rect(ctx, tx - 4, s > 0 ? 2.6 : -10.6, 8, 8, torsion, dark, 0.9);
    for (let k = 0; k < 4; k++) line(ctx, tx - 4 + k * 2.2, s > 0 ? 2.6 : -10.6, tx - 3 + k * 2.2, s > 0 ? 10.6 : -2.6, "rgba(90,60,30,0.55)", 0.9);
    rect(ctx, tx - 5, s > 0 ? 2.2 : -11, 10, 1.8, iron, ironDark, 0.6); rect(ctx, tx - 5, s > 0 ? 8.8 : -2.4, 10, 1.8, iron, ironDark, 0.6);
    ctx.strokeStyle = lv === 1 ? "#6d4c41" : lv === 2 ? "#4e342e" : ironDark; ctx.lineWidth = 3.4 + lv * 0.5; ctx.lineCap = "round";      // the arm sweeps out and forward
    ctx.beginPath(); ctx.moveTo(tx, s * 8); ctx.quadraticCurveTo(tx + 2, s * (arm + 2), tx - 7 + (r > 0 ? 6 : 0), s * arm); ctx.stroke();
  }
  ctx.strokeStyle = "#efebe9"; ctx.lineWidth = 1.1; ctx.lineCap = "round";                            // the string: slack when loosed, taut when wound back
  const armTipX = tx - 7 + (r > 0 ? 6 : 0);
  ctx.beginPath(); ctx.moveTo(armTipX, -arm); ctx.lineTo(slide, 0); ctx.lineTo(armTipX, arm); ctx.stroke();
  rect(ctx, slide - 2, -2.2, 4.5, 4.4, "#8d6e63", dark, 0.7);                                          // the slider
  if (r < 0.6) {                                                                                       // the loaded bolt: long shaft, broad iron head, vanes
    line(ctx, slide, 0, len + 9, 0, "#d7ccc8", 2.4); line(ctx, slide, -0.5, len + 9, -0.5, "rgba(255,255,255,0.4)", 0.8);
    poly(ctx, [[len + 8, -3.4], [len + 17, 0], [len + 8, 3.4]], "#cfd8dc", ironDark, 0.8);
    poly(ctx, [[slide, 0], [slide - 4, -3], [slide - 2, 0], [slide - 4, 3]], lv === 3 ? "#c62828" : "#8d6e63");
  }
  circle(ctx, -9, 0, 3.4, iron, ironDark, 1); line(ctx, -9, 0, -9, -5, ironDark, 1.4); circle(ctx, -9, -5, 1.2, "#8d6e63");   // the winch and its crank
  ctx.restore();
  // a crewman on the deck, behind the weapon, working the winch and looking out now and then
  const dir = facing(t), gx = x - dir * 15, gy = deckY;
  ctx.save(); ctx.translate(gx, gy); ctx.scale(dir, 1);
  const crank = r === 0 && !relaxed(t) ? Math.sin(T * 5) * 1.6 : 0, look = relaxed(t) && Math.sin(T * 0.7) > 0.8;
  line(ctx, -2, 0, -2, -5, "#37474f", 2); line(ctx, 2, 0, 2, -5, "#37474f", 2);
  rect(ctx, -4, -14, 8, 9, lv === 3 ? "#455a64" : "#8d6e63", "#4e342e", 1);
  circle(ctx, look ? 0.6 : 0, -17.5, 3.6, "#ffcc80");
  ctx.fillStyle = lv === 3 ? "#cfd8dc" : "#6d4c41"; ctx.beginPath(); ctx.arc(look ? 0.6 : 0, -18.5, 4, Math.PI, 0); ctx.fill();
  line(ctx, 3, -10, 8, -9 + crank, "#ffcc80", 2.2);
  ctx.restore();
  lantern(x + 23, deckY + 14, x, 22);
  if (lv === 3) flag(x + 22, deckY - 30, 26, "#c62828", x);
}

function drawCannon(t, x, y, lv) {
  const recoil = t.recoil > 0 ? (t.recoil / 0.2) * 6 : 0;
  if (lv === 1) {
    rect(ctx, x - 16, y - 12, 32, 22, "#8d6e63", "#4e342e");
    for (const xx of [-12, -6, 0, 6, 12]) line(ctx, x + xx, y - 12, x + xx, y + 10, "#6d4c41", 1.2);
    for (const xx of [-12, -6, 0, 6, 12]) poly(ctx, [[x + xx - 3, y - 12], [x + xx, y - 16], [x + xx + 3, y - 12]], "#8d6e63", "#4e342e", 1);
  } else {
    const wall = lv === 3 ? "#546e7a" : "#8d8d8d", edge = lv === 3 ? "#263238" : "#424242";
    rect(ctx, x - 18, y - 16, 36, 26, wall, edge);
    for (let i = -18; i < 18; i += 9) rect(ctx, x + i, y - 22, 5, 7, wall, edge);
    if (lv === 3) for (const [rx, ry] of [[-15, -13], [15, -13], [-15, 6], [15, 6]]) circle(ctx, x + rx, y + ry, 1.3, "#b0bec5");
    else bricks(x - 18, y - 16, 36, 26, 2, "#616161");
  }
  if (lv >= 2) for (const wx of [x - 7, x + 7]) { circle(ctx, wx, y - 8, 4.5, "#5d4037", "#3e2723", 1.5); circle(ctx, wx, y - 8, 1.2, "#3e2723"); }
  const len = [15, 21, 23][lv - 1];
  const offsets = lv === 3 ? [-4.5, 4.5] : [0];
  const idleAngle = relaxed(t) ? Math.sin(state.time * 0.5 + x) * 0.15 : 0;    // barrel drifts a little while waiting
  for (const off of offsets) {
    ctx.save();
    ctx.translate(x, y - 14);
    ctx.rotate(t.angle + idleAngle);
    ctx.translate(0, off);
    rect(ctx, -recoil, -4.5, len, 9, "#212121", "#000");
    rect(ctx, -recoil + 3, -5.5, 3, 11, lv === 3 ? "#ffd54f" : "#424242", "#000", 1);
    rect(ctx, len - 4 - recoil, -5.5, 5, 11, lv === 3 ? "#ffd54f" : "#424242", "#000");
    ctx.restore();
  }
  circle(ctx, x, y - 14, lv === 3 ? 9 : 7, "#424242", "#000", 2);
  if (lv >= 2) for (const [dx, dy] of [[-22, 8], [-16, 8], [-19, 3]]) circle(ctx, x + dx, y + dy, 3, "#212121");
  if (lv === 3) flag(x + 20, y - 44, 26, "#c62828", x);
  // Gunner with a torch: shifts his weight, wipes his brow now and then, torch always flickering
  const T = state.time + x * 0.01;
  const dir = facing(t), gx = x - dir * 24, torchUp = t.recoil > 0 ? 6 : 0;
  const bob = Math.sin(T * 2.1) * 0.6, wipe = Math.sin(T * 0.6) > 0.93;
  ctx.save();
  ctx.translate(gx, y + 8 - bob);
  ctx.scale(dir, 1);
  line(ctx, -2, 0, -2, -5 + bob, "#37474f", 2); line(ctx, 2, 0, 2, -5 + bob, "#37474f", 2);
  rect(ctx, -4, -14, 8, 9, lv === 3 ? "#37474f" : "#8d6e63", "#4e342e", 1);
  circle(ctx, 0, -17.5, 3.6, "#ffcc80");
  ctx.fillStyle = lv === 3 ? "#ffd54f" : "#616161"; ctx.beginPath(); ctx.arc(0, -18.5, 4, Math.PI, 0); ctx.fill();
  circle(ctx, 1.4 + Math.sin(T * 0.9) * 0.5, -17.5, 0.7, "#212121");
  if (wipe) line(ctx, -3, -11, -2, -19, "#ffcc80", 2);                        // back arm wipes the brow
  else line(ctx, -3, -11, -6, -6, "#ffcc80", 2);
  line(ctx, 3, -11, 10, -16 - torchUp, "#ffcc80", 2);
  line(ctx, 10, -12 - torchUp, 10, -22 - torchUp, "#5d4037", 2);
  fire(10, -22 - torchUp, 3, x);
  ctx.restore();
}

// =====================================================================
//  BARRACKS
// =====================================================================
function drawBarracks(t, x, y, lv) {
  if (t.specialization) { drawSummoningHall(t, x, y); return; }
  const flat = BARRACKS_MATERIAL_STYLE;
  // The same hall gains dressed stone, buttresses and a second roof tier as it develops.
  masonry(x - 23, y + 4, 46, 8, false, flat);
  if (lv === 1) {
    timber(x - 19, y - 18, 38, 23, flat);
    for (const dx of [-19, 16]) timber(x + dx, y - 20, 3, 27, flat);
  } else {
    masonry(x - 20, y - 23, 40, 30, false, flat);
    for (const dx of [-24, 19]) masonry(x + dx, y - (lv === 3 ? 31 : 16), 6, lv === 3 ? 40 : 25, false, flat);
    insetWindow(x - 16, y - 14, 6, 9);
    insetWindow(x + 10, y - 14, 6, 9);
  }
  rect(ctx, x - 6, y - 6, 12, 14, "#2b3730");
  rect(ctx, x - 5, y - 5, 4, 12, "#795e3d");
  line(ctx, x - 5, y + 2, x - 1, y + 2, "#b08c56", 0.8);
  masonry(x - 9, y + 8, 18, 3, false, flat);
  tiledRoof(x, y - (lv === 1 ? 18 : 23), lv === 3 ? 29 : 25, lv === 1 ? 16 : 19, lv === 1 ? "straw" : lv === 3 ? "stone" : "red", flat);
  if (lv === 3) {
    masonry(x - 8, y - 42, 16, 13, false, flat);
    tiledRoof(x, y - 42, 14, 12, "stone", flat);
    flag(x + 23, y - 48, 21, "#bda05c", x);
  } else if (lv === 2) flag(x + 23, y - 39, 19, "#657d83", x);
  lantern(x + 7, y - 3, x, 21);
  // A fixed chimney vents the kitchen; no unsupported smoke through a solid roof.
  if (lv >= 2) { masonry(x - 14, y - 37, 5, 12, false, flat); smokeColumn(x - 11, y - 38, x * 0.01); }
  for (let i = 0; i < lv; i++) {
    line(ctx, x - 28 + i * 3, y + 7, x - 28 + i * 3, y - 8, "#938367", 1);
    poly(ctx, [[x - 29 + i * 3, y - 8], [x - 28 + i * 3, y - 12], [x - 27 + i * 3, y - 8]], "#b5c3bd");
  }
}
