import { state } from "./state.js";
import { map, roadDistance } from "./map.js";
import { W, H, ROAD_EDGE, critterSizeFactor } from "./config.js";
import { dist } from "./util.js";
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
};

const POOPERS = { sheep: 1.2, cow: 1.8, deer: 1.3, bunny: 0.9 };   // who poops, and how big (ducks are too polite)
const REAR = { sheep: 10, cow: 17, deer: 13, bunny: 7 };            // how far behind the animal's centre its rump is

export function initCritters() {
  state.poops = []; state.fish = []; state.butterflies = [];
  if (isPerformanceOption("lessAmbientLife")) { state.critters = []; return; }   // battery saver: no animals this round
  initButterflies();
  state.critters = map.critters.map((c) => ({
    type: c.type, home: { x: c.x, y: c.y }, x: c.x, y: c.y,
    dir: Math.random() < 0.5 ? 1 : -1, phase: Math.random() * 6,
    idle: 1 + Math.random() * 2, target: null,
    hp: 10, fleeing: false,
  }));
}

// A legend caught one. It vanishes in a puff, leaves a small splash, and earns a little gold.
export function slayCritter(c) {
  if (!state.critters.includes(c)) return;
  state.critters = state.critters.filter((x) => x !== c);
  state.gold += 2;
  addFloater(c.x, c.y - 16, "+2", "#ffd54f");
  addBurst(c.x, c.y, 12, "rgba(255,255,255,0.8)");
  const size = (c.type === "deer" || c.type === "cow" ? 22 : c.type === "chicken" || c.type === "duck" ? 10 : 16) * critterSizeFactor(c.type);
  addBlood(c.x, c.y, size);
  state.corpses.push(makeCorpse(c.x, c.y, c.type, { size }, c.dir, c.phase, { critter: true }));   // its little skeleton stays a while
  sfx("die", 0.08); sfx("coin", 0.12);
}

// Animals keep off the road, with a margin between their range and the road's bank
const offRoad = (p) => roadDistance(p) > ROAD_EDGE + 12;

// ---------- Butterflies ----------
// A few butterflies live among the flowers: each flits to a flower, settles on it with its wings slowly opening and
// closing, then flits on, mostly within its own patch and now and then away to another.
const FLIGHT = 9, PERCH = 1;                                        // how high above the ground a butterfly flies, and sits on a flower head
function initButterflies() {
  const flowers = map.deco.filter((d) => d.type === "flower");
  if (!flowers.length) return;
  const count = Math.min(14, Math.max(2, Math.round(flowers.length / 5)));
  for (let i = 0; i < count; i++) {
    const f = flowers[Math.floor(Math.random() * flowers.length)];
    state.butterflies.push({ x: f.x, y: f.y, z: PERCH, flower: f, target: null, rest: Math.random() * 3, phase: Math.random() * 6, heading: Math.random() * Math.PI * 2,
      speed: 26 + Math.random() * 14, size: 0.75 + Math.random() * 0.2, look: Math.random() });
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

export function updateCritters(dt) {
  updateButterflies(dt);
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
      // Run away, but never onto the road: try straight away first, then angles off to either side
      const dx = c.x - hunter.x, dy = c.y - hunter.y, d = Math.hypot(dx, dy) || 1, a0 = Math.atan2(dy, dx);
      let flee = null;
      for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
        const q = { x: Math.max(16, Math.min(W - 16, c.x + Math.cos(a0 + da) * 40)), y: Math.max(20, Math.min(H - 20, c.y + Math.sin(a0 + da) * 40)) };
        if (offRoad(q) && offRoad({ x: (c.x + q.x) / 2, y: (c.y + q.y) / 2 })) { flee = q; break; }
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
        // Somewhere near home that keeps a clear margin from any road (and so does the way there)
        for (let tries = 0; tries < 8; tries++) {
          const a = Math.random() * Math.PI * 2, r = b.wander * (0.4 + Math.random() * 0.6);
          const q = { x: c.home.x + Math.cos(a) * r, y: c.home.y + Math.sin(a) * r };
          if (!offRoad(q) || !offRoad({ x: (c.x + q.x) / 2, y: (c.y + q.y) / 2 })) continue;
          c.target = q; c.dir = q.x >= c.x ? 1 : -1; break;
        }
        if (!c.target) c.idle = 0.5 + Math.random();                     // nowhere good to go just now: graze a little longer
      }
    }
  }
}
