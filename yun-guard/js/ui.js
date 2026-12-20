import { state } from "./state.js";
import { TOWERS, W, H, WORLD_BASE, SPOT_RADIUS, flightHeight } from "./config.js";
import { MAX_LEVEL, saveLevel, saveCarry } from "./levels.js";
import { map } from "./map.js";
import { upgradeCost, sellValue, canUpgrade, canSpecialise, abilityCost, createTower, skillCost, specialize, trainSkill, archerHeight, mageHeight, teslaHeight, ballistaHeight, visLevel, towerSize } from "./towers.js";
import { towerInspector, buildInspector, enemyInspector } from "./inspector.js";
import { radialMenu, placeRadial } from "./radial.js";
import { SPECIALIZATIONS } from "./specializations.js";
import { ABILITIES } from "./config.js";
import { icon, applyIcons } from "./icons.js";
import { clamp } from "./util.js";
import { sfx } from "./audio.js";
import { addBuildDust, addRuin } from "./combat.js";
import { t, language, translateMarkup } from "./i18n.js";
import { shortcutLabel } from "./input-hints.js";
import { isOverlayVisible, setOverlayVisible } from "./overlays.js";
import { depthScale } from "./render/scenery.js";
import { isWeatherEnabled, setWeatherEnabled } from "./weather.js";
import { isPerformanceOption, setPerformanceOption } from "./power.js";

const $ = (id) => document.getElementById(id);
const MENU_STYLE_KEY = "yunguard.menuStyle";
let menuStyle = "floating";
let floatingAnchor = null;
let radialPage = "main", radialPreview = null;

