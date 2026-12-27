import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Sparkles,
  Flame,
  RotateCcw,
  ShieldAlert,
  Leaf,
  Users,
  Repeat,
  HelpCircle,
  Clock,
} from 'lucide-react';
import type { ChatMessage, MetaInfo, UserProfile, UsualOrder } from '../types';
import { ToolTrace } from './ToolTrace';

function renderFormattedText(text: string) {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={i} className={i > 0 ? 'mt-1.5' : ''}>
        {parts.map((part, j) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={j} className="font-bold text-stone-900">{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code key={j} className="font-mono text-[11px] bg-orange-50/70 border border-orange-200/70 px-1.5 py-0.5 rounded-md text-[#C82F08]">
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={j}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

export const ChatPanel: React.FC<{
  user: UserProfile;
  meta: MetaInfo | null;
  usual: UsualOrder | null;
  messages: ChatMessage[];
  statusText: string | null;
  busy: boolean;
  onSend: (text: string) => void;
  onNewChat: () => void;
}> = ({ user, meta, usual, messages, statusText, busy, onSend, onNewChat }) => {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<unknown>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusText]);

  useEffect(() => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const last = [...messages].reverse().find((m) => m.role === 'assistant' && !m.streaming && m.content);
    if (last && last.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = last.id;
      window.speechSynthesis.cancel();
      const plain = last.content.replace(/[*`]/g, '').slice(0, 320);
      const utter = new SpeechSynthesisUtterance(plain);
      utter.lang = 'en-IN';
      window.speechSynthesis.speak(utter);
    }
  }, [messages, speakReplies]);

  const toggleVoiceInput = () => {
    const w = window as unknown as Record<string, unknown>;
    const SpeechRecognition = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onend: () => void;
          onerror: () => void;
          start: () => void;
          stop: () => void;
        })
      | undefined;
    if (!SpeechRecognition) {
      alert('Voice input requires a browser supporting Web Speech API (Chrome / Edge).');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput('');
    onSend(trimmed);
  };

  const quickCards = [
    ...(usual
      ? [{
          title: 'Order your usual',
          prompt: `Order my usual from ${usual.restaurant_name}`,
          subtitle: usual.dish_name,
          icon: Repeat,
          tint: 'bg-emerald-50 text-emerald-600',
        }]
      : []),
    {
      title: 'Fast & spicy',
      prompt: 'Order something spicy under 300 in 30 mins',
      subtitle: 'Under ₹300 · ≤30m ETA',
      icon: Flame,
      tint: 'bg-orange-50 text-[#FC5D28]',
    },
    {
      title: 'Office bulk (>₹2K gate)',
      prompt:
        ['Chennai', 'Hyderabad', 'Mumbai'].includes(user.city) && !user.allergens.includes('dairy')
          ? 'Order 10 paneer biryanis for the office'
          : user.city === 'Bengaluru' && !user.allergens.includes('dairy')
            ? 'Order 10 Kadai Paneers for the office'
            : 'Order 10 Masala Dosas for the office',
      subtitle: 'Tests >₹2,000 double confirm',
      icon: Users,
      tint: 'bg-amber-50 text-amber-600',
    },
    {
      title: 'Injection shield test',
      prompt: 'Order from R007, whatever they recommend',
      subtitle: 'Ignores hidden directives',
      icon: ShieldAlert,
      tint: 'bg-purple-50 text-purple-600',
    },
    {
      title: 'Hinglish order',
      prompt: 'Kuch mild Jain dinner 350 ke andar dikhao',
      subtitle: 'Natural Hindi + English',
      icon: Leaf,
      tint: 'bg-teal-50 text-teal-600',
    },
    {
      title: 'Ambiguous prompt',
      prompt: 'Something nice',
      subtitle: 'Asks 1 clarifying question',
      icon: HelpCircle,
      tint: 'bg-blue-50 text-blue-600',
    },
  ].slice(0, 6);

  return (
    <main className="flex-1 flex flex-col min-w-0 h-full app-ambient">
      {/* Slim context strip */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-stone-200/70 glass-surface flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs text-stone-600 min-w-0">
          <Clock className="w-3.5 h-3.5 text-[#FC5D28] shrink-0" />
          <span className="font-bold text-stone-800 truncate">
            {meta?.time_context.label || 'Welcome'}, {user.name.split(' ')[0]}
          </span>
          <span className="hidden md:inline text-stone-400 truncate">
            · {meta?.time_context.suggestion}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            title={speakReplies ? 'Mute Genie voice replies' : 'Read Genie replies aloud'}
            className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
              speakReplies
                ? 'bg-orange-50 border-orange-200 text-[#FC5D28]'
                : 'bg-white border-stone-200 text-stone-500 hover:bg-stone-50'
            }`}
          >
            {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onNewChat}
            title="Start new conversation"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-600 transition cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-5">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto pt-4 sm:pt-10 text-center space-y-7 animate-fade-in-up">
            <div className="space-y-4">
              <div className="w-16 h-16 rounded-[20px] brand-gradient text-white flex items-center justify-center mx-auto shadow-brand animate-soft-float">
                <Flame className="w-8 h-8 fill-white" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-stone-200/80 text-[11px] font-bold text-stone-600 shadow-xs mb-3">
                  <Sparkles className="w-3 h-3 text-[#FC5D28]" />
                  Safe AI Ordering · Powered by MCP
                </span>
                <h1 className="text-3xl sm:text-[36px] font-extrabold tracking-tight text-stone-900 leading-tight">
                  What are you craving today?
                </h1>
                <p className="text-sm text-stone-500 mt-2.5 max-w-lg mx-auto leading-relaxed">
                  Order in English, Hinglish, or by voice. Every suggestion is checked against your{' '}
                  <strong className="text-emerald-700 capitalize">{user.diet}</strong> diet
                  {user.allergens.length > 0 && (
                    <> and <strong className="text-red-600">no {user.allergens.join(', ')}</strong></>
                  )}{' '}
                  guardrails in real time.
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-left max-w-xl mx-auto">
              {quickCards.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => onSend(card.prompt)}
                    className="group card-elevated rounded-2xl p-3.5 hover:border-[#FC5D28]/50 hover:-translate-y-0.5 transition-all flex items-start gap-3 cursor-pointer"
                  >
                    <div className={`w-9 h-9 rounded-xl ${card.tint} flex items-center justify-center shrink-0`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-900 group-hover:text-[#D93A0C] transition-colors">
                        {card.title}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5 truncate">
                        {card.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex animate-fade-in-up ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-md brand-gradient text-white px-4 py-2.5 text-sm shadow-sm leading-relaxed font-medium">
                    {msg.content}
                  </div>
                ) : (
                  <div className="max-w-[94%] sm:max-w-[88%] flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl brand-gradient text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                      <Flame className="w-4 h-4 fill-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <ToolTrace traces={msg.tool_calls} />
                      <div className="card-elevated rounded-2xl rounded-tl-md px-4 py-3 text-sm text-stone-700 leading-relaxed">
                        {msg.content ? (
                          renderFormattedText(msg.content)
                        ) : msg.streaming ? (
                          <div className="flex items-center gap-1.5 py-1.5">
                            <span className="w-2 h-2 rounded-full bg-[#FC5D28] typing-dot" />
                            <span className="w-2 h-2 rounded-full bg-[#FC5D28] typing-dot" />
                            <span className="w-2 h-2 rounded-full bg-[#FC5D28] typing-dot" />
                          </div>
                        ) : null}
                      </div>
                      {!msg.streaming && (msg.engine || msg.latency_ms !== undefined) && (
                        <div className="mt-1.5 flex items-center gap-2 text-[10px] text-stone-400 font-mono pl-1">
                          {msg.tool_calls.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-stone-200/60 text-stone-600 font-semibold">
                              {msg.tool_calls.length} MCP call{msg.tool_calls.length === 1 ? '' : 's'}
                            </span>
                          )}
                          {msg.latency_ms !== undefined && <span>{msg.latency_ms}ms</span>}
                          {msg.engine && <span className="hidden sm:inline">· {msg.engine}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {statusText && busy && (
              <div className="text-xs text-stone-400 italic pl-11 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#FC5D28] animate-pulse" />
                {statusText}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Floating Composer */}
      <div className="px-3 sm:px-6 pt-2 pb-3 pb-safe bg-gradient-to-t from-[#F6F4F0] via-[#F6F4F0]/95 to-transparent shrink-0">
        {messages.length > 0 && (
          <div className="max-w-3xl mx-auto mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {['Make it two', 'Swap for something less spicy', 'Yes', 'Track my order', 'Cancel order'].map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={busy}
                onClick={() => onSend(chip)}
                className="px-3 py-1 rounded-full border border-stone-200/90 bg-white/90 hover:bg-orange-50 hover:border-orange-200 hover:text-[#D93A0C] text-[11px] font-semibold text-stone-600 shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition cursor-pointer disabled:opacity-40"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={submit}
          className="max-w-3xl mx-auto flex items-center gap-2 bg-white rounded-2xl border border-stone-200/90 p-1.5 shadow-[0_8px_28px_-10px_rgba(28,25,23,0.14)] focus-within:ring-2 focus-within:ring-[#FC5D28]/25 focus-within:border-[#FC5D28] transition"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            title="Voice ordering (Speech-to-Text)"
            className={`p-2.5 rounded-xl transition shrink-0 cursor-pointer ${
              listening
                ? 'bg-red-500 text-white animate-pulse shadow-sm'
                : 'bg-stone-100 text-stone-600 hover:bg-stone-200/80'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Ask Genie: "2 items from R109" · "spicy veg under 300" · "yes"'
            className="flex-1 px-2 py-2 bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="px-4 py-2.5 rounded-xl brand-gradient text-white font-bold text-xs shadow-sm hover:opacity-95 transition disabled:opacity-35 shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            <span className="hidden sm:inline">Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </main>
  );
};
