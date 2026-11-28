// Battery saver preferences, saved in the browser: draw at about 30 FPS, cap the render resolution, hold the map still
// behind the home, pause and end screens, drop the blur behind panels, and leave out the wildlife. Each trades a little polish for less heat and battery use.
const KEYS = { limitFps: "yunguard.limitFps", reducedResolution: "yunguard.reducedResolution", stillWhenIdle: "yunguard.stillWhenIdle", noBlur: "yunguard.noBlur", lessAmbientLife: "yunguard.lessAmbientLife" };
const LEGACY_KEY = "yunguard.batterySaver";           // the earlier single switch only limited the frame rate
const enabled = { limitFps: false, reducedResolution: false, stillWhenIdle: false, noBlur: false, lessAmbientLife: false };
try {
  const legacy = localStorage.getItem(LEGACY_KEY) === "1";
  for (const name of Object.keys(KEYS)) enabled[name] = (localStorage.getItem(KEYS[name]) ?? (legacy && name === "limitFps" ? "1" : "0")) === "1";
} catch { /* unavailable storage: keep the defaults */ }

export const isPerformanceOption = (name) => enabled[name] === true;
export function setPerformanceOption(name, on) {
  if (!Object.prototype.hasOwnProperty.call(KEYS, name)) return;
  enabled[name] = on;
  try { localStorage.setItem(KEYS[name], on ? "1" : "0"); } catch { /* keep the choice for this session */ }
}
