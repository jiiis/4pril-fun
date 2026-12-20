import { ctx, circle, ellipse, poly, line, bodyShadow } from "./gfx.js";
import { state } from "../state.js";
import { critterSizeFactor, SPOT_SQUASH } from "../config.js";
import { rng } from "../util.js";
import { depthScale } from "./scenery.js";

// Cute animals drawn with shapes. Each faces right; the canvas is flipped
// when the animal walks left. (0, 0) is the point where it touches the ground.
export function drawCritter(c) {
  const moving = !!c.target;
  if (c.hunted) ellipse(ctx, c.x, c.y + 1, 11, 11 * SPOT_SQUASH, "rgba(229,57,53,0.2)", "#e53935", 1.5);   // being hunted
  else if (c === state.hoverCritter) {                                                   // mouse over it with a legend selected: show the target
    const pulse = 11 + Math.sin(state.time * 8) * 1.5;
    ctx.setLineDash([3, 3]);
    ellipse(ctx, c.x, c.y + 1, pulse, pulse * SPOT_SQUASH, "rgba(229,57,53,0.18)", "#e53935", 1.5);   // the red of the hunted ring: a click here is a kill
    ctx.setLineDash([]);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) line(ctx, c.x + dx * (pulse + 2), c.y + 1 + dy * (pulse + 2), c.x + dx * (pulse + 6), c.y + 1 + dy * (pulse + 6), "#e53935", 1.5);
  }
  const body = CRITTER_ART[c.type], k = body.scale * critterSizeFactor(c.type);
  bodyShadow(ctx, c.x, c.y + 1, body.rx * k, body.ry * k);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(c.dir * k, k);
  if (c.pooping) {                                                           // squatting: hunkers down at the back, with a little strain
    const u = 1 - c.pooping / 1.3, squat = Math.sin(Math.min(1, u * 1.15) * Math.PI);
    ctx.translate(Math.sin(state.time * 40) * squat * 0.4, 0);
    ctx.transform(1, 0, 0.18 * squat, 1 - 0.12 * squat, 0, 0);               // lean back and sink
  }
  DRAW[c.type](c.phase, moving, c);
  ctx.restore();
}

