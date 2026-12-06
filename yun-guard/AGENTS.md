# Balance documentation

Whenever changing gameplay balance, update `BALANCE.md` in the same change. Document current values, tower and monster properties, counters, upgrade costs and behavior, and the reason for the change. Keep implemented mechanics separate from proposed designs. Update the player-facing README when its guidance changes.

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

# Tower sizes

`TOWER_SIZES` in `js/towers.js` declares how much room each tower's building takes up on screen (half its width and its height above the build spot) for every look: levels 1 to 3, and each specialization or ability that changes the building. The builders' scaffold is fitted to it. Nothing measures the artwork automatically, so whenever a tower's artwork changes size, or a tower type, specialization or building-changing ability is added, update its row in the same change, measuring the rendered building rather than estimating.
