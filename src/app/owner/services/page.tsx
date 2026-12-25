'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/utils';
import { AppModal } from '@/components/ui/AppModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AppSelect } from '@/components/ui/AppSelect';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftBanner } from '@/components/ui/DraftBanner';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import { getServices, createService, updateService, deleteService } from '@/actions/service';
import { getProducts } from '@/actions/product';
import type { DiscountType } from '@/generated/prisma/client';

export default function OwnerServicesPage() {
  const [services, setServices] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [products, setProducts] = useState<any[]>([]);

  // CRUD State
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [serviceDraftRestored, setServiceDraftRestored] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formData, setFormData] = useState<{
    name: string;
    description: string;
    price: string;
    promoActive: boolean;
    promoType: 'PERCENTAGE' | 'FIXED';
    promoValue: string;
    linkedProductIds: string[];
    doctorFeeType: 'PERCENTAGE' | 'FIXED';
    doctorFeeValue: string;
    therapistFeeType: 'PERCENTAGE' | 'FIXED';
    therapistFeeValue: string;
  }>({
    name: '',
    description: '',
    price: '',
    promoActive: false,
    promoType: 'PERCENTAGE',
    promoValue: '',
    linkedProductIds: [],
    doctorFeeType: 'FIXED',
    doctorFeeValue: '',
    therapistFeeType: 'FIXED',
    therapistFeeValue: '',
  });

  useEffect(() => {
    loadData();
  }, [search]);

  async function loadData() {
    try {
      setIsLoading(true);
      const [servicesData, productsData] = await Promise.all([
        getServices(search),
        getProducts()
      ]);
      setServices(servicesData);
      setProducts(productsData);
      if (servicesData.length > 0 && !selectedId && !search) {
        setSelectedId(servicesData[0].id);
      }
    } catch (error) {
      toast.error('Gagal memuat layanan');
    } finally {
      setIsLoading(false);
    }
  }

  const selected = services.find(s => s.id === selectedId);

  const calculateFinalPrice = (service: any) => {
    const promo = service.promotions?.[0];
    if (!promo?.isActive) return Number(service.basePrice);
    const base = Number(service.basePrice);
    const discount = Number(promo.discountValue);
    if (promo.discountType === 'PERCENTAGE') {
      return base - (base * (discount / 100));
    }
    return Math.max(0, base - discount);
  };

  const EMPTY_SERVICE_FORM = {
    name: '',
    description: '',
    price: '',
    promoActive: false,
    promoType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    promoValue: '',
    linkedProductIds: [] as string[],
    doctorFeeType: 'FIXED' as 'PERCENTAGE' | 'FIXED',
    doctorFeeValue: '',
    therapistFeeType: 'FIXED' as 'PERCENTAGE' | 'FIXED',
    therapistFeeValue: '',
  };

  useEffect(() => {
    if (showModal) {
      saveDraft(editingId ? `service:edit:${editingId}` : 'service:create', formData);
    }
  }, [showModal, editingId, formData]);

  const openAddModal = () => {
    setEditingId(null);
    const saved = loadDraft<typeof formData>('service:create');
    if (saved && (saved.name || saved.price)) {
      setFormData(saved);
      setServiceDraftRestored(true);
    } else {
      setFormData(EMPTY_SERVICE_FORM);
      setServiceDraftRestored(false);
    }
    setShowModal(true);
  };

  const openEditModal = (service: any) => {
    setEditingId(service.id);
    const saved = loadDraft<typeof formData>(`service:edit:${service.id}`);
    if (saved && saved.name) {
      setFormData(saved);
      setServiceDraftRestored(true);
      setShowModal(true);
      return;
    }
    setServiceDraftRestored(false);
    const promo = service.promotions?.[0];
    setFormData({
      name: service.name,
      description: service.description || '',
      price: service.basePrice.toString(),
      promoActive: promo?.isActive ?? false,
      promoType: (promo?.discountType as 'PERCENTAGE' | 'FIXED') ?? 'PERCENTAGE',
      promoValue: (promo?.discountValue ?? '').toString(),
      linkedProductIds: service.linkedProducts?.map((lp: any) => lp.productId) || [],
      doctorFeeType: (service.doctorFeeType as 'PERCENTAGE' | 'FIXED') ?? 'FIXED',
      doctorFeeValue: (service.doctorFeeValue ?? '').toString(),
      therapistFeeType: (service.therapistFeeType as 'PERCENTAGE' | 'FIXED') ?? 'FIXED',
      therapistFeeValue: (service.therapistFeeValue ?? '').toString(),
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim() || !formData.price || Number(formData.price) <= 0) {
      toast.error('Nama layanan dan harga dasar (lebih dari 0) wajib diisi.');
      return;
    }
    if (formData.doctorFeeType === 'PERCENTAGE' && Number(formData.doctorFeeValue || 0) > 100) {
      toast.error('Fee dokter persentase maksimal 100%.');
      return;
    }
    if (formData.therapistFeeType === 'PERCENTAGE' && Number(formData.therapistFeeValue || 0) > 100) {
      toast.error('Fee terapis persentase maksimal 100%.');
      return;
    }
    if (formData.promoActive && formData.promoType === 'PERCENTAGE' && Number(formData.promoValue || 0) > 100) {
      toast.error('Diskon promo persentase maksimal 100%.');
      return;
    }

    try {
      if (editingId) {
        await updateService(editingId, {
          name: formData.name.trim(),
          description: formData.description.trim(),
          basePrice: Number(formData.price),
          promoActive: formData.promoActive,
          promoType: formData.promoType,
          promoValue: Number(formData.promoValue || 0),
          linkedProductIds: formData.linkedProductIds,
          doctorFeeType: formData.doctorFeeType,
          doctorFeeValue: Number(formData.doctorFeeValue || 0),
          therapistFeeType: formData.therapistFeeType,
          therapistFeeValue: Number(formData.therapistFeeValue || 0),
        });
        toast.success('Layanan diperbarui');
      } else {
        const newService = await createService({
          name: formData.name.trim(),
          description: formData.description.trim(),
          basePrice: Number(formData.price),
          promoActive: formData.promoActive,
          promoType: formData.promoType,
          promoValue: Number(formData.promoValue || 0),
          linkedProductIds: formData.linkedProductIds,
          doctorFeeType: formData.doctorFeeType,
          doctorFeeValue: Number(formData.doctorFeeValue || 0),
          therapistFeeType: formData.therapistFeeType,
          therapistFeeValue: Number(formData.therapistFeeValue || 0),
        });
        setSelectedId(newService.id);
        toast.success('Layanan baru berhasil ditambahkan!');
      }
      clearDraft(editingId ? `service:edit:${editingId}` : 'service:create');
      setServiceDraftRestored(false);
      setShowModal(false);
      await loadData();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan layanan. Silakan coba lagi.'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteService(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      toast.success('Layanan berhasil dihapus.');
      setDeleteTarget(null);
      await loadData();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menghapus layanan.'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex flex-col lg:h-screen lg:overflow-hidden w-full">
      <PageHeader
        icon="account_tree"
        title="Manajemen Layanan"
        subtitle="Kelola katalog layanan, promo khusus, fee staf, dan pemetaan inventaris."
        actions={
          <>
            <div className="relative">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
              <input
                type="text"
                placeholder="Cari layanan..."
                className="pl-9 pr-3 py-1.5 bg-surface-container-low border border-outline-variant/60 rounded-xl text-[13px] w-56 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button
              className="bg-primary text-white px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:opacity-95 shadow-sm active:scale-95 transition-all"
              onClick={openAddModal}
            >
              <span className="material-symbols-outlined text-[17px]">add_box</span>
              Tambah Layanan
            </button>
          </>
        }
      />

      <div className="flex-1 min-h-0 p-5 md:p-6 grid grid-cols-12 gap-5 items-stretch overflow-hidden">
        {/* Left: Service List */}
        <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
          <div className="bento-card rounded-2xl p-4 space-y-3 flex-1 min-h-0 flex flex-col overflow-y-auto">
            {isLoading && services.length === 0 ? (
              <div className="p-8 text-center text-on-surface-variant">Memuat layanan...</div>
            ) : services.map(s => {
              const isSelected = selectedId === s.id;
              const finalPrice = calculateFinalPrice(s);
              const promo = s.promotions?.[0];
              const hasPromo = promo?.isActive;

              return (
                <div
                  key={s.id}
                  className={`p-5 rounded-2xl cursor-pointer transition-all ${isSelected ? 'bg-primary-container/25 border-l-4 border-primary shadow-sm' : 'bg-white border border-outline-variant/20 hover:shadow-md'}`}
                  onClick={() => setSelectedId(s.id)}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-body-md font-bold text-on-surface">{s.name}</h4>
                      <p className="text-[11px] font-mono text-on-surface-variant mt-0.5 line-clamp-1">{s.description || s.id}</p>
                    </div>
                    <div className="flex flex-col items-end shrink-0 ml-2">
                      {hasPromo ? (
                        <>
                          <span className="text-[11px] text-on-surface-variant line-through">{formatCurrency(Number(s.basePrice))}</span>
                          <span className="text-[14px] font-bold text-green-600">{formatCurrency(finalPrice)}</span>
                        </>
                      ) : (
                        <span className="text-[14px] font-bold text-primary">{formatCurrency(Number(s.basePrice))}</span>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-outline-variant/20 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant">link</span>
                      <span className="text-[11px] font-bold text-primary bg-primary-container/30 px-2 py-0.5 rounded-full">{s.linkedProducts?.length || 0} produk terhubung</span>
                    </div>
                    {hasPromo && (
                      <span className="text-[10px] bg-red-100 text-red-600 font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                        <span className="material-symbols-outlined text-[12px]">local_offer</span>
                        {promo.discountType === 'PERCENTAGE' ? `${promo.discountValue}% OFF` : `Promo`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {!isLoading && services.length === 0 && (
              <EmptyStateCard
                icon="spa"
                title={search ? 'Layanan Tidak Ditemukan' : 'Belum Ada Layanan'}
                description={
                  search
                    ? `Tidak ada layanan yang cocok dengan "${search}".`
                    : 'Tambahkan layanan klinik pertama Anda untuk mengatur harga, fee, dan promo.'
                }
              />
            )}
          </div>
        </div>

        {/* Right: Detail Panel */}
        <div className="col-span-12 lg:col-span-7 flex flex-col">
          {selected ? (
            <div className="glass-card ambient-shadow rounded-2xl overflow-hidden flex-1 flex flex-col">
              <div className="bg-primary/5 p-6 border-b border-outline-variant/30 flex justify-between items-start">
                <div>
                  <h3 className="font-headline-md text-headline-md font-bold text-primary mb-1">{selected.name}</h3>
                  <p className="font-body-sm font-mono text-on-surface-variant flex items-center gap-2">
                    ID: {selected.id}
                  </p>
                </div>
                <div className="text-right bg-white p-3 rounded-xl border border-outline-variant/20 shadow-sm">
                  {selected.promotions?.[0]?.isActive ? (
                    <>
                      <p className="text-[12px] text-on-surface-variant uppercase tracking-wider mb-0.5 font-bold">Harga Promo</p>
                      <p className="text-[20px] font-bold text-green-600 leading-none mb-1">{formatCurrency(calculateFinalPrice(selected))}</p>
                      <p className="text-[12px] text-on-surface-variant line-through">{formatCurrency(Number(selected.basePrice))}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-[12px] text-on-surface-variant uppercase tracking-wider mb-0.5 font-bold">Harga Normal</p>
                      <p className="text-[20px] font-bold text-primary leading-none">{formatCurrency(Number(selected.basePrice))}</p>
                    </>
                  )}
                </div>
              </div>

              <div className="p-6 space-y-5 flex-1 flex flex-col justify-between">
                <div className="bg-surface-container-lowest p-5 rounded-xl border border-outline-variant/20 flex-1 flex flex-col">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-primary-container flex items-center justify-center text-primary">
                      <span className="material-symbols-outlined">spa</span>
                    </div>
                    <div className="flex-1">
                      <p className="font-body-md font-bold text-on-surface">Produk & Obat Terhubung</p>
                      <p className="text-[11px] text-on-surface-variant">Otomatis terpotong dari stok saat layanan dilakukan</p>
                    </div>
                  </div>

                  <div className="border-t border-dashed border-outline-variant/30 pt-4 space-y-3">
                    {selected.linkedProducts?.length > 0 ? selected.linkedProducts.map((link: any, idx: number) => {
                      const prod = link.product;
                      const stockStatus = prod.stockStatus;
                      const stockColor = stockStatus === 'IN_STOCK' ? 'text-green-600 bg-green-100' :
                                         stockStatus === 'LOW_STOCK' ? 'text-orange-600 bg-orange-100' :
                                         stockStatus === 'OUT_OF_STOCK' ? 'text-red-600 bg-red-100' :
                                         'text-on-surface-variant bg-surface-container';
                      return (
                        <div key={idx} className="flex items-center gap-4 p-4 bg-white rounded-xl border border-outline-variant/20 shadow-sm">
                          <div className="w-8 h-8 rounded-lg bg-secondary-container flex items-center justify-center text-secondary">
                            <span className="material-symbols-outlined text-[18px]">inventory_2</span>
                          </div>
                          <div className="flex-1">
                            <p className="font-body-md font-bold text-on-surface">{prod.name}</p>
                            <p className="text-[11px] text-on-surface-variant">{link.description || 'Tidak ada deskripsi'}</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-center">
                              <span className="text-[10px] uppercase text-outline-variant tracking-wider block">Jml/Pakai</span>
                              <span className="font-bold text-on-surface text-[16px]">x{link.defaultQty}</span>
                            </div>
                            <div className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${stockColor}`}>
                              {prod.stock} tersisa
                            </div>
                          </div>
                        </div>
                      );
                    }) : (
                      <EmptyStateCard
                        compact
                        icon="inventory_2"
                        title="Belum Ada Produk Terhubung"
                        description="Klik Edit Layanan untuk memetakan bahan atau produk yang terpakai saat treatment."
                      />
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <button
                    className="flex-1 py-3 bg-primary-container text-primary rounded-xl font-label-md flex items-center justify-center gap-2 hover:bg-primary/20 transition-all shadow-sm"
                    onClick={() => openEditModal(selected)}
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                    Edit Layanan & Promo
                  </button>
                  <button
                    className="flex-1 py-3 bg-error-container text-error rounded-xl font-label-md flex items-center justify-center gap-2 hover:bg-error/20 transition-all shadow-sm"
                    onClick={() => setDeleteTarget({ id: selected.id, name: selected.name })}
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                    Hapus Layanan
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass-card ambient-shadow rounded-2xl flex-1 flex flex-col">
              <EmptyStateCard
                icon="account_tree"
                title="Pilih Layanan"
                description="Pilih layanan dari daftar di samping untuk melihat detail harga, promo, dan pemetaan produk."
              />
            </div>
          )}
        </div>
      </div>

      {/* Modal CRUD Layanan */}
      {showModal && (
        <AppModal
          title={editingId ? 'Edit Layanan' : 'Tambah Layanan Baru'}
          subtitle="Atur harga dasar, fee dokter/terapis, promo, dan produk terkait."
          icon="account_tree"
          maxWidth="5xl"
          onClose={() => setShowModal(false)}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => setShowModal(false)}
              >
                Batal
              </button>
              <button type="button" className={MODAL_BTN_PRIMARY_CLS} onClick={handleSave}>
                <span className="material-symbols-outlined text-[18px]">
                  {editingId ? 'save' : 'add_box'}
                </span>
                {editingId ? 'Simpan Perubahan' : 'Tambah Layanan'}
              </button>
            </>
          }
        >
          {serviceDraftRestored && (
            <DraftBanner
              onClear={() => {
                clearDraft(editingId ? `service:edit:${editingId}` : 'service:create');
                setServiceDraftRestored(false);
                if (!editingId) setFormData(EMPTY_SERVICE_FORM);
              }}
            />
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* LEFT: Identity, Price & Staff Fees */}
          <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={MODAL_LABEL_CLS}>Nama Layanan *</label>
            <input
              className={MODAL_INPUT_CLS}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Contoh: Facial Acne Treatment"
            />
          </div>

          <div>
            <label className={MODAL_LABEL_CLS}>Harga Dasar (Rp) *</label>
            <CurrencyInput
              value={formData.price}
              onChange={(raw) => setFormData({ ...formData, price: raw })}
              placeholder="150.000"
            />
          </div>
          </div>

          <div>
            <label className={MODAL_LABEL_CLS}>Deskripsi Layanan</label>
            <textarea
              className={`${MODAL_INPUT_CLS} custom-scrollbar`}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Contoh: Perawatan wajah khusus kulit berjerawat (opsional)"
              rows={2}
            />
          </div>

          {/* Fee Dokter & Terapis */}
          <div className="pt-4 border-t border-outline-variant/30 space-y-3">
            <h4 className="font-label-lg font-bold text-on-surface flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-primary">payments</span>
              Pengaturan Fee Karyawan
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-secondary-container/20 p-4 rounded-xl border border-secondary/20">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-on-surface uppercase">Fee Dokter</label>
              </div>
              <div>
                <label className={MODAL_LABEL_CLS}>Tipe</label>
                <AppSelect
                  value={formData.doctorFeeType}
                  onChange={(val) =>
                    setFormData({
                      ...formData,
                      doctorFeeType: val as 'PERCENTAGE' | 'FIXED',
                      doctorFeeValue: '',
                    })
                  }
                  options={[
                    { value: 'FIXED', label: 'Nominal (Rp)' },
                    { value: 'PERCENTAGE', label: 'Persentase (%)' },
                  ]}
                />
              </div>
              <div>
                <label className={MODAL_LABEL_CLS}>
                  {formData.doctorFeeType === 'PERCENTAGE' ? 'Nilai (%)' : 'Nominal (Rp)'}
                </label>
                {formData.doctorFeeType === 'FIXED' ? (
                  <CurrencyInput
                    value={formData.doctorFeeValue}
                    onChange={(raw) => setFormData({ ...formData, doctorFeeValue: raw })}
                    placeholder="50.000"
                  />
                ) : (
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className={MODAL_INPUT_CLS}
                    value={formData.doctorFeeValue}
                    onChange={(e) => setFormData({ ...formData, doctorFeeValue: e.target.value })}
                    placeholder="Contoh: 30"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-tertiary-container/20 p-4 rounded-xl border border-tertiary/20">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-on-surface uppercase">Fee Terapis</label>
              </div>
              <div>
                <label className={MODAL_LABEL_CLS}>Tipe</label>
                <AppSelect
                  value={formData.therapistFeeType}
                  onChange={(val) =>
                    setFormData({
                      ...formData,
                      therapistFeeType: val as 'PERCENTAGE' | 'FIXED',
                      therapistFeeValue: '',
                    })
                  }
                  options={[
                    { value: 'FIXED', label: 'Nominal (Rp)' },
                    { value: 'PERCENTAGE', label: 'Persentase (%)' },
                  ]}
                />
              </div>
              <div>
                <label className={MODAL_LABEL_CLS}>
                  {formData.therapistFeeType === 'PERCENTAGE' ? 'Nilai (%)' : 'Nominal (Rp)'}
                </label>
                {formData.therapistFeeType === 'FIXED' ? (
                  <CurrencyInput
                    value={formData.therapistFeeValue}
                    onChange={(raw) => setFormData({ ...formData, therapistFeeValue: raw })}
                    placeholder="25.000"
                  />
                ) : (
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className={MODAL_INPUT_CLS}
                    value={formData.therapistFeeValue}
                    onChange={(e) => setFormData({ ...formData, therapistFeeValue: e.target.value })}
                    placeholder="Contoh: 20"
                  />
                )}
              </div>
            </div>
          </div>
          </div>

          {/* RIGHT: Promo & Linked Products */}
          <div className="space-y-4">
          <div className="p-4 rounded-xl bg-surface-container-low/40 border border-outline-variant/30">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="font-label-lg font-bold text-on-surface flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-primary">local_offer</span>
                  Aktifkan Promo Khusus
                </h4>
                <p className="text-[11px] text-on-surface-variant">
                  Terapkan diskon spesial untuk layanan ini
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={formData.promoActive}
                  onChange={(e) => setFormData({ ...formData, promoActive: e.target.checked })}
                />
                <div className="w-11 h-6 bg-outline-variant/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>

            {formData.promoActive && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-primary/5 p-4 rounded-xl border border-primary/20">
                <div>
                  <label className={MODAL_LABEL_CLS}>Tipe Diskon</label>
                  <AppSelect
                    value={formData.promoType}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        promoType: val as 'PERCENTAGE' | 'FIXED',
                        promoValue: '',
                      })
                    }
                    options={[
                      { value: 'PERCENTAGE', label: 'Persentase (%)' },
                      { value: 'FIXED', label: 'Nominal (Rp)' },
                    ]}
                  />
                </div>
                <div>
                  <label className={MODAL_LABEL_CLS}>
                    {formData.promoType === 'PERCENTAGE' ? 'Nilai Diskon (%)' : 'Nominal Diskon (Rp)'}
                  </label>
                  {formData.promoType === 'FIXED' ? (
                    <CurrencyInput
                      value={formData.promoValue}
                      onChange={(raw) => setFormData({ ...formData, promoValue: raw })}
                      placeholder="50.000"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className={MODAL_INPUT_CLS}
                      value={formData.promoValue}
                      onChange={(e) => setFormData({ ...formData, promoValue: e.target.value })}
                      placeholder="Contoh: 20"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Produk & Obat Terhubung */}
          <div className="pt-4 border-t border-outline-variant/30">
            <div className="mb-3">
              <h4 className="font-label-lg font-bold text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-primary">inventory_2</span>
                Produk & Obat Terhubung
              </h4>
              <p className="text-[11px] text-on-surface-variant">
                Kuantitas otomatis menyesuaikan jumlah layanan saat pembayaran di kasir.
              </p>
            </div>

            <div className="max-h-64 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1 custom-scrollbar border border-outline-variant/30 rounded-xl p-2 bg-surface-container-lowest">
              {products.length === 0 ? (
                <p className="text-center text-[12px] text-on-surface-variant py-4">
                  Belum ada produk di database.
                </p>
              ) : (
                products.map((prod) => (
                  <label
                    key={prod.id}
                    className="flex items-center gap-3 p-3 bg-white hover:bg-primary-container/10 rounded-lg cursor-pointer border border-outline-variant/20 transition-all"
                  >
                    <input
                      type="checkbox"
                      className="w-4 h-4 text-primary bg-gray-100 border-gray-300 rounded focus:ring-primary focus:ring-2"
                      checked={formData.linkedProductIds.includes(prod.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setFormData((prev) => ({
                            ...prev,
                            linkedProductIds: [...prev.linkedProductIds, prod.id],
                          }));
                        } else {
                          setFormData((prev) => ({
                            ...prev,
                            linkedProductIds: prev.linkedProductIds.filter((id) => id !== prod.id),
                          }));
                        }
                      }}
                    />
                    <div className="flex-1">
                      <p className="font-body-sm font-bold text-on-surface leading-tight">
                        {prod.name}
                      </p>
                      <p className="text-[10px] text-on-surface-variant mt-0.5">
                        {prod.category} • Stok: {prod.stock}
                      </p>
                    </div>
                  </label>
                ))
              )}
            </div>
          </div>
          </div>
          </div>
        </AppModal>
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="Hapus Layanan?"
          description={
            <>
              Layanan <strong>{deleteTarget.name}</strong> beserta seluruh pemetaan produk terkaitnya
              akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
            </>
          }
          confirmLabel="Ya, Hapus"
          isLoading={isDeleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