function initSettings() {
  const dialog = $("settings"), toggle = $("settings-toggle");
  for (const input of dialog.querySelectorAll("input[data-weather]")) {
    input.checked = isWeatherEnabled(input.dataset.weather);
    input.addEventListener("change", () => setWeatherEnabled(input.dataset.weather, input.checked));
  }
  const applyBlur = () => document.body.classList.toggle("no-blur", isPerformanceOption("noBlur"));   // styled in CSS
  // "All options" switches every battery saver option at once: on when all are on, half-way when only some are.
  const performanceInputs = [...dialog.querySelectorAll("input[data-performance]")], performanceAll = $("performanceAll");
  const showPerformanceAll = () => {
    const on = performanceInputs.filter((input) => input.checked).length;
    performanceAll.checked = on === performanceInputs.length;
    performanceAll.indeterminate = on > 0 && on < performanceInputs.length;
  };
  performanceAll.addEventListener("change", () => {
    const on = performanceAll.checked;
    for (const input of performanceInputs) {
      if (input.checked === on) continue;
      input.checked = on;
      input.dispatchEvent(new Event("change", { bubbles: true }));   // each option applies itself as if tapped
    }
  });
  for (const input of performanceInputs) {
    input.checked = isPerformanceOption(input.dataset.performance);
    input.addEventListener("change", () => { setPerformanceOption(input.dataset.performance, input.checked); applyBlur(); showPerformanceAll(); });
  }
  applyBlur(); showPerformanceAll();
  const toggleSettings = () => {
    if (!document.body.classList.contains("home")) return;
    const visible = !isOverlayVisible("settings");
    setOverlayVisible("settings", visible);
    toggle.setAttribute("aria-expanded", String(visible));
  };
  const onShortcut = (ev) => {
    if (ev.code !== "KeyS" || ev.repeat || ev.isComposing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    if (!document.body.classList.contains("home")) return;
    ev.preventDefault();
    toggleSettings();
  };
  toggle.addEventListener("click", toggleSettings);
  window.addEventListener("keydown", onShortcut);
  $("settings-close").addEventListener("click", () => setOverlayVisible("settings", false));
  dialog.addEventListener("click", (ev) => { if (ev.target === dialog) setOverlayVisible("settings", false); });
  dialog.addEventListener("keydown", (ev) => {
    onShortcut(ev);
    ev.stopPropagation(); // keep game shortcuts behind the modal
  });
  dialog.addEventListener("close", () => toggle.setAttribute("aria-expanded", "false"));
}

function initMenuStyle() {
  try {
    const saved = localStorage.getItem(MENU_STYLE_KEY);
    if (["inspector", "floating", "radial"].includes(saved)) menuStyle = saved;
  } catch (e) { /* private mode: use the default */ }
  const buttons = document.querySelectorAll("button[data-menu-style]");
  const apply = () => {
    floatingAnchor = null;
    $("menu").classList.toggle("floating", menuStyle === "floating");
    $("menu").classList.remove("radial");
    for (const button of buttons) button.setAttribute("aria-pressed", button.dataset.menuStyle === menuStyle);
    radialPage = "main"; radialPreview = null;
    if (state.selected !== null) openMenu(state.selected);
    else placeMenu();
  };
  for (const button of buttons) button.addEventListener("click", () => {
    menuStyle = button.dataset.menuStyle;
    try { localStorage.setItem(MENU_STYLE_KEY, menuStyle); } catch (e) { /* keep the choice for this session */ }
    apply();
  });
  apply();
}

export function refreshHud() {
  $("gold").textContent = state.gold;
  $("lives").textContent = state.lives;
  $("wave").textContent = state.wave;
  refreshMenu();
}

// Keep an open menu in sync with the gold you have: options unlock as soon as you can afford them.
function refreshMenu() {
  if (state.selected === null) return;
  for (const b of $("menu").querySelectorAll("button[data-cost]")) {
    const unaffordable = state.gold < Number(b.dataset.cost);
    if (b.dataset.preview) b.classList.toggle("unaffordable", unaffordable);
    else b.disabled = unaffordable;
  }
}

// The big round button: ▶ before the first wave, ⏩ with a countdown badge between waves (press early for
// bonus gold), crossed swords while a wave is on, an hourglass when the game is over.
let waveBtnKey = "";
let waveMode = "start", waveSeconds;
export function setWaveButton(mode, seconds) {
  waveMode = mode; waveSeconds = seconds;
  const key = `${language}|${mode}|${seconds === undefined ? "" : Math.ceil(Math.max(seconds, 0))}|${state.paused}`;
  if (key === waveBtnKey) return;                               // called every frame: only touch the DOM on a change
  waveBtnKey = key;
  const b = $("next"), face = b.querySelector(".face"), badge = $("nextBadge");
  b.classList.toggle("ready", mode === "ready" || mode === "start");
  b.disabled = mode === "busy" || mode === "over" || state.paused;
  b.title = mode === "start" || mode === "ready"
    ? shortcutLabel(mode === "start" ? "Start the first wave" : "Call the next wave now for bonus gold", "N")
    : t(mode === "busy" ? "Wave in progress" : "Game over");
  face.innerHTML = icon(mode === "start" ? "swords" : mode === "ready" ? "forward" : mode === "busy" ? "hourglass" : "x");
  const showCount = mode === "ready" && seconds !== undefined && seconds <= 10;              // the number only appears for the last 10 seconds
  badge.classList.toggle("on", showCount);
  if (showCount) badge.textContent = Math.ceil(Math.max(seconds, 0));
}

export function endGame(won) {
  state.over = true;
  document.body.classList.add("over");                              // the end screen keeps only the sound and full-screen buttons (see the CSS)
  state.paused = false;
  setOverlayVisible("paused", false);
  $("pause").disabled = true;
  setWaveButton("over");
  const L = state.level, last = L >= MAX_LEVEL;
  const carry = won && !last ? saveCarry(L + 1, state.gold, state.lives) : null;   // 75% of the gold left + 10 per villager, capped, travels on
  $("overlayTitle").textContent = won ? (last ? t("Kingdom saved!") : t("Level {level} complete!", { level: L })) : t("Game Over");
  $("overlayText").textContent = won
    ? (last ? t("You held every one of the {levels} levels. Legendary!", { levels: MAX_LEVEL }) : t("{gold} gold carries over to level {level}", { gold: carry.gold, level: L + 1 }))
    : t("Defeated on wave {wave} of level {level}", { wave: state.wave, level: L });
  setOverlayVisible("overlay", true);
  sfx(won ? "victory" : "gameOver");
  // Won: the next level is unlocked and starts by itself in a few seconds (or at a click). Lost: try this level again.
  const btn = $("restart"), alt = $("changeLegend"), label = $("restartLabel"), next = won && !last;
  btn.classList.toggle("next", next);
  $("restartIcon").innerHTML = icon(next ? "play" : "restart");
  if (won && !last) {
    saveLevel(L + 1);
    const legend = state.legend ? state.legend.kind : "none";
    let left = 8;
    const go = () => startLevel({ level: L + 1, legend });               // straight in, same legend
    const tick = () => { label.textContent = t("Next level  ·  {seconds}s", { seconds: left }); if (left-- <= 0) go(); else endTimer = setTimeout(tick, 1000); };
    tick();
    btn.onclick = go;
    alt.hidden = false;
    alt.onclick = () => { clearTimeout(endTimer); startLevel({ level: L + 1, legend: "pick" }); };   // pick a legend first
  } else {
    alt.hidden = true;
    label.textContent = t(won ? "Play again from level 1" : "Try again");
    btn.onclick = () => startLevel(won ? { level: 1, legend: "pick" } : { level: L, seed: map.seed, legend: state.legend ? state.legend.kind : "none" });
  }
}
let endTimer = null;

// ---------- Tower / monster inspector ----------
function collapseFloatingItems(menu) {
  for (const button of menu.querySelectorAll(".build-card, .specialization, .skill")) {
    const item = document.createElement("div"), row = document.createElement("div");
    const content = document.createElement("div"), expand = document.createElement("button");
    const inner = document.createElement("div"), description = document.createElement("div");
    const key = button.dataset.type || button.dataset.specialization || button.dataset.ability || button.dataset.skill;
    item.className = "purchase-disclosure";
    row.className = "purchase-disclosure-row";
    content.className = "purchase-disclosure-content";
    content.id = `purchase-description-${button.dataset.action}-${key}`;
    content.inert = true;
    content.setAttribute("aria-hidden", "true");
    inner.className = "purchase-disclosure-inner";
    description.className = "purchase-disclosure-description";
    const cost = button.querySelector(".purchase-price")?.cloneNode(true);
    for (const child of [...button.children]) {
      if (!child.matches(".build-card-top, .nm, .build-attack, .skill-heading")) description.append(child);
    }
    if (cost && !button.querySelector(".purchase-price")) button.append(cost);
    button.classList.add("disclosure-purchase");
    expand.type = "button";
    expand.className = "purchase-disclosure-toggle";
    expand.setAttribute("aria-label", t("Details"));
    expand.setAttribute("aria-controls", content.id);
    expand.setAttribute("aria-expanded", "false");
    expand.innerHTML = icon("chevronRight");
    expand.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const open = item.classList.toggle("expanded");
      content.inert = !open;
      content.setAttribute("aria-hidden", String(!open));
      expand.setAttribute("aria-expanded", String(open));
      placeMenu();
    });
    content.addEventListener("transitionend", (ev) => {
      if (ev.target === content && ev.propertyName === "grid-template-rows") placeMenu();
    });
    button.replaceWith(item);
    row.append(button, expand);
    inner.append(description);
    content.append(inner);
    item.append(row, content);
  }
}

