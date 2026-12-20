import { canvas } from "./render/gfx.js";
import { state } from "./state.js";
import { W, H, setWorld, SPOT_RADIUS, SPOT_SQUASH, ENEMY_SCALE, flightHeight, TOWERS, LEGEND_KINDS, LEGEND_TINT, ORDER_TINT } from "./config.js";
import { dist } from "./util.js";
import { map } from "./map.js";
import { requestMap, requestBackground } from "./map-loader.js";
import { mapKey, savedMap } from "./map-cache.js";
import { update } from "./update.js";
import { draw, depthScale, backgroundResolution, setBackground, setSharpness } from "./render/draw.js";
import { initUi, openMenu, openEnemyInfo, closeMenu, resetUiForLevel, centerOn, updateCamera, view, fitToWindow } from "./ui.js";
import { startWave, spawnEnemy } from "./waves.js";
import { createTower, setRally, archerHeight, mageHeight, teslaHeight, ballistaHeight, visLevel } from "./towers.js";
import { initCritters } from "./critters.js";
import { initLegend, sendLegend, preyAt, selectedLegend, selectLegend, deselectLegends, legendAt } from "./legend.js";
import { initTouch } from "./touch.js";
import { icon } from "./icons.js";
import { unlockAudio, toggleMute, isMuted, sfx } from "./audio.js";
import { initWeather } from "./weather.js";
import { MAX_LEVEL, clampLevel, savedLevel, saveLevel, levelConfig, levelSeed, carryFor, clearProgress, reshuffleMaps, mapOptionsFor } from "./levels.js";
import { t, initLocalization } from "./i18n.js";
import { initInputHints, shortcutLabel } from "./input-hints.js";
import { isOverlayVisible, setOverlayVisible } from "./overlays.js";
import { isPerformanceOption, touchFirst } from "./power.js";
import { initHomeEffects } from "./home-effects.js";
import { isIPad } from "./device.js";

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
function showInUrl() {
  const q = new URLSearchParams({ level, seed: map.seed });
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

// Everything that changes while playing goes back to the start of the level. The map and its painted ground are left alone.
function resetRound() {
  if (sharpStep > 0) sharpen(sharpStep - 1);                     // a new round: try the canvas one notch sharper again (see paceSharpness)
  const d = levelConfig(level);
  state.level = level; state.diff = d; state.totalWaves = d.waves; state.gold = d.gold + carryFor(level); state.lives = d.lives;
  document.body.classList.remove("over");
  state.wave = 0; state.over = false; state.paused = false; state.countdown = null; state.spawnTimer = 0; state.waveTotal = 0;
  for (const k of ["enemies", "towers", "shots", "floaters", "bursts", "bolts", "fires", "smoke", "ruins", "scorches", "blood", "corpses", "burstBodies", "spawnQueue", "fish", "poops", "legends"]) state[k] = [];
  state.legend = null; state.dog = null; state.eagle = null;
  state.selected = null; state.hover = null; state.rallyFor = null; state.hoverCritter = null; state.preview = null;
  initCritters(); initWeather();
  resetUiForLevel();
  pauseBtn.innerHTML = icon("pause"); pauseBtn.title = shortcutLabel("Pause", "P");
  draw();                                                       // paint the new preview before enabling the level's controls
  legendPick.classList.toggle("reblur");                        // and have the home screen's blur take a fresh picture of it (see the styles)
  loadingMap = false;
  legendPick.setAttribute("aria-busy", "false");
  legendPick.querySelector("h1").textContent = t("Choose your legend");
  for (const button of legendPick.querySelectorAll(".card, #noLegend")) button.disabled = false;
}
// Then the legend screen, or straight into play with a legend or without one.
function enterRound(legend) {
  if (legend === "pick" || !legend) {                                     // the legend screen again (no entrance animation this time)
    setHomeVisible(true);
    showLegendBadge(null);
    document.getElementById("next").disabled = true; document.getElementById("pause").disabled = true;
  } else if (legend === "none") startSolo();
  else chooseLegend(legend);
  showInUrl();
}
// The last map played is kept on the device (map-cache.js), so loading the page again shows it without laying it out and painting it afresh.
// Not while developing, where the artwork changes under it, unless the address asks with ?mapcache.
const KEEP_MAPS = !import.meta.env?.DEV || new URLSearchParams(location.search).has("mapcache");
// That map ready to show, if it is the one asked for: its pictures as kept where they were painted at this sharpness, else its layout painted now
async function keptMap(key, res) {
  const kept = await savedMap(key);
  if (!kept) return null;
  try {
    if (kept.res === res && kept.background) {
      const [background, image] = await Promise.all([createImageBitmap(kept.background), kept.scenery ? createImageBitmap(kept.scenery.image) : null]);
      return { map: kept.map, background, scenery: kept.scenery ? { ...kept.scenery, image } : null, res };
    }
    return { ...await requestBackground(kept.map, res, key), map: kept.map };
  } catch { return null; }                                       // unreadable: make the map as usual
}
// Start a level in this same page (no reload, so full screen and the audio stay as they are):
// rebuild the world, reset everything that changes while playing, then choose a legend or jump straight in.
async function startLevel({ level: L, seed, legend, debounce = false }) {
  cancelLevelWait?.(); cancelLevelWait = null;
  if (!loadingMap && !mapFailed && seed === map.seed && clampLevel(L) === state.level && map.paths.length) {
    legendPick.classList.add("again");                             // this very map, straight back in or home to choose again: play never alters a map, so only the round starts over
    resetRound();
    enterRound(legend);
    return;
  }
  level = clampLevel(L); saveLevel(level);
  const request = ++mapRequest;
  loadingMap = true;
  mapFailed = false;
  state.paused = true;                                           // idle scenery can animate, but the old game cannot advance
  resetUiForLevel();
  lvInput.value = level; document.getElementById("lvPrev").disabled = level <= 1; document.getElementById("lvNext").disabled = level >= MAX_LEVEL;
  if (map.paths.length) legendPick.classList.add("again");
  setHomeVisible(true);
  document.getElementById("totalWaves").textContent = levelConfig(level).waves;
  legendPick.setAttribute("aria-busy", "true");
  legendPick.querySelector("h1").innerHTML = `${icon("hourglass")}<span>${t("Generating map")}</span>`;
  for (const button of legendPick.querySelectorAll(".card, #noLegend")) button.disabled = true;
  document.getElementById("next").disabled = true; pauseBtn.disabled = true;
  if (debounce) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, LEVEL_DEBOUNCE_MS);
      cancelLevelWait = () => { clearTimeout(timer); resolve(); };
    });
    if (request !== mapRequest) return;
    cancelLevelWait = null;
  }
  const mapSeed = seed > 0 ? seed : levelSeed(level), opts = mapOptionsFor(level), res = backgroundResolution(), key = KEEP_MAPS ? mapKey(mapSeed, opts) : null;
  let generated = await keptMap(key, res);
  if (request !== mapRequest) { generated?.background?.close(); generated?.scenery?.image.close(); return; }
  try { generated ??= await requestMap(mapSeed, opts, res, key); }
  catch (error) {
    if (request !== mapRequest) return;
    console.error("Map generation failed", error);
    mapFailed = true;
    legendPick.setAttribute("aria-busy", "false");
    legendPick.querySelector("h1").textContent = t("Map generation failed. Try another level.");
    return;
  }
  if (request !== mapRequest) { generated.background?.close(); generated.scenery?.image.close(); return; } // a newer selection owns the preview now
  Object.assign(map, generated.map);                             // preserve the map object imported throughout the game
  const resized = map.w !== W || map.h !== H;
  setWorld(map.w, map.h);                                        // the worker made it at this level's world size: the page follows
  if (resized) fitToWindow();                                    // and the view is fitted afresh, but only when the size has changed
  setBackground(generated.background, generated.res, generated.scenery);
  resetRound();
  enterRound(legend);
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

