import { canvas } from "./render/gfx.js";
import { state } from "./state.js";
import { W, H, SPOT_RADIUS, ENEMY_SCALE, TOWERS, HERO_KINDS } from "./config.js";
import { dist } from "./util.js";
import { map } from "./map.js";
import { requestMap } from "./map-loader.js";
import { update } from "./update.js";
import { draw, SPOT_SQUASH, depthScale, backgroundResolution, setBackground } from "./render/draw.js";
import { initUi, openMenu, openEnemyInfo, closeMenu, resetUiForLevel, centerOn, updateCamera } from "./ui.js";
import { startWave, spawnEnemy } from "./waves.js";
import { createTower, setRally, archerHeight, mageHeight, teslaHeight, ballistaHeight, visLevel } from "./towers.js";
import { initCritters } from "./critters.js";
import { initHero, sendHero, selectedHero, selectHero, deselectHeroes, heroAt } from "./hero.js";
import { initTouch } from "./touch.js";
import { icon } from "./icons.js";
import { unlockAudio, toggleMute, isMuted, sfx } from "./audio.js";
import { initWeather } from "./weather.js";
import { MAX_LEVEL, clampLevel, savedLevel, saveLevel, levelConfig, levelSeed, carryFor, clearProgress, reshuffleMaps, mapOptionsFor } from "./levels.js";
import { t, initLocalization } from "./i18n.js";
import { initInputHints, shortcutLabel } from "./input-hints.js";
import { isOverlayVisible, setOverlayVisible } from "./overlays.js";
import { isPerformanceOption } from "./power.js";

