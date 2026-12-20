import { ARMOR_CLASSES, DAMAGE_TYPES } from "./config.js";

// Class matchup and armor amount are independent. Penetration reduces only armor amount, never class resistance.
export function damageMultiplier(def, type, armorReduction = 0) {
  const armorClass = ARMOR_CLASSES[def.armorClass] || ARMOR_CLASSES.light;
  const attack = DAMAGE_TYPES[type];
  const armor = Math.max(0, Math.min(1, (def.armor || 0) - armorReduction));
  return (armorClass.multipliers[type] ?? 1) * (1 - armor * (attack?.armorFactor ?? 0));
}

// Every tower goes for the monsters its damage is best against. Of two monsters in reach, `suited` is positive when damage of this type hurts `a` more than
// `b`; `matchup` settles equals by which is further along the road. All tower targeting asks these, so the rule holds however monsters and towers are rebalanced.
export const suited = (type, a, b) => damageMultiplier(a.def, type) - damageMultiplier(b.def, type);
export const matchup = (type, a, b) => suited(type, a, b) || a.travelled - b.travelled;
