import { TOWERS, MAX_LEVEL, UPGRADE_COST_FACTOR, ABILITIES, ABILITY_COST_FACTOR, W, H, SPOT_SQUASH, arrowArc, flightHeight } from "./config.js";
import { leadAim } from "./combat.js";
import { closestPointOnPath, groundDist, clamp } from "./util.js";
import { map, roadDistance } from "./map.js";
import { depthScale } from "./render/scenery.js";
import { SPECIALIZATIONS } from "./specializations.js";

const damageAt = (t, level) => t.def.damage * (1 + 0.6 * (level - 1));
const rateAt = (t, level) => t.def.rate * (1 + 0.08 * (level - 1));
const rangeAt = (t, level) => t.def.range + 18 * (level - 1);
const hpAt = (t, level) => Math.round(t.def.soldierHp * (1 + 0.6 * (level - 1)));

// Retained crews and guards use the same tier scaling as ordinary upgrades.
export const foundationDamage = (t) => Math.round(damageAt(t, 3));
export const foundationRate = (t) => rateAt(t, 3);
export const foundationRange = (t) => rangeAt(t, 3);

// Ordinary tiers scale base stats; specializations can define their own attack loop.
const FINAL = (t) => (t.level >= MAX_LEVEL ? 1 : 0);
export const towerRange = (t) => specializationDef(t)?.range ?? rangeAt(t, t.level) + 20 * FINAL(t);
export const towerDamage = (t) => specializationDef(t)?.damage ?? Math.round(damageAt(t, t.level) * (1 + 0.2 * FINAL(t)));
export const towerRate = (t) => specializationDef(t)?.rate ?? rateAt(t, t.level) * (1 + 0.15 * FINAL(t));
export const upgradeCost = (t) => Math.round(t.def.cost * UPGRADE_COST_FACTOR * t.level);
export const sellValue = (t) => Math.round(t.spent * 0.7);
export const canUpgrade = (t) => t.level < MAX_LEVEL - 1;               // plain upgrades up to level 3 ...
export const canSpecialise = (t) => t.level === MAX_LEVEL - 1;         // ... then choose an ability or specialization for level 4
export const abilityCost = (t) => Math.round(t.def.cost * ABILITY_COST_FACTOR);
export const specializationDef = (t) => SPECIALIZATIONS[t.type]?.[t.specialization] || null;
export const abilityDef = (t) => (t.ability ? ABILITIES[t.type]?.[t.ability] : null);
export const skillRank = (t, key) => t.skills?.[key] || 0;
export const skillCost = (t, key) => specializationDef(t)?.skills[key]?.costs[skillRank(t, key)] ?? null;
export function specialize(t, key) {
  const def = SPECIALIZATIONS[t.type]?.[key];
  if (!def || !canSpecialise(t)) return false;
  t.specialization = key; t.skills = {}; t.level = MAX_LEVEL;
  if (key === "thorn") t.angle = -Math.PI / 2;                 // the Thornweavers' archers start out looking toward their pole (see drawArcherTower), until they have something to aim at
  // Replace the squad in place; retain wounds, cooldowns and fallen-unit respawn timers.
  if (t.def.soldiers) {
    t.soldiers = t.soldiers.filter((soldier) => !soldier.hatchling).sort((a, b) => Number(b.hp > 0) - Number(a.hp > 0)).slice(0, def.count);
    for (const soldier of t.soldiers) soldier.specialization = key;
  }
  t.hatchCd = null;
  t.cd = 0;
  t.spent += def.cost;
  return true;
}
export function trainSkill(t, key) {
  const cost = skillCost(t, key);
  if (cost === null) return false;
  t.skills[key] = skillRank(t, key) + 1;
  t.spent += cost;
  return true;
}
export const visLevel = (t) => Math.min(t.level, 3);                   // ordinary art has three tiers; paths provide their own art

