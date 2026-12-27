export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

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
  is_eval?: boolean;
}

export interface UsualOrder {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  order_count: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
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
  items: CartItem[];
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
  restaurant: { id: string; name: string; city: string; cuisine: string; is_open: boolean };
  items: CartItem[];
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
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  payment_method?: PaymentMethod;
  payment_status?: 'PAID' | 'PENDING_COD';
  created_at: string;
  updated_at: string;
  timeline: Array<{ status: string; note: string; created_at: string }>;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
  guardrailTriggered?: string | null;
  pending?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: ToolCallTrace[];
  engine?: string;
  latency_ms?: number;
  preview?: OrderPreview | null;
  streaming?: boolean;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  injection_detected: boolean;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  estimated_eta_minutes: number;
  min_dish_price: number;
  max_dish_price: number;
  matching_dishes_count: number;
}

export interface DishView {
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
  eta_minutes: number;
  is_safe_for_user: boolean;
  safety_issues: string[];
}

export interface MetaInfo {
  cities: string[];
  allergens: string[];
  diets: DietType[];
  cuisines: string[];
  mcp_tools: string[];
  high_value_threshold: number;
  llm_provider: { kind: string; model: string };
  time_context: { slot: string; label: string; suggestion: string };
}

export interface GroupOrder {
  code: string;
  title: string;
  status: string;
  host_name: string;
  host_city: string;
  host_diet: DietType;
  host_allergens: string[];
  restaurant: { id: string; name: string; cuisine: string; city: string; is_open: boolean } | null;
  items: Array<{
    id: number;
    member_name: string;
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    allergens: string[];
  }>;
  subtotal: number;
}
