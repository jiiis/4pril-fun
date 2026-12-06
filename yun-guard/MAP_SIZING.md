# Map sizing plan

Status: **steps 1 to 3 built** on 2026-12-06 (sizes, margins, zoom, config, measurement); see "As built". Step 4 and the open questions remain. Before this, every level used one 1440×810 world.

## Why

- High levels aim for several entrances and exits but rarely get them, because extra roads do not fit.
- Homes are larger and maps more crowded than when the single world size was chosen.
- Road ends are short: road arrows at entrances can be partly hidden, and large homes sit tight against the exits.

Measured on 40 maps per level at 1440×810 (aimed / got):

| Level | 2+ entrances | 3 entrances | 2+ exits |
|---|---|---|---|
| 15 | 8% / 8% | 0% / 0% | 10% / 23% |
| 30 | 33% / 15% | 0% / 0% | 40% / 38% |
| 50 | 67% / 35% | 14% / 0% | 80% / 55% |
| 70 | 100% / 20% | 43% / 0% | 100% / 68% |
| 100 | 100% / 33% | 85% / 0% | 100% / 63% |

## Sizes and content

Five sizes, all exactly 16:9 with even dimensions. The size steps every 20 levels. The largest was cut from 1920×1080 to 1760×990 on 2026-12-06 after seeing it in the game ("too big even for XL"), and the middle sizes were respaced.

| Size | World | Levels | Pads | Max roads | Max entrances | Max exits |
|---|---|---|---|---|---|---|
| XS | 1280×720 | 1–20 | 8→11 | 2 | 2 | 2 |
| S | 1408×792 | 21–40 | 12→15 | 3 | 2 | 2 |
| M | 1536×864 | 41–60 | 15→19 | 4 | 2 | 2 |
| L | 1664×936 | 61–80 | 19→22 | 4 | 3 | 2 |
| XL | 1760×990 | 81–100 | 23→26 | 4 | 3 | 3 |

Each size adds one thing: S a third road, M a fourth road, L a third entrance, XL a third exit.

## Chances

First → last level of each size.

| Size | 2nd entrance | 3rd entrance | 2nd exit | 3rd exit |
|---|---|---|---|---|
| XS | 0→17% (from level 10) | – | 0→20% (from level 10) | – |
| S | 18→50% | – | 22→60% | – |
| M | 52→83% | – | 62→100% | – |
| L | 85→100% | 1→43% | 100% | – |
| XL | 100% | 45→85% | 100% | 3→50% |

As formulas of the level `L`, each clamped to 0–100%:

| Item | Formula |
|---|---|
| Pads | `8 + round((L − 1) × 18 / 99)` |
| 2nd entrance | `(L − 10) / 60` |
| 3rd entrance | `(L − 60) / 47` |
| 2nd exit | `(L − 10) / 50` |
| 3rd exit | `(L − 80) / 40` |
| Extra roads | unchanged from today (`extraRoutes` in `js/levels.js`), capped by the size's max roads |

## Display

| Size | Zoomed out, desktop | Zoomed out, phone | Picture size, normal | Picture size, `Lower resolution` |
|---|---|---|---|---|
| XS | Whole map | Whole map | 4.5 MP | 2.1 MP |
| S | Whole map | Whole map | 5.4 MP | 2.5 MP |
| M | Whole map | Nearly all | 6.4 MP | 3.0 MP |
| L | Whole map | About 92% | 7.5 MP | 3.5 MP |
| XL | Whole map | About 87% | 8.4 MP | 3.9 MP |

- Picture size is the largest drawing buffer at today's caps (`MAX_RES = 2.2`, `REDUCED_MAX_RES = 1.5` in `js/render/draw.js`). The whole world is drawn into it, so it grows with the map. The single 1440×810 world it replaces was 5.6 MP and 2.6 MP.
- The phone column assumes an 844-wide landscape screen and a minimum object scale of 0.55 screen pixels per world pixel. Both are placeholders.

## Rules

- **Granular complexity.** Pads and every chance rise a small step each level. Only the world size steps.
- **Margins.** As built: at least 150 on every edge (`MARGIN` in `js/config.js`; it was 120), and every exit gets one more straight cell of road, so the first bend is 240 from the edge at an exit and 180 at an entrance. The original idea of a margin per edge (240 / 150 / thin) needs the edges chosen before the roads are laid, which belongs to step 4.
- **Zoom in.** Stops at the same on-screen object size on every map, so a larger map has a larger zoom ratio.
- **Zoom out.** Stops when the whole map fits or objects reach a minimum on-screen size, whichever comes first. Desktops see the whole map; phones stop earlier on M, L and XL.
- **`Lower resolution`.** Same map and zoom limits at every level, only less sharp (up to about 54% fewer pixels). It is the answer for devices that struggle with the larger pictures.
- **Full clarity at max settings.** The resolution cap is not lowered on larger maps: the largest costs up to 1.5× the old picture size (decided 2026-12-06, when the largest was still 1920×1080 and 1.8×).
- **Efficiency.** Every step is built with performance, memory, device heat and battery in mind, and measured where it could cost more than today.
- **No added runtime retries.** The chances are met by design, not by regenerating until they are.
- **Look.** Same generators and art; maps for a given seed will differ from today's. Road ends get a longer straight run.

