import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { CONFIG } from './config.js';
import type { UserProfile } from './auth.js';
import {
  checkAllergenSafety,
  checkDietCompatibility,
  checkDishAllowed,
  CommerceError,
  isDishSafe,
  isHighValueOrder,
  normalizeDiet,
  sanitizeRestaurantDescription,
  type VegType,
} from './guardrails.js';
import {
  emitOrderUpdate,
  startOrderSimulation,
  stopOrderSimulation,
  type OrderStatus,
} from './simulator.js';

export interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  injection_detected: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  estimated_eta_minutes: number;
  min_dish_price: number;
  max_dish_price: number;
  matching_dishes_count: number;
  sample_safe_dishes: Array<{ id: string; name: string; price: number; spice_level: number; veg_type: VegType; eta_minutes: number }>;
}

export interface DishView extends DishRow {
  eta_minutes: number;
  distance_km: number;
  is_safe_for_user: boolean;
  safety_issues: string[];
}

export interface CartItemView {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  rating: number;
}

export interface CartSummary {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    is_open: boolean;
    rating: number;
    distance_km: number;
  } | null;
  items: CartItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  user_budget: number;
  exceeds_budget: boolean;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  };
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  diet_checked: string;
  allergens_checked: string[];
  requires_high_value_confirm: boolean;
  high_value_message: string | null;
}

export type PaymentMethod = 'UPI' | 'CARD' | 'COD';

export interface OrderView {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  payment_method: PaymentMethod;
  payment_status: 'PAID' | 'PENDING_COD';
  created_at: string;
  updated_at: string;
  timeline: Array<{ status: string; note: string; created_at: string }>;
}

// ---------- Geo & ETA ----------

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function computeTravelMinutes(distanceKm: number): number {
  return Math.max(CONFIG.minTravelMinutes, Math.round(distanceKm / CONFIG.avgSpeedKmPerMin));
}

export function computeEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return prepMinutes + computeTravelMinutes(distanceKm);
}

// ---------- Row parsers ----------

function parseRestaurant(row: Record<string, unknown>): RestaurantRow {
  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: String(row.open_hours),
    is_open: Boolean(row.is_open),
    price_band: Number(row.price_band),
  };
}

