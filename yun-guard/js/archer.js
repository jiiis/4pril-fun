import { state } from "./state.js";
import { map } from "./map.js";
import { specializationDef, skillRank, foundationDamage, foundationRate, foundationRange, shotOrigin, crewSlots, falconPerch, moonbowOrigin, moonAim, moonAimAt, crewAim, bowShot } from "./towers.js";
import { closestPointOnPath, pointsAlongPath, dist, groundDist, clamp } from "./util.js";
import { SPOT_SQUASH, SHOT_SPEED, flightHeight } from "./config.js";
import { hurt, addBurst, enemyAhead, leadAim } from "./combat.js";
import { suited, matchup } from "./damage.js";
import { sfx } from "./audio.js";

const alive = (enemy) => !enemy.dead && !enemy.reached;
const MOON_GIVE = 0.07;   // how far the bolt's first landing spot may shift in flight, as a share of its flight's length
const support = (enemy) => !!(enemy.def.healAura || enemy.def.raise);

function falconTarget(tower, spec, bird) {
  let best = null, bestPriority = -1;
  for (const enemy of state.enemies) {
    if (!alive(enemy) || groundDist(tower, enemy) > spec.range) continue;
    const reserved = tower.falcons.some(other => other !== bird && other.target === enemy);
    const priority = (skillRank(tower, "quarry") && support(enemy) ? 2 : 0) + (reserved ? 0 : 1);
    if (priority > bestPriority || priority === bestPriority && matchup(spec.type, enemy, best) > 0) {
      best = enemy; bestPriority = priority;
    }
  }
  return best;
}

// Specialization attacks supplement the established crew instead of deleting its investment.
function updateFoundationArrows(tower, dt) {
  tower.foundationCd = Math.max(0, (tower.foundationCd || 0) - dt);
  let target = null;
  for (const enemy of state.enemies) {
    if (alive(enemy) && groundDist(tower, enemy) <= foundationRange(tower) && (!target || matchup(tower.def.type, enemy, target) > 0)) target = enemy;
  }
  if (!target) return;
  tower.angle = crewAim(tower, target);                    // the crew keeps its eyes on the target between shots
  if (tower.foundationCd > 0) return;
  tower.shooter = (tower.shooter + 1) % crewSlots(tower).length;
  const origin = bowShot(tower, target, SHOT_SPEED), venom = specializationDef(tower)?.venom;   // the Thornweavers' crew shoots venom, not fire
  state.shots.push({ ...origin, z: 0, total: dist(origin, target), target, tx: target.x, ty: target.y,
    dmg: foundationDamage(tower), def: tower.def, tower, trail: [], fire: !venom, poison: venom ? { ...venom } : null });
  tower.anim = 0.4; tower.lastShot = state.time;
  tower.foundationCd = 1 / foundationRate(tower);
  sfx("arrow", 0.06);
}