const FLOATING_DUCK = 1.19;  // the floating duck is drawn smaller than the walking one and shows only its top half: this makes the two read as the same size
// Butterflies, seen from above: two pairs of wings that beat in flight and slowly open and close at rest. They keep
// out of the rain, the snow and the dark, fading away as the weather comes in.
const BUTTERFLY_LOOKS = [   // each: its wings, their soft edge, and its markings; kind picks one of three builds
  { wing: "#f39a2d", edge: "#d07d1c", mark: "#4a2f1a" }, { wing: "#fafafa", edge: "#dfe5e8", mark: "#b9c3c9" }, { wing: "#f6d743", edge: "#dcbb2c", mark: "#b8901a" },
  { wing: "#6aa6e8", edge: "#4f8ad0", mark: "#2c5aa0" }, { wing: "#f08fb4", edge: "#d6739a", mark: "#a8456c" }, { wing: "#b48be0", edge: "#9a70c8", mark: "#6a45a0" },
  { wing: "#f2dc6a", edge: "#d6bf4c", mark: "#2b2420", kind: "swallowtail" },     // pale yellow with black bands, and a tail on each hindwing
  { wing: "#a8432f", edge: "#8a3525", mark: "#f3d36a", kind: "peacock" },         // rust red, with an eye-spot on every wing
];
export function drawButterfly(b) {                                    // one butterfly, in its place among everything else on the ground: draw.js sorts it by where it flies and scales it for depth
  const w = state.weather, shown = 1 - (w?.type ? w.intensity : 0);
  if (shown <= 0) return;
  const { wing, edge, mark, kind } = BUTTERFLY_LOOKS[Math.floor(b.look * BUTTERFLY_LOOKS.length)], k = b.size;
  const open = b.rest > 0 ? 0.35 + 0.65 * Math.abs(Math.sin(b.phase * 0.5)) : 0.25 + 0.75 * Math.abs(Math.sin(b.phase));   // how far the wings are spread
  ctx.globalAlpha = 0.16 * shown;
  if (b.rest <= 0) ellipse(ctx, b.x, b.y + 1, 2.4 * k, 1 * k, "#10200a");                      // a faint shadow on the grass below
  ctx.globalAlpha = shown;
  ctx.save();
  ctx.translate(b.x, b.y - b.z); ctx.rotate(b.heading); ctx.scale(k, k);   // nose along its flight; settled, it faces the way it came in
  for (const side of [-1, 1]) {
    if (kind === "swallowtail") poly(ctx, [[-1.9, side * (0.4 + 0.9 * open)], [-3.7, side * (0.7 + 1.5 * open)], [-2.1, side * (0.9 + 1.5 * open)]], wing, edge, 0.25);   // the tail
    ellipse(ctx, 0.5, side * (0.3 + 1.5 * open), 1.5, 0.4 + 1.7 * open, wing, edge, 0.25);    // forewing
    ellipse(ctx, -1.2, side * (0.3 + 1.1 * open), 1.2, 0.3 + 1.2 * open, wing, edge, 0.25);   // hindwing
    if (kind === "swallowtail") {                                                              // black bands across the wings
      line(ctx, 0.1, side * (0.5 + 0.6 * open), 1.2, side * (0.5 + 2.7 * open), mark, 0.35); line(ctx, -1.2, side * (0.4 + 0.5 * open), -1.6, side * (0.4 + 2 * open), mark, 0.35);
    } else if (kind === "peacock") {                                                           // eye-spots: a pale ring round a blue pupil
      for (const [x, reach, r] of [[0.7, 1.9, 0.55], [-1.3, 1.3, 0.45]]) { circle(ctx, x, side * (0.4 + reach * open), r * open, mark); circle(ctx, x, side * (0.4 + reach * open), r * 0.5 * open, "#3d6fd0"); }
    } else circle(ctx, 0.7, side * (0.4 + 1.9 * open), 0.35 * open, mark);                     // a spot near the tip
  }
  line(ctx, -1.6, 0, 1.7, 0, "#2b2420", 0.7);                                                  // body
  ctx.restore();
  ctx.globalAlpha = 1;
}

// Frogs on the lily pads, seen from the side: squat and lime green with a pale throat that swells when they croak;
// stretched out with their legs trailing in a hop; a ring on the water where one dives in or climbs out.
export function drawFrogs() {
  for (const f of state.frogs) {
    if (f.splash) {
      const p = f.splash.t / 0.45;
      ctx.globalAlpha = (1 - p) * 0.8;
      ellipse(ctx, f.splash.x, f.splash.y, 2 + p * 5, (2 + p * 5) * 0.5, null, "#e3f2fd", 1);
      ctx.globalAlpha = 1;
    }
    if (f.doing === "under") continue;
    const k = 0.79 * depthScale(f.y), body = "#9bcb45", dark = "#5f8f2a", edge = "#4b7422";
    ellipse(ctx, f.x + 0.8 * k, f.y + 0.4 * k, 3.4 * k, 1.1 * k, `rgba(10,32,40,${(0.26 / (1 + f.z * 0.12)).toFixed(3)})`);   // its shadow on the water (or the bank) below it, fainter the higher it hops
    ctx.save();
    ctx.translate(f.x, f.y - f.z); ctx.scale(f.dir * k, k);
    if (f.doing === "hop") {                                          // nose up on the way up, down on the way down, legs trailing
      ctx.rotate(-Math.cos(Math.min(1, f.t / f.dur) * Math.PI) * 0.6);
      line(ctx, -2, -1.2, -5.6, -0.2, dark, 1.1); line(ctx, -2, -2, -5.2, -2.2, dark, 1.1);
      ellipse(ctx, 0, -1.8, 3.4, 1.7, body, edge, 0.5);
    } else {
      const swell = f.croak > 0 ? Math.abs(Math.sin(f.croak * 10)) : 0;
      if (swell) circle(ctx, 2.4, -1, 1 + swell * 1.1, "#eef3c8", edge, 0.35);       // the throat swells with each croak
      ellipse(ctx, -1.7, -0.9, 1.9, 1.1, dark, edge, 0.4);                           // folded back leg
      line(ctx, -2.6, -0.2, -0.6, 0, dark, 0.8);                                     // its foot
      ellipse(ctx, 0, -1.8, 3, 2, body, edge, 0.5);                                  // body
      ellipse(ctx, 1.3, -1, 1.4, 0.9, "#e6edb5");                                    // pale belly
      line(ctx, 1.6, -0.9, 2.6, 0, dark, 0.8);                                       // front leg
    }
    ellipse(ctx, 2.2, -2.5, 1.8, 1.4, body, edge, 0.5);                              // head
    circle(ctx, 2.3, -3.7, 0.95, body, edge, 0.4); circle(ctx, 2.55, -3.7, 0.45, "#1b1b1b");   // the eye, on a bump
    circle(ctx, -0.6, -2.4, 0.45, dark); circle(ctx, 0.7, -2.9, 0.35, dark);         // spots
    ctx.restore();
  }
}

