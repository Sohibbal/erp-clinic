'use client';

import { notFound } from 'next/navigation';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { getTransactionById } from '@/actions/transaction';
import { formatCurrency } from '@/lib/utils';
import { formatDiscountParts } from '@/lib/discount';
import { resolveTransactionHandlers } from '@/lib/transaction-utils';
import { toast } from 'sonner';

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const [transaction, setTransaction] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function fetchInvoice() {
      try {
        const data = await getTransactionById(resolvedParams.id);
        if (!data) {
          toast.error('Invoice tidak ditemukan');
        }
        setTransaction(data);
      } catch (error) {
        toast.error('Gagal memuat invoice');
      } finally {
        setIsLoading(false);
      }
    }
    fetchInvoice();
  }, [resolvedParams.id]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Memuat invoice...</div>;
  }

  if (!transaction) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <p>Invoice tidak ditemukan.</p>
        <Link href="/kasir/billing" className="text-primary underline">Kembali</Link>
      </div>
    );
  }

  const currentDate = new Date().toLocaleDateString('id-ID', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const txDate = new Date(transaction.createdAt).toLocaleDateString('id-ID', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
  const txTime = new Date(transaction.createdAt).toLocaleTimeString('id-ID', {
    hour: '2-digit', minute: '2-digit'
  });

  const handlePrint = () => {
    window.print();
  };

  const billingGroup =
    transaction.billingGroup && transaction.billingGroup.transactions?.length > 1
      ? transaction.billingGroup
      : null;

  const { doctorName, therapistName } = resolveTransactionHandlers(transaction);
  const handlers = [];
  if (doctorName) handlers.push(`${doctorName.replace(/^Dr\.\s*/i, '')}`);
  if (therapistName) handlers.push(therapistName);
  const handledBy = handlers.length > 0 ? handlers.join(' & ') : '-';
  const discountParts = formatDiscountParts(billingGroup || transaction);

  const renderReceipt = () => (
    <div className="w-full max-w-[600px] mx-auto p-4 print:p-0 print:max-w-none print:w-full space-y-1.5 font-mono text-[12px] print:text-[10px]">
      {/* Header */}
      <div className="text-center border-b-2 border-dashed border-outline-variant/50 pb-1.5">
        <div className="mb-1">
          <h1 className="text-[20px] font-black tracking-[0.2em] leading-tight">SUNRISE</h1>
          <h2 className="text-[11px] font-bold tracking-widest mt-0.5">HEALTHY SKIN & ANTI AGING</h2>
        </div>
        <p className="text-[9px] text-on-surface-variant mt-1.5">
          Jl. Sei Rumbai, Kota Lama, Kunto Darussalam, Rokan Hulu, Riau • Telp: 082362187886
        </p>
      </div>

      {/* Invoice Info */}
      <div className="flex justify-between text-[11px] pb-1.5 border-b-2 border-dashed border-outline-variant/50">
        <div>
          <p className="text-on-surface-variant">{billingGroup ? 'No. Faktur Gabungan' : 'No. Faktur'}</p>
          <p className="font-bold">{billingGroup ? billingGroup.groupCode : transaction.invoiceId}</p>
          <p className="text-on-surface-variant mt-1.5">Waktu Transaksi</p>
          <p className="font-bold">{txDate} • {txTime}</p>
        </div>
        <div className="text-right">
          <p className="text-on-surface-variant">{billingGroup ? 'Pasien (1 Bill Gabungan)' : 'Nama Pasien'}</p>
          <p className="font-bold">
            {billingGroup
              ? billingGroup.transactions
                  .map((gt: any) => gt.patient?.name || 'Umum')
                  .join(' & ')
              : transaction.patient?.name || 'Retail / Non-Pasien'}
          </p>
          <p className="text-on-surface-variant mt-1.5">Metode Pembayaran</p>
          <p className="font-bold uppercase">
            {(billingGroup ? billingGroup.paymentMethod : transaction.paymentMethod) || '-'}
          </p>
          {!billingGroup && handledBy !== '-' && (
            <>
              <p className="text-on-surface-variant mt-1.5">Ditangani Oleh</p>
              <p className="font-bold">{handledBy}</p>
            </>
          )}
        </div>
      </div>

      {/* Rincian Transaksi */}
      <div>
        <h3 className="font-bold text-[12px] uppercase tracking-wider mb-1.5">
          {billingGroup ? 'Rincian Gabungan per Pasien' : 'Rincian Layanan & Produk'}
        </h3>
        {billingGroup ? (
          <div className="space-y-2.5 text-[11px]">
            {billingGroup.transactions.map((gt: any) => {
              const gh = resolveTransactionHandlers(gt);
              const gHandlerStr = [gh.doctorName?.replace(/^Dr\.\s*/i, ''), gh.therapistName]
                .filter(Boolean)
                .join(' & ');
              return (
                <div key={gt.id} className="space-y-1">
                  <div className="flex justify-between items-center bg-surface-container-low/60 px-2 py-0.5 rounded font-bold text-[10.5px]">
                    <span>
                      {gt.patient?.name || 'Umum'}
                      {gt.patient?.noRM ? ` (${gt.patient.noRM})` : ''}
                    </span>
                    <span className="font-normal text-[9.5px] text-on-surface-variant">
                      {gt.invoiceId}{gHandlerStr ? ` • ${gHandlerStr}` : ''}
                    </span>
                  </div>
                  {(gt.items || []).map((item: any) => (
                    <div key={item.id} className="flex justify-between items-start pl-3 border-l-2 border-outline-variant/30">
                      <div>
                        <p className="font-bold">{item.itemName}</p>
                        <p className="text-[9px] text-on-surface-variant mt-0.5">
                          {item.itemType === 'SERVICE' ? 'Layanan' : 'Produk'} • {item.quantity} x {formatCurrency(Number(item.unitPrice))}
                        </p>
                      </div>
                      <p className="font-semibold">{formatCurrency(Number(item.subtotal))}</p>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5 text-[11px]">
            {transaction.items.map((item: any) => (
              <div key={item.id} className="flex justify-between items-start pl-3 border-l-2 border-outline-variant/30">
                <div>
                  <p className="font-bold">{item.itemName}</p>
                  <p className="text-[9px] text-on-surface-variant mt-0.5">
                    {item.itemType === 'SERVICE' ? 'Layanan' : 'Produk'} • {item.quantity} x {formatCurrency(Number(item.unitPrice))}
                  </p>
                </div>
                <p className="font-semibold">{formatCurrency(Number(item.subtotal))}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Totals */}
      <div className="pt-1.5 border-t-2 border-dashed border-outline-variant/50">
        <div className="flex justify-between items-center mb-1.5">
          <span className="text-[12px] text-on-surface-variant">Subtotal</span>
          <span className="font-semibold">
            {formatCurrency(Number(billingGroup ? billingGroup.subtotal : transaction.subtotal))}
          </span>
        </div>
        {discountParts.map((dp, idx) => (
          <div key={idx} className="flex justify-between items-center mb-1.5 text-green-600">
            <span className="text-[12px]">{dp.label}</span>
            <span className="font-semibold">-{formatCurrency(dp.amount)}</span>
          </div>
        ))}
        {(billingGroup?.notes || transaction.notes) && (
          <div className="mb-1.5 text-[10px] text-on-surface-variant italic border-t border-outline-variant/20 pt-1">
            Catatan: {billingGroup?.notes || transaction.notes}
          </div>
        )}
        <div className="flex justify-between items-center mt-1.5 pt-1.5 border-t border-outline-variant/30">
          <span className="font-bold text-[14px] uppercase tracking-widest">Total Lunas</span>
          <span className="font-bold text-[16px]">
            {formatCurrency(Number(billingGroup ? billingGroup.totalAmount : transaction.totalAmount))}
          </span>
        </div>
      </div>

      {/* Footer */}
      <div className="pt-1.5 text-center text-[8px] text-on-surface-variant">
        <p>Terima kasih atas kunjungan Anda!</p>
        <p>Barang/Produk yang sudah dibeli tidak dapat ditukar/dikembalikan.</p>
      </div>
    </div>
  );

  return (
    <div className="bg-white min-h-screen text-on-surface print:bg-white print:m-0 print:p-0 print:h-[99vh] print:overflow-hidden">
      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          @page { size: A5 landscape; margin: 0.5cm; }
        }
      `}} />

      {/* Floating Action Buttons (Hidden on Print) */}
      <div className="fixed bottom-10 right-10 z-50 print:hidden flex flex-col gap-4">
        <Link
          href="/kasir/billing"
          className="bg-surface-container-high text-on-surface-variant p-4 rounded-full shadow-lg hover:bg-surface-container-highest hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 group"
          title="Kembali"
        >
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </Link>
        <button
          onClick={handlePrint}
          className="bg-primary text-white p-4 rounded-full shadow-2xl hover:bg-primary/90 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 group"
          title="Cetak Struk / Simpan PDF"
        >
          <span className="material-symbols-outlined text-[28px]">print</span>
        </button>
      </div>

      {/* Display single receipt on screen */}
      <div className="print:hidden">
        {renderReceipt()}
      </div>

      {/* Display double receipts side-by-side on print */}
      <div className="hidden print:flex print:flex-row print:justify-between print:w-full print:gap-4 print:p-0">
        <div className="flex-1 border-r-2 border-dashed border-outline-variant/50 pr-4">
          {renderReceipt()}
        </div>
        <div className="flex-1 pl-4">
          {renderReceipt()}
        </div>
      </div>
    </div>
  );
}
