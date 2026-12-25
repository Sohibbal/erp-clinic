'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { getProducts, createProduct, updateProduct, restockProduct, getAllStockMovements } from '@/actions/product';
import { formatCurrency } from '@/lib/utils';
import { AppModal } from '@/components/ui/AppModal';
import { AppSelect } from '@/components/ui/AppSelect';
import { AppDatePicker } from '@/components/ui/AppDatePicker';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import {
  MODAL_BTN_PRIMARY_CLS,
  MODAL_BTN_SECONDARY_CLS,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from '@/components/ui/form-styles';
import { toFriendlyErrorMessage } from '@/lib/error-message';
import { PageHeader } from '@/components/layout/PageHeader';
import { DraftBanner } from '@/components/ui/DraftBanner';
import { clearDraft, loadDraft, saveDraft } from '@/lib/modal-draft';
import type { StockStatus } from '@/generated/prisma/client';

export function InventoryView({ role = 'apoteker' }: { role?: 'apoteker' | 'kasir' | 'owner' }) {
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockStatus | 'ALL'>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const EMPTY_PRODUCT = { name: '', category: 'Skincare', stock: '', price: '', expiryDate: '' };
  const [newProduct, setNewProduct] = useState(EMPTY_PRODUCT);
  const [prodDraftRestored, setProdDraftRestored] = useState(false);

  useEffect(() => {
    if (showModal) {
      saveDraft(editingProductId ? `product:edit:${editingProductId}` : 'product:create', newProduct);
    }
  }, [showModal, editingProductId, newProduct]);
  const [isLoading, setIsLoading] = useState(true);

  // Stock Movements State
  const [movements, setMovements] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'catalog' | 'activity'>('catalog');
  
  // Pagination State for Activity
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  
  const totalPages = Math.ceil(movements.length / perPage);
  const paginatedMovements = movements.slice((page - 1) * perPage, page * perPage);

  useEffect(() => {
    loadData(false);
    
    // Auto-refresh data every 3 seconds for real-time updates
    const intervalId = setInterval(() => {
      loadData(true);
    }, 3000);
    
    return () => clearInterval(intervalId);
  }, [role]);

  async function loadData(silent = false) {
    try {
      if (!silent) setIsLoading(true);
      const data = await getProducts();
      setProducts(data);
      if (role === 'owner') {
        const moves = await getAllStockMovements();
        setMovements(moves);
      }
    } catch (error) {
      if (!silent) toast.error('Gagal memuat produk');
    } finally {
      if (!silent) setIsLoading(false);
    }
  }

  const filtered = products
    .filter(p => p.name.toLowerCase().includes(search.toLowerCase()))
    .filter(p => statusFilter === 'ALL' || p.stockStatus === statusFilter);

  const statusFilters: (StockStatus | 'ALL')[] = ['ALL', 'IN_STOCK', 'LOW_STOCK', 'EXPIRING', 'OUT_OF_STOCK'];

  const getStatusBadge = (status: StockStatus) => {
    const map: Record<StockStatus, { bg: string; text: string }> = {
      'IN_STOCK': { bg: 'bg-primary-container', text: 'text-on-primary-container' },
      'LOW_STOCK': { bg: 'bg-error-container', text: 'text-on-error-container' },
      'EXPIRING': { bg: 'bg-secondary-container', text: 'text-on-secondary-container' },
      'OUT_OF_STOCK': { bg: 'bg-error', text: 'text-white' },
    };
    return map[status] || { bg: 'bg-gray-100', text: 'text-gray-700' };
  };

  const getDotColor = (status: StockStatus) => {
    const map: Record<StockStatus, string> = {
      'IN_STOCK': 'bg-primary', 'LOW_STOCK': 'bg-error', 'EXPIRING': 'bg-secondary', 'OUT_OF_STOCK': 'bg-error',
    };
    return map[status] || 'bg-gray-400';
  };

  const handleSaveProduct = async () => {
    if (!newProduct.name.trim()) {
      toast.error('Nama produk wajib diisi.');
      return;
    }
    const stockVal = Number(newProduct.stock || 0);
    const priceVal = Number(newProduct.price || 0);
    if (!Number.isFinite(stockVal) || stockVal < 0) {
      toast.error('Stok tidak boleh bernilai negatif.');
      return;
    }
    if (!Number.isFinite(priceVal) || priceVal < 0) {
      toast.error('Harga produk tidak valid.');
      return;
    }

    try {
      if (editingProductId) {
        await updateProduct(editingProductId, {
          name: newProduct.name.trim(),
          category: newProduct.category,
          stock: Math.round(stockVal),
          price: Math.round(priceVal),
          expiryDate: newProduct.expiryDate || undefined,
        });
        toast.success(`Produk "${newProduct.name}" berhasil diperbarui!`);
      } else {
        await createProduct({
          name: newProduct.name.trim(),
          category: newProduct.category,
          stock: Math.round(stockVal),
          price: Math.round(priceVal),
          expiryDate: newProduct.expiryDate || undefined,
        });
        toast.success(`Produk "${newProduct.name}" berhasil ditambahkan!`);
      }
      clearDraft(editingProductId ? `product:edit:${editingProductId}` : 'product:create');
      setProdDraftRestored(false);
      setShowModal(false);
      setNewProduct(EMPTY_PRODUCT);
      setEditingProductId(null);
      await loadData();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menyimpan produk. Silakan coba lagi.'));
    }
  };

  const handleRestock = async (id: string) => {
    try {
      await restockProduct(id, 10);
      toast.success('Stok produk berhasil ditambah (+10 unit)!');
      await loadData();
    } catch (error) {
      toast.error(toFriendlyErrorMessage(error, 'Gagal menambah stok produk.'));
    }
  };

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Memuat inventaris...</div>;
  }

  return (
    <div className="flex flex-col min-h-screen w-full">
      <PageHeader
        icon="inventory_2"
        title="Stok Barang"
        subtitle="Kelola stok barang klinik, harga, dan katalog produk."
        actions={
          <>
            <div className="relative">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
              <input
                type="text"
                placeholder="Cari produk..."
                className="pl-9 pr-3 py-1.5 bg-surface-container-low border border-outline-variant/60 rounded-xl text-[13px] w-56 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {role === 'apoteker' && (
              <button
                className="bg-primary text-white px-3.5 py-2 rounded-xl font-label-md text-[12.5px] flex items-center gap-1.5 hover:opacity-95 transition-all shadow-sm active:scale-95"
                onClick={() => {
                  setEditingProductId(null);
                  const saved = loadDraft<typeof EMPTY_PRODUCT>('product:create');
                  if (saved && (saved.name || saved.price || saved.stock)) {
                    setNewProduct(saved);
                    setProdDraftRestored(true);
                  } else {
                    setNewProduct(EMPTY_PRODUCT);
                    setProdDraftRestored(false);
                  }
                  setShowModal(true);
                }}
              >
                <span className="material-symbols-outlined text-[17px]">add</span>
                Tambah Produk
              </button>
            )}
          </>
        }
      />

      <div className="p-5 md:p-6 space-y-5 w-full flex-1 flex flex-col">

      {role === 'owner' && (
        <div className="flex border-b border-outline-variant/30 mt-4">
          <button 
            className={`px-6 py-3 font-label-md transition-all border-b-2 ${activeTab === 'catalog' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:bg-surface-container-low'}`}
            onClick={() => setActiveTab('catalog')}
          >
            Katalog Produk
          </button>
          <button 
            className={`px-6 py-3 font-label-md transition-all border-b-2 ${activeTab === 'activity' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:bg-surface-container-low'}`}
            onClick={() => setActiveTab('activity')}
          >
            Aktivitas Stok
          </button>
        </div>
      )}

      {activeTab === 'catalog' && (
        <>
          {/* Status Filter Tabs */}
      <div className="flex gap-2 flex-wrap">
        {statusFilters.map(f => (
          <button key={f} className={`px-4 py-2 rounded-full font-label-md text-label-md transition-all ${statusFilter === f ? 'bg-primary text-white shadow-md' : 'bg-surface-container-low border border-outline-variant/30 text-on-surface-variant hover:bg-surface-container-high'}`} onClick={() => setStatusFilter(f)}>{f === 'ALL' ? 'Semua' : f === 'IN_STOCK' ? 'Tersedia' : f === 'LOW_STOCK' ? 'Stok Menipis' : f === 'EXPIRING' ? 'Akan Kedaluwarsa' : 'Habis'}</button>
        ))}
      </div>

      {/* Product Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
        {filtered.map(p => {
          const badge = getStatusBadge(p.stockStatus);
          const dot = getDotColor(p.stockStatus);
          return (
            <div key={p.id} className={`glass-card ambient-shadow p-5 rounded-2xl flex flex-col gap-4 border transition-all group ${p.stockStatus === 'OUT_OF_STOCK' ? 'border-error/30 bg-surface-container-lowest opacity-80 hover:opacity-100' : 'border-outline-variant/40 hover:border-primary/40 bg-white/60'}`}>
              <div className="flex justify-between items-start">
                <div className="w-14 h-14 rounded-xl bg-surface-container-highest flex items-center justify-center text-primary group-hover:scale-110 transition-transform duration-300">
                  <span className="material-symbols-outlined text-[28px]">{p.icon || 'medication'}</span>
                </div>
                <span className={`${badge.bg} ${badge.text} text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-wider`}>{p.stockStatus === 'IN_STOCK' ? 'Tersedia' : p.stockStatus === 'LOW_STOCK' ? 'Stok Menipis' : p.stockStatus === 'EXPIRING' ? 'Akan Kedaluwarsa' : 'Habis'}</span>
              </div>
              <div>
                <h4 className="font-headline-sm text-[18px] text-on-surface font-bold leading-tight mb-1">{p.name}</h4>
                <p className="font-body-sm text-on-surface-variant flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${dot}`}></span>
                  {p.stock} Unit Tersisa • {p.category}
                </p>
              </div>
              <div className="pt-4 border-t border-outline-variant/30 flex justify-between items-center mt-auto">
                <div>
                  <p className="text-[10px] text-on-surface-variant uppercase tracking-wider">Harga per unit</p>
                  <span className="font-label-md text-primary font-bold text-[14px]">{formatCurrency(Number(p.price || 0))}</span>
                </div>
                <div className="flex gap-1">
                  {role === 'apoteker' && (
                    <button className="p-2 hover:bg-primary-container/30 rounded-lg text-primary transition-all" title="Edit Produk" onClick={() => {
                      setEditingProductId(p.id);
                      setNewProduct({ 
                        name: p.name, 
                        category: p.category, 
                        stock: p.stock.toString(), 
                        price: Number(p.price || 0).toString(),
                        expiryDate: p.expiryDate ? new Date(p.expiryDate).toISOString().split('T')[0] : ''
                      });
                      setShowModal(true);
                    }}>
                      <span className="material-symbols-outlined text-[20px]">edit</span>
                    </button>
                  )}
                  {role === 'apoteker' && (
                    <button className="p-2 hover:bg-primary-container/30 rounded-lg text-primary transition-all" title="Tambah Stok" onClick={() => handleRestock(p.id)}>
                      <span className="material-symbols-outlined text-[20px]">add_shopping_cart</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="col-span-full text-center py-12 text-on-surface-variant">
            <span className="material-symbols-outlined text-[48px] text-outline-variant/40">search_off</span>
            <p className="mt-2">Produk tidak ditemukan.</p>
          </div>
        )}
        </div>
        </>
      )}

      {activeTab === 'activity' && role === 'owner' && (
        <div className="glass-card ambient-shadow rounded-2xl overflow-hidden mt-4">
          <table className="w-full text-left">
            <thead className="bg-primary-container/10 border-b border-outline-variant/30">
              <tr>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Tanggal</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Nama Produk</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Status</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">Kuantitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20">
              {paginatedMovements.map((move: any) => {
                const isDeduction = move.stockAfter < move.stockBefore;
                const time = new Date(move.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                
                return (
                  <tr key={move.id} className="hover:bg-primary-container/5 transition-colors">
                    <td className="px-6 py-4 font-body-sm text-on-surface-variant">{time}</td>
                    <td className="px-6 py-4 font-body-md font-bold text-on-surface">{move.product?.name || 'Produk Dihapus'}</td>
                    <td className="px-6 py-4">
                      {isDeduction ? (
                        <div>
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border bg-orange-100 text-orange-700 border-orange-200">
                            KURANG
                          </span>
                          <div className="text-[11px] text-on-surface-variant mt-1.5 font-mono">
                            {move.referenceNote || '-'}
                          </div>
                        </div>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border bg-green-100 text-green-700 border-green-200">
                          TAMBAH
                        </span>
                      )}
                    </td>
                    <td className={`px-6 py-4 text-right font-headline-sm font-bold ${isDeduction ? 'text-orange-600' : 'text-green-600'}`}>
                      {isDeduction ? '-' : '+'}{move.quantity}
                    </td>
                  </tr>
                );
              })}
              {movements.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-on-surface-variant">Belum ada aktivitas stok yang tercatat.</td>
                </tr>
              )}
            </tbody>
          </table>
          
          {/* Pagination Controls */}
          {movements.length > 0 && (
            <div className="p-4 border-t border-outline-variant/30 flex items-center justify-between bg-white/50">
              <div className="flex items-center gap-3">
                <span className="text-body-sm text-on-surface-variant">Tampilkan</span>
                <select 
                  className="bg-surface-container border border-outline-variant/60 rounded-lg px-2 py-1 text-body-sm focus:ring-2 focus:ring-primary/20 outline-none"
                  value={perPage}
                  onChange={e => { setPerPage(Number(e.target.value)); setPage(1); }}
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                </select>
                <span className="text-body-sm text-on-surface-variant">data</span>
              </div>
              
              <div className="flex items-center gap-4">
                <span className="text-body-sm text-on-surface-variant">
                  Menampilkan {(page - 1) * perPage + 1} - {Math.min(page * perPage, movements.length)} dari {movements.length}
                </span>
                <div className="flex items-center gap-1">
                  <button 
                    className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30" 
                    onClick={() => setPage(prev => Math.max(prev - 1, 1))}
                    disabled={page === 1}
                  >
                    <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                  </button>
                  <button 
                    className="p-1.5 rounded-lg hover:bg-surface-container-high transition-colors disabled:opacity-30" 
                    onClick={() => setPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={page === totalPages}
                  >
                    <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <AppModal
          title={editingProductId ? 'Edit Produk' : 'Tambah Produk Baru'}
          subtitle="Lengkapi informasi produk, harga, dan stok inventori."
          icon="inventory_2"
          maxWidth="3xl"
          onClose={() => {
            setShowModal(false);
            setEditingProductId(null);
          }}
          footer={
            <>
              <button
                type="button"
                className={MODAL_BTN_SECONDARY_CLS}
                onClick={() => {
                  setShowModal(false);
                  setEditingProductId(null);
                }}
              >
                Batal
              </button>
              <button type="button" className={MODAL_BTN_PRIMARY_CLS} onClick={handleSaveProduct}>
                <span className="material-symbols-outlined text-[18px]">
                  {editingProductId ? 'save' : 'add'}
                </span>
                {editingProductId ? 'Simpan Perubahan' : 'Tambah Produk'}
              </button>
            </>
          }
        >
          {prodDraftRestored && (
            <DraftBanner
              onClear={() => {
                clearDraft(editingProductId ? `product:edit:${editingProductId}` : 'product:create');
                setProdDraftRestored(false);
                if (!editingProductId) setNewProduct(EMPTY_PRODUCT);
              }}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={MODAL_LABEL_CLS}>Nama Produk *</label>
              <input
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: Serum Vitamin C"
                value={newProduct.name}
                onChange={(e) => setNewProduct((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Kategori *</label>
              <AppSelect
                value={newProduct.category}
                onChange={(val) => setNewProduct((prev) => ({ ...prev, category: val }))}
                options={[
                  { value: 'Skincare', label: 'Skincare' },
                  { value: 'Injectables', label: 'Injectables' },
                  { value: 'Treatments', label: 'Treatments' },
                  { value: 'Clinical', label: 'Clinical' },
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={MODAL_LABEL_CLS}>{editingProductId ? 'Stok Saat Ini' : 'Stok Awal'}</label>
              <input
                type="number"
                min={0}
                className={MODAL_INPUT_CLS}
                placeholder="Contoh: 10"
                value={newProduct.stock}
                onChange={(e) => setNewProduct((prev) => ({ ...prev, stock: e.target.value }))}
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Harga Jual (Rp)</label>
              <CurrencyInput
                value={newProduct.price}
                onChange={(raw) => setNewProduct((prev) => ({ ...prev, price: raw }))}
                placeholder="Contoh: 150.000"
              />
            </div>
            <div>
              <label className={MODAL_LABEL_CLS}>Tanggal Kedaluwarsa</label>
              <AppDatePicker
                value={newProduct.expiryDate}
                onChange={(val) => setNewProduct((prev) => ({ ...prev, expiryDate: val }))}
                placeholder="Pilih tanggal kedaluwarsa"
                minYear={2024}
                maxYear={new Date().getFullYear() + 10}
              />
            </div>
          </div>
        </AppModal>
      )}
      </div>
    </div>
  );
}
