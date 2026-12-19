import { ctx, withCtx, createCanvas, HEALTH_BAR, rect, circle, ellipse, reachOval, poly, line, shadow, bodyShadow, airShadow } from "./gfx.js";
import { state } from "../state.js";
import { SPOT_SQUASH, REACH_WIDE, LEGEND_TINT, ORDER_TINT } from "../config.js";
import { xpToNext, RETURN_TIME, healRange } from "../legend.js";
import { addLight, lights } from "./lights.js";

const ACCENT = { april: "#9fa8da", avril: "#f48fb1", ember: "#ffab91", willow: "#aed581", meilin: "#b2ebf2", adrien: "#ffe082" };
const RING = { april: "rgba(159,168,218,0.28)", avril: "rgba(244,143,177,0.25)", ember: "rgba(255,171,145,0.25)", willow: "rgba(174,213,129,0.25)", meilin: "rgba(178,235,242,0.28)", adrien: "rgba(255,224,130,0.28)" };
// Each legend's halo: its colour and how strong it is drawn. Tuned so all six stand out about equally: the dark
// and the grass-like colours are lightened and strengthened, the bright ones held back
const HALO = { april: ["#9fa8ff", 1.2], avril: ["#f06292", 1], adrien: ["#ffd54f", 0.72], ember: ["#ff7043", 0.9], willow: ["#d4ff7a", 0.9], meilin: ["#80deea", 0.72] };
const BAR = { april: "#5c6bc0", avril: "#f06292", ember: "#ff7043", willow: "#8bc34a", meilin: "#4dd0e1", adrien: "#ffca28" };
const ORDER_MARK = 0.5;                                            // seconds the mark of a fresh move order shows
const LEGEND_SCALE = 0.58;                                         // legends and their companions: a legend stands about 21 world pixels to the top of the head, as the towers' crews do
const STRIDE = 6, PLANTED = 0.3;                                 // a running legend's foot reaches this far ahead and behind, and is on the ground for this share of its turn
const legendScale = (h) => h.kind === "adrien" ? 0.66 : LEGEND_SCALE;   // Adrien, the paladin, is a little bigger than the rest
const COMPANION_SCALE = { lion: 0.66, dragon: 0.72, bear: 0.8, loong: 0.8 };   // the big beasts keep their bulk beside the smaller legends; the dog and the eagle are sized with theirs
const companionScale = (g) => COMPANION_SCALE[g.def.kind] ?? LEGEND_SCALE;
// Where every legend's head sits. It holds still while the chest and shoulders breathe: a head rising and falling by a
// fraction of a pixel slides its hairline, a long level edge of dark on pale, across the pixel rows, and the line pulses.
const HEAD_Y = -18;

// Scale artwork around its anchor without changing movement, attack ranges or hit areas.
function scaleLegendAt(x, y, scale = LEGEND_SCALE) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
}

const RETURN_RX = 13, RETURN_DROP = 11;   // the return marker: half its width, and how far below the legend's position their feet stand in it

// Light rising from the return marker's edge. The far half is drawn behind the legend and the near half in front.
function returnGlow(h, tall, strength, near) {
  const x = h.spawn.x, y = h.spawn.y + RETURN_DROP, rx = RETURN_RX, ry = rx * SPOT_SQUASH, tint = LEGEND_TINT[h.kind], from = near ? 0 : Math.PI;
  const glow = ctx.createLinearGradient(0, y + ry, 0, y - ry - tall);
  glow.addColorStop(0, tint); glow.addColorStop(1, tint + "00");
  ctx.globalAlpha = strength; ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, from, from + Math.PI);
  ctx.ellipse(x, y - tall, rx, ry, 0, from + Math.PI, from, true);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
}

// A legend's art sets its own transparency as it draws, so to fade the whole figure it is drawn into a scratch
// canvas and copied back faded. Lights it registers meanwhile are moved to where it really stands.
const scratch = createCanvas(), sctx = scratch.getContext("2d");
function drawFaded(alpha, drawFn) {
  const m = ctx.getTransform(), half = Math.ceil(70 * Math.hypot(m.a, m.b)), full = half * 2, lit = lights.length;
  if (scratch.width !== full || scratch.height !== full) { scratch.width = full; scratch.height = full; }
  else { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, full, full); }
  sctx.setTransform(m.a, m.b, m.c, m.d, half, half);
  withCtx(sctx, drawFn);
  for (let i = lit; i < lights.length; i++) { lights[i].x += m.e - half; lights[i].y += m.f - half; }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha;
  ctx.drawImage(scratch, Math.round(m.e) - half, Math.round(m.f) - half);
  ctx.restore();
}

// Where a legend has been sent: four curved arrows sweep onto the spot from all sides when the order is given, then fade.
// Painted on the ground by themselves (not with the legend, whose picture is scaled about their own feet), so they
// stay exactly where they were put
const orderTint = (h) => ORDER_TINT[h.kind] || ACCENT[h.kind] || "#90caf9";   // one colour per legend for everything that marks their orders
export function drawOrderMark(h) {
  if (h.hp <= 0) return;
  const fresh = h.ordered && state.time - h.ordered.at < ORDER_MARK;           // the arrows of a new order are still playing
  if (h.moveTo && !fresh) {                                                   // on their way: a small pulsing target where they are headed, once the arrows are done and until they arrive or are told otherwise
    ctx.globalAlpha = h.ordered ? Math.min(1, (state.time - h.ordered.at - ORDER_MARK) / 0.12) : 1;   // it fades in
    const accent = orderTint(h), pulse = 4 + Math.sin((state.time * 1000) / 150) * 2;
    // Thin lines, laid exactly on the screen's pixels: a hairline that straddles two pixels turns into a blurred, dimmer one
    const res = ctx.getTransform().a, snap = (v) => (Math.round(v * res - res / 2) + res / 2) / res;
    const mx = snap(h.moveTo.x), my = snap(h.moveTo.y);
    ellipse(ctx, mx, my, pulse, pulse * SPOT_SQUASH, null, accent, 1.2);
    line(ctx, mx - 7, my, mx + 7, my, accent, 1);
    line(ctx, mx, my - 7 * SPOT_SQUASH, mx, my + 7 * SPOT_SQUASH, accent, 1);
    ctx.globalAlpha = 1;
  }
  if (!fresh) return;
  const { x, y } = h.ordered, t = (state.time - h.ordered.at) / ORDER_MARK, tint = orderTint(h);
  // Four curved arrows sweep in on the spot from all sides: each is drawn along an arc (up, over and down), its
  // head leading and its tail following and thinning out, until the whole of it has run into the ground there
  const ARC = 11, FAR = 24, NEAR = 1.5, FLIGHT = 0.62, TRAIL = 0.3, STEPS = 12;   // how high they arc, where they start and land, the share of the time the head and then the tail are behind it
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return 1 - (1 - u) ** 3; };   // fast off the mark, easing into the ground
  const head = ease(t / FLIGHT), tail = ease((t - TRAIL) / FLIGHT);
  const fade = Math.min(1, t * 8) * Math.min(1, (1 - t) * 4);
  if (t > FLIGHT) {                                                            // the ripple where they land
    const u = (t - FLIGHT) / (1 - FLIGHT);
    ctx.globalAlpha = 0.7 * (1 - u);
    ellipse(ctx, x, y, 6 + 16 * u, (6 + 16 * u) * SPOT_SQUASH, null, tint, 1.4);
  }
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let k = 0; k < 4; k++) {
    const dx = Math.cos(k * Math.PI / 2), dy = Math.sin(k * Math.PI / 2) * SPOT_SQUASH;     // which side it comes from, on the foreshortened ground
    const at = (f, flat) => { const reach = FAR - (FAR - NEAR) * f; return [x + dx * reach, y + dy * reach - (flat ? 0 : 4 * ARC * f * (1 - f))]; };   // steady across the ground: with the rise and fall that makes a parabola
    for (let i = 0; i < STEPS; i++) {                                                        // the body, tail to head: thicker and stronger toward the head
      const u0 = i / STEPS, u1 = (i + 1) / STEPS, p0 = at(tail + (head - tail) * u0), p1 = at(tail + (head - tail) * u1);
      const g0 = at(tail + (head - tail) * u0, true), g1 = at(tail + (head - tail) * u1, true);
      ctx.globalAlpha = fade * 0.16 * u1;
      line(ctx, g0[0], g0[1] + 1, g1[0], g1[1] + 1, "#0a0f08", 1.5);                          // its shadow on the ground
      ctx.globalAlpha = fade * (0.15 + 0.85 * u1);
      line(ctx, p0[0], p0[1], p1[0], p1[1], tint, 0.7 + 1.1 * u1);
    }
    if (head - tail > 0.04) {                                                                // the head, turned along the curve
      const [hx, hy] = at(head), [bx, by] = at(head - 0.02), l = Math.hypot(hx - bx, hy - by) || 1, vx = (hx - bx) / l, vy = (hy - by) / l;
      ctx.globalAlpha = fade;
      poly(ctx, [[hx + vx * 3.4, hy + vy * 3.4], [hx - vx * 4 - vy * 2.7, hy - vy * 4 + vx * 2.7], [hx - vx * 4 + vy * 2.7, hy - vy * 4 - vx * 2.7]], tint);
    }
  }
  ctx.globalAlpha = 1;
}

