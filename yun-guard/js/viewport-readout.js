import { isIPhone, isIPad, isHomeScreenApp } from "./device.js";
import { t } from "./i18n.js";

// TEMPORARY, to diagnose how iPhones and iPads lay the page out: prints what the browser reports in a box near the top of
// the screen. It appears when the Diagnostics switch at the foot of Settings is turned on, or unasked when an iPhone's
// home-screen app launches reporting a short height. Remove this file, its import in main.js and the "Diagnostics"
// entry in locales/zh-CN.js once the causes are known.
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
    `readout 3  ${navigator.userAgent}`,
  ].join("\n");
  probe.remove();
}
const refresh = () => { if (document.getElementById("viewportReadout")) showViewportReadout(); };
for (const signal of ["resize", "orientationchange", "fullscreenchange", "webkitfullscreenchange"]) window.addEventListener(signal, () => { refresh(); setTimeout(refresh, 400); });

// Unasked: an iPhone home-screen app that launched short of the full screen height.
const launchedShort = () => isIPhone && isHomeScreenApp && Math.max(screen.width, screen.height) - Math.max(window.innerWidth, window.innerHeight) >= 20;
for (const delay of [0, 600, 2000]) setTimeout(() => { if (launchedShort()) showViewportReadout(); else refresh(); }, delay);

// On request: a Diagnostics switch at the foot of Settings shows it and hides it.
const section = document.querySelector("#settings .powerSettings");
if (section) {
  const row = document.createElement("label"), name = document.createElement("span"), toggle = document.createElement("input");
  row.className = "settingsToggle"; name.dataset.i18n = "Diagnostics"; name.textContent = t("Diagnostics");
  toggle.type = "checkbox"; toggle.setAttribute("role", "switch");
  toggle.addEventListener("change", () => { if (toggle.checked) showViewportReadout(); else document.getElementById("viewportReadout")?.remove(); });
  row.append(name, toggle); section.append(row);
}
