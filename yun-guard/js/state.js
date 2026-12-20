import { START_GOLD, START_LIVES } from "./config.js";

// Everything that changes while playing lives here.
export const state = {
  gold: START_GOLD,
  lives: START_LIVES,
  level: 1,
  totalWaves: 15,
  diff: { hp: 1, speed: 1, count: 1, shift: 0, goldMul: 1 },   // the level's difficulty (see levels.js)
  wave: 0,
  time: 0,
  enemies: [],
  towers: [],
  shots: [],
  floaters: [],      // little rising texts like "+4"
  bursts: [],        // expanding rings for explosions and hits
  bolts: [],         // chain-lightning flashes from the Lightning Spire
  fires: [],         // patches of burning ground left by napalm shells
  smoke: [],         // drifting smoke puffs
  ruins: [],         // towers just sold, crumbling where they stood
  scorches: [],      // dark marks left on the ground by cannonballs
  blood: [],         // small splashes where monsters fell
  wildlife: new Set(),   // the kinds of ambient life this map shows: at most seven, or three with fewer animals (see critters.js)
  fewAnimals: false, // battery saver: fewer kinds of ambient life and fewer of each
  critters: [],      // wandering animals (see critters.js)
  butterflies: [],   // butterflies flitting between the flowers (see critters.js)
  frogs: [],         // frogs on the ponds' lily pads (see critters.js)
  corpses: [],       // fallen monsters that fade into skeletons
  burstBodies: [],   // monsters that burst apart when slain: their pieces, flying and fading
  legends: [],        // all legend units (see legend.js)
  legend: null,        // the chosen legend
  dog: null,         // ground companion: Max, Bramble or Leon (see legend.js)
  eagle: null,       // flying companion: Sky, Cinder or Yun (see legend.js)
  preview: null,     // tower type being considered in the build menu (hover, or first tap on a phone)
  previewUpgrade: false,   // hovering Upgrade (or a level-4 ability): show the range the tower would gain
  spawnQueue: [],
  waveTotal: 0,    // how many monsters the latest wave brings (to judge when the next may be called)
  spawnTimer: 0,
  countdown: null,   // seconds until next wave auto-starts (null = waiting for player)
  selected: null,    // spot index with the menu open
  inspectedEnemy: null, // snapshot of the enemy whose armor information is open
  hover: null,       // spot index under the mouse
  rallyFor: null,    // barracks waiting for the player to click a new rally point
  hoverCritter: null,// animal under the mouse while a legend is selected
  weather: null,     // rain / snow (see weather.js)
  fish: [],          // fish mid-leap out of a river
  poops: [],         // little droppings animals leave behind (they fade away)
  over: false,
  paused: false,     // frozen by the pause button (P or Space)
};