// Archer structures stay close to the build pad width; projectiles use the same visual scale.
export const ARCHER_ART_SCALE = 0.8;
export const ROOST_ART_SCALE = ARCHER_ART_SCALE * 1.1;   // the Falcon Roost (its tree, its falconer and its falcons) is drawn a little larger than the other archer towers
// The Falcon Roost is a bare tree: the first falcon stands on the tip of its tall limb, the second on the tip of its low one, the third on its middle one.
const FALCON_PERCHES = [[-13, -107], [33.5, -63], [8, -89]];
// The tower is drawn larger the nearer it stands (depthScale), so the tips of its limbs move with it.
export const roostSide = (t) => ((Math.floor((t.looks?.roof ?? 0) * 1e6) + (t.spot || 0)) % 2 ? -1 : 1);   // which way round a Falcon Roost grows: 1 with its tall limb on the left, -1 mirrored (fixed for each tower; the artwork follows)
export const falconPerch = (t, index) => { const k = ROOST_ART_SCALE * depthScale(t.y); return { x: t.x + FALCON_PERCHES[index][0] * roostSide(t) * k, y: t.y + FALCON_PERCHES[index][1] * k }; };
export const FALCONER_DECK = 49;                                       // how high the roost's lone falconer stands, on the plank in the tree's fork
const falconer = (t) => t.specialization === "falcon";
// The Moonbow: its lower deck stands MOON_DECK above the build spot (as high as tier 3's), its upper deck MOON_UPPER above that, and the pin its great bow
// tips on MOON_PIN above the upper deck. MOON_SIZE: how large the bow, its stock and its bolt are drawn.
// Its aim is two angles: phi, the way it is turned on the ground (0 to the right, a quarter turn toward the viewer), and eps, how far its nose is tipped down.
export const MOON_DECK = 52, MOON_UPPER = 30, MOON_PIN = 10, MOON_SIZE = 0.65;
const moonPin = (t) => (MOON_DECK + 6 + MOON_UPPER + 2.5 + MOON_PIN) * ARCHER_ART_SCALE * depthScale(t.y);   // how high the pin stands over the build spot, on screen
export function moonAim(t) {
  t.moonPhi ??= clearSide(t) < 0 ? 0 : Math.PI; t.moonEps ??= 0.35;   // a new one looks out toward the road
  return { phi: t.moonPhi, eps: t.moonEps };
}
// The aim that points it straight at a target on the ground
export function moonAimAt(t, target) {
  const gx = target.x - t.x, gz = (target.y - 6 - t.y) / SPOT_SQUASH;
  return { phi: Math.atan2(gz, gx), eps: Math.atan2(moonPin(t), Math.hypot(gx, gz)) };
}
// How the engine's own directions lie on the screen for an aim: A along its stock toward its nose, U up across it (the bow stands in the plane of the two).
// U leans a little as the stock swings toward or away from the viewer, so the bow never closes to a line.
export function moonAxes(phi, eps) {
  const c = Math.cos(eps), s = Math.sin(eps), cp = Math.cos(phi), sp = Math.sin(phi);
  return [[c * cp, c * sp * SPOT_SQUASH + s], [s * cp + 0.3 * sp, s * sp * SPOT_SQUASH - c]];
}
export function moonbowOrigin(t) {                                      // the head of the bolt lying on its stock
  const { phi, eps } = moonAim(t), [A, U] = moonAxes(phi, eps), k = ARCHER_ART_SCALE * depthScale(t.y);
  return { x: t.x + (33 * A[0] + 3.2 * U[0]) * k * MOON_SIZE, y: t.y - moonPin(t) + (33 * A[1] + 3.2 * U[1]) * k * MOON_SIZE };
}

// How tall the ranged towers are (used for drawing and for where shots start).
export const archerHeight = (lv) => 34 + Math.min(lv, 3) * 6;
export const mageHeight = (lv) => 36 + Math.min(lv, 3) * 6;
export const teslaHeight = (lv) => 34 + Math.min(lv, 3) * 8;
export const ballistaHeight = (lv) => 30 + Math.min(lv, 3) * 6;

// How much room each tower's building takes up on screen, as [half its width, its height above the build spot], before depth scaling.
// One entry per look: levels 1 to 3, then any specialization or ability that changes the building. Keep these in step with the artwork;
// a new tower type needs its own row. The builders' scaffold is fitted to them.
const TOWER_SIZES = {
  archer:   { 1: [19, 57], 2: [29, 76], 3: [31, 104], falcon: [29, 95], thorn: [38, 94], moon: [37, 113] },
  mage:     { 1: [17, 79], 2: [17, 86], 3: [22, 95], storm: [22, 99] },
  cannon:   { 1: [28, 31], 2: [28, 37], 3: [31, 44] },
  tesla:    { 1: [17, 61], 2: [17, 73], 3: [22, 81], overcharge: [22, 95] },
  ballista: { 1: [25, 69], 2: [25, 78], 3: [30, 88] },
  barracks: { 1: [18, 24], 2: [21, 30], 3: [23, 39], cloud: [22, 46], brood: [21, 27], colossus: [22, 37] },
};
export function towerSize(t) {
  const sizes = TOWER_SIZES[t.type], [half, height] = sizes[t.specialization] || sizes[t.ability] || sizes[Math.min(t.level, 3)];
  return { half, height };
}

