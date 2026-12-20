// ============================================================
//  GAME SETTINGS - change these to make the game your own!
// ============================================================

// The world is bigger than the screen (you pan around it) and grows with the level: five 16:9 sizes, see MAP_SIZING.md.
// W and H are the size of the map now loaded; every module reads them live, and setWorld changes them (map.js calls
// it when a map is generated, and so does whoever receives a map made elsewhere: the page from its worker).
export const WORLD_SIZES = [[1280, 720], [1344, 756], [1440, 810], [1504, 846], [1600, 900]];
export const WORLD_BASE = [1440, 810];                    // the size all on-screen sizes and scenery counts are measured against (the one world there used to be)
export let W = WORLD_BASE[0], H = WORLD_BASE[1];

export const START_GOLD = 400;
export const START_LIVES = 20;
export const TOTAL_WAVES = 21;
export const WAVE_BREAK = 26;          // seconds until the next wave comes by itself, counting from when the current wave has fully appeared
export const CALL_AT = 0.6;            // the next wave may be called once this share of the current wave has entered
export const SOLDIER_RESPAWN = 8;      // seconds for a fallen soldier to come back
export const ENGAGE_RANGE = 50;        // how far from their rally point soldiers will chase
export const ROAD_WIDTH = 84;           // average width at full size; the drawn road wanders between 78 and 90
export const POST_SLANT = Math.tan(Math.PI / 15);  // pairs of posts either side of a road lean the same way but only 12 degrees: a pair is far wider than a building is deep, and the full slant looked too tilted
export const SLANT = Math.tan(Math.PI / 6);        // buildings, and each post's own top and sides, are seen from above and from the right (pairs of posts use POST_SLANT): whatever runs back from the viewer runs up the screen and to the right at 30 degrees from vertical, so this far right for every 1 up
// Near things are drawn bigger and far ones smaller: everything on the map is scaled by depthScale at its own height on the screen,
// from DEPTH_NEAR at the bottom edge to DEPTH_FAR at the top. Drawing only: ranges, speeds and damage are the same everywhere.
export const DEPTH_NEAR = 1, DEPTH_FAR = 0.75;
export const depthScale = (y) => DEPTH_FAR + (DEPTH_NEAR - DEPTH_FAR) * Math.min(1, Math.max(0, y / H));
export const roadSpread = (y) => ROAD_WIDTH * 0.55 * (depthScale(y) - 1);   // how much farther (or less far) than ROAD_EDGE the road and its bank reach at this height
export const ROAD_EDGE = ROAD_WIDTH * 0.55 + 8;    // how far from the centre line the drawn road (at its widest, +10%) plus its earthen bank reaches
export const ENEMY_SCALE = 0.68;         // monsters are drawn at this fraction of their original artwork size
// Visual adjustment for ambient animals and their remains; foxes and fish keep their current size.
// Hunting: what a legend earns for each animal (before the level's reward multiplier, as for monsters) and how
// many of their attacks it takes. Paid by size; the big ones need two blows. See BALANCE.md.
export const ANIMALS = {
  squirrel: { gold: 3, hits: 1 }, chicken: { gold: 5, hits: 1 }, bunny: { gold: 5, hits: 1 }, duck: { gold: 5, hits: 1 },
  fox: { gold: 10, hits: 1 }, sheep: { gold: 10, hits: 1 },
  deer: { gold: 18, hits: 2 }, cow: { gold: 20, hits: 2 },
};
export function critterSizeFactor(type) {
  if (type === "fish") return 1;
  return type === "fox" ? 1.1 : type === "deer" || type === "cow" ? 0.99 : 0.88;
}
export const FISH_BEACHED = 4.8;         // seconds a fish that leapt onto the bank lies there: it flops, goes still, then ...
export const FISH_DECAY = 1.2;           // ... over its last seconds the body fades away as its bones show through
export const SPOT_RADIUS = 19;          // size of the stone build pads
export const SPOT_SQUASH = 0.62;        // how much circles on the ground are foreshortened (1 = seen straight from above)
export const REACH_WIDE = 1.2;          // a range of 100 reaches 120 across the screen, and 120 x SPOT_SQUASH up or down it (see groundDist in util.js)

