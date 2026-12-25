'use client';

import { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { buildDynamicQuickPrompts, parseChatActionIntent } from '@/lib/copilot/chat-actions';
import { getLastPhoneDigits } from '@/lib/booking-utils';
import { generateLocalReply } from '@/lib/copilot/local-copilot';
import {
  clearScopedChat,
  loadScopedChat,
  saveScopedChat,
} from '@/lib/storage/sunrise-chat-storage';
import { FormattedMessage, TypewriterText } from '@/components/copilot/formatted-message';
import type { BotChatMessage, CopilotSnapshot, PendingActionDraft } from '@/lib/copilot/types';

const PUBLIC_SCOPE = 'public_guest';
const LAST_BOOKINGS_KEY = 'sunrise_public_last_bookings';

interface SavedPublicBookingRef {
  code: string;
  phoneLast4?: string;
  bookingDate: string;
}

function loadSavedBookingRefs(): SavedPublicBookingRef[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LAST_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch {
    return [];
  }
}

function saveBookingRef(ref: SavedPublicBookingRef): SavedPublicBookingRef[] {
  const existing = loadSavedBookingRefs().filter((r) => r.code !== ref.code);
  const next = [ref, ...existing].slice(0, 3);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LAST_BOOKINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

const GREETING: BotChatMessage = {
  id: 'pub-greeting',
  sender: 'copilot',
  text: 'Halo! Saya **Sunrise Beauty Assistant**. Saya bisa bantu info **harga & promo treatment**, **jam buka & lokasi klinik**, kirim **permintaan booking**, atau **cek status booking** (ketik: `cek booking BK-...`). *(Untuk keluhan medis kulit, silakan konsultasi langsung dengan dr. Popi Novia.)*',
  timestamp: new Date().toISOString(),
  source: 'facts_fallback',
};

export function PublicBeautyWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<CopilotSnapshot | null>(null);
  const [messages, setMessages] = useState<BotChatMessage[]>([GREETING]);
  const [completedMsgIds, setCompletedMsgIds] = useState<Set<string>>(new Set(['pub-greeting']));
  const [savedBookings, setSavedBookings] = useState<SavedPublicBookingRef[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [phoneOverrides, setPhoneOverrides] = useState<Record<string, string>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = loadScopedChat(PUBLIC_SCOPE);
    if (saved.length > 0) {
      setMessages(saved);
      setCompletedMsgIds(new Set(saved.map((m) => m.id)));
    }
    setSavedBookings(loadSavedBookingRefs());
    fetch('/api/copilot/public')
      .then((r) => r.json())
      .then((d) => {
        if (d.snapshot) setSnapshot(d.snapshot);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      saveScopedChat(PUBLIC_SCOPE, messages);
    }
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || isSending) return;
    setInput('');

    const userMsg: BotChatMessage = {
      id: `pu-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    // Local booking request action card
    const draft = parseChatActionIntent(text, 'PUBLIC', snapshot);
    if (draft) {
      const cardMsg: BotChatMessage = {
        id: `pa-${Date.now()}`,
        sender: 'copilot',
        text: 'Saya menyiapkan **kartu permintaan booking** Anda. Klik **Kirim Permintaan** agar tim kasir kami langsung mencatat jadwalnya:',
        timestamp: new Date().toISOString(),
        source: 'action_card',
        pendingActions: [draft],
        actionStatus: 'pending',
      };
      setMessages((prev) => [...prev, cardMsg]);
      setCompletedMsgIds((prev) => new Set(prev).add(cardMsg.id));
      return;
    }

    setIsSending(true);
    try {
      const history = messages
        .filter((m) => m.id !== 'pub-greeting' && m.source !== 'action_card')
        .slice(-6)
        .map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.text }));

      const res = await fetch('/api/copilot/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat jawaban.');
      if (data.snapshot) setSnapshot(data.snapshot);

      setMessages((prev) => [
        ...prev,
        {
          id: `pb-${Date.now()}`,
          sender: 'copilot',
          text: data.reply,
          timestamp: new Date().toISOString(),
          source: data.source || 'facts_fallback',
          model: data.model,
        },
      ]);
    } catch {
      if (snapshot) {
        setMessages((prev) => [
          ...prev,
          {
            id: `pb-${Date.now()}`,
            sender: 'copilot',
            text: generateLocalReply(text, snapshot),
            timestamp: new Date().toISOString(),
            source: 'facts_fallback',
          },
        ]);
      } else {
        toast.error('Asisten sedang sibuk, silakan coba lagi sebentar.');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmPublicBooking = async (msgId: string, act: PendingActionDraft) => {
    const rawPhone = String(
      phoneOverrides[act.id] ?? act.payload?.guestPhone ?? ''
    ).trim();
    const digitsOnly = rawPhone.replace(/\D/g, '');
    if (digitsOnly.length < 9) {
      toast.error('Mohon isi nomor WhatsApp/HP yang valid (minimal 9 digit) agar tim kami bisa mengonfirmasi.');
      return;
    }

    setSubmittingId(act.id);
    try {
      const res = await fetch('/api/copilot/public-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...act.payload,
          guestPhone: rawPhone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim permintaan booking.');

      const bookingCode = typeof data.bookingCode === 'string' ? data.bookingCode : '';
      const phoneLast4 = getLastPhoneDigits(rawPhone, 4) || undefined;

      if (bookingCode) {
        const updatedRefs = saveBookingRef({
          code: bookingCode,
          phoneLast4,
          bookingDate: data.bookingDate,
        });
        setSavedBookings(updatedRefs);
      }

      const codeText = bookingCode
        ? ` Kode booking: ${bookingCode}.`
        : '';

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionStatus: 'saved' as const,
                actionResultNote: `Permintaan booking terkirim untuk ${data.bookingDate} jam ${data.startTime}–${data.endTime}.${codeText} Tim kami akan segera mengonfirmasi!`,
              }
            : m
        ),
        ...(bookingCode
          ? [
              {
                id: `pbc-${Date.now()}`,
                sender: 'copilot' as const,
                text: `Permintaan booking Anda tercatat dengan kode **\`${bookingCode}\`**.\n\nSimpan kode ini untuk mengecek status & balasan klinik kapan saja langsung di chat ini:\n- Ketik: \`cek booking ${bookingCode}${phoneLast4 ? ` ${phoneLast4}` : ' [4 digit akhir HP]'}\``,
                timestamp: new Date().toISOString(),
                source: 'booking_status' as const,
              },
            ]
          : []),
      ]);
      toast.success(
        bookingCode
          ? `Permintaan booking terkirim! Kode: ${bookingCode}`
          : 'Permintaan booking berhasil dikirim!'
      );
    } catch (error) {
      const errText = error instanceof Error ? error.message : 'Gagal mengirim booking.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, actionStatus: 'error', actionResultNote: errText } : m
        )
      );
      toast.error(errText);
    } finally {
      setSubmittingId(null);
    }
  };

  const quickPrompts = buildDynamicQuickPrompts(snapshot);
  const latestSavedBooking = savedBookings[0];

  return (
    <div className="fixed bottom-5 right-5 z-[90] flex flex-col items-end gap-3 print:hidden">
      {isOpen && (
        <div className="w-[calc(100vw-2.5rem)] sm:w-[390px] h-[540px] max-h-[80vh] bg-white rounded-2xl shadow-2xl border border-outline-variant/40 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3.5 bg-[#F7F0E7] border-b border-outline-variant/30 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">spa</span>
              </div>
              <div>
                <h3 className="text-[14px] font-bold text-[#22211D] leading-tight">
                  Sunrise Beauty Assistant
                </h3>
                <p className="text-[10px] text-on-surface-variant">
                  Info Treatment • Promo • Booking
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  clearScopedChat(PUBLIC_SCOPE);
                  setMessages([GREETING]);
                  setCompletedMsgIds(new Set(['pub-greeting']));
                }}
                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-white/80"
                title="Reset Chat"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-white/80"
                title="Tutup"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-surface-container-lowest/50">
            {messages.map((m) => {
              const isUser = m.sender === 'user';
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                      isUser
                        ? 'bg-primary text-white rounded-br-sm text-[13px]'
                        : 'bg-white border border-outline-variant/30 text-on-surface rounded-bl-sm'
                    }`}
                  >
                    {!isUser && (
                      <span
                        className={`inline-block text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full mb-1 ${
                          m.source === 'llm'
                            ? 'bg-purple-100 text-purple-700'
                            : m.source === 'action_card'
                            ? 'bg-blue-100 text-blue-700'
                            : m.source === 'booking_status'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                        title={m.model ? `Model: ${m.model}` : undefined}
                      >
                        {m.source === 'llm'
                          ? `Bot AI${m.model ? ` · ${m.model.split('/').pop()}` : ''}`
                          : m.source === 'action_card'
                          ? 'Permintaan Booking'
                          : m.source === 'booking_status'
                          ? 'Status Booking'
                          : 'Bot Rule Based'}
                      </span>
                    )}
                    {isUser ? (
                      <p>{m.text}</p>
                    ) : (
                      <TypewriterText
                        text={m.text}
                        shouldAnimate={!completedMsgIds.has(m.id)}
                        onComplete={() => setCompletedMsgIds((prev) => new Set(prev).add(m.id))}
                      />
                    )}
                    {m.pendingActions?.map((act) => (
                      <div
                        key={act.id}
                        className="mt-2.5 p-2.5 rounded-xl bg-surface-container-low border border-primary/30 space-y-2"
                      >
                        <FormattedMessage text={act.summary} />
                        {m.actionStatus === 'pending' && act.actionType === 'PUBLIC_BOOKING_REQUEST' && (
                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-semibold text-on-surface-variant">
                              No. WhatsApp / HP *
                            </label>
                            <input
                              type="tel"
                              value={phoneOverrides[act.id] ?? String(act.payload?.guestPhone || '')}
                              onChange={(e) =>
                                setPhoneOverrides((prev) => ({
                                  ...prev,
                                  [act.id]: e.target.value,
                                }))
                              }
                              placeholder="Contoh: 081234567890"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-outline-variant/60 text-[12px] outline-none focus:border-primary"
                            />
                            <p className="text-[10px] text-on-surface-variant">
                              Digunakan untuk konfirmasi WhatsApp & verifikasi cek status booking.
                            </p>
                          </div>
                        )}
                        {m.actionStatus === 'pending' && (
                          <div className="flex gap-2">
                            <button
                              disabled={submittingId === act.id}
                              onClick={() => handleConfirmPublicBooking(m.id, act)}
                              className="px-3 py-1.5 rounded-lg bg-primary text-white text-[11px] font-semibold disabled:opacity-50"
                            >
                              {submittingId === act.id ? 'Mengirim...' : 'Kirim Permintaan'}
                            </button>
                            <button
                              onClick={() =>
                                setMessages((prev) =>
                                  prev.map((x) =>
                                    x.id === m.id ? { ...x, actionStatus: 'cancelled' } : x
                                  )
                                )
                              }
                              className="px-3 py-1.5 rounded-lg border border-outline-variant text-[11px]"
                            >
                              Batal
                            </button>
                          </div>
                        )}
                        {m.actionStatus === 'saved' && (
                          <p className="text-[11px] font-semibold text-green-700">
                            ✓ {m.actionResultNote}
                          </p>
                        )}
                        {m.actionStatus === 'cancelled' && (
                          <p className="text-[11px] italic text-on-surface-variant">Dibatalkan.</p>
                        )}
                        {m.actionStatus === 'error' && (
                          <p className="text-[11px] font-semibold text-error">
                            ✕ {m.actionResultNote}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {isSending && (
              <div className="text-[11px] text-on-surface-variant bg-white border border-outline-variant/20 rounded-xl px-3 py-2 w-fit">
                Sedang menyiapkan jawaban...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick Prompts */}
          <div className="flex gap-1.5 px-3 py-2 overflow-x-auto bg-white border-t border-outline-variant/20">
            {latestSavedBooking && (
              <button
                onClick={() =>
                  handleSend(
                    `cek booking ${latestSavedBooking.code}${
                      latestSavedBooking.phoneLast4 ? ` ${latestSavedBooking.phoneLast4}` : ''
                    }`
                  )
                }
                className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-800 whitespace-nowrap shrink-0 hover:bg-emerald-100"
              >
                Cek {latestSavedBooking.code}
              </button>
            )}
            {quickPrompts.map((qp) => (
              <button
                key={qp.id}
                onClick={() => handleSend(qp.prompt)}
                className="px-2.5 py-1 rounded-full bg-[#F7F0E7] border border-primary/20 text-[11px] font-semibold text-[#3E3626] whitespace-nowrap shrink-0 hover:bg-primary/10"
              >
                {qp.label}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 bg-white border-t border-outline-variant/30 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tanya harga, booking, atau cek BK-..."
              className="flex-1 px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-[12.5px] outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-[18px]">send</span>
            </button>
          </form>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        onClick={() => setIsOpen((v) => !v)}
        className="w-14 h-14 rounded-full bg-primary text-white shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center justify-center"
        title="Chat Sunrise Beauty Assistant"
      >
        <span className="material-symbols-outlined text-[28px]">
          {isOpen ? 'close' : 'chat'}
        </span>
      </button>
    </div>
  );
}
