import { ctx, rect, circle, ellipse, reachOval, poly, line } from "./gfx.js";
import { state } from "../state.js";
import { SPOT_SQUASH, REACH_WIDE } from "../config.js";
import { rng } from "../util.js";
import { addLight } from "./lights.js";
import { masonry as stonework, timber as woodwork, tiledRoof as roofTiles, lantern, insetWindow } from "./tower-materials.js";
import { specializationDef, skillRank, archerHeight, archerSlots, ARCHER_ART_SCALE, falconPerch } from "../towers.js";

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
  // All paths keep the veteran archers' deck and firing positions.
  masonry(x - 20, y - 15, 40, 27, t.specialization === "thorn");
  for (const dx of [-16, 11]) frame(x + dx, y - 57, 5, 44);
  masonry(x - 12, y - 32, 24, 18, t.specialization === "thorn");
  insetWindow(x - 3, y - 26, 6, 9);
  frame(x - 24, y - 58, 48, 6);
  for (const dx of [-22, 20]) frame(x + dx, y - 69, 2, 11);
  line(ctx, x - 22, y - 69, x + 22, y - 69, "#c5ab7c", 1.1);
  if (t.specialization === "falcon") drawRoost(t, x, y);
  else if (t.specialization === "thorn") drawWeavers(t, x, y);
  else drawMoonShrine(t, x, y);
  ctx.restore();
}