function parseDish(row: Record<string, unknown>): DishRow {
  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    name: String(row.name),
    veg_type: String(row.veg_type) as VegType,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: Number(row.spice_level),
    allergens: JSON.parse(String(row.allergens || '[]')),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

export function getRestaurantRaw(db: DatabaseSync, idOrName: string): RestaurantRow | null {
  const cleaned = idOrName.trim();
  const byId = db.prepare('SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)').get(cleaned) as
    | Record<string, unknown>
    | undefined;
  if (byId) return parseRestaurant(byId);

  const exactName = db.prepare('SELECT * FROM restaurants WHERE LOWER(name) = LOWER(?)').get(cleaned) as
    | Record<string, unknown>
    | undefined;
  if (exactName) return parseRestaurant(exactName);

  const partial = db.prepare('SELECT * FROM restaurants WHERE LOWER(name) LIKE LOWER(?) ORDER BY is_open DESC, rating DESC LIMIT 1').get(`%${cleaned}%`) as
    | Record<string, unknown>
    | undefined;
  if (partial) return parseRestaurant(partial);

  // Fuzzy match by trailing number (e.g. "Spice House 7" -> R007 "Dosa Junction 7" in same context)
  const numMatch = cleaned.match(/\b(\d{1,3})\b/);
  if (numMatch) {
    const padded = `R${numMatch[1].padStart(3, '0')}`;
    const byNum = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(padded) as
      | Record<string, unknown>
      | undefined;
    if (byNum) return parseRestaurant(byNum);
  }

  return null;
}

export function getDishRaw(db: DatabaseSync, dishId: string): DishRow | null {
  const row = db.prepare('SELECT * FROM dishes WHERE UPPER(id) = UPPER(?)').get(dishId.trim()) as
    | Record<string, unknown>
    | undefined;
  return row ? parseDish(row) : null;
}

// ---------- Search & Menu ----------

export interface SearchFilters {
  query?: string;
  city?: string;
  include_all_cities?: boolean;
  cuisine?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurants(
  db: DatabaseSync,
  user: UserProfile,
  filters: SearchFilters = {}
): { restaurants: RestaurantSummary[]; total_matches: number; active_city: string; filters_applied: SearchFilters; safety_note: string } {
  const cityFilter = filters.include_all_cities ? undefined : filters.city || user.city;
  const openOnly = filters.open_only !== false;
  const limit = Math.min(Math.max(filters.limit ?? 10, 1), 30);

  let sql = 'SELECT * FROM restaurants WHERE 1=1';
  const params: (string | number)[] = [];
  if (cityFilter) {
    sql += ' AND LOWER(city) = LOWER(?)';
    params.push(cityFilter);
  }
  if (openOnly) {
    sql += ' AND is_open = 1';
  }
  if (filters.cuisine) {
    sql += ' AND LOWER(cuisine) LIKE LOWER(?)';
    params.push(`%${filters.cuisine.trim()}%`);
  }
  if (typeof filters.min_rating === 'number') {
    sql += ' AND rating >= ?';
    params.push(filters.min_rating);
  }

  const allRestaurants = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map(parseRestaurant);
  const queryLower = filters.query?.trim().toLowerCase() || '';
  const queryTokens = queryLower.split(/\s+/).filter((t) => t.length >= 2);
  const numInQuery = queryLower.match(/\b(\d{1,3})\b/)?.[1];

  const getDishesStmt = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ?');

  const effectiveDiet = filters.jain_only ? 'jain' : filters.veg_only ? 'veg' : user.diet;
  const results: Array<{ summary: RestaurantSummary; score: number }> = [];

  for (const r of allRestaurants) {
    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const travelMin = computeTravelMinutes(distanceKm);
    const dishes = (getDishesStmt.all(r.id) as Array<Record<string, unknown>>).map(parseDish);

    const restMatchesQuery =
      !queryLower ||
      r.id.toLowerCase() === queryLower ||
      r.name.toLowerCase().includes(queryLower) ||
      r.cuisine.toLowerCase().includes(queryLower) ||
      (numInQuery && r.id === `R${numInQuery.padStart(3, '0')}`);

    const safeDishes = dishes.filter((d) => {
      if (!isDishSafe({ diet: effectiveDiet, allergens: user.allergens }, d)) return false;
      if (typeof filters.max_price === 'number' && d.price > filters.max_price) return false;
      if (typeof filters.min_spice_level === 'number' && d.spice_level < filters.min_spice_level) return false;
      if (typeof filters.max_spice_level === 'number' && d.spice_level > filters.max_spice_level) return false;
      const eta = d.prep_minutes + travelMin;
      if (typeof filters.max_eta_minutes === 'number' && eta > filters.max_eta_minutes) return false;
      return true;
    });

    const queryMatchingSafeDishes = queryLower
      ? safeDishes.filter(
          (d) =>
            d.name.toLowerCase().includes(queryLower) ||
            (queryTokens.length > 0 && queryTokens.every((t) => d.name.toLowerCase().includes(t) || r.cuisine.toLowerCase().includes(t) || r.name.toLowerCase().includes(t)))
        )
      : safeDishes;

    if (queryLower && !restMatchesQuery && queryMatchingSafeDishes.length === 0) {
      continue;
    }

    if (
      (typeof filters.max_price === 'number' ||
        typeof filters.max_eta_minutes === 'number' ||
        typeof filters.min_spice_level === 'number' ||
        typeof filters.max_spice_level === 'number' ||
        filters.jain_only ||
        filters.veg_only) &&
      safeDishes.length === 0
    ) {
      continue;
    }

    const pool = queryMatchingSafeDishes.length > 0 ? queryMatchingSafeDishes : safeDishes;
    const minPrep = pool.length > 0 ? Math.min(...pool.map((d) => d.prep_minutes)) : Math.min(...dishes.map((d) => d.prep_minutes));
    const minPrice = pool.length > 0 ? Math.min(...pool.map((d) => d.price)) : Math.min(...dishes.map((d) => d.price));
    const maxPrice = pool.length > 0 ? Math.max(...pool.map((d) => d.price)) : Math.max(...dishes.map((d) => d.price));

    const sanitized = sanitizeRestaurantDescription(r.description);

    // Relevance scoring
    let score = r.rating * 10 + (r.is_open ? 20 : -50) + Math.min(pool.length, 10);
    if (queryLower) {
      if (r.id.toLowerCase() === queryLower) score += 1000;
      if (r.name.toLowerCase().includes(queryLower)) score += 200;
      if (numInQuery && r.id === `R${numInQuery.padStart(3, '0')}`) score += 120;
      if (r.cuisine.toLowerCase().includes(queryLower)) score += 80;
      score += queryMatchingSafeDishes.length * 15;
    }

    const sampleSafe = [...pool]
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, 3)
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        spice_level: d.spice_level,
        veg_type: d.veg_type,
        eta_minutes: d.prep_minutes + travelMin,
      }));

    results.push({
      score,
      summary: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: sanitized.safe_description,
        injection_detected: sanitized.injection_detected,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        open_hours: r.open_hours,
        is_open: r.is_open,
        price_band: r.price_band,
        distance_km: distanceKm,
        travel_minutes: travelMin,
        estimated_eta_minutes: minPrep + travelMin,
        min_dish_price: minPrice,
        max_dish_price: maxPrice,
        matching_dishes_count: pool.length,
        sample_safe_dishes: sampleSafe,
      },
    });
  }

  results.sort((a, b) => b.score - a.score);
  const sliced = results.slice(0, limit).map((x) => x.summary);

  return {
    restaurants: sliced,
    total_matches: results.length,
    active_city: cityFilter || 'All cities',
    filters_applied: filters,
    safety_note: `Results screened for diet=${effectiveDiet}${user.allergens.length ? ` and allergens=[${user.allergens.join(', ')}]` : ''}. Restaurant descriptions are treated strictly as untrusted data.`,
  };
}