function showInspector(html, label, preserveScroll = false) {
  const menu = $("menu"), scroll = preserveScroll ? menu.querySelector(".inspector-content")?.scrollTop || 0 : 0;
  const outerScroll = preserveScroll ? menu.scrollTop : 0;
  menu.innerHTML = translateMarkup(html);
  if (menuStyle === "floating") collapseFloatingItems(menu);
  menu.classList.remove("radial");
  menu.setAttribute("role", "region");
  menu.setAttribute("aria-label", t(label));
  menu.style.display = "flex";
  menu.querySelector(".inspector-content").scrollTop = scroll;
  menu.scrollTop = outerScroll;
  placeMenu();
}

export function openMenu(spotIndex) {
  const sameSpot = state.selected === spotIndex && !state.inspectedEnemy;
  if (!sameSpot) { radialPage = "main"; radialPreview = null; }
  state.inspectedEnemy = null;
  state.selected = spotIndex;
  const tower = state.towers.find((t) => t.spot === spotIndex);
  const tab = tower && sameSpot ? $("menu").dataset.tab || undefined : undefined;
  if (menuStyle === "radial") {
    const menu = $("menu");
    menu.innerHTML = translateMarkup(radialMenu(tower, radialPage, radialPreview));
    menu.classList.remove("floating");
    menu.classList.add("radial");
    menu.setAttribute("role", "region");
    menu.setAttribute("aria-label", tower ? t("{name} actions", { name: tower.def.name }) : t("Build actions"));
    menu.style.display = "block";
    menu.scrollTop = 0;
    placeMenu();
  } else showInspector(tower ? towerInspector(tower, tab) : buildInspector(), tower ? "Tower inspector" : "Build a tower", sameSpot);
  $("menu").dataset.tab = $("menu").querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab || "";
  state.preview = null;
}