function drawRoost(t, x, y) {
  const quarry = skillRank(t, "quarry"), rend = skillRank(t, "talonrend"), pair = skillRank(t, "huntingpair");
  for (const dx of [-26, 23]) timber(x + dx, y - 92, 3, 37);
  timber(x - 25, y - 90, 50, 5);
  tiledRoof(x, y - 91, 32, 20, "red");
  // Individual perches and straw-lined nesting boxes, rather than a floating roof and feather.
  for (const side of [-1, 1]) {
    line(ctx, x + side * 25, y - 72, x + side * 36, y - 72, "#c7aa77", 2.2);
    line(ctx, x + side * 25, y - 64, x + side * 36, y - 72, "#806444", 1.2);
    if (side < 0 || pair) {
      rect(ctx, x + side * 30 - 5, y - 84, 10, 8, "#806347");
      ellipse(ctx, x + side * 30, y - 77, 5, 1.5, "#d7bd86");
      for (let i = 0; i < 4; i++) line(ctx, x + side * 30 - 4 + i * 2, y - 78, x + side * 30 - 2 + i * 2, y - 80, "#bda06a", 0.6);
    }
  }
  lantern(x + 24, y - 43, x, 23, true);
  for (let i = 0; i < quarry; i++) {
    const xx = x - 12 + i * 8;
    rect(ctx, xx - 2, y - 7, 4, 10, "#776349");
    line(ctx, xx - 1, y - 7, xx + 1, y + 2, "#ccb78d", 0.65);
  }
  for (let i = 0; i < rend; i++) {
    line(ctx, x - 24, y - 24 - i * 6, x - 18, y - 24 - i * 6, "#c7b78e", 1);
    poly(ctx, [[x - 21, y - 27 - i * 6], [x - 19, y - 24 - i * 6], [x - 23, y - 24 - i * 6]], "#bbc7be");
  }
  for (let i = 1; i < pair; i++) line(ctx, x + 12, y - 83 + i * 2.5, x + 23, y - 83 + i * 2.5, "#b49b6b", 0.7);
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
  const h = archerHeight(lv), looks = t.looks ?? GHOST_LOOKS;
  if (t.specialization) drawArcherSpecialization(t, x, y);
  else {
    if (lv === 1) {
      for (const dx of [-21, 9]) stone(x + dx, y + 5, 12, 5, true);    // a low footing under each post
      for (const dx of [-17, 13]) beam(x + dx, y - h, 4, h + 5);
      brace(x - 14, y - h + 6, x + 14, y + 2); brace(x + 14, y - h + 6, x - 14, y + 2);
    } else {
      stone(x - 18, y - 16, 36, 27, true);
      for (const dx of [-13, 8]) beam(x + dx, y - h, 5, h - 16);
      if (lv === 3) { stone(x - 14, y - h + 18, 28, h - 34); rect(ctx, x - 3, y - 26, 6, 10, "#27332f", STONE_EDGE, 0.9); }   // the stone core and its window
      else brace(x - 9, y - h + 5, x + 9, y - 18);
    }
    if (lv < 3) {                                                    // a ladder up to the deck (the stone core hides it at tier 3)
      for (const dx of [-3.5, 3.5]) line(ctx, x + dx, y - h + 2, x + dx, y + (lv === 1 ? 9 : -17), WOOD_EDGE, 1);   // down to the grass between the footings, or to the stone base
      for (let yy = y + (lv === 1 ? 5 : -21); yy > y - h + 2; yy -= 6) line(ctx, x - 3.5, yy, x + 3.5, yy, WOOD_EDGE, 1);
    }
    const reach = lv === 3 ? 26 : 23;                                // the deck: wider at tier 3, to carry the roof posts
    beam(x - reach, y - h - 6, reach * 2, 6);
    for (const dx of [-20, 18]) beam(x + dx, y - h - 15, 2.4, 9);    // its rail
    line(ctx, x - 21, y - h - 15, x + 21, y - h - 15, WOOD_EDGE, 2.4); line(ctx, x - 21, y - h - 15.2, x + 21, y - h - 15.2, "#c29c78", 1.2);
    if (lv === 3) {
      for (const dx of [-24, 21]) beam(x + dx, y - h - 44, 3, 38);
      beam(x - 8, y - h - 13, 16, 7);                                // the middle archer's step
      roof(x, y - h - 43, 30, 19, chosen(ROOFS, looks.roof));
    }
    if (lv === 2) pennant(x - 20, y - h - 31, 16, chosen(ROOFS, looks.roof), x);   // the pennant flies the colour the roof will have
    lantern(x + 19, y - h - 2, x, 22, true);
  }
  const dir = Math.cos(t.angle) >= 0 ? 1 : -1, idle = state.time - (t.lastShot ?? -99) > 2.5;
  const dresses = chosen(CREW_DRESSES, looks.dress);
  const slots = archerSlots(lv);
  for (let i = slots.length - 1; i >= 0; i--) {                   // back to front: the third archer stands behind the first two
    const s = slots[i], who = looks.archers[i];
    drawArcherGirl(x + s.dx, y - h - 6 + s.dy, dir, t.shooter === i ? t.anim : 0, chosen(CREW_HAIR, who.hair), chosen(HAIR_STYLES, who.style), dresses[i], t.angle, lv === 3, idle, i * 2.1 + x * 0.01);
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
// A small archer girl standing with her feet at (px, py). anim > 0 = just fired.
// When idle she shifts her weight and lets her bow hang loose.
function drawArcherGirl(px, py, dir, anim, hair, style, dress, angle, fire = false, idle = false, seed = 0) {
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
function stone(x, y, w, h, footing = false) {
  rect(ctx, x, y, w, h, "#b3aea2");
  rect(ctx, x + w * 0.7, y, w * 0.3, h, "#948f84");                  // the shaded side
  const rows = Math.max(1, Math.round(h / 9)), step = h / rows, r = wear(x, y);
  for (let i = 0; i < 2; i++) {                                      // a couple of darker, stained blocks
    const row = Math.floor(r() * rows), bx = x + (row % 2 ? 6 : 12) + Math.floor(r() * Math.max(1, (w - 16) / 12)) * 12;
    rect(ctx, bx, y + row * step, Math.min(12, x + w - bx), step, "rgba(70,62,50,0.16)");
  }
  for (let i = 1; i < rows; i++) line(ctx, x + 1, y + i * step, x + w - 1, y + i * step, "#7f7a70", 0.9);
  for (let row = 0; row < rows; row++) for (let xx = x + (row % 2 ? 6 : 12); xx < x + w - 3; xx += 12) line(ctx, xx, y + row * step + 1, xx, y + (row + 1) * step - 1, "#7f7a70", 0.9);
  let cx = x + w * (0.2 + r() * 0.5), cy = y + 1;                      // a crack wandering down from the top
  for (let i = 0; i < 3; i++) { const nx = cx + (r() - 0.5) * 5, ny = cy + h * (0.12 + r() * 0.12); line(ctx, cx, cy, nx, ny, "#6c675f", 0.8); cx = nx; cy = ny; }
  if (footing) for (let i = 0; i < 3; i++) ellipse(ctx, x + 2 + r() * (w - 4), y + h - 1, 2.5 + r() * 3, 1.4 + r(), "#6f8f4c");   // moss creeping up from the grass
  outline(x, y, w, h, STONE_EDGE, 0.9);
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
function brace(x1, y1, x2, y2) { line(ctx, x1, y1, x2, y2, WOOD_EDGE, 3.3); line(ctx, x1, y1, x2, y2, "#946a4c", 1.8); }
function roof(x, y, halfWidth, height, [tiles, courses, edge]) {                            // a filled gable: swept slopes down to a straight eave
  const gable = new Path2D();
  gable.moveTo(x - halfWidth, y);
  gable.quadraticCurveTo(x - halfWidth * 0.78, y - 2, x - halfWidth * 0.5, y - height * 0.48);
  gable.quadraticCurveTo(x - halfWidth * 0.16, y - height * 0.87, x, y - height);
  gable.quadraticCurveTo(x + halfWidth * 0.16, y - height * 0.87, x + halfWidth * 0.5, y - height * 0.48);
  gable.quadraticCurveTo(x + halfWidth * 0.78, y - 2, x + halfWidth, y);
  gable.closePath();
  ctx.fillStyle = tiles; ctx.fill(gable);
  ctx.save(); ctx.clip(gable);                                       // a few weathered tiles
  for (let i = 0, r = wear(x, y); i < 4; i++) rect(ctx, x + (r() - 0.5) * halfWidth * 1.3, y - height * (0.08 + r() * 0.6), 4 + r() * 3, 3, i % 2 ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.13)");
  ctx.restore();
  for (const f of [0.42, 0.72]) {                                    // two courses of tiles
    const hw = halfWidth * f * 0.9, yy = y - height * (1 - f);
    line(ctx, x - hw, yy, x + hw, yy, courses, 0.9);
  }
  ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.lineJoin = "round"; ctx.stroke(gable);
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

export function drawArcherAir(tower) {
  if (!tower.falcons?.length && !tower.moonMarks?.size) return;
  ctx.save();
  for (const [index, bird] of (tower.falcons || []).entries()) {
    const flying = bird.target || bird.returning;
    const aim = bird.target || falconPerch(tower, index);
    const angle = flying ? Math.atan2(aim.y - bird.y, aim.x - bird.x) : 0;
    const wing = flying ? 5 + Math.sin(bird.phase) * 5 : 2;
    ctx.save(); ctx.translate(bird.x, bird.y); ctx.rotate(angle); ctx.scale(ARCHER_ART_SCALE, ARCHER_ART_SCALE);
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