// Draws whichever legend is in play. Shared: selection ring, movement animation, bars and badges.
export function drawLegend(h) {
  if (h.hp <= 0) {                                                            // where they will return: the HUD badge's countdown, lying on the ground
    const x = h.spawn.x, y = h.spawn.y + RETURN_DROP, tint = LEGEND_TINT[h.kind], rx = RETURN_RX, ry = rx * SPOT_SQUASH;
    ellipse(ctx, x, y, rx, ry, "rgba(22,25,33,0.7)");
    ctx.globalAlpha = 0.18; ellipse(ctx, x, y, rx, ry, tint);
    ctx.globalAlpha = 0.55; ellipse(ctx, x, y, rx, ry, null, tint, 0.8);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = tint; ctx.lineWidth = 1.4;                              // the clock: the edge fills clockwise from the top as the wait runs out
    ctx.save(); ctx.lineCap = "butt";                                         // square ends, like the badge's
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + (1 - h.respawn / h.def.respawn) * Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = tint; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(Math.ceil(h.respawn), x, y);
    return;
  }

  const accent = ACCENT[h.kind] || "#90caf9";
  { const [tint, strength] = HALO[h.kind] || [accent, 1], halo = ctx.createRadialGradient(h.x, h.y - 3, 3, h.x, h.y - 3, 25);   // a soft halo of the legend's colour behind the figure, so they are easy to find in a crowd
    const alpha = (a) => Math.round(Math.min(1, a * strength) * 255).toString(16).padStart(2, "0");
    halo.addColorStop(0, tint + alpha(0.85)); halo.addColorStop(0.55, tint + alpha(0.45)); halo.addColorStop(1, tint + "00");
    circle(ctx, h.x, h.y - 3, 25, halo); }
  if (h.selected) {
    ellipse(ctx, h.x, h.y + 11, 13, 13 * SPOT_SQUASH, RING[h.kind] || RING.april, LEGEND_TINT[h.kind] || accent, 1.4);   // lies on the ground like the build pads, in the legend's own strong colour
  }
  if (h.def.healRange) {                                                      // Avril's healing aura
    const breath = Math.sin(state.time * 2);
    ctx.globalAlpha = 0.22 + breath * 0.03;
    reachOval(ctx, h.x, h.y + 6, healRange(h), accent);
    ctx.globalAlpha = 0.28 + breath * 0.16;
    reachOval(ctx, h.x, h.y + 6, healRange(h), null, accent, 1);        // a faint edge that breathes
    for (let i = 0; i < 12; i++) {                                          // healing crosses of all sizes rise from the ground, ever more of them toward the rim
      const turn = state.time * 0.4 + i / 12, rise = turn % 1, lap = Math.floor(turn), a = i * 2.4 + lap * 1.7;
      const spread = healRange(h) * REACH_WIDE * (0.95 - 0.75 * (((i + lap * 3) * 0.37) % 1) ** 3);
      const arm = 1.5 + ((i * 0.61 + lap * 0.29) % 1) * 1.5;
      const x = h.x + Math.cos(a) * spread, y = h.y + 6 + Math.sin(a) * spread * SPOT_SQUASH - rise * 18;
      ctx.globalAlpha = Math.sin(rise * Math.PI);
      line(ctx, x - arm, y, x + arm, y, accent, 0.8); line(ctx, x, y - arm, x, y + arm, accent, 0.8);
    }
    ctx.globalAlpha = 1;
  }
  if (h.def.root) {                                                           // Willow's vine reach, brightest right after a cast
    ctx.globalAlpha = 0.05 + (h.cast > 0 ? h.cast * 0.25 : 0);
    reachOval(ctx, h.x, h.y + 6, h.def.root.range, "#aed581");
    ctx.globalAlpha = 1;
  }

  if (h.charge) {                                                             // Adrien's charge: a golden streak and dust behind him
    for (const p of h.charge.trail) { ctx.globalAlpha = (1 - p.t / 0.25) * 0.35; circle(ctx, p.x, p.y - 8, 9 * (1 - p.t / 0.25) + 2, "#ffe082"); }
    ctx.globalAlpha = 1;
  }
  const arriving = h.arrive > 0 ? h.arrive / RETURN_TIME : 0;                 // 1 the moment they return, falling to 0
  const glowTall = 46 * Math.min(1, (1 - arriving) / 0.35), glowStrength = Math.min(1, arriving * 1.6) * 0.6;   // the light shoots up, then fades
  if (arriving) returnGlow(h, glowTall, glowStrength, false);
  scaleLegendAt(h.x, h.y + 12, legendScale(h));
  const run = Math.min(1, h.speedNow / h.def.speed);
  // A run: each foot in turn is set down ahead, stays where it is planted while the body passes over it, then lifts and swings forward,
  // with both off the ground between. The stride is as long as the way lies across the screen: heading up or down it, the feet step in place.
  // Slowing down she takes slower steps, not shorter ones, so her feet keep their hold on the ground until she is all but still.
  const floats = h.def.floats;                                                // one who glides a little above the ground, leaning into her way, her feet and her clothes trailing
  const stride = Math.min(1, run * 4), reach = STRIDE * stride * (h.speedNow > 1 ? Math.abs(h.vx) / h.speedNow : 0);
  const foot = (lead) => {
    const u = (((h.phase / (2 * Math.PI) + lead) % 1) + 1) % 1, t = (u - PLANTED) / (1 - PLANTED);
    return u < PLANTED ? [reach * (1 - 2 * u / PLANTED), 0] : [-reach * Math.cos(Math.PI * t), -Math.sin(Math.PI * t) * 3 * stride];
  };
  const anim = {
    run,
    sw: Math.sin(h.phase) * (floats ? 1.2 : 3.5) * run,
    hem: Math.sin(h.phase) * 2 * (floats ? run : stride),                     // a skirt swings with the steps under it, as widely while she slows as at a run: it is all that shows of them
    feet: floats ? [[-1.5 * run, 0], [-2.6 * run, -0.7 * run]] : [foot(0), foot(0.5)],
    bob: floats ? 3 + Math.sin(state.time * 2.4) * 0.8 : (1 - Math.cos(2 * h.phase - PLANTED * 2 * Math.PI)) * 0.9 * stride,   // a runner is lowest over a planted foot, highest in the air between steps
    lean: run * (floats ? 0.19 : 0.14),
    breathe: (1 - run) * Math.sin(state.time * 2.2) * 0.4,
    lunge: h.swing > 0 ? Math.sin((h.swing / 0.25) * Math.PI) * 3 : 0,
  };
  if (run > 0.3 && !floats) {                                                 // dust kicked up behind a runner
    const k = (h.phase / Math.PI) % 1;
    ctx.globalAlpha = 0.2 * (1 - k) * run;
    circle(ctx, h.x - h.face * (6 + k * 10), h.y + 12, 2 + k * 4, "#d7ccc8");
    ctx.globalAlpha = 1;
  }
  shadow(ctx, h.x, h.y + 12, 9 - anim.bob * 0.3, 3.5, 22);

  ctx.save();
  ctx.translate(h.x + h.face * anim.lunge, h.y - anim.bob);
  ctx.scale(Math.sign(h.face || 1) * Math.max(0.2, Math.abs(h.face)), 1);
  ctx.rotate(anim.lean);
  const body = () => ({ april: drawApril, avril: drawAvril, ember: drawEmber, willow: drawWillow, meilin: drawMeiLin, adrien: drawAdrien }[h.kind] || drawApril)(h, anim);
  if (arriving) drawFaded(1 - arriving, body); else body();                   // a returning legend turns from translucent to solid
  ctx.restore();
  ctx.restore();

  if (arriving) returnGlow(h, glowTall, glowStrength, true);
  if (h.levelFlash > 0) {
    ctx.globalAlpha = h.levelFlash / 1.2 * 0.6;
    circle(ctx, h.x, h.y - 1, 16 + (1.2 - h.levelFlash) * 15, null, "#80deea", 2.4);
    ctx.globalAlpha = 1;
  }
  const w = 19, x = h.x - w / 2 + 2.2, y = h.y - 43 * legendScale(h);              // bars and badge sized to the figure, and still readable
  rect(ctx, x, y, w, HEALTH_BAR, "#222");
  rect(ctx, x, y, w * (h.hp / h.maxHp), HEALTH_BAR, BAR[h.kind] || "#42a5f5");
  rect(ctx, x, y + 3.2, w, 1.4, "#222");
  rect(ctx, x, y + 3.2, w * Math.min(1, h.xp / xpToNext(h)), 1.4, "#80deea");
  circle(ctx, x - 4.4, y + 2.3, 4.4, "#263238", "#80deea", 0.9);
  ctx.fillStyle = "#e0f7fa"; ctx.font = "bold 6px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(h.level, x - 4.4, y + 2.6);
}

// Aim angle toward h.aim in the legend's local (flipped) space, clamped so arms stay sensible
function aimAngle(h) {
  const dx = (h.aim.x - h.x) * Math.sign(h.face || 1), dy = h.aim.y - h.y;
  return Math.max(-0.7, Math.min(0.7, Math.atan2(dy, Math.abs(dx))));
}