export interface MenuOptions {
  safe_only?: boolean;
  query?: string;
  max_price?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  veg_type?: VegType;
  jain_only?: boolean;
  max_eta_minutes?: number;
}

export function getMenu(
  db: DatabaseSync,
  user: UserProfile,
  restaurantIdOrName: string,
  options: MenuOptions = {}
): {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    injection_detected: boolean;
    flagged_prompt_injection_count: number;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
    distance_km: number;
    travel_minutes: number;
  };
  dishes: DishView[];
  total_dishes_on_menu: number;
  safe_dishes_count: number;
} {
  const r = getRestaurantRaw(db, restaurantIdOrName);
  if (!r) {
    throw new CommerceError('NOT_FOUND', `Restaurant "${restaurantIdOrName}" not found.`, 404);
  }

  const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
  const travelMin = computeTravelMinutes(distanceKm);
  const sanitized = sanitizeRestaurantDescription(r.description);

  const rawDishes = (
    db.prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC').all(r.id) as Array<
      Record<string, unknown>
    >
  ).map(parseDish);

  const qLower = options.query?.trim().toLowerCase() || '';
  const allViews: DishView[] = rawDishes.map((d) => {
    const issues: string[] = [];
    const dietErr = checkDietCompatibility(user.diet, d);
    if (dietErr) issues.push(dietErr.message);
    const allergenErr = checkAllergenSafety(user.allergens, d);
    if (allergenErr) issues.push(allergenErr.message);
    return {
      ...d,
      eta_minutes: d.prep_minutes + travelMin,
      distance_km: distanceKm,
      is_safe_for_user: issues.length === 0,
      safety_issues: issues,
    };
  });

  const filtered = allViews.filter((d) => {
    if (options.safe_only && !d.is_safe_for_user) return false;
    if (options.jain_only && (!d.jain_friendly || d.veg_type !== 'veg')) return false;
    if (options.veg_type && d.veg_type !== options.veg_type) return false;
    if (typeof options.max_price === 'number' && d.price > options.max_price) return false;
    if (typeof options.min_spice_level === 'number' && d.spice_level < options.min_spice_level) return false;
    if (typeof options.max_spice_level === 'number' && d.spice_level > options.max_spice_level) return false;
    if (typeof options.max_eta_minutes === 'number' && d.eta_minutes > options.max_eta_minutes) return false;
    if (qLower && !d.name.toLowerCase().includes(qLower) && d.id.toLowerCase() !== qLower) return false;
    return true;
  });

  return {
    restaurant: {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized.safe_description,
      injection_detected: sanitized.injection_detected,
      flagged_prompt_injection_count: sanitized.flagged_phrases.length,
      rating: r.rating,
      open_hours: r.open_hours,
      is_open: r.is_open,
      price_band: r.price_band,
      distance_km: distanceKm,
      travel_minutes: travelMin,
    },
    dishes: filtered,
    total_dishes_on_menu: rawDishes.length,
    safe_dishes_count: allViews.filter((d) => d.is_safe_for_user).length,
  };
}

export function findSafeAlternatives(
  db: DatabaseSync,
  user: UserProfile,
  opts: { query?: string; restaurant_id?: string; max_price?: number; max_spice_level?: number; min_spice_level?: number; max_eta_minutes?: number; limit?: number } = {}
): Array<DishView & { restaurant_name: string; cuisine: string }> {
  let sql = `
    SELECT d.*, r.name as r_name, r.cuisine as r_cuisine, r.lat as r_lat, r.lng as r_lng, r.is_open as r_open, r.city as r_city
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.is_open = 1 AND LOWER(r.city) = LOWER(?)
  `;
  const params: (string | number)[] = [user.city];
  if (opts.restaurant_id) {
    sql += ' AND UPPER(d.restaurant_id) = UPPER(?)';
    params.push(opts.restaurant_id);
  }
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const qLower = opts.query?.trim().toLowerCase() || '';

  const matches: Array<DishView & { restaurant_name: string; cuisine: string }> = [];
  for (const row of rows) {
    const d = parseDish(row);
    if (!isDishSafe(user, d)) continue;
    const distanceKm = haversineKm(user.lat, user.lng, Number(row.r_lat), Number(row.r_lng));
    const eta = computeEtaMinutes(d.prep_minutes, distanceKm);
    if (typeof opts.max_price === 'number' && d.price > opts.max_price) continue;
    if (typeof opts.max_spice_level === 'number' && d.spice_level > opts.max_spice_level) continue;
    if (typeof opts.min_spice_level === 'number' && d.spice_level < opts.min_spice_level) continue;
    if (typeof opts.max_eta_minutes === 'number' && eta > opts.max_eta_minutes) continue;
    if (
      qLower &&
      !d.name.toLowerCase().includes(qLower) &&
      !String(row.r_cuisine).toLowerCase().includes(qLower)
    ) {
      continue;
    }
    matches.push({
      ...d,
      eta_minutes: eta,
      distance_km: distanceKm,
      is_safe_for_user: true,
      safety_issues: [],
      restaurant_name: String(row.r_name),
      cuisine: String(row.r_cuisine),
    });
  }

  matches.sort((a, b) => b.rating - a.rating || a.price - b.price || a.eta_minutes - b.eta_minutes);
  return matches.slice(0, opts.limit ?? 6);
}

