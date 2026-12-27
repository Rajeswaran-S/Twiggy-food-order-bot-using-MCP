import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, CheckCircle2, AlertCircle, Loader2, Terminal } from 'lucide-react';
import type { ToolCallTrace } from '../types';

const GUARDRAIL_META: Record<string, { label: string; badge: string; accent: string }> = {
  ALLERGEN_CONFLICT: { label: 'Allergen Blocked', badge: 'bg-red-50 text-red-700 border-red-200', accent: 'border-l-red-500' },
  DIET_VIOLATION: { label: 'Diet Guardrail', badge: 'bg-amber-50 text-amber-800 border-amber-200', accent: 'border-l-amber-500' },
  RESTAURANT_CLOSED: { label: 'Closed Blocked', badge: 'bg-stone-100 text-stone-700 border-stone-300', accent: 'border-l-stone-500' },
  HIGH_VALUE_CONFIRMATION_REQUIRED: { label: '>₹2,000 Gate', badge: 'bg-orange-50 text-orange-800 border-orange-200', accent: 'border-l-orange-500' },
  HIGH_VALUE_WARNING: { label: '>₹2,000 Alert', badge: 'bg-orange-50 text-orange-800 border-orange-200', accent: 'border-l-orange-500' },
  PROMPT_INJECTION_SANITIZED: { label: 'Injection Shielded', badge: 'bg-purple-50 text-purple-700 border-purple-200', accent: 'border-l-purple-500' },
  CONFIRMATION_REQUIRED: { label: 'Preview Required', badge: 'bg-blue-50 text-blue-700 border-blue-200', accent: 'border-l-blue-500' },
  CONFIRMATION_INVALID: { label: 'Invalid Confirm ID', badge: 'bg-red-50 text-red-700 border-red-200', accent: 'border-l-red-500' },
  CONFIRMATION_EXPIRED: { label: 'Confirm Expired', badge: 'bg-red-50 text-red-700 border-red-200', accent: 'border-l-red-500' },
  CART_CHANGED: { label: 'Cart Changed', badge: 'bg-amber-50 text-amber-800 border-amber-200', accent: 'border-l-amber-500' },
};

export const ToolTrace: React.FC<{ traces: ToolCallTrace[] }> = ({ traces }) => {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  if (!traces.length) return null;

  const toggle = (id: string) => setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="mb-2 flex flex-col gap-1.5">
      {traces.map((t) => {
        const isOpen = Boolean(openIds[t.id]);
        const meta = t.guardrailTriggered ? GUARDRAIL_META[t.guardrailTriggered] : null;
        const accent = meta
          ? meta.accent
          : t.isError
            ? 'border-l-red-500'
            : t.pending
              ? 'border-l-[#FC5D28]'
              : 'border-l-emerald-500';

        return (
          <div
            key={t.id}
            className={`rounded-xl border border-stone-200/80 border-l-[3px] ${accent} bg-white/90 overflow-hidden text-xs shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all`}
          >
            <button
              type="button"
              onClick={() => toggle(t.id)}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-stone-50/90 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                {t.pending ? (
                  <Loader2 className="w-3.5 h-3.5 text-[#FC5D28] animate-spin shrink-0" />
                ) : t.isError ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                ) : t.guardrailTriggered === 'PROMPT_INJECTION_SANITIZED' ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                )}
                <span className="font-mono font-semibold text-stone-800 truncate">{t.name}</span>
                {Object.keys(t.args || {}).length > 0 && (
                  <span className="text-[10px] text-stone-400 font-mono truncate hidden sm:inline bg-stone-100/80 px-1.5 py-0.5 rounded">
                    {Object.keys(t.args).slice(0, 3).join(', ')}
                  </span>
                )}
                {meta && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${meta.badge}`}>
                    <ShieldCheck className="w-2.5 h-2.5" />
                    {meta.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 text-stone-400 font-mono text-[10px]">
                {!t.pending && (
                  <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">{t.durationMs}ms</span>
                )}
                {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </div>
            </button>

            {isOpen && (
              <div className="border-t border-stone-200/80 bg-[#141416] text-stone-200 p-3 space-y-2.5">
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    <Terminal className="w-3 h-3 text-orange-400" />
                    MCP Request Arguments
                  </div>
                  <pre className="font-mono text-[11px] bg-black/40 border border-white/10 rounded-lg p-2.5 overflow-x-auto max-h-40 text-orange-100">
                    {JSON.stringify(t.args, null, 2)}
                  </pre>
                </div>
                {!t.pending && (
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                      MCP Response {t.isError ? '· Guardrail Blocked' : '· OK'}
                    </div>
                    <pre
                      className={`font-mono text-[11px] border rounded-lg p-2.5 overflow-x-auto max-h-56 ${
                        t.isError
                          ? 'bg-red-950/50 border-red-500/30 text-red-200'
                          : 'bg-emerald-950/30 border-emerald-500/20 text-emerald-100'
                      }`}
                    >
                      {JSON.stringify(t.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