// ---------- April: knight in silver armour with sword and shield ----------
function drawApril(h, a) {
  const { run, sw, breathe, feet: [L, R] } = a;
  const T = state.time;
  const navy = "#1a237e", sapphire = "#3949ab", silver = "#cfd8dc", silverDark = "#78909c", leather = "#4e342e", hair = "#6d2f1f", hairLight = "#9c4a2e", skin = "#ffe0b2";
  // A short sapphire half-cape over the left shoulder, streaming out when she runs
  const flow = 1 + run * 5 + Math.sin(h.phase * 0.5) * run * 1.5;
  poly(ctx, [[-6, -13 - breathe], [-1, -13 - breathe], [-3 - flow, 2 + run * 2], [-11 - flow, -1 + run * 3]], sapphire, navy, 0.8);
  line(ctx, -3 - flow, 2 + run * 2, -11 - flow, -1 + run * 3, silver, 1);                                  // silver hem
  // Long legs in fitted dark breeches and tall riding boots
  line(ctx, -3, 3, -3 + L[0], 11 + L[1], navy, 3.2); line(ctx, 3, 3, 3 + R[0], 11 + R[1], navy, 3.2);
  rect(ctx, -5.5 + L[0], 7 + L[1], 5, 6, leather); rect(ctx, 0.5 + R[0], 7 + R[1], 5, 6, leather);
  line(ctx, -5.5 + L[0], 7 + L[1], -0.5 + L[0], 7 + L[1], silverDark, 1); line(ctx, 0.5 + R[0], 7 + R[1], 5.5 + R[0], 7 + R[1], silverDark, 1);   // boot cuffs
  // Fitted midnight coat with a high collar and silver frogging; a laced leather corset-belt at the waist
  poly(ctx, [[-5.5, -12 - breathe], [5.5, -12 - breathe], [5, 4], [-5, 4]], navy, "#0d1545", 0.8);
  for (const fy of [-9, -6, -3]) { line(ctx, -2.5, fy - breathe * 0.5, 2.5, fy - breathe * 0.5, silver, 0.9); circle(ctx, -2.8, fy - breathe * 0.5, 0.7, silver); circle(ctx, 2.8, fy - breathe * 0.5, 0.7, silver); }
  poly(ctx, [[-3, -12 - breathe], [3, -12 - breathe], [1.5, -9 - breathe], [-1.5, -9 - breathe]], skin);  // the V of the open collar
  poly(ctx, [[-5.5, -12.5 - breathe], [-2.5, -12.5 - breathe], [-1, -9.5 - breathe]], silver); poly(ctx, [[5.5, -12.5 - breathe], [2.5, -12.5 - breathe], [1, -9.5 - breathe]], silver);   // high collar, silver-lined
  rect(ctx, -5.5, 0, 11, 4, leather); for (let i = -1; i <= 1; i++) line(ctx, i * 1.5 - 0.8, 0.5, i * 1.5 + 0.8, 3.5, silverDark, 0.6);   // corset lacing
  // One silver pauldron on the sword arm; a slim steel vambrace on the other
  ellipse(ctx, 6, -12 - breathe, 4, 2.6, silver, silverDark, 0.8);
  // Hair: dark auburn, swept into a high ponytail tied with a sapphire ribbon, swinging as she moves
  const swing = Math.sin(h.phase - 0.8) * 3 * run + Math.sin(T * 1.8) * 0.5;
  poly(ctx, [[-2, -25 - breathe], [-7 - run * 2, -20 - breathe + swing], [-9 - run * 3, -11 + swing * 1.4], [-6 - run * 2, -8 + swing * 1.6], [-4, -14 - breathe]], hair, "#4a1f12", 0.6);
  line(ctx, -4.5, -22 - breathe, -7.5 - run * 2.5, -12 + swing * 1.3, hairLight, 1);                     // a glossy strand
  const fy = HEAD_Y;
  circle(ctx, -0.4, fy - 0.1, 5.2, hair);                                                                  // the back of the head: the same round head as every legend, only a rim of hair showing behind the face
  circle(ctx, 0, fy, 5, skin);                                                                             // face
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.07, Math.PI * 1.93); ctx.fill();   // the hair over the crown, ending above the fringe's lower edge: one clean hairline, not a hair's-width sliver below it that flickers as she breathes
  poly(ctx, [[-5.3, fy - 1.2], [-3, fy - 5.5], [0.5, fy - 3.5], [2, fy - 6], [5.3, fy - 1.2]], hair);       // side-parted fringe
  ellipse(ctx, -1.5, fy - 6.2, 3, 2.2, hair);                                                              // the knot of the ponytail
  poly(ctx, [[-5.4, fy - 1.3], [-5.4, fy - 2.9], [0, fy - 3.9], [5.4, fy - 2.9], [5.4, fy - 1.3], [0, fy - 2.1]], silver, silverDark, 0.5);   // a silver band across her brow ...
  poly(ctx, [[0, fy - 4.3], [1.1, fy - 3], [0, fy - 1.7], [-1.1, fy - 3]], sapphire, navy, 0.4);           // ... with a sapphire at its centre
  circle(ctx, 3.6, fy + 1.2, 0.6, silver);                                                                 // a small silver earring
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.6, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;                // soft shade under the chin
  // Off hand: gloved, held back for balance like a duellist, with a steel vambrace
  const armSwing = -sw * 0.8;
  line(ctx, -5, -9, -10 + armSwing, -4, navy, 2.6); line(ctx, -8 + armSwing, -6, -10 + armSwing, -4, silver, 2.2); circle(ctx, -10.5 + armSwing, -3.5, 1.4, leather);
  // Sword arm and a slender silver blade with a swept guard; lunges forward on a strike, else held low and ready
  if (h.swing > 0) {
    line(ctx, 5, -9, 11, -11, navy, 2.6); circle(ctx, 11.5, -11, 1.4, leather);
    poly(ctx, [[9.5, -12.5], [13.5, -12.5], [13.5, -9.5], [9.5, -9.5]], silver, silverDark, 0.5);        // swept guard
    line(ctx, 13, -11, 30, -17, "#eceff1", 2); line(ctx, 13, -11, 30, -17, "#fff", 0.6);                 // blade with a bright edge
  } else {
    line(ctx, 5, -9, 9 - armSwing, -2, navy, 2.6); circle(ctx, 9.5 - armSwing, -1.5, 1.4, leather);
    poly(ctx, [[7.5 - armSwing, -3], [11.5 - armSwing, -3], [11.5 - armSwing, 0], [7.5 - armSwing, 0]], silver, silverDark, 0.5);
    line(ctx, 9.5 - armSwing, -1, 14.5 - armSwing, 14, "#eceff1", 2); line(ctx, 9.5 - armSwing, -1, 14.5 - armSwing, 14, "#fff", 0.6);
    circle(ctx, 9.5 - armSwing, -4.5, 1, "#64b5f6");                                                      // sapphire pommel
  }
}

// ---------- Avril: archer in a rose gown with a longbow ----------
function drawAvril(h, a) {
  const { run, sw, hem, breathe, feet: [L, R] } = a;
  const T = state.time;
  if (!h.aim) {
    ctx.save();
    ctx.translate(-4, -7);
    ctx.rotate(-0.3);
    const r = 17, span = 1.1, cxB = -11;
    ctx.strokeStyle = "#4e342e"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(cxB, 0, r, -span, span); ctx.stroke();
    ctx.strokeStyle = "#d7a86e"; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.arc(cxB, 0, r, -span, span); ctx.stroke();
    const bx = cxB + r * Math.cos(span), by = r * Math.sin(span);
    circle(ctx, bx, -by, 1.3, "#fff"); circle(ctx, bx, by, 1.3, "#fff");
    line(ctx, bx, -by, bx, by, "#fce4ec", 0.9);
    line(ctx, cxB + r, -3, cxB + r, 3, "#f06292", 2.4);
    ctx.restore();
  }
  ellipse(ctx, -3 + L[0], 11 + L[1], 3, 1.5, "#ad1457");
  ellipse(ctx, 3 + R[0], 11 + R[1], 3, 1.5, "#ad1457");
  poly(ctx, [[-3, -2], [3, -2], [8 + hem, 12], [-8 - hem, 12]], "#fce4ec", "#f48fb1", 0.8);
  for (const px of [-5, 0, 5]) line(ctx, px * 0.6, -1, px * 1.5 + hem * (px / 5), 11.5, "#f8bbd0", 0.8);
  const sheen = ctx.createLinearGradient(-9, 0, 9, 0);
  sheen.addColorStop(0, "#ec407a"); sheen.addColorStop(0.45, "#f8bbd0"); sheen.addColorStop(1, "#ec407a");
  poly(ctx, [[-4, -10 - breathe], [4, -10 - breathe], [7 + hem, 10], [2 + hem * 0.5, 7], [-2 - hem * 0.5, 7], [-7 - hem, 10]], sheen, "#ad1457", 1);
  line(ctx, -6.5 - hem, 9, -2 - hem * 0.5, 6.5, "#ffd54f", 1.2); line(ctx, 6.5 + hem, 9, 2 + hem * 0.5, 6.5, "#ffd54f", 1.2);
  for (const [ex, ey] of [[-3, 1], [2.5, 3], [-1, 5]]) circle(ctx, ex, ey, 0.9, "#ffd54f");
  poly(ctx, [[-4, -11 - breathe], [4, -11 - breathe], [3.5, -2], [-3.5, -2]], "#f48fb1", "#ad1457", 1);
  ctx.fillStyle = "#ffe0b2"; ctx.beginPath(); ctx.arc(-1.8, -11 - breathe, 1.9, Math.PI, 0); ctx.arc(1.8, -11 - breathe, 1.9, Math.PI, 0); ctx.fill();
  line(ctx, -3.5, -2, 3.5, -2, "#ffd54f", 1.5);
  line(ctx, 0, -9 - breathe, 0, -3, "#ffd54f", 0.8);
  circle(ctx, 0, -2.5, 1.8, "#e91e63", "#ad1457", 0.6); circle(ctx, 0, -2.5, 0.8, "#f8bbd0");
  ellipse(ctx, -5, -11 - breathe, 3, 2.2, "#f8bbd0", "#ad1457", 0.8);
  ellipse(ctx, 5, -11 - breathe, 3, 2.2, "#f8bbd0", "#ad1457", 0.8);
  for (let i = -2; i <= 2; i++) circle(ctx, i * 1.3, -10.5 - breathe + Math.abs(i) * 0.3 + 1.2, 0.6, "#ffffff");
  rect(ctx, -8, -16, 3.5, 10, "#6d4c41", "#3e2723", 0.8);
  for (const qx of [-7.5, -6]) line(ctx, qx, -16, qx, -20, "#e0f7fa", 1);
  circle(ctx, -7.5, -20.5, 1, "#80deea"); circle(ctx, -6, -20.5, 1, "#80deea");
  const hairSwing = Math.sin(h.phase - 0.6) * 2 * run + Math.sin(T * 1.5) * 0.4;
  poly(ctx, [[-4, -22], [-7 - run * 3, -14 + hairSwing], [-9 - run * 4, -4 + hairSwing], [-7 - run * 3, 2 + hairSwing * 1.3], [-4, -2], [-3, -8]], "#4e342e", "#2b1b14", 0.8);
  line(ctx, -5.5, -18, -7.5 - run * 3, -6 + hairSwing, "#8d6e63", 1.2);
  for (const wy of [-4, 0]) circle(ctx, -7.5 - run * 3.5, wy + hairSwing, 1.6, "#4e342e");
  poly(ctx, [[-5, -9], [-7, -11], [-8.5, -8.5], [-6.5, -7]], "#80deea", "#00acc1", 0.6);
  const fy = HEAD_Y;
  circle(ctx, 0, fy, 5, "#ffe0b2");                                                                         // the same round face as the other legends
  ctx.fillStyle = "#4e342e"; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.03, Math.PI * 1.97); ctx.fill();
  line(ctx, -4.8, fy - 1.5, -1.4, fy - 4.3, "#6d4c41", 1);
  poly(ctx, [[-5.4, fy - 2.2], [-5.4, fy - 3.8], [-3.3, fy - 6.8], [-1.7, fy - 4.5], [0, fy - 8.4], [1.7, fy - 4.5], [3.3, fy - 6.8], [5.4, fy - 3.8], [5.4, fy - 2.2]], "#ffd54f", "#f9a825", 0.7);   // a tiara right across her head: a band and three points
  circle(ctx, 0, fy - 5.4, 1.2, "#f06292", "#ad1457", 0.4);
  circle(ctx, -3.3, fy - 4.4, 0.6, "#ffffff"); circle(ctx, 3.3, fy - 4.4, 0.6, "#ffffff");
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.5, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;          // soft shade under the chin
  const sp = (T * 0.7) % 1;
  if (sp < 0.5) { ctx.globalAlpha = Math.sin(sp * Math.PI * 2) * 0.8; const sx = -6 + Math.sin(T * 3) * 6, sy = -6 - sp * 16; line(ctx, sx - 2, sy, sx + 2, sy, "#fff", 1); line(ctx, sx, sy - 2, sx, sy + 2, "#fff", 1); ctx.globalAlpha = 1; }
  const armSwing = -sw * 0.8;
  if (h.aim && h.hp > 0) {
    ctx.save();
    ctx.translate(2, -10);
    ctx.rotate(aimAngle(h));
    const drawn = h.shoot > 0.2 || h.bowCd < 0.25;
    line(ctx, 0, 0, 9, 0, "#ffe0b2", 2.5);
    ctx.strokeStyle = "#d7a86e"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(9, 0, 9, -1.25, 1.25); ctx.stroke();
    const ex = 9 + 9 * Math.cos(1.25), ey = 9 * Math.sin(1.25);
    ctx.strokeStyle = "#fce4ec"; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(ex, -ey);
    if (drawn) ctx.lineTo(1, 0); ctx.lineTo(ex, ey); ctx.stroke();
    if (drawn) {
      line(ctx, 1, 0, 19, 0, "#cfd8dc", 1.3);
      circle(ctx, 20, 0, 3, "rgba(128,222,234,0.7)"); circle(ctx, 20, 0, 1.4, "#e0f7fa");
      line(ctx, -2, -1, 0, 0, "#ffe0b2", 2.2);
    }
    ctx.restore();
  } else if (h.swing > 0) {
    line(ctx, 4, -9, 10, -12, "#ffe0b2", 2.5);
    line(ctx, 10, -12, 18, -15, "#eceff1", 2);
  } else {
    line(ctx, 4, -9, 7 - armSwing, -2, "#ffe0b2", 2.5);
    line(ctx, -4, -9, -7 + armSwing, -2, "#ffe0b2", 2.5);
  }
}

