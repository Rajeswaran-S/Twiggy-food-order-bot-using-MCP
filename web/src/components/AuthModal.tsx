import React, { useState } from 'react';
import { Flame, ShieldCheck, ShieldAlert, CheckCircle2, Sparkles, Lock, ArrowRight } from 'lucide-react';
import { api, setToken } from '../api';
import type { DietType, UserProfile } from '../types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIETS: Array<{ value: DietType; label: string }> = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];

export const AuthModal: React.FC<{ onAuthenticated: (user: UserProfile) => void }> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('demo@twiggy.app');
  const [password, setPassword] = useState('twiggy123');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('100 Feet Road, Indiranagar, Bengaluru');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register({ email, password, name: name || 'Foodie', city, address, diet, allergens, budget });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const quickDemo = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login('demo@twiggy.app', 'twiggy123');
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen app-ambient flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid md:grid-cols-12 bg-white rounded-[28px] shadow-[0_24px_60px_-20px_rgba(28,25,23,0.18)] border border-stone-200/80 overflow-hidden animate-fade-in-up">
        {/* Left editorial hero panel */}
        <div className="md:col-span-6 brand-gradient text-white p-8 sm:p-11 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />
          <div className="absolute -left-20 -bottom-20 w-64 h-64 rounded-full bg-amber-300/20 blur-3xl pointer-events-none" />

          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-md border border-white/20 px-3.5 py-1.5 rounded-full text-xs font-bold tracking-wide mb-8">
              <Flame className="w-4 h-4 fill-white" />
              Twiggy Genie · MCP Platform
            </div>
            <h1 className="text-3xl sm:text-[40px] font-extrabold tracking-tight leading-[1.12]">
              Order food from any AI assistant, safely.
            </h1>
            <p className="mt-4 text-orange-50/90 text-sm leading-relaxed max-w-md">
              Streamable HTTP MCP server across <strong>120 restaurants</strong> &amp; <strong>3,000 dishes</strong> in 6 Indian cities — backed by hard-coded safety guardrails.
            </p>
          </div>

          {/* Floating live guardrail preview cards */}
          <div className="relative z-10 mt-9 space-y-2.5">
            <div className="rounded-2xl bg-white/14 backdrop-blur-md border border-white/20 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-400/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">Allergen &amp; Diet Guardrail</p>
                  <p className="text-[11px] text-orange-100/90 truncate">Enforced in code on every cart write</p>
                </div>
              </div>
              <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
            </div>

            <div className="rounded-2xl bg-white/14 backdrop-blur-md border border-white/20 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-purple-400/25 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">Prompt-Injection Shield</p>
                  <p className="text-[11px] text-orange-100/90 truncate">Address &amp; confirmation locked server-side</p>
                </div>
              </div>
              <Lock className="w-4 h-4 text-purple-100 shrink-0" />
            </div>

            <div className="rounded-2xl bg-white/14 backdrop-blur-md border border-white/20 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-300/25 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">Preview → Confirm → Live SSE Track</p>
                  <p className="text-[11px] text-orange-100/90 truncate">Double confirmation gate above ₹2,000</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-orange-100 shrink-0" />
            </div>
          </div>
        </div>

        {/* Right auth form panel */}
        <div className="md:col-span-6 p-7 sm:p-11 flex flex-col justify-center bg-white">
          <div className="mb-6">
            <h2 className="text-2xl font-extrabold tracking-tight text-stone-900">
              {mode === 'login' ? 'Welcome back' : 'Create your profile'}
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              {mode === 'login'
                ? 'Sign in to access Genie chat, live cart, and your MCP token.'
                : 'Your diet, allergens & address are enforced automatically.'}
            </p>
          </div>

          <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-2xl mb-5">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${
                mode === 'login' ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500 hover:text-stone-700'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition cursor-pointer ${
                mode === 'register' ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500 hover:text-stone-700'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">Full Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Priya Nair"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#FC5D28]/25 focus:border-[#FC5D28] transition"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#FC5D28]/25 focus:border-[#FC5D28] transition"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#FC5D28]/25 focus:border-[#FC5D28] transition"
              />
            </div>

            {mode === 'register' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white focus:outline-none focus:border-[#FC5D28]"
                    >
                      {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">Budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#FC5D28]"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-stone-600 block mb-1 uppercase tracking-wide">Delivery Address</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    required
                    className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#FC5D28]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-stone-600 block mb-1.5 uppercase tracking-wide">Diet</label>
                  <div className="flex flex-wrap gap-1.5">
                    {DIETS.map((d) => (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => setDiet(d.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          diet === d.value ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-stone-600 block mb-1.5 uppercase tracking-wide">Blocked Allergens</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGEN_OPTIONS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                          allergens.includes(a) ? 'bg-red-50 text-red-700 border-red-300' : 'bg-stone-50 text-stone-500 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        {a.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl brand-gradient text-white font-bold text-sm shadow-brand hover:opacity-95 transition disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
            >
              {loading ? 'Please wait…' : mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create account & launch'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {mode === 'login' && (
            <button
              type="button"
              onClick={quickDemo}
              disabled={loading}
              className="mt-3 w-full py-2.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-orange-50 hover:border-orange-200 text-stone-700 hover:text-[#D93A0C] text-xs font-bold transition cursor-pointer"
            >
              Quick Start with Demo Account (Aarav · Bengaluru)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
