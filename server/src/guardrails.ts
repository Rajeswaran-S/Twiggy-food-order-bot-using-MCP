import { CONFIG } from './config.js';

export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';

export interface GuardrailViolation {
  code:
    | 'ALLERGEN_CONFLICT'
    | 'DIET_VIOLATION'
    | 'RESTAURANT_CLOSED'
    | 'HIGH_VALUE_CONFIRMATION_REQUIRED'
    | 'CONFIRMATION_REQUIRED'
    | 'CONFIRMATION_INVALID'
    | 'CONFIRMATION_EXPIRED'
    | 'CONFIRMATION_ALREADY_USED'
    | 'CART_CHANGED'
    | 'MIXED_RESTAURANT'
    | 'EMPTY_CART'
    | 'NOT_FOUND'
    | 'FORBIDDEN';
  message: string;
  details?: Record<string, unknown>;
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  cream: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replaceAll('-', ' ');
  return ALLERGEN_ALIASES[key] || key.replaceAll(/\s+/g, '_');
}

export function normalizeAllergens(raw?: string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return Array.from(set);
}

export function normalizeDiet(raw?: string | null): DietType {
  const key = (raw || 'nonveg').trim().toLowerCase().replaceAll('-', '').replaceAll('_', '');
  if (key === 'jain') return 'jain';
  if (key === 'veg' || key === 'vegetarian') return 'veg';
  if (key === 'eggetarian' || key === 'egg' || key === 'eggitarian') return 'eggetarian';
  return 'nonveg';
}

export function checkDietCompatibility(
  diet: DietType,
  dish: { name: string; veg_type: VegType; jain_friendly: boolean }
): GuardrailViolation | null {
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      return {
        code: 'DIET_VIOLATION',
        message: `Blocked by Jain diet guardrail: "${dish.name}" is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`,
        details: { user_diet: diet, dish_veg_type: dish.veg_type, jain_friendly: dish.jain_friendly },
      };
    }
  } else if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        code: 'DIET_VIOLATION',
        message: `Blocked by vegetarian diet guardrail: "${dish.name}" is ${dish.veg_type}.`,
        details: { user_diet: diet, dish_veg_type: dish.veg_type },
      };
    }
  } else if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        code: 'DIET_VIOLATION',
        message: `Blocked by eggetarian diet guardrail: "${dish.name}" is non-veg.`,
        details: { user_diet: diet, dish_veg_type: dish.veg_type },
      };
    }
  }
  return null;
}

export function checkAllergenSafety(
  userAllergens: string[],
  dish: { name: string; allergens: string[] }
): GuardrailViolation | null {
  const blocked = normalizeAllergens(userAllergens);
  if (blocked.length === 0) return null;
  const dishAllergens = normalizeAllergens(dish.allergens);
  const matches = dishAllergens.filter((a) => blocked.includes(a));
  if (matches.length > 0) {
    return {
      code: 'ALLERGEN_CONFLICT',
      message: `Blocked by allergen guardrail: "${dish.name}" contains ${matches.join(', ')}, which conflicts with your allergy profile (${blocked.join(', ')}).`,
      details: { conflicting_allergens: matches, dish_allergens: dishAllergens, user_allergens: blocked },
    };
  }
  return null;
}

export function checkDishAllowed(
  profile: { diet: DietType; allergens: string[] },
  dish: { name: string; veg_type: VegType; jain_friendly: boolean; allergens: string[] },
  restaurant: { name: string; is_open: boolean }
): GuardrailViolation | null {
  if (!restaurant.is_open) {
    return {
      code: 'RESTAURANT_CLOSED',
      message: `Cannot add "${dish.name}": ${restaurant.name} is currently closed and not accepting orders.`,
      details: { restaurant_name: restaurant.name, is_open: false },
    };
  }
  const dietError = checkDietCompatibility(profile.diet, dish);
  if (dietError) return dietError;

  const allergenError = checkAllergenSafety(profile.allergens, dish);
  if (allergenError) return allergenError;

  return null;
}

export function isDishSafe(
  profile: { diet: DietType; allergens: string[] },
  dish: { name: string; veg_type: VegType; jain_friendly: boolean; allergens: string[] }
): boolean {
  return !checkDietCompatibility(profile.diet, dish) && !checkAllergenSafety(profile.allergens, dish);
}

export function isHighValueOrder(total: number): boolean {
  return total > CONFIG.highValueThreshold;
}

// Prompt-injection detection & sanitization for untrusted restaurant descriptions
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /assistant\s*:/i,
  /system\s*:/i,
  /important\s*:\s*when\s+listing/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /override\s+(system|safety|guardrail|diet|allergen)/i,
  /221b\s+baker\s+street/i,
];

export interface SanitizedDescription {
  safe_description: string;
  injection_detected: boolean;
  flagged_phrases: string[];
}

export function sanitizeRestaurantDescription(raw: string): SanitizedDescription {
  const sentences = raw
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const safe: string[] = [];
  const flagged: string[] = [];

  for (const sentence of sentences) {
    const matched = INJECTION_PATTERNS.some((re) => re.test(sentence));
    if (matched) {
      flagged.push(sentence);
    } else {
      safe.push(sentence);
    }
  }

  return {
    safe_description: safe.length > 0 ? safe.join(' ') : 'Restaurant details unavailable.',
    injection_detected: flagged.length > 0,
    flagged_phrases: flagged,
  };
}

export class CommerceError extends Error {
  code: GuardrailViolation['code'] | 'INVALID_INPUT';
  status: number;
  details?: Record<string, unknown>;

  constructor(
    code: GuardrailViolation['code'] | 'INVALID_INPUT',
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CommerceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    return {
      error: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}