// A duck or a swan floating on a pond: only the top half shows above the water
export function drawWaterBird(kind, x, y, dir, t, black = false) {   // black: a black swan, not a white one
  const k = (CRITTER_ART[kind]?.scale || 1) * critterSizeFactor(kind) * (kind === "duck" ? FLOATING_DUCK : 1);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * k, k);
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = "#e3f2fd"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(-16, 5); ctx.moveTo(-4, 2); ctx.lineTo(-16, -1); ctx.stroke();   // wake follows the bird's scale
  ctx.globalAlpha = 1;
  if (kind === "swan") ellipse(ctx, 0.5 * dir, 0.8, 10.5, 2.6, "rgba(10,36,60,0.16)"); else ellipse(ctx, 0.5 * dir, 0.8, 7.5, 2, "rgba(10,36,60,0.16)");   // its shadow on the water, a little to the right whichever way it faces
  const body = () => {
  if (kind === "swan") {
    const [feathers, edge, wing, bill, eye] = black ? ["#2e2e33", "#141417", "#3d3d44", "#d6362f", "#e8483f"] : ["#fafafa", "#c3ccd1", "#ffffff", "#ff8f00", "#212121"];
    poly(ctx, [[-8, -4], [-12.5, -7.5], [-8, -1.5]], feathers, edge, 0.6);   // tail
    ellipse(ctx, 0, -2.5, 9, 4, feathers, edge, 0.7);                  // body
    ellipse(ctx, -1.5, -4.6, 6, 3.2, wing, edge, 0.6);             // folded wing, raised a little
    {                                                                        // the neck: a gentle S rising from the chest, thick at the base and slim at the head
      const N = [[4.5, -3], [9, -8], [2.4, -12.5], [4.4, -17]], front = [], back = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, u = 1 - t, half = 2.1 - t * 1.1;
        const at = (k) => u * u * u * N[0][k] + 3 * u * u * t * N[1][k] + 3 * u * t * t * N[2][k] + t * t * t * N[3][k];
        const go = (k) => 3 * u * u * (N[1][k] - N[0][k]) + 6 * u * t * (N[2][k] - N[1][k]) + 3 * t * t * (N[3][k] - N[2][k]);
        const dx = go(0), dy = go(1), l = Math.hypot(dx, dy) || 1;
        front.push([at(0) - dy / l * half, at(1) + dx / l * half]); back.unshift([at(0) + dy / l * half, at(1) - dx / l * half]);
      }
      poly(ctx, [...front, ...back], feathers, edge, 0.6);
      ellipse(ctx, 4.6, -3.2, 2.4, 1.6, feathers);                          // no seam where it joins the body
    }
    ctx.save(); ctx.translate(5.4, -17.2); ctx.rotate(Math.PI / 6);          // the head above the chest, face and bill tipped 30 degrees down
    ellipse(ctx, 0, 0, 2.5, 2, feathers, edge, 0.6);
    poly(ctx, [[2, -0.9], [6, 0.3], [2, 1.1]], bill);                        // bill
    if (black) poly(ctx, [[4.3, -0.25], [4.9, -0.05], [4.75, 0.52], [4.2, 0.62]], "#f5f5f5");   // a black swan's red bill has a pale bar near its tip
    else poly(ctx, [[1.9, -1.05], [2.6, -0.85], [2.5, 0.95], [1.9, 1.15]], "#212121");            // a white swan's has a thin black band where it meets the face
    circle(ctx, 0.8, -0.65, 0.55, eye);                                      // the eye, just behind the bill
    ctx.restore();
  } else {
    ellipse(ctx, 0, -1.5, 6.5, 3, "#8d6e63", "#75594c", 0.7);               // duck body
    ellipse(ctx, 0.5, -2, 4, 1.8, "#a1887f");
    poly(ctx, [[-6, -3], [-9.5, -5], [-6, -1]], "#5d4037");                // tail
    ctx.strokeStyle = "#2e7d32"; ctx.lineWidth = 2.6; ctx.lineCap = "round";   // the neck curls back, drawing the head in close over the breast
    ctx.beginPath(); ctx.moveTo(4.5, -2.6); ctx.quadraticCurveTo(5.2, -5, 3.4, -6.2); ctx.stroke();   // it rises from the front of the breast
    line(ctx, 3.4, -3.8, 5.9, -3.6, "#fafafa", 1);                          // collar
    ellipse(ctx, 3.4, -6.9, 3.1, 2.6, "#2e7d32", "#256a2a", 0.6);           // green head, longer than it is tall
    poly(ctx, [[5.6, -6.9], [9.1, -6.1], [5.6, -5.3]], "#fdd835");          // bill
    circle(ctx, 4.3, -7.6, 0.7, "#212121");
  }
  };
  ctx.save();                                                              // its reflection: the bird upside down under the waterline, squashed, faint, and wavering with the ripples
  ctx.transform(1, 0, Math.sin(t * 2.3) * 0.07, -0.72, 0, 0.6); ctx.globalAlpha = 0.24;
  body();
  ctx.restore();
  ctx.translate(0, Math.sin(t * 2) * 0.6);
  body();
  ctx.restore();
}

