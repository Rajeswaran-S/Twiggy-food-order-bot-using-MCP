import React from 'react';
import { CheckCircle2, Clock, Bike, ChefHat, XCircle, FastForward, Receipt } from 'lucide-react';
import type { OrderView } from '../types';

const STEPS = [
  { key: 'PLACED', label: 'Placed', icon: CheckCircle2 },
  { key: 'ACCEPTED', label: 'Accepted', icon: Clock },
  { key: 'PREPARING', label: 'Cooking', icon: ChefHat },
  { key: 'OUT_FOR_DELIVERY', label: 'On way', icon: Bike },
  { key: 'DELIVERED', label: 'Arrived', icon: CheckCircle2 },
] as const;

export const OrderTracker: React.FC<{
  order: OrderView;
  onCancel: (orderId: string) => void;
  onAdvance: (orderId: string) => void;
}> = ({ order, onCancel, onAdvance }) => {
  const isCancelled = order.status === 'CANCELLED';
  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status);
  const canAdvance = !isCancelled && order.status !== 'DELIVERED';
  const isLive = !isCancelled && order.status !== 'DELIVERED';

  return (
    <div className="rounded-2xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(28,25,23,0.08)] space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-stone-900">
              <Receipt className="w-3.5 h-3.5 text-stone-400" />
              {order.id}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                isCancelled
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : order.status === 'DELIVERED'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-orange-50 text-[#D93A0C] border border-orange-200'
              }`}
            >
              {isLive && (
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping-slow absolute inline-flex h-full w-full rounded-full bg-[#FC5D28] opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#FC5D28]" />
                </span>
              )}
              {order.status.replaceAll('_', ' ')}
            </span>
          </div>
          <p className="text-xs text-stone-500 mt-1 truncate">
            <strong className="text-stone-700">{order.restaurant_name}</strong> · ₹{order.total}
          </p>
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-stone-100 text-[10px] font-semibold text-stone-600">
              {order.status === 'DELIVERED' ? 'Delivered' : `ETA ~${order.eta_minutes} mins`}
            </span>
            {order.payment_method && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-50/80 border border-emerald-200/70 text-[10px] font-semibold text-emerald-700">
                {order.payment_method === 'COD' ? 'COD · Pay on delivery' : `${order.payment_method} · Paid (mock)`}
              </span>
            )}
          </div>
        </div>
      </div>

      {isCancelled ? (
        <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>Order was cancelled.</span>
        </div>
      ) : (
        <div className="pt-1 pb-0.5">
          <div className="flex items-center justify-between gap-0.5">
            {STEPS.map((step, i) => {
              const Icon = step.icon;
              const done = i <= currentIdx;
              const active = i === currentIdx && isLive;
              return (
                <React.Fragment key={step.key}>
                  <div className="flex flex-col items-center gap-1.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                        active
                          ? 'brand-gradient text-white ring-4 ring-orange-100 scale-105'
                          : done
                            ? 'bg-emerald-500 text-white'
                            : 'bg-stone-100 text-stone-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <span className={`text-[9px] font-bold text-center leading-tight ${done ? 'text-stone-800' : 'text-stone-400'}`}>
                      {step.label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div className="flex-1 h-1 mb-4 rounded-full bg-stone-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          i < currentIdx ? 'bg-emerald-500 w-full' : 'w-0'
                        }`}
                      />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}

      {order.timeline.length > 0 && (
        <p className="text-[11px] text-stone-600 bg-stone-50 border border-stone-100 rounded-xl px-3 py-2 leading-snug">
          {order.timeline[order.timeline.length - 1].note}
        </p>
      )}

      {(canAdvance || canCancel) && (
        <div className="flex items-center gap-2 pt-0.5">
          {canAdvance && (
            <button
              type="button"
              onClick={() => onAdvance(order.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-[11px] font-bold text-stone-700 transition cursor-pointer"
            >
              <FastForward className="w-3 h-3 text-[#FC5D28]" />
              Advance Stage
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              onClick={() => onCancel(order.id)}
              className="px-3 py-2 rounded-xl border border-red-200 bg-red-50/50 text-red-600 hover:bg-red-50 text-[11px] font-bold transition cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
};