// Where each archer stands on the platform: one girl at level 1, two at level 2, three at level 3. The first two keep
// their sides when the third joins, on the step between and behind them (the artwork draws the last slot first).
export const archerSlots = (lv, base = false) =>   // base: the plain tier 3 tower, whose third archer stands further back on the deck, between the other two (the specializations keep her on a step)
  lv === 1 ? [{ dx: 0, dy: 0 }]
  : lv === 2 ? [{ dx: -8, dy: 0 }, { dx: 8, dy: 0 }]
  : base ? [{ dx: -11, dy: 0.5 }, { dx: 11, dy: 0.5 }, { dx: 2, dy: -3.5 }]
  : [{ dx: -11, dy: 0 }, { dx: 11, dy: 0 }, { dx: 0, dy: -7 }];

// The Thornweavers' deck carries two archers at the pole's end; the third of the crew works the windlass at the other end, by the ladder.
const THORN_SLOTS = { 1: [{ dx: -4.5, dy: 0 }, { dx: -17.5, dy: 0 }], [-1]: [{ dx: -1.5, dy: 0 }, { dx: 11.5, dy: 0 }] };
export const crewSlots = (t, lv = t.level) => (t.specialization === "thorn" ? THORN_SLOTS[clearSide(t)] : archerSlots(lv, !t.specialization));

// Which way round a tower is built when its artwork has a side to it: 1 as drawn, -1 the other way round, whenever the road lies
// nearer its right-hand side than its left, however far off. The base archer tower's ladder hangs off the right (1) or the left (-1);
// the Thornweavers' cart has its ladder on the right and its pole on the left (1), or the reverse (-1), so the pole stands toward the road.
// Every tower that can be built either way round follows this one rule (see "Tower sides" in AGENTS.md). Worked out once per tower.
const clearSides = new WeakMap();
export function clearSide(t) {
  let side = clearSides.get(t);
  if (!side) {
    const foot = (s) => (map.paths?.length ? roadDistance({ x: t.x + s * 30 * depthScale(t.y), y: t.y + 3 }) : Infinity);
    clearSides.set(t, side = foot(1) < foot(-1) ? -1 : 1);
  }
  return side;
}

// The way the archers on the deck look and aim: from the deck toward the target, not from the tower's foot.
export const crewAim = (t, target) => Math.atan2(target.y - (t.y - (falconer(t) ? (FALCONER_DECK + 14) * ROOST_ART_SCALE : (archerHeight(t.level) + 20) * ARCHER_ART_SCALE)), target.x - t.x);

// An archer's bow, held out from her shoulder (x, y) along her aim: where her arrow lies when she lets it go. Her arm turns as the artwork's does,
// no further than BOW_SWING up or down from level (the artwork's own limit), toward whichever side the target is on.
const BOW_REACH = 12.3, BOW_SWING = 1.35;
function bowAt(t, x, y, k) {
  const aim = t.bowAngle ?? t.angle, dir = Math.cos(aim) >= 0 ? 1 : -1, turn = dir === 1 ? aim : Math.PI - aim;
  const a = Math.max(-BOW_SWING, Math.min(BOW_SWING, Math.atan2(Math.sin(turn), Math.cos(turn))));
  return { x: x + dir * Math.cos(a) * BOW_REACH * k, y: y + Math.sin(a) * BOW_REACH * k };
}

