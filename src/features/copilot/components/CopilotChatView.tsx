'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { toast } from 'sonner';
import {
  getCopilotInitialSnapshot,
  executeChatBookingAction,
  executeChatRestockAction,
} from '@/actions/copilot';
import { buildDynamicQuickPrompts, parseChatActionIntent } from '@/lib/copilot/chat-actions';
import { generateLocalReply } from '@/lib/copilot/local-copilot';
import {
  clearScopedChat,
  loadScopedChat,
  saveScopedChat,
  subscribeChatReset,
} from '@/lib/storage/sunrise-chat-storage';
import { FormattedMessage, TypewriterText } from '@/components/copilot/formatted-message';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import { PageHeader } from '@/components/layout/PageHeader';
import type { BotChatMessage, CopilotSnapshot, PendingActionDraft } from '@/lib/copilot/types';
import type { UserRole } from '@/generated/prisma/client';

function createGreeting(scope: UserRole, userName: string): BotChatMessage {
  const tips: Record<UserRole, string> = {
    OWNER:
      `Halo **${userName}**! Saya **Sunrise Copilot** siap bantu cek **omzet & profit**, **jadwal booking**, **peringatan stok**, atau perintah cepat seperti \`Restock [produk] 10 pcs\`.`,
    KASIR:
      `Halo **${userName}**! Saya **Sunrise Copilot** siap bantu cek **booking hari ini**, **harga & promo layanan**, **ketersediaan stok**, atau perintah cepat seperti \`Booking facial Ibu Rina besok jam 10\`.`,
    APOTEKER:
      `Halo **${userName}**! Saya **Sunrise Copilot** siap bantu pantau **stok habis**, **menipis**, **hampir expired**, atau perintah cepat seperti \`Restock [produk] 10 pcs\`.`,
  };
  return {
    id: 'greeting',
    sender: 'copilot',
    text: tips[scope],
    timestamp: new Date().toISOString(),
    source: 'facts_fallback',
  };
}

