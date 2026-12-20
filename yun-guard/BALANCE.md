# Yun Guard balance and design

## Goal and maintenance

Professional, balanced, and fun for hours. Preserve clear feedback, gradual difficulty, fair random maps, meaningful spending decisions throughout a level, and multiple viable strategies. Every tower and monster should have recognizable strengths, weaknesses, and counters.

Update this file whenever balance changes. Record the actual values and rationale in the same change as the code. Separate implemented mechanics from proposals; design approval does not mean a mechanic is playable. Configuration is in `js/config.js`, upgrade formulas in `js/towers.js`, level progression in `js/levels.js`, and enemy damage resolution in `js/damage.js` and `js/combat.js`.

## Implemented: world dimensions

**Since 2026-12-06 the world grows with the level** (see `MAP_SIZING.md` for the plan, the tables and the measurements): 1280 × 720 for levels 1–20, 1344 × 756 for 21–40, 1440 × 810 for 41–60, 1504 × 846 for 61–80 and 1600 × 900 for 81–100. Pads rise evenly from 8 at level 1 to 26 at level 100 (`8 + round((L − 1) × 18 / 99)`; before, 8 rising to 20 by level 28). A margin of at least 150 runs round the road grid (before, 120), and every exit has one more straight cell of road. Entrances and exits per level follow the chances in `mapOptionsFor`, capped by size (a third entrance from the fourth size, a third exit only on the largest). The main road measures about 1,800 on the two smallest worlds, 2,100 on the middle one and 2,500 on the largest; it was about 2,500 at levels 1–20, so levels 1–40 now give towers about 27% less road to work with, and levels 41–60 about 16% less. Waves, gold and monsters were not retuned for this. The paragraph below describes the single 1440 × 810 world this replaced.

The world is 1440 × 810 (16:9), previously 1440 × 840. World-unit sizes are unchanged. Display scale and rendering resolution are each capped at 2.2× (previously 2×), allowing up to 3168 × 1782 displayed CSS pixels and buffer pixels respectively. The larger caps reduce borders on large screens and permit more detail, with up to 21% more buffer pixels; the minimum scale and relative zoom range are unchanged. The 60-pixel road grid uses 24 columns and 13 whole rows, centered with 15 pixels of vertical remainder on each side. The shorter world changes generated layouts and can affect route lengths and tower coverage; combat stats, costs and road-placement buffers are unchanged.

## Implemented: road geometry

Roads have a base surface width of 84 world pixels at full size (78 from an earlier narrowing until 2026-12-13), wandering smoothly between 78 and 90. Bank widths, ragged-edge extents and every placement buffer (build pads, gate posts, scenery, wildlife) are measured from the road's edge through the shared constants, so their gaps to the road are the same at any width; monsters' sideways room follows the width. Tower stats, costs and enemy stats are unchanged.

## Implemented: armor framework

Initial values for iteration, not a claim that the game is fully balanced. All current enemies have one of four armor classes. Armor class and armor amount are separate. Flying, frost immunity, blocking, healing, and other traits remain separate from armor.

| Armor class | Strong counters | Resists |
|---|---|---|
| Light | Piercing attacks | No class resistance |
| Plated | Arcane attacks | Arrows and blades |
| Fortified | Siege attacks | Projectiles, blades, and arcane attacks |
| Warded | Steel and piercing attacks | Arcane attacks |

### Class multipliers

These percentages apply before armor amount and Curse. Impaling shares the piercing class matchup, but penetrates more armor amount.

| Armor class | Steel | Piercing | Impaling | Siege | Arcane |
|---|---:|---:|---:|---:|---:|
| Light | 100% | 120% | 120% | 100% | 100% |
| Plated | 85% | 80% | 80% | 100% | 140% |
| Fortified | 80% | 65% | 65% | 150% | 65% |
| Warded | 120% | 120% | 120% | 110% | 60% |

### Targeting

Every tower goes for the monster in reach that its damage type hurts most, by the same class multiplier and armor arithmetic as the damage formula below; among equals it takes the one furthest along the road. The rule lives in `matchup` in `js/damage.js` and is read from these tables, so rebalancing them re-aims the towers with no further change.

### Armor amount and attack penetration

`final damage = raw damage × class multiplier × (1 − effective armor amount × armor factor) × active Curse multiplier`

Effective armor amount is the base amount minus an active Talon Rend reduction, clamped to 0–100%. Rend does not change armor class.

Armor amount is clamped to 0–100%. Penetration does not remove class resistance. Arcane bypasses armor amount but is still resisted by Warded and Fortified classes. Curse multiplies the resulting damage by 1.4 while active. There are no new damage immunities.

| Attack profile | Internal type | Armor factor | Current sources |
|---|---|---:|---|
| Steel | `physical` | 1 | Barracks, legend melee/cleaves/charges, companions' physical attacks |
| Piercing | `arrow` | 1 | Archer arrows, falcons, bramble pulses, Moonbow arrows, Avril's arrows |
| Impaling | `pierce` | 0.5 | Ballista bolts, including Executioner and Harpoons |
| Siege | `siege` | 0.25 | Cannon shells and Cluster Bomb bomblets |
| Arcane | `magic` | 0 | Mage bolts, lightning, Static Field, legend fireballs, fire/burn, poison, Napalm |

Burning and the shared poison status retain their Arcane damage profile; neither bypasses class resistance. The old Venom Arrows path is gone; the Thornweavers' crew now shoots venom arrows (see the Archer specializations). Soldier and legend defenses still use their existing numeric armor; armor-class matchups currently resolve attacks against monsters.

Examples per 100 raw damage: arrows deal 48 to an Orc (80% class × 60% after armor); Arcane deals 140. Siege deals 123.75 to a Golem (150% × 82.5%); Arcane deals 65. Against a Shaman, Steel deals 108 (120% × 90%) and Arcane deals 60.

### Current monster properties

Stats are constant across levels. Waves change counts and composition; gold rewards scale with level. Amount is not a universal damage-reduction percentage: apply the attack factor above.

