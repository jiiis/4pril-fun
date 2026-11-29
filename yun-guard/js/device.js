// Which Apple device this is, for the few allowances iOS and iPadOS need that a page can't work out from features alone.
// There is no official way to ask, so these go by what the browser says about itself.
const agent = navigator.userAgent;
export const isIPhone = /iPhone/.test(agent);
export const isIPad = /iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);   // an iPad calls itself a Mac, and no real Mac has a touch screen
export const isHomeScreenApp = !!navigator.standalone;         // only iOS and iPadOS set this, and only for an app launched from the home screen

// An iPad's home-screen app runs under the status bar but reports no height for it, so the styles allow for one (see --safe-top).
if (isIPad && isHomeScreenApp) document.documentElement.classList.add("ipad-home-screen-app");
