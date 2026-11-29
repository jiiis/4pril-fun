// Which Apple device this is, for the few allowances iOS and iPadOS need that a page can't work out from features alone.
// There is no official way to ask, so these go by what the browser says about itself and by the size of its screen.
// An iPad calls itself a Mac, and so does an iPhone's home-screen app, so the name alone can't tell the two apart: a
// touch screen marks it as one of them (no real Mac has one), and the size of the screen says which.
const agent = navigator.userAgent;
const appleTouch = /iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
const PHONE_SCREEN = 600;                                       // the widest iPhone is 440 across its short side; the narrowest iPad is 744
export const isIPhone = /iPhone/.test(agent) || (appleTouch && !/iPad/.test(agent) && Math.min(screen.width, screen.height) < PHONE_SCREEN);
export const isIPad = appleTouch && !isIPhone;
// Launched from the home screen, not opened in a browser tab. iOS and iPadOS say so themselves; the display mode is asked
// as well in case they don't. Read once, at load, before the page could have gone full screen by itself.
export const isHomeScreenApp = !!navigator.standalone || ["standalone", "fullscreen"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);

// An iPad's home-screen app runs under the status bar but reports no height for it, so the styles allow for one (see --safe-top).
if (isIPad && isHomeScreenApp) document.documentElement.classList.add("ipad-home-screen-app");