| Monster | Armor class | Armor amount | HP | Speed | Base kill gold | Defining trait / counterplay |
|---|---|---:|---:|---:|---:|---|
| Goblin | Light | 0% | 362 | 21 | 10 | Basic ground enemy; piercing and group damage |
| Wolf | Light | 0% | 273 | 30 | 13 | Fast; interception, rapid fire, and control |
| Bat | Light | 0% | 254 | 33 | 13 | Flying; anti-air required, cannot be blocked |
| Orc | Plated | 40% | 1269 | 16 | 26 | Armor; Arcane counter |
| Skeleton | Plated | 60% | 815 | 18 | 23 | Heavy armor and frost immunity; Arcane counter |
| Shaman | Warded | 10% | 998 | 17 | 36 | Heals other monsters for 6 HP/s within 70; physical focus |
| Golem | Fortified | 70% | 4712 | 9 | 90 | Frost immune; Siege counter, high melee threat |
| Troll | Light | 30% | 8156 | 9 | 153 | Boss health and melee damage; sustained damage and support |
| Spider | Light | 0% | 635 | 19 | 13 | Splits into two Spiderlings; keep crowd damage available |
| Spiderling | Light | 0% | 200 | 29 | 5 | Fast offspring; hatches from the sac a slain Spider drops |
| Thief | Light | 0% | 500 | 38 | 36 | Steals 25 gold on escape instead of lives |
| Necromancer | Warded | 10% | 1450 | 14 | 62 | Raises a 70%-HP Skeleton from a nearby corpse every 5s when available; physical focus |
| Wyvern | Plated | 20% | 2538 | 21 | 82 | Armored flyer; anti-air Arcane damage |

Tap/click a monster to inspect its armor class, amount, base health, speed, and class counterplay. The information panel is a snapshot, without continuous DOM updates. Legend movement and rally orders take precedence over inspection.

## Implemented: current tower progression

Archer and Barracks each have three playable specializations with separately ranked skills. The other four tower families still use their original two level-four abilities; their 10 proposed replacements are not implemented.

| Tower | Attack profile / pattern | Build cost | Total cost at level 4 | Current level-4 choices | Weakness |
|---|---|---:|---:|---|---|
| Archer | Piercing; each specialization changes the attack loop | 70 | 376–416 before skills | Falcon Roost / Thornweavers / Moonbow | Specialization determines targeting, coverage and control; Plated/Fortified resistance remains |
| Mage | Arcane, single-target | 100 | 400 | Arcane Storm / Curse | Warded and Fortified enemies |
| Cannon | Siege, ground-area blast | 125 | 500 | Cluster Bombs / Napalm | Cannot hit flyers; slow against dispersed enemies |
| Spire | Arcane, diminishing chain | 140 | 560 | Overcharge / Static Field | Isolated targets; Warded and Fortified enemies |
| Ballista | Impaling, line | 170 | 680 | Executioner / Harpoons | Slow; needs alignment; Fortified class resistance remains |
| Barracks | Steel, blocking ground units before specialization | 90 | 462–552 before skills | Cloud Monastery / Brood Nursery / Jade Colossus | Specialization determines targeting, damage profile and coverage |

Upgrade prices: level 1→2 = 0.6× build cost; 2→3 = 1.2×. Archer costs 196 and Barracks 252 total at level 3, then pays the chosen specialization's price below. The other four towers' level-four ability costs 1.2× build cost, for a fully developed total of 4× build cost. Selling returns 70% of all spent gold, including specialization and skill purchases, rounded. All prices are integer gold.

| Tower | Base damage per hit | Base attacks/s | Base range | Extra pattern values |
|---|---:|---:|---:|---|
| Archer | 10 | 1.7 | 150 | Single target |
| Mage | 26 | 0.85 | 136 | Single target |
| Cannon | 36 | 0.5 | 162 | Blast radius 48 |
| Spire | 24 | 0.6 | 143 | Up to 3 targets, jump range 70, 75% damage retained per jump |
| Ballista | 62 | 0.25 | 192 | Line half-width 9 plus target-size allowance; bolt reach adds 50 |
| Barracks | 6 per soldier | 1 per soldier | 117 rally range | 2 soldiers, 80 HP each, 8s respawn; engagement range 50 |

Per level: range adds 18; damage grows by 60% of base; attack rate grows by 8% of base. Level 4 additionally adds 20 range, multiplies damage by 1.2 and attack rate by 1.15 for the original abilities. Damage is rounded. Barracks gain a third soldier at level 3; their range is rally range, not attack reach. Specialized Archers and Barracks units instead use the explicit stats below; the ordinary level-four damage multipliers do not apply to them. All three Barracks specializations retain the level-four rally radius of 191.

**Reach is an oval.** The ground is seen from the front and above, so every range, radius and area of effect is an oval: a value of 100 reaches 120 world units across the screen and about 74 up or down it (`REACH_WIDE` 1.2 × `SPOT_SQUASH` 0.62 in `js/config.js`). Previously it was a circle of 100 in every direction, so each reach now covers about 11% less ground: wider across, shorter in depth. This applies to tower ranges, chain jumps, splash and burn areas, bramble patches, falcon pursuit, rally placement, soldier engagement, legend and companion engagement, auras, cleaves, and monster healing and raising. Movement, melee contact and projectile flight still use plain distance.

| Tower | Current skills and numbers |
|---|---|
| Archer | Ordinary level 3: burn 7 Arcane DPS for 3s. All three specializations retain this tier-3 attack and add the Falcon, Thorn or Moon pattern documented below. |
| Mage | Storm: radius 36, secondary targets take 60% bolt damage. Curse: target takes 40% more damage for 4s. |
| Cannon | Cluster: 3 bomblets, each 45% shell damage, radius 30. Napalm: radius 40, 10 Arcane DPS for 4s. |
| Spire | Base chain hits up to 3 targets, +1 per level; range 70 between targets; each jump retains 75% damage. Overcharge: +3 targets and 40% jump range. Field: 25% slow and 4 Arcane DPS to enemies in tower range. |
| Ballista | Executioner: double damage below 25% target HP. Harpoons: 50% slow for 3s; first enemy along the bolt instead gets 85% slow for 1.6s. |
| Barracks | Replaced Paladins/Berserkers with the three specializations documented below. |

## Implemented: Barracks specializations — replacement squads

Initial numbers for playtesting, not final balance. Level 3 offers one permanent specialization. The new squad replaces the existing soldiers: Cloud promotes three guards to three spirits, Brood promotes three to adults, and Colossus promotes one to the single guardian while removing the other two. Living units are preferred when reducing the squad. Retained units stay in place and preserve missing HP, attack cooldowns and fallen-unit respawn timers; no free revive or teleport. No ordinary guards remain. Cloud HP rises from 110 to 190 per spirit to retain the purchased tier-3 unit durability (176 HP). No mid-level respec; selling refunds 70%. Each skill starts at rank zero and has three independent purchases. Skill upgrades preserve wounds and do not revive fallen units. Timers and unit actions stop while gameplay is paused.

