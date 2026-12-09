import { state } from "./state.js";
import { map, roadDistance, pondPads, onWater } from "./map.js";
import { W, H, ROAD_EDGE, ANIMALS, critterSizeFactor } from "./config.js";
import { dist, rng } from "./util.js";
import { addFloater, addBurst, addBlood, makeCorpse } from "./combat.js";
import { sfx } from "./audio.js";
import { isPerformanceOption } from "./power.js";

// How each animal behaves: how fast it moves, how far it wanders from home,
// and how long it stands around (grazing) between walks.
const BEHAVIOUR = {
  bunny: { speed: 70, wander: 35, idleMin: 1.0, idleMax: 3.0, hops: true },
  deer:  { speed: 40, wander: 40, idleMin: 2.0, idleMax: 5.0 },
  sheep: { speed: 25, wander: 30, idleMin: 2.5, idleMax: 6.0 },
  fox:   { speed: 60, wander: 45, idleMin: 1.5, idleMax: 4.0 },
  chicken: { speed: 35, wander: 25, idleMin: 1.0, idleMax: 3.0 },
  cow:   { speed: 22, wander: 30, idleMin: 3.0, idleMax: 7.0 },
  duck:  { speed: 32, wander: 30, idleMin: 1.0, idleMax: 3.5 },
  squirrel: { speed: 95, wander: 38, idleMin: 0.8, idleMax: 4.5, hops: true },   // dashes about its tree, then sits up to nibble
};

const POOPERS = { sheep: 1.2, cow: 1.8, deer: 1.3, bunny: 0.9 };   // who poops, and how big (ducks are too polite)
const REAR = { sheep: 10, cow: 17, deer: 13, bunny: 7 };            // how far behind the animal's centre its rump is