## Build order

Each step can ship by itself.

1. Per-map world size: the five sizes, zoom rules and per-edge margins. The world size is a fixed constant (`W`, `H` in `js/config.js`) used throughout, so this is the broadest change.
2. Config updated to the tables above (`mapOptionsFor` in `js/levels.js`); update `BALANCE.md`.
3. Measure entrances and exits against the chances table.
4. Only if step 3 still falls short: pick and reserve all entrance and exit spots first, lay the main road around them, connect each with the existing branch builders, and fall back to a plain shortest path through free cells when the road walker finds nothing. Fallback roads are straighter than normal ones.

## As built

- `WORLD_SIZES`, `setWorld`, `MARGIN`, `cellX` / `cellY` and `worldArea` in `js/config.js`; `W` and `H` are live values of the loaded map. `mapOptionsFor` in `js/levels.js` carries the size, pads, chances and the caps `maxEntries`, `maxExits`, `maxRoads`.
- The rolled number of entrances and exits is an exact target: a map gets no more than it rolled, and while one is still owed and the size's road cap allows, the layout adds a road for it and tries that road harder (no whole-map regeneration was added).
- A road's first bend after an entrance or before an exit is rounded with the rest of the road (the straight run through the margin, where the lair and the gate stand, stays exact).
- The main road's minimum length is about a fifth of the grid, capped at 36 cells, so the larger worlds leave their extra ground to the other roads.
- Scenery, animals, hills and grass blades are scattered in proportion to the world's area, and the scenery cache's memory budget grows in the same proportion.
- Zoom limits are in screen pixels per world pixel, so they mean the same size of things on every map. The smallest scale is the existing `MIN_ZOOM = 0.6` in `js/ui.js`; the most one can zoom in is worked out against the 1440×810 world.

Measured on 30 maps per level (got / aimed), **before the sizes were reduced**: S, M, L and XL were then 1440×810, 1600×900, 1760×990 and 1920×1080, so the larger sizes now have less room than these figures reflect and need measuring again:

| Level | Size | 2nd entrance | 3rd entrance | 2nd exit | 3rd exit | Pads | Main road length | Generation time (average / worst) |
|---|---|---|---|---|---|---|---|---|
| 20 | XS | 13% / 17% | – | 10% / 20% | – | 11 of 11 | 1,800 | 0.15 s / 0.5 s |
| 40 | S | 30% / 50% | – | 47% / 60% | – | 15 of 15 | 2,110 | 0.4 s / 1.1 s |
| 60 | M | 70% / 83% | – | 87% / 100% | – | 19 of 19 | 2,540 | 0.6 s / 1.2 s |
| 80 | L | 97% / 100% | 23% / 43% | 97% / 100% | – | 22 of 22 | 2,720 | 0.65 s / 1.4 s |
| 100 | XL | 100% / 100% | 63% / 85% | 100% / 100% | 50% / 50% | 26 of 26 | 2,850 | 0.8 s / 1.7 s |

- No generation errors, no fallback roads, every pad placed, no home on a road or off the map, every wet road point under a bridge.
- Before the change the main road was about 2,500 long at levels 1 to 20 and a level 20 map took about 0.17 s.
- Scenery cache on XL at full sharpness: 11 MB kept (8 MB on XS).
- Times were taken on the page's main thread in a desktop browser; the game generates in a worker.

## Open questions

- **Remaining shortfall.** Second entrances on S and M and third entrances on L and XL still come in under their targets. Step 4 is the fix.
- **Short early roads.** The main road on XS is about 28% shorter than it was at levels 1 to 20, so monsters reach home sooner there. Not rebalanced.

- **Cost of the larger pictures.** Accepted (see Rules), but worth reducing without losing clarity: drawing only the visible part of the map would keep the cost near today's on every size.
- **Off-screen cue.** A map that cannot be seen whole on a phone needs an edge arrow or minimap for a new wave or a leak.
- **Balance.** Longer roads favour towers; pads now reach 20 only at about level 65, where today they reach 20 by level 28. Waves and gold need a look.
- **Loading time.** Generation is measured above; the time to draw the larger ground picture is not.
- **Minimum object scale.** `MIN_ZOOM` is 0.6 as before; to be tuned by trying it on a real phone.
- **Thin margin** on edges without a road end: not built (see Margins).