| Specialization | Purchase / total before skills | Base units and attack | Strength | Deliberate weakness |
|---|---:|---|---|---|
| Cloud Monastery | 210 / 462 | 3 spirits; 190 HP each; 34 Piercing damage; 0.9 attacks/s; speed 180; interception radius 90 around each formation position; 10s respawn | Intercepts ground and air, prefers flyers when acquiring a new target; Light and Warded counters | Spirits never block; fragile; retreat toward rally for 0.9s after striking; travel costs damage uptime; Plated/Fortified resistance |
| Brood Nursery | 260 / 512 | 3 adults; 300 HP each; 25% armor; 22 Steel damage; 1.16 attacks/s; speed 90; interception radius 50; 8s respawn | Several ground blockers; physical counter to Warded support enemies | Adults also spit barbs at flyers within 72 of their formation position and attack reach: 14 Steel damage at 1.16 attacks/s. Hatchlings remain ground-only; plating resists both attacks; choosing an air target gives up ground blocking until it switches back. |
| Jade Colossus | 300 / 552 | 1 guardian; 900 HP; 15% armor; 70 Siege damage; 0.55 attacks/s; speed 60; interception radius 50; 12s respawn | Counters Fortified ground groups; each strike hits its primary and up to 2 additional targets within 30 of it at full damage | One guardian blocks up to three ground enemies within 16; concentrated coverage, slow movement and attacks; no anti-air |

Ground melee and spirit attacks connect within 16 world units. Brood adult barbs reach flyers within 72; aerial targets are never blocked and retaliate only if within 16. Hatchlings cannot acquire flyers. Spirits can take retaliation while in contact, including from flyers, but never hold an enemy still. Their cooldown runs during travel/recovery; actual attack frequency cannot exceed the listed rate. Cloudstep reduces downtime, not the 0.9 attacks/s ceiling. Spear damage remains Piercing even against armored flyers; anti-air does not bypass armor. Brood barbs use Steel, so class resistance and armor apply normally.

Brood uses one shared hatch timer per tower: one hatchling every 8s while at least one adult lives, up to 2 living hatchlings initially. No adult means the timer waits. Hatchlings have 45 HP, no armor, 7 Steel damage, 1.2 attacks/s, speed 120, interception radius 50, and a 10s lifetime; they block ground targets, do not respawn, and count toward the same cap whether hatched normally or released on death. At maximum Hatchery, at most 3 adults plus 5 living hatchlings exist per tower. Expired/dead hatchlings are removed; selling removes the entire brood. Existing monsters have no area attacks against soldiers: area vulnerability remains a future monster-design consideration, not an implemented counter.

Idle healing: spirits/adults 6 HP/s; guardian 8 HP/s before Stoneheart. No innate combat healing. Existing allied healing can still help living summons. Dead adults/spirits/guardians respawn at their building after their timer; hatchlings expire permanently. Siege crushes hit only ground targets, with a hard target cap and no stun or displacement.

| Specialization / skill | Rank prices (1 / 2 / 3) | Rank 0 → 1 → 2 → 3 values |
|---|---|---|
| Cloud / Cloudstep | 120 / 180 / 240 | Speed 180 / 210 / 240 / 270; recovery 0.9 / 0.75 / 0.6 / 0.45s; interception radius 90 / 100 / 110 / 120 |
| Cloud / Sky Spears | 150 / 220 / 300 | Extra damage against flyers 0 / 12 / 26 / 42; total 34 / 46 / 60 / 76 before defenses |
| Brood / Chitin | 155 / 210 / 280 | Adult HP 300 / 380 / 470 / 580; armor 25 / 30 / 35 / 40%; hatchlings unaffected |
| Brood / Hatchery | 140 / 210 / 290 | Shared hatch interval 8 / 7 / 6 / 5s; living hatchling cap 2 / 3 / 4 / 5 |
| Brood / Last Brood | 120 / 180 / 250 | Hatchlings released per adult death 0 / 1 / 2 / 3, always within Hatchery's cap; expiry and hatchling deaths do not trigger this |
| Colossus / Stoneheart | 190 / 260 / 340 | HP 900 / 1100 / 1350 / 1650; respawn on subsequent deaths 12 / 11 / 10 / 9s; idle healing 8 / 12 / 16 / 20 HP/s |
| Colossus / Earthbreaker | 200 / 280 / 360 | Damage 70 / 90 / 115 / 145; radius 30 / 36 / 42 / 48; total targets 3 / 4 / 5 / 6; attacks/s 0.55 at every rank |

Total build + upgrades + specialization + all skills: Cloud **1,672**, Brood **2,347**, Colossus **2,182**. These create additional spending choices; they do not by themselves solve the high-level gold surplus. Last Brood competes with keeping adults alive, Sky Spears buys no extra ground damage, and Earthbreaker's wider/harder attacks retain their attack speed. Every skill is optional. Cloud and Brood adults provide anti-air from specialization purchase; Colossus and hatchlings remain ground-only.

## Implemented: Archer specializations — retained foundation revision

Archer reaches tier 3 for **196 gold** (70 + 42 + 84), then buys one permanent path. Falcon Roost and Thornweavers retain the tier-3 crew (Moonbow does not, see below): 22 Piercing damage at 1.972 shots/s within radius 186, plus the existing 7 Arcane DPS burn for 3s (refreshing, not stacking). The Thornweavers' crew shoots venom instead of fire: the same 7 Arcane DPS for 3s, with a 10% slow in place of the burn. Specialization attacks run independently on top. The inspector lists crew stats separately. Each skill starts untrained and has three independently purchased ranks. No respec; selling refunds 70% of the complete investment, including skills. These are initial playtest values, not final balance.

| Specialization | Purchase / total before skills | Fighting identity and base properties | Deliberate weakness |
|---|---:|---|---|
| **Falcon Roost** | 190 / 386 | One falcon; 105 Piercing damage per strike (75% of the full 140, until Hunting Flight rank 3); acquisition radius 205; speed 240; returns to the roost and rests 1s after every hit. Attacks ground and air. | Travel and return time reduce actual attack rate; one target per sortie; swarms; Plated/Fortified class resistance. Quarry can distract falcons from escaping runners. |
| **Thornweavers** | 180 / 376 | Retained archers, now shooting venom arrows, plus one persistent radius-40 bramble patch; 16 Piercing damage every 0.5s to up to 5 ground targets total per tower; acquisition/planting radius 190; 1.5s maturation. Brief roots provide control. | Brambles cannot hit flyers (the retained crew can); fixed road coverage; armor resists every pulse. Barbed Growth applies to moving, blocked and rooted enemies alike. |
| **Moonbow** | 220 / 416 | A springald worked by the whole crew: one heavy bolt, 300 Piercing damage, 0.3 shots/s (one every 3.33s), range 260. The bolt flies straight through its target and on, striking up to 2 enemies in line; each after the first takes 55% of the previous hit. Hits ground and air. **No retained crew arrows and no burn.** | Very slow; one line per shot, so scattered enemies take one hit each; plating resists; overkill on light enemies. |