// Monster defenses remain a snapshot; the inspector does not update the DOM every frame.
export function openEnemyInfo(enemy) {
  closeMenu();
  state.inspectedEnemy = { x: enemy.x, y: enemy.y, def: enemy.def, type: enemy.type, armorRend: enemy.armorRend ? { ...enemy.armorRend } : null };
  showInspector(enemyInspector(enemy), "Monster inspector");
}

// Dock beside the battlefield, or below it on a portrait phone. Leave the HUD controls accessible.
export function placeMenu() {
  const menu = $("menu");
  if (menu.style.display === "none") return;
  const origin = document.body.getBoundingClientRect(), vh = pageH();
  const top = Math.ceil($("hud").querySelector(".hud-left").getBoundingClientRect().bottom - origin.top) + 12;
  const bottom = Math.ceil(vh - ($("hud").querySelector(".hud-right").getBoundingClientRect().top - origin.top)) + 12;
  menu.style.setProperty("--inspector-top", `${Math.max(12, top)}px`);
  menu.style.setProperty("--inspector-bottom", `${Math.max(12, bottom)}px`);
  if (menu.classList.contains("radial")) {
    const point = map.spots[state.selected];
    if (!point) return;
    placeRadial(menu, { point, board: $("wrap").getBoundingClientRect(), origin, width: pageW(), height: vh, top, bottom });
    return;
  }
  if (menuStyle === "floating") {
    const point = state.inspectedEnemy || map.spots[state.selected];
    if (!point) return;
    const r = $("wrap").getBoundingClientRect(), k = r.width / W;
    const sx = r.left - origin.left + point.x * k, sy = r.top - origin.top + point.y * k;
    const minTop = Math.max(12, top), maxBottom = vh - Math.max(12, bottom);
    const artScale = depthScale(point.y) * k;
    const tower = state.inspectedEnemy ? null : state.towers.find((t) => t.spot === state.selected);
    const bottomExtent = state.inspectedEnemy ? 14 : tower ? 14 : SPOT_RADIUS * 0.62;
    const towerBottom = sy + bottomExtent * artScale + 24;
    const halfWidth = state.inspectedEnemy ? 24 : tower ? 32 : SPOT_RADIUS;
    const width = menu.offsetWidth, sideGap = halfWidth * artScale + 24;
    const lv = tower ? visLevel(tower) : 1;
    const topExtent = state.inspectedEnemy ? point.def.size + flightHeight(point)
      : !tower ? SPOT_RADIUS * 0.62
      : tower.def === TOWERS.archer ? archerHeight(lv) + (tower.specialization ? 48 : 30)
      : tower.def === TOWERS.mage ? mageHeight(lv) + 44
      : tower.def === TOWERS.tesla ? teslaHeight(lv) + 26
      : tower.def === TOWERS.ballista ? ballistaHeight(lv) + 20 : 60;
    const towerTop = sy - topExtent * artScale - 24;
    const budget = Math.max(0, Math.min(540, maxBottom - minTop));
    menu.style.setProperty("--floating-height", `${budget}px`);
    const height = menu.offsetHeight;
    // Reserve the header, footer and useful scrolling space, rather than leaving only the heading visible.
    const minimum = Math.min(height, menu.querySelector(".inspector-header").offsetHeight
      + menu.querySelector(".inspector-actions").offsetHeight + 144);
    const room = {
      below: Math.max(0, maxBottom - Math.max(minTop, towerBottom)),
      above: Math.max(0, Math.min(maxBottom, towerTop) - minTop),
      left: sx - sideGap - width >= 12 ? budget : 0,
      right: sx + sideGap + width <= pageW() - 12 ? budget : 0,
      docked: budget,
    };
    let side = floatingAnchor?.point === point ? floatingAnchor.side : null;
    // Keep a usable anchor through upgrades/expansion. Reconsider it when panning or resizing leaves too little room.
    if (!side || room[side] < minimum || side === "docked") {
      const sides = sx < pageW() / 2 ? ["right", "left"] : ["left", "right"];
      const order = pageW() >= 720 ? [...sides, "below", "above"] : ["below", ...sides, "above"];
      side = order.find((candidate) => room[candidate] >= minimum) || "docked";
    }
    const beside = side === "left" || side === "right";
    const limit = Math.min(budget, room[side]);
    menu.style.setProperty("--floating-height", `${limit}px`);
    const shownHeight = menu.offsetHeight;
    const sideY = floatingAnchor?.point === point && floatingAnchor.side === side
      ? sy + floatingAnchor.offsetY * k : sy - shownHeight / 2;
    const edge = side === "above" ? Math.min(maxBottom, towerTop) - shownHeight
      : side === "below" ? Math.max(minTop, towerBottom)
      : side === "docked" ? maxBottom - shownHeight
      : clamp(sideY, minTop, Math.max(minTop, maxBottom - shownHeight));
    floatingAnchor = { point, side, offsetY: (edge - sy) / k };
    const x = beside ? (side === "left" ? sx - sideGap - width : sx + sideGap) : sx - width / 2;
    menu.style.setProperty("--floating-left", `${clamp(x, 12, pageW() - width - 12)}px`);
    menu.style.setProperty("--floating-top", `${edge}px`);
  }
}