// ---------- Candice: young fire mage in a crimson robe with a flame-tipped staff ----------
function drawEmber(h, a) {
  const { run, sw, hem, breathe, feet: [L, R] } = a;
  const T = state.time;
  const casting = h.shoot > 0, aiming = !!h.aim;
  // Boots
  ellipse(ctx, -3 + L[0], 11 + L[1], 3, 1.6, "#4e342e");
  ellipse(ctx, 3 + R[0], 11 + R[1], 3, 1.6, "#4e342e");
  // Robe: crimson with an orange hem that seems to glow, gold trim and sash
  const robe = ctx.createLinearGradient(0, -12, 0, 12);
  robe.addColorStop(0, "#b71c1c"); robe.addColorStop(0.7, "#d84315"); robe.addColorStop(1, "#ff8f00");
  const trail = -2.5 * run;                                                   // the hem streams out behind her as she glides
  poly(ctx, [[-4, -11 - breathe], [4, -11 - breathe], [8 + hem + trail, 12], [-8 - hem + trail, 12]], robe, "#7f0000", 1);
  for (const [fx, fy] of [[-5, 9], [0, 11], [5, 9]]) poly(ctx, [[fx - 2 + trail, 12], [fx + trail * 0.8, fy - 3 + Math.sin(T * 9 + fx) * 1.2], [fx + 2 + trail, 12]], "#ffb300");   // flame pattern on the hem
  rect(ctx, -4.5, -2, 9, 2.2, "#ffd54f");
  circle(ctx, 0, -1, 1.3, "#ff6f00");
  line(ctx, 0, -10 - breathe, 0, -3, "#ffd54f", 0.8);
  ellipse(ctx, -5, -11 - breathe, 3, 2.2, "#c62828", "#7f0000", 0.8);   // puffed sleeves
  ellipse(ctx, 5, -11 - breathe, 3, 2.2, "#c62828", "#7f0000", 0.8);
  // Auburn hair, loose and a little wild, with a side plait
  const hs = Math.sin(h.phase - 0.5) * 2 * run + Math.sin(T * 2) * 0.5;
  poly(ctx, [[-4, -22], [-8 - run * 3, -14 + hs], [-9 - run * 3, -3 + hs], [-5, -4], [-3, -9]], "#bf360c", "#7a2a08", 0.8);
  line(ctx, -5, -17, -7.5 - run * 3, -6 + hs, "#ff7043", 1.2);
  const fy = HEAD_Y;
  circle(ctx, 0, fy, 5, "#ffe0b2");
  ctx.fillStyle = "#bf360c"; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.03, Math.PI * 1.97); ctx.fill();
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.5, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;          // soft shade under the chin
  // Wide-brimmed pointed hat, tilted, with a flame badge and a glowing band
  ctx.save(); ctx.translate(0, fy - 3.5); ctx.rotate(-0.12);
  ellipse(ctx, 0, 0, 9, 2.6, "#7f0000", "#4a0000", 0.8);
  poly(ctx, [[-5.5, -0.5], [5.5, -0.5], [2.5 + Math.sin(T * 1.6) * 0.8, -15]], "#b71c1c", "#4a0000", 1);
  rect(ctx, -5, -3.2, 10, 2.2, "#ff8f00");
  poly(ctx, [[0.6, -2.4], [-0.8, -5.5], [2.2, -4.2], [1.6, -6.8], [3.4, -3.4]], "#ffeb3b");                             // flame badge
  ctx.restore();
  // Staff: dark wood with a flame at the tip, raised toward the target when casting
  const armSwing = -sw * 0.8;
  const raise = aiming ? aimAngle(h) - 0.9 : (casting ? -0.6 : 0.1);
  ctx.save();
  ctx.translate(3, -9);
  ctx.rotate(raise);
  line(ctx, 0, 0, 8, 0, "#ffe0b2", 2.5);                                 // arm
  line(ctx, 8, 10, 8, -20, "#4e342e", 2.5);                              // staff
  line(ctx, 8, -14, 10.5, -20, "#6d4c41", 1.5); line(ctx, 8, -14, 5.5, -20, "#6d4c41", 1.5);   // forked tip
  const fl = 4 + Math.sin(T * 14) * 1 + (casting ? 3 : 0);
  const glow = ctx.createRadialGradient(8, -22, 1, 8, -22, fl * 2.2);
  glow.addColorStop(0, "rgba(255,255,255,0.95)"); glow.addColorStop(0.35, "rgba(255,193,7,0.9)"); glow.addColorStop(1, "rgba(255,87,34,0)");
  circle(ctx, 8, -22, fl * 2.2, glow);
  addLight(ctx, 8, -22, 30 + (casting ? 10 : 0), "flame");
  poly(ctx, [[8 - fl * 0.6, -20], [8 + fl * 0.6, -20], [8 + Math.sin(T * 11) * 1.5, -20 - fl * 1.8]], "#ff9800");
  poly(ctx, [[8 - fl * 0.3, -20], [8 + fl * 0.3, -20], [8 + Math.sin(T * 11) * 1, -20 - fl * 1.1]], "#ffeb3b");
  ctx.restore();
  line(ctx, -4, -9, -7 + armSwing, -2, "#ffe0b2", 2.5);                   // other arm
  // Embers drifting up from her hem
  for (let i = 0; i < 3; i++) { const k = (T * 0.8 + i / 3) % 1; ctx.globalAlpha = (1 - k) * 0.8; circle(ctx, -6 + i * 6 + Math.sin(T * 3 + i) * 2, 10 - k * 22, 1, i % 2 ? "#ffb300" : "#ff5722"); }
  ctx.globalAlpha = 1;
}

// ---------- Willow: forest druid in a green hooded cloak with a living staff ----------
function drawWillow(h, a) {
  const { run, sw, hem, breathe, feet: [L, R] } = a;
  const T = state.time;
  const casting = h.cast > 0;
  // Bare feet with leaf anklets
  ellipse(ctx, -3 + L[0], 11 + L[1], 2.8, 1.5, "#d7905a");
  ellipse(ctx, 3 + R[0], 11 + R[1], 2.8, 1.5, "#d7905a");
  // Earthy tunic and a long moss-green cloak that sways
  const flow = 1 + run * 5 + Math.sin(h.phase * 0.5) * run;
  poly(ctx, [[-4, -14], [4, -14], [6 + flow * 0.4, 11], [-3 - flow, 9 + run * 2], [-8 - flow, 6 + run * 3]], "#33691e", "#1b5e20", 1);
  poly(ctx, [[-4, -10 - breathe], [4, -10 - breathe], [6 + hem * 0.5, 10], [-6 - hem * 0.5, 10]], "#8d6e63", "#5d4037", 1);
  rect(ctx, -5, 0, 10, 2, "#4e342e"); circle(ctx, 0, 1, 1.3, "#aed581");                                              // woven belt with a leaf clasp
  for (const [lx, ly] of [[-3, 5], [2, 7]]) poly(ctx, [[lx, ly], [lx + 2.5, ly - 2], [lx + 1, ly + 2]], "#7cb342");    // leaves stitched on
  // Hood (down) draped on her shoulders, long brown braid over one shoulder
  ellipse(ctx, 0, -12 - breathe, 7.5, 3.5, "#2e7d32", "#1b5e20", 0.8);
  const bs = Math.sin(h.phase - 0.8) * 2 * run;
  line(ctx, 3, -14 - breathe, 6 + bs * 0.5, -2 + bs, "#5d4037", 3.2);
  for (const by of [-11, -8, -5, -2]) circle(ctx, 4.5 + (by + 8) * 0.12 + bs * ((by + 14) / 12) * 0.5, by - breathe * 0.5, 1.9, "#6d4c41");
  circle(ctx, 6 + bs * 0.5, -1 + bs, 1.4, "#7cb342");                                                                 // leaf tie
  // Face with a leaf circlet and a tiny flower
  const fy = HEAD_Y;
  circle(ctx, 0, fy, 5, "#ffe0b2");
  ctx.fillStyle = "#5d4037"; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.03, Math.PI * 1.97); ctx.fill();
  line(ctx, -5.3, fy - 2.9, 5.3, fy - 2.9, "#33691e", 1.3);                                                          // a wreath right across her head: a vine ...
  for (const lx of [-5.7, -3.4, -1.1, 1.2, 3.5]) poly(ctx, [[lx, fy - 3], [lx + 1.3, fy - 6.9], [lx + 2.6, fy - 3]], "#7cb342", "#33691e", 0.5);   // ... set with leaves
  circle(ctx, -3.6, fy - 3.4, 1.4, "#f48fb1"); circle(ctx, -3.6, fy - 3.4, 0.6, "#ffeb3b");                           // flower
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.5, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;          // soft shade under the chin
  // Gnarled staff with a glowing leaf; slammed down when she casts, swung when she fights
  const armSwing = -sw * 0.8;
  const tilt = casting ? 0.35 - h.cast * 0.5 : h.swing > 0 ? -0.9 : 0.05;
  ctx.save();
  ctx.translate(4, -8);
  ctx.rotate(tilt);
  line(ctx, 0, 0, 7, -1, "#ffe0b2", 2.5);
  line(ctx, 7, 14, 7, -22, "#5d4037", 3);
  line(ctx, 7, -16, 10, -22, "#5d4037", 2); line(ctx, 7, -10, 4.5, -14, "#5d4037", 1.8);                              // knots and twigs
  for (const [lx, ly] of [[10.5, -23], [3.8, -15]]) poly(ctx, [[lx, ly], [lx + 2.5, ly - 3], [lx + 3.5, ly + 0.5]], "#7cb342");
  const g = 3 + Math.sin(T * 3) * 0.8 + (casting ? 4 : 0);
  const glow = ctx.createRadialGradient(7, -24, 1, 7, -24, g * 2.5);
  glow.addColorStop(0, "rgba(220,255,180,0.95)"); glow.addColorStop(0.4, "rgba(139,195,74,0.8)"); glow.addColorStop(1, "rgba(139,195,74,0)");
  circle(ctx, 7, -24, g * 2.5, glow);
  addLight(ctx, 7, -24, 24, "green");
  poly(ctx, [[7, -21], [10, -26], [7, -30], [4, -26]], "#aed581", "#558b2f", 0.8);                                     // the living leaf
  ctx.restore();
  line(ctx, -4, -9, -7 + armSwing, -2, "#ffe0b2", 2.5);
  // Fireflies drifting around her
  for (let i = 0; i < 3; i++) { const k = (T * 0.5 + i / 3) % 1; ctx.globalAlpha = Math.sin(k * Math.PI) * 0.8; const fx = -8 + Math.sin(T * 1.7 + i * 2) * 10, fy = -4 - k * 16; circle(ctx, fx, fy, 1, "#ccff90"); addLight(ctx, fx, fy, 4 * Math.sin(k * Math.PI), "green"); }
  ctx.globalAlpha = 1;
}

