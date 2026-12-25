'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AppModal } from '@/components/ui/AppModal';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { processCombinedPayment } from '@/actions/transaction';
import {
  allocateEqualDiscount,
  calculateCombinedDiscount,
  NOMINAL_DISCOUNT_STEP,
} from '@/lib/discount';
import { formatCurrency } from '@/lib/utils';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import type { PaymentMethod } from '@/generated/prisma/client';

type SelectedServiceItem = { id: string; qty: number };
type SelectedProductItem = { id: string; qty: number; isManual?: boolean };
type DiscountMode = 'PER_PATIENT' | 'EQUAL';

interface EntryDraft {
  transactionId: string;
  services: SelectedServiceItem[];
  products: SelectedProductItem[];
  discountNominalQty: number;
  discountPercent: number;
}

interface CombinedCheckoutModalProps {
  transactions: any[];
  services: any[];
  products: any[];
  onClose: () => void;
  onSuccess: (result: { groupCode: string; primaryTransactionId: string; totalAmount: number }) => void;
}

export function CombinedCheckoutModal({
  transactions,
  services,
  products,
  onClose,
  onSuccess,
}: CombinedCheckoutModalProps) {
  const getServicePrice = (service: any) => {
    if (!service) return 0;
    const base = Number(service.basePrice || 0);
    if (service.promotions && service.promotions.length > 0) {
      const promo = service.promotions[0];
      if (promo.discountType === 'PERCENTAGE') {
        return Math.max(0, Math.round(base - (base * Number(promo.discountValue)) / 100));
      }
      return Math.max(0, Math.round(base - Number(promo.discountValue)));
    }
    return Math.max(0, Math.round(base));
  };

  const computeLinked = (svcSelections: SelectedServiceItem[]) => {
    const req = new Map<string, number>();
    svcSelections.forEach((sel) => {
      const s = services.find((serv) => serv.id === sel.id);
      if (s?.linkedProducts) {
        s.linkedProducts.forEach((lp: any) => {
          const perSvc = Number(lp.defaultQty || 1);
          req.set(lp.productId, (req.get(lp.productId) || 0) + perSvc * sel.qty);
        });
      }
    });
    return req;
  };

  const reconcileProducts = (
    nextServices: SelectedServiceItem[],
    prevProducts: SelectedProductItem[]
  ): SelectedProductItem[] => {
    const req = computeLinked(nextServices);
    const manualOptional = prevProducts.filter((p) => p.isManual && !req.has(p.id));
    const linked: SelectedProductItem[] = [];
    req.forEach((needed, productId) => {
      const prod = products.find((p) => p.id === productId);
      if (!prod || prod.stock <= 0) return;
      linked.push({
        id: productId,
        qty: Math.min(needed, prod.stock),
        isManual: false,
      });
    });
    return [...linked, ...manualOptional];
  };

  const [entries, setEntries] = useState<EntryDraft[]>(() =>
    transactions.map((tx) => {
      const bookingServiceId = tx?.queue?.booking?.serviceId;
      const queueServiceName = tx?.queue?.serviceName;
      let initialService = bookingServiceId
        ? services.find((s) => s.id === bookingServiceId)
        : null;
      if (!initialService && queueServiceName) {
        initialService = services.find(
          (s) => s.name.toLowerCase() === queueServiceName.toLowerCase()
        );
      }
      const initSvc = initialService?.id ? [{ id: initialService.id, qty: 1 }] : [];
      return {
        transactionId: tx.id,
        services: initSvc,
        products: initSvc.length > 0 ? reconcileProducts(initSvc, []) : [],
        discountNominalQty: 0,
        discountPercent: 0,
      };
    })
  );

  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const [step, setStep] = useState<1 | 2>(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('QRIS');
  const [discountMode, setDiscountMode] = useState<DiscountMode>('PER_PATIENT');
  const [sharedDiscountNominalQty, setSharedDiscountNominalQty] = useState(0);
  const [sharedDiscountPercent, setSharedDiscountPercent] = useState(0);
  const [notes, setNotes] = useState(() => {
    const names = transactions
      .map((t) => t.patient?.name)
      .filter(Boolean)
      .join(' & ');
    return names ? `Pembayaran gabungan: ${names}` : '';
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const toggleService = (entryIdx: number, serviceId: string) => {
    setEntries((prev) =>
      prev.map((entry, idx) => {
        if (idx !== entryIdx) return entry;
        const exists = entry.services.some((s) => s.id === serviceId);
        const nextServices = exists
          ? entry.services.filter((s) => s.id !== serviceId)
          : [...entry.services, { id: serviceId, qty: 1 }];
        return {
          ...entry,
          services: nextServices,
          products: reconcileProducts(nextServices, entry.products),
        };
      })
    );
  };

  const updateServiceQty = (entryIdx: number, serviceId: string, nextQty: number) => {
    if (nextQty < 1 || nextQty > 99) return;
    setEntries((prev) =>
      prev.map((entry, idx) => {
        if (idx !== entryIdx) return entry;
        const nextServices = entry.services.map((s) =>
          s.id === serviceId ? { ...s, qty: nextQty } : s
        );
        return {
          ...entry,
          services: nextServices,
          products: reconcileProducts(nextServices, entry.products),
        };
      })
    );
  };

  const toggleProduct = (entryIdx: number, productId: string, isLinked: boolean) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod || prod.stock <= 0) return;
    setEntries((prev) =>
      prev.map((entry, idx) => {
        if (idx !== entryIdx) return entry;
        const exists = entry.products.some((p) => p.id === productId);
        const req = computeLinked(entry.services);
        const defaultQty = isLinked ? Math.min(req.get(productId) || 1, prod.stock) : 1;
        const nextProducts = exists
          ? entry.products.filter((p) => p.id !== productId)
          : [...entry.products, { id: productId, qty: defaultQty, isManual: !isLinked }];
        return { ...entry, products: nextProducts };
      })
    );
  };

  const updateProductQty = (entryIdx: number, productId: string, nextQty: number) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod || nextQty < 1 || nextQty > prod.stock) return;
    setEntries((prev) =>
      prev.map((entry, idx) => {
        if (idx !== entryIdx) return entry;
        return {
          ...entry,
          products: entry.products.map((p) =>
            p.id === productId ? { ...p, qty: nextQty } : p
          ),
        };
      })
    );
  };

  const updateEntryDiscount = (
    entryIdx: number,
    patch: { discountNominalQty?: number; discountPercent?: number }
  ) => {
    setEntries((prev) =>
      prev.map((entry, idx) => (idx === entryIdx ? { ...entry, ...patch } : entry))
    );
  };

  const entrySubtotals = useMemo(() => {
    return entries.map((entry) => {
      const linkedIds = new Set<string>();
      let sub = 0;
      entry.services.forEach((sel) => {
        const svc = services.find((s) => s.id === sel.id);
        if (svc) {
          sub += getServicePrice(svc) * sel.qty;
          svc.linkedProducts?.forEach((lp: any) => linkedIds.add(lp.productId));
        }
      });
      entry.products.forEach((sp) => {
        if (!linkedIds.has(sp.id)) {
          const prod = products.find((p) => p.id === sp.id);
          if (prod) sub += Number(prod.price || 0) * sp.qty;
        }
      });
      return Math.round(sub);
    });
  }, [entries, services, products]);

  const grandSubtotal = entrySubtotals.reduce((s, v) => s + v, 0);

  const { allocatedDiscounts, grandDiscount } = useMemo(() => {
    if (discountMode === 'PER_PATIENT') {
      const alloc = entries.map((entry, idx) =>
        calculateCombinedDiscount({
          subtotal: entrySubtotals[idx],
          discountPercent: entry.discountPercent,
          discountNominal: entry.discountNominalQty * NOMINAL_DISCOUNT_STEP,
        })
      );
      return {
        allocatedDiscounts: alloc,
        grandDiscount: {
          subtotal: grandSubtotal,
          discountNominal: alloc.reduce((s, a) => s + a.discountNominal, 0),
          discountPercentAmount: alloc.reduce((s, a) => s + a.discountPercentAmount, 0),
          discountAmount: alloc.reduce((s, a) => s + a.discountAmount, 0),
          totalAmount: alloc.reduce((s, a) => s + a.totalAmount, 0),
        },
      };
    }

    const combined = calculateCombinedDiscount({
      subtotal: grandSubtotal,
      discountPercent: sharedDiscountPercent,
      discountNominal: sharedDiscountNominalQty * NOMINAL_DISCOUNT_STEP,
    });
    const alloc = allocateEqualDiscount(entrySubtotals, combined);
    return {
      allocatedDiscounts: alloc,
      grandDiscount: combined,
    };
  }, [
    discountMode,
    entries,
    entrySubtotals,
    grandSubtotal,
    sharedDiscountNominalQty,
    sharedDiscountPercent,
  ]);

  // Real-time aggregate stock check across all merged patients
  const stockWarnings = useMemo(() => {
    const agg = new Map<string, number>();
    entries.forEach((entry) => {
      entry.products.forEach((p) => {
        agg.set(p.id, (agg.get(p.id) || 0) + p.qty);
      });
    });
    const warnings: string[] = [];
    agg.forEach((needed, prodId) => {
      const prod = products.find((p) => p.id === prodId);
      if (prod && prod.stock < needed) {
        warnings.push(
          `Stok "${prod.name}" kurang (tersisa ${prod.stock}, total gabungan dibutuhkan ${needed}).`
        );
      }
    });
    return warnings;
  }, [entries, products]);

  const allEntriesHaveItem = entries.every(
    (e) => e.services.length > 0 || e.products.length > 0
  );

  const handleConfirm = async () => {
    if (stockWarnings.length > 0) {
      toast.error(stockWarnings[0]);
      return;
    }
    if (!allEntriesHaveItem) {
      toast.error('Setiap pasien dalam bill gabungan wajib memilih minimal 1 layanan atau produk.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payloadEntries = entries.map((entry) => {
        const linkedIds = new Set<string>();
        const items: any[] = [];

        entry.services.forEach((sel) => {
          const svc = services.find((s) => s.id === sel.id);
          if (svc) {
            items.push({
              itemType: 'SERVICE' as const,
              serviceId: svc.id,
              itemName: svc.name,
              quantity: sel.qty,
              unitPrice: getServicePrice(svc),
            });
            svc.linkedProducts?.forEach((lp: any) => linkedIds.add(lp.productId));
          }
        });

        entry.products.forEach((sp) => {
          const prod = products.find((p) => p.id === sp.id);
          if (prod) {
            items.push({
              itemType: 'PRODUCT' as const,
              productId: prod.id,
              itemName: prod.name,
              quantity: sp.qty,
              unitPrice: linkedIds.has(prod.id) ? 0 : Number(prod.price || 0),
            });
          }
        });

        return {
          transactionId: entry.transactionId,
          items,
          ...(discountMode === 'PER_PATIENT'
            ? {
                discountNominal: entry.discountNominalQty * NOMINAL_DISCOUNT_STEP,
                discountPercent: entry.discountPercent,
              }
            : {}),
        };
      });

      const res = await processCombinedPayment({
        entries: payloadEntries,
        paymentMethod,
        discountMode,
        discountNominal:
          discountMode === 'EQUAL' ? sharedDiscountNominalQty * NOMINAL_DISCOUNT_STEP : undefined,
        discountPercent: discountMode === 'EQUAL' ? sharedDiscountPercent : undefined,
        notes,
      });

      onSuccess(res);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memproses pembayaran gabungan.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeEntry = entries[activeTabIdx];
  const activeTx = transactions[activeTabIdx];
  const activeLinkedMap = activeEntry ? computeLinked(activeEntry.services) : new Map();
  const activeLinkedProducts = products.filter((p) => activeLinkedMap.has(p.id));
  const activeOptionalProducts = products.filter((p) => !activeLinkedMap.has(p.id));

  // Active discount values shown in controls depending on mode
  const curNomQty =
    discountMode === 'PER_PATIENT'
      ? activeEntry?.discountNominalQty || 0
      : sharedDiscountNominalQty;
  const curPct =
    discountMode === 'PER_PATIENT'
      ? activeEntry?.discountPercent || 0
      : sharedDiscountPercent;
  const curNomAmount =
    discountMode === 'PER_PATIENT'
      ? allocatedDiscounts[activeTabIdx]?.discountNominal || 0
      : grandDiscount.discountNominal;
  const curPctAmount =
    discountMode === 'PER_PATIENT'
      ? allocatedDiscounts[activeTabIdx]?.discountPercentAmount || 0
      : grandDiscount.discountPercentAmount;

  const setCurNomQty = (updater: (prev: number) => number) => {
    if (discountMode === 'PER_PATIENT') {
      updateEntryDiscount(activeTabIdx, {
        discountNominalQty: updater(activeEntry?.discountNominalQty || 0),
      });
    } else {
      setSharedDiscountNominalQty((prev) => updater(prev));
    }
  };

  const setCurPct = (val: number) => {
    const clamped = Math.min(100, Math.max(0, Number.isFinite(val) ? val : 0));
    if (discountMode === 'PER_PATIENT') {
      updateEntryDiscount(activeTabIdx, { discountPercent: clamped });
    } else {
      setSharedDiscountPercent(clamped);
    }
  };

  const renderInteractiveProductRow = (p: any, isLinked: boolean) => {
    const sel = activeEntry?.products.find((item) => item.id === p.id);
    const isChecked = Boolean(sel);
    const isOut = p.stock <= 0;

    return (
      <div
        key={p.id}
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all ${
          isOut
            ? 'bg-surface-container-low/50 border-outline-variant/20 opacity-55'
            : isChecked
            ? 'bg-white border-primary shadow-sm'
            : 'bg-white/80 border-outline-variant/40 hover:bg-white'
        }`}
      >
        <div
          className={`flex items-center gap-2.5 flex-1 min-w-0 ${
            isOut ? 'cursor-not-allowed' : 'cursor-pointer'
          }`}
          onClick={() => !isOut && toggleProduct(activeTabIdx, p.id, isLinked)}
        >
          <input
            type="checkbox"
            checked={isChecked}
            disabled={isOut}
            readOnly
            className="w-4 h-4 accent-[#C2A058] rounded shrink-0"
          />
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-on-surface truncate">
              {p.name}
            </p>
            <p className="text-[10.5px] text-on-surface-variant flex items-center gap-1.5 flex-wrap">
              <span>Stok: {p.stock}</span>
              {isLinked ? (
                <span className="text-green-700 font-bold">• Termasuk (Rp0)</span>
              ) : (
                <span className="text-primary font-semibold">
                  • {formatCurrency(Number(p.price || 0))}
                </span>
              )}
              {isOut && <span className="text-error font-bold">• Habis</span>}
            </p>
          </div>
        </div>

        {isChecked && sel && (
          <div className="flex items-center gap-1 bg-surface-container-low rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => updateProductQty(activeTabIdx, p.id, sel.qty - 1)}
              disabled={sel.qty <= 1}
              className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
            >
              -
            </button>
            <span className="w-5 text-center text-[12px] font-bold">{sel.qty}</span>
            <button
              type="button"
              onClick={() => updateProductQty(activeTabIdx, p.id, sel.qty + 1)}
              disabled={sel.qty >= p.stock}
              className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
            >
              +
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <AppModal
      title={`Gabung & Bayar (${transactions.length} Antrean)`}
      subtitle="1 pembayaran & 1 struk gabungan; antrean, fee staf, dan rekam medis tetap terpisah per pasien."
      icon="group_add"
      maxWidth="5xl"
      disableClose={isSubmitting}
      onClose={onClose}
      footer={
        <>
          {step === 2 && (
            <button
              type="button"
              disabled={isSubmitting}
              className={MODAL_BTN_SECONDARY_CLS}
              onClick={() => setStep(1)}
            >
              Kembali
            </button>
          )}
          <button
            type="button"
            disabled={isSubmitting}
            className={MODAL_BTN_SECONDARY_CLS}
            onClick={onClose}
          >
            Batal
          </button>
          {step === 1 ? (
            <button
              type="button"
              disabled={!allEntriesHaveItem || stockWarnings.length > 0}
              className={MODAL_BTN_PRIMARY_CLS}
              onClick={() => setStep(2)}
            >
              Lanjut ke Pembayaran
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              className={MODAL_BTN_PRIMARY_CLS}
              onClick={handleConfirm}
            >
              <span className="material-symbols-outlined text-[18px]">check_circle</span>
              {isSubmitting ? 'Memproses...' : 'Konfirmasi Bayar Gabungan'}
            </button>
          )}
        </>
      }
    >
      {stockWarnings.length > 0 && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-[12px] text-red-700 space-y-1">
          {stockWarnings.map((w, i) => (
            <p key={i}>• {w}</p>
          ))}
        </div>
      )}

      {step === 1 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Patient Tabs + Services + Linked & Optional Products */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap gap-2">
              {transactions.map((tx, idx) => {
                const hasItem = entries[idx].services.length > 0 || entries[idx].products.length > 0;
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => setActiveTabIdx(idx)}
                    className={`px-3 py-1.5 rounded-xl border text-[12px] font-semibold flex items-center gap-2 transition-all ${
                      activeTabIdx === idx
                        ? 'bg-primary text-white border-primary shadow-sm'
                        : 'bg-white text-on-surface border-outline-variant/60 hover:border-primary/50'
                    }`}
                  >
                    <span>
                      {tx.patient?.name || tx.invoiceId}
                      {tx.patient?.noRM ? ` (${tx.patient.noRM})` : ''}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        activeTabIdx === idx
                          ? 'bg-white/20 text-white'
                          : hasItem
                          ? 'bg-primary-container/50 text-primary'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {hasItem ? formatCurrency(allocatedDiscounts[idx]?.totalAmount ?? entrySubtotals[idx]) : 'Pilih'}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeEntry && activeTx && (
              <div className="p-3.5 rounded-xl bg-surface-container-low/40 border border-outline-variant/40 space-y-3">
                <div className="flex flex-wrap justify-between items-center gap-2 text-[11.5px]">
                  <span className="font-bold text-primary">
                    {activeTx.invoiceId} • {activeTx.patient?.name || 'Umum'}
                  </span>
                  <span className="text-on-surface-variant">
                    Penangan:{' '}
                    {[activeTx.queue?.doctor?.name, activeTx.queue?.therapist?.name]
                      .filter(Boolean)
                      .join(' & ') || '-'}
                  </span>
                </div>

                <div>
                  <label className={MODAL_LABEL_CLS}>Layanan Utama</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                    {services.map((s) => {
                      const price = getServicePrice(s);
                      const sel = activeEntry.services.find((item) => item.id === s.id);
                      const isSelected = Boolean(sel);
                      return (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                            isSelected
                              ? 'bg-white border-primary shadow-sm'
                              : 'bg-white/70 border-outline-variant/40 hover:bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleService(activeTabIdx, s.id)}
                            className="flex items-center gap-2 flex-1 min-w-0 text-left"
                          >
                            <input type="checkbox" checked={isSelected} readOnly className="w-4 h-4 accent-[#C2A058] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-[12.5px] font-semibold text-on-surface truncate">
                                {s.name}
                              </p>
                              <p className="text-[10.5px] text-primary font-medium">
                                {formatCurrency(price)}
                              </p>
                            </div>
                          </button>
                          {isSelected && sel && (
                            <div className="flex items-center gap-0.5 bg-surface-container-low rounded-lg p-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => updateServiceQty(activeTabIdx, s.id, sel.qty - 1)}
                                disabled={sel.qty <= 1}
                                className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
                              >
                                -
                              </button>
                              <span className="w-5 text-center text-[12px] font-bold">{sel.qty}</span>
                              <button
                                type="button"
                                onClick={() => updateServiceQty(activeTabIdx, s.id, sel.qty + 1)}
                                className="w-6 h-6 bg-white rounded font-bold text-[12px]"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {activeLinkedProducts.length > 0 && (
                  <div>
                    <label className={MODAL_LABEL_CLS}>
                      Produk Terkait Layanan (Bisa Atur Qty / Hapus)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                      {activeLinkedProducts.map((p) => renderInteractiveProductRow(p, true))}
                    </div>
                  </div>
                )}

                <div>
                  <label className={MODAL_LABEL_CLS}>Tambah Produk Skincare Opsional</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                    {activeOptionalProducts.map((p) => renderInteractiveProductRow(p, false))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Per-Patient / Equal Discount + Notes + Live Breakdown */}
          <div className="lg:col-span-5 space-y-3">
            <div className="p-3.5 rounded-xl bg-white border border-outline-variant/50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Voucher & Potongan
                </label>
                <div className="inline-flex bg-surface-container-low p-0.5 rounded-lg border border-outline-variant/40 text-[10.5px] font-bold">
                  <button
                    type="button"
                    onClick={() => setDiscountMode('PER_PATIENT')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      discountMode === 'PER_PATIENT'
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Per Pasien
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountMode('EQUAL')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      discountMode === 'EQUAL'
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Bagi Rata
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-primary font-medium">
                {discountMode === 'PER_PATIENT'
                  ? `Mengatur diskon khusus untuk: ${activeTx?.patient?.name || activeTx?.invoiceId}`
                  : `Total diskon dibagi rata ke ${transactions.length} pasien`}
              </p>

              <div className="p-2.5 rounded-lg bg-surface-container-low/50 border border-outline-variant/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Kelipatan Rp5.000
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCurNomQty((q) => Math.max(0, q - 1))}
                      disabled={curNomQty <= 0}
                      className="w-7 h-7 rounded bg-white border border-outline-variant/50 font-bold disabled:opacity-40"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-[13px] font-bold">{curNomQty}</span>
                    <button
                      type="button"
                      onClick={() => setCurNomQty((q) => q + 1)}
                      className="w-7 h-7 rounded bg-white border border-outline-variant/50 font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {[1, 2, 5, 10].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCurNomQty((q) => q + m)}
                      className="px-2 py-0.5 text-[10.5px] font-semibold rounded bg-white border border-outline-variant/50 hover:border-primary hover:text-primary"
                    >
                      +Rp{m * 5}rb
                    </button>
                  ))}
                  {curNomQty > 0 && (
                    <button
                      type="button"
                      onClick={() => setCurNomQty(() => 0)}
                      className="px-2 py-0.5 text-[10.5px] font-semibold rounded bg-red-50 text-red-600 border border-red-200"
                    >
                      Reset
                    </button>
                  )}
                </div>
                {curNomAmount > 0 && (
                  <p className="text-[11px] font-bold text-green-700 text-right">
                    -{formatCurrency(curNomAmount)}
                    {discountMode === 'EQUAL' && transactions.length > 0
                      ? ` (${transactions.length} pasien)`
                      : ''}
                  </p>
                )}
              </div>

              <div className="p-2.5 rounded-lg bg-surface-container-low/50 border border-outline-variant/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Voucher Persen (%)
                  </span>
                  <div className="flex items-center bg-white border border-outline-variant/60 rounded-lg overflow-hidden">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={curPct}
                      onChange={(e) => setCurPct(Number(e.target.value || 0))}
                      className="w-14 px-2 py-1 text-center text-[13px] font-bold outline-none"
                    />
                    <span className="px-2 py-1 bg-surface-container text-[12px] font-bold text-on-surface-variant">
                      %
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {[0, 5, 10, 15, 20, 25].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setCurPct(pct)}
                      className={`px-2 py-0.5 text-[10.5px] font-semibold rounded border ${
                        curPct === pct
                          ? 'bg-primary text-white border-primary'
                          : 'bg-white border-outline-variant/50 hover:border-primary'
                      }`}
                    >
                      {pct === 0 ? '0%' : `${pct}%`}
                    </button>
                  ))}
                </div>
                {curPctAmount > 0 && (
                  <p className="text-[11px] font-bold text-green-700 text-right">
                    -{formatCurrency(curPctAmount)}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className={MODAL_LABEL_CLS}>Catatan Pembayaran Gabungan</label>
              <input
                type="text"
                className={MODAL_INPUT_CLS}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Pembayaran 1 bill Ibu & Anak (opsional)"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-primary-container/25 border border-primary/35 space-y-1.5 text-[12px]">
              {transactions.map((tx, idx) => {
                const a = allocatedDiscounts[idx];
                return (
                  <div key={tx.id} className="flex justify-between gap-2 text-on-surface-variant">
                    <span className="truncate">
                      {tx.patient?.name || tx.invoiceId}
                      {a && a.discountAmount > 0 && (
                        <span className="text-green-700 font-semibold ml-1.5">
                          (-{formatCurrency(a.discountAmount)})
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-on-surface shrink-0">
                      {formatCurrency(a?.totalAmount ?? entrySubtotals[idx])}
                    </span>
                  </div>
                );
              })}
              {grandDiscount.discountAmount > 0 && (
                <div className="flex justify-between text-green-700 pt-1 border-t border-outline-variant/30">
                  <span>Total Diskon</span>
                  <span className="font-semibold">
                    -{formatCurrency(grandDiscount.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-dashed border-primary/40">
                <span className="font-bold text-on-surface text-[13px]">TOTAL</span>
                <span className="font-headline-sm text-[20px] font-bold text-primary">
                  {formatCurrency(grandDiscount.totalAmount)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
              Ringkasan Struk Gabungan ({transactions.length} Pasien)
            </p>
            <div className="space-y-1.5 text-[13px]">
              {transactions.map((tx, idx) => {
                const a = allocatedDiscounts[idx];
                return (
                  <div key={tx.id} className="flex justify-between gap-2">
                    <div>
                      <span>{tx.patient?.name || tx.invoiceId}</span>{' '}
                      <span className="text-on-surface-variant text-[11px]">({tx.invoiceId})</span>
                      {a && a.discountAmount > 0 && (
                        <p className="text-[11px] text-green-700">
                          Diskon: -{formatCurrency(a.discountAmount)}
                        </p>
                      )}
                    </div>
                    <span className="font-semibold">
                      {formatCurrency(a?.totalAmount ?? entrySubtotals[idx])}
                    </span>
                  </div>
                );
              })}
            </div>
            {grandDiscount.discountAmount > 0 && (
              <div className="flex justify-between text-[12.5px] text-green-700 pt-1 border-t border-outline-variant/30">
                <span>
                  Total Diskon ({discountMode === 'PER_PATIENT' ? 'Per Pasien' : 'Bagi Rata'})
                </span>
                <span>-{formatCurrency(grandDiscount.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-2 border-t border-dashed border-outline-variant/50">
              <span className="font-bold text-on-surface">TOTAL BAYAR</span>
              <span className="font-headline-md text-[22px] font-bold text-primary">
                {formatCurrency(grandDiscount.totalAmount)}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className={MODAL_LABEL_CLS}>Pilih Metode Pembayaran</label>
            {(['QRIS', 'TRANSFER', 'CASH'] as PaymentMethod[]).map((method) => (
              <label
                key={method}
                className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                  paymentMethod === method
                    ? 'border-primary bg-primary-container/15 shadow-sm'
                    : 'bg-white border-outline-variant/50 hover:border-primary/40'
                }`}
              >
                <input
                  type="radio"
                  name="combinedPaymentMethod"
                  value={method}
                  checked={paymentMethod === method}
                  onChange={() => setPaymentMethod(method)}
                  className="w-4 h-4 accent-[#C2A058]"
                />
                <span className="font-label-md text-on-surface flex-1">{method}</span>
                <span className="material-symbols-outlined text-on-surface-variant">
                  {method === 'QRIS'
                    ? 'qr_code_2'
                    : method === 'TRANSFER'
                    ? 'account_balance'
                    : 'payments'}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </AppModal>
  );
}
