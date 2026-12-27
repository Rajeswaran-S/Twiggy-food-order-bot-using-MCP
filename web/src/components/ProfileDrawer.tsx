import React, { useState } from 'react';
import { X, ShieldCheck, Copy, Check } from 'lucide-react';
import { api, getToken } from '../api';
import type { DietType, UserProfile } from '../types';

const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIETS: DietType[] = ['veg', 'jain', 'eggetarian', 'nonveg'];

export const ProfileDrawer: React.FC<{
  user: UserProfile;
  onClose: () => void;
  onSaved: (user: UserProfile) => void;
}> = ({ user, onClose, onSaved }) => {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const toggle = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({ name, city, address, diet, allergens, budget });
      onSaved(res.user);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const copyToken = async () => {
    const token = getToken();
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-stone-900">Safety Profile &amp; Address</h2>
            <p className="text-xs text-stone-500">Enforced in code on every MCP tool call</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div>
            <label className="text-xs font-semibold text-stone-600 block mb-1">Display Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#FC5D28]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-stone-600 block mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white focus:outline-none focus:border-[#FC5D28]"
              >
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600 block mb-1">Default Budget (₹)</label>
              <input
                type="number"
                min={100}
                max={20000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#FC5D28]"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600 block mb-1">
              Locked Delivery Address
            </label>
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#FC5D28]"
            />
            <p className="text-[11px] text-stone-400 mt-1">
              Restaurant prompt injections can never override this address.
            </p>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600 block mb-2">Dietary Guardrail</label>
            <div className="grid grid-cols-2 gap-2">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border capitalize transition cursor-pointer ${diet === d ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'}`}
                >
                  {d === 'nonveg' ? 'Non-Veg' : d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600 block mb-2">
              Blocked Allergens ({allergens.length})
            </label>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggle(a)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${allergens.includes(a) ? 'bg-red-50 text-red-700 border-red-300' : 'bg-stone-50 text-stone-500 border-stone-200 hover:bg-stone-100'}`}
                >
                  {allergens.includes(a) ? '✕ ' : '+ '}{a.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
              <ShieldCheck className="w-3.5 h-3.5 text-[#FC5D28]" />
              Connect External MCP Client
            </div>
            <p className="text-[11px] text-stone-500">
              Use <code className="font-mono bg-white px-1 py-0.5 rounded border border-stone-200">/mcp</code> with your Bearer token in Claude Desktop, Cursor, or MCP Inspector.
            </p>
            <button
              type="button"
              onClick={copyToken}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Bearer Token Copied!' : 'Copy MCP Bearer Token'}
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-[#FC5D28] hover:bg-[#E04816] text-white font-semibold text-sm transition disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save Safety Profile'}
          </button>
        </form>
      </div>
    </div>
  );
};
