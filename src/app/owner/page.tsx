'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { getOwnerDashboardStats, getRevenueChartData } from '@/actions/dashboard';
import { getEmployees, getEmployeePerformance } from '@/actions/employee';
import { getTransactions } from '@/actions/transaction';
import { formatCurrency } from '@/lib/utils';
import { formatServiceItemsSummary, resolveTransactionHandlers } from '@/lib/transaction-utils';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { toast } from 'sonner';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { PageHeader } from '@/components/layout/PageHeader';

export default function OwnerDashboardPage() {
  const [stats, setStats] = useState<any>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [chartData, setChartData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [chartYear, setChartYear] = useState<number>(new Date().getFullYear());
  const [isYearDropdownOpen, setIsYearDropdownOpen] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        const [dashboardStats, empData, txData] = await Promise.all([
          getOwnerDashboardStats(),
          getEmployeePerformance(),
          getTransactions()
        ]);
        setStats(dashboardStats);
        setEmployees(empData);
        
        // Get high value transactions (e.g. > 100000) or just the 5 most recent paid ones
        const recent = txData
          .filter((t: any) => t.status === 'PAID')
          .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 5);
        setRecentTx(recent);
        
      } catch (error) {
        toast.error('Gagal memuat dashboard');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  useEffect(() => {
    async function loadChartData() {
      const revenueData = await getRevenueChartData(chartYear);
      setChartData(revenueData);
    }
    loadChartData();
  }, [chartYear]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Memuat dashboard...</div>;
  }

  return (
    <div className="flex flex-col min-h-screen w-full">
      <PageHeader
        icon="dashboard"
        title="Dasbor Analitis"
        subtitle="Pantau performa klinik, keuangan, dan jadwal operasional."
        actions={
          <div className="flex items-center gap-2 bg-surface-container-low px-3 py-1.5 rounded-xl border border-outline-variant/40 text-[12px] font-semibold text-on-surface">
            <span className="material-symbols-outlined text-[16px] text-primary">calendar_today</span>
            <span>Semua Waktu</span>
          </div>
        }
      />

      <div className="p-5 md:p-6 space-y-5 w-full">
        {/* Compact Bento Row 1: 4 Equal-Height Primary KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
          <div className="bento-card p-5 rounded-2xl flex flex-col justify-between h-full">
            <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Total Pendapatan</p>
            <h3 className="font-headline-sm text-[20px] font-bold text-on-surface mt-1">{formatCurrency(stats?.totalRevenue || 0)}</h3>
            <p className="text-[11px] text-primary font-semibold mt-1">Bulan ini: {formatCurrency(stats?.monthlyRevenue || 0)}</p>
          </div>
          <div className="bento-card p-5 rounded-2xl flex flex-col justify-between h-full">
            <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Pengeluaran Fee Staf</p>
            <h3 className="font-headline-sm text-[20px] font-bold text-on-surface mt-1">{formatCurrency(stats?.totalExpense || 0)}</h3>
            <p className="text-[11px] text-red-500 font-semibold mt-1">Bulan ini: {formatCurrency(stats?.monthlyExpense || 0)}</p>
          </div>
          <div className="bento-card p-5 rounded-2xl flex flex-col justify-between h-full">
            <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Profit Bersih</p>
            <h3 className="font-headline-sm text-[20px] font-bold text-green-700 mt-1">{formatCurrency(stats?.totalProfit || 0)}</h3>
            <p className="text-[11px] text-green-600 font-semibold mt-1">Bulan ini: {formatCurrency(stats?.monthlyProfit || 0)}</p>
          </div>
          <Link href="/owner/booking" className="bento-card p-5 rounded-2xl flex flex-col justify-between h-full hover:border-primary/60 transition-colors">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Booking Hari Ini</p>
              <span className="material-symbols-outlined text-primary text-[18px]">calendar_month</span>
            </div>
            <h3 className="font-headline-sm text-[20px] font-bold text-primary mt-1">{stats?.todayBookingsCount || 0} Jadwal</h3>
            <p className="text-[11px] text-on-surface-variant font-medium mt-1">{stats?.upcomingBookingsCount || 0} mendatang</p>
          </Link>
        </div>

        {/* Compact Bento Row 2: 4 Equal-Height Operational KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
          <div className="bento-card p-5 rounded-2xl flex items-center justify-between h-full">
            <div>
              <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Total Pasien</p>
              <h3 className="font-headline-sm text-[20px] font-bold text-on-surface mt-0.5">{stats?.totalPatients || 0}</h3>
              <p className="text-[11px] text-on-surface-variant">Terdaftar</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-primary-container/50 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">groups</span>
            </div>
          </div>
          <div className="bento-card p-5 rounded-2xl flex items-center justify-between h-full">
            <div>
              <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Transaksi Selesai</p>
              <h3 className="font-headline-sm text-[20px] font-bold text-on-surface mt-0.5">{stats?.paidTransactions || 0}</h3>
              <p className="text-[11px] text-on-surface-variant">{stats?.pendingTransactions || 0} tertunda</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-green-100/70 text-green-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">receipt</span>
            </div>
          </div>
          <div className="bento-card p-5 rounded-2xl flex items-center justify-between h-full">
            <div>
              <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Kesehatan Stok</p>
              <h3 className="font-headline-sm text-[20px] font-bold text-on-surface mt-0.5">{stats?.outOfStock || 0} Habis</h3>
              <p className="text-[11px] text-on-surface-variant">{stats?.lowStock || 0} menipis</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-100/70 text-amber-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">inventory_2</span>
            </div>
          </div>
          <div className="bento-card p-5 rounded-2xl flex items-center justify-between h-full gap-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold text-outline uppercase tracking-wider">Layanan Teratas</p>
              <h3 className="text-[14px] font-bold text-on-surface truncate mt-0.5" title={stats?.topService}>{stats?.topService || '-'}</h3>
              <p className="text-[11px] text-purple-700 font-semibold">{stats?.topServiceCount || 0} tindakan • {stats?.topPayment || '-'}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-purple-100/70 text-purple-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">star</span>
            </div>
          </div>
        </div>

        {/* Middle Bento Row: 8/4 Split (Equal Height, Internal Scroll on Staff List) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Income vs Expense Chart */}
          <div className="lg:col-span-8 bento-card p-6 rounded-2xl flex flex-col h-[400px]">
          <div className="flex justify-between items-center mb-4 shrink-0">
            <h3 className="font-headline-sm text-headline-sm text-on-surface">Grafik Pemasukan vs Pengeluaran</h3>
            <div className="relative" tabIndex={0} onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setIsYearDropdownOpen(false);
              }
            }}>
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-bold text-primary bg-primary-container/35 border border-primary/25 px-2.5 py-1 rounded-lg select-none">
                  {chartYear}
                </span>
                <button
                  type="button"
                  onClick={() => setIsYearDropdownOpen((o) => !o)}
                  title="Pilih tahun grafik"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                    isYearDropdownOpen
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-white text-primary border-outline-variant/60 hover:border-primary hover:bg-primary-container/15'
                  }`}
                >
                  <span className="material-symbols-outlined text-[19px]">calendar_month</span>
                </button>
              </div>

              {isYearDropdownOpen && (() => {
                const maxYear = Math.max(2026, new Date().getFullYear() + 1);
                const years: number[] = [];
                for (let y = 2024; y <= maxYear; y++) years.push(y);
                return (
                  <div className="absolute top-full right-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-outline-variant/50 p-2.5 z-30 animate-in fade-in slide-in-from-top-1 duration-150">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant px-1.5 pb-2">
                      Pilih Tahun (mulai 2024)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                      {years.map((year) => (
                        <button
                          key={year}
                          type="button"
                          className={`py-2 rounded-xl text-[12.5px] font-bold transition-colors ${
                            chartYear === year
                              ? 'bg-primary text-white shadow-sm'
                              : 'bg-surface-container-low/60 text-on-surface hover:bg-primary-container/30'
                          }`}
                          onClick={() => {
                            setChartYear(year);
                            setIsYearDropdownOpen(false);
                          }}
                        >
                          {year}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
          <div className="flex-1 min-h-0 w-full">
            <ResponsiveContainer width="100%" height="100%" minHeight={220} minWidth={100}>
              <LineChart data={chartData} margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e0e0e0" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#737373', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis 
                  tickFormatter={(value) => `Rp${(value/1000000).toFixed(0)}M`}
                  tick={{ fill: '#737373', fontSize: 12 }} 
                  axisLine={false} 
                  tickLine={false} 
                />
                <Tooltip 
                  formatter={(value: any) => formatCurrency(Number(value) || 0)}
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 30px -15px rgba(0,0,0,0.2)' }}
                />
                <Legend />
                <Line type="monotone" name="Pemasukan" dataKey="pemasukan" stroke="#C2A058" strokeWidth={3} dot={{ r: 4, fill: '#C2A058' }} activeDot={{ r: 6 }} />
                <Line type="monotone" name="Pengeluaran" dataKey="pengeluaran" stroke="#e86161" strokeWidth={3} dot={{ r: 4, fill: '#e86161' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Employee Performance */}
        <div className="lg:col-span-4 bento-card p-6 rounded-2xl flex flex-col h-[400px] overflow-hidden">
          <h3 className="font-headline-sm text-[15px] font-bold text-on-surface mb-3 shrink-0">Performa Karyawan</h3>
          <div className="space-y-3 flex-1 overflow-y-auto min-h-0 pr-1 flex flex-col">
            {employees.length === 0 ? (
              <EmptyStateCard
                icon="groups"
                title="Belum Ada Performa Karyawan"
                description="Statistik pasien yang ditangani dokter dan terapis akan tampil otomatis di sini."
              />
            ) : employees.map((emp) => (
              <div key={emp.id} className="flex items-center gap-4 p-3 hover:bg-primary-container/20 rounded-2xl transition-all">
                <div className="w-12 h-12 rounded-full bg-primary-container flex items-center justify-center text-primary font-bold overflow-hidden border border-outline-variant/20 shrink-0">
                  {emp.imageUrl ? (
                    <img src={emp.imageUrl} alt={emp.name} className="w-full h-full object-cover" />
                  ) : (
                    emp.name.substring(0, 2).toUpperCase()
                  )}
                </div>
                <div className="flex-1">
                  <h4 className="font-body-md text-body-md font-semibold text-on-surface">{emp.name}</h4>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">{emp.role === 'DOCTOR' ? 'Dokter' : 'Terapis'}</p>
                </div>
                <div className="flex items-center gap-1 bg-secondary-fixed text-on-secondary-fixed px-3 py-1 rounded-full">
                  <span className="font-label-md text-label-md">{emp.patientCount} Pasien</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <section className="glass-card ambient-shadow rounded-3xl overflow-hidden">
        <div className="px-8 py-6 border-b border-outline-variant/30 flex justify-between items-center bg-white/50">
          <h3 className="font-headline-sm text-headline-sm text-on-surface">Transaksi Terbaru</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-primary-container/10 border-b border-outline-variant/30">
              <tr>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Waktu</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Faktur</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Pasien</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Layanan & Produk</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Metode</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Ditangani Oleh</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">Jumlah</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">Status</th>
                <th className="px-6 py-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-center">Rekam Medis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20">
              {recentTx.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyStateCard
                      compact
                      icon="receipt_long"
                      title="Belum Ada Transaksi"
                      description="Transaksi yang sudah berstatus Lunas akan tampil di ringkasan ini."
                    />
                  </td>
                </tr>
              ) : recentTx.map((tx) => {
                const time = new Date(tx.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                const servicesList = tx.items?.filter((i: any) => i.itemType === 'SERVICE') || [];
                const productsList = tx.items?.filter((i: any) => i.itemType === 'PRODUCT') || [];
                
                const { handledBy } = resolveTransactionHandlers(tx);

                const methodIcons: Record<string, string> = {
                  'QRIS': 'qr_code_2',
                  'TRANSFER': 'account_balance',
                  'CASH': 'payments',
                };

                return (
                  <tr key={tx.id} className="hover:bg-primary-container/5 transition-colors">
                    <td className="px-6 py-4 font-body-sm text-on-surface-variant w-32 break-words leading-snug">{time}</td>
                    <td className="px-6 py-4 w-32">
                      <div className="font-mono text-[11px] text-on-surface-variant bg-surface-container px-1.5 py-0.5 rounded break-words">{tx.invoiceId}</div>
                    </td>
                    <td className="px-6 py-4 font-body-md font-bold text-on-surface whitespace-nowrap">{tx.patient?.name || 'Umum'}</td>
                    <td className="px-6 py-4 min-w-[200px]">
                      <div className="font-body-md font-semibold text-on-surface">
                        {formatServiceItemsSummary(servicesList)}
                      </div>
                      {productsList.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {productsList.map((p: any, i: number) => (
                            <div key={i} className="text-[11px] text-on-surface-variant flex items-center gap-1 before:content-['•'] before:text-outline-variant">
                              {p.product?.name || p.itemName} <span className="text-outline">×{p.quantity}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {tx.paymentMethod ? (
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{methodIcons[tx.paymentMethod] || 'help'}</span>
                          <span className="font-body-sm text-on-surface">{tx.paymentMethod}</span>
                        </div>
                      ) : (
                        <span className="text-on-surface-variant text-body-sm italic">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-body-sm text-on-surface-variant whitespace-nowrap">{handledBy}</div>
                    </td>
                    <td className="px-6 py-4 text-right font-headline-sm text-primary font-bold whitespace-nowrap">{formatCurrency(Number(tx.totalAmount || 0))}</td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${tx.status === 'PAID' ? 'bg-green-100 text-green-700 border-green-200' : 'bg-orange-100 text-orange-700 border-orange-200'}`}>
                        {tx.status === 'PAID' ? 'LUNAS' : 'TERTUNDA'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      {servicesList.length > 0 && tx.patient ? (
                        <Link href={`/kasir/rekam-medis/${tx.patient.noRM}`} target="_blank" className="inline-flex items-center justify-center p-2 rounded-lg text-primary hover:bg-primary-container/30 transition-colors" title="Lihat Rekam Medis">
                          <span className="material-symbols-outlined text-[20px]">description</span>
                        </Link>
                      ) : (
                        <span className="text-on-surface-variant/50 font-body-sm">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      </div>
    </div>
  );
}