// Pick a legend before the round starts (or pass ?legend=april / ?legend=avril in the URL)
const legendPick = document.getElementById("legendPick");
const homeEffects = initHomeEffects(legendPick);
// At most one legend card is open: lit, its description showing and its effect playing across the screen. A mouse opens a
// card by moving over it. A touch screen has no hover, so there the first tap opens a card and the second chooses it, and a
// tap anywhere else closes it. That holds where cards are large enough to carry a description; smaller cards have nothing
// to open, and the first tap chooses them.
const legendCards = [...legendPick.querySelectorAll(".card[data-legend]")];
const cardsDescribed = window.matchMedia("(min-width: 601px) and (min-height: 541px)");
const CARD_DWELL_MS = 90;                                     // how long the mouse must stay on a card before it opens, so sweeping past opens nothing
let dwelling = null, dwellTimer = 0;                           // the card the mouse is waiting on
function openCard(card) {
  clearTimeout(dwellTimer); dwelling = null;
  for (const other of legendCards) other.classList.toggle("open", other === card);
  if (card) homeEffects.play(card.dataset.legend); else homeEffects.stop();
}
let cardPointer = null;                                        // what last pressed a card: "mouse", "touch", "pen", or null for the keyboard
for (const card of legendCards) {
  // The mouse must actually move over a card to open it: one that appears under a resting pointer stays shut
  card.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || !(ev.movementX || ev.movementY) || dwelling === card || card.classList.contains("open")) return;
    clearTimeout(dwellTimer); dwelling = card; dwellTimer = setTimeout(() => openCard(card), CARD_DWELL_MS);
  });
  card.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") openCard(null); });
  card.addEventListener("pointerdown", (ev) => { cardPointer = ev.pointerType; });
  card.addEventListener("keydown", () => { cardPointer = null; });
  card.addEventListener("click", () => {
    const touched = cardPointer !== null && cardPointer !== "mouse";
    cardPointer = null;
    if (touched && cardsDescribed.matches && !card.classList.contains("open")) { openCard(card); return; }   // first tap: open it
    openCard(null);
    chooseLegend(card.dataset.legend, true);
  });
}
window.addEventListener("pointerdown", (ev) => { if (ev.pointerType !== "mouse" && !ev.target.closest?.("#legendPick .card[data-legend]")) openCard(null); });
function setHomeVisible(visible) {
  endLeaving();
  legendPick.style.display = visible ? "flex" : "none";
  document.body.classList.toggle("home", visible);
  const again = document.getElementById("restart-level"), label = visible ? "New map, same level" : "Restart level";   // it rolls a map at home and asks to restart in play
  again.dataset.i18nTitle = label; again.title = shortcutLabel(label, "R");
  if (!visible) setOverlayVisible("settings", false);
}
// Leaving the home screen for the battlefield, in two beats. First the stage empties: everything fades away except the
// chosen card, which glides to the middle and swells. Meanwhile the map behind pushes in a little toward where the
// legend stands. Then the screen itself clears and the map settles back, landing on the legend, while the in-game controls
// fade in. Any key or press cuts it short.
const LEAVE_STAGE_MS = 550, LEAVE_CLEAR_MS = 720;
let leaveTimers = [];
function endLeaving() {
  if (!leaveTimers.length) return;
  for (const timer of leaveTimers) clearTimeout(timer);
  leaveTimers = [];
  legendPick.classList.remove("leaving", "clearing");
  const chosen = legendPick.querySelector(".chosen");
  if (chosen) { chosen.classList.remove("chosen"); chosen.style.removeProperty("--to-x"); chosen.style.removeProperty("--to-y"); }
  document.body.classList.remove("leaving-home", "entering");
  canvas.style.removeProperty("transform-origin");
  window.removeEventListener("pointerdown", skipLeaving, true); window.removeEventListener("keydown", skipLeaving, true);
}
function skipLeaving(ev) { ev.preventDefault(); ev.stopPropagation(); setHomeVisible(false); }
function leaveHome(card) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || legendPick.style.display === "none") { setHomeVisible(false); return; }
  if (card) {                                                  // where the card must travel to sit in the middle of the screen
    const box = card.getBoundingClientRect();
    card.style.setProperty("--to-x", `${Math.round(window.innerWidth / 2 - box.left - box.width / 2)}px`);
    card.style.setProperty("--to-y", `${Math.round(window.innerHeight / 2 - box.top - box.height / 2)}px`);
    card.classList.add("chosen");
  }
  // The map zooms about the legend's place on it, or about the middle of the screen when there is none. On a phone the
  // legend is often off the screen: then it zooms about the nearest point that is on it, so the map still pushes in, not sideways.
  const h = state.legend, board = document.getElementById("wrap").getBoundingClientRect(), shown = canvas.getBoundingClientRect(), clamp = (v, max) => Math.max(0, Math.min(max, v));   // the whole board, and the part of it the canvas covers
  const aimX = h ? clamp(board.left + h.x / W * board.width, window.innerWidth) : window.innerWidth / 2;
  const aimY = h ? clamp(board.top + h.y / H * board.height, window.innerHeight) : window.innerHeight / 2;
  canvas.style.transformOrigin = `${Math.round((aimX - shown.left) / shown.width * canvas.offsetWidth)}px ${Math.round((aimY - shown.top) / shown.height * canvas.offsetHeight)}px`;
  legendPick.classList.add("leaving"); document.body.classList.add("leaving-home");
  leaveTimers = [
    setTimeout(() => { legendPick.classList.add("clearing"); document.body.classList.remove("home"); document.body.classList.add("entering"); }, LEAVE_STAGE_MS),
    setTimeout(() => setHomeVisible(false), LEAVE_STAGE_MS + LEAVE_CLEAR_MS),
  ];
  window.addEventListener("pointerdown", skipLeaving, true); window.addEventListener("keydown", skipLeaving, true);
}
const LEGEND_ICON = { april: "sword", avril: "bow", adrien: "shieldCheck", ember: "flame", willow: "leaf", meilin: "snowflake" };
const legendBadge = document.getElementById("legendBadge");
let lastLegendPress = -Infinity;
let legendBadgeSelected = false;
let legendBadgeCount = 0;   // the seconds the badge counts down while the legend is down; 0 while they are up
function showLegendBadge(kind) {
  lastLegendPress = -Infinity;
  legendBadgeCount = 0; legendBadge.classList.remove("down", "fell", "returned");
  if (!kind || !LEGEND_ICON[kind]) { legendBadge.classList.remove("on"); return; }
  legendBadge.innerHTML = icon(LEGEND_ICON[kind]); legendBadge.style.setProperty("--tint", LEGEND_TINT[kind]);
  legendBadge.title = t("{name}: click to select; double-click or double-tap to center", { name: LEGEND_KINDS[kind].name });
  legendBadge.setAttribute("aria-label", legendBadge.title);
  legendBadge.classList.add("on");
}
// Each frame: show whether the legend is selected and, while they are down, how long until they return
function syncLegendBadge() {
  const h = state.legend, selected = !!(h?.selected && h.hp > 0);
  if (selected !== legendBadgeSelected) {
    legendBadgeSelected = selected;
    legendBadge.setAttribute("aria-pressed", String(selected));
  }
  const count = h && h.hp <= 0 ? Math.ceil(h.respawn) : 0;
  if (count) legendBadge.style.setProperty("--returned", 1 - h.respawn / h.def.respawn);   // how far round the ring has filled
  if (count === legendBadgeCount) return;
  legendBadge.classList.toggle("down", count > 0);
  legendBadge.classList.toggle("fell", count > 0 && !legendBadgeCount);                     // the moment they go down
  legendBadge.classList.toggle("returned", !count);                                         // the moment they come back
  legendBadge.dataset.count = count || "";
  legendBadgeCount = count;
}
legendBadge.addEventListener("animationend", (ev) => { if (ev.target === legendBadge && !ev.pseudoElement) legendBadge.classList.remove("fell", "returned"); });
// Keep single-click selection immediate. Timing also recognizes touch clicks without native dblclick events.
legendBadge.addEventListener("click", () => {
  const h = state.legend;
  if (!h || legendPick.style.display !== "none") return;
  if (h.hp > 0 && !h.selected) selectLegend(h);
  closeMenu();
  const now = performance.now();
  if (now - lastLegendPress <= 350) {
    centerOn(h.hp > 0 ? h : h.spawn);
    lastLegendPress = -Infinity;
  } else lastLegendPress = now;
  refreshPointer();
  sfx("select");
});
let playingAs = "none";                                          // the legend this game was begun with, or "none"
function chooseLegend(kind, animate = false) {
  if (loadingMap) return;
  playingAs = kind;
  initLegend(kind);
  showLegendBadge(kind);
  if (animate) leaveHome(legendPick.querySelector(`.card[data-legend="${kind}"]`)); else setHomeVisible(false);
  document.getElementById("next").disabled = false;   // legend chosen: the wave and pause buttons come alive
  document.getElementById("pause").disabled = false;
  sfx("select");
}
// Or go it alone: towers only, no legend on the field
function startSolo(animate = false) {
  if (loadingMap) return;
  playingAs = "none";
  state.legends = []; state.legend = null; state.dog = null; state.eagle = null;
  showLegendBadge(null);
  if (animate) leaveHome(document.getElementById("noLegend")); else setHomeVisible(false);   // the button takes the stage as a card would
  document.getElementById("next").disabled = false;
  document.getElementById("pause").disabled = false;
  sfx("select");
}
document.getElementById("noLegend").addEventListener("click", () => startSolo(true));
// Reset: wipe the saved level, carried gold and legend levels and start from level 1 (two taps, so a slip doesn't do it)
const resetBtn = document.getElementById("resetProgress");
let resetArmed = null;
const resetLbl = resetBtn.querySelector(".lbl");
const disarmReset = () => { clearTimeout(resetArmed); resetArmed = null; resetBtn.classList.remove("armed"); resetLbl.textContent = t("Reset progress"); };
resetBtn.addEventListener("click", () => {
  if (!resetArmed) { resetArmed = setTimeout(disarmReset, 3500); resetBtn.classList.add("armed"); resetLbl.textContent = t("Tap again to reset"); return; }
  disarmReset();
  clearProgress(); reshuffleMaps();
  startLevel({ level: 1, legend: "pick" });                           // a fresh start on fresh maps
});
// Level picker on the legend screen: arrows or type a number, and the chosen level loads
const lvInput = document.getElementById("lvInput");
lvInput.value = level; lvInput.max = MAX_LEVEL;
const goLevel = (n) => { n = clampLevel(n); if (n !== level || mapFailed) startLevel({ level: n, legend: "pick", debounce: true }); else lvInput.value = n; };
document.getElementById("lvPrev").addEventListener("click", () => goLevel(level - 1));
document.getElementById("lvNext").addEventListener("click", () => goLevel(level + 1));
lvInput.addEventListener("change", () => goLevel(lvInput.value));
lvInput.addEventListener("input", () => { if (lvInput.value !== "" && lvInput.validity.valid) goLevel(lvInput.value); });
lvInput.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") goLevel(lvInput.value); });
// A tap anywhere else puts the on-screen keyboard away: phones keep a field focused when the tap lands on something that takes no focus
document.addEventListener("pointerdown", (ev) => { if (ev.target !== lvInput && document.activeElement === lvInput) lvInput.blur(); }, true);
document.getElementById("lvPrev").disabled = level <= 1; document.getElementById("lvNext").disabled = level >= MAX_LEVEL;
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyW" && !ev.metaKey && !ev.ctrlKey && legendPick.style.display !== "none") startSolo(true); });
document.getElementById("next").disabled = true;          // until a legend is chosen
document.getElementById("pause").disabled = true;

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