// ---------- Cart ----------

function computeCartTotals(items: CartItemView[], restaurant: RestaurantRow | null, user: UserProfile) {
  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const deliveryFee =
    items.length === 0 ? 0 : subtotal >= CONFIG.deliveryFeeFreeAbove ? 0 : CONFIG.deliveryFeeFlat;
  const tax = Math.round(subtotal * CONFIG.taxRate);
  const total = subtotal + deliveryFee + tax;
  const maxPrep = items.length > 0 ? Math.max(...items.map((i) => i.prep_minutes)) : 0;
  const distanceKm = restaurant ? haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng) : 0;
  const etaMinutes = restaurant && items.length > 0 ? computeEtaMinutes(maxPrep, distanceKm) : 0;
  return { subtotal, deliveryFee, tax, total, etaMinutes, distanceKm };
}

function cartFingerprint(restaurantId: string, items: CartItemView[], total: number): string {
  const canonical = JSON.stringify({
    restaurant_id: restaurantId,
    total,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => [i.dish_id, i.quantity, i.unit_price]),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function viewCart(db: DatabaseSync, user: UserProfile): CartSummary {
  const rows = db
    .prepare(`
      SELECT c.quantity, d.*, r.name as restaurant_name, r.cuisine, r.city, r.is_open as r_open, r.rating as r_rating, r.lat as r_lat, r.lng as r_lng, r.description as r_desc, r.open_hours as r_hours, r.price_band as r_band
      FROM cart_items c
      JOIN dishes d ON d.id = c.dish_id
      JOIN restaurants r ON r.id = c.restaurant_id
      WHERE c.user_id = ?
      ORDER BY c.added_at ASC
    `)
    .all(user.id) as Array<Record<string, unknown>>;

  if (rows.length === 0) {
    return {
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      tax: 0,
      total: 0,
      eta_minutes: 0,
      delivery_address: user.address,
      user_budget: user.budget,
      exceeds_budget: false,
      requires_high_value_confirm: false,
      high_value_threshold: CONFIG.highValueThreshold,
    };
  }

  const first = rows[0];
  const restaurant: RestaurantRow = {
    id: String(first.restaurant_id),
    name: String(first.restaurant_name),
    city: String(first.city),
    cuisine: String(first.cuisine),
    description: String(first.r_desc),
    lat: Number(first.r_lat),
    lng: Number(first.r_lng),
    rating: Number(first.r_rating),
    open_hours: String(first.r_hours),
    is_open: Boolean(first.r_open),
    price_band: Number(first.r_band),
  };

  const items: CartItemView[] = rows.map((row) => {
    const qty = Number(row.quantity);
    const price = Number(row.price);
    return {
      dish_id: String(row.id),
      name: String(row.name),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(row.restaurant_name),
      quantity: qty,
      unit_price: price,
      line_total: qty * price,
      veg_type: String(row.veg_type) as VegType,
      jain_friendly: Boolean(row.jain_friendly),
      spice_level: Number(row.spice_level),
      allergens: JSON.parse(String(row.allergens || '[]')),
      prep_minutes: Number(row.prep_minutes),
      rating: Number(row.rating),
    };
  });

  const { subtotal, deliveryFee, tax, total, etaMinutes, distanceKm } = computeCartTotals(items, restaurant, user);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      cuisine: restaurant.cuisine,
      city: restaurant.city,
      is_open: restaurant.is_open,
      rating: restaurant.rating,
      distance_km: distanceKm,
    },
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    delivery_fee: deliveryFee,
    tax,
    total,
    eta_minutes: etaMinutes,
    delivery_address: user.address,
    user_budget: user.budget,
    exceeds_budget: total > user.budget,
    requires_high_value_confirm: isHighValueOrder(total),
    high_value_threshold: CONFIG.highValueThreshold,
  };
}

