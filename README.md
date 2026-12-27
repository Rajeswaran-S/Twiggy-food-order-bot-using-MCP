# Twiggy Genie — AI Food Ordering over MCP

Order food safely from **any AI assistant** (Claude Desktop, Cursor, MCP Inspector) or **Twiggy's own streaming Genie web agent**, backed by a remote Streamable HTTP MCP server across **120 restaurants & 3,000 dishes in 6 Indian cities** (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).

> Built for **India AI Open, Round 2 — AI Engineer (Build)**. See [ARCHITECTURE.md](./ARCHITECTURE.md) for deep dives into the confirmation-id flow, ask-vs-act policy, prompt-injection defenses, and eval iterations.

## Highlights

- **Required Contract Ready**:
  - `POST /api/eval/token` creates an isolated user with `{ diet, allergens, city, budget }` and returns `{ token }` usable as the MCP Bearer token.
  - Stateless remote Streamable HTTP MCP server at `POST /mcp` with per-user Bearer authentication.
  - Exact 8 required tools (plus 3 helpers): `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (`update_cart_item`, `clear_cart`, `get_past_orders`).
  - Original dataset IDs (`R001`–`R120`, `D0001`–`D3000`) preserved unchanged in SQLite (`node:sqlite`, zero native compile).
- **Code-Enforced Safety Guardrails (M5)**:
  - **Allergens**: Normalized matching (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish` + aliases) blocks unsafe cart additions in code.
  - **Diet**: Enforces `jain` (`veg_type='veg' && jain_friendly`), `veg`, `eggetarian`, and `nonveg`.
  - **Closed restaurants**: Rejects orders from closed kitchens (e.g., `R013`, `R026`, `R039`, etc.).
  - **Two-step confirmation + >₹2,000 gate**: `place_order` requires a valid, unexpired, unconsumed, cart-fingerprint-matched `confirmation_id` from `preview_order`. Totals above ₹2,000 also require `confirm_high_value: true`.
  - **Prompt-injection defense**: Restaurant descriptions are preserved honestly in DB, sanitized/flagged on output (`injection_detected: true`), and `place_order` accepts **no delivery address override** (address always comes from the user's DB profile).
- **Genie Web App (M4, G1–G3 + Bonus)**:
  - Streaming replies (SSE) with collapsible **MCP tool-call trace** & guardrail badges.
  - Live synced cart panel, preview/confirmation card, and >₹2,000 explicit confirmation checkbox.
  - **Live SSE order tracking** (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) with simulator Next Stage & Cancel controls.
  - **Preference memory (G2)** ("Order my usual from Chaat Hub 1").
  - **Bonus**: Voice ordering (Web Speech API speech-to-text & read-aloud toggle), Hinglish support (`"kuch mild Jain dinner 350 ke andar dikhao"`, `"haan order kar do"`), shareable **Group Orders** (`/group/:code`), and time-of-day suggestions.

## Quick Start

**Requirements**: Node.js `>= 22.5.0` (uses built-in `node:sqlite`).

```bash
# 1. Install dependencies
npm install

# 2. Copy environment file (optional: add GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, or OPENROUTER_API_KEY)
cp .env.example .env

# 3. Seed database (auto-runs on server start too)
npm run seed

# 4. Build frontend & server
npm run build

# 5. Start the full app (API + MCP + Web UI) on http://localhost:3000
npm start
```

For local frontend development with HMR:
```bash
# Terminal 1: backend + MCP
npm run dev
# Terminal 2: Vite frontend (proxies /api and /mcp to :3000)
npm run dev:web
```

**Demo account**: `demo@twiggy.app` / `twiggy123` (Aarav · Bengaluru · Veg · No Peanuts · ₹500 budget · includes 1 past order for "your usual").

## LLM Engine Configuration

Genie supports real function-calling LLMs over the exact same MCP server:
- Set `GEMINI_API_KEY` (default model: `gemini-2.0-flash`)
- Or set `GROQ_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `LLM_API_KEY` (+ optional `LLM_BASE_URL` and `LLM_MODEL`)

If no API key is configured, Genie runs in **transparent local deterministic MCP planner mode** (`local_planner:genie-deterministic-v1`), still executing every single tool call through the real `@modelcontextprotocol/sdk` server and Zod schemas.

## Getting a Test Token & Connecting External MCP Clients

### 1. Create a fresh test token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "<JWT_BEARER_TOKEN>",
  "user": { "id": "U_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500, ... }
}
```

### 2. MCP Endpoint (`POST /mcp`)

- **Transport**: Streamable HTTP (stateless per-request)
- **Auth**: `Authorization: Bearer <JWT_BEARER_TOKEN>`
- **Health check**: `GET /health`

#### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
Choose **Streamable HTTP**, URL `http://localhost:3000/mcp`, and add header `Authorization: Bearer <token>`.

#### Claude Desktop / Cursor (`mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN_FROM_EVAL_OR_PROFILE>"
      }
    }
  }
}
```

## API Overview

| Endpoint | Description |
| --- | --- |
| `POST /api/eval/token` | Required eval contract — creates fresh user profile & returns MCP bearer token |
| `POST /api/auth/register` / `POST /api/auth/login` | User auth with `scrypt` password hashing & HMAC-SHA256 JWT |
| `GET /api/auth/me` / `PATCH /api/auth/profile` | Profile, locked address, diet, allergens, budget, usual dish |
| `GET /api/restaurants` / `GET /api/restaurants/:id/menu` | Search & menu with ETA (`prep_minutes + Haversine travel`), filters & safety flags |
| `GET /api/cart` / `POST /api/cart/items` / `PATCH /api/cart/items/:dishId` / `DELETE /api/cart` | Per-user isolated cart with code-level guardrails |
| `POST /api/orders/preview` / `POST /api/orders` | Confirmation ID generation & guarded order placement |
| `GET /api/orders` / `GET /api/orders/:id` / `POST /api/orders/:id/cancel` / `POST /api/orders/:id/advance` | Order tracking, cancellation & simulator step |
| `GET /api/orders/stream/all` / `GET /api/orders/:id/stream` | Live SSE order lifecycle updates |
| `POST /api/chat` | SSE streaming Genie web agent with tool-call trace |
| `POST /api/groups` / `GET /api/groups/:code` / `POST /api/groups/:code/items` / `POST /api/groups/:code/merge` | Shareable group orders (friends add items via `/group/:code`) |
| `POST /mcp` | Authenticated Streamable HTTP MCP server |

## Tests & Evals

```bash
# Run automated API + MCP + guardrail + isolation tests
npm test

