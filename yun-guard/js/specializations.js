// Playable specializations. Rank zero is the untrained skill; each price buys the next rank.
// Keep numbers, counters and changes in ../BALANCE.md alongside this configuration.
export const SPECIALIZATIONS = {
  archer: {
    falcon: {
      name: "Falcon Roost", icon: "falcon", cost: 190, type: "arrow",
      desc: "Veteran fire archers keep firing while falcons hunt ground or air targets. Quarry hunts support enemies; Talon Rend helps physical allies. Falcon travel time limits burst frequency.",
      range: 205, damage: 140, rate: 1, speed: 240, pursuit: 340, flightTime: 3.5,   // damage is a falcon's full strike; Hunting Flight sets how much of it each bird deals
      skills: {
        huntingflight: { name: "Hunting Flight", icon: "people", costs: [300, 300, 300], descriptions: ["A second falcon joins. Each falcon deals 75% damage (105 per strike).", "A third falcon joins. Each falcon deals 75% damage (105 per strike).", "Every falcon deals full damage (140 per strike)."], count: [1, 2, 3, 3], damageFactor: [0.75, 0.75, 0.75, 1] },
        talonrend: { name: "Talon Rend", icon: "sword", costs: [140, 200, 280], descriptions: ["After striking, reduce armor amount by 10 percentage points for 4s. Does not stack; class resistance remains.", "After striking, reduce armor amount by 18 percentage points for 4s. Does not stack; class resistance remains.", "After striking, reduce armor amount by 25 percentage points for 4s. Does not stack; class resistance remains."], amount: [0, 0.1, 0.18, 0.25], duration: 4 },
        quarry: { name: "Quarry", icon: "range", costs: [120, 180, 260], descriptions: ["Prioritize healers and necromancers; +20% damage against them.", "Prioritize healers and necromancers; +40% damage against them.", "Prioritize healers and necromancers; +60% damage against them."], bonus: [0, 0.2, 0.4, 0.6] },
      },
    },
    thorn: {
      name: "Thornweavers", icon: "thorns", cost: 180, type: "arrow",
      desc: "Veteran archers shoot venom arrows (7 damage per second for 3s, 10% slow) and support brambles that strike up to 5 ground enemies every 0.5s and briefly root them. Brambles cannot hit flyers; armor and fixed coverage limit them.",
      range: 190, damage: 16, rate: 2, radius: 40, targets: 5, growth: 1.5, rootCooldown: 3,
      venom: { time: 3, dps: 7, slow: 0.1 },   // the crew's arrows carry venom in place of the tier 3 fire (see FIRE_ARROW): the same damage, and a slow
      skills: {
        deeproots: { name: "Deep Roots", icon: "thorns", costs: [110, 170, 240], descriptions: ["Roots last 0.5s, at most once every 3s per enemy across all bramble patches. Heavy enemies halve the duration.", "Roots last 0.65s, at most once every 3s per enemy across all bramble patches. Heavy enemies halve the duration.", "Roots last 0.8s, at most once every 3s per enemy across all bramble patches. Heavy enemies halve the duration."], duration: [0.35, 0.5, 0.65, 0.8] },
        barbedgrowth: { name: "Barbed Growth", icon: "sword", costs: [130, 190, 270], descriptions: ["All enemies in the patch take +8 Piercing damage per pulse (24 total). This also applies while blocked or rooted.", "All enemies in the patch take +16 Piercing damage per pulse (32 total). This also applies while blocked or rooted.", "All enemies in the patch take +26 Piercing damage per pulse (42 total). This also applies while blocked or rooted."], damage: [0, 8, 16, 26] },
        seeddrift: { name: "Seed Drift", icon: "leaf", costs: [180, 230, 300], descriptions: ["Grow a second patch with radius 24 on another reachable road section.", "The second patch grows to radius 32.", "The second patch grows to radius 40. Overlapping patches never double-hit an enemy in one pulse."], radius: [0, 24, 32, 40] },
      },
    },
    moon: {
      name: "Moonbow", icon: "moon", cost: 220, type: "arrow", noCrew: true,
      desc: "The crew lays its bows by to work one great bow, a springald. A single heavy bolt flies straight through the strongest enemy in range and on, striking up to 2 enemies in line. Very long range, very slow; plating resists it.",
      range: 260, damage: 300, rate: 0.3, pierceWidth: 8, boltSpeed: 900,
      skills: {
        heavybolts: { name: "Heavy Bolts", icon: "chevrons", costs: [130, 190, 270], descriptions: ["Each bolt strikes up to 3 enemies in line.", "Each bolt strikes up to 4 enemies in line.", "Each bolt strikes up to 5 enemies in line."], pierce: [2, 3, 4, 5] },
        temperedheads: { name: "Tempered Heads", icon: "moon", costs: [140, 210, 300], descriptions: ["Each enemy after the first takes 65% of the previous hit's damage.", "Each enemy after the first takes 75% of the previous hit's damage.", "Each enemy after the first takes 85% of the previous hit's damage."], retention: [0.55, 0.65, 0.75, 0.85] },
      },
    },
  },
  barracks: {
    cloud: {
      name: "Cloud Monastery", icon: "waves", cost: 210, type: "arrow",
      desc: "Three spear spirits replace the guards, intercept ground and air targets, then retreat to recover. Spirits do not block; plating resists their spears.",
      count: 3, hp: 190, damage: 34, rate: 0.9, speed: 180, engage: 90, respawn: 10, armor: 0, regen: 6,
      skills: {
        cloudstep: { name: "Cloudstep", costs: [120, 180, 240], descriptions: ["Speed 210; recovery 0.75s; interception radius 100.", "Speed 240; recovery 0.6s; interception radius 110.", "Speed 270; recovery 0.45s; interception radius 120."], speed: [180, 210, 240, 270], recovery: [0.9, 0.75, 0.6, 0.45], engage: [90, 100, 110, 120] },
        skyspears: { name: "Sky Spears", costs: [150, 220, 300], descriptions: ["+12 damage against flyers (46 total).", "+26 damage against flyers (60 total).", "+42 damage against flyers (76 total)."], airDamage: [0, 12, 26, 42] },
      },
    },
    brood: {
      name: "Brood Nursery", icon: "leaf", cost: 260, type: "physical",
      desc: "Three armored beetles replace the guards, block ground enemies and spit short-range barbs at flyers. Adults hatch temporary ground helpers. Plating resists their attacks.",
      airRange: 72, airDamage: 14,
      count: 3, hp: 300, damage: 22, rate: 1.16, speed: 90, engage: 50, respawn: 8, armor: 0.25, regen: 6,
      hatchling: { hp: 45, damage: 7, rate: 1.2, speed: 120, lifetime: 10 },
      skills: {
        chitin: { name: "Chitin", costs: [155, 210, 280], descriptions: ["Adults: 380 HP and 30% armor.", "Adults: 470 HP and 35% armor.", "Adults: 580 HP and 40% armor."], hp: [300, 380, 470, 580], armor: [0.25, 0.3, 0.35, 0.4] },
        hatchery: { name: "Hatchery", costs: [140, 210, 290], descriptions: ["Hatch every 7s; up to 3 living hatchlings.", "Hatch every 6s; up to 4 living hatchlings.", "Hatch every 5s; up to 5 living hatchlings."], interval: [8, 7, 6, 5], cap: [2, 3, 4, 5] },
        lastbrood: { name: "Last Brood", costs: [120, 180, 250], descriptions: ["An adult's death releases 1 hatchling, within the population cap.", "An adult's death releases 2 hatchlings, within the population cap.", "An adult's death releases 3 hatchlings, within the population cap."], count: [0, 1, 2, 3] },
      },
    },
    colossus: {
      name: "Jade Colossus", icon: "shieldCheck", cost: 300, type: "siege",
      desc: "One jade guardian replaces the squad, holds up to three nearby ground enemies and crushes groups with Siege damage. Slow to reposition; no anti-air.",
      blockTargets: 3,
      count: 1, hp: 900, damage: 70, rate: 0.55, speed: 60, engage: 50, respawn: 12, armor: 0.15, regen: 8,
      skills: {
        stoneheart: { name: "Stoneheart", costs: [190, 260, 340], descriptions: ["1100 HP; 11s respawn; 12 HP/s while resting.", "1350 HP; 10s respawn; 16 HP/s while resting.", "1650 HP; 9s respawn; 20 HP/s while resting."], hp: [900, 1100, 1350, 1650], respawn: [12, 11, 10, 9], regen: [8, 12, 16, 20] },
        earthbreaker: { name: "Earthbreaker", costs: [200, 280, 360], descriptions: ["90 damage; radius 36; up to 4 targets; 0.55 attacks/s.", "115 damage; radius 42; up to 5 targets; 0.55 attacks/s.", "145 damage; radius 48; up to 6 targets; 0.55 attacks/s."], damage: [70, 90, 115, 145], radius: [30, 36, 42, 48], targets: [3, 4, 5, 6], rate: [0.55, 0.55, 0.55, 0.55] },
      },
    },
  },
};
