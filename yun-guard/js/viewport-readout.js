import { isIPhone, isIPad, isHomeScreenApp } from "./device.js";
import { t } from "./i18n.js";

// TEMPORARY, to diagnose how iPhones and iPads lay the page out: prints what the browser reports in a box near the top of
// the screen, and where each touch is registered. It appears when the Diagnostics switch at the foot of Settings is
// turned on. Remove this file, its import in main.js and the "Diagnostics" entry in locales/zh-CN.js once the causes are known.
// The height iOS lays fixed layers out in: on a short launch this, not the window's reported height, is what falls short.
function fixedViewportHeight() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none";
  document.documentElement.append(probe);
  const height = Math.round(probe.getBoundingClientRect().height);
  probe.remove();
  return height;
}
const launchSize = `${window.innerWidth}x${window.innerHeight}`;
const px = (value) => Math.round(parseFloat(value));
function showViewportReadout() {
  let box = document.getElementById("viewportReadout");
  if (!box) {
    box = document.createElement("div"); box.id = "viewportReadout";
    box.style.cssText = "position:fixed;left:6px;right:6px;top:108px;z-index:99;padding:6px;font:10px/1.35 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,0.8);white-space:pre-wrap;pointer-events:none";
    document.body.append(box);
  }
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.append(probe);
  const insets = getComputedStyle(probe), root = document.documentElement, body = document.body.getBoundingClientRect(), vv = window.visualViewport;
  const stats = document.querySelector(".hud-left"), matches = (query) => window.matchMedia(query).matches;
  box.textContent = [
    `launch ${launchSize}  now ${window.innerWidth}x${window.innerHeight}  screen ${screen.width}x${screen.height}`,
    `html ${root.clientWidth}x${root.clientHeight}  body ${Math.round(body.width)}x${Math.round(body.height)} top ${Math.round(body.top)}  visual ${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)} top ${Math.round(vv.offsetTop)}` : "none"}`,
    `insets t ${px(insets.paddingTop)} r ${px(insets.paddingRight)} b ${px(insets.paddingBottom)} l ${px(insets.paddingLeft)}  safe-top ${getComputedStyle(root).getPropertyValue("--safe-top").trim() || "unset"}  stats top ${stats ? Math.round(stats.getBoundingClientRect().top) : "none"}`,
    `iPhone ${isIPhone} iPad ${isIPad} homeApp ${isHomeScreenApp} standalone ${navigator.standalone}  touch ${navigator.maxTouchPoints}`,
    `mode ${["standalone", "fullscreen", "minimal-ui", "browser"].filter((mode) => matches(`(display-mode: ${mode})`)).join(",") || "none"}  ${matches("(orientation: landscape)") ? "landscape" : "portrait"}  fs ${!!(document.fullscreenElement || document.webkitFullscreenElement)}  scroll ${window.scrollY}`,
    `class ${root.className || "none"}  screen-height ${root.style.getPropertyValue("--screen-height") || "none"}`,
    `fixed ${fixedViewportHeight()}  relaunched ${sessionStorage.getItem("yunguard.relaunched") || "no"}  dpr ${window.devicePixelRatio}`,
    `last touch ${lastTouch}`,
    "readout 5",
  ].join("\n");
  probe.remove();
}
const refresh = () => { if (document.getElementById("viewportReadout")) showViewportReadout(); };
for (const signal of ["resize", "orientationchange", "fullscreenchange", "webkitfullscreenchange"]) window.addEventListener(signal, () => { refresh(); setTimeout(refresh, 400); });

// Where the last touch was registered, and on what: shows whether touches land where the finger does.
let lastTouch = "none";
window.addEventListener("pointerdown", (ev) => {
  const el = ev.target, owner = el.closest?.("button, a, label, .card") ?? el;
  lastTouch = `${ev.pointerType} x ${Math.round(ev.clientX)} y ${Math.round(ev.clientY)} screenY ${Math.round(ev.screenY)} on ${owner.id || owner.dataset?.legend || owner.className || owner.tagName}`;
  refresh();
}, true);

// On request: a Diagnostics switch at the foot of Settings shows it and hides it.
const section = document.querySelector("#settings .powerSettings");
if (section) {
  const row = document.createElement("label"), name = document.createElement("span"), toggle = document.createElement("input");
  row.className = "settingsToggle"; name.dataset.i18n = "Diagnostics"; name.textContent = t("Diagnostics");
  toggle.type = "checkbox"; toggle.setAttribute("role", "switch");
  toggle.addEventListener("change", () => { if (toggle.checked) showViewportReadout(); else document.getElementById("viewportReadout")?.remove(); });
  row.append(name, toggle); section.append(row);
}