// The world is generated randomly on a grid every time the game starts (see map.js).
// The road, build spots, scenery and animals all come from that generator.
export const CELL = 60;                 // grid cell size in pixels
// The road grid: whole cells fill the middle of the world, and a margin at least MARGIN wide runs round it, crossed
// by two cells of straight road at every entrance and exit (the margin takes up whatever the whole cells leave over).
// COLS and ROWS count the two margin cells at each end as well; cellX and cellY give a cell's centre.
export const MARGIN = 150;              // room for the lair and the road arrows at an entrance, the gate at an exit
export let COLS, ROWS, MARGIN_X, MARGIN_Y;
export function setWorld(w = WORLD_BASE[0], h = WORLD_BASE[1]) {
  W = w; H = h;
  const cols = Math.floor((W - 2 * MARGIN) / CELL), rows = Math.floor((H - 2 * MARGIN) / CELL);
  COLS = cols + 4; ROWS = rows + 4;
  MARGIN_X = (W - cols * CELL) / 2; MARGIN_Y = (H - rows * CELL) / 2;
}
setWorld();
const cellAt = (i, n, margin, size) => i === 0 ? 30 : i === 1 ? margin / 2 + 30 : i === n - 2 ? size - margin / 2 - 30 : i === n - 1 ? size - 30 : margin + (i - 1.5) * CELL;   // the edge cell 30 in from the edge, the second half way to the first whole cell
export const cellX = (c) => cellAt(c, COLS, MARGIN_X, W), cellY = (r) => cellAt(r, ROWS, MARGIN_Y, H);
export const worldArea = () => (W * H) / (WORLD_BASE[0] * WORLD_BASE[1]);   // how much ground this map has, against the base size: scenery is scattered in proportion

// Armor class determines matchups; armor amount then mitigates the attack according to its penetration.
// Keep these values and all balance changes documented in ../BALANCE.md.
export const DAMAGE_TYPES = {
  physical: { name: "Steel", armorFactor: 1 },
  arrow:    { name: "Piercing", armorFactor: 1 },
  pierce:   { name: "Impaling", armorFactor: 0.5 },
  siege:    { name: "Siege", armorFactor: 0.25 },
  magic:    { name: "Arcane", armorFactor: 0 },
};
export const ARMOR_CLASSES = {
  light: {
    name: "Light", desc: "Piercing attacks excel. No class resistance.",
    multipliers: { physical: 1, arrow: 1.2, pierce: 1.2, siege: 1, magic: 1 },
  },
  plated: {
    name: "Plated", desc: "Resists arrows and blades. Counter with arcane attacks.",
    multipliers: { physical: 0.85, arrow: 0.8, pierce: 0.8, siege: 1, magic: 1.4 },
  },
  fortified: {
    name: "Fortified", desc: "Resists projectiles and arcane attacks. Counter with siege damage.",
    multipliers: { physical: 0.8, arrow: 0.65, pierce: 0.65, siege: 1.5, magic: 0.65 },
  },
  warded: {
    name: "Warded", desc: "Resists arcane attacks. Counter with steel or piercing attacks.",
    multipliers: { physical: 1.2, arrow: 1.2, pierce: 1.2, siege: 1.1, magic: 0.6 },
  },
};

