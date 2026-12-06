# Balance documentation

Whenever changing gameplay balance, update `BALANCE.md` in the same change. Document current values, tower and monster properties, counters, upgrade costs and behavior, and the reason for the change. Keep implemented mechanics separate from proposed designs. Update the player-facing README when its guidance changes.

# UI spacing

Prefer multiples of 6px for new or adjusted margins and padding. Do not restyle unrelated existing spacing solely to follow this preference.

# Localization

All new or changed player-facing text must support both English (US) (`en-US`) and Simplified Chinese (`zh-CN`) in the same change. English source strings are catalog keys in `js/locales/zh-CN.js`; provide their Chinese translations there. Use `t(source, values)` from `js/i18n.js` for dynamic text and canvas labels, and `data-i18n` / `data-i18n-title` / `data-i18n-aria-label` / `data-i18n-alt` for static HTML in both entry pages. Inspector and radial markup is localized at its rendering boundary; add every new phrase or interpolated template to the catalog. Use named placeholders rather than concatenating translated sentences, and keep placeholders identical in both languages. Configuration display fields (`name`, `short`, `desc`, skill `descriptions`) are localized through `localizeDefinitions`; keep identifiers, URLs, storage keys and all gameplay values language-independent. Check both languages and phone-width layouts; switching language must preserve the map, level, selection and control availability.

Keep the brand names `Yun Guard` and `4pril.fun` in English in every locale, including logo text and image alt text.

# Unit outline preference

When asked to add or refine outlines on units, use the approved deer outline in `js/render/critters.js` as the default reference unless explicitly directed otherwise: subtle, coat-relative color contrast, about 0.65 world-pixel strokes on main shapes and 0.55 on small details, before existing artwork/perspective scaling. The deer uses coat `#b07a3b` and outline `#8f6332`; adapt the color to each unit rather than reusing brown. Outline the whole outer silhouette, legs and tail included, without internal borders at connected body parts. Do not automatically restyle other units without a request.

# Tower sizes

`TOWER_SIZES` in `js/towers.js` declares how much room each tower's building takes up on screen (half its width and its height above the build spot) for every look: levels 1 to 3, and each specialization or ability that changes the building. The builders' scaffold is fitted to it. Nothing measures the artwork automatically, so whenever a tower's artwork changes size, or a tower type, specialization or building-changing ability is added, update its row in the same change, measuring the rendered building rather than estimating.
