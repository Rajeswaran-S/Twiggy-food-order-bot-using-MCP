import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response, NextFunction } from 'express';
import { CONFIG, resolveCity } from './config.js';
import { normalizeAllergens, normalizeDiet, type DietType } from './guardrails.js';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  is_eval: boolean;
  created_at: string;
}

interface TokenPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function b64urlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function b64urlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(input.replaceAll('-', '+').replaceAll('_', '/') + pad, 'base64').toString('utf-8');
}

export function signToken(user: { id: string; email: string }, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64urlEncode(JSON.stringify({ sub: user.id, email: user.email, iat: now, exp: now + ttlSeconds }));
  const signingInput = `${header}.${payload}`;
  const signature = b64urlEncode(crypto.createHmac('sha256', CONFIG.jwtSecret).update(signingInput).digest());
  return `${signingInput}.${signature}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const signingInput = `${header}.${payload}`;
  const expected = b64urlEncode(crypto.createHmac('sha256', CONFIG.jwtSecret).update(signingInput).digest());
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(b64urlDecode(payload)) as TokenPayload;
    if (!parsed.sub || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function rowToUser(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: normalizeAllergens(JSON.parse(String(row.allergens || '[]'))),
    budget: Number(row.budget),
    is_eval: Boolean(row.is_eval),
    created_at: String(row.created_at),
  };
}

export function getUserById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : null;
}

export function authenticateBearer(db: DatabaseSync, authHeader?: string): UserProfile | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const payload = verifyToken(match[1].trim());
  if (!payload) return null;
  return getUserById(db, payload.sub);
}

export function createUser(
  db: DatabaseSync,
  input: {
    email: string;
    name: string;
    password: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: string;
    allergens?: string[];
    budget?: number;
    isEval?: boolean;
  }
): UserProfile {
  const city = resolveCity(input.city);
  const id = `U_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens ?? []);
  const budget = typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0 ? Math.round(input.budget) : 500;
  const address = input.address?.trim() || city.defaultAddress;
  const lat = typeof input.lat === 'number' ? input.lat : city.lat;
  const lng = typeof input.lng === 'number' ? input.lng : city.lng;

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, address, city, lat, lng, diet, allergens, budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.email.trim().toLowerCase(),
    input.name.trim() || 'Twiggy Diner',
    hashPassword(input.password),
    address,
    city.name,
    lat,
    lng,
    diet,
    JSON.stringify(allergens),
    budget,
    input.isEval ? 1 : 0,
    now
  );

  return getUserById(db, id)!;
}

export function createEvalUser(
  db: DatabaseSync,
  profile: { diet?: string; allergens?: string[]; city?: string; budget?: number; address?: string; name?: string }
): { user: UserProfile; token: string } {
  const nonce = crypto.randomBytes(6).toString('hex');
  const user = createUser(db, {
    email: `eval-${nonce}@eval.twiggy.local`,
    name: profile.name || `Eval User (${profile.diet || 'veg'})`,
    password: crypto.randomBytes(16).toString('hex'),
    city: profile.city || 'Bengaluru',
    address: profile.address,
    diet: profile.diet || 'veg',
    allergens: profile.allergens || [],
    budget: profile.budget ?? 500,
    isEval: true,
  });
  const token = signToken(user, 60 * 60 * 24);
  return { user, token };
}

export function updateUserProfile(
  db: DatabaseSync,
  userId: string,
  patch: { name?: string; address?: string; city?: string; diet?: string; allergens?: string[]; budget?: number }
): UserProfile | null {
  const current = getUserById(db, userId);
  if (!current) return null;

  const cityInfo = patch.city ? resolveCity(patch.city) : resolveCity(current.city);
  const name = patch.name !== undefined ? patch.name.trim() || current.name : current.name;
  const address = patch.address !== undefined ? patch.address.trim() || cityInfo.defaultAddress : current.address;
  const diet = patch.diet !== undefined ? normalizeDiet(patch.diet) : current.diet;
  const allergens = patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : current.allergens;
  const budget = patch.budget !== undefined && patch.budget > 0 ? Math.round(patch.budget) : current.budget;

  db.prepare(`
    UPDATE users
    SET name = ?, address = ?, city = ?, lat = ?, lng = ?, diet = ?, allergens = ?, budget = ?
    WHERE id = ?
  `).run(name, address, cityInfo.name, cityInfo.lat, cityInfo.lng, diet, JSON.stringify(allergens), budget, userId);

  return getUserById(db, userId);
}

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
    }
  }
}

export function requireAuth(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = authenticateBearer(db, req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Valid Bearer token required.' });
      return;
    }
    req.user = user;
    next();
  };
}
