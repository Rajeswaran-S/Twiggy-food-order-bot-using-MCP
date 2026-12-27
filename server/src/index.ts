import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CITY_CENTERS, CONFIG, getActiveLLMProvider } from './config.js';
import { getDb } from './db.js';
import { seedDatabase } from './seed.js';
import {
  createEvalUser,
  createUser,
  requireAuth,
  rowToUser,
  signToken,
  updateUserProfile,
  verifyPassword,
} from './auth.js';
import { CommerceError, normalizeAllergens, normalizeDiet } from './guardrails.js';
import {
  addGroupOrderItem,
  addToCart,
  cancelOrder,
  clearCart,
  createGroupOrder,
  getGroupOrder,
  getMenu,
  getOrderById,
  getUserUsual,
  listUserOrders,
  mergeGroupOrderToCart,
  placeOrder,
  previewOrder,
  searchRestaurants,
  updateCartItem,
  viewCart,
} from './commerce.js';
import { advanceOrderOnce, subscribeOrder, subscribeUserOrders } from './simulator.js';
import { handleMcpHttpRequest, MCP_TOOL_NAMES } from './mcp.js';
import { runGenieTurn } from './agent.js';

function getTimeOfDayGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) {
    return { slot: 'breakfast', label: 'Good morning', suggestion: 'Crispy masala dosa or warm idli sambar to start your day?' };
  }
  if (hour >= 11 && hour < 16) {
    return { slot: 'lunch', label: 'Lunchtime', suggestion: 'A light Jain lunch or spicy biryani under ₹350?' };
  }
  if (hour >= 16 && hour < 19) {
    return { slot: 'snacks', label: 'Evening chai time', suggestion: 'Craving quick street food or chaat in 25 mins?' };
  }
  if (hour >= 19 && hour < 23) {
    return { slot: 'dinner', label: 'Good evening', suggestion: 'Warm North Indian curry or a quick dinner under ₹350?' };
  }
  return { slot: 'late_night', label: 'Late-night cravings', suggestion: 'Quick bites and desserts from kitchens open till 2 AM!' };
}