export function CopilotChatView({ role }: { role: UserRole }) {
  const [userScope, setUserScope] = useState<string>(`anon:${role}`);
  const [userName, setUserName] = useState<string>('Tim Sunrise');
  const [snapshot, setSnapshot] = useState<CopilotSnapshot | null>(null);
  const [messages, setMessages] = useState<BotChatMessage[]>([]);
  const [completedMsgIds, setCompletedMsgIds] = useState<Set<string>>(new Set(['greeting']));
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoadingInit, setIsLoadingInit] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const init = await getCopilotInitialSnapshot(role);
      const scopeKey = `${init.userId}:${init.scope}`;
      setUserScope(scopeKey);
      setUserName(init.userName);
      setSnapshot(init.snapshot);
      return { scopeKey, name: init.userName, snap: init.snapshot };
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memuat data asisten.'));
      return null;
    }
  }, [role]);

  useEffect(() => {
    let active = true;
    async function boot() {
      setIsLoadingInit(true);
      const res = await refreshSnapshot();
      if (!active || !res) {
        setIsLoadingInit(false);
        return;
      }
      const saved = loadScopedChat(res.scopeKey);
      if (saved.length > 0) {
        setMessages(saved);
        setCompletedMsgIds(new Set(saved.map((m) => m.id)));
      } else {
        setMessages([createGreeting(role, res.name)]);
        setCompletedMsgIds(new Set(['greeting']));
      }
      setIsLoadingInit(false);
    }
    boot();
    return () => {
      active = false;
    };
  }, [role, refreshSnapshot]);

  useEffect(() => {
    if (messages.length > 0 && userScope !== `anon:${role}`) {
      saveScopedChat(userScope, messages);
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, userScope, role]);

  useEffect(() => {
    return subscribeChatReset(userScope, () => {
      setMessages([createGreeting(role, userName)]);
      setCompletedMsgIds(new Set(['greeting']));
    });
  }, [userScope, role, userName]);

  const handleResetChat = () => {
    clearScopedChat(userScope);
    toast.success('Riwayat percakapan direset.');
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Pesan disalin.');
    } catch {
      toast.error('Gagal menyalin pesan.');
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || isSending) return;
    setInput('');

    const userMsg: BotChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    // (1) Check local deterministic action intent (zero LLM round-trip!)
    const actionDraft = parseChatActionIntent(text, role, snapshot);
    if (actionDraft) {
      const actionMsg: BotChatMessage = {
        id: `a-${Date.now()}`,
        sender: 'copilot',
        text: `Saya menyiapkan **${actionDraft.label}**. Periksa detail di bawah lalu klik **Simpan** atau **Batal**.`,
        timestamp: new Date().toISOString(),
        source: 'action_card',
        pendingActions: [actionDraft],
        actionStatus: 'pending',
      };
      setMessages((prev) => [...prev, actionMsg]);
      setCompletedMsgIds((prev) => new Set(prev).add(actionMsg.id));
      return;
    }

    // (2) Offline mode -> deterministic local rule-based reply
    if (!isOnline && snapshot) {
      const offlineMsg: BotChatMessage = {
        id: `b-${Date.now()}`,
        sender: 'copilot',
        text: generateLocalReply(text, snapshot),
        timestamp: new Date().toISOString(),
        source: 'facts_fallback',
      };
      setMessages((prev) => [...prev, offlineMsg]);
      return;
    }

    // (3) Online -> hybrid API controller (LLM with multi-model fallback -> local rule-based)
    setIsSending(true);
    try {
      const historyPayload = messages
        .filter((m) => m.id !== 'greeting' && m.source !== 'action_card')
        .slice(-6)
        .map((m) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.text,
        }));

      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          role,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghubungi Sunrise Copilot.');
      }

      if (data.snapshot) {
        setSnapshot(data.snapshot);
      }

      const botMsg: BotChatMessage = {
        id: `b-${Date.now()}`,
        sender: 'copilot',
        text: data.reply,
        timestamp: new Date().toISOString(),
        source: data.source || 'facts_fallback',
        model: data.model,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (error) {
      // Seamless fallback to local reply if we already have snapshot
      if (snapshot) {
        const fallbackMsg: BotChatMessage = {
          id: `b-${Date.now()}`,
          sender: 'copilot',
          text: generateLocalReply(text, snapshot),
          timestamp: new Date().toISOString(),
          source: 'facts_fallback',
        };
        setMessages((prev) => [...prev, fallbackMsg]);
      } else {
        toast.error(toFriendlyErrorMessage(error, 'Gagal mengirim pesan.'));
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmAction = async (msgId: string, action: PendingActionDraft) => {
    setExecutingActionId(action.id);
    try {
      if (action.actionType === 'CREATE_BOOKING') {
        const p = action.payload as {
          guestName: string;
          serviceId?: string;
          bookingDate: string;
          startTime: string;
        };
        await executeChatBookingAction(p);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  actionStatus: 'saved',
                  actionResultNote: `Booking atas nama ${p.guestName} tersimpan untuk ${p.bookingDate} jam ${p.startTime}.`,
                }
              : m
          )
        );
        toast.success('Booking berhasil ditambahkan dari chat!');
      } else if (action.actionType === 'RESTOCK_PRODUCT') {
        const p = action.payload as { productId: string; productName: string; quantity: number };
        await executeChatRestockAction(p);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  actionStatus: 'saved',
                  actionResultNote: `Stok ${p.productName} berhasil ditambah +${p.quantity} unit.`,
                }
              : m
          )
        );
        toast.success(`Restock ${p.productName} berhasil!`);
      }
      await refreshSnapshot();
    } catch (error) {
      const errText = toFriendlyErrorMessage(error, 'Aksi gagal disimpan. Silakan coba lagi.');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, actionStatus: 'error', actionResultNote: errText }
            : m
        )
      );
      toast.error(errText);
    } finally {
      setExecutingActionId(null);
    }
  };

  const handleCancelAction = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? { ...m, actionStatus: 'cancelled', actionResultNote: 'Dibatalkan oleh pengguna.' }
          : m
      )
    );
  };

  const quickPrompts = buildDynamicQuickPrompts(snapshot);
  const roleLabel =
    role === 'OWNER' ? 'Owner' : role === 'KASIR' ? 'Kasir' : 'Apoteker';

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      <PageHeader
        icon="smart_toy"
        title="Sunrise Copilot"
        subtitle={
          role === 'APOTEKER'
            ? 'Asisten AI inventaris untuk pantau stok, kedaluwarsa, dan restock cepat.'
            : role === 'KASIR'
            ? 'Asisten AI operasional untuk jadwal booking, harga layanan, dan cek stok.'
            : 'Asisten AI analitis untuk omzet, profit, jadwal booking, dan kesehatan stok klinik.'
        }
        actions={
          <>
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-[12px] font-semibold text-on-surface">
              <span
                className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-500' : 'bg-amber-500'}`}
              />
              <span>{isOnline ? 'Online · Hybrid AI' : 'Offline · Rule Based'}</span>
            </div>
            <button
              onClick={handleResetChat}
              className="px-3.5 py-2 rounded-xl bg-white border border-outline-variant/70 text-[12.5px] font-label-md text-on-surface-variant hover:bg-surface-container-high flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <span className="material-symbols-outlined text-[17px]">delete_sweep</span>
              Reset Chat
            </button>
          </>
        }
      />

      <div className="flex-1 min-h-0 p-5 md:p-6 grid grid-cols-12 gap-5 items-stretch overflow-hidden">
        {/* Left Sidebar: Live Metrics + Full-Height Dynamic Quick Prompts (Desktop) */}
        <aside className="hidden lg:flex lg:col-span-4 2xl:col-span-3 flex-col gap-5 min-h-0 overflow-hidden">
          <div className="bento-card rounded-2xl p-4 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="font-label-md text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Ringkasan Live ({roleLabel})
              </h3>
              <button
                onClick={refreshSnapshot}
                className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant transition-colors"
                title="Refresh Data"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
              </button>
            </div>
            {isLoadingInit ? (
              <p className="text-[12px] text-on-surface-variant">Memuat fakta klinik...</p>
            ) : (
              <div className="space-y-2">
                {(snapshot?.summaryMetrics || []).map((metric) => (
                  <div
                    key={metric.label}
                    className="px-3 py-2.5 rounded-xl bg-white border border-outline-variant/30"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
                      {metric.label}
                    </p>
                    <p className="font-headline-sm text-[16px] font-bold text-primary mt-0.5 leading-tight">
                      {metric.value}
                    </p>
                    {metric.subtext && (
                      <p className="text-[10.5px] text-on-surface-variant mt-0.5">{metric.subtext}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bento-card rounded-2xl p-4 flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between mb-3 shrink-0">
              <h3 className="font-label-md text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Tanya Cepat Dinamis
              </h3>
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-primary-container/50 text-primary">
                {quickPrompts.length}
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-2">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.id}
                  onClick={() => handleSend(qp.prompt)}
                  disabled={isSending}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white border border-outline-variant/40 hover:border-primary hover:bg-primary-container/15 transition-all text-[12.5px] font-medium text-on-surface flex items-center justify-between gap-2 shrink-0 disabled:opacity-50"
                >
                  <span className="leading-snug">{qp.label}</span>
                  <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                    arrow_forward
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Chat Panel */}
        <section className="col-span-12 lg:col-span-8 2xl:col-span-9 bento-card rounded-2xl flex flex-col min-h-0 overflow-hidden">
          {/* Compact Panel Header */}
          <div className="px-5 py-3 bg-primary-container/15 border-b border-outline-variant/30 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
              </div>
              <div className="min-w-0">
                <h2 className="font-headline-sm text-[14px] font-bold text-primary leading-tight truncate">
                  Percakapan Aktif · {roleLabel}
                </h2>
                <p className="text-[11px] text-on-surface-variant truncate">
                  Data live diambil otomatis sesuai hak akses Anda.
                </p>
              </div>
            </div>
          </div>

          {/* Messages List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-surface-container-lowest/40">
            {messages.map((m) => {
              const isUser = m.sender === 'user';
              const shouldAnimate = !isUser && !completedMsgIds.has(m.id);

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] md:max-w-[75%] rounded-2xl px-4 py-3 shadow-sm ${
                      isUser
                        ? 'bg-primary text-white rounded-br-sm'
                        : 'bg-white border border-outline-variant/30 text-on-surface rounded-bl-sm'
                    }`}
                  >
                    {!isUser && (
                      <div className="flex items-center justify-between gap-3 mb-1.5">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            m.source === 'llm'
                              ? 'bg-purple-100 text-purple-700'
                              : m.source === 'action_card'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                          title={m.model ? `Model: ${m.model}` : undefined}
                        >
                          {m.source === 'llm'
                            ? `Bot AI${m.model ? ` · ${m.model.split('/').pop()}` : ''}`
                            : m.source === 'action_card'
                            ? 'Aksi Cepat'
                            : 'Bot Rule Based'}
                        </span>
                        <button
                          onClick={() => handleCopy(m.text)}
                          className="text-on-surface-variant/70 hover:text-primary"
                          title="Salin"
                        >
                          <span className="material-symbols-outlined text-[14px]">content_copy</span>
                        </button>
                      </div>
                    )}

                    {isUser ? (
                      <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{m.text}</p>
                    ) : (
                      <TypewriterText
                        text={m.text}
                        shouldAnimate={shouldAnimate}
                        onComplete={() =>
                          setCompletedMsgIds((prev) => new Set(prev).add(m.id))
                        }
                      />
                    )}

                    {/* Action Confirmation Card */}
                    {m.pendingActions?.map((act) => (
                      <div
                        key={act.id}
                        className="mt-3 p-3.5 rounded-xl bg-surface-container-low border border-primary/30 space-y-2.5"
                      >
                        <p className="text-[12px] font-bold text-primary">{act.label}</p>
                        <FormattedMessage text={act.summary} />

                        {m.actionStatus === 'pending' && (
                          <div className="flex gap-2 pt-1">
                            <button
                              disabled={executingActionId === act.id}
                              onClick={() => handleConfirmAction(m.id, act)}
                              className="px-3.5 py-1.5 rounded-lg bg-primary text-white text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
                            >
                              {executingActionId === act.id ? 'Menyimpan...' : 'Simpan'}
                            </button>
                            <button
                              onClick={() => handleCancelAction(m.id)}
                              className="px-3.5 py-1.5 rounded-lg border border-outline-variant text-[12px] font-semibold text-on-surface-variant hover:bg-white"
                            >
                              Batal
                            </button>
                          </div>
                        )}
                        {m.actionStatus === 'saved' && (
                          <p className="text-[11px] font-semibold text-green-700">
                            ✓ {m.actionResultNote || 'Berhasil disimpan.'}
                          </p>
                        )}
                        {m.actionStatus === 'cancelled' && (
                          <p className="text-[11px] text-on-surface-variant italic">
                            {m.actionResultNote || 'Dibatalkan.'}
                          </p>
                        )}
                        {m.actionStatus === 'error' && (
                          <p className="text-[11px] font-semibold text-error">
                            ✕ {m.actionResultNote}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                  <span className="text-[10px] text-on-surface-variant/60 mt-1 px-1">
                    {new Date(m.timestamp).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              );
            })}

            {isSending && (
              <div className="flex items-start">
                <div className="bg-white border border-outline-variant/30 rounded-2xl px-4 py-3 text-[12px] text-on-surface-variant flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] animate-spin text-primary">
                    progress_activity
                  </span>
                  Sunrise Copilot sedang mengecek data klinik...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Mobile Quick Prompts Bar */}
          <div className="flex lg:hidden gap-2 px-4 py-2 overflow-x-auto border-t border-outline-variant/20 bg-white">
            {quickPrompts.map((qp) => (
              <button
                key={qp.id}
                onClick={() => handleSend(qp.prompt)}
                className="px-3 py-1.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-[11px] font-semibold whitespace-nowrap shrink-0 hover:border-primary"
              >
                {qp.label}
              </button>
            ))}
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-4 border-t border-outline-variant/30 bg-white flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                role === 'APOTEKER'
                  ? 'Tanya stok/expired atau ketik: Restock Serum 10 pcs'
                  : role === 'KASIR'
                  ? 'Tanya booking/harga atau ketik: Booking facial Ibu Rina besok jam 10'
                  : 'Tanya omzet, profit, jadwal booking, atau stok klinik...'
              }
              className="flex-1 px-4 py-3 rounded-xl bg-white border border-outline-variant/60 text-[13.5px] focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all placeholder:text-outline/70"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              className="px-5 py-3 rounded-xl bg-primary text-white font-label-md flex items-center gap-1.5 hover:opacity-95 transition-all disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-[18px]">send</span>
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