// Tower attack patterns and armor matchups are separate: splash and chains do not bypass class resistance.
export const TOWERS = {
  archer:   { name: "Archer Tower", short: "Archer", icon: "bow", cost: 70,  range: 150, damage: 10, rate: 1.7,  type: "arrow", color: "#8bc34a", desc: "Fast piercing arrows. Strong vs light and warded; weak vs plating." },
  mage:     { name: "Mage Tower",   short: "Mage", icon: "sparkles", cost: 100, range: 136, damage: 26, rate: 0.85, type: "magic",    color: "#b388ff", desc: "Arcane bolts counter plating. Warded and fortified enemies resist." },
  cannon:   { name: "Cannon",       short: "Cannon", icon: "bomb", cost: 125, range: 162, damage: 36, rate: 0.5,  type: "siege", color: "#6d4c41", desc: "Siege blasts counter fortified groups. Cannot hit flyers.", splash: 48 },
  // Lightning Spire: chain lightning leaps from the first monster to the next few nearby (one more hop per level). Reaches flyers.
  tesla:    { name: "Lightning Spire", short: "Spire", icon: "zap", cost: 140, range: 143, damage: 24, rate: 0.6, type: "magic", color: "#4fc3f7", desc: "Arcane lightning chains through groups. Warded and fortified enemies resist.", chain: 3, chainRange: 70, chainFalloff: 0.75 },
  // Ballista: slow and very long-ranged. One huge bolt flies through the target and on, hitting every monster along the line,
  // and punches through most armour. Reaches flyers.
  ballista: { name: "Ballista",     short: "Ballista", icon: "ballista", cost: 170, range: 192, damage: 62, rate: 0.25, type: "pierce", color: "#a1887f", desc: "Impaling bolts hit a line and ignore half of armor amount. Slow.", line: true, lineWidth: 9 },
  // Barracks: range = how far away the soldiers' rally point can be. damage/rate = each soldier's attack.
  barracks: { name: "Barracks",     short: "Barracks", icon: "shield", cost: 90,  range: 117,  damage: 6,  rate: 1,    type: "physical", color: "#ef9a9a", desc: "Soldiers block ground enemies. Steel counters wards; plating resists.", soldiers: 2, soldierHp: 80 },
};
export const MAX_LEVEL = 4;
// Level 4 offers an ability, or a specialization with independently ranked skills.
export const ABILITY_COST_FACTOR = 1.2;   // ability price = tower cost × this
export const ABILITIES = {
  mage: {
    storm:  { name: "Arcane Storm", icon: "tornado", desc: "Bolts burst on impact, hitting everything within 36.", splash: 36 },
    curse:  { name: "Curse", icon: "skull", desc: "Cursed monsters take 40% more damage from everything for 4s.", curse: { time: 4, factor: 1.4 } },
  },
  cannon: {
    cluster:{ name: "Cluster Bombs", icon: "burst", desc: "Each shell scatters 3 bomblets around the impact.", bomblets: 3, bombletDamage: 0.45, bombletSplash: 30 },
    napalm: { name: "Napalm", icon: "flame", desc: "Shells leave burning ground for 4s: 10 dmg/s to anything walking through.", fire: { time: 4, dps: 10, radius: 40 } },
  },
  ballista: {
    execute: { name: "Executioner", icon: "skull", desc: "Bolts deal double damage to any monster below 25% health.", execute: { below: 0.25, factor: 2 } },
    harpoon: { name: "Harpoons", icon: "anchor", desc: "Every monster hit is slowed 50% for 3s; the first one is pinned almost still.", pin: { slow: 0.5, time: 3, firstSlow: 0.85, firstTime: 1.6 } },
  },
  tesla: {
    overcharge: { name: "Overcharge", icon: "zap", desc: "Lightning makes 3 more hops and leaps 40% further.", extraHops: 3, rangeFactor: 1.4 },
    field:  { name: "Static Field", icon: "radio", desc: "Everything in range is slowed 25% and zapped for 4 dmg/s.", field: { slow: 0.25, dps: 4 } },
  },
};
// Level 3 archer towers shoot fire arrows: the monster keeps burning after the hit.
export const SHOT_SPEED = 360;   // arrows and magic bolts, world pixels a second
export const ARROW_ARC = 14;   // how high arrows rise mid-flight, at most
export const arrowArc = (far) => Math.min(ARROW_ARC, far * 0.06);   // a short shot flies flatter: it rises this share of its length, so it never leaves the bow in a steep lob
export const FIRE_ARROW = { burnTime: 3, burnDps: 7 };   // Arcane burning: bypasses armor amount; class resistance still applies
export const UPGRADE_COST_FACTOR = 0.6;   // upgrade price = tower cost × this × current level
export const BURST_BODY_TIME = 1.4, SAC_DROP = 0.35, SAC_TIME = SAC_DROP + 1, SAC_LIFE = 5, HATCH_TIME = 1.3;   // seconds a burst monster's pieces fly and fade; when the sac it drops comes to rest, when its young (after stirring in it a second) tear it open, how long the sac lasts, and seconds each takes to climb out of it and crawl off
// How far along its hatching a spiderling is: for the first half it climbs up out of the hole in the sac (climb 1 to 0), for the second it crawls off to
// its place on the road (away 1 to 0), gathering speed (pace 0 to 1)
export function hatching(e) {
  const h = Math.min(1, Math.max(0, e.hatch || 0) / HATCH_TIME), run = Math.min(1, h * 2);
  return { climb: Math.max(0, h * 2 - 1), away: run * run * (3 - 2 * run), pace: 1 - run };
}
export const CORPSE_TIME = 7;             // seconds a fallen monster stays on the road

