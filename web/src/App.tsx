import React, { useEffect, useRef, useState } from 'react';
import {
  Flame,
  MapPin,
  ShieldAlert,
  Store,
  LogOut,
  Users,
  Cpu,
  Download,
  WifiOff,
  MessageSquare,
  ShoppingBag,
  User,
} from 'lucide-react';
import { api, getToken, setToken, streamChat } from './api';
import type {
  CartSummary,
  ChatMessage,
  MetaInfo,
  OrderPreview,
  OrderView,
  PaymentMethod,
  UserProfile,
  UsualOrder,
} from './types';
import { AuthModal } from './components/AuthModal';
import { ProfileDrawer } from './components/ProfileDrawer';
import { ChatPanel } from './components/ChatPanel';
import { CartPanel } from './components/CartPanel';
import { CatalogModal } from './components/CatalogModal';
import { GroupOrderView } from './components/GroupOrderView';

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [usual, setUsual] = useState<UsualOrder | null>(null);
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [mobileTab, setMobileTab] = useState<'chat' | 'cart'>('chat');
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);
  const [groupCode, setGroupCode] = useState<string | null>(() => {
    const m = window.location.pathname.match(/^\/group\/([A-Za-z0-9]+)/);
    return m ? m[1].toUpperCase() : null;
  });
  const sseRef = useRef<EventSource | null>(null);

  const loadWorkspaceData = async () => {
    const [c, o] = await Promise.all([api.cart(), api.orders()]);
    setCart(c);
    setOrders(o.orders);
    setUsual(o.usual);
  };

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    const onAppInstalled = () => setInstallPrompt(null);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'menus' && user) {
      setShowCatalog(true);
    }
  }, [user]);

  useEffect(() => {
    void api.meta().then(setMeta).catch(() => {});
    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then(async (res) => {
        setUser(res.user);
        setUsual(res.usual);
        await loadWorkspaceData();
      })
      .catch(() => {
        setToken(null);
      })
      .finally(() => setBooting(false));
  }, []);

  // Subscribe to live user order updates (G3 SSE)
  useEffect(() => {
    if (!user) return;
    const token = getToken();
    if (!token) return;
    const ctrl = new AbortController();

    const connect = async () => {
      try {
        const res = await fetch('/api/orders/stream/all', {
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) return;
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
            const parsed = JSON.parse(line.slice(5).trim());
            if (parsed.type === 'order_update' && parsed.event) {
              const ev = parsed.event;
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === ev.order_id
                    ? {
                        ...o,
                        status: ev.status,
                        eta_minutes: ev.eta_minutes,
                        updated_at: ev.updated_at,
                        timeline: [...o.timeline, { status: ev.status, note: ev.note, created_at: ev.updated_at }],
                      }
                    : o
                )
              );
            }
          }
        }
      } catch {
        // stream closed
      }
    };

    void connect();
    return () => {
      ctrl.abort();
      sseRef.current?.close();
    };
  }, [user?.id]);

  const handleAuthenticated = async (u: UserProfile) => {
    setUser(u);
    await loadWorkspaceData();
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setMessages([]);
    setSessionId(undefined);
    setCart(null);
    setPreview(null);
    setOrders([]);
  };

  const handleSend = async (text: string) => {
    if (busy) return;
    setBusy(true);
    setStatusText('Connecting to Twiggy MCP…');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      tool_calls: [],
    };
    const asstId = `a_${Date.now()}`;
    const asstMsg: ChatMessage = {
      id: asstId,
      role: 'assistant',
      content: '',
      tool_calls: [],
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, asstMsg]);

    await streamChat(text, sessionId, {
      onStatus: (t) => setStatusText(t),
      onToolStart: (ev) => {
        setStatusText(`Calling MCP tool: ${ev.name}…`);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstId
              ? {
                  ...m,
                  tool_calls: [
                    ...m.tool_calls,
                    { id: ev.id, name: ev.name, args: ev.args, result: null, isError: false, durationMs: 0, pending: true },
                  ],
                }
              : m
          )
        );
      },
      onToolResult: (trace) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstId
              ? {
                  ...m,
                  tool_calls: m.tool_calls.map((tc) => (tc.id === trace.id ? { ...trace, pending: false } : tc)),
                }
              : m
          )
        );
      },
      onToken: (tok) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === asstId ? { ...m, content: m.content + tok } : m))
        );
      },
      onCartUpdate: (c) => setCart(c),
      onPreview: (p) => setPreview(p),
      onOrderPlaced: (o) => {
        setPreview(null);
        setOrders((prev) => [o, ...prev.filter((x) => x.id !== o.id)]);
      },
      onDone: (res) => {
        setSessionId(res.session_id);
        setCart(res.cart);
        if (res.preview) setPreview(res.preview);
        if (res.order) {
          setPreview(null);
          setOrders((prev) => [res.order!, ...prev.filter((x) => x.id !== res.order!.id)]);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstId
              ? {
                  ...m,
                  content: res.reply,
                  tool_calls: res.tool_calls,
                  engine: res.engine,
                  latency_ms: res.latency_ms,
                  streaming: false,
                }
              : m
          )
        );
      },
      onError: (msg) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === asstId ? { ...m, content: `Error: ${msg}`, streaming: false } : m))
        );
      },
    });

    setStatusText(null);
    setBusy(false);
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    const updated = await api.updateCartItem(dishId, qty);
    setCart(updated);
    setPreview(null);
  };

  const handleClearCart = async () => {
    const updated = await api.clearCart();
    setCart(updated);
    setPreview(null);
  };

  const handlePreviewOrder = async () => {
    setBusy(true);
    try {
      const p = await api.previewOrder();
      setPreview(p);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOrder = async (confirmationId: string, confirmHighValue: boolean, paymentMethod: PaymentMethod) => {
    setBusy(true);
    try {
      const o = await api.placeOrder(confirmationId, confirmHighValue, paymentMethod);
      setPreview(null);
      setOrders((prev) => [o, ...prev.filter((x) => x.id !== o.id)]);
      setCart(await api.cart());
      const payText = o.payment_method === 'COD' ? 'Cash on Delivery' : `simulated ${o.payment_method}`;
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: 'assistant',
          content: `Confirmed! Order **${o.id}** placed at **${o.restaurant_name}** for **₹${o.total}** (${payText}, ETA ~${o.eta_minutes}m). Live tracking is active on the right!`,
          tool_calls: [],
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Order failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const updated = await api.cancelOrder(orderId);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
  };

  const handleAdvanceOrder = async (orderId: string) => {
    const updated = await api.advanceOrder(orderId);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
  };

  const handleCreateGroup = async () => {
    const g = await api.createGroup(`${user?.name.split(' ')[0]}'s Squad Order`, cart?.restaurant?.id);
    window.history.pushState({}, '', `/group/${g.code}`);
    setGroupCode(g.code);
  };

  if (groupCode) {
    return (
      <GroupOrderView
        code={groupCode}
        onBack={() => {
          window.history.pushState({}, '', '/');
          setGroupCode(null);
          if (user) void loadWorkspaceData();
        }}
        onMerged={() => {
          if (user) void loadWorkspaceData();
        }}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-stone-600 text-sm font-semibold">
          <Flame className="w-5 h-5 text-[#FC5D28] animate-pulse" />
          Loading Twiggy Genie…
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthModal onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden app-ambient">
      {/* Top Navbar */}
      <header className="h-15 px-4 sm:px-5 glass-surface border-b border-stone-200/80 flex items-center justify-between gap-3 shrink-0 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl brand-gradient text-white flex items-center justify-center shrink-0 shadow-sm">
            <Flame className="w-4.5 h-4.5 fill-white" />
          </div>
          <div className="leading-tight min-w-0">
            <div className="font-extrabold text-[15px] text-stone-900 tracking-tight flex items-center gap-1.5">
              Twiggy Genie
              <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/80 text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                MCP
              </span>
            </div>
            <div className="hidden sm:block text-[10px] font-medium text-stone-400">
              AI Food Ordering · 120 Restaurants
            </div>
          </div>
        </div>

        {/* Safety & Location Pills */}
        <button
          type="button"
          onClick={() => setShowProfile(true)}
          className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white hover:bg-orange-50/50 border border-stone-200/90 hover:border-orange-200 text-[11px] font-bold text-stone-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition cursor-pointer"
        >
          <MapPin className="w-3.5 h-3.5 text-[#FC5D28]" />
          <span>{user.city}</span>
          <span className="text-stone-300">|</span>
          <span className="text-emerald-700 capitalize">{user.diet}</span>
          {user.allergens.length > 0 && (
            <>
              <span className="text-stone-300">|</span>
              <span className="inline-flex items-center gap-1 text-red-600">
                <ShieldAlert className="w-3.5 h-3.5" />
                no {user.allergens.join(', ')}
              </span>
            </>
          )}
          <span className="text-stone-300">|</span>
          <span className="text-stone-500 font-mono">₹{user.budget}</span>
        </button>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {meta && (
            <span
              title={`Active LLM engine: ${meta.llm_provider.kind} (${meta.llm_provider.model})`}
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-stone-200/80 text-[10px] font-mono font-semibold text-stone-600 shadow-2xs"
            >
              <Cpu className="w-3 h-3 text-[#FC5D28]" />
              {meta.llm_provider.kind === 'local_planner' ? 'local-mcp-agent' : meta.llm_provider.model}
            </span>
          )}
          {installPrompt && (
            <button
              type="button"
              onClick={async () => {
                await installPrompt.prompt();
                await installPrompt.userChoice.catch(() => {});
                setInstallPrompt(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl brand-gradient text-white text-xs font-bold shadow-sm hover:opacity-95 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCatalog(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-stone-50 border border-stone-200/90 text-xs font-bold text-stone-800 shadow-2xs transition cursor-pointer"
          >
            <Store className="w-3.5 h-3.5 text-[#FC5D28]" />
            <span className="hidden sm:inline">Menus</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCreateGroup()}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-stone-50 border border-stone-200/90 text-xs font-bold text-stone-700 shadow-2xs transition cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Group</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="p-2 rounded-xl text-stone-400 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {isOffline && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-3.5 h-3.5" />
          You're offline — reconnect to search live menus, update your cart, or track orders.
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className={`${mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'} flex-1 min-w-0 h-full`}>
          <ChatPanel
            user={user}
            meta={meta}
            usual={usual}
            messages={messages}
            statusText={statusText}
            busy={busy}
            onSend={(text) => void handleSend(text)}
            onNewChat={() => {
              setMessages([]);
              setSessionId(undefined);
              setPreview(null);
            }}
          />
        </div>
        <CartPanel
          cart={cart}
          preview={preview}
          activeOrders={orders}
          onUpdateQty={(id, q) => void handleUpdateQty(id, q)}
          onClearCart={() => void handleClearCart()}
          onPreviewOrder={() => void handlePreviewOrder()}
          onConfirmOrder={(cid, hv, pm) => void handleConfirmOrder(cid, hv, pm)}
          onCancelOrder={(id) => void handleCancelOrder(id)}
          onAdvanceOrder={(id) => void handleAdvanceOrder(id)}
          onCreateGroup={() => void handleCreateGroup()}
          busy={busy}
          fullWidthMobile={mobileTab === 'cart'}
        />
      </div>

      {/* Native-feeling Mobile Bottom Tab Bar (PWA) */}
      <nav className="lg:hidden grid grid-cols-4 bg-white border-t border-stone-200/90 px-2 pt-1.5 pb-safe shrink-0 z-20">
        <button
          type="button"
          onClick={() => setMobileTab('chat')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition cursor-pointer ${
            mobileTab === 'chat' ? 'text-[#FC5D28]' : 'text-stone-400'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          Genie
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`relative flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition cursor-pointer ${
            mobileTab === 'cart' ? 'text-[#FC5D28]' : 'text-stone-400'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          Cart
          {cart && cart.item_count > 0 && (
            <span className="absolute top-0.5 right-4 min-w-[16px] h-4 px-1 rounded-full brand-gradient text-white text-[9px] font-bold flex items-center justify-center">
              {cart.item_count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setShowCatalog(true)}
          className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold text-stone-400 hover:text-stone-700 cursor-pointer"
        >
          <Store className="w-4 h-4" />
          Menus
        </button>
        <button
          type="button"
          onClick={() => setShowProfile(true)}
          className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold text-stone-400 hover:text-stone-700 cursor-pointer"
        >
          <User className="w-4 h-4" />
          Profile
        </button>
      </nav>

      {showProfile && (
        <ProfileDrawer
          user={user}
          onClose={() => setShowProfile(false)}
          onSaved={(u) => {
            setUser(u);
            setPreview(null);
            void loadWorkspaceData();
          }}
        />
      )}

      {showCatalog && (
        <CatalogModal
          user={user}
          onClose={() => setShowCatalog(false)}
          onCartUpdated={(c) => {
            setCart(c);
            setPreview(null);
          }}
        />
      )}
    </div>
  );
}

export default App;