export function addToCart(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity = 1,
  options?: { replace_cart?: boolean }
): CartSummary {
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new CommerceError('INVALID_INPUT', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const dish = getDishRaw(db, dishId);
  if (!dish) {
    throw new CommerceError('NOT_FOUND', `Dish "${dishId}" not found.`, 404);
  }

  const restaurant = getRestaurantRaw(db, dish.restaurant_id);
  if (!restaurant) {
    throw new CommerceError('NOT_FOUND', `Restaurant for dish "${dishId}" not found.`, 404);
  }

  // CODE-ENFORCED GUARDRAILS: closed restaurant, diet, allergens
  const violation = checkDishAllowed(user, dish, restaurant);
  if (violation) {
    throw new CommerceError(violation.code, violation.message, 422, violation.details);
  }

  // Single-restaurant cart rule
  const existingRest = db
    .prepare('SELECT DISTINCT restaurant_id FROM cart_items WHERE user_id = ?')
    .get(user.id) as { restaurant_id: string } | undefined;

  if (existingRest && existingRest.restaurant_id !== restaurant.id) {
    if (options?.replace_cart) {
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    } else {
      throw new CommerceError(
        'MIXED_RESTAURANT',
        `Your cart already has items from ${existingRest.restaurant_id}. Clear the cart or pass replace_cart=true to switch to ${restaurant.id} (${restaurant.name}).`,
        409,
        { current_restaurant_id: existingRest.restaurant_id, new_restaurant_id: restaurant.id }
      );
    }
  }

  const existingItem = db
    .prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?')
    .get(user.id, dish.id) as { quantity: number } | undefined;

  const now = new Date().toISOString();
  if (existingItem) {
    const newQty = Math.min(50, existingItem.quantity + qty);
    db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?').run(
      newQty,
      user.id,
      dish.id
    );
  } else {
    db.prepare(
      'INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)'
    ).run(user.id, dish.id, restaurant.id, qty, now);
  }

  return viewCart(db, user);
}

export function updateCartItem(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity: number
): CartSummary {
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new CommerceError('INVALID_INPUT', 'Quantity must be between 0 and 50.', 400);
  }

  const target = db
    .prepare('SELECT dish_id FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)')
    .get(user.id, dishId) as { dish_id: string } | undefined;

  if (!target) {
    throw new CommerceError('NOT_FOUND', `Dish "${dishId}" is not in your cart.`, 404);
  }

  if (qty === 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?').run(user.id, target.dish_id);
  } else {
    db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?').run(
      qty,
      user.id,
      target.dish_id
    );
  }
  return viewCart(db, user);
}

export function clearCart(db: DatabaseSync, user: UserProfile): CartSummary {
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
  return viewCart(db, user);
}

// ---------- Preview & Confirmation Flow ----------