// April: click her, then click anywhere to send her there. She fights whatever comes close.
export const APRIL = {
  name: "April",
  hp: 400, damage: 23, rate: 1.3,   // hits per second
  speed: 115, armor: 0.4,
  engage: 70,                       // how far she will chase a monster from where she stands (sword only)
  // Levelling: kills she (or Max) lands earn XP. Each level adds a little damage and health, to her and her companion
  // alike. Levels are kept between rounds, so they come slowly: level n takes 100 × n XP, up to level 90.
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
  regen: 8,                         // HP healed per second while resting
  respawn: 12,                      // seconds to return after falling
};

// Avril: an archer. Light on her feet and weak up close, but she
// shoots frost arrows that slow monsters and slowly heals friends near her.
export const AVRIL = {
  name: "Avril",
  hp: 240, damage: 10, rate: 1.1,
  speed: 118, armor: 0.1,
  engage: 40,
  ranged: { kind: "bow", range: 175, damage: 24, rate: 1.2 },    // she shoots at anything further away than melee reach
  frost: { slow: 0.35, slowPerLevel: 0.004, time: 2.4 },         // hit monsters are slowed; colder with her level (70% at level 90)
  healRange: 60, healRangePerLevel: 0.45, healPerSecond: 6,   // soothes soldiers, April and Max nearby; the reach grows with her level, to 100 at level 90
  regen: 8,
  respawn: 12,
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
};

// Her eagle. He circles above her and dives on monsters near her. Being airborne, he can even strike flying monsters.
export const EAGLE = {
  name: "Sky",
  damage: 13, rate: 0.9,            // a dive every so often
  engage: 110,                      // attacks monsters this close to Avril
  speed: 220,
  kind: "eagle",
};

// Candice: a young fire mage. Fragile, but her fireballs splash and set monsters ablaze. Her baby dragon breathes fire from above.
export const EMBER = {
  name: "Candice",
  floats: true,                                                  // she glides just above the ground where the others run
  hp: 210, damage: 9, rate: 1.0,
  speed: 100, armor: 0.05,
  engage: 36,
  ranged: { kind: "fire", range: 155, damage: 28, rate: 0.8, splash: 40, burnTime: 3, burnDps: 9 },
  regen: 8,
  respawn: 12,
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
};

// Willow: a forest druid. Every few seconds her vines root every monster near her, and her bear holds the line.
export const WILLOW = {
  name: "Willow",
  hp: 320, damage: 16, rate: 1.1,
  speed: 108, armor: 0.2,
  engage: 55,
  root: { range: 110, every: 5, duration: 2.8 },    // vines burst from the ground and hold monsters still
  regen: 9,
  respawn: 12,
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
};

// 寒 (Hán): a cool, elegant warrior in frost-white hanfu. Her sword sweeps through several monsters at once, and her loong rides the wind above her.
export const MEILIN = {
  name: "寒 Hán",
  hp: 330, damage: 19, rate: 1.25,
  speed: 116, armor: 0.25,
  engage: 65,
  cleave: { extra: 3, reach: 38, factor: 0.75 },    // each strike also hits up to 3 more monsters nearby for 75% damage
  regen: 7,
  respawn: 12,
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
};

// Adrien: a gallant paladin in white and gold. When a monster is near but not yet at his lance's point he
// lowers it and charges, running every monster in his path through and leaving them reeling. His lion Leon fights beside him.
export const ADRIEN = {
  name: "Adrien",
  hp: 380, damage: 21, rate: 1.0,
  speed: 112, armor: 0.4,
  engage: 75,
  charge: { every: 5, range: 130, min: 40, speed: 460, factor: 2.2, stun: 1.3, width: 26 },   // the lance charge
  regen: 7,
  respawn: 12,
  xpPerLevel: 100, maxLevel: 90, damageGrowth: 0.02, hpGrowth: 0.015,
};

export const LEGEND_KINDS = { april: APRIL, avril: AVRIL, ember: EMBER, willow: WILLOW, meilin: MEILIN, adrien: ADRIEN };
export const LEGEND_TINT = { april: "#7986cb", avril: "#f06292", adrien: "#ffd54f", ember: "#ff7043", willow: "#8bc34a", meilin: "#80deea" };   // each legend's colour on their badge and respawn marker
export const ORDER_TINT = { ...LEGEND_TINT, april: "#aab4ff", avril: "#ff94bd" };   // the colour of a legend's move orders (pointer, click mark, travel marker): their own, brightened where it would be hard to see on the ground

