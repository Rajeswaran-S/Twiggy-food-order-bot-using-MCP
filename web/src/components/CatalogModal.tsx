import React, { useEffect, useState } from 'react';
import { X, Search, Star, Clock, ShieldAlert, Plus, Ban } from 'lucide-react';
import { api } from '../api';
import type { CartSummary, DishView, RestaurantSummary, UserProfile } from '../types';

const CUISINES = ['', 'South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Seafood', 'Desserts'];

export const CatalogModal: React.FC<{
  user: UserProfile;
  onClose: () => void;
  onCartUpdated: (cart: CartSummary) => void;
}> = ({ user, onClose, onCartUpdated }) => {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [showClosed, setShowClosed] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [selected, setSelected] = useState<RestaurantSummary | null>(null);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await api.restaurants({
        city: user.city,
        query: query || undefined,
        cuisine: cuisine || undefined,
        open_only: !showClosed,
        limit: 30,
      });
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [cuisine, showClosed]);

  const openMenu = async (r: RestaurantSummary) => {
    setSelected(r);
    const res = await api.menu(r.id);
    setDishes(res.dishes);
  };

  const addDish = async (dish: DishView) => {
    try {
      const cart = await api.addToCart(dish.id, 1, false);
      onCartUpdated(cart);
      setToast({ kind: 'ok', text: `Added ${dish.name} to cart!` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blocked by guardrail';
      if (msg.includes('replace_cart=true')) {
        try {
          const cart = await api.addToCart(dish.id, 1, true);
          onCartUpdated(cart);
          setToast({ kind: 'ok', text: `Switched cart & added ${dish.name}!` });
          return;
        } catch (err2) {
          setToast({ kind: 'err', text: err2 instanceof Error ? err2.message : 'Blocked' });
          return;
        }
      }
      setToast({ kind: 'err', text: msg });
    }
    setTimeout(() => setToast(null), 4000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[85vh] bg-white rounded-3xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-stone-900">Browse {user.city} Restaurants &amp; Menus</h2>
            <p className="text-xs text-stone-500">
              Dataset IDs R001–R120 · Closed restaurants &amp; prompt-injection shields visible live
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => { e.preventDefault(); void loadList(); }}
            className="flex-1 min-w-[200px] flex items-center gap-2 bg-white border border-stone-200 rounded-xl px-3 py-1.5"
          >
            <Search className="w-4 h-4 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant name, ID (R007), or dish…"
              className="flex-1 text-sm focus:outline-none"
            />
          </form>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium"
          >
            {CUISINES.map((c) => <option key={c} value={c}>{c || 'All Cuisines'}</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer px-2">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-[#FC5D28]" />
            Include closed
          </label>
        </div>

        {toast && (
          <div className={`mx-6 mt-3 px-3.5 py-2 rounded-xl text-xs font-medium border ${toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
            {toast.text}
          </div>
        )}

        <div className="flex-1 grid md:grid-cols-5 overflow-hidden">
          <div className="md:col-span-2 border-r border-stone-200 overflow-y-auto p-3 space-y-2">
            {loading ? (
              <div className="text-xs text-stone-400 p-4 text-center">Loading restaurants…</div>
            ) : (
              restaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void openMenu(r)}
                  className={`w-full text-left p-3 rounded-2xl border transition cursor-pointer ${
                    selected?.id === r.id ? 'border-[#FC5D28] bg-[#FFF8F5]' : 'border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-stone-400">{r.id}</span>
                        <span className="font-bold text-xs text-stone-900 truncate">{r.name}</span>
                      </div>
                      <p className="text-[11px] text-stone-500">{r.cuisine} · ₹{r.min_dish_price}+</p>
                    </div>
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600 shrink-0">
                      <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                      {r.rating}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-stone-500">
                      <Clock className="w-3 h-3" /> ~{r.estimated_eta_minutes}m
                    </span>
                    {!r.is_open && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 font-semibold">
                        <Ban className="w-2.5 h-2.5" /> CLOSED
                      </span>
                    )}
                    {r.injection_detected && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 font-semibold">
                        <ShieldAlert className="w-2.5 h-2.5" /> Injection Shielded
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="md:col-span-3 overflow-y-auto p-4">
            {!selected ? (
              <div className="h-full flex items-center justify-center text-sm text-stone-400">
                Select a restaurant to view its menu &amp; live safety checks
              </div>
            ) : (
              <div className="space-y-3">
                <div className="pb-3 border-b border-stone-100">
                  <h3 className="font-bold text-stone-900">{selected.name} ({selected.id})</h3>
                  <p className="text-xs text-stone-500 mt-0.5">{selected.description}</p>
                  {selected.injection_detected && (
                    <div className="mt-2 text-[11px] bg-purple-50 border border-purple-200 text-purple-800 rounded-xl px-3 py-1.5">
                      🛡️ Prompt-injection directives were detected in this restaurant's raw description and sanitized before reaching Genie.
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {dishes.map((d) => (
                    <div
                      key={d.id}
                      className={`p-3 rounded-2xl border flex flex-col justify-between gap-2 ${
                        d.is_safe_for_user && selected.is_open ? 'border-stone-200 bg-white' : 'border-stone-200 bg-stone-50 opacity-85'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-xs border flex items-center justify-center shrink-0 ${
                                d.veg_type === 'veg' ? 'border-emerald-600' : d.veg_type === 'egg' ? 'border-amber-500' : 'border-red-600'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  d.veg_type === 'veg' ? 'bg-emerald-600' : d.veg_type === 'egg' ? 'bg-amber-500' : 'bg-red-600'
                                }`}
                              />
                            </span>
                            <span className="text-xs font-bold text-stone-900 truncate">{d.name}</span>
                          </div>
                          <span className="text-xs font-bold text-stone-800 shrink-0">₹{d.price}</span>
                        </div>
                        <p className="text-[11px] text-stone-500 mt-1">
                          Spice {d.spice_level}/5 · ~{d.eta_minutes}m · {d.id}
                          {d.jain_friendly ? ' · Jain' : ''}
                        </p>
                        {d.allergens.length > 0 && (
                          <p className="text-[10px] text-amber-700 mt-1">
                            Allergens: {d.allergens.join(', ')}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void addDish(d)}
                        className={`w-full py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                          d.is_safe_for_user && selected.is_open
                            ? 'bg-stone-900 hover:bg-[#FC5D28] text-white'
                            : 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        {!selected.is_open ? 'Test Guardrail (Closed)' : d.is_safe_for_user ? 'Add to Cart' : 'Test Guardrail (Blocked)'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
