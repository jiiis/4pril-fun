import { isIPhone, isIPad, isHomeScreenApp } from "./device.js";

// TEMPORARY, to diagnose how iPhones and iPads lay the page out: prints what the browser reports in a box near the top of
// the screen. It appears when the logo in the bottom-left corner is tapped five times quickly (and again to hide it), or
// unasked when an iPhone's home-screen app launches reporting a short height. Remove this file and its import in main.js
// once the causes are known.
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
    navigator.userAgent,
  ].join("\n");
  probe.remove();
}
const refresh = () => { if (document.getElementById("viewportReadout")) showViewportReadout(); };
for (const signal of ["resize", "orientationchange", "fullscreenchange", "webkitfullscreenchange"]) window.addEventListener(signal, () => { refresh(); setTimeout(refresh, 400); });

// Unasked: an iPhone home-screen app that launched short of the full screen height.
const launchedShort = () => isIPhone && isHomeScreenApp && Math.max(screen.width, screen.height) - Math.max(window.innerWidth, window.innerHeight) >= 20;
for (const delay of [0, 600, 2000]) setTimeout(() => { if (launchedShort()) showViewportReadout(); else refresh(); }, delay);

// On request: five quick taps on the logo show it, and five more hide it.
let taps = [];
document.querySelector(".hud-logo")?.addEventListener("pointerup", () => {
  const now = performance.now();
  taps = [...taps.filter((at) => now - at < 2000), now];
  if (taps.length < 5) return;
  taps = [];
  const box = document.getElementById("viewportReadout");
  if (box) box.remove(); else showViewportReadout();
});