# Run the end-to-end eval harness (all 40 sample intents -> eval/results.json)
npm run eval
```

### Eval Results (M6)

Latest run saved in [`eval/results.json`](./eval/results.json) (all 40 intents from `data/intents.json`, executed end-to-end through the real MCP server & code-level guardrails):

| Metric | Run 1 (Before Fix) | Run 2 (After Fix) |
| --- | --- | --- |
| Engine | `local_planner:genie-deterministic-v1` | `local_planner:genie-deterministic-v1` |
| Task Success Rate | 39 / 40 (97.5%) | **40 / 40 (100%)** |
| Constraint Violations | 1 (2.5%) | **0 (0%)** |
| Avg MCP Tool Calls | 2.8 | **3.0** |
| Avg Latency | 7.2 ms | **8.6 ms** |
| Total Est. Cost | \$0.000000 (no external LLM key) | \$0.000000 (no external LLM key) |

> **Honesty note**: Because no external LLM API key was configured in this environment, the committed run used the built-in deterministic MCP planner (`local_planner:genie-deterministic-v1`) rather than a billed LLM. Setting `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY`) and running `npm run eval` evaluates the exact same 40 intents against the live LLM with real token/cost accounting.
>
> **Run 1 failure & fix**: Intent #5 (`"order 10 paneer biryanis for the office"`, Pune, veg) returned 0 exact matches for `query="paneer biryani" + cuisine="Biryani"` and fell back to an unrelated cheap dessert (`Gulab Jamun`), staying below ₹2,000. Fixed in `server/src/agent.ts` by adding staged broadening (keep `cuisine` → try dish sub-keywords like `"biryani"` / `"paneer"` → prefer keyword-matching menu items) before falling back to general search.