**Falcon targeting and limits.** Acquire the enemy in range that Piercing damage hurts most (among equals, the one furthest along the road). Trained Quarry prioritizes enemies with healing or resurrection abilities; a partner prefers a different enemy within the same priority. A falcon may follow its acquired target beyond attack range, but abandons the chase beyond radius 340 or after 3.5s outbound. Dead/escaped targets trigger a return, never a free hit. A failed sortie rests 0.3s after returning. Recovery runs only at the perch; the listed rate of 1/s is a per-bird ceiling, not sustained DPS. Hunting Flight is capped at three falcons, with separate travel/recovery states; every falcon deals the same share of the full strike. Falcons supplement the retained fire arrows, which a lone falconer now looses from the roost; they have no health and do not block enemies. Selling removes them.

Talon Rend applies **after** the strike, to that enemy instance only. It subtracts up to the trained number of percentage points from armor amount, clamped at zero; class multipliers remain unchanged. It benefits subsequent allied physical attacks, not Arcane damage (which already bypasses armor amount). The strongest effect wins: equal/stronger applications refresh to 4s; weaker applications cannot prolong a stronger effect. It does not stack across falcons or towers. Three gold slashes indicate the debuff; enemy inspection shows the reduced armor as a snapshot. Monster definitions are never mutated.

**Bramble placement and limits.** The first patch grows at the nearest road point in range. Seed Drift chooses a second reachable road section furthest from that first point, sampled every 24 world units and separated by more than 48. Locations remain fixed. The second patch also matures for 1.5s; buying further Seed Drift ranks enlarges it without restarting growth. A tower has at most two patches and one shared pulse timer. Both patches share the same **5-target total cap**, prioritize progress, and never double-hit one enemy in a pulse; Seed Drift buys coverage, not a higher damage ceiling. Selling removes the patches.

Untrained brambles root for 0.35s. Root procs share one **3s cooldown per enemy across all Thornweavers**, and do not stack durations. Golems and Trolls have `brambleResistance: 0.5`, halving only these bramble roots; their other properties and existing legend control remain unchanged. The inspector exposes this resistance. Even at maximum Deep Roots, brambles cannot continuously immobilize an enemy (0.8s maximum, or 0.4s for those heavy enemies). Barbed Growth's bonus applies on every pulse, including against blocked/rooted enemies. Deep Roots cannot reduce the value of another purchased branch; the damage remains Piercing.