export function initCritters() {
  state.poops = []; state.fish = []; state.butterflies = []; state.frogs = [];
  const few = state.fewAnimals = isPerformanceOption("lessAmbientLife");          // battery saver: fewer kinds, and fewer of each
  // A map shows at most seven kinds of ambient life (three with fewer animals), so no meadow turns into a zoo. A kind is counted once however
  // it varies: every fish is "fish", a duck is a duck on grass or water, a swan white or black. When the map could hold
  // more, which kinds stay is drawn from the map's own seed, so the same map always has the same wildlife.
  const trees = map.deco.filter((d) => d.type === "tree");
  const kinds = [...new Set([...map.critters.map((c) => c.type), ...map.ponds.flatMap((p) => (p.birds || []).map((b) => b.kind)),
    ...(map.rivers.length || map.ponds.length ? ["fish"] : []), ...(map.ponds.length ? ["frog"] : []),
    ...(map.deco.some((d) => d.type === "flower") ? ["butterfly"] : []), ...(trees.length >= 3 ? ["squirrel"] : [])])];
  const pick = rng(Math.floor(map.seed) || 1);
  for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(pick() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  state.wildlife = new Set(kinds.slice(0, few ? 3 : 7));
  if (state.wildlife.has("butterfly")) initButterflies(few);
  if (state.wildlife.has("frog")) initFrogs(few);
  for (const p of map.ponds) for (const b of p.birds || []) b.ring = birdRing(p, b);
  state.critters = map.critters.filter((c) => state.wildlife.has(c.type)).filter((c, i) => !few || i % 2 === 0).map((c) => ({
    type: c.type, home: { x: c.x, y: c.y }, x: c.x, y: c.y,
    dir: Math.random() < 0.5 ? 1 : -1, phase: Math.random() * 6,
    idle: 1 + Math.random() * 2, target: null,
    hp: ANIMALS[c.type].hits, fleeing: false,                    // counted in a legend's attacks, not in damage
  }));
  // Squirrels live at the foot of some of the trees. They are rolled here, not with the map, so every seed keeps the animals it had.
  const homes = [];
  for (let tries = 0; state.wildlife.has("squirrel") && tries < 40 && homes.length < Math.min(few ? 2 : 6, Math.round(trees.length / 5)); tries++) {
    const tree = trees[Math.floor(Math.random() * trees.length)], home = { x: tree.x + (Math.random() < 0.5 ? -9 : 9), y: tree.y + 5 };
    if (!offRoad(home) || onWater(home, 8) || homes.some((h) => dist(h, home) < 70)) continue;
    homes.push(home);
    state.critters.push({ type: "squirrel", home, x: home.x, y: home.y, dir: Math.random() < 0.5 ? 1 : -1, phase: Math.random() * 6, idle: 1 + Math.random() * 2, target: null, hp: ANIMALS.squirrel.hits, fleeing: false });
  }
}

// The ring a pond's duck or swan paddles round: its own, or the nearest one that keeps it clear of every lily pad. On a crowded
// pond it passes the pads more closely, and where they leave no clear ring at all it keeps its own and swims over them.
const BERTH = { duck: 9, swan: 13 };                                // how wide of a pad's edge each keeps
const RING_MIN = 0.1, SHORE_GAP = 0.07;                             // as fractions of the pond's radius: the tightest ring, and how near the bank one may run
export function birdRing(p, b) {
  const widest = Math.max(b.r, Math.min(...p.wobble) - SHORE_GAP);
  for (const berth of [BERTH[b.kind], BERTH[b.kind] / 2, 0]) {
    const bands = pondPads(p).map((pad) => {                        // the rings each pad blocks, from its near edge to its far one
      const reach = pad.r + berth, spots = Array.from({ length: 16 }, (_, k) => Math.hypot((pad.x + Math.cos(k * Math.PI / 8) * reach - p.x) / p.rx, (pad.y + Math.sin(k * Math.PI / 8) * reach - p.y) / p.ry));
      return [dist(pad, p) <= reach ? 0 : Math.min(...spots), Math.max(...spots)];
    });
    const clear = [b.r, ...bands.flat()].filter((r) => r >= RING_MIN && r <= widest && bands.every(([near, far]) => r <= near || r >= far));
    if (clear.length) return clear.sort((r, q) => Math.abs(r - b.r) - Math.abs(q - b.r))[0];
  }
  return b.r;
}

// A legend caught one. It vanishes in a puff, leaves a small splash, and earns some gold.
export function slayCritter(c) {
  if (!state.critters.includes(c)) return;
  state.critters = state.critters.filter((x) => x !== c);
  const reward = Math.round(ANIMALS[c.type].gold * state.diff.goldMul);   // by size, growing with the level as monsters' rewards do
  state.gold += reward;
  addFloater(c.x, c.y - 16, `+${reward}`, "#ffd54f");
  addBurst(c.x, c.y, 12, "rgba(255,255,255,0.8)");
  const size = (c.type === "deer" || c.type === "cow" ? 22 : c.type === "chicken" || c.type === "duck" || c.type === "squirrel" ? 10 : 16) * critterSizeFactor(c.type);
  addBlood(c.x, c.y, size);
  state.corpses.push(makeCorpse(c.x, c.y, c.type, { size }, c.dir, c.phase, { critter: true }));   // its little skeleton stays a while
  sfx("die", 0.08); sfx("coin", 0.12);
}

// Animals keep off the road, with a margin between their range and the road's bank
const offRoad = (p) => roadDistance(p) > ROAD_EDGE + 12;
// Is the way from a to q dry? Land animals keep out of rivers and ponds: neither the place they make for nor any step of the way there may be on water (or its very edge)
const dryWay = (a, q) => { const n = Math.max(1, Math.ceil(dist(a, q) / 8)); for (let i = 1; i <= n; i++) if (onWater({ x: a.x + (q.x - a.x) * i / n, y: a.y + (q.y - a.y) * i / n }, 5)) return false; return true; };

// ---------- Butterflies ----------
// A few butterflies live among the flowers: each flits to a flower, settles on it with its wings slowly opening and
// closing, then flits on, mostly within its own patch and now and then away to another.
const FLIGHT = 9, PERCH = 1;                                        // how high above the ground a butterfly flies, and sits on a flower head
function initButterflies(few) {
  const flowers = map.deco.filter((d) => d.type === "flower");
  if (!flowers.length) return;
  const count = few ? Math.min(5, Math.max(1, Math.round(flowers.length / 12))) : Math.min(14, Math.max(2, Math.round(flowers.length / 5)));
  for (let i = 0; i < count; i++) {
    const f = flowers[Math.floor(Math.random() * flowers.length)];
    state.butterflies.push({ x: f.x, y: f.y, z: PERCH, flower: f, target: null, rest: Math.random() * 3, phase: Math.random() * 6, heading: Math.random() * Math.PI * 2,
      speed: 26 + Math.random() * 14, size: 0.77 + Math.random() * 0.13, look: Math.random() });
  }
}
function updateButterflies(dt) {
  const flowers = map.deco.filter((d) => d.type === "flower");
  for (const b of state.butterflies) {
    if (b.rest > 0) {                                               // settled on a flower
      b.rest -= dt; b.phase += dt * 2.6;
      if (b.rest > 0) continue;
      const near = flowers.filter((f) => f !== b.flower && dist(f, b.flower) < (Math.random() < 0.75 ? 70 : 320));
      b.target = near.length ? near[Math.floor(Math.random() * near.length)] : flowers[Math.floor(Math.random() * flowers.length)];
    }
    const t = b.target, dx = t.x - b.x, dy = t.y - b.y, d = Math.hypot(dx, dy) || 1;
    b.phase += dt * 20;                                             // wings beating
    const drift = Math.min(1, d / 30);                              // the flight wanders, and steadies as it nears the flower
    const vx = dx / d * b.speed + Math.sin(b.phase * 0.17) * 22 * drift, vy = dy / d * b.speed + Math.cos(b.phase * 0.23) * 16 * drift;
    b.x += vx * dt; b.y += vy * dt; b.heading = Math.atan2(vy, vx);
    b.z += ((d < 14 ? PERCH : FLIGHT + Math.sin(b.phase * 0.11) * 3) - b.z) * Math.min(1, dt * 6);   // down onto the flower as it arrives
    if (d < 3) { b.x = t.x; b.y = t.y; b.flower = t; b.target = null; b.rest = 1.5 + Math.random() * 4; }
  }
}

// ---------- Frogs ----------
// A frog or two lives on nearly every pond. It sits on a lily pad, croaking now and then, until it hops to another pad or
// dives in with a plop; a diver stays under a while, then climbs out onto a pad, or swims to the edge and hops up
// onto the bank, where it sits until it jumps back in.
const sitTime = () => 3 + Math.random() * 7;
// A point on a pond's rim in direction a, `out` beyond its outline (negative: in the water)
function pondRim(pond, a, out) {
  const n = pond.wobble.length, at = (a / (Math.PI * 2)) * n, i = Math.floor(at) % n, k = pond.wobble[i] + (pond.wobble[(i + 1) % n] - pond.wobble[i]) * (at - Math.floor(at));
  return { x: pond.x + Math.cos(a) * (pond.rx * k + out), y: pond.y + Math.sin(a) * (pond.ry * k + out) };
}
function initFrogs(few) {
  for (const pond of map.ponds) {
    const pads = pondPads(pond).filter((pad, i) => i > 0), count = few ? (Math.random() < 0.5 ? 1 : 0) : Math.random() < 0.1 ? 0 : pond.rx >= 90 && Math.random() < 0.6 ? 2 : 1;   // not the pad with the flower
    for (let i = 0; i < count; i++) {
      const pad = pads[i % pads.length];
      state.frogs.push({ pond, pads, pad, x: pad.x, y: pad.y, z: 0, dir: Math.random() < 0.5 ? 1 : -1, doing: "sit", wait: sitTime() * Math.random(), croak: 0, nextCroak: 1 + Math.random() * 6, splash: null });
    }
  }
}
function updateFrogs(dt) {
  const leap = (f, to, dive) => Object.assign(f, { doing: "hop", from: { x: f.x, y: f.y }, to, dive, t: 0, dur: 0.32 + Math.hypot(to.x - f.x, to.y - f.y) / 130, dir: to.x >= f.x ? 1 : -1, croak: 0 });
  for (const f of state.frogs) {
    if (f.splash && (f.splash.t += dt) > 0.45) f.splash = null;
    if (f.doing === "sit") {
      if (f.croak > 0) f.croak -= dt;
      else if ((f.nextCroak -= dt) <= 0) { f.croak = 0.9; f.nextCroak = 3 + Math.random() * 7; }
      if ((f.wait -= dt) > 0) continue;
      if (f.pad.bank) { leap(f, f.pad.water, true); continue; }     // off the bank and back into the pond
      const free = f.pads.filter((pad) => pad !== f.pad && !state.frogs.some((g) => g !== f && (g.pad === pad || g.to === pad)));
      const a = Math.random() * Math.PI * 2, water = { x: f.x + Math.cos(a) * (f.pad.r + 9), y: f.y + Math.sin(a) * (f.pad.r + 9) * 0.6 };
      if (free.length && Math.random() < 0.5) leap(f, free[Math.floor(Math.random() * free.length)], false);
      else if (onWater(water, -4)) leap(f, water, true);
      else f.wait = 1;                                              // nowhere to go just now
    } else if (f.doing === "hop") {
      const p = Math.min(1, (f.t += dt) / f.dur);
      f.x = f.from.x + (f.to.x - f.from.x) * p; f.y = f.from.y + (f.to.y - f.from.y) * p; f.z = Math.sin(p * Math.PI) * (5 + f.dur * 8);
      if (p < 1) continue;
      f.z = 0;
      if (f.dive) { f.doing = "under"; f.pad = null; f.wait = 1.5 + Math.random() * 2.5; f.splash = { x: f.x, y: f.y, t: 0 }; }
      else { f.doing = "sit"; f.pad = f.to; f.wait = sitTime(); }
      f.to = null;
    } else if ((f.wait -= dt) <= 0) {                               // under water: it comes up onto a free pad
      const free = f.pads.filter((pad) => !state.frogs.some((g) => g !== f && (g.pad === pad || g.to === pad)));
      if (!free.length || Math.random() < 0.35) {                   // to the edge, and up onto the bank
        const a = Math.random() * Math.PI * 2, water = pondRim(f.pond, a, -7);
        Object.assign(f, { x: water.x, y: water.y, splash: { ...water, t: 0 } });
        leap(f, { ...pondRim(f.pond, a, 5), bank: true, water }, false);
        continue;
      }
      f.pad = free[Math.floor(Math.random() * free.length)];
      Object.assign(f, { doing: "sit", x: f.pad.x, y: f.pad.y, wait: sitTime(), splash: { x: f.pad.x, y: f.pad.y + 1, t: 0 } });
    }
  }
}

export function updateCritters(dt) {
  updateButterflies(dt); updateFrogs(dt);
  const hunters = state.legends.filter((h) => h.hp > 0 && h.hunt);
  const huntedBy = (c) => hunters.find((h) => h.hunt === c);
  for (const p of state.poops) { p.life -= dt; p.age += dt; }
  state.poops = state.poops.filter((p) => p.life > 0);
  for (const c of state.critters) {
    // Grazers leave the odd dropping behind while they stand about: a little squat, then the dropping falls
    if (!c.fleeing && !c.target && !c.pooping && POOPERS[c.type] && Math.random() < dt * 0.025 && state.poops.length < 60) {
      c.pooping = 1.3; c.poopDue = 0.55;                                           // the squat lasts 1.3s; the dropping lands a little way in
      c.idle = Math.max(c.idle || 0, 1.5);                                          // and the animal stays put for it
    }
    if (c.pooping && c.fleeing) { c.pooping = 0; c.poopDue = null; }           // no time for that when chased
    if (c.pooping) {
      c.pooping -= dt;
      if (c.poopDue !== null && (c.poopDue -= dt) <= 0) {
        const k = critterSizeFactor(c.type);
        state.poops.push({ x: c.x - c.dir * REAR[c.type] * k, y: c.y + 2 * k, size: POOPERS[c.type] * k, n: 1 + Math.floor(Math.random() * 3), life: 45, age: 0, seed: Math.random() * 10 });
        c.poopDue = null;
      }
      if (c.pooping <= 0) c.pooping = 0;
    }
    const b = BEHAVIOUR[c.type];
    const hunter = huntedBy(c);
    c.hunted = !!hunter;
    // Being chased by a legend: run away (legends are faster, but it's a chase)
    if (hunter && dist(c, hunter) < 90) {
      // Run away, but never onto the road or into water: try straight away first, then angles off to either side
      const dx = c.x - hunter.x, dy = c.y - hunter.y, d = Math.hypot(dx, dy) || 1, a0 = Math.atan2(dy, dx);
      let flee = null;
      for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
        const q = { x: Math.max(16, Math.min(W - 16, c.x + Math.cos(a0 + da) * 40)), y: Math.max(20, Math.min(H - 20, c.y + Math.sin(a0 + da) * 40)) };
        if (offRoad(q) && offRoad({ x: (c.x + q.x) / 2, y: (c.y + q.y) / 2 }) && dryWay(c, q)) { flee = q; break; }
      }
      if (flee) { c.target = flee; c.dir = flee.x >= c.x ? 1 : -1; c.fleeing = true; }
    }
    if (c.target) {
      const d = dist(c, c.target);
      const step = Math.min(b.speed * (c.fleeing ? 1.2 : 1) * dt, d);   // a fright makes them quicker, but a legend still catches up
      c.x += ((c.target.x - c.x) / d) * step;
      c.y += ((c.target.y - c.y) / d) * step;
      c.phase += dt * (b.hops ? 9 : 8);
      if (d <= step + 0.5) { c.target = null; c.idle = c.fleeing ? 0.2 : b.idleMin + Math.random() * (b.idleMax - b.idleMin); c.phase = 0; c.fleeing = false; }
    } else {
      c.idle -= dt;
      c.phase += dt * 2;                       // slow grazing nod
      if (c.idle <= 0) {
        // Somewhere near home that keeps a clear margin from any road (and so does the way there), and is reached without wetting a foot
        for (let tries = 0; tries < 8; tries++) {
          const a = Math.random() * Math.PI * 2, r = b.wander * (0.4 + Math.random() * 0.6);
          const q = { x: c.home.x + Math.cos(a) * r, y: c.home.y + Math.sin(a) * r };
          if (!offRoad(q) || !offRoad({ x: (c.x + q.x) / 2, y: (c.y + q.y) / 2 }) || !dryWay(c, q)) continue;
          c.target = q; c.dir = q.x >= c.x ? 1 : -1; break;
        }
        if (!c.target) c.idle = 0.5 + Math.random();                     // nowhere good to go just now: graze a little longer
      }
    }
  }
}
