import React, { useState } from 'react';
import {
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  ShieldCheck,
  AlertTriangle,
  MapPin,
  Clock,
  CheckCircle2,
  Users,
  Smartphone,
  CreditCard,
  Banknote,
  Truck,
} from 'lucide-react';
import type { CartSummary, OrderPreview, OrderView, PaymentMethod } from '../types';
import { OrderTracker } from './OrderTracker';

const PAYMENT_OPTIONS: Array<{ value: PaymentMethod; label: string; note: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'UPI', label: 'UPI', note: 'Simulated GPay / PhonePe (demo@upi)', icon: Smartphone },
  { value: 'CARD', label: 'Card', note: 'Simulated Visa •••• 4242', icon: CreditCard },
  { value: 'COD', label: 'COD', note: 'Pay cash at doorstep on delivery', icon: Banknote },
];

export const CartPanel: React.FC<{
  cart: CartSummary | null;
  preview: OrderPreview | null;
  activeOrders: OrderView[];
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onConfirmOrder: (confirmationId: string, confirmHighValue: boolean, paymentMethod: PaymentMethod) => void;
  onCancelOrder: (orderId: string) => void;
  onAdvanceOrder: (orderId: string) => void;
  onCreateGroup: () => void;
  busy?: boolean;
  fullWidthMobile?: boolean;
}> = ({
  cart,
  preview,
  activeOrders,
  onUpdateQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
  onCancelOrder,
  onAdvanceOrder,
  onCreateGroup,
  busy,
  fullWidthMobile,
}) => {
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const selectedPaymentMeta = PAYMENT_OPTIONS.find((p) => p.value === paymentMethod)!;
  const liveOrder = activeOrders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') || activeOrders[0];

  const freeDeliveryTarget = 500;
  const remainingForFree = cart ? Math.max(0, freeDeliveryTarget - cart.subtotal) : freeDeliveryTarget;
  const freeProgress = cart ? Math.min(100, Math.round((cart.subtotal / freeDeliveryTarget) * 100)) : 0;

  return (
    <aside
      className={`${
        fullWidthMobile ? 'w-full flex' : 'hidden lg:flex w-[360px] xl:w-[390px]'
      } shrink-0 bg-white border-l border-stone-200/80 flex-col h-full overflow-hidden`}
    >
      <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#FFF1EB] text-[#FC5D28] flex items-center justify-center">
            <ShoppingBag className="w-3.5 h-3.5" />
          </div>
          <h2 className="font-bold text-sm text-stone-900">Live Cart</h2>
          {cart && cart.item_count > 0 && (
            <span className="px-2 py-0.5 rounded-full brand-gradient text-white text-[10px] font-bold">
              {cart.item_count}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCreateGroup}
            title="Start shareable group order"
            className="p-2 rounded-lg text-stone-500 hover:bg-orange-50 hover:text-[#FC5D28] transition cursor-pointer"
          >
            <Users className="w-4 h-4" />
          </button>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              title="Clear cart"
              className="p-2 rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-safe">
        {!cart || cart.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 p-7 text-center">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50 border border-orange-100 text-[#FC5D28] flex items-center justify-center mx-auto mb-3">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-stone-800">Your cart is empty</p>
            <p className="text-xs text-stone-500 mt-1 leading-relaxed">
              Ask Genie for a meal or browse menus — safe items sync here live.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5 animate-fade-in-up">
            {/* Restaurant card */}
            {cart.restaurant && (
              <div className="flex items-center justify-between bg-stone-50 rounded-2xl px-3.5 py-2.5 border border-stone-200/70">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-stone-900 truncate">{cart.restaurant.name}</p>
                  <p className="text-[11px] text-stone-500">{cart.restaurant.cuisine} · {cart.restaurant.city}</p>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-stone-200 text-[11px] font-bold text-stone-700 shrink-0 shadow-2xs">
                  <Clock className="w-3 h-3 text-[#FC5D28]" />
                  {cart.eta_minutes}m
                </span>
              </div>
            )}

            {/* Free delivery progress bar */}
            <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/60 px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-emerald-600" />
                  {remainingForFree === 0
                    ? 'FREE delivery unlocked!'
                    : `Add ₹${remainingForFree} more for FREE delivery`}
                </span>
                <span className="font-mono text-[10px]">{freeProgress}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-emerald-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${freeProgress}%` }}
                />
              </div>
            </div>

            {/* Cart items */}
            <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-2xl bg-white overflow-hidden shadow-2xs">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="p-3 flex items-center justify-between gap-2.5 hover:bg-stone-50/50 transition-colors">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-3 h-3 rounded-xs border flex items-center justify-center shrink-0 ${
                          item.veg_type === 'veg' ? 'border-emerald-600' : item.veg_type === 'egg' ? 'border-amber-500' : 'border-red-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            item.veg_type === 'veg' ? 'bg-emerald-600' : item.veg_type === 'egg' ? 'bg-amber-500' : 'bg-red-600'
                          }`}
                        />
                      </span>
                      <p className="text-xs font-bold text-stone-900 truncate">{item.name}</p>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      ₹{item.unit_price} · Spice {item.spice_level}/5 {item.jain_friendly ? '· Jain' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                        className="p-1.5 hover:bg-stone-200/70 rounded-l-lg cursor-pointer transition"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 text-xs font-bold text-stone-900">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                        className="p-1.5 hover:bg-stone-200/70 rounded-r-lg cursor-pointer transition"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-xs font-bold text-stone-900 w-12 text-right font-mono">
                      ₹{item.line_total}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Receipt-style bill */}
            <div className="rounded-2xl bg-stone-50 border border-stone-200/70 p-3.5 space-y-2 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Item subtotal</span><span className="font-mono">₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Delivery fee</span>
                <span className="font-mono">
                  {cart.delivery_fee === 0 ? <strong className="text-emerald-600 font-sans">FREE</strong> : `₹${cart.delivery_fee}`}
                </span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Taxes &amp; GST (5%)</span><span className="font-mono">₹{cart.tax}</span>
              </div>
              <div className="border-t border-dashed border-stone-300 pt-2 mt-2 flex justify-between items-center">
                <span className="font-extrabold text-sm text-stone-900">To Pay</span>
                <span className="font-extrabold text-base text-stone-900 font-mono">₹{cart.total}</span>
              </div>
              <div className="flex items-start gap-1.5 text-[11px] text-stone-500 pt-1">
                <MapPin className="w-3.5 h-3.5 text-[#FC5D28] shrink-0 mt-0.5" />
                <span className="leading-snug">{cart.delivery_address}</span>
              </div>
            </div>

            {cart.requires_high_value_confirm && (
              <div className="flex items-start gap-2 rounded-xl bg-orange-50 border border-orange-200 p-3 text-xs text-orange-900">
                <AlertTriangle className="w-4 h-4 text-[#FC5D28] shrink-0 mt-0.5" />
                <span>
                  Order exceeds <strong>₹{cart.high_value_threshold}</strong>. Explicit second confirmation is enforced before placing.
                </span>
              </div>
            )}

            {/* Preview & Payment Card */}
            {preview ? (
              <div className="rounded-2xl border-2 border-[#FC5D28]/40 bg-gradient-to-b from-[#FFF8F5] to-white p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#C82F08]">
                    <ShieldCheck className="w-4 h-4" />
                    Preview Verified
                  </span>
                  <span className="font-mono text-[10px] font-semibold bg-white px-2 py-0.5 rounded-md border border-orange-200 text-stone-600">
                    {preview.confirmation_id}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-stone-700">Payment Method (simulated)</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PAYMENT_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = paymentMethod === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPaymentMethod(opt.value)}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                            active
                              ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                              : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-stone-500">{selectedPaymentMeta.note}</p>
                </div>

                {preview.requires_high_value_confirm && (
                  <label className="flex items-start gap-2 text-xs text-orange-900 bg-white border border-orange-200 rounded-xl p-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-[#FC5D28]"
                    />
                    <span>I explicitly confirm spending <strong>₹{preview.total}</strong> (&gt;₹2,000).</span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={busy || (preview.requires_high_value_confirm && !highValueChecked)}
                  onClick={() => {
                    onConfirmOrder(preview.confirmation_id, highValueChecked, paymentMethod);
                    setHighValueChecked(false);
                  }}
                  className="w-full py-3 rounded-xl brand-gradient text-white font-bold text-xs shadow-brand hover:opacity-95 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {paymentMethod === 'COD' ? 'Place COD Order' : `Pay via ${paymentMethod} & Order`} · ₹{preview.total}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onPreviewOrder}
                className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                Preview Order &amp; Choose Payment
              </button>
            )}
          </div>
        )}

        {liveOrder && (
          <div className="pt-3 border-t border-stone-100 space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
              Live Order Tracking (SSE)
            </h3>
            <OrderTracker
              order={liveOrder}
              onCancel={onCancelOrder}
              onAdvance={onAdvanceOrder}
            />
          </div>
        )}
      </div>
    </aside>
  );
};
