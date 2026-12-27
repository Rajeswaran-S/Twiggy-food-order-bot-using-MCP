import React, { useEffect, useState } from 'react';
import { Users, Copy, Check, Plus, ArrowLeft, ShoppingBag } from 'lucide-react';
import { api, getToken } from '../api';
import type { DishView, GroupOrder } from '../types';

export const GroupOrderView: React.FC<{ code: string; onBack: () => void; onMerged?: () => void }> = ({
  code,
  onBack,
  onMerged,
}) => {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [memberName, setMemberName] = useState('');
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const g = await api.getGroup(code);
      setGroup(g);
      if (g.restaurant) {
        const m = await api.getGroupMenu(code);
        setDishes(m.dishes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order not found');
    }
  };

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [code]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/group/${code}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const addItem = async (dishId: string) => {
    setError(null);
    setMessage(null);
    try {
      const updated = await api.addGroupItem(code, memberName.trim() || 'Friend', dishId, 1);
      setGroup(updated);
      setMessage('Added to the shared group order!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item');
    }
  };

  const mergeToCart = async () => {
    setError(null);
    try {
      const res = await api.mergeGroup(code);
      setMessage(
        `Merged ${res.added_count} item(s) into your cart!${res.skipped.length ? ` (${res.skipped.length} skipped by your safety guardrails)` : ''}`
      );
      onMerged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not merge');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Twiggy Genie
          </button>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FC5D28] text-white text-xs font-semibold cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Link Copied!' : 'Share Group Link'}
          </button>
        </div>

        {group && (
          <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FC5D28] mb-1">
                  <Users className="w-4 h-4" />
                  GROUP ORDER · {group.code}
                </div>
                <h1 className="text-2xl font-extrabold text-stone-900">{group.title}</h1>
                <p className="text-xs text-stone-500 mt-1">
                  Hosted by {group.host_name} · {group.restaurant ? `${group.restaurant.name} (${group.restaurant.cuisine})` : 'Any open restaurant'} · Host diet: <strong>{group.host_diet}</strong>
                </p>
              </div>
              {getToken() && group.status === 'OPEN' && group.items.length > 0 && (
                <button
                  type="button"
                  onClick={mergeToCart}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4" />
                  Merge into Host Cart (₹{group.subtotal})
                </button>
              )}
            </div>

            {message && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-3 py-2">{message}</div>}
            {error && <div className="rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs px-3 py-2">{error}</div>}

            <div>
              <label className="text-xs font-semibold text-stone-600 block mb-1">Your name</label>
              <input
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="e.g. Rohan"
                className="w-full max-w-xs px-3.5 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            {/* Current items */}
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Items Added ({group.items.length}) — Subtotal ₹{group.subtotal}
              </h2>
              {group.items.length === 0 ? (
                <p className="text-xs text-stone-400">No items added yet — pick a dish below!</p>
              ) : (
                group.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs bg-white rounded-xl px-3 py-2 border border-stone-100">
                    <span><strong>{item.member_name}</strong>: {item.quantity}× {item.name}</span>
                    <span className="font-bold">₹{item.line_total}</span>
                  </div>
                ))
              )}
            </div>

            {dishes.length > 0 && group.status === 'OPEN' && (
              <div>
                <h2 className="text-sm font-bold text-stone-900 mb-3">Add from {group.restaurant?.name}</h2>
                <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {dishes.slice(0, 18).map((d) => (
                    <div key={d.id} className="rounded-xl border border-stone-200 p-3 flex flex-col justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-stone-900">{d.name}</p>
                        <p className="text-[11px] text-stone-500">₹{d.price} · {d.veg_type} · Spice {d.spice_level}/5</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void addItem(d.id)}
                        className="w-full py-1.5 rounded-lg bg-[#FC5D28] hover:bg-[#E04816] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
