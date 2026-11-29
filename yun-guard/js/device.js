// Which Apple device this is, for the few allowances iOS and iPadOS need that a page can't work out from features alone.
// There is no official way to ask, so these go by what the browser says about itself.
const agent = navigator.userAgent;
export const isIPhone = /iPhone/.test(agent);
export const isIPad = /iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);   // an iPad calls itself a Mac, and no real Mac has a touch screen
// Launched from the home screen, not opened in a browser tab. iOS and iPadOS say so themselves; the display mode is asked
// as well in case they don't. Read once, at load, before the page could have gone full screen by itself.
export const isHomeScreenApp = !!navigator.standalone || ["standalone", "fullscreen"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);

// An iPad's home-screen app runs under the status bar but reports no height for it, so the styles allow for one (see --safe-top).
if (isIPad && isHomeScreenApp) document.documentElement.classList.add("ipad-home-screen-app");
