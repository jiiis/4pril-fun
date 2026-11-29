import { isIPhone, isHomeScreenApp } from "./device.js";

// TEMPORARY, to diagnose the strip at the bottom of the iPhone home-screen app: when the app launches reporting a short
// height, print what the browser reports at the top of the screen. Remove this file and its import in main.js once the cause is known.
const launchSize = `${window.innerWidth}x${window.innerHeight}`;
function showViewportReadout() {
  if (!isIPhone || !isHomeScreenApp) return;
  if (Math.max(screen.width, screen.height) - Math.max(window.innerWidth, window.innerHeight) < 20 && !document.getElementById("viewportReadout")) return;   // launched full height: nothing to report
  let box = document.getElementById("viewportReadout");
  if (!box) {
    box = document.createElement("div"); box.id = "viewportReadout";
    box.style.cssText = "position:fixed;left:6px;right:6px;top:108px;z-index:99;padding:6px;font:10px/1.35 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,0.75);white-space:pre-wrap;pointer-events:none";
    document.body.append(box);
  }
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom) 0";
  document.body.append(probe);
  const insets = getComputedStyle(probe), root = document.documentElement, body = document.body.getBoundingClientRect(), vv = window.visualViewport;
  box.textContent = [
    `launch ${launchSize}  now ${window.innerWidth}x${window.innerHeight}  screen ${screen.width}x${screen.height}`,
    `html ${root.clientWidth}x${root.clientHeight}  body ${Math.round(body.width)}x${Math.round(body.height)} top ${Math.round(body.top)}  visual ${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)} top ${Math.round(vv.offsetTop)}` : "none"}`,
    `inset top ${insets.paddingTop} bottom ${insets.paddingBottom}  class ${root.className || "none"}  var ${root.style.getPropertyValue("--screen-height") || "none"}`,
    `mode ${["standalone", "fullscreen", "browser"].filter((mode) => window.matchMedia(`(display-mode: ${mode})`).matches).join(",") || "none"}  scroll ${window.scrollY}`,
  ].join("\n");
  probe.remove();
}
for (const delay of [0, 600, 2000]) setTimeout(showViewportReadout, delay);
for (const signal of ["resize", "orientationchange"]) window.addEventListener(signal, showViewportReadout);