// Which level? ?level=N in the URL, else the last one played on this device. Each level has its own map
// (add ?seed=1234 to force a particular map instead).
const params = new URLSearchParams(location.search);
let level = clampLevel(params.get("level") || savedLevel());
saveLevel(level);
const diff = levelConfig(level);
state.level = level; state.diff = diff; state.totalWaves = diff.waves; state.gold = diff.gold + carryFor(level); state.lives = diff.lives;
const seedParam = Number(params.get("seed")) || Number(location.hash.replace(/^#/, ""));   // ?seed=123456 or #123456
let loadingMap = true, mapFailed = false, mapRequest = 0, cancelLevelWait = null;
const LEVEL_DEBOUNCE_MS = 300;
// The address bar always shows the level and map being played, so a browser refresh or bookmark brings back exactly this game
function showInUrl(heroKind) {
  const q = new URLSearchParams({ level, seed: map.seed });
  if (heroKind) q.set("hero", heroKind);
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

// Start a level in this same page (no reload, so full screen and the audio stay as they are):
// rebuild the world, reset everything that changes while playing, then choose a legend or jump straight in.
async function startLevel({ level: L, seed, hero, debounce = false }) {
  cancelLevelWait?.(); cancelLevelWait = null;
  level = clampLevel(L); saveLevel(level);
  const request = ++mapRequest;
  loadingMap = true;
  mapFailed = false;
  state.paused = true;                                           // idle scenery can animate, but the old game cannot advance
  resetUiForLevel();
  lvInput.value = level; document.getElementById("lvPrev").disabled = level <= 1; document.getElementById("lvNext").disabled = level >= MAX_LEVEL;
  if (map.paths.length) heroPick.classList.add("again");
  setHomeVisible(true);
  document.getElementById("totalWaves").textContent = levelConfig(level).waves;
  heroPick.setAttribute("aria-busy", "true");
  heroPick.querySelector("h1").innerHTML = `${icon("hourglass")}<span>${t("Generating map")}</span>`;
  for (const button of heroPick.querySelectorAll(".card, #noLegend")) button.disabled = true;
  document.getElementById("next").disabled = true; pauseBtn.disabled = true;
  if (debounce) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, LEVEL_DEBOUNCE_MS);
      cancelLevelWait = () => { clearTimeout(timer); resolve(); };
    });
    if (request !== mapRequest) return;
    cancelLevelWait = null;
  }
  let generated;
  try { generated = await requestMap(seed > 0 ? seed : levelSeed(level), mapOptionsFor(level), backgroundResolution()); }
  catch (error) {
    if (request !== mapRequest) return;
    console.error("Map generation failed", error);
    mapFailed = true;
    heroPick.setAttribute("aria-busy", "false");
    heroPick.querySelector("h1").textContent = t("Map generation failed. Try another level.");
    return;
  }
  if (request !== mapRequest) { generated.background?.close(); generated.scenery?.image.close(); return; } // a newer selection owns the preview now
  Object.assign(map, generated.map);                             // preserve the map object imported throughout the game
  const d = levelConfig(level);
  state.level = level; state.diff = d; state.totalWaves = d.waves; state.gold = d.gold + carryFor(level); state.lives = d.lives;
  state.wave = 0; state.over = false; state.paused = false; state.countdown = null; state.spawnTimer = 0; state.waveTotal = 0;
  for (const k of ["enemies", "towers", "shots", "floaters", "bursts", "bolts", "fires", "smoke", "scorches", "blood", "corpses", "spawnQueue", "fish", "poops", "heroes"]) state[k] = [];
  state.hero = null; state.dog = null; state.eagle = null;
  state.selected = null; state.hover = null; state.rallyFor = null; state.hoverCritter = null; state.preview = null;
  setBackground(generated.background, generated.res, generated.scenery);
  initCritters(); initWeather();
  resetUiForLevel();
  pauseBtn.innerHTML = icon("pause"); pauseBtn.title = shortcutLabel("Pause", "P");
  draw();                                                       // paint the new preview before enabling the level's controls
  loadingMap = false;
  heroPick.setAttribute("aria-busy", "false");
  heroPick.querySelector("h1").textContent = t("Choose your legend");
  for (const button of heroPick.querySelectorAll(".card, #noLegend")) button.disabled = false;
  if (hero === "pick" || !hero) {                                     // the legend screen again (no entrance animation this time)
    setHomeVisible(true);
    showLegendBadge(null);
    document.getElementById("next").disabled = true; document.getElementById("pause").disabled = true;
    showInUrl(null);
  } else if (hero === "none") { startSolo(); showInUrl("none"); }
  else { chooseHero(hero); showInUrl(hero); }
}
window.addEventListener("startLevel", (ev) => startLevel(ev.detail));
// Editing the #seed in the address bar doesn't reload the page by itself; do it when it means a different map
window.addEventListener("hashchange", () => {
  const want = Number(location.hash.replace(/^#/, "")) || levelSeed(level);
  if (want !== map.seed) location.reload();
});

initLocalization();
initInputHints();
initUi();
initTouch();

// Pick a hero before the round starts (or pass ?hero=april / ?hero=avril in the URL)
const heroPick = document.getElementById("heroPick");
function setHomeVisible(visible) {
  heroPick.style.display = visible ? "flex" : "none";
  document.body.classList.toggle("home", visible);
  if (!visible) setOverlayVisible("settings", false);
}
const preset = new URLSearchParams(location.search).get("hero");
const LEGEND_ICON = { april: "sword", avril: "bow", adrien: "shieldCheck", ember: "flame", willow: "leaf", meilin: "snowflake" };
const LEGEND_TINT = { april: "#7986cb", avril: "#f06292", adrien: "#ffd54f", ember: "#ff7043", willow: "#8bc34a", meilin: "#80deea" };
const legendBadge = document.getElementById("legendBadge");
let lastLegendClick = -Infinity;
let legendBadgeSelected = false;
function showLegendBadge(kind) {
  lastLegendClick = -Infinity;
  if (!kind || !LEGEND_ICON[kind]) { legendBadge.classList.remove("on"); return; }
  legendBadge.innerHTML = icon(LEGEND_ICON[kind]); legendBadge.style.setProperty("--tint", LEGEND_TINT[kind]);
  legendBadge.title = t("{name}: click to select; double-click or double-tap to center", { name: HERO_KINDS[kind].name });
  legendBadge.setAttribute("aria-label", legendBadge.title);
  legendBadge.classList.add("on");
}
// Keep single-click selection immediate. Timing also recognizes touch clicks without native dblclick events.
legendBadge.addEventListener("click", () => {
  const h = state.hero;
  if (!h || heroPick.style.display !== "none") return;
  if (h.hp > 0 && !h.selected) selectHero(h);
  closeMenu();
  const now = performance.now();
  if (now - lastLegendClick <= 350) {
    centerOn(h.hp > 0 ? h : h.spawn);
    lastLegendClick = -Infinity;
  } else lastLegendClick = now;
  canvas.style.cursor = selectedHero() ? "crosshair" : "default";
  sfx("select");
});
function chooseHero(kind) {
  if (loadingMap) return;
  initHero(kind);
  showLegendBadge(kind);
  setHomeVisible(false);
  document.getElementById("next").disabled = false;   // hero chosen: the wave and pause buttons come alive
  document.getElementById("pause").disabled = false;
  sfx("select");
}
// Or go it alone: towers only, no legend on the field
function startSolo() {
  if (loadingMap) return;
  state.heroes = []; state.hero = null; state.dog = null; state.eagle = null;
  showLegendBadge(null);
  setHomeVisible(false);
  document.getElementById("next").disabled = false;
  document.getElementById("pause").disabled = false;
  sfx("select");
}
document.getElementById("noLegend").addEventListener("click", startSolo);
// Reset: wipe the saved level and carried gold and start from level 1 (two taps, so a slip doesn't do it)
const resetBtn = document.getElementById("resetProgress");
let resetArmed = null;
const resetLbl = resetBtn.querySelector(".lbl");
const disarmReset = () => { clearTimeout(resetArmed); resetArmed = null; resetBtn.classList.remove("armed"); resetLbl.textContent = t("Reset progress"); };
resetBtn.addEventListener("click", () => {
  if (!resetArmed) { resetArmed = setTimeout(disarmReset, 3500); resetBtn.classList.add("armed"); resetLbl.textContent = t("Tap again to reset"); return; }
  disarmReset();
  clearProgress(); reshuffleMaps();
  startLevel({ level: 1, hero: "pick" });                           // a fresh start on fresh maps
});
// Level picker on the legend screen: arrows or type a number, and the chosen level loads
const lvInput = document.getElementById("lvInput");
lvInput.value = level; lvInput.max = MAX_LEVEL;
const goLevel = (n) => { n = clampLevel(n); if (n !== level || mapFailed) startLevel({ level: n, hero: "pick", debounce: true }); else lvInput.value = n; };
document.getElementById("lvPrev").addEventListener("click", () => goLevel(level - 1));
document.getElementById("lvNext").addEventListener("click", () => goLevel(level + 1));
lvInput.addEventListener("change", () => goLevel(lvInput.value));
lvInput.addEventListener("input", () => { if (lvInput.value !== "" && lvInput.validity.valid) goLevel(lvInput.value); });
lvInput.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") goLevel(lvInput.value); });
document.getElementById("lvPrev").disabled = level <= 1; document.getElementById("lvNext").disabled = level >= MAX_LEVEL;
window.addEventListener("keydown", (ev) => {
  const n = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"].indexOf(ev.code);
  if (n >= 0 && !ev.metaKey && !ev.ctrlKey && heroPick.style.display !== "none") chooseHero(["april", "avril", "adrien", "ember", "willow", "meilin"][n]);
});
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyW" && !ev.metaKey && !ev.ctrlKey && heroPick.style.display !== "none") startSolo(); });
document.getElementById("next").disabled = true;          // until a legend is chosen
document.getElementById("pause").disabled = true;
for (const card of heroPick.querySelectorAll(".card")) card.addEventListener("click", () => chooseHero(card.dataset.hero));

// Which build spot is under the point? An empty pad is its foreshortened disc; a tower counts over its
// whole body, from the pad up to the roof. Where towers overlap, the one in front (lower on screen) wins.
function spotAt(p) {
  let best = -1, bestY = -Infinity;
  map.spots.forEach((s, i) => {
    const ds = depthScale(s.y), t = state.towers.find((t) => t.spot === i);
    let hit;
    if (!t) hit = Math.hypot(p.x - s.x, (p.y - s.y) / SPOT_SQUASH) <= SPOT_RADIUS * ds + 5;
    else {
      const lv = visLevel(t);
      const h = t.def === TOWERS.archer ? archerHeight(lv) + (t.specialization ? 48 : 30) : t.def === TOWERS.mage ? mageHeight(lv) + 44 : t.def === TOWERS.tesla ? teslaHeight(lv) + 26 : t.def === TOWERS.ballista ? ballistaHeight(lv) + 20 : 42;
      hit = Math.abs(p.x - s.x) <= 24 * ds && p.y <= s.y + 14 * ds && p.y >= s.y - h * ds;
    }
    if (hit && s.y > bestY) { best = i; bestY = s.y; }
  });
  return best;
}

// Click the hero to select her, then click anywhere to send her there.
// Click a build spot to open its menu; click empty ground to close it.
canvas.addEventListener("click", (ev) => {
  const r = canvas.getBoundingClientRect();
  const p = { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  const clicked = heroAt(p), active = selectedHero();
  if (state.rallyFor) {                                   // placing a barracks rally flag
    if (state.towers.includes(state.rallyFor)) setRally(state.rallyFor, p);
    state.rallyFor = null;
    sfx("order");
  } else if (clicked) {                                   // click a hero to select (or deselect) them
    selectHero(clicked);
    sfx(clicked.selected ? "select" : "click");
    closeMenu();
  } else if (active) {
    sendHero(p, active);                                   // one order per selection: deselected after the click
    deselectHeroes();
    sfx("order");
  } else {
    const i = spotAt(p);
    if (i >= 0) { if (state.selected === i) closeMenu(); else { openMenu(i); sfx("click"); } }
    else {
      const enemy = state.enemies.find((e) => !e.dead && !e.reached
        && dist(p, { x: e.x, y: e.y - (e.def.flying ? 18 : 0) }) <= Math.max(12, e.def.size * ENEMY_SCALE));
      if (enemy) openEnemyInfo(enemy);
      else closeMenu();
    }
  }
  canvas.style.cursor = selectedHero() || state.rallyFor ? "crosshair" : state.hover !== null ? "pointer" : "default";
});

// Highlight the build spot under the mouse
canvas.addEventListener("mousemove", (ev) => {
  const r = canvas.getBoundingClientRect();
  const p = { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  const i = spotAt(p);
  state.hover = i >= 0 ? i : null;
  // With a hero selected, an animal under the mouse is marked as the would-be target
  state.hoverCritter = selectedHero() ? state.critters.find((c) => dist(c, { x: p.x, y: p.y + 6 }) <= 16) || null : null;
  if (!selectedHero() && !state.rallyFor) canvas.style.cursor = state.hover !== null ? "pointer" : "default";
});
canvas.addEventListener("mouseleave", () => { state.hover = null; state.hoverCritter = null; });

// Sound: browsers need a click or key press before audio may start
for (const evt of ["pointerdown", "keydown"]) window.addEventListener(evt, unlockAudio);
const muteBtn = document.getElementById("mute");
muteBtn.innerHTML = icon(isMuted() ? "volumeOff" : "volume");
const flipMute = () => { muteBtn.innerHTML = icon(toggleMute() ? "volumeOff" : "volume"); };
muteBtn.addEventListener("click", flipMute);
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyM" && !ev.metaKey && !ev.ctrlKey) flipMute(); });
// Keyboard: 1 selects the hero (press again to deselect), Escape deselects everything
window.addEventListener("keydown", (ev) => {
  const hero = state.heroes[0];
  if (ev.key === "1" && hero && hero.hp > 0) {
    selectHero(hero);
    sfx(hero.selected ? "select" : "click");
    closeMenu();
  } else if (ev.key === "Escape") {
    deselectHeroes();
    state.rallyFor = null;
    closeMenu();
  }
  canvas.style.cursor = selectedHero() || state.rallyFor ? "crosshair" : state.hover !== null ? "pointer" : "default";
});

document.getElementById("next").addEventListener("click", startWave);
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyN" && !ev.metaKey && !ev.ctrlKey && heroPick.style.display === "none" && !document.getElementById("next").disabled && !state.paused) startWave(); });   // N: next wave

// Restart: home generates a fresh preview; gameplay offers the same map or a new one (R).
const confirmBox = document.getElementById("confirm");
const startNewMap = () => startLevel({ level, seed: 1 + Math.floor(Math.random() * 999999), hero: "pick" });
function restartLevel() {
  if (loadingMap || state.over || isOverlayVisible("confirm")) return;
  if (heroPick.style.display !== "none") { startNewMap(); return; }
  document.getElementById("confirmLevel").textContent = level;
  setOverlayVisible("confirm", true);
  setOverlayVisible("paused", false);                                  // the restart prompt takes the pause screen's place
  pauseBtn.disabled = true;                                           // and pausing waits until it's answered
}
const closeConfirm = () => {
  setOverlayVisible("confirm", false);
  if (state.paused) setOverlayVisible("paused", true);
  pauseBtn.disabled = loadingMap || state.over || heroPick.style.display !== "none";
};
// Either way the legend screen comes back first
document.getElementById("confirmSame").addEventListener("click", () => { closeConfirm(); startLevel({ level, seed: map.seed, hero: "pick" }); });
document.getElementById("confirmNew").addEventListener("click", () => { closeConfirm(); startNewMap(); });
confirmBox.addEventListener("click", (ev) => { if (ev.target === confirmBox) closeConfirm(); });
window.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && isOverlayVisible("confirm")) closeConfirm(); });
document.getElementById("restart-level").addEventListener("click", restartLevel);
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyR" && !ev.metaKey && !ev.ctrlKey) restartLevel(); });   // R follows the restart button's home or gameplay action

// Full screen: the round button, or F (hidden where the browser doesn't allow it, e.g. iPhone)
const fsBtn = document.getElementById("fullscreen");
const fsOn = () => !!document.fullscreenElement;
async function toggleFullscreen() {
  // On phones that allow it (Android), full screen also locks the view sideways
  const lockLandscape = () => screen.orientation?.lock?.("landscape").catch(() => {});
  try { if (fsOn()) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); lockLandscape(); } catch (e) { /* not allowed here */ }
}
if (!document.documentElement.requestFullscreen) fsBtn.style.display = "none";
// Touch devices that support it (iPad, Android) go full screen on the first tap, so no button is needed.
// Browsers only allow this from a real user gesture, which is why it can't happen on load.
const touchDevice = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
if (touchDevice && document.documentElement.requestFullscreen) {
  fsBtn.style.display = "none";
  const enter = () => { if (!fsOn()) toggleFullscreen(); window.removeEventListener("touchend", enter); window.removeEventListener("pointerup", enter); };
  window.addEventListener("touchend", enter); window.addEventListener("pointerup", enter);
}
fsBtn.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => {
  fsBtn.innerHTML = icon(fsOn() ? "shrink" : "expand"); fsBtn.title = shortcutLabel(fsOn() ? "Exit full screen" : "Full screen", "F");
  // Keep Escape for closing menus instead of leaving full screen (Chromium only; Safari always exits on Escape)
  if (fsOn()) navigator.keyboard?.lock?.(["Escape"]).catch(() => {}); else navigator.keyboard?.unlock?.();
});
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyF" && !ev.metaKey && !ev.ctrlKey) toggleFullscreen(); });