// ---------- 寒 Hán: a cool, elegant warrior in frost-white hanfu with a silver spear ----------
function drawMeiLin(h, a) {
  const { run, sw, hem, breathe, feet: [L, R] } = a;
  const T = state.time;
  const thrust = h.swing > 0 ? Math.sin((h.swing / 0.25) * Math.PI) : 0;
  const wind = Math.sin(T * 1.6) * 1.5 + run * 6;                      // ribbons and hair stream in the wind, more when she runs
  // Flowing silk ribbons (飘带) trailing from her shoulders, drawn behind everything
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = "#cfd8dc"; ctx.lineWidth = 2.2; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-3, -12); ctx.bezierCurveTo(-10 - wind, -14 + Math.sin(T * 2.2) * 3, -14 - wind * 1.5, -2 + Math.sin(T * 1.7) * 4, -22 - wind * 2, 2 + Math.sin(T * 2.6) * 5); ctx.stroke();
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(-3, -11); ctx.bezierCurveTo(-9 - wind, -8 + Math.sin(T * 2.4) * 3, -13 - wind * 1.4, 4 + Math.sin(T * 1.9) * 4, -20 - wind * 2, 10 + Math.sin(T * 2.1) * 4); ctx.stroke();
  ctx.globalAlpha = 1;
  // Silver boots
  ellipse(ctx, -3 + L[0], 11 + L[1], 3, 1.6, "#546e7a"); ellipse(ctx, 3 + R[0], 11 + R[1], 3, 1.6, "#546e7a");
  line(ctx, -5 + L[0], 10 + L[1], -1 + L[0], 10 + L[1], "#eceff1", 1); line(ctx, 1 + R[0], 10 + R[1], 5 + R[0], 10 + R[1], "#eceff1", 1);
  // Hanfu in silver silk: a long shimmering skirt, a brighter satin outer layer, frost-blue trim and snowflake embroidery
  const silver = ctx.createLinearGradient(-9, 0, 9, 0);
  silver.addColorStop(0, "#90a4ae"); silver.addColorStop(0.35, "#cfd8dc"); silver.addColorStop(0.55, "#f5f7f8"); silver.addColorStop(0.8, "#b0bec5"); silver.addColorStop(1, "#78909c");
  poly(ctx, [[-4, -3], [4, -3], [8 + hem, 12], [-8 - hem, 12]], silver, "#607d8b", 0.9);
  const satin = ctx.createLinearGradient(-7, -3, 7, 11);
  satin.addColorStop(0, "#eceff1"); satin.addColorStop(0.5, "#ffffff"); satin.addColorStop(1, "#b0bec5");
  poly(ctx, [[-4, -3], [4, -3], [6.5 + hem * 0.8, 10.5], [1.5 + hem * 0.3, 7], [-1.5 - hem * 0.3, 7], [-6.5 - hem * 0.8, 10.5]], satin, "#90a4ae", 0.7);
  line(ctx, -7.5 - hem, 11.2, 7.5 + hem, 11.2, "#ffffff", 1.2);                                                        // bright silver hem
  for (const [ex, ey] of [[-3, 3], [2.5, 5], [-0.5, 8]]) { line(ctx, ex - 1.5, ey, ex + 1.5, ey, "#ffffff", 0.8); line(ctx, ex, ey - 1.5, ex, ey + 1.5, "#ffffff", 0.8); }   // white snowflake embroidery
  poly(ctx, [[-4.5, -12 - breathe], [4.5, -12 - breathe], [4, -3], [-4, -3]], silver, "#607d8b", 0.9);              // bodice
  poly(ctx, [[-1.5, -12 - breathe], [3.2, -12 - breathe], [0.6, -4]], "#ffffff");                                     // crossed collar
  line(ctx, -1.5, -12 - breathe, 0.6, -4, "#90a4ae", 0.9); line(ctx, 3.2, -12 - breathe, 0.6, -4, "#90a4ae", 0.9);
  rect(ctx, -4.5, -4.2, 9, 2.6, "#78909c"); line(ctx, -4.5, -2.9, 4.5, -2.9, "#eceff1", 0.6);                        // silver sash
  circle(ctx, 0, -2.9, 1.6, "#ffffff", "#78909c", 0.7); circle(ctx, -0.4, -3.3, 0.5, "#ffffff");                      // polished silver clasp
  line(ctx, 1.5, -1.5, 1.5, 3.5, "#cfd8dc", 1); poly(ctx, [[1.5, 3.5], [3, 5.5], [1.5, 7.5], [0, 5.5]], "#eceff1", "#78909c", 0.5);   // dangling silver pendant
  ellipse(ctx, -6, -9 - breathe, 3.5, 3, silver, "#607d8b", 0.8);                                                     // wide sleeves
  ellipse(ctx, 6, -9 - breathe, 3.5, 3, silver, "#607d8b", 0.8);
  line(ctx, -8.5, -8 - breathe, -4, -7 - breathe, "#ffffff", 1); line(ctx, 4, -7 - breathe, 8.5, -8 - breathe, "#ffffff", 1);   // bright sleeve edges
  // Hair: long, jet black and glossy, swept into a high ponytail that streams behind her
  const hs = Math.sin(h.phase - 0.5) * 2 * run + Math.sin(T * 1.8) * 0.6;
  poly(ctx, [[-2, -24], [-7 - wind * 0.5, -21 + hs], [-11 - wind * 0.8, -16 + hs * 1.3], [-13 - wind, -10 + hs * 1.6], [-10 - wind * 0.6, -10 + hs], [-6 - wind * 0.3, -13.5 + hs], [-3, -15]], "#1b1b1b");
  line(ctx, -5, -21.5, -10.5 - wind * 0.8, -13 + hs * 1.3, "#607d8b", 1);                                             // glossy highlight
  const fy = HEAD_Y;
  // Thin side locks (鬓发) framing the face, swaying gently
  const lk = Math.sin(T * 2.2) * 0.5;
  poly(ctx, [[-4.8, fy - 1], [-5.2 + lk, fy + 3.8], [-4.4 + lk, fy + 4.2], [-4.2, fy + 0.5]], "#1b1b1b");
  poly(ctx, [[4.8, fy - 0.5], [5 - lk, fy + 3.6], [4.3 - lk, fy + 4], [4.2, fy + 0.5]], "#1b1b1b");
  // Back of the head is covered in hair: a dark mass behind and slightly left of the face, running down into the ponytail
  circle(ctx, -0.4, fy - 0.1, 5.2, "#1b1b1b");
  poly(ctx, [[-5.5, fy - 1], [-5.3, fy + 3.2], [-4.3, fy + 4.2], [-4.1, fy + 1]], "#1b1b1b");
  // Face: fair porcelain skin, simple and clean like the other legends
  circle(ctx, 0, fy, 5, "#ffeadb");                                                                               // same round face size as April, Candice and Willow
  ctx.fillStyle = "#1b1b1b"; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.03, Math.PI * 1.97); ctx.fill(); // hairline
  line(ctx, -4.3, fy - 1.1, -1.1, fy - 4.2, "#546e7a", 0.8);                                                       // a glossy sweep in the fringe
  ellipse(ctx, -0.7, fy - 6.2, 2.2, 1.6, "#1b1b1b");                                                              // high ponytail knot
  circle(ctx, -1.1, fy - 6.6, 0.55, "#455a64");
  poly(ctx, [[-3.4, fy - 5.6], [-3, fy - 9], [-1.5, fy - 7.6], [-0.6, fy - 9.8], [0.5, fy - 7.6], [1.9, fy - 8.8], [2.2, fy - 5.6]], "#eceff1", "#90a4ae", 0.4);   // a silver hair crown (发冠) over the knot
  circle(ctx, -0.6, fy - 7, 0.7, "#4dd0e1");
  // A long silver hairpin right through it, with two dangling blue beads
  line(ctx, -5.4, fy - 6, 5.2, fy - 8.6, "#f5f7f8", 0.9);
  circle(ctx, 5.4, fy - 8.7, 0.8, "#b2ebf2", "#4dd0e1", 0.5);
  for (let i = 0; i < 2; i++) { const bx = 3.6 + i * 0.9, by = fy - 7 + i * 1.3 + Math.sin(T * 4 + i) * 0.4; line(ctx, 3.3 + i * 0.9, fy - 7.9, bx, by, "#eceff1", 0.5); circle(ctx, bx, by, 0.45, "#80deea"); }
  // A clean, featureless face like the other legends; only the tiny blue huadian (花钿) ornament on the brow
  circle(ctx, 0.35, fy - 1.2, 0.4, "#4dd0e1");
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.5, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;         // soft shade under the chin
  // Jian (剑): a slender straight double-edged Chinese sword with a silver blade, a dark wrapped grip,
  // a flared guard and an ice-blue tassel at the pommel. Held upright; thrusts forward on a strike.
  const armSwing = -sw * 0.8;
  ctx.save();
  ctx.translate(4, -7);
  ctx.rotate(thrust > 0 ? -1.35 : 0.3);
  ctx.translate(thrust * 11, 0);
  line(ctx, 0, 0, 6, -2, "#ffeadb", 2.5);                                 // arm
  circle(ctx, 6, -2, 1.3, "#ffeadb");                                     // hand
  line(ctx, 6, 1.5, 6, -6, "#263238", 2.4);                               // wrapped grip
  for (let i = 0; i < 4; i++) line(ctx, 5, 0.5 - i * 1.8, 7, -0.5 - i * 1.8, "#546e7a", 0.6);   // cord wrapping
  circle(ctx, 6, 2.2, 1.3, "#eceff1", "#90a4ae", 0.5);                    // pommel
  for (let i = 0; i < 3; i++) line(ctx, 6, 3, 6 + (i - 1) * 1.6 + Math.sin(T * 6 + i) * 1.2, 8 + Math.sin(T * 5 + i) * 1, "#cfd8dc", 1.3);   // silver sword tassel (剑穗)
  poly(ctx, [[2.5, -6], [9.5, -6], [8, -8.2], [4, -8.2]], "#eceff1", "#90a4ae", 0.6);                   // flared guard
  const blade = ctx.createLinearGradient(4.5, 0, 7.5, 0);
  blade.addColorStop(0, "#b0bec5"); blade.addColorStop(0.5, "#ffffff"); blade.addColorStop(1, "#90a4ae");
  poly(ctx, [[4.6, -8.2], [7.4, -8.2], [7.2, -28], [6, -32], [4.8, -28]], blade, "#78909c", 0.6);        // long straight blade
  line(ctx, 6, -9, 6, -28, "#78909c", 0.5);                               // central ridge
  if (thrust > 0) { ctx.globalAlpha = thrust * 0.7; line(ctx, 6, -32, 6, -39, "#e0f7fa", 2); ctx.globalAlpha = 1; }   // a flash of cold light at the tip
  ctx.restore();
  line(ctx, -4, -9, -7 + armSwing, -2, "#ffeadb", 2.5);
  // A faint chill: tiny snowflakes drifting around her
  for (let i = 0; i < 4; i++) {
    const k = (T * 0.35 + i / 4) % 1, sx = -12 + Math.sin(T * 1.1 + i * 1.7) * 12 + k * 4, sy = 6 - k * 26;
    ctx.globalAlpha = Math.sin(k * Math.PI) * 0.8;
    line(ctx, sx - 1.4, sy, sx + 1.4, sy, "#e0f7fa", 0.9); line(ctx, sx, sy - 1.4, sx, sy + 1.4, "#e0f7fa", 0.9);
  }
  ctx.globalAlpha = 1;
}