// The shoulder of the archer whose turn it is to shoot, and the scale she is drawn at
function shoulder(t) {
  const ds = depthScale(t.y + 12), on = (x, y, k) => [t.x + (x - t.x) * ds, t.y + 12 + (y - t.y - 12) * ds, k * ds];   // a tower is drawn smaller the further back it stands, about its foot (12 below its spot): she stands where that puts her
  if (falconer(t)) return on(t.x, t.y - (FALCONER_DECK + 14) * ROOST_ART_SCALE, ROOST_ART_SCALE);
  const slots = crewSlots(t), s = slots[t.shooter % slots.length];
  return on(t.x + s.dx * ARCHER_ART_SCALE, t.y + (-archerHeight(t.level) - 20 + s.dy) * ARCHER_ART_SCALE, ARCHER_ART_SCALE);
}
// An archer looses at a target: she turns her bow to the very line her arrow will leave along (toward where the target will be when it
// lands, and up along the start of its arc), and the arrow starts from the bow. Sets that line (bowAngle), which she holds only while the shot lasts:
// between shots the crew holds its bows lower, straight at the target (angle). Returns where the arrow starts.
export function bowShot(t, target, speed) {
  const [x, y, k] = shoulder(t);
  let o = { x, y };
  for (let i = 0; i < 2; i++) { const aim = leadAim(o, target, speed), rise = 4 * arrowArc(Math.hypot(aim.x - o.x, aim.y - o.y)) + flightHeight(target); t.bowAngle = Math.atan2(aim.y - rise - o.y, aim.x - o.x); o = bowAt(t, x, y, k); }
  return o;
}

// Where a shot leaves the tower: the active archer's bow, the wizard's staff, or the cannon barrel.
export function shotOrigin(t) {
  if (falconer(t)) { const [x, y, k] = shoulder(t); return bowAt(t, x, y, k); }   // every arrow is the falconer's
  if (t.specialization === "moon") return moonbowOrigin(t);            // its crew has laid its bows by: everything it looses leaves the great bow
  if (t.def === TOWERS.archer) {
    const [x, y, k] = shoulder(t); return bowAt(t, x, y, k);
  }
  if (t.def === TOWERS.mage) return { x: t.x + 10, y: t.y - mageHeight(t.level) - 34 };
  if (t.def === TOWERS.ballista) return { x: t.x + Math.cos(t.angle) * 14, y: t.y - ballistaHeight(t.level) + Math.sin(t.angle) * 6 };
  if (t.def === TOWERS.tesla) return { x: t.x, y: t.y - teslaHeight(t.level) - 12 };
  return { x: t.x, y: t.y - 26 };
}

// Move a barracks' rally point. If the click is outside the barracks' range,
// the flag is placed on the edge of the range in that direction.
export function setRally(t, p) {
  const r = towerRange(t);
  const dx = p.x - t.x, dy = p.y - t.y, d = groundDist(t, p);
  const k = d > r ? r / d : 1;
  t.rally = { x: clamp(t.x + dx * k, 12, W - 12), y: clamp(t.y + dy * k, 16, H - 8) };
}

export const soldierCount = (t) => specializationDef(t)?.count ?? t.def.soldiers + (t.level >= 3 ? 1 : 0);
export const soldierHp = (t) => {
  const spec = specializationDef(t);
  if (spec) return spec.skills.chitin?.hp[skillRank(t, "chitin")] ?? spec.skills.stoneheart?.hp[skillRank(t, "stoneheart")] ?? spec.hp;
  return hpAt(t, t.level);
};
export const soldierDamage = (t) => specializationDef(t)?.skills.earthbreaker?.damage[skillRank(t, "earthbreaker")] ?? specializationDef(t)?.damage ?? towerDamage(t);
export const soldierRate = (t) => specializationDef(t)?.skills.earthbreaker?.rate[skillRank(t, "earthbreaker")] ?? specializationDef(t)?.rate ?? towerRate(t);

export function createTower(spotIndex, type) {
  const s = map.spots[spotIndex];
  const def = TOWERS[type];
  const t = { spot: spotIndex, type, x: s.x, y: s.y, def, level: 1, cd: 0, spent: def.cost, soldiers: [], angle: -Math.PI / 2, anim: 0, recoil: 0, shooter: 0,
    // An archer tower's looks, each a chance value the artwork maps onto its own lists: a colour for the roof and, matching it, the crew's dresses and the pennant, and a hair colour and style per archer
    looks: { roof: Math.random(), archers: [0, 1, 2].map(() => ({ hair: Math.random(), style: Math.random() })) } };
  if (def.soldiers) {
    // Rally on whichever road is nearest
    const p = map.paths.map((path) => closestPointOnPath(path, t)).sort((a, b) => a.d - b.d)[0];
    setRally(t, p);
  }
  return t;
}