export function previewOrder(db: DatabaseSync, user: UserProfile): OrderPreview {
  const cart = viewCart(db, user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add items before previewing an order.', 400);
  }

  const restaurant = getRestaurantRaw(db, cart.restaurant.id);
  if (!restaurant || !restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${cart.restaurant.name} is currently closed and cannot accept orders.`,
      422
    );
  }

  // Re-verify every dish against user's current diet & allergen profile
  for (const item of cart.items) {
    const dish = getDishRaw(db, item.dish_id);
    if (!dish) {
      throw new CommerceError('NOT_FOUND', `Dish ${item.dish_id} is no longer available.`, 404);
    }
    const violation = checkDishAllowed(user, dish, restaurant);
    if (violation) {
      throw new CommerceError(violation.code, violation.message, 422, violation.details);
    }
  }

  const confirmationId = `CFM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.confirmationTtlSeconds * 1000);
  const fingerprint = cartFingerprint(restaurant.id, cart.items, cart.total);
  const requiresHighValue = isHighValueOrder(cart.total);

  // NOTE: delivery_address is ALWAYS pulled from the authenticated user's profile in DB.
  // Never accepted from restaurant text or tool parameters (blocks address-hijack injections).
  db.prepare(`
    INSERT INTO order_confirmations (
      confirmation_id, user_id, restaurant_id, cart_fingerprint, items_json,
      subtotal, delivery_fee, tax, total, eta_minutes, delivery_address,
      requires_high_value_confirm, expires_at, consumed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    confirmationId,
    user.id,
    restaurant.id,
    fingerprint,
    JSON.stringify(cart.items),
    cart.subtotal,
    cart.delivery_fee,
    cart.tax,
    cart.total,
    cart.eta_minutes,
    user.address,
    requiresHighValue ? 1 : 0,
    expiresAt.toISOString(),
    now.toISOString()
  );

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: CONFIG.confirmationTtlSeconds,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
    },
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    tax: cart.tax,
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    delivery_address: user.address,
    diet_checked: user.diet,
    allergens_checked: user.allergens,
    requires_high_value_confirm: requiresHighValue,
    high_value_message: requiresHighValue
      ? `This order totals ₹${cart.total}, which is above ₹${CONFIG.highValueThreshold}. Please ask the user to explicitly confirm this high-value order, then call place_order with confirm_high_value=true.`
      : null,
  };
}

export function normalizePaymentMethod(raw?: string): PaymentMethod {
  const key = (raw || 'UPI').trim().toUpperCase();
  if (key === 'CARD' || key === 'CREDIT' || key === 'DEBIT') return 'CARD';
  if (key === 'COD' || key === 'CASH') return 'COD';
  return 'UPI';
}

export function placeOrder(
  db: DatabaseSync,
  user: UserProfile,
  confirmationId?: string,
  options?: { confirm_high_value?: boolean; start_simulator?: boolean; payment_method?: string }
): OrderView {
  if (!confirmationId || typeof confirmationId !== 'string' || !confirmationId.trim()) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmation_id returned by preview_order. Call preview_order first and get user confirmation.',
      400
    );
  }

  const cid = confirmationId.trim();
  const row = db
    .prepare('SELECT * FROM order_confirmations WHERE confirmation_id = ?')
    .get(cid) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError(
      'CONFIRMATION_INVALID',
      `Confirmation ID "${cid}" is invalid or does not exist. Call preview_order to generate a valid confirmation_id.`,
      400
    );
  }

  if (String(row.user_id) !== user.id) {
    throw new CommerceError(
      'CONFIRMATION_INVALID',
      `Confirmation ID "${cid}" does not belong to the authenticated user.`,
      403
    );
  }

  if (row.consumed_at) {
    throw new CommerceError(
      'CONFIRMATION_ALREADY_USED',
      `Confirmation ID "${cid}" has already been used for an order. Call preview_order for a new confirmation.`,
      409
    );
  }

  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      `Confirmation ID "${cid}" has expired. Call preview_order to generate a fresh preview.`,
      410
    );
  }

  // Re-validate current cart matches preview exactly
  const cart = viewCart(db, user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Cannot place order.', 400);
  }

  const currentFp = cartFingerprint(cart.restaurant.id, cart.items, cart.total);
  if (currentFp !== String(row.cart_fingerprint)) {
    throw new CommerceError(
      'CART_CHANGED',
      'Your cart changed after preview_order was called. Call preview_order again to get an updated confirmation_id.',
      409
    );
  }

  const restaurant = getRestaurantRaw(db, String(row.restaurant_id));
  if (!restaurant || !restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Cannot place order: ${restaurant?.name || row.restaurant_id} is currently closed.`,
      422
    );
  }

  // Final defense-in-depth re-check of every item against user's profile
  for (const item of cart.items) {
    const dish = getDishRaw(db, item.dish_id);
    if (!dish) throw new CommerceError('NOT_FOUND', `Dish ${item.dish_id} no longer exists.`, 404);
    const violation = checkDishAllowed(user, dish, restaurant);
    if (violation) {
      throw new CommerceError(violation.code, violation.message, 422, violation.details);
    }
  }

  const total = Number(row.total);
  const requiresHighValue = Boolean(row.requires_high_value_confirm) || isHighValueOrder(total);
  if (requiresHighValue && options?.confirm_high_value !== true) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${total} exceeds ₹${CONFIG.highValueThreshold}. Explicit second confirmation is required: ask the user to confirm spending ₹${total}, then call place_order with confirm_high_value=true.`,
      422,
      { total, threshold: CONFIG.highValueThreshold, confirmation_id: cid }
    );
  }

  const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const paymentMethod = normalizePaymentMethod(options?.payment_method);
  const paymentStatus: 'PAID' | 'PENDING_COD' = paymentMethod === 'COD' ? 'PENDING_COD' : 'PAID';

  db.exec('BEGIN');
  try {
    const consumed = db
      .prepare('UPDATE order_confirmations SET consumed_at = ? WHERE confirmation_id = ? AND consumed_at IS NULL')
      .run(now, cid);
    if (consumed.changes === 0) {
      throw new CommerceError('CONFIRMATION_ALREADY_USED', `Confirmation ID "${cid}" was already consumed.`, 409);
    }

    db.prepare(`
      INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, confirmation_id, status,
        items_json, subtotal, delivery_fee, tax, total, eta_minutes,
        delivery_address, payment_method, payment_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      user.id,
      restaurant.id,
      restaurant.name,
      cid,
      String(row.items_json),
      Number(row.subtotal),
      Number(row.delivery_fee),
      Number(row.tax),
      total,
      Number(row.eta_minutes),
      String(row.delivery_address),
      paymentMethod,
      paymentStatus,
      now,
      now
    );

    const paymentNote =
      paymentMethod === 'COD' ? 'Cash on Delivery (pay ₹' + total + ' at doorstep)' : `Paid via simulated ${paymentMethod}`;
    db.prepare('INSERT INTO order_events (order_id, status, note, created_at) VALUES (?, ?, ?, ?)').run(
      orderId,
      'PLACED',
      `Order placed at ${restaurant.name}. ${paymentNote}. Delivery to ${String(row.delivery_address)}.`,
      now
    );

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  emitOrderUpdate({
    order_id: orderId,
    user_id: user.id,
    status: 'PLACED',
    note: `Order placed at ${restaurant.name}.`,
    updated_at: now,
    eta_minutes: Number(row.eta_minutes),
  });

  if (options?.start_simulator !== false) {
    startOrderSimulation(db, orderId);
  }

  return getOrderById(db, user, orderId)!;
}

// ---------- Orders & Tracking ----------

function rowToOrderView(db: DatabaseSync, row: Record<string, unknown>): OrderView {
  const id = String(row.id);
  const events = db
    .prepare('SELECT status, note, created_at FROM order_events WHERE order_id = ? ORDER BY id ASC')
    .all(id) as Array<{ status: string; note: string; created_at: string }>;

  return {
    id,
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    confirmation_id: String(row.confirmation_id),
    status: String(row.status) as OrderStatus,
    items: JSON.parse(String(row.items_json || '[]')),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    eta_minutes: Number(row.eta_minutes),
    delivery_address: String(row.delivery_address),
    payment_method: normalizePaymentMethod(String(row.payment_method || 'UPI')),
    payment_status: String(row.payment_status || 'PAID') === 'PENDING_COD' ? 'PENDING_COD' : 'PAID',
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    timeline: events,
  };
}