// ---------- Adrien: a gallant paladin in white and gold plate, crimson cape, lance and kite shield ----------
function drawAdrien(h, a) {
  const { run, sw, breathe, feet: [L, R] } = a;
  const T = state.time, charging = !!h.charge;
  const gold = "#e9c55a", goldDark = "#b8902a", plate = "#eceff1", plateDark = "#90a4ae", blue = "#1e3a8a", blueLight = "#3b5bb5", crimson = "#b71c1c", crimsonDark = "#7f0000";
  // Cape: crimson with a gold hem, streaming out behind when he moves (and whipping flat in a charge)
  const flow = 1 + run * 6 + Math.sin(h.phase * 0.5) * run * 1.5 + (charging ? 8 : 0);
  poly(ctx, [[-4, -14], [4, -14], [-1 - flow, 7 + run * 2 - (charging ? 6 : 0)], [-10 - flow, 4 + run * 3 - (charging ? 8 : 0)]], crimson, crimsonDark, 1);
  line(ctx, -1 - flow, 7 + run * 2 - (charging ? 6 : 0), -10 - flow, 4 + run * 3 - (charging ? 8 : 0), gold, 1.2);
  // Legs: steel greaves and dark boots
  line(ctx, -3, 4, -3 + L[0], 11 + L[1], plateDark, 3.5); line(ctx, 3, 4, 3 + R[0], 11 + R[1], plateDark, 3.5);
  rect(ctx, -5 + L[0], 10 + L[1], 5, 3, "#37474f"); rect(ctx, 1 + R[0], 10 + R[1], 5, 3, "#37474f");
  // Breastplate with a royal-blue tabard and a gold sun
  poly(ctx, [[-7, -12 - breathe], [7, -12 - breathe], [6, 5], [-6, 5]], plate, plateDark, 1);
  rect(ctx, -3.5, -11 - breathe, 7, 15 + breathe, blue);
  line(ctx, -3.5, -11 - breathe, -3.5, 4, gold, 0.8); line(ctx, 3.5, -11 - breathe, 3.5, 4, gold, 0.8);
  circle(ctx, 0, -5, 2.4, gold); for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4 + T * 0.5; line(ctx, Math.cos(an) * 2.8, -5 + Math.sin(an) * 2.8, Math.cos(an) * 4, -5 + Math.sin(an) * 4, gold, 0.8); }   // sun rays
  rect(ctx, -6.5, 1, 13, 2.5, "#4e342e"); circle(ctx, 0, 2.2, 1.3, gold);   // belt
  // Gold pauldrons
  ellipse(ctx, -6.5, -12 - breathe, 4.5, 2.8, gold, goldDark, 1); ellipse(ctx, 6.5, -12 - breathe, 4.5, 2.8, gold, goldDark, 1);
  // Head: fair skin, golden hair swept back, a slim gold circlet; a clean face like the other legends
  const fy = HEAD_Y;
  poly(ctx, [[-5, fy - 2], [-7, fy + 4], [-4, fy + 5], [-4, fy]], "#f0b84a");                                   // hair falling behind the jaw
  circle(ctx, 0, fy, 5, "#ffe0b2");
  ctx.fillStyle = "#f6c453"; ctx.beginPath(); ctx.arc(0, fy - 0.5, 5.2, Math.PI * 1.03, Math.PI * 1.97); ctx.fill();   // hair
  poly(ctx, [[-5.2, fy - 1.5], [-2, fy - 6.5], [1.5, fy - 4.5], [3.5, fy - 6.8], [5.2, fy - 1.5]], "#f6c453");   // swept-back fringe
  poly(ctx, [[-5.4, fy - 0.7], [-5.4, fy - 3.6], [-3.6, fy - 2.6], [-1.8, fy - 4.6], [0, fy - 3], [1.8, fy - 4.6], [3.6, fy - 2.6], [5.4, fy - 3.6], [5.4, fy - 0.7]], gold, goldDark, 0.5); circle(ctx, 0, fy - 1.8, 1, "#64b5f6");                  // circlet with a sapphire
  ctx.globalAlpha = 0.08; ellipse(ctx, 0, fy + 2.6, 4.2, 2.2, "#000"); ctx.globalAlpha = 1;                        // soft shade under the chin
  // Kite shield on the left arm: blue with a gold sun and rim
  const armSwing = -sw * 0.8;
  line(ctx, -5, -9, -9 + armSwing, -3, plateDark, 3);
  poly(ctx, [[-14 + armSwing, -9], [-5 + armSwing, -9], [-5 + armSwing, -1], [-9.5 + armSwing, 4], [-14 + armSwing, -1]], blue, gold, 1.5);
  circle(ctx, -9.5 + armSwing, -4, 2.2, gold); circle(ctx, -9.5 + armSwing, -4, 1, blueLight);
  // Lance: long ash shaft, steel tip, a blue pennant that flutters. Carried upright; levelled for a thrust or charge
  const level = charging ? 1 : h.swing > 0 ? Math.sin((h.swing / 0.25) * Math.PI) : 0;
  ctx.save();
  ctx.translate(5, -9);
  ctx.rotate(-1.15 + level * 1.15);                                      // from pointing up-forward to dead level
  line(ctx, 0, 0, 6, 0, plateDark, 3);                                   // arm
  line(ctx, 2, 3, 34, 3, "#d7ccc8", 2.6);                                // shaft
  circle(ctx, 4, 3, 2.2, gold);                                          // grip guard
  poly(ctx, [[34, 1.4], [42, 3], [34, 4.6]], "#eceff1", plateDark, 0.6); // steel tip
  const fl = Math.sin(T * 9 + h.phase) * 1.5 + level * 2;
  poly(ctx, [[28, 3], [28, -5], [20 - fl, -2 + fl * 0.3], [24, 3]], blueLight, blue, 0.6);   // pennant
  if (charging) { ctx.globalAlpha = 0.6; line(ctx, 42, 3, 50, 3, "#fff8dc", 2.5); ctx.globalAlpha = 1; }   // the tip gleams
  ctx.restore();
}

// ---------- Flying companions ----------
export function drawEagle() {
  const g = state.eagle;
  if (!g) return;
  const groundY = g.owner.hp > 0 ? g.owner.y : g.owner.spawn.y;
  const height = Math.max(0, groundY - g.y);
  // The higher it flies, the smaller and fainter its shadow, and the further it falls to the lower right.
  const width = (g.def.kind === "loong" ? 16 : g.def.kind === "dragon" ? 13 : 9) * Math.max(0.5, 1 - height / 120) * companionScale(g);
  ctx.globalAlpha = Math.max(0.6, 1 - height / 80);
  airShadow(ctx, g.x + height * 0.2, groundY + 10 + height * 0.04, width, 3.2 * companionScale(g));
  ctx.globalAlpha = 1;
  scaleLegendAt(g.x, g.y, companionScale(g));
  if (g.def.kind === "dragon") drawDragon(g); else if (g.def.kind === "loong") drawLoong(g); else drawBird(g);
  ctx.restore();
}

// Yun: a serpentine Chinese loong, jade green with a gold belly, a flowing mane, antlers, whiskers and a pearl
function drawLoong(g) {
  const T = state.time;
  const pts = [{ x: g.x, y: g.y }, ...g.trail];
  if (pts.length < 2) return;
  // Body: a chain of overlapping scales from head to tail, swaying as it flies
  // Four legs: a front pair just behind the head and a hind pair further back. Each one paddles through the air.
  const legAt = [Math.min(3, pts.length - 2), Math.min(Math.round(pts.length * 0.55), pts.length - 2)];
  const legs = [];
  for (let i = pts.length - 1; i >= 1; i--) {
    const p = pts[i], k = i / pts.length, r = 5.5 * (1 - k * 0.8) + 1.2;
    const wob = Math.sin(T * 6 - i * 0.7) * 2.5 * k;
    const legIdx = legAt.indexOf(i);
    if (legIdx >= 0) { loongLeg(p.x, p.y + wob, r, g.dir, T * 7 + legIdx * 2.1 + Math.PI, true); legs.push([p.x, p.y + wob, r, legIdx]); }   // far-side leg behind the body
    circle(ctx, p.x, p.y + wob, r, i % 2 ? "#2e7d32" : "#43a047", "rgba(20,70,25,0.3)", 0.6);
    circle(ctx, p.x, p.y + wob + r * 0.35, r * 0.55, "#ffd54f");                                                      // gold belly scales
    if (i % 3 === 0 && i < pts.length - 2) line(ctx, p.x, p.y + wob - r, p.x - 2, p.y + wob - r - 5 - Math.sin(T * 8 + i) * 1.5, "#e53935", 1.6);   // dorsal fin spikes
  }
  for (const [lx, ly, lr, li] of legs) loongLeg(lx, ly, lr, g.dir, T * 7 + li * 2.1, false);     // near-side legs on top of the body
  const tail = pts[pts.length - 1];
  for (let i = -1; i <= 1; i++) line(ctx, tail.x, tail.y, tail.x - 8 + i * 2, tail.y + i * 5 + Math.sin(T * 5) * 2, "#e53935", 1.5);   // tail plume
  // Head
  const hx = g.x, hy = g.y, dir = g.dir;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(dir, 1);
  for (let i = 0; i < 5; i++) line(ctx, -4, -4 + i * 1.5, -11 - Math.sin(T * 5 + i) * 2, -10 + i * 2.5, "#ffb300", 1.6);   // flowing golden mane
  ellipse(ctx, 0, 0, 7.5, 5.5, "#43a047", "rgba(20,70,25,0.3)", 0.6);                                                 // head
  ellipse(ctx, 7, 1.5, 4.5, 3, "#66bb6a", "rgba(20,70,25,0.3)", 0.6);                                                 // snout
  for (const ax of [-2, 1.5]) { line(ctx, ax, -5, ax - 2, -12, "#d7ccc8", 2); line(ctx, ax - 1.2, -9, ax - 4, -12, "#d7ccc8", 1.4); }   // antlers
  circle(ctx, 2, -1.5, 1.6, "#fff"); circle(ctx, 2.5, -1.5, 0.9, "#b71c1c");                                           // fierce eye
  line(ctx, 0, -3.5, 4, -4.2, "#1b5e20", 1.2);                                                                           // brow
  for (const s of [-1, 1]) { ctx.strokeStyle = "#ffd54f"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, 1); ctx.bezierCurveTo(14, 1 + s * 2, 16, 4 + s * 4 + Math.sin(T * 4) * 1.5, 20, 2 + s * 6); ctx.stroke(); }   // whiskers
  circle(ctx, 11, 0.5, 0.8, "#1b1b1b");                                                                                  // nostril
  line(ctx, 6, 3.5, 10.5, 3.2, "#1b5e20", 1); poly(ctx, [[7.5, 3.5], [8.5, 3.5], [8, 5.2]], "#fff");                    // mouth and a fang
  // The pearl it chases, glowing in front of its snout
  const pg = ctx.createRadialGradient(15, -4, 1, 15, -4, 7);
  pg.addColorStop(0, "rgba(255,255,255,0.95)"); pg.addColorStop(0.5, "rgba(255,224,130,0.7)"); pg.addColorStop(1, "rgba(255,224,130,0)");
  circle(ctx, 15, -4, 7, pg); circle(ctx, 15, -4, 2.2, "#fff8e1", "#ffb300", 0.6);
  addLight(ctx, 15, -4, 16, "gold");
  ctx.restore();
  // Little wisps of cloud trailing the body
  for (let i = 2; i < pts.length; i += 5) { ctx.globalAlpha = 0.35; circle(ctx, pts[i].x + Math.sin(T * 2 + i) * 3, pts[i].y + 6, 3 + (i % 3), "#e3f2fd"); }
  ctx.globalAlpha = 1;
}