// Leon, Adrien's lion. Proud and fierce: slower than the dog but hits harder and takes more.
export const LION = {
  name: "Leon",
  hp: 280, damage: 18, rate: 1.1,
  speed: 150, armor: 0.2,
  follow: 30,
  engage: 75,
  regen: 6,
  respawn: 9,
  kind: "lion",
};

// Yun (云), Mei Lin's loong. A long serpentine dragon that coils through the sky, then dives and
// sweeps along the road, striking every monster in its path. It can reach flying monsters.
export const LOONG = {
  name: "Yun",
  damage: 18, rate: 0.35,           // one sweep every ~3 seconds
  engage: 130,
  speed: 260,
  kind: "loong",
};

// Cinder, Candice's baby dragon. Circles above her and spits little fireballs at monsters near her (flying ones too).
export const DRAGON = {
  name: "Cinder",
  damage: 10, rate: 0.7, splash: 26, burnTime: 2, burnDps: 7,
  engage: 120,
  speed: 170,
};

// Bramble, Willow's bear. Big, slow and very hard to move: he holds monsters in place while she works.
export const BEAR = {
  name: "Bramble",
  hp: 440, damage: 20, rate: 0.9,
  speed: 125, armor: 0.3,
  follow: 42,                       // he lumbers along well behind her: he is big, and stays clear of her
  engage: 80,
  regen: 7,
  respawn: 10,
};

// Her German Shepherd. He follows her around and bites anything that comes close to her.
export const DOG = {
  name: "Max",
  hp: 200, damage: 13, rate: 1.6,
  speed: 160, armor: 0.15,
  follow: 26,                       // how far behind her he trots
  engage: 70,                       // attacks monsters this close to April
  regen: 6,
  respawn: 8,
  kind: "dog",
};
BEAR.kind = "bear";
DRAGON.kind = "dragon";

// Monster types. armor is mitigation amount before attack penetration; armorClass supplies the matchup multiplier.
// attack = damage to soldiers per hit.
// Special traits:
//   flying      - soars over soldiers and legends; cannon and ground melee cannot reach it
//   armorClass  - class matchup, separate from armor amount; frostImmune - cannot be chilled
//   healAura    - heals other monsters within healRange by that much per second
export const ENEMIES = {
  // Every monster is the same on every level and in every wave: these numbers never scale (and they are
  // tough: with slow, sparse waves the challenge comes from each monster taking real punishment).
  // Speeds are slow (a goblin takes a long while to cross the map); the kinds still differ a lot.
  goblin:   { hp: 362,  speed: 21,  armor: 0,   armorClass: "light", gold: 10,  lives: 1, attack: 19,  size: 18 },
  wolf:     { hp: 273,  speed: 30,  armor: 0,   armorClass: "light", gold: 13,  lives: 1, attack: 25,  size: 21 },
  bat:      { hp: 254,  speed: 33,  armor: 0,   armorClass: "light", gold: 13,  lives: 1, attack: 12,  size: 18, flying: true, flight: 18 },
  orc:      { hp: 1269, speed: 16,  armor: 0.4, armorClass: "plated", gold: 26, lives: 2, attack: 46, size: 25 },
  skeleton: { hp: 815,  speed: 18,  armor: 0.6, armorClass: "plated", gold: 23, lives: 1, attack: 32, size: 23, frostImmune: true },
  shaman:   { hp: 998, speed: 17,  armor: 0.1, armorClass: "warded", gold: 36, lives: 1, attack: 24,  size: 20, healAura: 6, healRange: 70 },
  golem:    { hp: 4712, speed: 9,  armor: 0.7, armorClass: "fortified", gold: 90, lives: 3, attack: 90, size: 34, frostImmune: true, brambleResistance: 0.5 },
  troll:    { hp: 8156, speed: 9,   armor: 0.3, armorClass: "light", gold: 153, lives: 5, attack: 113, size: 38, brambleResistance: 0.5 },
  //   split       - when killed, bursts into that many smaller monsters
  //   bursts      - when killed it bursts apart in a splash of green, leaving no body (see drawBurstBody); its young, if any, hatch from the sac it drops
  //   steals      - instead of costing lives, it runs off with this much gold if it reaches the castle
  //   raise       - necromancers turn a nearby corpse into a skeleton every few seconds
  spider:     { hp: 635,  speed: 19,  armor: 0,   armorClass: "light", gold: 13,  lives: 1, attack: 17,  size: 19, split: { type: "spiderling", count: 2 }, bursts: true },
  spiderling: { hp: 200,  speed: 29,  armor: 0,   armorClass: "light", gold: 5,  lives: 1, attack: 10,  size: 11, bursts: true },
  thief:      { hp: 500,  speed: 38,  armor: 0,   armorClass: "light", gold: 36, lives: 0, attack: 17,  size: 18, steals: 25 },
  necromancer:{ hp: 1450, speed: 14,  armor: 0.1, armorClass: "warded", gold: 62, lives: 2, attack: 29,  size: 22, raise: { every: 5, range: 90 } },
  wyvern:     { hp: 2538, speed: 21,  armor: 0.2, armorClass: "plated", gold: 82, lives: 3, attack: 58, size: 30, flying: true, flight: 30, drift: 8 },
};
// How high a monster is above its place on the road just now: a flyer keeps its own height (`flight`), and one that drifts wanders above and below
// it in its own time
export function flightHeight(e) {
  if (!e.def.flying) return 0;
  const t = e.phase * 0.2 + (e.look || 0) * 40;
  return e.def.flight + Math.sin(t) * Math.sin(t * 0.37 + 2) * (e.def.drift || 0);
}