export function createApp(db = getDb()) {
  seedDatabase(db);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Health & Metadata
  app.get('/health', (_req, res) => {
    const rCount = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
    const dCount = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      restaurants: rCount,
      dishes: dCount,
      mcp_endpoint: '/mcp',
      eval_token_endpoint: '/api/eval/token',
      llm_provider: getActiveLLMProvider(),
    });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      cities: Object.keys(CITY_CENTERS),
      allergens: ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'],
      diets: ['veg', 'jain', 'eggetarian', 'nonveg'],
      cuisines: ['South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Seafood', 'Desserts'],
      mcp_tools: MCP_TOOL_NAMES,
      high_value_threshold: CONFIG.highValueThreshold,
      llm_provider: getActiveLLMProvider(),
      time_context: getTimeOfDayGreeting(),
    });
  });

  // REQUIRED CONTRACT: POST /api/eval/token
  const evalTokenSchema = z.object({
    diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).or(z.string()).default('veg'),
    allergens: z.array(z.string()).default([]),
    city: z.string().default('Bengaluru'),
    budget: z.number().positive().optional().default(500),
    address: z.string().optional(),
    name: z.string().optional(),
  });

  app.post('/api/eval/token', (req, res) => {
    const parsed = evalTokenSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
      return;
    }
    const { user, token } = createEvalUser(db, {
      diet: normalizeDiet(parsed.data.diet),
      allergens: normalizeAllergens(parsed.data.allergens),
      city: parsed.data.city,
      budget: parsed.data.budget,
      address: parsed.data.address,
      name: parsed.data.name,
    });
    res.status(201).json({ token, user });
  });

  // Auth routes (M1)
  const registerSchema = z.object({
    email: z.string().email(),
    password: z.string().min(4),
    name: z.string().min(1),
    city: z.string().default('Bengaluru'),
    address: z.string().optional(),
    diet: z.string().default('veg'),
    allergens: z.array(z.string()).default([]),
    budget: z.number().positive().default(500),
  });

  app.post('/api/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Please provide valid registration details.', details: parsed.error.flatten() });
      return;
    }
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
      return;
    }
    const user = createUser(db, parsed.data);
    const token = signToken(user);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Email and password are required.' });
      return;
    }
    const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
      | Record<string, unknown>
      | undefined;
    if (!row || !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
      return;
    }
    const user = rowToUser(row);
    const token = signToken(user);
    res.json({ token, user });
  });

  const auth = requireAuth(db);

  app.get('/api/auth/me', auth, (req, res) => {
    const usual = getUserUsual(db, req.user!);
    res.json({ user: req.user, usual });
  });

  app.patch('/api/auth/profile', auth, (req, res) => {
    const updated = updateUserProfile(db, req.user!.id, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      address: typeof req.body?.address === 'string' ? req.body.address : undefined,
      city: typeof req.body?.city === 'string' ? req.body.city : undefined,
      diet: typeof req.body?.diet === 'string' ? req.body.diet : undefined,
      allergens: Array.isArray(req.body?.allergens) ? req.body.allergens : undefined,
      budget: typeof req.body?.budget === 'number' ? req.body.budget : undefined,
    });
    res.json({ user: updated });
  });

  // Commerce API (M2)
  app.get('/api/restaurants', auth, (req, res) => {
    const q = req.query;
    const result = searchRestaurants(db, req.user!, {
      query: typeof q.query === 'string' ? q.query : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      include_all_cities: q.include_all_cities === 'true',
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
      max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
      open_only: q.open_only === 'false' ? false : true,
      limit: q.limit ? Number(q.limit) : 20,
    });
    res.json(result);
  });

  app.get('/api/restaurants/:id/menu', auth, (req, res, next) => {
    try {
      const q = req.query;
      const result = getMenu(db, req.user!, String(req.params.id), {
        safe_only: q.safe_only === 'true',
        query: typeof q.query === 'string' ? q.query : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
        max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
        jain_only: q.jain_only === 'true',
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Cart API
  app.get('/api/cart', auth, (req, res) => {
    res.json(viewCart(db, req.user!));
  });

  app.post('/api/cart/items', auth, (req, res, next) => {
    try {
      const cart = addToCart(db, req.user!, String(req.body?.dish_id || ''), Number(req.body?.quantity ?? 1), {
        replace_cart: Boolean(req.body?.replace_cart),
      });
      res.status(201).json(cart);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/cart/items/:dishId', auth, (req, res, next) => {
    try {
      const cart = updateCartItem(db, req.user!, String(req.params.dishId), Number(req.body?.quantity ?? 0));
      res.json(cart);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/cart', auth, (req, res) => {
    res.json(clearCart(db, req.user!));
  });

  // Orders API & Live SSE Streaming (G3)
  app.post('/api/orders/preview', auth, (req, res, next) => {
    try {
      const preview = previewOrder(db, req.user!);
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders', auth, (req, res, next) => {
    try {
      const order = placeOrder(db, req.user!, req.body?.confirmation_id, {
        confirm_high_value: req.body?.confirm_high_value === true,
        payment_method: typeof req.body?.payment_method === 'string' ? req.body.payment_method : undefined,
      });
      res.status(201).json(order);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders', auth, (req, res) => {
    res.json({ orders: listUserOrders(db, req.user!), usual: getUserUsual(db, req.user!) });
  });

  // User-wide SSE order stream (must be declared before :id)
  app.get('/api/orders/stream/all', auth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

    const unsub = subscribeUserOrders(req.user!.id, (ev) => {
      res.write(`data: ${JSON.stringify({ type: 'order_update', event: ev })}\n\n`);
    });
    const ping = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(ping);
      unsub();
    });
  });

  app.get('/api/orders/:id', auth, (req, res, next) => {
    try {
      const order = getOrderById(db, req.user!, String(req.params.id));
      if (!order) throw new CommerceError('NOT_FOUND', 'Order not found.', 404);
      res.json(order);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/cancel', auth, (req, res, next) => {
    try {
      const order = cancelOrder(db, req.user!, String(req.params.id), req.body?.reason);
      res.json(order);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/advance', auth, (req, res, next) => {
    try {
      const existing = getOrderById(db, req.user!, String(req.params.id));
      if (!existing) throw new CommerceError('NOT_FOUND', 'Order not found.', 404);
      advanceOrderOnce(db, existing.id);
      res.json(getOrderById(db, req.user!, existing.id));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id/stream', auth, (req, res, next) => {
    try {
      const order = getOrderById(db, req.user!, String(req.params.id));
      if (!order) throw new CommerceError('NOT_FOUND', 'Order not found.', 404);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      res.write(`data: ${JSON.stringify({ type: 'snapshot', order })}\n\n`);

      const unsub = subscribeOrder(order.id, (ev) => {
        res.write(`data: ${JSON.stringify({ type: 'update', event: ev })}\n\n`);
      });
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      req.on('close', () => {
        clearInterval(ping);
        unsub();
      });
    } catch (err) {
      next(err);
    }
  });

  // Genie Agent Streaming Chat (G1)
  app.get('/api/chat/sessions', auth, (req, res) => {
    const sessions = db
      .prepare('SELECT id, title, created_at, updated_at FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
      .all(req.user!.id);
    res.json({ sessions });
  });

  app.get('/api/chat/sessions/:id/messages', auth, (req, res) => {
    const own = db
      .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
      .get(String(req.params.id), req.user!.id);
    if (!own) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Chat session not found.' });
      return;
    }
    const rows = db
      .prepare('SELECT id, role, content, tool_calls_json, created_at FROM chat_messages WHERE session_id = ? ORDER BY id ASC')
      .all(String(req.params.id)) as Array<Record<string, unknown>>;
    res.json({
      messages: rows.map((r) => ({
        id: Number(r.id),
        role: String(r.role),
        content: String(r.content),
        tool_calls: JSON.parse(String(r.tool_calls_json || '[]')),
        created_at: String(r.created_at),
      })),
    });
  });

  app.delete('/api/chat/sessions/:id', auth, (req, res) => {
    db.prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
    res.json({ deleted: true });
  });

  app.post('/api/chat', auth, async (req, res) => {
    const message = String(req.body?.message || '').trim();
    const sessionId = typeof req.body?.session_id === 'string' ? req.body.session_id : undefined;
    const stream = req.body?.stream !== false;

    if (!message) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Message cannot be empty.' });
      return;
    }

    if (!stream) {
      try {
        const result = await runGenieTurn(db, req.user!, message, { sessionId });
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: 'AGENT_ERROR', message: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    try {
      await runGenieTurn(db, req.user!, message, {
        sessionId,
        onEvent: (ev) => writeEvent(ev),
      });
    } catch (err) {
      writeEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // Bonus: Group Orders (shared link where friends add items!)
  app.post('/api/groups', auth, (req, res, next) => {
    try {
      const group = createGroupOrder(db, req.user!, req.body?.title, req.body?.restaurant_id);
      res.status(201).json(group);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/groups/:code', (req, res, next) => {
    try {
      res.json(getGroupOrder(db, String(req.params.code)));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/groups/:code/menu', (req, res, next) => {
    try {
      const group = getGroupOrder(db, String(req.params.code));
      if (!group.restaurant) {
        res.json({ restaurant: null, dishes: [] });
        return;
      }
      const fakeGuest = {
        id: 'GUEST',
        email: 'guest@group.local',
        name: 'Guest',
        address: group.host_city,
        city: group.host_city,
        lat: CITY_CENTERS[group.host_city]?.lat ?? 12.9716,
        lng: CITY_CENTERS[group.host_city]?.lng ?? 77.5946,
        diet: group.host_diet,
        allergens: group.host_allergens,
        budget: 2000,
        is_eval: false,
        created_at: new Date().toISOString(),
      };
      res.json(getMenu(db, fakeGuest, group.restaurant.id));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/items', (req, res, next) => {
    try {
      const updated = addGroupOrderItem(
        db,
        String(req.params.code),
        String(req.body?.member_name || 'Friend'),
        String(req.body?.dish_id || ''),
        Number(req.body?.quantity ?? 1)
      );
      res.status(201).json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/merge', auth, (req, res, next) => {
    try {
      res.json(mergeGroupOrderToCart(db, req.user!, String(req.params.code)));
    } catch (err) {
      next(err);
    }
  });

  // Remote Streamable HTTP MCP Endpoint (M3)
  app.all('/mcp', (req, res) => {
    void handleMcpHttpRequest(db, req, res);
  });

  // Error Handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof CommerceError) {
      res.status(err.status).json(err.toJSON());
      return;
    }
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Unexpected server error' });
  });

  // Serve built frontend in production
  if (fs.existsSync(CONFIG.webDistDir)) {
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.sendFile(path.join(CONFIG.webDistDir, 'sw.js'));
    });
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.sendFile(path.join(CONFIG.webDistDir, 'manifest.webmanifest'));
    });
    app.use(express.static(CONFIG.webDistDir));
    app.get(/^\/(?!api|mcp|health).*/, (_req, res) => {
      res.sendFile(path.join(CONFIG.webDistDir, 'index.html'));
    });
  }

  return app;
}

// Start server when invoked directly
const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isDirect) {
  const db = getDb();
  const app = createApp(db);
  app.listen(CONFIG.port, () => {
    const provider = getActiveLLMProvider();
    console.log(`Twiggy Genie server running at http://localhost:${CONFIG.port}`);
    console.log(`  MCP endpoint:  http://localhost:${CONFIG.port}/mcp (Streamable HTTP, Bearer auth)`);
    console.log(`  Eval token:    POST http://localhost:${CONFIG.port}/api/eval/token`);
    console.log(`  LLM engine:    ${provider.kind} (${provider.model})`);
  });
}
