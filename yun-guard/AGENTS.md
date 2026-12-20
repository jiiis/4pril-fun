# Balance documentation

Whenever changing gameplay balance, update `BALANCE.md` in the same change. Document current values, tower and monster properties, counters, upgrade costs and behavior, and the reason for the change. Keep implemented mechanics separate from proposed designs. Update the player-facing README when its guidance changes.

# Tower targeting

Towers prioritize the monsters they are good at. Every tower, crew, falcon and soldier that chooses a target does so through `matchup` (or `suited`) in `js/damage.js`: of the monsters in reach, the one its damage type hurts most, and among equals the one furthest along the road. This rule always applies:

- Any new tower, specialization or attack that picks a target must use it; do not write a new "furthest along" or "nearest" picker for a tower. A special preference (Quarry's support enemies, Cloud Monastery's flyers) may rank above it, never replace it.
- It is computed from `ARMOR_CLASSES` and `DAMAGE_TYPES`, so rebalancing monsters or towers needs no change to targeting. Do not hard-code which tower prefers which monster.

# UI spacing

Prefer multiples of 6px for new or adjusted margins and padding. Do not restyle unrelated existing spacing solely to follow this preference.

# Localization

All new or changed player-facing text must support both English (US) (`en-US`) and Simplified Chinese (`zh-CN`) in the same change. English source strings are catalog keys in `js/locales/zh-CN.js`; provide their Chinese translations there. Use `t(source, values)` from `js/i18n.js` for dynamic text and canvas labels, and `data-i18n` / `data-i18n-title` / `data-i18n-aria-label` / `data-i18n-alt` for static HTML in both entry pages. Inspector and radial markup is localized at its rendering boundary; add every new phrase or interpolated template to the catalog. Use named placeholders rather than concatenating translated sentences, and keep placeholders identical in both languages. Configuration display fields (`name`, `short`, `desc`, skill `descriptions`) are localized through `localizeDefinitions`; keep identifiers, URLs, storage keys and all gameplay values language-independent. Check both languages and phone-width layouts; switching language must preserve the map, level, selection and control availability.

Keep the brand names `Yun Guard` and `4pril.fun` in English in every locale, including logo text and image alt text.

# Outline preference

The approved reference for outlines is the archer tower in `js/render/archer.js` (its stone, timber, roof and crew). When asked to add or refine outlines on any object or unit, follow it unless explicitly directed otherwise:

- Colour: a darker shade of the piece's own colour, never black and never one outline colour shared across materials. Aim for about 55–70% of the fill's brightness in the same hue: stone `#b3aea2` is edged `#5f5a53`, timber `#a37858` is edged `#5e432e`, and each crew dress is edged with its own colour × 0.6. An outline belongs to the part it wraps and stays close to that part's colour: white and very pale fills take an edge only a little darker, about 85%, or the outline reads as too dark (the cow's white coat `#f5f5f5` is edged `#d2d2d2`, its pink muzzle `#f8bbd0` is edged `#dea5b8`), and one part's outline must not ring a neighbour of another colour (the white leg's grey edge stops short of the black hoof).
- Weight: in keeping with the size of the piece it wraps, before existing artwork/perspective scaling, never one weight for everything. Tower-sized pieces (40 world pixels and up) take 0.8–1 (stone 0.9, timber 0.85, roof 1, dress 0.8); a unit about 30 across takes about 0.55 on its body and 0.4–0.5 on its head and small parts (the cow). Go no thinner than about 0.4, so the edge stays crisp. A thin member drawn as a line gets its rim from a darker line laid underneath it, wider by the same weight on each side.
- Coverage: every solid piece of the silhouette, limbs, tails, ears and horns included. Draw the outlines of parts that tuck behind a body first, then the body over them, so no part is ringed where it joins another. Markings such as patches and spots are not outlined.
- Do not automatically restyle other objects or units without a request. The deer in `js/render/critters.js` keeps the earlier, softer outline (about 0.65, coat `#b07a3b` edged `#8f6332`) until asked.

# Colour palette

Coloured parts of buildings and people's clothing (roofs, flags, dresses and other outfits) take their colours from one approved palette of seven. The exact values live in `ROOFS` (fill, lines, outline) and `CREW_DRESSES` (the fill and a slightly lighter and a slightly darker cloth shade) in `js/render/archer.js`, in the same order; read them there rather than copying from here.