// Click the legend to select her, then click anywhere to send her there.
const board = document.getElementById("wrap");   // the whole board on the page: the canvas covers only the part of it in view
// Click a build spot to open its menu; click empty ground to close it.
canvas.addEventListener("click", (ev) => {
  const r = board.getBoundingClientRect();
  const p = { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  const clicked = legendAt(p), active = selectedLegend();
  if (state.rallyFor) {                                   // placing a barracks rally flag
    if (state.towers.includes(state.rallyFor)) setRally(state.rallyFor, p);
    state.rallyFor = null;
    sfx("order");
  } else if (clicked) {                                   // click a legend to select (or deselect) them
    selectLegend(clicked);
    sfx(clicked.selected ? "select" : "click");
    closeMenu();
  } else if (active) {
    sendLegend(p, active);                                   // one order per selection: deselected after the click
    deselectLegends();
    sfx("order");
  } else {
    const i = spotAt(p);
    if (i >= 0) { if (state.selected === i) closeMenu(); else { openMenu(i); sfx("click"); } }
    else {
      const enemy = state.enemies.find((e) => !e.dead && !e.reached
        && dist(p, { x: e.x, y: e.y - flightHeight(e) }) <= Math.max(12, e.def.size * ENEMY_SCALE));
      if (enemy) openEnemyInfo(enemy);
      else closeMenu();
    }
  }
  refreshPointer();
});

// The mouse pointer says what a click will do: send the selected legend there (their travel marker), kill the
// animal under it (a dagger, its tip on the animal), place a rally flag (crosshair), open a build pad (hand)
const cursor = (size, svg, x, y, fallback) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${svg}</svg>`)}") ${x} ${y}, ${fallback}`;
// The travel marker itself (see drawOrderMark) in the same colour and, at whatever zoom, the same size (its ring
// at 90% of the marker's widest pulse): what the pointer shows is what the click leaves on the ground
const moveCursors = {};
const moveCursor = (kind) => {
  const k = Math.round(board.getBoundingClientRect().width / W * 10) / 10 || 1;   // screen pixels per world pixel, in steps of a tenth
  return moveCursors[kind + k] ||= (() => {
    const ring = 6 * 0.9 * k, arm = 7 * k, mid = Math.ceil(arm + 2), tint = ORDER_TINT[kind] || "#90caf9";   // the ring a touch inside the marker's widest, so the four arms stick out of it clearly
    const thin = Math.max(1, Math.round(k)), c = mid + (thin % 2) / 2;       // whole pixels wide and laid exactly on them, as the marker's lines are: crisp, not blurred
    return cursor(mid * 2 + 1, `<g fill="none" stroke="${tint}"><ellipse cx="${c}" cy="${c}" rx="${ring}" ry="${ring * SPOT_SQUASH}" stroke-width="${1.2 * k}"/><path d="M${c - arm} ${c}H${c + arm}M${c} ${c - arm * SPOT_SQUASH}V${c + arm * SPOT_SQUASH}" stroke-width="${thin}"/></g>`, mid, mid, "crosshair");
  })();
};
const KILL_CURSOR = cursor(28, '<g transform="translate(2 2) rotate(-45)" stroke="#1a0d0d" stroke-width="1.2" stroke-linejoin="round"><path d="M0 0 3 6V16H-3V6Z" fill="#eceff1"/><path d="M0 2V16" stroke="#90a4ae" stroke-width="0.9"/><rect x="-6" y="16" width="12" height="2.8" rx="1.3" fill="#eceff1"/><rect x="-1.9" y="18.8" width="3.8" height="6.2" fill="#eceff1"/><circle cx="0" cy="26.5" r="2.3" fill="#eceff1"/></g>', 2, 2, "crosshair");
function cursorNow() {
  if (selectedLegend()) return state.hoverCritter ? KILL_CURSOR : moveCursor(selectedLegend().kind);
  return state.rallyFor ? "crosshair" : state.hover !== null ? "pointer" : "default";
}
// What is under the mouse, and the pointer that says so. Worked out again every frame as well as on every move of
// the mouse, because animals walk: the mark and the pointer must change when one wanders out from under a still mouse
let pointer = null;                                              // where the mouse is on the map, or null when it is elsewhere
function refreshPointer() {
  if (!pointer) { state.hover = null; state.hoverCritter = null; return; }   // no mouse on the map (every touch device): nothing to work out
  const legend = selectedLegend();
  const i = legend ? -1 : spotAt(pointer);                       // with a legend selected a click sends them, so build pads do not light up
  state.hover = i >= 0 ? i : null;
  state.hoverCritter = legend ? preyAt(pointer) : null;          // an animal under the mouse is marked as the would-be target
  const cursor = cursorNow();
  if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
}
canvas.addEventListener("mousemove", (ev) => {
  const r = board.getBoundingClientRect();
  pointer = { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  refreshPointer();
});
canvas.addEventListener("mouseleave", () => { pointer = null; refreshPointer(); });

// Sound: browsers need a click or key press before audio may start
for (const evt of ["pointerdown", "keydown"]) window.addEventListener(evt, unlockAudio);
const muteBtn = document.getElementById("mute");
muteBtn.innerHTML = icon(isMuted() ? "volumeOff" : "volume");
const flipMute = () => { muteBtn.innerHTML = icon(toggleMute() ? "volumeOff" : "volume"); };
muteBtn.addEventListener("click", flipMute);
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyM" && !ev.metaKey && !ev.ctrlKey) flipMute(); });
// Keyboard. On the home screen 1 to 6 choose a legend and start; in the game 1 selects the legend (press again to
// deselect, or twice quickly to center on them). One handler for both, so the key that starts the game does not also
// select the legend it has just chosen. Escape deselects everything
window.addEventListener("keydown", (ev) => {
  const legend = state.legends[0];
  if (legendPick.style.display !== "none") {
    const n = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"].indexOf(ev.code);
    if (n >= 0 && !ev.metaKey && !ev.ctrlKey) chooseLegend(["april", "avril", "adrien", "ember", "willow", "meilin"][n], true);
  } else if (ev.key === "1" && !ev.repeat && legend) {
    const now = performance.now(), alive = legend.hp > 0;
    if (now - lastLegendPress <= 350) {                 // pressed twice quickly: keep them selected and bring them, or where they will return, into view
      if (alive && !legend.selected) selectLegend(legend);
      centerOn(alive ? legend : legend.spawn);
      lastLegendPress = -Infinity;
    } else { if (alive) selectLegend(legend); lastLegendPress = now; }
    if (alive) { sfx(legend.selected ? "select" : "click"); closeMenu(); }
  } else if (ev.key === "Escape") {
    deselectLegends();
    state.rallyFor = null;
    closeMenu();
  }
  refreshPointer();
});

document.getElementById("next").addEventListener("click", startWave);
window.addEventListener("keydown", (ev) => { if (ev.code === "KeyN" && !ev.metaKey && !ev.ctrlKey && legendPick.style.display === "none" && !document.getElementById("next").disabled && !state.paused) startWave(); });   // N: next wave

// Restart: home generates a fresh preview; gameplay offers to start this map over as it was begun, or go back to the home screen with it (R).
const confirmBox = document.getElementById("confirm");
const startNewMap = () => startLevel({ level, seed: 1 + Math.floor(Math.random() * 999999), legend: "pick" });
let heldForConfirm = false;
function restartLevel() {
  if (isOverlayVisible("confirm")) { closeConfirm(); return; }        // pressed again: the prompt closes, as the pause button resumes
  if (loadingMap || state.over) return;
  if (legendPick.style.display !== "none") { startNewMap(); return; }
  document.getElementById("confirmLevel").textContent = level;
  setOverlayVisible("confirm", true);
  setOverlayVisible("paused", false);                                  // the restart prompt takes the pause screen's place
  heldForConfirm = !state.paused;                                     // a running round waits while the prompt is open, and goes on if it is cancelled
  if (heldForConfirm) { const next = document.getElementById("next"); state.paused = true; next.dataset.wasDisabled = next.disabled ? "1" : ""; next.disabled = true; }
  pauseBtn.disabled = true;                                           // and pausing waits until it's answered
}
const closeConfirm = () => {
  setOverlayVisible("confirm", false);
  if (heldForConfirm) { const next = document.getElementById("next"); heldForConfirm = false; state.paused = false; next.disabled = next.dataset.wasDisabled === "1"; }
  else if (state.paused) setOverlayVisible("paused", true);
  pauseBtn.disabled = loadingMap || state.over || legendPick.style.display !== "none";
};
document.getElementById("confirmRestart").addEventListener("click", () => { closeConfirm(); startLevel({ level, seed: map.seed, legend: playingAs }); });   // straight back in, same legend or none
document.getElementById("confirmHome").addEventListener("click", () => { closeConfirm(); startLevel({ level, seed: map.seed, legend: "pick" }); });         // this map again, to pick a legend or roll another map
confirmBox.addEventListener("click", (ev) => { if (ev.target === confirmBox) closeConfirm(); });
window.addEventListener("keydown", (ev) => {                        // Esc leaves the restart prompt, or else the pause screen: one screen for each press
  if (ev.key !== "Escape") return;
  if (isOverlayVisible("confirm")) closeConfirm();
  else if (isOverlayVisible("paused") && !document.querySelector("dialog[open]")) setPaused(false);
});
document.getElementById("restart-level").addEventListener("click", restartLevel);
// Any control in the HUD closes an open tower (or monster) menu first: capture, so it runs before the control's own action
document.getElementById("hud").addEventListener("click", (ev) => { if (ev.target.closest("button, a")) closeMenu(); }, true);
window.addEventListener("keydown", (ev) => {
  if (ev.code !== "KeyR" || ev.metaKey || ev.ctrlKey || ev.repeat) return;
  if (isOverlayVisible("confirm")) document.getElementById("confirmRestart").click();   // R again on the prompt is its Restart button: only Esc (or a click outside) backs out
  else restartLevel();
});   // R follows the restart button's home or gameplay action

// Full screen: the round button, or F (hidden where the browser doesn't allow it, e.g. iPhone)
const fsBtn = document.getElementById("fullscreen");
const canFullscreen = !!document.documentElement.requestFullscreen;
const fsOn = () => !!document.fullscreenElement;
async function toggleFullscreen() {
  // On phones that allow it (Android), full screen also locks the view sideways
  const lockLandscape = () => screen.orientation?.lock?.("landscape").catch(() => {});
  try { if (fsOn()) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); lockLandscape(); } catch (e) { /* not allowed here */ }
}
if (!canFullscreen) fsBtn.style.display = "none";
// Touch devices that support it (iPad, Android) go full screen on the first tap, so no button is needed. An iPad keeps
// the button all the same, as the way back in after leaving full screen (iPadOS puts its own close button on the screen).
// Browsers only allow this from a real user gesture, which is why it can't happen on load.
const touchDevice = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
if (touchDevice && canFullscreen) {
  if (!isIPad) fsBtn.style.display = "none";
  const enter = (ev) => {
    if (!fsOn() && !ev.target.closest?.("#fullscreen")) toggleFullscreen();   // a tap on the button itself is left to the button
    window.removeEventListener("touchend", enter); window.removeEventListener("pointerup", enter);
  };
  window.addEventListener("touchend", enter); window.addEventListener("pointerup", enter);
}
fsBtn.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => {
  document.documentElement.classList.toggle("ipad-fullscreen", isIPad && fsOn());   // iPadOS lays its own close button over the top-left corner: the stats step aside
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
document.getElementById("paused").addEventListener("click", () => setPaused(false));   // a tap anywhere on the pause screen resumes, its big play button included
window.addEventListener("keydown", (ev) => { if ((ev.code === "KeyP" || ev.code === "Space") && legendPick.style.display === "none" && !state.over && !pauseBtn.disabled) { ev.preventDefault(); setPaused(!state.paused); } });

window.addEventListener("languagechange", () => {
  legendPick.querySelector("h1").innerHTML = loadingMap
    ? `${icon("hourglass")}<span>${t("Generating map")}</span>`
    : t(mapFailed ? "Map generation failed. Try another level." : "Choose your legend");
  resetLbl.textContent = t(resetArmed ? "Tap again to reset" : "Reset progress");
  showLegendBadge(state.legend?.kind);
  pauseBtn.title = shortcutLabel(state.paused ? "Resume" : "Pause", "P");
  fsBtn.title = shortcutLabel(fsOn() ? "Exit full screen" : "Full screen", "F");
});

// Main loop
// The 30 FPS limit draws every Nth display frame, about 30 FPS, so pacing stays even at any refresh rate.
// Rounding up from a quarter keeps N steady on displays between multiples, such as 75 Hz.
const LIMITED_FRAME_INTERVAL_MS = 1000 / 30;
// With "Pause background animations" on, the world behind the home, pause and end screens holds still. The camera keeps
// moving, and the map is redrawn at once when the view, its resolution, the language or a setting changes; a redraw
// once a second picks up anything else, such as a sharper background arriving from the worker.
const IDLE_REDRAW_MS = 1000;
// A round paused by the player always holds still. The world behind the home and end screens stays alive unless the option above is on.
const isIdle = () => { const home = legendPick.style.display !== "none"; return isPerformanceOption("stillWhenIdle") ? home || state.paused || state.over : !home && state.paused && !state.over; };
// On a phone or tablet, between waves, with no monster on the map, nothing in flight and the camera at rest, about 30 FPS shows the same picture for half the work.
// (Not on a desktop: on a large, fast display the steps between frames show.)
const CAMERA_SETTLE_MS = 400;
let cameraKey = "", cameraMoved = 0;
const isQuiet = (now) => touchFirst && !state.enemies.length && !state.spawnQueue.length && !state.shots.length && !state.bolts.length && now - cameraMoved > CAMERA_SETTLE_MS;
const viewKey = () => `${backgroundResolution()}|${view.k}|${view.panX}|${view.panY}|${window.innerWidth}|${window.innerHeight}`;
let last = performance.now(), lastTick = last, displayInterval = 1000 / 60, skipped = 0, lastIdleDraw = 0, idleView = "", idleDirty = false, drawnView = "";
const redrawWhenIdle = () => { idleDirty = true; };
window.addEventListener("languagechange", redrawWhenIdle);
document.getElementById("settings").addEventListener("change", redrawWhenIdle);
// Pointing, clicking and typing can change what is shown (a hovered pad, an open menu, a range ring), so the held picture is redrawn at once.
for (const type of ["pointermove", "pointerdown", "pointerup", "keydown", "wheel"]) window.addEventListener(type, redrawWhenIdle, { passive: true });
// Settings open from the home screen only, before a round starts, so the wildlife can simply be set up again.
document.getElementById("settings").addEventListener("change", (ev) => { if (ev.target.dataset.performance === "lessAmbientLife" && map.paths.length) initCritters(); });
// Automatic sharpness: when frames keep running long (a large, dense display has many pixels to fill) the canvas steps down a notch. Frames are judged forty at
// a time against the display's own interval (the quickest of the forty, and never chasing past 60 FPS): more than about one frame in eight late is slow.
// It never steps back up in the middle of a round, since every change of sharpness shows as a flicker; each new round tries one notch sharper again.
const SHARP_STEPS = [1, 0.85, 0.72, 0.6], PACE_FRAMES = 40;
let sharpStep = 0, paceTicks = [], paceHold = 0, paceShown = { fps: 0, worst: 0 };
const sharpen = (to) => { sharpStep = to; setSharpness(SHARP_STEPS[to]); paceHold = performance.now() + 700; };
function paceSharpness(now, tick) {
  if (tick > 250 || document.hidden || now < paceHold || now - cameraMoved < 500) { paceTicks.length = 0; return; }   // a pause, a hidden tab, a canvas just resized: not the pace of drawing
  if (paceTicks.push(tick) < PACE_FRAMES) return;
  const mean = paceTicks.reduce((a, b) => a + b, 0) / PACE_FRAMES, sorted = paceTicks.sort((a, b) => a - b), on = Math.max(sorted[2], 1000 / 60);
  paceShown = { fps: 1000 / mean, worst: sorted[PACE_FRAMES - 1] };
  paceTicks = [];
  if ((mean > 25 || mean > on * 1.12) && sharpStep < SHARP_STEPS.length - 1) sharpen(sharpStep + 1);
}
// With ?fps in the address, a small readout: frames a second, the longest frame of the last forty, the canvas's size and its sharpness.
const fpsReadout = new URLSearchParams(location.search).has("fps") ? document.body.appendChild(Object.assign(document.createElement("div"), { style: "position:fixed;left:8px;top:8px;z-index:99;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,0.6);color:#fff;font:12px/1.4 ui-monospace,monospace;pointer-events:none" })) : null;
let fpsShownAt = 0;
function frame(now) {
  const tick = now - lastTick;
  lastTick = now;
  paceSharpness(now, tick);
  if (fpsReadout && now - fpsShownAt > 500) { fpsShownAt = now; const c = document.getElementById("c"); fpsReadout.textContent = `${paceShown.fps.toFixed(0)} fps · worst ${paceShown.worst.toFixed(0)} ms · ${c.width}×${c.height} · sharp ${Math.round(SHARP_STEPS[sharpStep] * 100)}%`; }
  if (tick > 2 && tick < 50) displayInterval += (tick - displayInterval) * 0.1;      // smoothed refresh interval
  // (A frame is never skipped once the view has moved: the board moves on the page at once, and the canvas must follow it in the same frame or bare edges show.)
  if ((isPerformanceOption("limitFps") || isQuiet(now)) && ++skipped < Math.ceil(LIMITED_FRAME_INTERVAL_MS / displayInterval - 0.25) && viewKey() === drawnView) { requestAnimationFrame(frame); return; }
  skipped = 0;
  if (isIdle()) {
    last = now;                                                  // no time passes in the world while it holds still
    if (map.paths.length) {
      updateCamera(now);
      const key = viewKey();
      if (idleDirty || key !== idleView || now - lastIdleDraw >= IDLE_REDRAW_MS) { idleDirty = false; idleView = drawnView = key; lastIdleDraw = now; draw(); }
    }
    requestAnimationFrame(frame);
    return;
  }
  // Long frames advance the game in steps of at most 0.05s, so a slow device keeps real-time speed down to 10 FPS.
  const elapsed = Math.min((now - last) / 1000, 0.1), steps = Math.max(1, Math.ceil(elapsed / 0.05));
  last = now;
  if (map.paths.length) {
    updateCamera(now);
    for (let i = 0; i < steps; i++) update(elapsed / steps);
    syncLegendBadge();
    refreshPointer();                                            // the animals have moved: what is under the mouse may have changed
    draw();
    const key = drawnView = viewKey();
    if (key !== cameraKey) { cameraKey = key; cameraMoved = now; }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for poking at the game from the browser console.
window.game = { state, map, update, draw, spawnEnemy, startWave, createTower, sendLegend };

// Phones held upright: a gentle nudge to turn sideways, where the map fits far better
const rotateHint = document.getElementById("rotate");
function checkOrientation() {
  if (!rotateHint) return;
  const coarse = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
  rotateHint.style.display = coarse && window.innerHeight > window.innerWidth ? "flex" : "none";
}
window.addEventListener("resize", checkOrientation);
checkOrientation();

startLevel({ level, seed: seedParam, legend: "pick" });
