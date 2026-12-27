import type {
  CartSummary,
  DishView,
  GroupOrder,
  MetaInfo,
  OrderPreview,
  OrderView,
  RestaurantSummary,
  ToolCallTrace,
  UserProfile,
  UsualOrder,
} from './types';

const TOKEN_KEY = 'twiggy_genie_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  meta: () => request<MetaInfo>('/api/meta'),
  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    budget: number;
  }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => request<{ user: UserProfile; usual: UsualOrder | null }>('/api/auth/me'),
  updateProfile: (patch: Partial<UserProfile>) =>
    request<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  restaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') sp.set(k, String(v));
    });
    return request<{ restaurants: RestaurantSummary[]; total_matches: number }>(`/api/restaurants?${sp.toString()}`);
  },
  menu: (restaurantId: string) =>
    request<{ restaurant: RestaurantSummary; dishes: DishView[]; total_dishes_on_menu: number; safe_dishes_count: number }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`
    ),
  cart: () => request<CartSummary>('/api/cart'),
  addToCart: (dish_id: string, quantity = 1, replace_cart = false) =>
    request<CartSummary>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),
  updateCartItem: (dishId: string, quantity: number) =>
    request<CartSummary>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: () => request<CartSummary>('/api/cart', { method: 'DELETE' }),
  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST' }),
  placeOrder: (confirmation_id: string, confirm_high_value = false, payment_method: 'UPI' | 'CARD' | 'COD' = 'UPI') =>
    request<OrderView>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, confirm_high_value, payment_method }),
    }),
  orders: () => request<{ orders: OrderView[]; usual: UsualOrder | null }>('/api/orders'),
  cancelOrder: (orderId: string) =>
    request<OrderView>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }),
  advanceOrder: (orderId: string) =>
    request<OrderView>(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: 'POST' }),
  createGroup: (title?: string, restaurant_id?: string) =>
    request<GroupOrder>('/api/groups', { method: 'POST', body: JSON.stringify({ title, restaurant_id }) }),
  getGroup: (code: string) => request<GroupOrder>(`/api/groups/${encodeURIComponent(code)}`),
  getGroupMenu: (code: string) =>
    request<{ restaurant: RestaurantSummary | null; dishes: DishView[] }>(`/api/groups/${encodeURIComponent(code)}/menu`),
  addGroupItem: (code: string, member_name: string, dish_id: string, quantity = 1) =>
    request<GroupOrder>(`/api/groups/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify({ member_name, dish_id, quantity }),
    }),
  mergeGroup: (code: string) =>
    request<{ cart: CartSummary; added_count: number; skipped: Array<{ member: string; dish: string; reason: string }> }>(
      `/api/groups/${encodeURIComponent(code)}/merge`,
      { method: 'POST' }
    ),
};

export interface ChatStreamHandlers {
  onStatus?: (text: string) => void;
  onToolStart?: (ev: { id: string; name: string; args: Record<string, unknown> }) => void;
  onToolResult?: (trace: ToolCallTrace) => void;
  onToken?: (text: string) => void;
  onCartUpdate?: (cart: CartSummary) => void;
  onPreview?: (preview: OrderPreview) => void;
  onOrderPlaced?: (order: OrderView) => void;
  onDone?: (res: {
    session_id: string;
    reply: string;
    engine: string;
    tool_calls: ToolCallTrace[];
    latency_ms: number;
    cart: CartSummary;
    preview: OrderPreview | null;
    order: OrderView | null;
  }) => void;
  onError?: (message: string) => void;
}

export async function streamChat(
  message: string,
  sessionId: string | undefined,
  handlers: ChatStreamHandlers
): Promise<void> {
  const token = getToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, session_id: sessionId, stream: true }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ message: `Chat failed (${res.status})` }));
    handlers.onError?.(err.message || 'Chat request failed');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) {
      const line = part.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        const event = JSON.parse(line.slice(5).trim());
        switch (event.type) {
          case 'status': handlers.onStatus?.(event.text); break;
          case 'tool_start': handlers.onToolStart?.(event); break;
          case 'tool_result': handlers.onToolResult?.(event.trace); break;
          case 'token': handlers.onToken?.(event.text); break;
          case 'cart_update': handlers.onCartUpdate?.(event.cart); break;
          case 'preview': handlers.onPreview?.(event.preview); break;
          case 'order_placed': handlers.onOrderPlaced?.(event.order); break;
          case 'done': handlers.onDone?.(event.response); break;
          case 'error': handlers.onError?.(event.message); break;
        }
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