// Pause: the round button, or P / Space
const pauseBtn = document.getElementById("pause");
function setPaused(on) {
  state.paused = on;
  pauseBtn.innerHTML = icon(on ? "play" : "pause");
  pauseBtn.title = shortcutLabel(on ? "Resume" : "Pause", "P");
  setOverlayVisible("paused", on);
  const next = document.getElementById("next");
  if (on) { next.dataset.wasDisabled = next.disabled ? "1" : ""; next.disabled = true; }     // no calling waves while paused
  else next.disabled = next.dataset.wasDisabled === "1";
  sfx("click");
}
pauseBtn.addEventListener("click", () => setPaused(!state.paused));
document.getElementById("resume").addEventListener("click", () => setPaused(false));   // the big play button resumes
window.addEventListener("keydown", (ev) => { if ((ev.code === "KeyP" || ev.code === "Space") && heroPick.style.display === "none" && !state.over && !pauseBtn.disabled) { ev.preventDefault(); setPaused(!state.paused); } });

window.addEventListener("languagechange", () => {
  heroPick.querySelector("h1").innerHTML = loadingMap
    ? `${icon("hourglass")}<span>${t("Generating map")}</span>`
    : t(mapFailed ? "Map generation failed. Try another level." : "Choose your legend");
  resetLbl.textContent = t(resetArmed ? "Tap again to reset" : "Reset progress");
  showLegendBadge(state.hero?.kind);
  pauseBtn.title = shortcutLabel(state.paused ? "Resume" : "Pause", "P");
  fsBtn.title = shortcutLabel(fsOn() ? "Exit full screen" : "Full screen", "F");
});

