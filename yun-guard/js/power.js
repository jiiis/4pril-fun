// Battery saver preferences, saved in the browser: draw at about 30 FPS, cap the render resolution, hold the map still
// behind the home, pause and end screens, drop the blur behind panels, and leave out the wildlife. Each trades a little polish for less heat and battery use.
const KEYS = { limitFps: "yunguard.limitFps", reducedResolution: "yunguard.reducedResolution", stillWhenIdle: "yunguard.stillWhenIdle", noBlur: "yunguard.noBlur", lessAmbientLife: "yunguard.lessAmbientLife" };
const LEGACY_KEY = "yunguard.batterySaver";           // the earlier single switch only limited the frame rate
// A device that has saved nothing yet starts with these: a touch-first device with the frame limit, less wildlife and the held background (full sharpness is kept), anything else with none.
const TOUCH_FIRST_DEFAULTS = ["limitFps", "lessAmbientLife", "stillWhenIdle"];
// Touch is the main input. That is usually a phone or tablet, though the check reads how the device is used, not what it is;
// a laptop that merely has a touchscreen does not count.
export const touchFirst = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const enabled = Object.fromEntries(Object.keys(KEYS).map((name) => [name, touchFirst && TOUCH_FIRST_DEFAULTS.includes(name)]));
try {
  const saved = Object.fromEntries(Object.keys(KEYS).map((name) => [name, localStorage.getItem(KEYS[name])])), legacy = localStorage.getItem(LEGACY_KEY);
  // Once anything has been saved, the saved choices stand and an option never touched is off.
  if (legacy !== null || Object.values(saved).some((value) => value !== null)) {
    for (const name of Object.keys(KEYS)) enabled[name] = (saved[name] ?? (legacy === "1" && name === "limitFps" ? "1" : "0")) === "1";
  }
} catch { /* unavailable storage: keep the defaults */ }

export const isPerformanceOption = (name) => enabled[name] === true;
export function setPerformanceOption(name, on) {
  if (!Object.prototype.hasOwnProperty.call(KEYS, name)) return;
  enabled[name] = on;
  // Save every option, not just this one, so defaults the player left alone are kept as they are.
  try { for (const key of Object.keys(KEYS)) localStorage.setItem(KEYS[key], enabled[key] ? "1" : "0"); } catch { /* keep the choice for this session */ }
}