function updateFalcons(tower, spec, dt) {
  tower.falcons ||= [];
  const flight = spec.skills.huntingflight, rank = skillRank(tower, "huntingflight");
  while (tower.falcons.length < flight.count[rank]) {
    // A new falcon arrives on the wing: it starts high and off to its limb's side, and flies in to land.
    const index = tower.falcons.length, perch = falconPerch(tower, index);
    tower.falcons.push({ x: perch.x + (index === 1 ? 110 : -110), y: perch.y - 140, target: null, returning: true, cd: 0, flight: 0, phase: 0 });
  }
  tower.falcons.forEach((bird, index) => {
    bird.phase += dt * (bird.target || bird.returning ? 14 : 2);
    if (bird.target && (!alive(bird.target) || groundDist(tower, bird.target) > spec.pursuit || (bird.flight += dt) > spec.flightTime)) {
      bird.target = null; bird.returning = true; bird.cd = 0.3;
    }
    if (!bird.target && !bird.returning) {
      bird.cd = Math.max(0, bird.cd - dt);
      if (bird.cd > 0) return;
      bird.target = falconTarget(tower, spec, bird);
      bird.flight = 0;
      if (!bird.target) return;
      tower.lastShot = state.time;
    }
    const enemy = bird.target;
    const aim = enemy ? { x: enemy.x, y: enemy.y - 8 - flightHeight(enemy) } : falconPerch(tower, index);
    const distance = dist(bird, aim), step = spec.speed * dt;
    if (distance > step) {
      bird.x += (aim.x - bird.x) / distance * step;
      bird.y += (aim.y - bird.y) / distance * step;
      return;
    }
    bird.x = aim.x; bird.y = aim.y;
    if (!enemy) { bird.returning = false; return; }
    const factor = flight.damageFactor[rank];                // every falcon in the flight strikes equally hard
    const bonus = support(enemy) ? spec.skills.quarry.bonus[skillRank(tower, "quarry")] : 0;
    hurt(enemy, spec.damage * factor * (1 + bonus), spec.type);
    const rend = spec.skills.talonrend, amount = rend.amount[skillRank(tower, "talonrend")];
    if (!enemy.dead && enemy.def.armor > 0 && amount > 0 && (!enemy.armorRend || amount >= enemy.armorRend.amount)) {
      enemy.armorRend = { amount, time: rend.duration };
    }
    addBurst(bird.x, bird.y, 9, "rgba(241,204,137,0.75)");
    sfx("arrowHit", 0.06);
    bird.target = null; bird.returning = true; bird.cd = 1 / spec.rate;
  });
}

function patchSites(tower, spec) {
  const first = map.paths.map(path => closestPointOnPath(path, tower)).filter(Boolean).sort((a, b) => a.d - b.d)[0];
  if (!first || groundDist(tower, first) > spec.range) return [];
  let second = null, separation = 48;
  for (const path of map.paths) for (const point of pointsAlongPath(path, 24)) {
    const distance = dist(first, point);
    if (groundDist(tower, point) <= spec.range && distance > separation) { second = point; separation = distance; }
  }
  return second ? [first, second] : [first];
}

function updateBrambles(tower, spec, dt) {
  tower.patchSites ||= patchSites(tower, spec);
  tower.patches ||= [];
  const secondRadius = spec.skills.seeddrift.radius[skillRank(tower, "seeddrift")];
  const count = Math.min(secondRadius ? 2 : 1, tower.patchSites.length);
  while (tower.patches.length < count) {
    const site = tower.patchSites[tower.patches.length];
    tower.patches.push({ x: site.x, y: site.y, age: 0, radius: 0 });
  }
  tower.patches.forEach((patch, index) => {
    patch.age = Math.min(spec.growth, patch.age + dt);
    patch.radius = index ? secondRadius : spec.radius;
  });
  tower.cd -= dt;
  if (tower.cd > 0) return;
  tower.cd = 1 / spec.rate;
  const targets = state.enemies.filter(enemy => alive(enemy) && !enemy.def.flying && tower.patches.some(patch => patch.age >= spec.growth && groundDist(patch, enemy) <= patch.radius))
    .sort((a, b) => b.travelled - a.travelled).slice(0, spec.targets);
  for (const enemy of targets) {
    hurt(enemy, spec.damage + spec.skills.barbedgrowth.damage[skillRank(tower, "barbedgrowth")], spec.type, false);
    if (!enemy.dead && !(enemy.thornRootCd > 0)) {
      const duration = spec.skills.deeproots.duration[skillRank(tower, "deeproots")];
      enemy.rooted = Math.max(enemy.rooted || 0, duration * (1 - (enemy.def.brambleResistance || 0)));
      enemy.thornRootCd = spec.rootCooldown;
    }
  }
  if (targets.length) { tower.anim = 0.4; tower.lastShot = state.time; tower.brambleHit = state.time; }   // brambleHit: the crew keeps throwing fresh thorn while the patches are at work
}

