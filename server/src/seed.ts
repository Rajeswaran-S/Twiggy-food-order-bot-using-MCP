import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { CONFIG, resolveCity } from './config.js';
import { getDb } from './db.js';
import { hashPassword } from './auth.js';

interface RawRestaurant {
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

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export function seedDatabase(db: DatabaseSync, options?: { force?: boolean }): { restaurants: number; dishes: number } {
  const existingR = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
  const existingD = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;

  if (existingR >= 120 && existingD >= 3000 && !options?.force) {
    ensureDemoUser(db);
    return { restaurants: existingR, dishes: existingD };
  }

  const restaurantsRaw = JSON.parse(
    fs.readFileSync(path.join(CONFIG.dataDir, 'restaurants.json'), 'utf-8')
  ) as RawRestaurant[];
  const dishesRaw = JSON.parse(
    fs.readFileSync(path.join(CONFIG.dataDir, 'dishes.json'), 'utf-8')
  ) as RawDish[];

  const upsertRestaurant = db.prepare(`
    INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,
      city=excluded.city,
      cuisine=excluded.cuisine,
      description=excluded.description,
      lat=excluded.lat,
      lng=excluded.lng,
      rating=excluded.rating,
      open_hours=excluded.open_hours,
      is_open=excluded.is_open,
      price_band=excluded.price_band
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id=excluded.restaurant_id,
      name=excluded.name,
      veg_type=excluded.veg_type,
      jain_friendly=excluded.jain_friendly,
      spice_level=excluded.spice_level,
      allergens=excluded.allergens,
      price=excluded.price,
      prep_minutes=excluded.prep_minutes,
      rating=excluded.rating
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurantsRaw) {
      upsertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description, // Raw dataset preserved honestly; prompt-injection fencing happens in guardrails!
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishesRaw) {
      upsertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ensureDemoUser(db);
  return { restaurants: restaurantsRaw.length, dishes: dishesRaw.length };
}

function ensureDemoUser(db: DatabaseSync): void {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@twiggy.app');
  if (existing) return;

  const city = resolveCity('Bengaluru');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, address, city, lat, lng, diet, allergens, budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    'U_DEMO',
    'demo@twiggy.app',
    'Aarav Sharma',
    hashPassword('twiggy123'),
    city.defaultAddress,
    city.name,
    city.lat,
    city.lng,
    'veg',
    JSON.stringify(['peanut']),
    500,
    now
  );

  // Seed one past delivered order so preference memory ("Your usual?") works immediately on demo
  const pastOrderExists = db.prepare('SELECT id FROM orders WHERE user_id = ?').get('U_DEMO');
  if (!pastOrderExists) {
    const pastItems = [
      {
        dish_id: 'D0001',
        name: 'Mysore Masala Dosa',
        quantity: 1,
        unit_price: 343,
        line_total: 343,
        veg_type: 'veg',
        jain_friendly: false,
        spice_level: 4,
        allergens: [],
        prep_minutes: 10,
      },
    ];
    db.prepare(`
      INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, confirmation_id, status, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ORD-DEMO-1001',
      'U_DEMO',
      'R001',
      'Chaat Hub 1',
      'CFM-DEMO-1001',
      'DELIVERED',
      JSON.stringify(pastItems),
      343,
      35,
      17,
      395,
      24,
      city.defaultAddress,
      new Date(Date.now() - 86400 * 1000 * 2).toISOString(),
      new Date(Date.now() - 86400 * 1000 * 2 + 1800 * 1000).toISOString()
    );
    db.prepare(`
      INSERT INTO order_events (order_id, status, note, created_at)
      VALUES (?, 'DELIVERED', 'Delivered earlier this week — ready to reorder!', ?)
    `).run('ORD-DEMO-1001', new Date(Date.now() - 86400 * 1000 * 2).toISOString());
  }
}

// Allow running directly: npm run seed
const isMain = process.argv[1] && process.argv[1].endsWith('seed.ts');
if (isMain) {
  const db = getDb();
  const res = seedDatabase(db, { force: true });
  console.log(`Seeded ${res.restaurants} restaurants and ${res.dishes} dishes into ${CONFIG.dbPath}`);
}