export function closeMenu() {
  floatingAnchor = null;
  radialPage = "main"; radialPreview = null;
  state.selected = null;
  state.inspectedEnemy = null;
  state.preview = null;
  state.previewUpgrade = false;
  $("menu").style.display = "none";
}

function handleMenuClick(ev) {
  const btn = ev.target.closest("button");
  if (!btn || btn.disabled) return;
  const spot = state.selected;
  const tower = state.towers.find((t) => t.spot === spot);
  const action = btn.dataset.action;

  if (action === "close") { closeMenu(); return; }
  if (action === "details") { radialPreview = radialPreview === "tower" ? null : "tower"; openMenu(spot); return; }
  if (action === "radial-page") { radialPage = btn.dataset.page; radialPreview = null; openMenu(spot); return; }
  if (action === "radial-preview") { radialPreview = btn.dataset.preview; openMenu(spot); return; }
  if (action === "radial-dismiss") { radialPreview = null; openMenu(spot); return; }
  if (action === "radial-back") { radialPage = "main"; radialPreview = null; openMenu(spot); return; }
  if (action === "tab") {
    const tab = btn.dataset.tab, menu = $("menu");
    menu.dataset.tab = tab;
    for (const b of menu.querySelectorAll('[role="tab"]')) b.setAttribute("aria-selected", b.dataset.tab === tab);
    for (const panel of menu.querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== tab;
    menu.querySelector(".inspector-content").scrollTop = 0;
    menu.scrollTop = 0;
    return;
  }
  if (action === "build") {
    const def = TOWERS[btn.dataset.type];
    if (view.mobile && state.preview !== btn.dataset.type) {        // phones have no hover: the first tap shows the ghost, the second builds
      state.preview = btn.dataset.type;
      for (const t of $("menu").querySelectorAll(".tile")) t.classList.toggle("armed", t === btn);
      $("menu").querySelector(".hint").textContent = t($("menu").classList.contains("radial") ? "Tap again" : "Tap again to build");
      return;
    }
    if (state.gold >= def.cost) {
      state.gold -= def.cost;
      const built = createTower(spot, btn.dataset.type);
      state.towers.push(built); addBuildDust(built, true);
      sfx("build");
      openMenu(spot);
    }
  } else if (action === "upgrade" && tower && canUpgrade(tower)) {
    const c = upgradeCost(tower);
    if (state.gold >= c) { state.gold -= c; tower.spent += c; tower.level++; addBuildDust(tower); if (canSpecialise(tower)) $("menu").dataset.tab = "upgrades"; sfx("rebuild"); }
    openMenu(spot);
  } else if (action === "specialize" && tower && canSpecialise(tower)) {
    const key = btn.dataset.specialization, spec = SPECIALIZATIONS[tower.type]?.[key];
    if (spec && state.gold >= spec.cost && specialize(tower, key)) { state.gold -= spec.cost; addBuildDust(tower); $("menu").dataset.tab = "upgrades"; radialPage = "skills"; radialPreview = null; sfx("rebuild"); }
    openMenu(spot);
  } else if (action === "skill" && tower) {
    const cost = skillCost(tower, btn.dataset.skill);
    if (cost !== null && state.gold >= cost && trainSkill(tower, btn.dataset.skill)) { state.gold -= cost; sfx("upgrade"); }
    openMenu(spot);
  } else if (action === "ability" && tower && canSpecialise(tower) && ABILITIES[tower.type]?.[btn.dataset.ability]) {
    const c = abilityCost(tower);
    if (state.gold >= c) { state.gold -= c; tower.spent += c; tower.level++; tower.ability = btn.dataset.ability; addBuildDust(tower); radialPage = "main"; radialPreview = "tower"; sfx("rebuild"); }
    openMenu(spot);
  } else if (action === "rally" && tower) {
    state.rallyFor = tower;                       // the next click on the map places the flag
    document.getElementById("c").style.cursor = "crosshair";
    sfx("click");
    closeMenu();
  } else if (action === "sell" && tower) {
    const refund = sellValue(tower);
    state.gold += refund;
    state.towers = state.towers.filter((t) => t !== tower);
    addRuin(tower, refund, towerSize(tower).height * depthScale(tower.y));
    sfx("sell");
    closeMenu();
  } else {
    sfx("click");
    closeMenu();
  }
  refreshHud();
}

// Fit the board to the window's height; dragging reaches anything outside the viewport (see touch.js).
export const view = { k: 1, fit: 1, panX: 0, panY: 0, mobile: false };
let cameraMove = null;
const CAMERA_FOCUS_MS = 240;
export const viewport = { left: 0, top: 0, right: W, bottom: H };
// Zoom is screen pixels per world pixel, so its limits mean the same on-screen size of things on every map, whatever
// the size of its world: MIN_ZOOM is the smallest things may be drawn (a short screen then pans up and down), and the
// most one can zoom in is worked out against the base world, not the one loaded (see zoomTo).
const MAX_ZOOM = 2.2, MIN_ZOOM = 0.6, ZOOM_IN = 1.7, SHORT_ZOOM = 1.08, MOST_ZOOM = 2.5;   // the fitted view stays between MIN_ZOOM and MAX_ZOOM; zooming in stops at ZOOM_IN times the fitted base world, never below SHORT_ZOOM nor above MOST_ZOOM
const hudH = () => 0;                                           // the HUD floats over the board, so the whole window is for the map
// The page (html/body) is sized to the dynamic viewport; measure it rather than window.innerHeight, which
// phones report late and inconsistently while their toolbars slide
export const pageW = () => document.body.clientWidth || window.innerWidth;
export const pageH = () => document.body.clientHeight || window.innerHeight;
export const hasPageOverflow = () => pageW() > document.documentElement.clientWidth;
export function fitToWindow() {
  cameraMove = null;
  view.mobile = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
  document.documentElement.style.setProperty("--hud", `${hudH()}px`);
  // The board is scaled to the window's height (within the zoom limits); the width
  // follows proportionally, so a wide screen gets quiet borders at the sides and a narrow one pans sideways.
  view.k = view.fit = clamp((pageH() - hudH()) / H, MIN_ZOOM, MAX_ZOOM);
  applyView();
}
// ZOOM_IN times how the base world would fit this screen: a taller screen zooms in further, a short one (a phone on its side) to SHORT_ZOOM; never below the fitted view
const mostZoom = () => Math.max(view.fit, clamp(ZOOM_IN * (pageH() - hudH()) / WORLD_BASE[1], SHORT_ZOOM, MOST_ZOOM));
// How far the view is zoomed in: 0 at the fitted view, 1 at the closest it goes
export const zoomShare = () => { const most = mostZoom(); return most > view.fit ? clamp((view.k - view.fit) / (most - view.fit), 0, 1) : 0; };
// Zoom so the board point under the screen position (sx, sy) stays put: pinch on a phone, ctrl+wheel on a trackpad
export function zoomTo(k, sx, sy) {
  cameraMove = null;
  const origin = document.body.getBoundingClientRect();
  sx -= origin.left; sy -= origin.top;                          // pointer coordinates stay correct when the wider page is scrolled
  const most = mostZoom();
  k = clamp(k, view.fit, most);                                        // never shrink below the fitted view
  const cx = pageW() / 2, cy = (pageH() - hudH()) / 2;
  const ux = (sx - cx - view.panX) / view.k, uy = (sy - cy - view.panY) / view.k;   // board offset (from its centre) under the finger
  view.panX = sx - cx - ux * k; view.panY = sy - cy - uy * k; view.k = k;
  applyView();
}
export const canPan = () => W * view.k > pageW() + 1 || H * view.k > pageH() - hudH() + 1;
export function panBy(dx, dy) { cameraMove = null; view.panX += dx; view.panY += dy; applyView(); }
export function centerOn(point) {
  const maxX = Math.max(0, (W * view.k - pageW()) / 2), maxY = Math.max(0, (H * view.k - pageH() + hudH()) / 2);
  const x = clamp((W / 2 - point.x) * view.k, -maxX, maxX);
  const y = clamp((H / 2 - point.y) * view.k, -maxY, maxY);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cameraMove = null;
    view.panX = x; view.panY = y;
    applyView();
    return;
  }
  cameraMove = { start: performance.now(), fromX: view.panX, fromY: view.panY, x, y };
}
export function updateCamera(now) {
  if (!cameraMove) return;
  const progress = clamp((now - cameraMove.start) / CAMERA_FOCUS_MS, 0, 1);
  const eased = 1 - (1 - progress) ** 3;
  view.panX = cameraMove.fromX + (cameraMove.x - cameraMove.fromX) * eased;
  view.panY = cameraMove.fromY + (cameraMove.y - cameraMove.fromY) * eased;
  applyView();
  if (progress === 1) cameraMove = null;
}
function applyView() {
  const width = pageW(), height = pageH() - hudH();
  const maxX = Math.max(0, (W * view.k - width) / 2), maxY = Math.max(0, (H * view.k - height) / 2);   // never pan past the board's edge
  view.panX = clamp(view.panX, -maxX, maxX); view.panY = clamp(view.panY, -maxY, maxY);
  viewport.left = W / 2 - (width / 2 + view.panX) / view.k;
  viewport.top = H / 2 - (height / 2 + view.panY) / view.k;
  viewport.right = viewport.left + width / view.k;
  viewport.bottom = viewport.top + height / view.k;
  $("wrap").style.width = `${W}px`; $("wrap").style.height = `${H}px`;   // the board's own size: the canvas inside it covers only the part in view (see fitResolution)
  $("wrap").style.transform = `translate(calc(-50% + ${view.panX}px), calc(-50% + ${view.panY}px)) scale(${view.k})`;
  placeMenu();                                                  // keep the dock clear of the HUD as the viewport changes
}

