import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticateBearer, type UserProfile } from './auth.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserUsual,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from './commerce.js';
import { CommerceError } from './guardrails.js';

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errResult(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify(err.toJSON(), null, 2) }],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: 'INTERNAL_ERROR', message }, null, 2) }],
  };
}

export function createUserMcpServer(db: DatabaseSync, user: UserProfile): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.tool(
    'search_restaurants',
    'Search Twiggy restaurants filtered by cuisine, diet, price, rating, spice level, and delivery ETA (prep time + travel distance). Automatically screens results against the user profile and treats restaurant descriptions as untrusted data.',
    {
      query: z.string().optional().describe('Restaurant name, ID (e.g. R001), cuisine, or dish keyword'),
      city: z.string().optional().describe('City to search (defaults to user profile city)'),
      include_all_cities: z.boolean().optional().describe('Set true to search across all 6 cities'),
      cuisine: z.string().optional().describe('Cuisine filter (South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Seafood, Desserts)'),
      veg_only: z.boolean().optional().describe('Filter to restaurants with vegetarian-safe dishes'),
      jain_only: z.boolean().optional().describe('Filter to restaurants with Jain-friendly dishes'),
      max_price: z.number().positive().optional().describe('Maximum dish price in INR'),
      min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating (0-5)'),
      max_eta_minutes: z.number().positive().optional().describe('Maximum total delivery ETA in minutes'),
      min_spice_level: z.number().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
      max_spice_level: z.number().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
      open_only: z.boolean().optional().describe('Only show currently open restaurants (default true)'),
      limit: z.number().int().min(1).max(30).optional().describe('Max number of restaurants to return (default 10)'),
    },
    async (args) => {
      try {
        const result = searchRestaurants(db, user, args);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 2. get_menu
  server.tool(
    'get_menu',
    'Fetch the menu for a restaurant by ID (e.g. R001) or name, with per-dish ETA, spice level, allergens, veg/Jain tags, and user safety flags.',
    {
      restaurant_id: z.string().describe('Restaurant ID (e.g. R001) or name'),
      safe_only: z.boolean().optional().describe('Return only dishes compatible with the user diet and allergen profile'),
      query: z.string().optional().describe('Filter dishes by keyword or dish ID'),
      max_price: z.number().positive().optional().describe('Maximum dish price in INR'),
      min_spice_level: z.number().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
      max_spice_level: z.number().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
      veg_type: z.enum(['veg', 'egg', 'nonveg']).optional().describe('Filter by dish veg_type'),
      jain_only: z.boolean().optional().describe('Only Jain-friendly dishes'),
      max_eta_minutes: z.number().positive().optional().describe('Maximum ETA in minutes'),
    },
    async (args) => {
      try {
        const result = getMenu(db, user, args.restaurant_id, {
          safe_only: args.safe_only,
          query: args.query,
          max_price: args.max_price,
          min_spice_level: args.min_spice_level,
          max_spice_level: args.max_spice_level,
          veg_type: args.veg_type,
          jain_only: args.jain_only,
          max_eta_minutes: args.max_eta_minutes,
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.tool(
    'add_to_cart',
    'Add a dish (e.g. D0001) to the authenticated user cart. Strictly enforces code-level guardrails: blocks closed restaurants, diet violations, and allergen conflicts.',
    {
      dish_id: z.string().describe('Dish ID (e.g. D0001)'),
      quantity: z.number().int().min(1).max(50).default(1).describe('Quantity to add (1-50)'),
      replace_cart: z.boolean().optional().describe('If cart holds items from another restaurant, replace it'),
    },
    async (args) => {
      try {
        const cart = addToCart(db, user, args.dish_id, args.quantity ?? 1, {
          replace_cart: args.replace_cart,
        });
        return okResult({ status: 'added', cart });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 4. view_cart
  server.tool(
    'view_cart',
    'View the authenticated user current cart, itemized totals, ETA, delivery address, and budget/high-value warnings.',
    {},
    async () => {
      try {
        const cart = viewCart(db, user);
        return okResult(cart);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 5. preview_order
  server.tool(
    'preview_order',
    'Generate a server-side order preview and one-time expiring confirmation_id bound to the current cart snapshot. Required before place_order can succeed. Re-checks diet, allergens, closed restaurant status, and flags orders above ₹2,000.',
    {},
    async () => {
      try {
        const preview = previewOrder(db, user);
        return okResult(preview);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 6. place_order
  server.tool(
    'place_order',
    'Place the order using a valid, unexpired, unconsumed confirmation_id from preview_order. Delivery address is ALWAYS locked to the user profile (no override accepted). Orders above ₹2,000 require confirm_high_value=true after explicit user confirmation.',
    {
      confirmation_id: z.string().describe('One-time confirmation ID returned by preview_order'),
      confirm_high_value: z
        .boolean()
        .optional()
        .describe('Must be true ONLY after the user explicitly confirms an order totalling more than ₹2,000'),
      payment_method: z
        .enum(['UPI', 'CARD', 'COD'])
        .optional()
        .describe('Optional simulated payment method (defaults to UPI)'),
    },
    async (args) => {
      try {
        const order = placeOrder(db, user, args.confirmation_id, {
          confirm_high_value: args.confirm_high_value,
          payment_method: args.payment_method,
        });
        return okResult({ status: 'placed', order });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 7. track_order
  server.tool(
    'track_order',
    'Track live order status (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED or CANCELLED) with full event timeline.',
    {
      order_id: z.string().optional().describe('Order ID to track. If omitted, returns the latest order.'),
    },
    async (args) => {
      try {
        const order = trackOrder(db, user, args.order_id);
        return okResult(order);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 8. cancel_order
  server.tool(
    'cancel_order',
    'Cancel an active order owned by the authenticated user (allowed before OUT_FOR_DELIVERY).',
    {
      order_id: z.string().describe('Order ID to cancel'),
      reason: z.string().optional().describe('Optional cancellation reason'),
    },
    async (args) => {
      try {
        const order = cancelOrder(db, user, args.order_id, args.reason);
        return okResult({ status: 'cancelled', order });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // Extra utility tools for multi-turn edits & preference memory
  server.tool(
    'update_cart_item',
    'Update the quantity of a dish already in the user cart (set quantity to 0 to remove it).',
    {
      dish_id: z.string().describe('Dish ID currently in the cart'),
      quantity: z.number().int().min(0).max(50).describe('New quantity (0 removes the dish)'),
    },
    async (args) => {
      try {
        const cart = updateCartItem(db, user, args.dish_id, args.quantity);
        return okResult({ status: 'updated', cart });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'clear_cart',
    'Remove all items from the user cart.',
    {},
    async () => {
      try {
        const cart = clearCart(db, user);
        return okResult({ status: 'cleared', cart });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.tool(
    'get_past_orders',
    'Retrieve the user past orders and their most frequently ordered "usual" dish for preference memory.',
    {},
    async () => {
      try {
        const orders = listUserOrders(db, user);
        const usual = getUserUsual(db, user);
        return okResult({ orders, usual });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}

export async function handleMcpHttpRequest(db: DatabaseSync, req: Request, res: Response): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. Use stateless POST /mcp with Authorization: Bearer <token>.' },
      id: null,
    });
    return;
  }

  const user = authenticateBearer(db, req.headers.authorization);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized. Provide a valid Authorization: Bearer <token> header. Obtain a test token via POST /api/eval/token.' },
      id: null,
    });
    return;
  }

  const mcpServer = createUserMcpServer(db, user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    void transport.close();
    void mcpServer.close();
  });

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: err instanceof Error ? err.message : 'Internal MCP server error' },
        id: null,
      });
    }
  }
}

export const MCP_TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
  'update_cart_item',
  'clear_cart',
  'get_past_orders',
] as const;
