'use client';

import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import Link from 'next/link';
import { getTransactions, processPayment } from '@/actions/transaction';
import { getServices } from '@/actions/service';
import { getProducts } from '@/actions/product';
import { formatCurrency } from '@/lib/utils';
import { calculateCombinedDiscount, NOMINAL_DISCOUNT_STEP } from '@/lib/discount';
import { formatServiceItemsSummary, resolveTransactionHandlers } from '@/lib/transaction-utils';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import { PageHeader } from '@/components/layout/PageHeader';
import { AppModal } from '@/components/ui/AppModal';
import { AppDatePicker } from '@/components/ui/AppDatePicker';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import { CombinedCheckoutModal } from '@/features/billing/components/CombinedCheckoutModal';
import type { PaymentMethod } from '@/generated/prisma/client';

type SelectedServiceItem = { id: string; qty: number };
type SelectedProductItem = { id: string; qty: number; isManual?: boolean };

export default function BillingPage() {
  const [transactions, setTransactions] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [dateFilter, setDateFilter] = useState<'today' | 'yesterday' | 'all' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(''); // YYYY-MM-DD
  const [search, setSearch] = useState('');

  // Pagination State
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(5);

  // Checkout Modal State
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2>(1);
  const [selectedServices, setSelectedServices] = useState<SelectedServiceItem[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<SelectedProductItem[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('CASH');
  const [discountNominalQty, setDiscountNominalQty] = useState(0); // × Rp5.000
  const [discountPercent, setDiscountPercent] = useState(0); // 0 - 100%
  const [txNotes, setTxNotes] = useState('');

  // Combined Billing (Gabung Bill Multi-Antrean, mis. Ibu & Anak)
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [showMergeModal, setShowMergeModal] = useState(false);

  const toggleMergeSelect = (txId: string) => {
    setSelectedMergeIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  const selectedMergeTxs = transactions.filter(
    (t) => selectedMergeIds.includes(t.id) && t.status === 'PENDING' && !t.billingGroupId
  );

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [txData, servicesData, productsData] = await Promise.all([
        getTransactions(),
        getServices(),
        getProducts(),
      ]);
      setTransactions(txData);
      setServices(servicesData);
      setProducts(productsData);
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memuat data transaksi.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const todayStr = new Date().toDateString();
  const yesterdayStr = new Date(Date.now() - 86400000).toDateString();

  const filtered = transactions
    .filter((t) => {
      const txD = new Date(t.createdAt);
      const tDate = txD.toDateString();
      if (dateFilter === 'today') return tDate === todayStr;
      if (dateFilter === 'yesterday') return tDate === yesterdayStr;
      if (dateFilter === 'custom' && customDate) {
        const txIso = `${txD.getFullYear()}-${String(txD.getMonth() + 1).padStart(2, '0')}-${String(txD.getDate()).padStart(2, '0')}`;
        return txIso === customDate;
      }
      return true;
    })
    .filter(
      (t) =>
        t.invoiceId?.toLowerCase().includes(search.toLowerCase()) ||
        (t.patient?.name && t.patient.name.toLowerCase().includes(search.toLowerCase()))
    );

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const paginated = filtered.slice((page - 1) * perPage, page * perPage);

  const todayTx = transactions.filter((t) => new Date(t.createdAt).toDateString() === todayStr);
  const yesterdayTx = transactions.filter((t) => new Date(t.createdAt).toDateString() === yesterdayStr);
  const totalRevenue = todayTx
    .filter((t) => t.status === 'PAID')
    .reduce((s, t) => s + Number(t.totalAmount), 0);
  const yesterdayRevenue = yesterdayTx
    .filter((t) => t.status === 'PAID')
    .reduce((s, t) => s + Number(t.totalAmount), 0);
  const totalTransactions = todayTx.length;
  const pendingCount = todayTx.filter((t) => t.status === 'PENDING').length;

  const revenueComparisonText =
    yesterdayRevenue > 0
      ? `${totalRevenue >= yesterdayRevenue ? '+' : ''}${Math.round(((totalRevenue - yesterdayRevenue) / yesterdayRevenue) * 100)}% dari kemarin`
      : totalRevenue > 0
      ? 'Belum ada omzet kemarin'
      : 'Belum ada pembayaran hari ini';

  // Build map of productId -> required qty based on selectedServices * defaultQty
  const computeLinkedProductRequirements = useCallback(
    (svcSelections: SelectedServiceItem[]) => {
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
    },
    [services]
  );

  // Reconcile linked products whenever selectedServices changes (auto-scale + drop unchecked)
  const syncLinkedProducts = (
    nextServices: SelectedServiceItem[],
    prevProducts: SelectedProductItem[]
  ): SelectedProductItem[] => {
    const req = computeLinkedProductRequirements(nextServices);
    // Keep manually added optional products that are NOT linked to the new selection
    const manualOptional = prevProducts.filter((p) => p.isManual && !req.has(p.id));
    const linkedEntries: SelectedProductItem[] = [];
    const warnings: string[] = [];

    req.forEach((neededQty, productId) => {
      const prod = products.find((p) => p.id === productId);
      if (!prod) return;
      if (prod.stock <= 0) {
        warnings.push(`Stok "${prod.name}" habis (dibutuhkan ${neededQty}).`);
        return;
      }
      if (neededQty > prod.stock) {
        warnings.push(
          `Stok "${prod.name}" hanya ${prod.stock}, dibutuhkan ${neededQty}. Kuantitas disesuaikan otomatis.`
        );
      }
      linkedEntries.push({
        id: productId,
        qty: Math.min(neededQty, prod.stock),
        isManual: false,
      });
    });

    if (warnings.length > 0) {
      toast.warning(warnings[0], { duration: 4500 });
    }

    return [...linkedEntries, ...manualOptional];
  };

  const toggleService = (serviceId: string) => {
    setSelectedServices((prev) => {
      const exists = prev.find((s) => s.id === serviceId);
      const next = exists
        ? prev.filter((s) => s.id !== serviceId)
        : [...prev, { id: serviceId, qty: 1 }];
      setSelectedProducts((prevProds) => syncLinkedProducts(next, prevProds));
      return next;
    });
  };

  const updateServiceQty = (serviceId: string, nextQty: number) => {
    if (nextQty < 1 || nextQty > 99) return;
    setSelectedServices((prev) => {
      const next = prev.map((s) => (s.id === serviceId ? { ...s, qty: nextQty } : s));
      setSelectedProducts((prevProds) => syncLinkedProducts(next, prevProds));
      return next;
    });
  };

  // Auto-save checkout modal draft per transaction ID so accidental close never loses cashier input
  useEffect(() => {
    if (processingId) {
      saveDraft(`checkout:${processingId}`, {
        selectedServices,
        selectedProducts,
        selectedMethod,
        discountNominalQty,
        discountPercent,
        txNotes,
        checkoutStep,
      });
    }
  }, [
    processingId,
    selectedServices,
    selectedProducts,
    selectedMethod,
    discountNominalQty,
    discountPercent,
    txNotes,
    checkoutStep,
  ]);

  const handleOpenProcessModal = (id: string) => {
    setProcessingId(id);
    const saved = loadDraft<{
      selectedServices: SelectedServiceItem[];
      selectedProducts: SelectedProductItem[];
      selectedMethod: PaymentMethod;
      discountNominalQty: number;
      discountPercent: number;
      txNotes: string;
      checkoutStep: 1 | 2;
    }>(`checkout:${id}`);

    if (saved) {
      setSelectedServices(saved.selectedServices || []);
      setSelectedProducts(saved.selectedProducts || []);
      setSelectedMethod(saved.selectedMethod || 'CASH');
      setDiscountNominalQty(saved.discountNominalQty || 0);
      setDiscountPercent(saved.discountPercent || 0);
      setTxNotes(saved.txNotes || '');
      setCheckoutStep(saved.checkoutStep || 1);
      return;
    }

    setCheckoutStep(1);
    setDiscountNominalQty(0);
    setDiscountPercent(0);
    setSelectedMethod('CASH');

    const tx = transactions.find((t) => t.id === id);
    setTxNotes(tx?.notes || tx?.queue?.booking?.notes || '');

    // Priority: direct queue booking serviceId -> queue serviceName match -> NONE (never silently guess services[0])
    const bookingServiceId = tx?.queue?.booking?.serviceId;
    const queueServiceName = tx?.queue?.serviceName;
    let initialService = null;
    if (bookingServiceId) {
      initialService = services.find((s) => s.id === bookingServiceId) || null;
    }
    if (!initialService && queueServiceName) {
      initialService =
        services.find((s) => s.name.toLowerCase() === queueServiceName.toLowerCase()) || null;
    }

    if (initialService?.id) {
      const initSvc = [{ id: initialService.id, qty: 1 }];
      setSelectedServices(initSvc);
      setSelectedProducts(syncLinkedProducts(initSvc, []));
    } else {
      setSelectedServices([]);
      setSelectedProducts([]);
    }
  };

  const toggleProduct = (productId: string, isLinked: boolean) => {
    const product = products.find((p) => p.id === productId);
    if (!product || product.stock === 0) return;

    const req = computeLinkedProductRequirements(selectedServices);
    const defaultNeeded = req.get(productId) || 1;

    setSelectedProducts((prev) =>
      prev.some((p) => p.id === productId)
        ? prev.filter((p) => p.id !== productId)
        : [
            ...prev,
            {
              id: productId,
              qty: Math.min(defaultNeeded, product.stock),
              isManual: !isLinked,
            },
          ]
    );
  };

  const updateProductQty = (productId: string, qty: number) => {
    if (qty < 1) return;
    const product = products.find((p) => p.id === productId);
    if (!product || qty > product.stock) return;
    setSelectedProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, qty } : p)));
  };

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

  const getGrossSubtotal = () => {
    const linkedProductIds = new Set<string>();
    let total = 0;

    selectedServices.forEach((sel) => {
      const service = services.find((s) => s.id === sel.id);
      if (service) {
        total += getServicePrice(service) * sel.qty;
        service.linkedProducts?.forEach((lp: any) => linkedProductIds.add(lp.productId));
      }
    });

    selectedProducts.forEach((sp) => {
      if (!linkedProductIds.has(sp.id)) {
        const p = products.find((prod) => prod.id === sp.id);
        if (p) total += Number(p.price) * sp.qty;
      }
    });

    return Math.round(total);
  };

  const grossSubtotal = getGrossSubtotal();
  const discountCalc = calculateCombinedDiscount({
    subtotal: grossSubtotal,
    discountPercent,
    discountNominal: discountNominalQty * NOMINAL_DISCOUNT_STEP,
  });

  const confirmPayment = async () => {
    if (!processingId || isSubmitting) return;

    const linkedProductIds = new Set<string>();
    const items: any[] = [];

    selectedServices.forEach((sel) => {
      const service = services.find((s) => s.id === sel.id);
      if (service) {
        items.push({
          itemType: 'SERVICE' as const,
          serviceId: service.id,
          itemName: service.name,
          quantity: sel.qty,
          unitPrice: getServicePrice(service),
        });
        service.linkedProducts?.forEach((lp: any) => linkedProductIds.add(lp.productId));
      }
    });

    selectedProducts.forEach((sp) => {
      const p = products.find((prod) => prod.id === sp.id);
      if (p) {
        const isLinked = linkedProductIds.has(p.id);
        items.push({
          itemType: 'PRODUCT' as const,
          productId: p.id,
          itemName: p.name,
          quantity: sp.qty,
          unitPrice: isLinked ? 0 : Number(p.price),
        });
      }
    });

    if (items.length === 0) {
      toast.error('Pilih minimal 1 layanan atau produk terlebih dahulu.');
      setCheckoutStep(1);
      return;
    }

    setIsSubmitting(true);
    try {
      await processPayment(processingId, {
        paymentMethod: selectedMethod,
        items,
        discountNominal: discountNominalQty * NOMINAL_DISCOUNT_STEP,
        discountPercent,
        notes: txNotes,
      });

      clearDraft(`checkout:${processingId}`);
      toast.success('Pembayaran berhasil diproses!');
      setProcessingId(null);
      await loadData();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal memproses pembayaran. Silakan coba lagi.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedLinkedProductIds = computeLinkedProductRequirements(selectedServices);
  const linkedProductsList = products.filter((p) => selectedLinkedProductIds.has(p.id));
  const optionalProductsList = products.filter((p) => !selectedLinkedProductIds.has(p.id));

  const renderProductRow = (p: any, isLinked: boolean) => {
    const isSelected = selectedProducts.some((sp) => sp.id === p.id);
    const qty = selectedProducts.find((sp) => sp.id === p.id)?.qty || 1;
    const isOutOfStock = p.stock <= 0;
    const requiredQty = selectedLinkedProductIds.get(p.id) || 0;

    return (
      <div
        key={p.id}
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all ${
          isOutOfStock
            ? 'bg-surface-container-low/50 border-outline-variant/20 opacity-55'
            : isSelected
            ? 'bg-white border-primary shadow-sm'
            : 'bg-white/80 border-outline-variant/40 hover:bg-white'
        }`}
      >
        <div
          className={`flex items-center gap-2.5 flex-1 min-w-0 ${
            isOutOfStock ? 'cursor-not-allowed' : 'cursor-pointer'
          }`}
          onClick={() => !isOutOfStock && toggleProduct(p.id, isLinked)}
        >
          <input
            type="checkbox"
            checked={isSelected}
            disabled={isOutOfStock}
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
                <span className="text-green-700 font-bold">
                  • Termasuk (Rp0){requiredQty > 0 ? ` · ideal ${requiredQty}` : ''}
                </span>
              ) : (
                <span className="text-primary font-semibold">
                  • {formatCurrency(Number(p.price || 0))}
                </span>
              )}
              {isOutOfStock && <span className="text-error font-bold">• Habis</span>}
            </p>
          </div>
        </div>

        {isSelected && !isOutOfStock && (
          <div
            className="flex items-center gap-1 bg-surface-container-low rounded-lg p-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
              onClick={() => updateProductQty(p.id, qty - 1)}
              disabled={qty <= 1}
            >
              -
            </button>
            <span className="w-5 text-center text-[12px] font-bold">{qty}</span>
            <button
              type="button"
              className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
              onClick={() => updateProductQty(p.id, qty + 1)}
              disabled={qty >= p.stock}
            >
              +
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-screen w-full">
      <PageHeader
        icon="receipt_long"
        title="Riwayat Transaksi"
        subtitle="Lihat dan lacak seluruh tagihan dan pembayaran harian."
        actions={
          <>
            <div className="flex items-center gap-2">
              <div className="flex bg-surface-container-low rounded-xl border border-outline-variant/30 overflow-hidden">
                {(['today', 'yesterday', 'all'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`px-3 py-1.5 font-label-md text-[12px] transition-colors ${
                      dateFilter === f
                        ? 'bg-primary text-white font-semibold'
                        : 'text-on-surface-variant hover:bg-surface-container-high'
                    }`}
                    onClick={() => {
                      setDateFilter(f);
                      setCustomDate('');
                      setPage(1);
                    }}
                  >
                    {f === 'all' ? 'Semua' : f === 'today' ? 'Hari Ini' : 'Kemarin'}
                  </button>
                ))}
              </div>
              <AppDatePicker
                variant="icon"
                align="right"
                value={customDate}
                active={dateFilter === 'custom' && Boolean(customDate)}
                title="Filter tanggal spesifik"
                onChange={(iso) => {
                  if (iso) {
                    setCustomDate(iso);
                    setDateFilter('custom');
                  } else {
                    setCustomDate('');
                    setDateFilter('today');
                  }
                  setPage(1);
                }}
              />
            </div>
            <Link
              href={`/kasir/billing/report?dateFilter=${dateFilter}&date=${encodeURIComponent(customDate)}&search=${encodeURIComponent(search)}`}
              target="_blank"
              className="bg-white border border-outline-variant/70 px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:bg-surface-container-high transition-colors shadow-sm"
            >
              <span className="material-symbols-outlined text-[17px]">download</span> Ekspor Laporan
            </Link>
          </>
        }
      />

      <div className="p-5 md:p-6 space-y-5 flex-1 flex flex-col">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
        <div className="glass-card ambient-shadow p-6 rounded-2xl border-l-4 border-primary">
          <p className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-2">
            Total Pendapatan (Hari Ini)
          </p>
          <h3 className="font-headline-lg text-[32px] font-bold text-primary">
            {formatCurrency(totalRevenue)}
          </h3>
          <p className="font-body-sm text-[12px] text-secondary mt-2 flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">trending_up</span>
            {revenueComparisonText}
          </p>
        </div>
        <div className="glass-card ambient-shadow p-6 rounded-2xl border-l-4 border-secondary">
          <p className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-2">
            Jumlah Transaksi
          </p>
          <h3 className="font-headline-lg text-[32px] font-bold text-on-surface">
            {totalTransactions}
          </h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mt-2 flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">check_circle</span>
            {pendingCount === 0 ? 'Semua pembayaran selesai' : `${pendingCount} tertunda`}
          </p>
        </div>
        <div className="glass-card ambient-shadow p-6 rounded-2xl border-l-4 border-outline-variant">
          <p className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider mb-2">
            Faktur Tertunda
          </p>
          <h3 className="font-headline-lg text-[32px] font-bold text-on-surface">{pendingCount}</h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mt-2 flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">schedule</span>Menunggu checkout
            pasien
          </p>
        </div>
      </div>

      {/* Transaction Table */}
      <div className="glass-card ambient-shadow rounded-xl overflow-hidden">
        <div className="p-4 border-b border-outline-variant/30 flex justify-between items-center bg-white/50">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px]">
              search
            </span>
            <input
              type="text"
              placeholder="Cari ID faktur atau nama pasien..."
              className="pl-10 pr-4 py-2 bg-surface-container-lowest border border-outline-variant/60 rounded-lg text-body-sm w-72 focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            {selectedMergeTxs.length > 0 && (
              <div className="flex items-center gap-2 bg-primary-container/40 border border-primary/40 px-3 py-1.5 rounded-xl">
                <span className="text-[12px] font-bold text-on-primary-container">
                  {selectedMergeTxs.length} tagihan dipilih
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMergeIds([])}
                  className="text-[11.5px] font-semibold text-on-surface-variant hover:text-error px-1.5"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={selectedMergeTxs.length < 2}
                  onClick={() => setShowMergeModal(true)}
                  className="px-3 py-1.5 rounded-lg bg-primary text-white text-[12px] font-bold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                  title="Minimal pilih 2 tagihan tertunda untuk digabung dalam 1 bill"
                >
                  <span className="material-symbols-outlined text-[16px]">group_add</span>
                  Gabung & Bayar
                </button>
              </div>
            )}
            {isLoading && <span className="text-body-sm text-on-surface-variant">Memuat...</span>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-primary-container/10 border-b border-outline-variant/30">
              <tr>
                <th className="px-4 py-4 w-10 text-center font-label-md text-label-md text-on-surface-variant uppercase tracking-wider" title="Centang 2+ tagihan tertunda untuk Gabung Bill">
                  <span className="material-symbols-outlined text-[16px] text-primary">group_add</span>
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Waktu
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  ID Faktur
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Nama Pasien
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Layanan & Produk
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Metode Bayar
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Ditangani Oleh
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Jumlah
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-center">
                  Rekam Medis
                </th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20">
              {paginated.map((t) => {
                const time = new Date(t.createdAt).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const servicesList = t.items?.filter((i: any) => i.itemType === 'SERVICE') || [];
                const productsList = t.items?.filter((i: any) => i.itemType === 'PRODUCT') || [];

                let methodIcon = 'payments';
                if (t.paymentMethod === 'QRIS') methodIcon = 'qr_code_2';
                else if (t.paymentMethod === 'TRANSFER') methodIcon = 'account_balance';

                const { handledBy } = resolveTransactionHandlers(t);

                const statusBadge =
                  t.status === 'PAID'
                    ? { label: 'Lunas', cls: 'bg-primary-container text-on-primary-container' }
                    : t.status === 'CANCELLED'
                    ? { label: 'Batal', cls: 'bg-red-100 text-red-700' }
                    : t.status === 'REFUNDED'
                    ? { label: 'Refund', cls: 'bg-amber-100 text-amber-800' }
                    : { label: 'Tertunda', cls: 'bg-surface-container-high text-on-surface-variant' };

                const canMerge = t.status === 'PENDING' && !t.billingGroupId;
                const isMergeChecked = selectedMergeIds.includes(t.id);

                return (
                  <tr
                    key={t.id}
                    className={`hover:bg-primary-container/5 transition-colors ${
                      isMergeChecked
                        ? 'bg-primary-container/20'
                        : t.status === 'PENDING'
                        ? 'bg-surface-container-highest/20'
                        : ''
                    }`}
                  >
                    <td className="px-4 py-4 text-center">
                      {canMerge ? (
                        <input
                          type="checkbox"
                          checked={isMergeChecked}
                          onChange={() => toggleMergeSelect(t.id)}
                          aria-label={`Pilih ${t.invoiceId} untuk gabung bill`}
                          className="w-4 h-4 accent-[#C2A058] rounded cursor-pointer"
                        />
                      ) : (
                        <span className="text-outline-variant/50 text-[11px]">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 font-body-sm text-on-surface-variant">{time}</td>
                    <td className="px-6 py-4">
                      <div className="font-body-md font-bold text-primary">{t.invoiceId}</div>
                      {t.billingGroup?.groupCode && (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-primary-container/60 text-on-primary-container mt-0.5">
                          <span className="material-symbols-outlined text-[11px]">group</span>
                          {t.billingGroup.groupCode}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-body-sm font-semibold text-on-surface">
                        {t.patient?.name || 'Umum'}
                      </div>
                      {t.notes && (
                        <div className="text-[11px] text-secondary mt-0.5 line-clamp-1" title={t.notes}>
                          Catatan: {t.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-body-md font-semibold text-on-surface">
                        {formatServiceItemsSummary(servicesList)}
                      </div>
                      {productsList.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {productsList.map((p: any, i: number) => (
                            <div
                              key={i}
                              className="text-[11px] text-on-surface-variant flex items-center gap-1 before:content-['•'] before:text-outline-variant"
                            >
                              {p.product?.name || p.itemName}{' '}
                              <span className="text-outline">×{p.quantity}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {t.paymentMethod ? (
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[16px] text-on-surface-variant">
                            {methodIcon}
                          </span>
                          <span className="font-body-sm text-on-surface-variant">
                            {t.paymentMethod}
                          </span>
                        </div>
                      ) : (
                        <span className="font-body-sm text-on-surface-variant">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-body-sm text-on-surface-variant">{handledBy}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-body-md font-bold text-on-surface">
                        {formatCurrency(Number(t.totalAmount || 0))}
                      </div>
                      {Number(t.discountAmount || 0) > 0 && (
                        <div className="text-[10px] text-green-700 font-medium">
                          Diskon -{formatCurrency(Number(t.discountAmount))}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`text-[10px] font-bold px-2 py-1 rounded-full uppercase ${statusBadge.cls}`}
                      >
                        {statusBadge.label}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      {servicesList.length > 0 && t.patient ? (
                        <Link
                          href={`/kasir/rekam-medis/${t.patient.noRM}`}
                          target="_blank"
                          className="inline-flex items-center justify-center p-2 rounded-lg text-primary hover:bg-primary-container/30 transition-colors"
                          title="Cetak Rekam Medis"
                        >
                          <span className="material-symbols-outlined text-[20px]">description</span>
                        </Link>
                      ) : (
                        <span className="text-on-surface-variant/50 font-body-sm">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {t.status === 'PAID' ? (
                        <Link
                          href={`/kasir/billing/invoice/${t.id}`}
                          className="p-2 inline-block hover:bg-primary-container/30 rounded-lg text-primary transition-all"
                          title="Cetak Struk"
                        >
                          <span className="material-symbols-outlined text-[20px]">print</span>
                        </Link>
                      ) : t.status === 'PENDING' ? (
                        <button
                          className="px-3 py-1.5 bg-primary text-white font-label-md rounded-lg hover:opacity-90 active:scale-95 transition-all"
                          onClick={() => handleOpenProcessModal(t.id)}
                        >
                          Proses
                        </button>
                      ) : (
                        <span className="text-on-surface-variant/50 font-body-sm">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-6 py-8 text-center text-on-surface-variant">
                    Tidak ada transaksi ditemukan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filtered.length > 0 && (
          <div className="p-4 border-t border-outline-variant/30 flex items-center justify-between bg-white/50">
            <div className="flex items-center gap-3">
              <span className="text-body-sm text-on-surface-variant">Tampilkan</span>
              <select
                className="bg-surface-container border border-outline-variant/60 rounded-lg px-2 py-1 text-body-sm focus:ring-2 focus:ring-primary/20 outline-none"
                value={perPage}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setPage(1);
                }}
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
              <span className="text-body-sm text-on-surface-variant">data</span>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-body-sm text-on-surface-variant">
                Menampilkan {(page - 1) * perPage + 1} -{' '}
                {Math.min(page * perPage, filtered.length)} dari {filtered.length}
              </span>
              <div className="flex items-center gap-1">
                <button
                  className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30"
                  onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
                  disabled={page === 1}
                >
                  <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                </button>
                <button
                  className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30"
                  onClick={() => setPage((prev) => Math.min(prev + 1, totalPages))}
                  disabled={page === totalPages}
                >
                  <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Combined Multi-Queue Payment Modal */}
      {showMergeModal && selectedMergeTxs.length >= 2 && (
        <CombinedCheckoutModal
          transactions={selectedMergeTxs}
          services={services}
          products={products}
          onClose={() => setShowMergeModal(false)}
          onSuccess={async (res) => {
            toast.success(
              `Pembayaran gabungan ${res.groupCode} berhasil! Total ${formatCurrency(
                Number(res.totalAmount || 0)
              )}.`
            );
            setShowMergeModal(false);
            setSelectedMergeIds([]);
            await loadData();
          }}
        />
      )}

      {/* Payment Modal (unified style with CombinedCheckoutModal) */}
      {processingId && (() => {
        const processingTx = transactions.find((t) => t.id === processingId);
        const handlerText = processingTx ? resolveTransactionHandlers(processingTx).handledBy : '-';

        return (
        <AppModal
          title="Proses Pembayaran"
          subtitle={
            processingTx
              ? `${processingTx.invoiceId} • ${processingTx.patient?.name || 'Umum'}`
              : 'Pilih layanan, atur produk terkait/tambahan, voucher, dan metode bayar.'
          }
          icon="point_of_sale"
          maxWidth="5xl"
          disableClose={isSubmitting}
          onClose={() => setProcessingId(null)}
          footer={
            <>
              {checkoutStep === 2 && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  className={MODAL_BTN_SECONDARY_CLS}
                  onClick={() => setCheckoutStep(1)}
                >
                  Kembali
                </button>
              )}
              <button
                type="button"
                disabled={isSubmitting}
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => setProcessingId(null)}
              >
                Batal
              </button>
              {checkoutStep === 1 ? (
                <button
                  type="button"
                  disabled={selectedServices.length === 0 && selectedProducts.length === 0}
                  className={MODAL_BTN_PRIMARY_CLS}
                  onClick={() => setCheckoutStep(2)}
                >
                  Lanjut ke Pembayaran
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  className={MODAL_BTN_PRIMARY_CLS}
                  onClick={confirmPayment}
                >
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  {isSubmitting ? 'Memproses...' : 'Konfirmasi Pembayaran'}
                </button>
              )}
            </>
          }
        >
              {checkoutStep === 1 ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left: Services + Linked & Optional Products */}
                  <div className="lg:col-span-7 p-3.5 rounded-xl bg-surface-container-low/40 border border-outline-variant/40 space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2 text-[11.5px]">
                      <span className="font-bold text-primary">
                        {processingTx?.invoiceId || '-'} • {processingTx?.patient?.name || 'Umum'}
                      </span>
                      <span className="text-on-surface-variant">
                        Penangan: {handlerText}
                      </span>
                    </div>

                    {/* Services with Qty Stepper */}
                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className={MODAL_LABEL_CLS.replace('mb-1.5', 'mb-0')}>
                          Layanan Utama
                        </label>
                        <span className="text-[10.5px] text-on-surface-variant">
                          Bisa pilih lebih dari 1 qty
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                        {services.map((s) => {
                          const finalPrice = getServicePrice(s);
                          const originalPrice = Number(s.basePrice || 0);
                          const sel = selectedServices.find((item) => item.id === s.id);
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
                                className="flex items-center gap-2 flex-1 min-w-0 text-left"
                                onClick={() => toggleService(s.id)}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  readOnly
                                  className="w-4 h-4 accent-[#C2A058] rounded shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-[12.5px] font-semibold text-on-surface truncate">
                                    {s.name}
                                  </p>
                                  <p className="text-[10.5px] text-primary font-medium truncate">
                                    {finalPrice < originalPrice ? (
                                      <>
                                        {formatCurrency(finalPrice)}{' '}
                                        <span className="text-[9.5px] text-error line-through ml-0.5">
                                          {formatCurrency(originalPrice)}
                                        </span>
                                      </>
                                    ) : (
                                      formatCurrency(originalPrice)
                                    )}
                                  </p>
                                </div>
                              </button>

                              {isSelected && sel && (
                                <div
                                  className="flex items-center gap-0.5 bg-surface-container-low rounded-lg p-0.5 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    className="w-6 h-6 bg-white rounded font-bold text-[12px] disabled:opacity-40"
                                    onClick={() => updateServiceQty(s.id, sel.qty - 1)}
                                    disabled={sel.qty <= 1}
                                  >
                                    -
                                  </button>
                                  <span className="w-5 text-center text-[12px] font-bold">
                                    {sel.qty}
                                  </span>
                                  <button
                                    type="button"
                                    className="w-6 h-6 bg-white rounded font-bold text-[12px]"
                                    onClick={() => updateServiceQty(s.id, sel.qty + 1)}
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

                    {/* Linked Products (auto-scaled, editable qty) */}
                    {linkedProductsList.length > 0 && (
                      <div>
                        <label className={MODAL_LABEL_CLS}>
                          Produk Terkait Layanan (Bisa Atur Qty / Hapus)
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                          {linkedProductsList.map((p) => renderProductRow(p, true))}
                        </div>
                      </div>
                    )}

                    {/* Optional Retail Products */}
                    {optionalProductsList.length > 0 && (
                      <div>
                        <label className={MODAL_LABEL_CLS}>
                          Tambah Produk Skincare Opsional
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                          {optionalProductsList.map((p) => renderProductRow(p, false))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right: Voucher + Notes + Summary (identical to CombinedCheckoutModal) */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="p-3.5 rounded-xl bg-white border border-outline-variant/50 space-y-2.5">
                      <label className={MODAL_LABEL_CLS}>Voucher & Potongan (Bisa Digabung)</label>

                      {/* Nominal Multiple of Rp5.000 */}
                      <div className="p-2.5 rounded-lg bg-surface-container-low/50 border border-outline-variant/30 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-on-surface">
                            Kelipatan Rp5.000
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDiscountNominalQty((prev) => Math.max(0, prev - 1))}
                              disabled={discountNominalQty <= 0}
                              className="w-7 h-7 rounded bg-white border border-outline-variant/50 font-bold disabled:opacity-40"
                            >
                              -
                            </button>
                            <span className="w-6 text-center text-[13px] font-bold">
                              {discountNominalQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDiscountNominalQty((prev) => prev + 1)}
                              className="w-7 h-7 rounded bg-white border border-outline-variant/50 font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[1, 2, 5, 10].map((mult) => (
                            <button
                              key={mult}
                              type="button"
                              onClick={() => setDiscountNominalQty((prev) => prev + mult)}
                              className="px-2 py-0.5 text-[10.5px] font-semibold rounded bg-white border border-outline-variant/50 hover:border-primary hover:text-primary"
                            >
                              +Rp{mult * 5}rb
                            </button>
                          ))}
                          {discountNominalQty > 0 && (
                            <button
                              type="button"
                              onClick={() => setDiscountNominalQty(0)}
                              className="px-2 py-0.5 text-[10.5px] font-semibold rounded bg-red-50 text-red-600 border border-red-200"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        {discountCalc.discountNominal > 0 && (
                          <p className="text-[11px] font-bold text-green-700 text-right">
                            -{formatCurrency(discountCalc.discountNominal)}
                          </p>
                        )}
                      </div>

                      {/* Percentage Voucher */}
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
                              step={1}
                              value={discountPercent}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setDiscountPercent(
                                  Number.isFinite(val) ? Math.min(100, Math.max(0, val)) : 0
                                );
                              }}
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
                              onClick={() => setDiscountPercent(pct)}
                              className={`px-2 py-0.5 text-[10.5px] font-semibold rounded border ${
                                discountPercent === pct
                                  ? 'bg-primary text-white border-primary'
                                  : 'bg-white border-outline-variant/50 hover:border-primary'
                              }`}
                            >
                              {pct === 0 ? '0%' : `${pct}%`}
                            </button>
                          ))}
                        </div>
                        {discountCalc.discountPercentAmount > 0 && (
                          <p className="text-[11px] font-bold text-green-700 text-right">
                            -{formatCurrency(discountCalc.discountPercentAmount)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className={MODAL_LABEL_CLS}>
                        Catatan Transaksi (Opsional)
                      </label>
                      <input
                        type="text"
                        value={txNotes}
                        onChange={(e) => setTxNotes(e.target.value)}
                        placeholder="Contoh: Request ruang tenang, kode voucher promo (opsional)"
                        className={MODAL_INPUT_CLS}
                      />
                    </div>

                    <div className="p-3.5 rounded-xl bg-primary-container/25 border border-primary/35 space-y-1.5 text-[12.5px]">
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Subtotal</span>
                        <span className="font-semibold">{formatCurrency(discountCalc.subtotal)}</span>
                      </div>
                      {discountCalc.discountPercentAmount > 0 && (
                        <div className="flex justify-between text-green-700">
                          <span>Voucher Diskon ({discountCalc.discountPercent}%)</span>
                          <span className="font-semibold">
                            -{formatCurrency(discountCalc.discountPercentAmount)}
                          </span>
                        </div>
                      )}
                      {discountCalc.discountNominal > 0 && (
                        <div className="flex justify-between text-green-700">
                          <span>Potongan Nominal</span>
                          <span className="font-semibold">
                            -{formatCurrency(discountCalc.discountNominal)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center pt-1.5 border-t border-dashed border-primary/40">
                        <span className="font-bold text-on-surface">TOTAL</span>
                        <span className="font-headline-sm text-[20px] font-bold text-primary">
                          {formatCurrency(discountCalc.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                  <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                      Ringkasan Tagihan
                    </p>
                    <div className="flex justify-between text-[13px]">
                      <span>{processingTx?.patient?.name || 'Umum'}</span>
                      <span className="font-semibold">{formatCurrency(discountCalc.subtotal)}</span>
                    </div>
                    {discountCalc.discountAmount > 0 && (
                      <div className="flex justify-between text-[12.5px] text-green-700 pt-1 border-t border-outline-variant/30">
                        <span>Total Diskon / Voucher</span>
                        <span>-{formatCurrency(discountCalc.discountAmount)}</span>
                      </div>
                    )}
                    {txNotes && (
                      <p className="text-[11px] text-on-surface-variant pt-1">
                        Catatan: <span className="italic">{txNotes}</span>
                      </p>
                    )}
                    <div className="flex justify-between items-center pt-2 border-t border-dashed border-outline-variant/50">
                      <span className="font-bold text-on-surface">TOTAL BAYAR</span>
                      <span className="font-headline-md text-[22px] font-bold text-primary">
                        {formatCurrency(discountCalc.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <label className={MODAL_LABEL_CLS}>Pilih Metode Pembayaran</label>
                    {(['QRIS', 'TRANSFER', 'CASH'] as PaymentMethod[]).map((method) => (
                      <label
                        key={method}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                          selectedMethod === method
                            ? 'border-primary bg-primary-container/15 shadow-sm'
                            : 'bg-white border-outline-variant/50 hover:border-primary/40'
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={method}
                          checked={selectedMethod === method}
                          onChange={(e) => setSelectedMethod(e.target.value as PaymentMethod)}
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
      })()}
      </div>
    </div>
  );
}
