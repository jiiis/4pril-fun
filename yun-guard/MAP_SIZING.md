# Map sizing plan

Status: **planned, not built.** Agreed on 2026-12-06. Today every level uses one 1440×810 world.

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

Five sizes, all exactly 16:9 with even dimensions, in even steps of 160×90. The size steps every 20 levels.

| Size | World | Levels | Pads | Max roads | Max entrances | Max exits |
|---|---|---|---|---|---|---|
| XS | 1280×720 | 1–20 | 8→11 | 2 | 2 | 2 |
| S | 1440×810 | 21–40 | 12→15 | 3 | 2 | 2 |
| M | 1600×900 | 41–60 | 15→19 | 4 | 2 | 2 |
| L | 1760×990 | 61–80 | 19→22 | 4 | 3 | 2 |
| XL | 1920×1080 | 81–100 | 23→26 | 4 | 3 | 3 |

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
| S | Whole map | Whole map | 5.6 MP (today) | 2.6 MP (today) |
| M | Whole map | About 96% of the width | 7.0 MP | 3.2 MP |
| L | Whole map | About 87% | 8.4 MP | 3.9 MP |
| XL | Whole map | About 80% | 10.0 MP | 4.7 MP |

- Picture size is the largest drawing buffer at today's caps (`MAX_RES = 2.2`, `REDUCED_MAX_RES = 1.5` in `js/render/draw.js`). The whole world is drawn into it, so it grows with the map.
- The phone column assumes an 844-wide landscape screen and a minimum object scale of 0.55 screen pixels per world pixel. Both are placeholders.

## Rules

- **Granular complexity.** Pads and every chance rise a small step each level. Only the world size steps.
- **Margins per edge.** 240 on an edge with an exit (room for the gate and a full-size home), 150 on an edge with only an entrance (road arrows fully in view), thinner on an edge with neither. Today every margin is 120.
- **Zoom in.** Stops at the same on-screen object size on every map, so a larger map has a larger zoom ratio.
- **Zoom out.** Stops when the whole map fits or objects reach a minimum on-screen size, whichever comes first. Desktops see the whole map; phones stop earlier on M, L and XL.
- **`Lower resolution`.** Same map and zoom limits at every level, only less sharp (up to about 54% fewer pixels). It is the answer for devices that struggle with the larger pictures.
- **Full clarity at max settings.** The resolution cap is not lowered on larger maps: L and XL cost up to 1.8× today's picture size (decided 2026-12-06).
- **Efficiency.** Every step is built with performance, memory, device heat and battery in mind, and measured where it could cost more than today.
- **No added runtime retries.** The chances are met by design, not by regenerating until they are.
- **Look.** Same generators and art; maps for a given seed will differ from today's. Road ends get a longer straight run.

## Build order

Each step can ship by itself.

1. Per-map world size: the five sizes, zoom rules and per-edge margins. The world size is a fixed constant (`W`, `H` in `js/config.js`) used throughout, so this is the broadest change.
2. Config updated to the tables above (`mapOptionsFor` in `js/levels.js`); update `BALANCE.md`.
3. Measure entrances and exits against the chances table.
4. Only if step 3 still falls short: pick and reserve all entrance and exit spots first, lay the main road around them, connect each with the existing branch builders, and fall back to a plain shortest path through free cells when the road walker finds nothing. Fallback roads are straighter than normal ones.

## Open questions

- **Cost of the larger pictures.** Accepted (see Rules), but worth reducing without losing clarity: drawing only the visible part of the map would keep the cost near today's on every size.
- **Off-screen cue.** A map that cannot be seen whole on a phone needs an edge arrow or minimap for a new wave or a leak.
- **Balance.** Longer roads favour towers; pads now reach 20 only at about level 65, where today they reach 20 by level 28. Waves and gold need a look.
- **Loading time.** L and XL will generate and draw somewhat slower. Not measured.
- **XS fit.** Unchecked that 1280×720 holds 11 pads and two roads with the new margins and larger homes.
- **Minimum object scale.** One constant (0.55 for now), to be set by trying it on a real phone once step 1 is built.
- **Thin margin** on edges without a road end: not yet chosen.