**Moonbow bolt and limits.** The great bow picks the enemy in range its bolt hurts most; among equals, the most powerful (the highest full health), then the one furthest along the road, as a sniper would, and is turned and tipped toward it at all times (its turntable gathers speed up to 3.2 rad/s, its stock tips at up to 1.6 rad/s) and looses only once it bears on that enemy, within about 2 degrees; a shot is held back only while it is still swinging round. The bolt travels at 900 units/s down a straight line from the bow to that enemy, following it if it moves, so the first hit never misses. From there it flies on straight over the ground along the line from the tower through the target, striking every enemy within 8 units of its path (plus 35% of the enemy's size), nearest first, until it has struck its cap or passed range + 50 (310). Each enemy is struck once. The Moonbow replaces the retained tier-3 crew attack entirely: its three archers work the engine, so it has no fire arrows and no burn, unlike Falcon Roost and Thornweavers. Reason for the change: the path is now a sniper with a real loaded bolt rather than ricocheting marks; its single-target damage (90 DPS) is about what the old bow plus crew dealt to one enemy, in one slow hit instead of many.

Launch snapshots the pierce cap and Tempered Heads retention; buying skills does not rewrite a bolt already in flight. The bolt stops if its tower is sold. All falcon movement/recovery, patch growth/pulses, roots, armor-rend timers and bolts freeze while gameplay is paused or over.

| Specialization / skill | Rank prices (1 / 2 / 3) | Rank 0 → 1 → 2 → 3 values |
|---|---|---|
| Falcon / Hunting Flight | 300 / 300 / 300 | Falcon count 1 / 2 / 3 / 3; each falcon deals 75 / 75 / 75 / 100% of the full strike (105 / 105 / 105 / 140 before Quarry and defenses); combined 0.75 / 1.5 / 2.25 / 3 full strikes per round of sorties
| Falcon / Talon Rend | 140 / 200 / 280 | Armor-amount reduction 0 / 10 / 18 / 25 percentage points, for 4s; no class change or stacking |
| Falcon / Quarry | 120 / 180 / 260 | Support-priority off / on / on / on; bonus damage to healing/resurrection enemies 0 / 20 / 40 / 60% |
| Thorn / Deep Roots | 110 / 170 / 240 | Root duration 0.35 / 0.5 / 0.65 / 0.8s; shared cooldown 3s, heavy-enemy factor 50% |
| Thorn / Barbed Growth | 130 / 190 / 270 | Bonus per pulse 0 / 8 / 16 / 26; total damage 16 / 24 / 32 / 42 against moving, blocked or rooted targets |
| Thorn / Seed Drift | 180 / 230 / 300 | Patch count 1 / 2 / 2 / 2; second patch radius 0 / 24 / 32 / 40; first patch remains radius 40 |
| Moon / Heavy Bolts | 130 / 190 / 270 | Enemies struck per bolt 2 / 3 / 4 / 5, including the first target |
| Moon / Tempered Heads | 140 / 210 / 300 | Damage each later enemy takes, of the previous hit: 55 / 65 / 75 / 85% |

Total build + upgrades + specialization + all skills: Falcon **2,466**, Thorn **2,196**, Moon **1,656**. More towers versus trained skills remains a choice: Quarry is specialized for support enemies, Seed Drift adds coverage without raising the pulse cap, and Heavy Bolts requires enemies standing in line. Talon Rend helps other Piercing/Steel/Siege attacks without replacing the Arcane counter to Plated or the Siege counter to Fortified. All three paths remain Piercing and resistances still apply. No monster health, movement speed, waves, income, other tower family, or legend stats were retuned.

## Implemented: legends

One legend per round, each with a companion. All six are meant to be about equally useful, through different strengths and weaknesses. Base values at legend level 1:

| Legend | HP / armor | Attack | Signature | Companion | Strength | Weakness |
| --- | --- | --- | --- | --- | --- | --- |
| April | 400 / 0.4 | 23 Steel × 1.3/s | — | Max the dog: 200 HP, 13 × 1.6/s | Toughest pair; highest single-target damage | One target at a time; cannot reach flyers |
| Adrien | 380 / 0.4 | 21 Steel × 1.0/s | Lance charge every 5s: 2.2× damage to all in a 130 path, 1.3s stun | Leon the lion: 280 HP, 18 × 1.1/s | Burst and stun on a line | Slow swings between charges; cannot reach flyers |
| 寒 Hán | 330 / 0.25 | 19 Steel × 1.25/s | Cleave: up to 3 more within 38 for 75% | Yun the loong: 18 along a sweep every ~3s, reaches flyers | Best against crowds | Middling toughness; little against a lone big monster; no control |
| Willow | 320 / 0.2 | 16 Steel × 1.1/s | Vines every 5s: root 2.8s within 110 | Bramble the bear: 440 HP, armor 0.3, 20 × 0.9/s | Control, and the sturdiest companion | Lowest personal damage; cannot reach flyers |
| Avril | 240 / 0.1 | Bow 24 Piercing × 1.2/s at 175; melee 10 | Frost 35% slow for 2.4s (+0.4 points per level, 70% at 90); heals friends by 6/s within a reach of 60 at level 1, +0.45 per level (100 at level 90) | Sky the eagle: 13 × 0.9/s, reaches flyers | Range, slowing, healing, flyers | Fragile; frost-immune monsters ignore her slow |
| Candice | 210 / 0.05 | Fireball 28 Arcane × 0.8/s at 155, splash 40, burn 9/s for 3s; melee 9 | — | Cinder the dragon: 10 splash 26, burn 7/s for 2s, reaches flyers | Area damage and burning | Most fragile; warded and fortified monsters resist |

Resting regeneration is 7–9 HP/s; every legend returns 12s after falling.

**Hunting.** A selected legend can be sent after a land animal. Base gold: squirrel 3; chicken, bunny, duck 5; fox, sheep 10; deer 18; cow 20, times the level's kill reward multiplier. Deer and cows take two attacks, the rest one. Animals flee, do not return once killed, and give no XP.

**Levels.** A legend's level and XP are saved on the device per legend and carry from round to round; "Reset progress" clears them. The cap is 90. A kill by the legend or companion earns 2.5× the monster's base gold in XP; level n → n+1 costs 100 × n XP (400,500 XP in total to reach 90). Each level adds 2% of base damage and 1.5% of base health, to the legend and companion alike: ×1.58 damage and ×1.44 health at level 30, ×2.78 and ×2.34 at level 90. Rough expectation, not measured: about level 4 after the first round, level 10 after eight or so, and level 90 only after most of the 100 game levels, so the legend's level roughly tracks the game level.

## Visual and upgrade quality contract

- Simple structural geometry with shaded material faces, grain, joints, roof tiles, inset openings and restrained wear. Avoid heavy silhouette borders and floating decorative mockups.
- Every tower tier has at least one visible, plausible night light: enclosed oil lanterns for the crew/hall, the Moonbow's deck lantern or the jade guardian's power core. Keep light pools restrained and registered through the existing night-light collector.
- Animation follows function: fixed structures stay still; lantern flames flicker at their wick, suspended bells sway, leaves move in the wind, the Moonbow string recoils on its own launch, spears thrust, beetle legs articulate and the jade temple beast's striking forepaw recoils after impact.
- Independent skill ranks change actual equipment or architecture: perches, falcon fittings, planters, seed pods, silver bindings, spear racks, reinforced shell plates, incubation trays and jade inlays. Avoid generic rank dots on buildings.
- This revision refines Archer and Barracks tiers 1–3, all six implemented branch buildings and the three summon designs. Ballista also gains an enclosed deck lantern so all current tower families have a visible light source; other families remain pending the full artwork treatment.

### Upgrade strength rationale

Prices remain unchanged. Ordinary tier scaling already increases damage, health/range and attack rate. Retaining the Archer foundation adds 43.384 raw Piercing DPS plus refreshing burn before each branch's specialist contribution. Brood adults now provide 76.56 raw Steel DPS combined (previously 27.2), versus tier-3 infantry's 45.24; their combined armor-adjusted health rises from tier-3 infantry's 528 to 1,200 before skills. Cloud replaces the squad with three 190-HP spirits: 570 combined HP and up to 91.8 raw Piercing DPS before travel/recovery, trading away ground blocking for anti-air mobility. Colossus replaces the squad with one guardian: 38.5 raw Siege DPS before splash, 900 HP with 15% armor, and capacity to hold three nearby ground targets. Brood adds up to 48.72 raw Steel anti-air DPS across three adults, with attacks competing against their ground bites. These are in-range ceilings before defenses, travel, target availability and casualties, not measured battle DPS. Costs are unchanged; replacing guards avoids mixed old/new squads and Cloud/Brood offer distinct anti-air options. Full battle and economy tuning is still required.

Every Earthbreaker rank now increases damage/area/target cap without reducing rate. Barbed Growth works during control, and Lunar Marks cannot slow launch cadence. Existing skill costs, population caps, class resistances, gold, waves and other families remain unchanged. Full economy and multi-level difficulty tuning still follows the remaining tower implementations.

## Progression contract for the remaining tower work

- Three ordinary tiers establish each family's role. Paid specialization preserves that investment and adds a distinct fighting pattern; skills deepen it without reducing attack speed, baseline output or another purchased skill. Matchup weaknesses remain intentional.
- Every specialization has 2–3 independent skills, initially three ranks per skill. Rank count may change after playtesting; no equal-price requirement between skills or specializations.
- Specialization prices, baseline damage, activation intervals, targeting, caps and skill values must be specified in this document before each family ships. Remaining designs below are proposals, not promises of finalized numbers.
- Compare equal-gold builds: several modest towers versus one developed tower, and different skill orders. A branch must have a useful scenario and an explicit opportunity cost; no branch should erase all weaknesses.
- Control skills need duration/stacking caps and boss resistance; summons need population limits. Mixed builds should exploit complementary counters without creating permanent trapping.
- Barracks and Archer are playable. Continue with Mage, Cannon, Spire and Ballista. Add the eight new monster designs after tower identities settle; then tune the full matchup matrix, economy, wave pacing and map fairness together.

## Audit: progression and economy concerns

Starting gold = 360 + 7× level. Kill reward multiplier = 1 + 0.012× (level − 1), with individual rewards rounded. Winning carries 75% of remaining gold plus 10 per remaining life to the next level, capped at 600. Early wave calls also award gold. Waves start at 7 at level 1 and rise evenly to 21 at level 81, remaining at 21 thereafter: `min(21, 7 + floor(14 × (level − 1) / 80))`. Counts increase by one every 5–6 levels. This shortens introductory levels and spreads longer battles across progression, replacing the old 9-wave start and 15-wave cap from level 25. Added waves follow the existing wave-composition and reward formulas, extending later-level duration, pressure and earning opportunities. Enemy stats do not scale.

Potential starting gold plus all scheduled kill rewards, including Spiderlings but excluding carryover, early calls, hunting, and resurrected monsters: level 1 ≈2,375; level 30 ≈12,485; level 100 ≈49,526. Actual earned gold depends on kills and escapes. Before specialization work, twenty fully upgraded towers cost 5,600–13,600; the other four families still have that original spending ceiling. This mismatch is a major candidate explanation for reaching full development long before a level ends.

Other concerns: specialization power spikes; insufficiently distinct roles; map routes with very different lengths/exposure; concentration at shared entrances; opening overload; and long late-wave cleanup. Browser observations are a small sample, not proof of global tower or legend rankings. Economy, waves, enemy HP, costs, and skills have not been retuned in this armor pass.

## Proposed: specialization roadmap

The three Archer and three Barracks designs are now playable as specified above. The other 10 remain design direction only: costs, durations, caps, targeting rules, attack profiles, visuals, and exact counter interactions need definition before implementation. Each specialization has 2–3 independently upgradeable skills. Prices and rank counts may differ. Buying, specializing, adding a skill, and ranking up an existing skill must compete for gold throughout a level.

| Specialization | Fighting identity | Upgradeable skills | Deliberate weakness |
|---|---|---|---|
| **Falcon Roost** · Archer · playable | Falcons pursue a marked enemy beyond normal tower range | **Hunting Flight:** add a second and a third falcon. **Talon Rend:** weaken plating. **Quarry:** prioritize dangerous support enemies. | Travel and return time; poor against swarms |
| **Thornweavers** · Archer · playable | Grow bramble patches along nearby roads | **Deep Roots:** longer ground restraint. **Barbed Growth:** strengthen every bramble pulse. **Seed Drift:** establish a second patch. | Brambles cannot hit flyers; limited patch coverage |
| **Moonbow** · Archer · playable | A springald: one heavy bolt pierces a line of enemies | **Heavy Bolts:** strike more enemies per bolt. **Tempered Heads:** later hits keep more damage. | Very slow; needs enemies in line; weak against plating |
| **Rift Observatory** · Mage | Periodically folds a short section of road, delaying and bunching enemies | **Foldspace:** improve displacement. **Convergence:** briefly compress a group. | Modest damage; strong enemies resist displacement |
| **Hex Atelier** · Mage | Links enemies so attacking one helps damage the others | **Soul Stitch:** add links. **Frailty:** expose linked enemies. **Unravel:** suppress healing temporarily. | Needs supporting damage; links break with distance |
| **Prism Sanctum** · Mage | A continuous beam grows stronger against one target | **Focus:** faster buildup. **Refraction:** secondary beam at reduced power. | Switching targets resets buildup; warded enemies |
| **Faultline Foundry** · Cannon | Sends directional ground fractures through fortified enemies | **Deep Fracture:** stronger siege penetration. **Aftershock:** delayed secondary impact. | Ground only; slow against scattered runners |
| **Ember Orchard** · Cannon | Plants visible explosive pods that mature before detonating | **Quickening:** shorter maturation. **Cinder Beds:** lingering fire. **Sporeburst:** scatter weaker secondary pods. | Enemies can leave before pods mature; ground only |
| **Storm Loom** · Spire | Weaves lightning between nearby ground and flying enemies | **Long Thread:** longer jumps. **Return Stroke:** revisit surviving targets at reduced damage. | Isolated targets; warded enemies |
| **Magnetar** · Spire | Places two pylons forming a damaging corridor across a road | **Wide Circuit:** longer corridor. **Induction:** repeated crossings increase damage. **Drag Field:** brief slowing inside it. | Requires good placement; no permanent trapping |
| **Thunderheart** · Spire | Stores energy between powerful radial pulses | **Capacitor:** stronger pulses. **Storm Warning:** a weaker preliminary pulse slows enemies. | Long gaps between attacks; fast enemies may escape |
| **Dragonbone Rail** · Ballista | Fires heavy bolts through enemies aligned along a corridor | **Borehead:** penetrate fortified defenses. **Follow-through:** preserve damage through additional targets. | Alignment-dependent; slow firing and overkill |
| **Skyhook** · Ballista | Anchors a priority enemy to a temporary tether point | **Barbed Anchor:** stronger restraint. **Grounding Chain:** temporarily ground eligible flyers. **Winch:** briefly pull eligible targets backward. | Limited simultaneous tethers; bosses resist displacement |
| **Cloud Monastery** · Barracks · playable | Summons fragile spear spirits that leap between ground and aerial targets | **Cloudstep:** faster interception. **Sky Spears:** stronger anti-air attacks. | Spirits never block; fragile; retreat to recover |
| **Brood Nursery** · Barracks · playable | Armored beetles hold enemies while producing temporary hatchlings | **Chitin:** tougher adults. **Hatchery:** more hatchlings. **Last Brood:** release hatchlings when adults die. | Hatchlings cannot attack air; plating; strict population cap; future area attackers threaten the brood |
| **Jade Colossus** · Barracks · playable | One massive guardian holds a chokepoint and crushes groups | **Stoneheart:** durability and recovery. **Earthbreaker:** wider, harder crushing attacks. | Cannot cover scattered enemies or attack flyers |

Future control mechanics require resistance, cooldowns, and stacking limits; summons require population caps. Skills must reinforce identities without removing every weakness. Candidate combinations: Colossus + Faultline; Rift + Ember Orchard; Skyhook + Prism. Eight new monster designs are a later workstream; none are added by this pass.

## Change record

### 2026-12-21 — Spiderlings hatch from a sac

- A slain Spider bursts and drops a silk sac. Her two Spiderlings no longer run on at once: they tear out of the sac about 1.35 s after she dies, climb out one after the other (the second about 0.4 s behind the first), and take about 0.65 s more to reach their full speed. Until they tear out they cannot be hit. Their health, speed, gold and numbers are unchanged.

### 2026-12-20 — The Slime becomes the Spider

- The Slime and Slimeling are redrawn and renamed as the Spider (a wolf spider carrying her brood) and the Spiderling. Their numbers are unchanged.

### 2026-12-20 — Slower trolls

- Trolls move about 31% slower (speed 13 → 9), so each spends about 44% longer in every tower's reach; they are now as slow as golems, the slowest monsters. Their health, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-20 — Towers go for the monsters they are good at

- Every tower now picks, among the monsters in reach, the one its damage type hurts most (class multiplier × armor, as in the damage formula above); among equals it still takes the one furthest along the road. Before, every tower simply took the monster furthest along. This covers tower shots (Archer, Mage, Cannon, Spire, Ballista), retained crew arrows, falcons (after Quarry and partner spreading), the Moonbow (matchup first, then the most powerful) and barracks soldiers and their specializations (Cloud Monastery still takes flyers first).
- Reason: a Cannon should spend its shells on the Golem it counters rather than on a Goblin that happens to lead. No damage, health, cost or timing value changes. This is a standing rule (see `AGENTS.md`): it is computed from the damage tables, so it follows any later rebalance.
- Not affected: lightning chain hops (nearest in reach), legends and companions, and splash or line hits beyond the chosen target.

### 2026-12-20 — Larger golems

- Golems are drawn larger (size 31 → 34), which makes them very slightly easier for line shots to clip. Their health, speed, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-20 — Larger skeletons

- Skeletons are drawn larger (size 20 → 23), which makes them very slightly easier for line shots to clip. Their health, speed, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-20 — Wider spread of pace among monsters

- Each monster's own pace now falls between 90% and 110% of its kind's speed (was 94% to 106%), so a group strings out more along the road. The average speed of every kind is unchanged; no other monster changes.

### 2026-12-19 — Larger wolves

- Wolves are drawn larger again (size 17 → 21), which makes them very slightly easier for line shots to clip. Their health, speed, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-19 — Slower wolves again

- Wolves move about 12% slower again (speed 34 → 30), so each spends about 13% longer in every tower's reach. Their health, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-19 — Slower, smaller wolves

- Wolves move 15% slower (speed 40 → 34), so each spends about 18% longer in every tower's reach; they are still the fastest ground monster. They are also drawn smaller (size 20 → 17), which makes them very slightly harder for line shots to clip. Their health, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-19 — Slower goblins

- Goblins move about 12% slower (speed 24 → 21), so each spends about 14% longer in every tower's reach. Their health, armor, gold and numbers are unchanged; no other monster changes.

### 2026-12-13 — Legends keep a post

- A legend keeps watch from a post: her place at the start, or wherever she was last sent (a fallen legend's post is where she returns). Reach (`engage`) is measured from the post, not from where a fight has carried her.
- She lets go of a monster more than 1.5× her reach from the post, and walks back to the post when there is nothing left to fight (a ranged legend first shoots whatever is in bow range).
- Closing on a monster she heads for where it will be and no longer slows to a crawl near it; before, she trailed any monster walking away from her without ever striking it.
- Target choice, among ground monsters within reach of the post that she can still catch inside it: one walking free before one already held up; then the one nearest the exit, each life a monster costs beyond the first counting as 60 closer. A target is kept until it dies or gets away.

### 2026-12-13 — Slower monsters

- Every monster moves about 22% slower, in two steps on the same day (each speed × 0.85, then × 0.92, rounded to a whole number): Goblin 30 → 24, Wolf 52 → 40, Bat 42 → 33, Orc 20 → 16, Skeleton 24 → 18, Shaman 22 → 17, Golem 12 → 9, Troll 16 → 13, Slime 25 → 19, Slimeling 38 → 29, Thief 48 → 38, Necromancer 18 → 14, Wyvern 27 → 21.
- Health, armor, gold, waves and spawn timing are unchanged, so each monster spends about 28% longer in every tower's reach. Difficulty needs playtesting.

### 2026-12-13 — Thornweavers' crew shoots venom arrows

- The two retained archers on a Thornweavers tower always shoot venom arrows instead of fire arrows. No skill or purchase is involved.
- Venom deals the burn's 7 Arcane DPS for 3s and adds a 10% slow; it refreshes and does not stack. The slow multiplies with frost, static and pin slows.
- Falcon Roost and tier 3 keep fire arrows. Path description updated in English and Chinese.

### 2026-12-07 — No attacks under the scaffold

- A tower cannot attack while its builders' scaffold is up: for `BUILD_TIME` (1 second) after it is built, upgraded a tier, given an ability, or specialized. That covers shots, the static field, and a specialized archer tower's falcons, brambles and moonbow. Skill ranks raise no scaffold, so they cause no pause.
- Its cooldown does not run during that second, so a new tower fires as soon as the scaffold comes down.
- Barracks are unchanged: their soldiers still muster and fight during the build.
- Not retuned: costs, damage, waves. Every build and tier upgrade now costs one second of that tower's fire, which matters most when upgrading mid-wave.

### 2026-12-07 — Loops make up missing roads

- When a map ends up with fewer roads than its level rolled (an extra entrance or exit did not fit), the shortfall is made up with loops: a road that forks off an existing road and rejoins it further on. No new entrances or exits.
- Measured on 20 maps per level, roads per map before → after: level 30 1.85 → 2.0, level 50 2.1 → 2.7, level 70 2.25 → 3.0, level 90 2.85 → 3.55, level 100 2.8 → 3.6. Pads unchanged.
- Not retuned: waves, gold, monster counts. More forks split the monsters over more ground, so high levels are harder to cover with the same towers.

### 2026-12-06 — World size by level

- Five world sizes stepping every 20 levels, 1280 × 720 to 1600 × 900 (was 1440 × 810 throughout).
- Pads 8 → 26 over levels 1–100, one more every five or six levels (was 8 → 20 by level 28): fewer pads than before on levels 4–64, more from level 68.
- Road ends: margin 150 (was 120), plus one straight cell at every exit.
- Second entrance from level 10 (certain at 70), third from level 61 (85% at 100); second exit from level 10 (certain at 60), third from level 81 (50% at 100). A map never has more entrances or exits than it rolled.
- Not retuned: waves, gold, monster counts. The shorter main road on levels 1–40 (about 1,800, was about 2,500) makes those levels harder until they are.

### 2026-12-06 — Hunting Flight: three equal falcons

- Hunting Pair became **Hunting Flight**: rank 1 adds a second falcon, rank 2 a third, rank 3 brings every falcon to full strength. All falcons now deal the same share of the full 140 strike: 75% (105) until rank 3, then 100%.
- Before: falcon count 1 / 2 / 2 / 2 with the first always at 100% and the partner at 0 / 55 / 75 / 100% (combined 1 / 1.55 / 1.75 / 2 full strikes), for 220 / 260 / 320. Now: combined 0.75 / 1.5 / 2.25 / 3 for 300 / 300 / 300, each rank adding the same 0.75.
- The unskilled Falcon Roost is 25% weaker per strike (105, was 140); the fully trained flight is 50% stronger, for 100 more gold in total (Falcon all-in 2,466, was 2,366).
- Skills are listed Hunting Flight, Talon Rend, Quarry.
- Art only: the roost is a bare three-limbed tree with one falconer loosing the retained fire arrows; the falcons stand on the limb tips. Arrow damage, rate and range are unchanged.
- Reason: each rank should buy the same thing at the same price, and the third limb of the new roost wanted a bird. Untested in a full playthrough.

### 2026-12-06 — Hunting pays by size and grows with level

- Animals a legend hunts now pay by size instead of a flat 2: squirrel 3; chicken, bunny, duck 5; fox, sheep 10; deer 18; cow 20. The level's kill reward multiplier applies, as for monsters (a cow pays 20 / 32 / 44 at levels 1 / 50 / 100).
- Deer and cows take two of the legend's attacks; every other animal takes one. Animals are counted in attacks, not damage, so this holds at any legend level.
- Scale: hunting everything on an average map (about 5 land animals and up to 6 squirrels, none of which return) pays about 69 gold at level 1, roughly an Archer tower or 3% of the round's income, and about 150 at level 100 (0.3%). The cost is the legend's time away from the road.
- Reason: 2 gold for any animal made hunting pointless and a cow worth no more than a chicken. Estimated from map averages, not playtested.

### 2026-12-05 — Avril's healing reach grows with her level

- Avril's healing aura now reaches 60 at level 1 and gains 0.45 per level, back to the previous 100 at level 90 (was a flat 100 at every level). Healing stays 6/s. As with every reach it is an oval on the ground.
- Reason: a full-sized aura from the first round covered most of a defence; a small aura that widens gives her levels something visible to earn. Estimated from the numbers, not playtested.

### 2026-11-29 — Stronger legends with lasting levels

- Raised every legend and companion: about +45% base damage and +30–50% health, with larger gains to each one's signature (Hán cleaves 3 at 75%, Adrien's charge 2.2× every 5s with a 1.3s stun, Willow's vines every 5s for 2.8s over 110, Avril's bow 24 at 175 with 6/s healing, Candice's fireball 28 with splash 40 and 9/s burn, April's armor 0.4). Previous level-1 values: April 260 HP/16, Avril 190/bow 14, Candice 170/fireball 20, Willow 230/11, Hán 240/13, Adrien 280/14.
- Legend levels now persist per legend on the device, capped at 90 (was 10, reset every round). XP per level is 100 × n (was 40 × n); growth per level is 2% damage and 1.5% health (was 8% and 6%). Companions now grow with their legend. Avril's frost gains 0.4 points of slow per level (was 3).
- Reason: legends felt weak next to towers, and in-round levelling gave no lasting progress. The new level-1 values sit near the old mid-round strength, so a fresh legend is useful from the first wave, and slow permanent growth keeps pace with larger crowds on later levels. Values are estimates pending playtesting; legend parity is judged from the numbers, not measured.

### 2026-10-31 — Artwork refinement and upgrade continuity

- Rebuilt Archer/Barracks tier and specialization art with shaded materials, finer joints, visible equipment upgrades, purposeful animation and restrained night lights. Refined summon bodies; added Ballista's missing lantern.
- Retained tier-3 Archer fire arrows, preserved three baseline blockers across Barracks paths, and promoted existing units without teleporting or reviving them. Strengthened Brood adults and guardian attack cadence.
- Removed Earthbreaker's rate penalty, Barbed Growth's control conflict and Moonbow's longer-chain launch delay. Kept purchase prices and population bounds; updated both languages and inspectors.


### 2026-10-31 — Archer paths

- Replaced Rapid Volley/Venom Arrows with Falcon Roost, Thornweavers and Moonbow, with eight independently purchased three-rank skills and explicit attack stats.
- Added owned, bounded falcons/patches/marks/projectiles, distinct tower artwork and attack feedback, and all English/Chinese UI text. All three menu styles use the shared specialization and skill system.
- Added instance-only, nonstacking armor-amount reduction through shared damage resolution. Added explicit 50% bramble-root resistance to Golems/Trolls, without changing other control effects, class matchups or monster stats.
- Preserved ordinary Archer tiers 1–3, other tower families, legends, wave schedules and income. Updated inspector attack stats and debuff/resistance snapshots; specialization prices and skills count toward selling refunds.
- Reason: provide three different tactical roles and extend meaningful spending choices before broader roster/economy tuning. These values require full-roster playtesting; they are not a claim of final balance.

### 2026-10-28 — First tower-family prototype

- Replaced Barracks' Paladin/Berserker choices with Cloud Monastery, Brood Nursery and Jade Colossus; added seven independently purchasable three-rank skills, detailed above.
- Added shared specialization/rank/cost helpers for subsequent families, purchase validation, skill-inclusive sale refunds and a scrollable touch-readable upgrade menu. New units/buildings have distinct artwork and attack feedback.
- Preserved existing armor matchups, monster stats, ordinary tower costs, other five families, waves and income. Ordinary Barracks health upgrades no longer revive fallen soldiers; wound differences are retained on living units.
- Reason: validate a deeper progression system with genuinely different roles before rolling out the remaining families. Broader balancing and a full-game playtest remain required; a longer spending ladder is not proof of fair difficulty.

### 2026-10-27 — Armor foundation

- Added Light, Plated, Fortified, and Warded classes with explicit matchups and attack penetration profiles.
- Split arrows from Steel and Cannon from ordinary physical damage. Routed legend arrows through the same rules; existing damage sources, including status damage, use shared resolution.
- Assigned current enemies to classes. Replaced Skeleton/Golem's isolated `magicWeak` multipliers with class rules; Golem now has a Siege counter, while Shaman/Necromancer resist Arcane.
- Added monster inspection and updated tower descriptions so the new counters are discoverable.
- Preserved existing HP, speed, economy, upgrade costs, waves, and playable ability system to isolate this iteration. Complete-game difficulty still needs playtesting after the armor changes.
- Recorded the agreed specialization roadmap separately from implemented behavior.