// One clawed loong leg: a short thigh, a shin that kicks back and forth, and three golden claws.
function loongLeg(x, y, r, dir, phase, far) {
  const swing = Math.sin(phase) * 0.7;
  const col = far ? "#2e7d32" : "#66bb6a", edge = far ? "#0d3d12" : "#1b5e20", claw = far ? "#c9a227" : "#ffd54f";
  const kx = x - dir * (2 + swing * 2), ky = y + r + 1.8;                     // knee
  const fx = kx + dir * (3 + swing * 2.5), fy = ky + 2.2 - Math.abs(swing);   // foot
  line(ctx, x, y + r * 0.4, kx, ky, edge, 3.4); line(ctx, x, y + r * 0.4, kx, ky, col, 2.2);
  line(ctx, kx, ky, fx, fy, edge, 2.8); line(ctx, kx, ky, fx, fy, col, 1.6);
  circle(ctx, fx, fy, 1.3, col, edge, 0.7);                                                                       // ankle
  for (let c = -1; c <= 1; c++) line(ctx, fx, fy, fx + dir * (2.2 - Math.abs(c) * 0.3) + c * 1.3, fy + 1.8 + Math.abs(c) * 0.4, claw, 1.3);   // three golden claws
}

function drawBird(g) {
  const flap = Math.sin(g.phase) * (g.dive && !g.dive.struck ? 0.25 : 0.9);
  const dark = "#4e342e", mid = "#5d4037", light = "#795548", white = "#fafafa";
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(g.dir, 1);
  // Broad wings: a smooth swept leading edge out to the tip, and a trailing edge notched into four
  // long primaries. The whole wing hinges at the shoulder as it flaps.
  for (const side of [-1, 1]) {
    ctx.save(); ctx.translate(side * 2, 0); ctx.scale(side, 1); ctx.rotate(-flap * 0.55);
    ctx.fillStyle = mid; ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.quadraticCurveTo(9, -5, 21, -5);                                   // leading edge
    for (const [x1, y1, x2, y2] of [[21, -5, 19, 1], [17.5, -1, 16, 4], [14.5, 1.5, 13, 6], [11.5, 3.5, 10, 7.5]]) { ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); }   // primaries
    ctx.quadraticCurveTo(5, 6, 0, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = light; ctx.beginPath();                                 // lighter coverts along the leading edge
    ctx.moveTo(0, -1); ctx.quadraticCurveTo(9, -5, 19, -4.5); ctx.quadraticCurveTo(9, -1.5, 0, 1.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ellipse(ctx, 0, 1.5, 6.5, 3.4, dark);                                                             // body
  poly(ctx, [[-5, 0], [-13, -2.5], [-14, 2], [-13, 5.5], [-5, 3]], white);                          // fanned white tail
  for (let i = -1; i <= 1; i++) line(ctx, -6, 1.5, -13, 1.5 + i * 3, "#e0e0e0", 0.7);              // tail feather lines
  // White head with a heavy hooked yellow beak and a sharp dark eye
  ellipse(ctx, 6.5, -1, 3.6, 3, white);
  poly(ctx, [[8.8, -2.6], [13.2, -1.4], [12.6, 0.8], [10.2, 0.6], [9, -0.4]], "#f9a825");          // beak
  poly(ctx, [[13.2, -1.4], [12.6, 0.8], [13.6, 1.2]], "#ef8f00");                                  // the hook
  circle(ctx, 7.6, -1.8, 0.8, "#212121"); circle(ctx, 7.9, -2, 0.3, "#fff");
  line(ctx, 6.2, -3.2, 8.6, -2.8, "#9e9e9e", 0.6);                                                 // a stern brow
  if (g.dive && !g.dive.struck) for (const tx of [3, 5]) line(ctx, tx, 4, tx + 2, 8, "#f9a825", 1.2);   // talons out on a dive
  ctx.restore();
}

// Cinder: a chubby red baby dragon with stubby wings, a cream belly and little horns
function drawDragon(g) {
  const OUT = "rgba(127,0,0,0.32)", HORN_OUT = "rgba(188,170,164,0.42)";           // subtle outlines
  const flap = Math.sin(g.phase * 0.9) * 0.9, T = state.time;
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(g.dir * 1.6, 1.6);                                                    // a bigger dragon, same design
  for (const side of [-1, 1]) {                                                 // bat-like wings
    const tipY = -6 - flap * 8;
    poly(ctx, [[-1, -3], [side * 5, -7 - flap * 3], [side * 13, tipY], [side * 12, tipY + 5], [side * 7, 0], [0, 1]], "#c62828", OUT, 0.8);
    line(ctx, -1, -3, side * 13, tipY, OUT, 1); line(ctx, -1, -3, side * 12, tipY + 5, OUT, 0.8);
  }
  {                                                                             // tail: thick at the root, tapering to the tip
    const w = Math.sin(T * 4) * 1.5, tipX = -14.5 + w, midX = -10.5 + w * 0.5;
    poly(ctx, [[-5.5, -0.2], [midX, 2.6], [tipX, 5.6], [tipX, 6.4], [midX, 5.2], [-5.5, 3.8]], "#d32f2f");
  }
  {                                                                             // the tip of the tail burns like a candle
    const tx = -16.1 + Math.sin(T * 4) * 1.5, ty = 5.4, fl = 1 + Math.sin(T * 13) * 0.18, lean = Math.sin(T * 7) * 0.8;
    ctx.globalAlpha = 0.9;
    poly(ctx, [[tx - 2.6, ty + 1], [tx - 3.2 + lean, ty - 3 * fl], [tx - 1.5 + lean * 1.6, ty - 7 * fl], [tx + 0.4 + lean, ty - 3 * fl], [tx + 1.4, ty + 1]], "#ff7043");
    poly(ctx, [[tx - 1.4, ty + 0.5], [tx - 1.6 + lean, ty - 2 * fl], [tx - 0.9 + lean * 1.2, ty - 4.2 * fl], [tx + 0.2 + lean, ty - 2 * fl], [tx + 0.6, ty + 0.5]], "#ffeb3b");
    ctx.globalAlpha = 1;
    addLight(ctx, tx - 0.8, ty - 2.5, 14, "flame");
  }
  for (const lx of [-3, 3]) line(ctx, lx, 4, lx, 8.4, "#c62828", 2.2);          // stubby legs, tucked behind the body so they hang from under it
  ellipse(ctx, 0, 1, 7, 5, "#e53935", OUT, 0.8);                          // round body
  ellipse(ctx, 1, 2.5, 4, 3, "#ffe0b2");                                        // cream belly
  circle(ctx, 7, -3, 5, "#e53935", OUT, 0.8);                             // head
  ellipse(ctx, 11, -1.5, 3.5, 2.5, "#ef5350");                                  // snout
  for (const hx of [5, 8]) poly(ctx, [[hx - 1, -7], [hx, -10.5], [hx + 1, -7]], "#ffe0b2", HORN_OUT, 0.5);   // horns
  circle(ctx, 8, -4, 1.4, "#fff"); circle(ctx, 8.4, -4, 0.8, "#212121");         // big eye
  circle(ctx, 12.4, -2.1, 0.6, "#4a0000"); circle(ctx, 13.9, -2.4, 0.6, "#4a0000");   // nostrils, side by side
  if (g.breath > 0) {                                                           // a puff of flame from the mouth
    const k = g.breath / 0.3;
    ctx.globalAlpha = k;
    addLight(ctx, 19, 0, 16 * k, "flame");
    poly(ctx, [[13, 0], [22 + (1 - k) * 6, -4], [26 + (1 - k) * 8, 0.5], [22 + (1 - k) * 6, 4]], "#ff9800");
    poly(ctx, [[13, 0], [19 + (1 - k) * 4, -2], [22 + (1 - k) * 5, 0.5], [19 + (1 - k) * 4, 2.5]], "#ffeb3b");
    ctx.globalAlpha = 1;
  } else {
    ctx.globalAlpha = 0.6; circle(ctx, 14.5, -1.5 - (T % 1) * 4, 1.2, "#9e9e9e"); ctx.globalAlpha = 1;   // a wisp of smoke from the nostrils
  }
  ctx.restore();
}

// ---------- Four-legged companions ----------
export function drawDog() {
  const d = state.dog;
  if (!d || d.hp <= 0) return;
  scaleLegendAt(d.x, d.y + (d.def.kind === "bear" ? 10 : 8), companionScale(d));
  drawGroundPet(d);
  ctx.restore();
}

function drawGroundPet(d) {
  if (d.def.kind === "bear") { drawBear(d); return; }
  if (d.def.kind === "lion") { drawLion(d); return; }
  const run = Math.min(1, d.speedNow / d.def.speed);
  const sw = Math.sin(d.phase) * 4 * run;
  const bob = Math.abs(Math.sin(d.phase)) * 1.5 * run;
  const sit = !d.moving && !d.target;
  const wag = Math.sin(state.time * (sit ? 9 : 5)) * (sit ? 4 : 2);
  const lungeBite = d.bite > 0 ? Math.sin((d.bite / 0.2) * Math.PI) * 3 : 0;
  bodyShadow(ctx, d.x, d.y + 8, 12 * 0.82, 6 * 0.82);
  ctx.save();
  ctx.translate(d.x + lungeBite * Math.sign(d.face || 1), d.y - bob);
  ctx.scale(Math.sign(d.face || 1) * Math.max(0.2, Math.abs(d.face)) * 0.82, 0.82);                      // a little smaller than the legends
  if (sit) {
    ellipse(ctx, -5, 0, 7, 5, "#5d4037");
    line(ctx, 3, 0, 3, 7, "#8d6e63", 2.5); line(ctx, 6, 0, 6, 7, "#8d6e63", 2.5);
    poly(ctx, [[-10, 2], [8, 2], [7, -12], [-6, -4]], "#c89b5a");
    poly(ctx, [[-9, 0], [3, -6], [6, -12], [-5, -4]], "#2b2b2b");
    line(ctx, -10, 2, -16 + wag, -4, "#2b2b2b", 3.5);
    circle(ctx, 9, -16, 5.5, "#c89b5a");
    poly(ctx, [[5, -20], [6, -27], [9, -20]], "#2b2b2b");
    poly(ctx, [[9, -20.5], [12, -27], [13, -20]], "#2b2b2b");
    ellipse(ctx, 14, -14.5, 4, 2.8, "#2b2b2b");
    circle(ctx, 17.5, -15, 1.3, "#111");
    circle(ctx, 11, -17, 1.1, "#3e2723");
    rect(ctx, 6, -12, 7, 2, "#c62828");
  } else {
    for (const [lx, k] of [[-7, 1], [-3, -1], [5, 1], [9, -1]]) line(ctx, lx, 0, lx + sw * k, 7, "#8d6e63", 2.5);
    ellipse(ctx, 0, -5, 12, 6, "#c89b5a");
    poly(ctx, [[-10, -7], [-6, -11], [6, -11], [10, -7], [6, -5], [-6, -5]], "#2b2b2b");
    ellipse(ctx, 1, -2, 7, 2.5, "#e3c79a");
    line(ctx, -12, -6, -19 + wag * 0.5, -12 + wag, "#2b2b2b", 3.5);
    circle(ctx, 12, -9 + (d.target ? 2 : 0), 5.5, "#c89b5a");
    poly(ctx, [[8, -13], [9, -20], [12, -13]], "#2b2b2b");
    poly(ctx, [[12, -13.5], [15, -20], [16, -13]], "#2b2b2b");
    ellipse(ctx, 17, -7.5, 4, 2.8, "#2b2b2b");
    circle(ctx, 20.5, -8, 1.3, "#111");
    if (d.bite > 0) line(ctx, 15, -6, 20, -5.5, "#fff", 1.2);
    circle(ctx, 14, -10, 1.1, "#3e2723");
    rect(ctx, 8, -6, 6, 2, "#c62828");
  }
  ctx.restore();
  const w = 20, x = d.x - w / 2, y = d.y - 24;
  rect(ctx, x, y, w, 3, "#222");
  rect(ctx, x, y, w * (d.hp / d.maxHp), 3, "#ffab91");
}

// Leon: a golden lion with a deep russet mane, a tufted tail and a proud stance
function drawLion(d) {
  const run = Math.min(1, d.speedNow / d.def.speed);
  const sw = Math.sin(d.phase) * 5 * run, bob = Math.abs(Math.sin(d.phase)) * 1.6 * run;
  const sit = !d.moving && !d.target;
  const flick = Math.sin(state.time * (sit ? 3 : 6)) * 3;
  const lunge = d.bite > 0 ? Math.sin((d.bite / 0.2) * Math.PI) * 4 : 0;
  const coat = "#d9a441", coatDark = "#b9842c", belly = "#efd194", mane = "#8b4a1f", maneDark = "#6b3514";
  bodyShadow(ctx, d.x, d.y + 8, 14, 7);
  ctx.save();
  ctx.translate(d.x + lunge * Math.sign(d.face || 1), d.y - bob);
  ctx.scale(Math.sign(d.face || 1) * Math.max(0.2, Math.abs(d.face)), 1);
  // tail with a tuft, sweeping behind
  line(ctx, -13, -6, -22 + flick * 0.4, -14 + flick, coatDark, 2.5);
  circle(ctx, -22.5 + flick * 0.4, -15 + flick, 2.6, maneDark);
  if (sit) {                                                                  // sitting tall, haunches down
    ellipse(ctx, -5, -1, 9, 6, coatDark);                                      // haunch
    line(ctx, 3, -2, 3, 7, coat, 3); line(ctx, 7, -2, 7, 7, coat, 3);          // forelegs
    ellipse(ctx, 3, 7, 3, 1.4, coatDark); ellipse(ctx, 7, 7, 3, 1.4, coatDark);
    poly(ctx, [[-13, 2], [10, 2], [10, -14], [-5, -8]], coat);                 // body rising to the shoulders
    ellipse(ctx, 4, -3, 5, 4, belly);
  } else {
    for (const [lx, k] of [[-8, 1], [-4, -1], [6, 1], [10, -1]]) { line(ctx, lx, -1, lx + sw * k, 7, coat, 3); ellipse(ctx, lx + sw * k, 7, 2.6, 1.3, coatDark); }
    ellipse(ctx, 0, -7, 14, 7, coat);                                          // body
    ellipse(ctx, 1, -3, 8, 2.8, belly);
  }
  // the mane: a big ragged ring of russet around the head, lighter tips on top
  const hx = sit ? 11 : 13, hy = sit ? -17 : (d.target ? -8 : -11);
  for (let i = 0; i < 9; i++) { const a = -Math.PI * 0.95 + (i / 8) * Math.PI * 1.9, r = 9 + (i % 2) * 2; circle(ctx, hx - 3 + Math.cos(a) * r * 0.8, hy + Math.sin(a) * r, 4.2, i % 3 === 0 ? maneDark : mane); }
  circle(ctx, hx - 3, hy, 8.5, mane);
  // the face
  circle(ctx, hx, hy, 6, coat);
  ellipse(ctx, hx + 3.5, hy + 1.5, 3.4, 2.4, belly);                           // muzzle
  circle(ctx, hx + 6, hy + 0.5, 1.4, "#3e2723");                               // nose
  circle(ctx, hx + 1.5, hy - 2, 1.1, "#3e2723");                               // eye
  for (const ex of [-2, 2]) circle(ctx, hx + ex, hy - 6.5, 2.2, coat, coatDark, 0.6);   // round ears
  if (d.bite > 0) poly(ctx, [[hx + 4, hy + 3], [hx + 8, hy + 2.5], [hx + 5, hy + 5]], "#fff");   // teeth
  ctx.restore();
  const w = 20, x = d.x - w / 2, y = d.y - 30;
  rect(ctx, x, y, w, 3, "#222");
  rect(ctx, x, y, w * (d.hp / d.maxHp), 3, "#ffe082");
}

// Bramble: a big brown bear who lumbers along and rears up to swipe
function drawBear(d) {
  const run = Math.min(1, d.speedNow / d.def.speed);
  const sw = Math.sin(d.phase) * 5 * run;
  const bob = Math.abs(Math.sin(d.phase * 0.5)) * 2 * run;
  const idle = !d.moving && !d.target;
  const swipe = d.bite > 0 ? Math.sin((d.bite / 0.2) * Math.PI) : 0;
  const T = state.time;
  bodyShadow(ctx, d.x, d.y + 10, 17, 10);
  ctx.save();
  ctx.translate(d.x, d.y - bob);
  ctx.scale(Math.sign(d.face || 1) * Math.max(0.2, Math.abs(d.face)), 1);
  // Legs: thick, with claws
  for (const [lx, k] of [[-10, 1], [-5, -1], [7, 1], [12, -1]]) {
    const fx = lx + sw * k;
    line(ctx, lx, 0, fx, 9, "#4e342e", 5);
    ellipse(ctx, fx + 1, 10.5, 3.6, 1.8, "#4e342e");                                                   // paw
    for (const c of [-1.6, 0, 1.6]) line(ctx, fx + 2.5 + c * 0.8, 10 + Math.abs(c) * 0.3, fx + 5 + c, 11 + Math.abs(c) * 0.4, "#eceff1", 1);   // claws pointing forward
  }
  // Body: a big shaggy mound, lighter muzzle and belly
  const fur = ctx.createRadialGradient(-2, -10, 2, 0, -4, 20);
  fur.addColorStop(0, "#8d6e63"); fur.addColorStop(1, "#4e342e");
  const by = -5 + (idle ? Math.sin(T * 1.5) * 0.4 : 0);
  ellipse(ctx, 0, by, 17, 10, fur, "rgba(62,39,35,0.45)", 0.8);                                     // a smooth, rounded back
  ellipse(ctx, 2, 0, 9, 4, "#a1887f");
  circle(ctx, -15, -6, 3, "#5d4037");                                          // stubby tail
  // Head, raised when swiping
  const hy = -12 - swipe * 6, hx = 14 - swipe * 3;
  circle(ctx, hx, hy, 7.5, "#6d4c41", "rgba(62,39,35,0.45)", 0.8);
  for (const ex of [-4, 4]) { circle(ctx, hx + ex, hy - 6.5, 2.6, "#5d4037", "rgba(62,39,35,0.45)", 0.7); circle(ctx, hx + ex, hy - 6.5, 1.3, "#a1887f"); }   // round ears
  ellipse(ctx, hx + 6, hy + 1.5, 4.5, 3.2, "#a1887f");                          // muzzle
  circle(ctx, hx + 9.5, hy + 0.5, 1.6, "#212121");                               // nose
  circle(ctx, hx + 3, hy - 1.5, 1.2, "#212121");                                 // eye
  if (d.bite > 0) {                                                             // roaring, with a raised paw
    line(ctx, hx + 4, hy + 3.5, hx + 9, hy + 4, "#3e2723", 1.4);
    poly(ctx, [[hx + 5, hy + 3.5], [hx + 6, hy + 3.5], [hx + 5.5, hy + 5.5]], "#fff");
    line(ctx, 9, -8, 18 + swipe * 4, -16 - swipe * 6, "#4e342e", 5);
    for (const c of [-2, 0, 2]) line(ctx, 18 + swipe * 4 + c * 0.6, -17 - swipe * 6, 22 + swipe * 4 + c * 1.1, -18 - swipe * 6 + c * 0.6, "#eceff1", 1.2);   // claws out along the swipe
  }
  ctx.restore();
  const w = 26, x = d.x - w / 2, y = d.y - 30;
  rect(ctx, x, y, w, 3, "#222");
  rect(ctx, x, y, w * (d.hp / d.maxHp), 3, "#ffab91");
}