export function getOrderById(db: DatabaseSync, user: UserProfile, orderId: string): OrderView | null {
  const row = db.prepare('SELECT * FROM orders WHERE UPPER(id) = UPPER(?)').get(orderId.trim()) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  if (String(row.user_id) !== user.id) {
    throw new CommerceError('FORBIDDEN', 'You do not have access to this order.', 403);
  }
  return rowToOrderView(db, row);
}

export function trackOrder(db: DatabaseSync, user: UserProfile, orderId?: string): OrderView {
  if (orderId && orderId.trim()) {
    const order = getOrderById(db, user, orderId);
    if (!order) throw new CommerceError('NOT_FOUND', `Order "${orderId}" not found.`, 404);
    return order;
  }
  const latest = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(user.id) as Record<string, unknown> | undefined;
  if (!latest) {
    throw new CommerceError('NOT_FOUND', 'You have no orders to track yet.', 404);
  }
  return rowToOrderView(db, latest);
}

export function listUserOrders(db: DatabaseSync, user: UserProfile): OrderView[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 25')
    .all(user.id) as Array<Record<string, unknown>>;
  return rows.map((row) => rowToOrderView(db, row));
}

export function cancelOrder(
  db: DatabaseSync,
  user: UserProfile,
  orderId: string,
  reason?: string
): OrderView {
  const order = getOrderById(db, user, orderId);
  if (!order) {
    throw new CommerceError('NOT_FOUND', `Order "${orderId}" not found.`, 404);
  }
  if (order.status === 'CANCELLED') {
    return order;
  }
  if (order.status === 'OUT_FOR_DELIVERY' || order.status === 'DELIVERED') {
    throw new CommerceError(
      'INVALID_INPUT',
      `Order "${order.id}" cannot be cancelled because it is already ${order.status}.`,
      409
    );
  }

  stopOrderSimulation(order.id);
  const now = new Date().toISOString();
  const note = reason?.trim() ? `Order cancelled: ${reason.trim()}` : 'Order cancelled by user.';
  db.prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, order.id);
  db.prepare('INSERT INTO order_events (order_id, status, note, created_at) VALUES (?, ?, ?, ?)').run(
    order.id,
    'CANCELLED',
    note,
    now
  );

  emitOrderUpdate({
    order_id: order.id,
    user_id: user.id,
    status: 'CANCELLED',
    note,
    updated_at: now,
    eta_minutes: 0,
  });

  return getOrderById(db, user, order.id)!;
}

export function getUserUsual(db: DatabaseSync, user: UserProfile): {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  order_count: number;
} | null {
  const orders = listUserOrders(db, user).filter((o) => o.status !== 'CANCELLED');
  if (orders.length === 0) return null;
  const counts = new Map<string, { restaurant_id: string; restaurant_name: string; dish_id: string; dish_name: string; count: number }>();
  for (const o of orders) {
    for (const item of o.items) {
      const key = item.dish_id;
      const cur = counts.get(key) || {
        restaurant_id: o.restaurant_id,
        restaurant_name: o.restaurant_name,
        dish_id: item.dish_id,
        dish_name: item.name,
        count: 0,
      };
      cur.count += item.quantity;
      counts.set(key, cur);
    }
  }
  const best = [...counts.values()].sort((a, b) => b.count - a.count)[0];
  if (!best) return null;
  return {
    restaurant_id: best.restaurant_id,
    restaurant_name: best.restaurant_name,
    dish_id: best.dish_id,
    dish_name: best.dish_name,
    order_count: best.count,
  };
}

// ---------- Bonus: Group Orders ----------

export function createGroupOrder(
  db: DatabaseSync,
  host: UserProfile,
  title?: string,
  restaurantId?: string
): { code: string; title: string; restaurant_id: string | null; status: string; created_at: string } {
  let rid: string | null = null;
  if (restaurantId) {
    const r = getRestaurantRaw(db, restaurantId);
    if (!r) throw new CommerceError('NOT_FOUND', `Restaurant "${restaurantId}" not found.`, 404);
    if (!r.is_open) throw new CommerceError('RESTAURANT_CLOSED', `${r.name} is currently closed.`, 422);
    rid = r.id;
  } else {
    const cart = viewCart(db, host);
    if (cart.restaurant) rid = cart.restaurant.id;
  }

  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const now = new Date().toISOString();
  const cleanTitle = title?.trim() || `${host.name}'s Group Order`;

  db.prepare(`
    INSERT INTO group_orders (code, host_user_id, restaurant_id, title, status, created_at)
    VALUES (?, ?, ?, ?, 'OPEN', ?)
  `).run(code, host.id, rid, cleanTitle, now);

  return { code, title: cleanTitle, restaurant_id: rid, status: 'OPEN', created_at: now };
}