// What appears in each wave, weakest kinds first and the nastiest last. n = wave number (1, 2, 3 ...).
// Levels get harder only through what shows up and how many: on higher levels the tougher kinds are
// judged as if the wave were later (shift) and every group is a little bigger (count).
export function makeWave(n, d = { count: 1, shift: 0 }) {
  const m = n + d.shift, groups = [];
  const add = (type, count, gap) => groups.push({ type, count: Math.max(1, Math.round(count * d.count)), gap });
  add("goblin", 3 + n, 1.6);
  if (m >= 2) add("wolf", Math.ceil(m / 2) + 1, 1.0);
  if (m >= 3) add("bat", Math.ceil(m / 3) + 1, 1.2);
  if (m >= 5) add("spider", Math.ceil(m / 4), 1.8);
  if (m >= 4) add("thief", 1 + Math.floor(m / 8), 1.6);
  if (m >= 4) add("orc", Math.ceil(m / 3), 2.4);
  if (m >= 6) add("skeleton", Math.ceil(m / 4), 2.0);
  if (m >= 6) add("shaman", 1 + Math.floor((m - 6) / 4), 3.5);
  if (m >= 9 && m % 2 === 1) add("necromancer", 1 + Math.floor((m - 9) / 6), 5);
  if (m >= 8 && m % 2 === 0) add("golem", Math.ceil(m / 8), 6);
  if (m >= 10 && m % 2 === 0) add("wyvern", Math.ceil((m - 8) / 4), 4.5);
  if (n % 5 === 0) add("troll", Math.ceil(m / 8), 6);
  return groups;
}

// Spawn times for a wave. Monsters come in small bunches of two to four with only a short gap between the ones in a
// bunch, then a pause before the next bunch (shorter in the thick of the wave, longer at its ends). The big brutes
// travel alone or in pairs.
export function waveTimeline(groups) {
  const list = [];
  for (const g of groups) for (let i = 0; i < g.count; i++) list.push({ type: g.type, gap: g.gap });
  const N = list.length, out = [];
  let t = 0, i = 0;
  while (i < N) {
    const heavy = list[i].gap >= 4;
    const size = Math.min(N - i, heavy ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3));
    for (let k = 0; k < size; k++) { out.push({ type: list[i + k].type, at: t }); t += Math.min(0.9, list[i + k].gap * 0.45) * (0.8 + Math.random() * 0.4); }
    i += size;
    const bell = Math.sin(Math.PI * (i + 0.5) / N);                  // 0 at the ends, 1 in the middle
    t += (heavy ? 4.2 : 3.2) * (1.35 - 0.55 * bell) * (0.85 + Math.random() * 0.3);
  }
  return out;
}