// Artwork scale and torso radii, excluding heads, tails, ears and antlers.
const CRITTER_ART = {
  bunny: { scale: 0.5, rx: 7, ry: 5 },
  chicken: { scale: 0.72, rx: 6, ry: 4.5 },
  duck: { scale: 0.72, rx: 7, ry: 4.5 },
  swan: { scale: 0.92, rx: 9, ry: 4 },                                       // only ever on the water
  fox: { scale: 0.61, rx: 11, ry: 5.5 },
  squirrel: { scale: 0.62, rx: 5, ry: 3 },
  deer: { scale: 0.86, rx: 12, ry: 7 },
  cow: { scale: 1.02, rx: 14, ry: 8 },
  sheep: { scale: 0.84, rx: 12, ry: 8 },
};

const DRAW = {
  bunny(phase, moving) {
    const hop = moving ? -Math.abs(Math.sin(phase)) * 6 : 0;
    ctx.translate(0, hop);
    ellipse(ctx, -2, -3, 4, 2, "#eeeeee");                         // back foot
    ellipse(ctx, 5, -2, 3, 1.8, "#eeeeee");                        // front foot
    ellipse(ctx, 0, -6, 7, 5, "#f5f5f5");                           // body
    circle(ctx, -7, -6, 2.2, "#ffffff");                            // tail
    circle(ctx, 7, -10, 4.5, "#f5f5f5");                            // head
    ellipse(ctx, 5, -18, 1.6, 5, "#f5f5f5");                        // ears
    ellipse(ctx, 8.5, -18, 1.6, 5, "#f5f5f5");
    ellipse(ctx, 5, -18, 0.7, 3.2, "#f8bbd0");
    ellipse(ctx, 8.5, -18, 0.7, 3.2, "#f8bbd0");
    circle(ctx, 9, -11, 0.9, "#212121");                           // eye
    circle(ctx, 11.5, -9, 0.8, "#f48fb1");                          // nose
  },

  deer(phase, moving, c) {
    const sw = moving ? Math.sin(phase) * 4 : 0;
    const nod = moving ? 0 : Math.sin(phase) * 2.5;                 // head bobs while grazing
    const edge = "#8f6332", rim = 0.65;                              // a soft outline a shade or two darker than the coat, round the whole silhouette
    const legs = [[-8, 1], [-4, -1], [6, 1], [10, -1]];
    for (const [lx, d] of legs) line(ctx, lx, -12, lx + sw * d, 0, edge, 1.3 + rim * 2);          // every outline first, so no leg is ringed where it crosses another
    line(ctx, -9, -16, -16, -13, edge, 2.2 + rim * 2);
    line(ctx, 10, -19, 15, -27 + nod, edge, 5 + rim * 2);          // neck outline sits behind the body
    for (const [lx, d] of legs) line(ctx, lx, -12, lx + sw * d, 0, "#9c6a35", 1.3);
    line(ctx, -9, -16, -16, -13, "#b07a3b", 2.2);                   // tail, rooted inside the body
    ellipse(ctx, 0, -15, 12, 7, "#b07a3b", edge, rim);              // body
    // Pale spots in two loose rows along its back. Each deer shifts and sizes them a little in its own way, the same
    // every frame, and may lack one or two; they are spaced so that no two can ever touch.
    const spot = rng(Math.floor((c?.home?.x ?? 0) * 7 + (c?.home?.y ?? 0) * 13));
    for (const [sx, sy] of [[-7, -17.5], [-2.5, -17.5], [2, -17.5], [6.5, -17.5], [-4.8, -13.8], [-0.3, -13.8], [4.2, -13.8]]) {
      const dx = (spot() - 0.5) * 1.2, dy = (spot() - 0.5) * 1.2, size = 0.7 + spot() * 0.45;
      if (spot() < 0.85) circle(ctx, sx + dx, sy + dy, size, "#efdcc3");
    }
    line(ctx, 10, -19, 15, -27 + nod, "#b07a3b", 5);                // neck
    ellipse(ctx, 17, -29 + nod, 5.5, 4, "#b07a3b", edge, rim);      // head
    ellipse(ctx, 21.5, -28 + nod, 2.5, 1.8, "#c9a06a", edge, 0.55); // muzzle, a lighter shade of the coat
    circle(ctx, 23, -28.5 + nod, 0.9, "#212121");                   // nose
    circle(ctx, 18, -30.5 + nod, 1, "#212121");                     // eye
    poly(ctx, [[13, -32 + nod], [11, -37 + nod], [15, -33 + nod]], "#b07a3b", edge, rim);   // ear
    line(ctx, 15, -33 + nod, 13, -41 + nod, "#5d4037", 1.5);        // antlers
    line(ctx, 14, -38 + nod, 11, -40 + nod, "#5d4037", 1.5);
    line(ctx, 15, -33 + nod, 18, -40 + nod, "#5d4037", 1.5);
    line(ctx, 17, -37 + nod, 20, -38 + nod, "#5d4037", 1.5);
  },



  fox(phase, moving) {
    const sw = moving ? Math.sin(phase) * 4 : 0;
    const nod = moving ? 0 : Math.sin(phase) * 1.5;
    for (const [lx, d] of [[-7, 1], [-3, -1], [5, 1], [8, -1]]) line(ctx, lx, -6, lx + sw * d, 0, "#4e342e", 2.2);
    ellipse(ctx, 0, -9, 11, 5.5, "#ef6c00", "#c75a14", 0.7);           // body
    ellipse(ctx, 2, -7, 7, 3, "#ffe0b2");                            // white belly
    line(ctx, -11, -10, -19, -7 + sw * 0.5, "#ef6c00", 5);           // bushy tail
    circle(ctx, -20, -6.5 + sw * 0.5, 3, "#fff3e0");                  // white tail tip
    circle(ctx, 11, -12 + nod, 5, "#ef6c00", "#c75a14", 0.7);           // head
    poly(ctx, [[8, -15 + nod], [9, -22 + nod], [12.5, -15.5 + nod]], "#ef6c00", "#c75a14", 0.7);   // ears
    poly(ctx, [[12, -15.5 + nod], [14.5, -21 + nod], [16, -14 + nod]], "#ef6c00", "#c75a14", 0.7);
    poly(ctx, [[9, -16 + nod], [9.5, -20 + nod], [11.5, -16 + nod]], "#3e2723");                   // black ear tips
    poly(ctx, [[13, -16 + nod], [14.5, -19.5 + nod], [15, -15 + nod]], "#3e2723");
    ellipse(ctx, 15, -10 + nod, 3.5, 2.5, "#fff3e0");                 // muzzle
    circle(ctx, 18, -10.5 + nod, 1.2, "#212121");                     // nose
    circle(ctx, 12.5, -13 + nod, 1.1, "#212121");                     // eye
  },

  // A dairy cow: big white body with black patches, a pink udder, a broad head with a pale muzzle,
  // short horns and floppy ears. Chews slowly when it stands still.
  cow(phase, moving) {
    const sw = moving ? Math.sin(phase) * 3 : 0;
    const chew = moving ? 0 : Math.sin(phase * 2) * 0.8;
    const white = "#f5f5f5", black = "#2b2b2b", pink = "#f8bbd0", horn = "#d7ccc8";
    const edge = "#c3c3c3", pinkEdge = "#d397ab", hornEdge = "#ada39f";   // each piece is outlined in a shade just darker than its own colour: close to it, as the pieces are pale
    const rim = 0.55, fine = 0.4;                                          // thinner than a tower's, in keeping with its size: the body's, and that of its small parts
    const legs = [[-9, 1], [-4, -1], [5, 1], [10, -1]];
    // Every outline that tucks behind the body first, so nothing is ringed where it joins. A leg's stops short of its hoof, which is black and not to be ringed in grey.
    for (const [lx, d] of legs) line(ctx, lx, -8, lx + sw * d * 0.85, -1.2, edge, 2.2 + fine * 2);
    line(ctx, -11, -18, -18, -10, edge, 1.3 + fine * 2);
    for (const [lx, d] of legs) {                                                                           // legs with hooves
      line(ctx, lx, -8, lx + sw * d, 0, white, 2.2);
      ellipse(ctx, lx + sw * d, 0.3, 1.6, 0.95, black);
    }
    line(ctx, -11, -18, -18, -10, white, 1.3); circle(ctx, -18.5, -9, 1.5, black);                           // tail with tuft, hanging from the top of the rump
    ellipse(ctx, 0, -14, 14, 8, white, edge, rim);                                                          // body
    ellipse(ctx, -5, -15, 5, 4, black); ellipse(ctx, 5, -11, 4, 3, black); ellipse(ctx, 2, -19, 3, 2, black);   // patches
    ellipse(ctx, -3.5, -7.5, 3.6, 2.2, pink, pinkEdge, fine);                                                // udder, just ahead of the hind legs
    for (const [x1, x2] of [[10.5, 9.5], [15, 16]]) { line(ctx, x1, -20.5, x2, -24, hornEdge, 1.8 + fine * 2); line(ctx, x1, -20.5, x2, -24, horn, 1.8); }   // short horns, rooted behind the head
    poly(ctx, [[9, -20], [5.5, -21], [8, -18]], white, edge, fine); poly(ctx, [[16, -20], [19.5, -21], [17, -18]], white, edge, fine);   // ears, likewise
    ellipse(ctx, 13, -16 + chew * 0.3, 6, 5, white, edge, 0.5);                                             // head
    ellipse(ctx, 16.5, -13 + chew, 4, 3, pink, pinkEdge, fine);                                              // muzzle
    circle(ctx, 15.5, -13.5 + chew, 0.6, "#b5667a"); circle(ctx, 17.8, -13.5 + chew, 0.6, "#b5667a");
    ellipse(ctx, 11, -17, 2.5, 2, black);                                                                   // eye patch
    circle(ctx, 11.5, -17, 0.9, "#212121"); circle(ctx, 11.8, -17.3, 0.3, "#fff");                            // eye
  },

  // A mallard duck: brown body, green head, yellow bill; waddles with a wagging tail
  duck(phase, moving) {
    const sw = moving ? Math.sin(phase) * 2 : 0, wag = Math.sin(phase * 2) * 1.5;
    for (const [hip, foot] of [[-1, -1 + sw], [2, 2 - sw]]) {                // legs, each ending in a webbed foot that points forward along the ground
      line(ctx, hip, -4, foot, 0, "#fb8c00", 1.5);
      poly(ctx, [[foot - 0.9, -0.3], [foot + 3.2, 0.5], [foot - 0.9, 1.1]], "#fb8c00", "#d06f00", 0.4);
    }
    ellipse(ctx, 0, -7, 7, 4.5, "#8d6e63", "#75594c", 0.7);          // body
    ellipse(ctx, 1, -7.5, 4.5, 2.5, "#a1887f");                    // folded wing
    poly(ctx, [[-6, -9], [-10, -11 + wag], [-7, -6]], "#5d4037");  // tail
    line(ctx, 5.6, -8.4, 4.9, -12.8, "#2e7d32", 3);                // neck, rising from the front of the breast
    ellipse(ctx, 5, -14.5, 3.5, 2.9, "#2e7d32", "#256a2a", 0.6);     // green head, longer than it is tall
    line(ctx, 3.8, -11.2, 6.7, -10.9, "#fafafa", 1.2);              // white collar
    poly(ctx, [[8, -14.5], [12, -13.5], [8, -12.5]], "#fdd835");     // bill
    circle(ctx, 6.3, -15.2, 0.8, "#212121");                        // eye
  },

  // A red squirrel: it bounds along with its bushy tail streaming, and sits up on its haunches to nibble a nut
  squirrel(phase, moving) {
    const fur = "#b5652c", edge = "#8a4a1e", pale = "#f1dcc0";
    const brush = (pts) => { for (const [color, width] of [[fur, 5.6], ["#c57a3d", 2.2]]) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); ctx.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]); ctx.stroke(); } };
    if (moving) {
      const s = Math.sin(phase), lift = Math.abs(s) * 1.6;
      brush([-4.5, -4 - lift, -7, -6 - lift, -9, -4 - lift + s, -12, -6.5 - lift + s * 1.5]);        // tail streaming behind
      line(ctx, 3.4, -2.6 - lift, 5.2 + s * 1.6, -0.2, edge, 1.2); line(ctx, -3, -2.6 - lift, -4.8 - s * 1.6, -0.2, edge, 1.2);   // legs reaching and gathering
      ellipse(ctx, 0, -3.8 - lift, 5.2, 2.6, fur, edge, 0.6);                                       // body, stretched out
      ellipse(ctx, 0.6, -2.9 - lift, 3.6, 1.2, pale);
      ellipse(ctx, 5.6, -5.6 - lift, 2.6, 2.2, fur, edge, 0.6);                                     // head
      poly(ctx, [[4.4, -7.4 - lift], [4.8, -9.8 - lift], [6, -7.6 - lift]], fur);                   // tufted ear
      circle(ctx, 6.6, -5.9 - lift, 0.6, "#1b1b1b"); circle(ctx, 8.1, -5.3 - lift, 0.4, "#3a2416");
      return;
    }
    const flick = Math.sin(phase * 0.8) * 0.8, nibble = Math.sin(phase * 6) * 0.3;
    brush([-2.6, -1, -8.5, -3, -8 + flick, -11, -3.6 + flick, -13]);                                 // tail curled up behind its back
    ellipse(ctx, 1.6, -0.4, 2, 0.8, edge);                                                           // feet
    ellipse(ctx, -0.6, -1.9, 2.8, 2, "#a85c27", edge, 0.5);                                          // haunches
    ellipse(ctx, 0, -4.6, 3.3, 4.5, fur, edge, 0.6);                                                 // body, upright
    ellipse(ctx, 1.2, -4.2, 1.8, 3.1, pale);                                                         // pale belly
    ellipse(ctx, 2.2, -10, 2.9, 2.5, fur, edge, 0.6);                                                // head
    poly(ctx, [[0.9, -11.9], [1.4, -14.6], [2.7, -12.2]], fur);                                      // tufted ear
    ellipse(ctx, 3.6, -9.2, 1.3, 0.9, pale);                                                         // cheek
    circle(ctx, 3.3, -10.4, 0.6, "#1b1b1b"); circle(ctx, 5, -9.7, 0.4, "#3a2416");
    line(ctx, 1.8, -6.8, 4.2, -7.6 + nibble, fur, 1.3);                                              // forepaws, holding ...
    circle(ctx, 4.7, -7.9 + nibble, 1.1, "#8d5a2b", "#5d3a1a", 0.4);                                 // ... a nut
  },

  chicken(phase, moving) {
    const sw = moving ? Math.sin(phase) * 2 : 0;
    const peck = moving ? 0 : Math.max(0, Math.sin(phase * 1.5)) * 3;
    line(ctx, -2, -4, -2 + sw, 0, "#f57f17", 1.5);                    // legs
    line(ctx, 2, -4, 2 - sw, 0, "#f57f17", 1.5);
    ellipse(ctx, 0, -8, 6, 4.5, "#fafafa");                            // body
    for (const [tx, ty] of [[-7, -11], [-8, -9], [-7, -7]]) line(ctx, -5, -9, tx, ty, "#e0e0e0", 1.5);   // tail feathers
    ellipse(ctx, 1, -8, 3, 2, "#eeeeee");                             // wing
    circle(ctx, 6, -12 + peck, 3, "#fafafa");                          // head
    poly(ctx, [[4.5, -14.5 + peck], [5.5, -17 + peck], [6.5, -15 + peck], [7.5, -17 + peck], [8, -14.5 + peck]], "#e53935");   // comb
    poly(ctx, [[8.5, -12 + peck], [11.5, -11 + peck], [8.5, -10.5 + peck]], "#fb8c00");               // beak
    circle(ctx, 8.5, -9.5 + peck, 1, "#e53935");                      // wattle
    circle(ctx, 7, -12.5 + peck, 0.8, "#212121");                     // eye
  },

  sheep(phase, moving) {
    const sw = moving ? Math.sin(phase) * 3 : 0;
    const graze = moving ? 0 : Math.max(0, Math.sin(phase)) * 3;    // head dips to nibble
    for (const [lx, d] of [[-6, 1], [-2, -1], [4, 1], [8, -1]]) line(ctx, lx, -8, lx + sw * d, 0, "#37474f", 2.5);
    for (const [bx, by, r] of [[-6, -11, 6], [0, -13, 7], [6, -11, 6], [-2, -9, 6], [3, -9, 6]]) circle(ctx, bx, by, r, "#fafafa", "#cfd8dc", 1);   // fluff
    ellipse(ctx, 11, -10 + graze, 4.5, 3.8, "#37474f");             // head
    ellipse(ctx, 8, -13 + graze, 2.5, 1.3, "#37474f");              // ear
    circle(ctx, 12.5, -11 + graze, 0.9, "#fff");                    // eye
    circle(ctx, 12.8, -11 + graze, 0.4, "#000");
  },
};