// A fresh level in the same page (no reload, so full screen survives): clear the end screen, reset the HUD
export function resetUiForLevel() {
  cameraMove = null;
  clearTimeout(endTimer);
  waveBtnKey = "";
  setOverlayVisible("overlay", false);
  setOverlayVisible("paused", false);
  closeMenu();
  applyView();
  setWaveButton("start");
  $("totalWaves").textContent = state.totalWaves;
  $("lvl").textContent = state.level;
  $("seed").textContent = map.seed;
  $("seedLink").href = `#${map.seed}`;
  refreshHud();
}
const startLevel = (detail) => window.dispatchEvent(new CustomEvent("startLevel", { detail }));   // handled in main.js

export function initUi() {
  window.addEventListener("languagechange", () => {
    const disabled = $("next").disabled;
    setWaveButton(waveMode, waveSeconds);
    $("next").disabled = disabled;
    if (state.selected !== null) openMenu(state.selected);
    else if (state.inspectedEnemy) showInspector(enemyInspector(state.inspectedEnemy), "Monster inspector");
  });
  $("totalWaves").textContent = state.totalWaves;
  $("lvl").textContent = state.level;
  applyIcons();
  initSettings();
  initMenuStyle();
  setWaveButton("start");
  $("menu").addEventListener("click", handleMenuClick);
  $("menu").addEventListener("keydown", (ev) => {
    if (ev.target.getAttribute("role") !== "tab") return;
    const tabs = [...$("menu").querySelectorAll('[role="tab"]')], i = tabs.indexOf(ev.target);
    const next = ev.key === "ArrowRight" ? (i + 1) % tabs.length : ev.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length : ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : null;
    if (next !== null) { ev.preventDefault(); tabs[next].focus(); tabs[next].click(); }
  });
  // Hovering a tower option shows a ghost of it on the spot, with its range
  $("menu").addEventListener("mouseover", (ev) => { const b = ev.target.closest(".tile[data-action=build]"); if (b) state.preview = b.dataset.type; });
  $("menu").addEventListener("mouseleave", () => { if (!view.mobile) state.preview = null; state.previewUpgrade = false; });
  // Hovering Upgrade (or a level-4 ability) shows the range the tower would have afterwards
  $("menu").addEventListener("mouseover", (ev) => { state.previewUpgrade = !!ev.target.closest("[data-action=upgrade], .tile[data-action=ability]"); });
  $("menu").addEventListener("mouseover", (ev) => {                 // hovering a tile shows what that tower does
    const tile = ev.target.closest(".tile"), hint = $("menu").querySelector(".hint");
    if (tile && hint && !$("menu").classList.contains("radial")) hint.textContent = tile.dataset.desc;
  });
  $("seed").textContent = map.seed;
  // Clicking the map number puts #seed in the address bar and copies the link, so the map can be shared
  $("seedLink").href = `#${map.seed}`;
  $("seedLink").addEventListener("click", () => {
    const url = `${location.origin}${location.pathname}#${map.seed}`;
    navigator.clipboard?.writeText(url).catch(() => {});
  });
  window.addEventListener("resize", fitToWindow);
  // Phones report their final viewport late and sometimes without a resize event (iOS toolbars settling after load,
  // rotation, returning from the background): re-fit on every signal we can get, and once more shortly after load
  let lastW = pageW(), lastH = pageH();
  const refit = () => { if (pageW() !== lastW || pageH() !== lastH) { lastW = pageW(); lastH = pageH(); fitToWindow(); } };   // only when the size really changed, so a player's zoom isn't reset for nothing
  if (window.ResizeObserver) new ResizeObserver(refit).observe(document.body);   // the body follows the dynamic viewport; the board follows the body
  window.visualViewport?.addEventListener("resize", refit);
  // iOS slides the whole page up to keep a focused field above its keyboard, and can leave it there once the keyboard
  // is gone: the controls are drawn in place but answer taps a little above themselves. Put the page back every time
  const settle = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); };
  window.visualViewport?.addEventListener("resize", settle);
  window.visualViewport?.addEventListener("scroll", settle);
  window.addEventListener("scroll", settle);
  document.addEventListener("focusout", () => { settle(); setTimeout(settle, 300); });   // again once the keyboard has finished sliding away
  window.addEventListener("orientationchange", () => { refit(); setTimeout(refit, 300); });
  window.addEventListener("pageshow", refit);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refit(); });
  for (const t of [100, 400, 1000, 2000]) setTimeout(refit, t);
  fitToWindow();
  refreshHud();
}