// The great bow is turned and tipped toward the most powerful enemy in range the whole time, quicker the farther off its aim is. Returns that enemy once the bow bears on it.
const turned = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
function aimMoonbow(tower, spec, dt) {
  let first = null;
  for (const enemy of state.enemies) {                               // the enemy in range its bolt is best against; among equals the most powerful (the most health when whole), then the one furthest along the road
    if (alive(enemy) && groundDist(tower, enemy) <= spec.range && (!first || (suited(spec.type, enemy, first) || enemy.maxHp - first.maxHp || enemy.travelled - first.travelled) > 0)) first = enemy;
  }
  moonAim(tower); tower.moonTurning = false;
  if (!first) { tower.moonSpin = (tower.moonSpin || 0) * Math.max(0, 1 - 8 * dt); tower.moonTip = (tower.moonTip || 0) * Math.max(0, 1 - 8 * dt); return null; }
  // The turntable and the stock are heavy: they gather way and are checked again (a speed each, pulled toward what the error asks for), so the bow neither starts nor stops dead and never overshoots
  const want = moonAimAt(tower, first), dp = turned(tower.moonPhi, want.phi), de = want.eps - tower.moonEps;
  const ease = (speed, d, top) => { const ask = Math.sign(d) * Math.min(top, 6 * Math.abs(d)); return speed + (ask - speed) * Math.min(1, 10 * dt); };
  tower.moonSpin = ease(tower.moonSpin || 0, dp, 3.2); tower.moonTip = ease(tower.moonTip || 0, de, 1.6);
  const move = (speed, d) => (Math.abs(speed * dt) > Math.abs(d) ? d : speed * dt);
  tower.moonPhi += move(tower.moonSpin, dp); tower.moonEps += move(tower.moonTip, de);
  tower.moonTurning = Math.abs(tower.moonSpin) > 0.25;
  return Math.abs(dp) < 0.04 && Math.abs(de) < 0.04 ? first : null;
}

// One heavy bolt, the one that lay on the stock: it leaves the bow along its aim and flies dead straight at its target, then on along the ground past it.
function fireMoonbow(tower, spec, first) {
  const origin = moonbowOrigin(tower);
  const shot = { kind: "moon", tower, def: tower.def, x: tower.x, y: tower.y, z: tower.y - origin.y, z0: tower.y - origin.y, sx: origin.x - tower.x, target: first, tx: first.x, ty: first.y,
    total: Math.max(1, dist(tower, first)), dmg: spec.damage, left: spec.skills.heavybolts.pierce[skillRank(tower, "heavybolts")], retention: spec.skills.temperedheads.retention[skillRank(tower, "temperedheads")],
    struck: new Set(), dir: null, angle: Math.atan2(first.y - 6 - origin.y, first.x - origin.x), stuck: 0 };
  state.shots.push(shot); tower.moonFired = state.time;
  tower.anim = 0.4; tower.lastShot = state.time; tower.cd = 1 / spec.rate;
  sfx("arrow", 0.1);
}

export function updateArcher(tower, dt) {
  const spec = specializationDef(tower);
  if (!spec?.noCrew) updateFoundationArrows(tower, dt);        // the Moonbow's crew has laid its bows by
  if (tower.specialization === "falcon") updateFalcons(tower, spec, dt);
  else if (tower.specialization === "thorn") updateBrambles(tower, spec, dt);
  else if (tower.specialization === "moon") {
    tower.cd -= dt;
    const bears = aimMoonbow(tower, spec, dt);
    if (bears && tower.cd <= 0) fireMoonbow(tower, spec, bears);
  }
}