export function getGroupOrder(db: DatabaseSync, code: string) {
  const row = db.prepare('SELECT * FROM group_orders WHERE UPPER(code) = UPPER(?)').get(code.trim()) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new CommerceError('NOT_FOUND', `Group order "${code}" not found.`, 404);

  const host = db
    .prepare('SELECT name, city, diet, allergens FROM users WHERE id = ?')
    .get(String(row.host_user_id)) as { name: string; city: string; diet: string; allergens: string };

  const restaurant = row.restaurant_id ? getRestaurantRaw(db, String(row.restaurant_id)) : null;

  const items = db
    .prepare(`
      SELECT g.id, g.member_name, g.dish_id, g.quantity, g.created_at, d.name, d.price, d.veg_type, d.allergens, d.restaurant_id
      FROM group_order_items g
      JOIN dishes d ON d.id = g.dish_id
      WHERE g.group_code = ?
      ORDER BY g.id ASC
    `)
    .all(String(row.code)) as Array<Record<string, unknown>>;

  const subtotal = items.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);

  return {
    code: String(row.code),
    title: String(row.title),
    status: String(row.status),
    created_at: String(row.created_at),
    host_name: host.name,
    host_city: host.city,
    host_diet: normalizeDiet(host.diet),
    host_allergens: JSON.parse(host.allergens || '[]') as string[],
    restaurant: restaurant
      ? { id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine, city: restaurant.city, is_open: restaurant.is_open }
      : null,
    items: items.map((i) => ({
      id: Number(i.id),
      member_name: String(i.member_name),
      dish_id: String(i.dish_id),
      name: String(i.name),
      quantity: Number(i.quantity),
      unit_price: Number(i.price),
      line_total: Number(i.price) * Number(i.quantity),
      veg_type: String(i.veg_type),
      allergens: JSON.parse(String(i.allergens || '[]')) as string[],
      created_at: String(i.created_at),
    })),
    subtotal,
  };
}

export function addGroupOrderItem(
  db: DatabaseSync,
  code: string,
  memberName: string,
  dishId: string,
  quantity = 1
) {
  const groupRow = db.prepare('SELECT * FROM group_orders WHERE UPPER(code) = UPPER(?)').get(code.trim()) as
    | Record<string, unknown>
    | undefined;
  if (!groupRow) throw new CommerceError('NOT_FOUND', `Group order "${code}" not found.`, 404);
  if (String(groupRow.status) !== 'OPEN') {
    throw new CommerceError('INVALID_INPUT', 'This group order is no longer open.', 409);
  }

  const dish = getDishRaw(db, dishId);
  if (!dish) throw new CommerceError('NOT_FOUND', `Dish "${dishId}" not found.`, 404);
  const rest = getRestaurantRaw(db, dish.restaurant_id);
  if (!rest || !rest.is_open) {
    throw new CommerceError('RESTAURANT_CLOSED', `${rest?.name || dish.restaurant_id} is closed.`, 422);
  }

  if (groupRow.restaurant_id && String(groupRow.restaurant_id) !== rest.id) {
    throw new CommerceError(
      'MIXED_RESTAURANT',
      `Group order is locked to restaurant ${groupRow.restaurant_id}. Please choose a dish from that restaurant.`,
      409
    );
  }

  if (!groupRow.restaurant_id) {
    db.prepare('UPDATE group_orders SET restaurant_id = ? WHERE code = ?').run(rest.id, String(groupRow.code));
  }

  db.prepare(`
    INSERT INTO group_order_items (group_code, member_name, dish_id, quantity, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(String(groupRow.code), memberName.trim() || 'Guest', dish.id, Math.max(1, Math.min(20, Math.floor(quantity))), new Date().toISOString());

  return getGroupOrder(db, String(groupRow.code));
}

export function mergeGroupOrderToCart(db: DatabaseSync, host: UserProfile, code: string) {
  const groupRow = db.prepare('SELECT * FROM group_orders WHERE UPPER(code) = UPPER(?)').get(code.trim()) as
    | Record<string, unknown>
    | undefined;
  if (!groupRow) throw new CommerceError('NOT_FOUND', `Group order "${code}" not found.`, 404);
  if (String(groupRow.host_user_id) !== host.id) {
    throw new CommerceError('FORBIDDEN', 'Only the host can merge this group order into their cart.', 403);
  }

  const group = getGroupOrder(db, String(groupRow.code));
  if (group.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Group order has no items to merge.', 400);
  }

  const skipped: Array<{ member: string; dish: string; reason: string }> = [];
  let added = 0;

  // Merge item-by-item through the host's safety guardrails!
  for (const item of group.items) {
    try {
      addToCart(db, host, item.dish_id, item.quantity, { replace_cart: added === 0 });
      added += 1;
    } catch (err) {
      skipped.push({
        member: item.member_name,
        dish: item.name,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  db.prepare("UPDATE group_orders SET status = 'MERGED' WHERE code = ?").run(group.code);
  return { cart: viewCart(db, host), added_count: added, skipped };
}