| Colour | Fill | Lines | Outline |
|---|---|---|---|
| Terracotta | `#c9503a` | `#a83f2d` | `#8f3626` |
| Slate blue | `#5f7f9c` | `#4d6a85` | `#3f566d` |
| Pine green | `#4f7a52` | `#3f6443` | `#325036` |
| Straw | `#d2a84a` | `#b58c36` | `#8f6d28` |
| Charcoal | `#6b6f78` | `#575b63` | `#44474e` |
| Teal | `#3f8f87` | `#327770` | `#285e59` |
| Ivory | `#e6dcc3` | `#cdbf9d` | `#9c8c68` |

- One building shares one colour: its roof, its flag and its people's outfits all take the same entry (an archer tower's single `looks.roof` roll picks all three).
- New artwork (tower redesigns, outfits, banners) picks from these seven. Do not add brighter or more saturated colours; a new colour must be muted, read as a real material or dye, and be shown as a mock before it is coded.
- Outlines of cloth follow the outline rules above (each dress is edged with its own colour × 0.6).

# Tower sizes

`TOWER_SIZES` in `js/towers.js` declares how much room each tower's building takes up on screen (half its width and its height above the build spot) for every look: levels 1 to 3, and each specialization or ability that changes the building. The builders' scaffold is fitted to it. Nothing measures the artwork automatically, so whenever a tower's artwork changes size, or a tower type, specialization or building-changing ability is added, update its row in the same change, measuring the rendered building rather than estimating.

# Tower foot growth

The grass and leaves against a tower's foot grow with its base tier: almost none at tier 1 (so the foot itself shows), about half at tier 2, the full growth at tier 3 and on every specialization. `footGrowth` in `js/render/towers.js` holds the amounts and passes them to `footingOver` as `thin`. Apply it to each tower type when its artwork is redesigned (the archer tower is done; the others still draw full growth at every tier).

# Shadow sizes

Things that stand up from the ground throw a shadow sized from the thing itself, by one shared measure: `standingShadow(c, x, y, half, height)` in `js/render/gfx.js`, given half the thing's width and its height. Two things as tall and as broad throw shadows as large (an archer tower about as tall as a tree throws about the same shadow), and a taller tier or specialization throws a larger one.

- Towers: `drawTower` passes each look's `TOWER_SIZES` row, so every tier, specialization and new tower type is covered as long as its row matches the artwork (see "Tower sizes").
- Trees: `12 * s` half-width and `40 * s` height.
- New standing scenery or buildings: call `standingShadow` with their real size instead of typing shadow radii by hand. To change how large shadows are overall, change the measure inside `standingShadow`, never one caller.
- Still set by hand with `shadow(...)`: the home castles, gates, bushes, rocks, monsters, soldiers and the legend. Move one to `standingShadow` when its artwork is reworked.

# Tower sides

When a tower's artwork has a side to it (a ladder off one end, a pole or outrigger on one side), it is built the other way round whenever the road lies nearer its right-hand side than its left, however far off. `clearSide` in `js/towers.js` is the one rule: it applies to the base archer tower's ladder at tiers 2 and 3, to the Thornweavers' cart, and to every future tower redesign that can be built either way round. Do not add a second rule or a distance threshold. Being built the other way round means laying the parts out on the other side in the same viewpoint (see "Building viewpoint"), never mirroring the picture; anything gameplay reads from the layout (crew positions, shot origins) follows it.

# Building viewpoint

Buildings (home castles, gates, towers) are drawn as seen a little from above and from the right. The approved reference is the stone castle and its gate posts (`drawCastle` and `drawStoneGate` in `js/render/background.js`). Follow it for new or reworked buildings unless explicitly directed otherwise:

- Tilt: gentle. A horizontal ring flattens to about 0.16 of its radius (`T = 0.16` in the castle; the temple uses `PAGODA_TILT = 0.145`). Do not go steeper.
- Slant: 30 degrees from vertical on every building and on each post's own top and sides (pairs of posts across a road lean less, see below). Whatever runs back from the viewer runs up the screen and to the right, `SLANT` (`tan 30°`, about 0.577) right for every 1 up; `SLANT` lives in `js/config.js` and every such offset is derived from it, never typed as a number. A wall or post top runs back `D = 4` up and `D * SLANT` right; the castle's platform `PD = 7` up and `PD * SLANT` right. What runs toward the viewer runs down and to the left at the same angle (the drawbridge).
- Pairs of posts either side of a road (gate posts, the lair's skull stakes) lean the same way but gently: the post farther up the screen stands `POST_SLANT` (12 degrees, not the buildings' 30) to the right for every 1 it is higher (`postPair` in `js/map.js`, used both to draw the posts and to reserve room for them when the map is generated). A post never stands on the road: where a bend is in the way it leans only as far as keeps it on the bank. Anything strung between the posts (rope, banner) follows them.
- Faces: every square part shows three faces: its front (lit on the left, darkening to the right), its top (pale, `#c6c2b7`) and its right-hand side in shade (`#625e57`; `#55514b` on merlons and plinths). The left-hand side never shows. 
- Round parts look the same from either side: courses, feet and eaves curve as front half-ellipses at the tilt above. Only what sits on them shifts: on a round tower the front lies left of the middle, so its arrow slits sit 3 left of centre on a radius of 12 and are narrowed to 0.85.
- Openings cut through a wall show its thickness: a shaded reveal down the left-hand side (`#7b776f`) and a pale sill along the bottom (`#bdb9ae`).
- Parapets: two rows of merlons, a far row in shade (`#8d8981`) at the back edge of the top and a near row at the front edge, with the walk showing between them. Each merlon is a small block 3 wide and 5 tall with its own top and right-hand side, spaced about 6.5 apart. The near row is drawn before the wall face, so it stands behind the wall's top edge.
- Stacking: an upper part stands wholly on the top of the part below it, clear of both rows of merlons, and casts a soft shadow on it (the castle's central tower on the wall's platform). Parts that stand out from a wall (the gatehouse) show their own top and side in front of it.
- Live details drawn each frame in `js/render/draw.js` (banners, pennants, torches, lanterns, glints) are anchored to the artwork: move them whenever the part they sit on moves. The castle's central tower stands `KEEP_DX` (1.5) right of centre and `KEEP_TOP` (76) high, and its banner follows.
- Outlines and stone lines follow the outline preference above; all grey stonework shares `STONE_EDGE` and `STONE_LINE`.

Status: the stone castle and stone gate posts follow this in full. The Temple of Heaven is round, so its rings and roofs look the same from any side; its front (the middle door and main stair) is turned `PAGODA_TURN` (30 degrees) to the left and a second stair shows on the right. The temple's gate follows it: its stone bases show their right-hand side and its roof leans back to the right; where its posts stand one behind the other (a side-to-side road) the crossbeam and one long roof run back from the near post to the far one. The palace follows it too: its main block has a terrace roof between two scalloped parapets, its drum stands on the terrace, its minarets, balconies and step show their right-hand sides, its arches show their reveals and sills, and its domes and fountain curve at the tilt. Its Moorish gate follows it as well: each post shows its right-hand side and the tops of its base and cap, the arch over a level pair shows its top running back and its thickness inside on the left, and where the posts stand one behind the other the arch runs back from the near post to the far one as a humped band.

# Depth scale

Near things are drawn bigger and far ones smaller. Everything on the map is scaled by `depthScale(y)` (`js/config.js`) at its own height on the screen: full size at the bottom edge shrinking in a straight line to 0.75 at the top (`DEPTH_NEAR = 1`, `DEPTH_FAR = 0.75`). It is drawing only: ranges, speeds and damage are the same everywhere on the map.

- Follows it: roads and their banks, rivers, bridges, build pads, towers, monsters, soldiers, legends, animals, birds, scenery, the lair, gate posts with their torches, lanterns, rope and banner, and the home castles (`fullScale` in `js/map.js` is a castle's size where the scale is 1; a castle never gets smaller than `homeMin`, however far away it stands). Trees follow it only 60% of the way (`decoScale`), so a wood at the top is not stunted.
- A new thing that stands on the map is scaled about its feet by `depthScale` at its foot, and whatever is drawn live on top of it (flames, flags, glints) uses the same scale.
- Map generation works with the drawn sizes: `roadDistance(p)` already allows for the road's width at that height, so compare it with `ROAD_EDGE` as before; use `roadSpread(y)` and `gateSpan(y)` where a distance is measured from a road's centre line, and multiply a thing's own radius by `depthScale`.
- Not scaled yet: the small details painted into the ground (pebbles, tufts, ruts, the chevrons at gates and lairs), shots and effects in flight, and range rings.