// Main loop
// The 30 FPS limit draws every Nth display frame, about 30 FPS, so pacing stays even at any refresh rate.
// Rounding up from a quarter keeps N steady on displays between multiples, such as 75 Hz.
const LIMITED_FRAME_INTERVAL_MS = 1000 / 30;
let last = performance.now(), lastTick = last, displayInterval = 1000 / 60, skipped = 0;
function frame(now) {
  const tick = now - lastTick;
  lastTick = now;
  if (tick > 2 && tick < 50) displayInterval += (tick - displayInterval) * 0.1;      // smoothed refresh interval
  if (isPerformanceOption("limitFps") && ++skipped < Math.ceil(LIMITED_FRAME_INTERVAL_MS / displayInterval - 0.25)) { requestAnimationFrame(frame); return; }
  skipped = 0;
  // Long frames advance the game in steps of at most 0.05s, so a slow device keeps real-time speed down to 10 FPS.
  const elapsed = Math.min((now - last) / 1000, 0.1), steps = Math.max(1, Math.ceil(elapsed / 0.05));
  last = now;
  if (map.paths.length) {
    updateCamera(now);
    for (let i = 0; i < steps; i++) update(elapsed / steps);
    const selected = !!(state.hero?.selected && state.hero.hp > 0);
    if (selected !== legendBadgeSelected) {
      legendBadgeSelected = selected;
      legendBadge.setAttribute("aria-pressed", String(selected));
    }
    draw();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for poking at the game from the browser console.
window.game = { state, map, update, draw, spawnEnemy, startWave, createTower, sendHero };

// Phones held upright: a gentle nudge to turn sideways, where the map fits far better
const rotateHint = document.getElementById("rotate");
function checkOrientation() {
  if (!rotateHint) return;
  const coarse = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
  rotateHint.style.display = coarse && window.innerHeight > window.innerWidth ? "flex" : "none";
}
window.addEventListener("resize", checkOrientation);
checkOrientation();

startLevel({ level, seed: seedParam, hero: ["none", "april", "avril", "ember", "willow", "meilin", "adrien"].includes(preset) ? preset : "pick" });