function strikeMoon(shot, spec, enemy) {
  hurt(enemy, shot.dmg, spec.type);
  shot.struck.add(enemy); shot.dmg *= shot.retention; shot.left--;
  addBurst(enemy.x, enemy.y - enemy.def.size * 0.3, 10, "rgba(255,236,179,0.9)");
  sfx("arrowHit", 0.08);
}
// The bolt's place is the ground under it (x, y) and its height over that (z). It comes down a straight line from the bow to its target, following it if it moves,
// so it never misses; from there it skims on straight over the ground, striking whatever stands in its line, until it has struck all it can or has flown out of range. Then it sticks in the ground a moment.
export function updateMoonShot(shot, dt) {
  const spec = specializationDef(shot.tower);
  if (shot.stuck) { shot.stuck -= dt; if (shot.stuck <= 0) shot.done = true; return; }
  const fromX = shot.x, fromY = shot.y, step = spec.boltSpeed * dt;
  if (!shot.dir) {
    // The bolt flies straight to where its target will be when it gets there; if the target changes pace on the way, that spot may shift a little (MOON_GIVE)
    const speed = step / dt;
    if (!shot.aim) { const a = leadAim(shot, shot.target, speed); shot.total = Math.max(1, Math.hypot(a.x - shot.x, a.y - shot.y)); shot.aim = [a.x, a.y, shot.total * MOON_GIVE]; shot.tx = a.x; shot.ty = a.y; }
    else if (alive(shot.target)) {
      const w = enemyAhead(shot.target, Math.hypot(shot.tx - shot.x, shot.ty - shot.y) / speed), [ax, ay, give] = shot.aim;
      let wx = w.x - ax, wy = w.y - ay; const wl = Math.hypot(wx, wy);
      if (wl > give) { wx *= give / wl; wy *= give / wl; }
      const gx = ax + wx - shot.tx, gy = ay + wy - shot.ty, gl = Math.hypot(gx, gy), most = give * 2 * step / (shot.total || 1);
      if (gl > most) { shot.tx += gx / gl * most; shot.ty += gy / gl * most; } else { shot.tx += gx; shot.ty += gy; }
    }
    const far = Math.hypot(shot.tx - shot.x, shot.ty - shot.y);
    if (far <= step) {
      // From here it skims on the way it was flying on screen, down from the bow, so its whole flight is one straight line to the eye
      const dx = shot.tx - shot.tower.x - shot.sx * (1 - 6 / shot.z0), dy = shot.ty - 6 - (shot.tower.y - shot.z0), n = Math.hypot(dx, dy) || 1;
      shot.x = shot.tx; shot.y = shot.ty; shot.z = 6; shot.dir = [dx / n, dy / n];
      if (alive(shot.target)) strikeMoon(shot, spec, shot.target);
    } else {
      shot.x += (shot.tx - shot.x) / far * step; shot.y += (shot.ty - shot.y) / far * step;
      shot.z = 6 + (shot.z0 - 6) * Math.min(1, (far - step) / shot.total);
    }
  } else {
    shot.x += shot.dir[0] * step; shot.y += shot.dir[1] * step;
    const ax = shot.x - fromX, ay = (shot.y - fromY) / SPOT_SQUASH, len = Math.hypot(ax, ay) || 1;
    const hits = [];
    for (const enemy of state.enemies) {
      if (!alive(enemy) || shot.struck.has(enemy)) continue;
      const ex = enemy.x - fromX, ey = (enemy.y - fromY) / SPOT_SQUASH, along = (ex * ax + ey * ay) / len, across = Math.abs(ex * ay - ey * ax) / len;
      if (along >= -4 && along <= len + 4 && across <= spec.pierceWidth + enemy.def.size * 0.35) hits.push([along, enemy]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    for (const [, enemy] of hits) if (shot.left > 0) strikeMoon(shot, spec, enemy);
  }
  shot.angle = Math.atan2(shot.y - shot.z - (fromY - (shot.zWas ?? shot.z0)), shot.x + shot.sx * shot.z / shot.z0 - (fromX + shot.sx * (shot.zWas ?? shot.z0) / shot.z0)) || shot.angle;
  shot.zWas = shot.z;
  if (shot.left <= 0 || groundDist(shot.tower, shot) > spec.range + 50 || !state.towers.includes(shot.tower)) shot.stuck = 0.35;
}
