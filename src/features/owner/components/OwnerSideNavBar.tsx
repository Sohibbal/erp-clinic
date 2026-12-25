'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect } from 'react';
import { getCurrentUserProfile } from '@/actions/auth';
import { getPendingChatbotBookings } from '@/actions/booking';
import { useSidebar } from '@/components/layout/SidebarContext';

const OWNER_NAV_ITEMS = [
  { name: 'Dasbor Analitis', href: '/owner', icon: 'dashboard', exact: true },
  { name: 'Jadwal Booking', href: '/owner/booking', icon: 'calendar_month' },
  { name: 'Sunrise Copilot', href: '/owner/copilot', icon: 'smart_toy' },
  { name: 'Manajemen Karyawan', href: '/owner/employees', icon: 'badge' },
  { name: 'Penggajian Karyawan', href: '/owner/payroll', icon: 'payments' },
  { name: 'Manajemen Layanan', href: '/owner/services', icon: 'account_tree' },
  { name: 'Riwayat Transaksi', href: '/owner/revenue', icon: 'receipt_long' },
  { name: 'Stok Barang', href: '/owner/inventory', icon: 'inventory_2' },
  { name: 'Pengaturan', href: '/owner/settings', icon: 'settings' },
];

export function OwnerSideNavBar() {
  const pathname = usePathname();
  const { collapsed, toggleCollapsed } = useSidebar();
  const [profile, setProfile] = useState<{ name: string; initials: string; imageUrl?: string | null } | null>(null);
  const [chatbotPendingCount, setChatbotPendingCount] = useState(0);

  useEffect(() => {
    const fetchProfile = () => {
      getCurrentUserProfile('OWNER').then((data) => {
        if (data) setProfile(data);
      });
    };
    fetchProfile();
    window.addEventListener('sunrise:profile-updated', fetchProfile);
    return () => {
      window.removeEventListener('sunrise:profile-updated', fetchProfile);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const fetchPending = () => {
      getPendingChatbotBookings()
        .then((res) => {
          if (active) setChatbotPendingCount(res.count);
        })
        .catch(() => {});
    };
    fetchPending();
    const interval = setInterval(fetchPending, 30000);
    window.addEventListener('sunrise:booking-updated', fetchPending);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('sunrise:booking-updated', fetchPending);
    };
  }, []);

  return (
    <aside
      className={`fixed left-0 top-0 flex flex-col h-screen bg-[#F7F0E7] border-r border-outline-variant/30 shadow-sm z-50 transition-all duration-300 ease-in-out print:hidden ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      {/* Floating Collapse Toggle Button aligned with h-16 header border */}
      <button
        type="button"
        onClick={toggleCollapsed}
        title={collapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}
        className="absolute -right-3 top-[52px] w-6 h-6 rounded-full bg-white border border-outline-variant/60 shadow-sm flex items-center justify-center text-primary hover:bg-primary-container transition-all z-10 cursor-pointer"
      >
        <span
          className={`material-symbols-outlined text-[15px] transition-transform duration-300 ${
            collapsed ? 'rotate-180' : ''
          }`}
        >
          chevron_left
        </span>
      </button>

      {/* Fixed 64px Logo Header with continuous bottom divider */}
      <div
        className={`h-16 shrink-0 border-b border-outline-variant/30 flex items-center ${
          collapsed ? 'justify-center px-3' : 'px-4 gap-3'
        }`}
      >
        <svg className="w-9 h-9 shrink-0" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g transform="translate(50, 55)">
            {Array.from({ length: 17 }).map((_, i) => {
              const angle = -180 + i * (180 / 16);
              const rad = (angle * Math.PI) / 180;
              const x1 = Math.cos(rad) * 18;
              const y1 = Math.sin(rad) * 18;
              const x2 = Math.cos(rad) * 38;
              const y2 = Math.sin(rad) * 38;
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#C2A058" strokeWidth="2" />;
            })}
            <path d="M -15 0 A 15 15 0 0 1 15 0" stroke="#C2A058" strokeWidth="2.5" fill="none" />
          </g>
        </svg>
        <div
          className={`overflow-hidden transition-all duration-300 whitespace-nowrap ${
            collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
          }`}
        >
          <h1 className="font-headline-sm text-[16px] font-bold text-[#22211D] leading-tight tracking-wide" style={{ fontVariant: 'small-caps', letterSpacing: '0.08em' }}>
            SUNRISE
          </h1>
          <p className="font-body-sm text-[9.5px] text-on-surface-variant tracking-[0.11em] uppercase leading-tight">
            Sistem Manajemen
          </p>
        </div>
      </div>

      {/* Nav Items with perfectly symmetric px-3 padding & hidden scrollbar */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar px-3 pt-4 pb-3 space-y-1.5">
        {OWNER_NAV_ITEMS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);
          const isBookingItem = item.href === '/owner/booking';
          const showBadge = isBookingItem && chatbotPendingCount > 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              title={
                collapsed
                  ? showBadge
                    ? `${item.name} (${chatbotPendingCount} booking baru dari Chatbot)`
                    : item.name
                  : undefined
              }
              className={`relative flex items-center rounded-xl py-2.5 transition-all duration-200 ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
              } ${
                isActive
                  ? 'bg-primary-container text-on-primary-container active-nav-glow font-semibold'
                  : 'text-on-surface-variant hover:bg-surface-container-high/60'
              }`}
            >
              <span className="relative flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                {showBadge && collapsed && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-[#F7F0E7] animate-pulse" />
                )}
              </span>
              <span
                className={`font-label-md text-[13px] whitespace-nowrap overflow-hidden transition-all duration-300 ${
                  collapsed ? 'w-0 opacity-0' : 'flex-1 opacity-100'
                }`}
              >
                {item.name}
              </span>
              {showBadge && !collapsed && (
                <span
                  title={`${chatbotPendingCount} booking baru dari Chatbot menunggu konfirmasi`}
                  className="px-1.5 min-w-[20px] h-5 rounded-full bg-amber-500 text-white text-[10.5px] font-bold flex items-center justify-center shadow-sm shrink-0"
                >
                  {chatbotPendingCount}
                </span>
              )}
            </Link>
          );
        })}

        <div className="pt-2.5 mt-2.5 border-t border-outline-variant/30">
          <button
            title={collapsed ? 'Keluar' : undefined}
            onClick={async () => {
              const { logout } = await import('@/actions/auth');
              await logout('OWNER');
              window.location.href = '/login';
            }}
            className={`w-full flex items-center text-on-surface-variant py-2.5 hover:bg-surface-container-high/60 rounded-xl transition-all cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-3.5 text-left'
            }`}
          >
            <span className="material-symbols-outlined text-[20px] shrink-0">logout</span>
            <span
              className={`font-label-md text-[13px] whitespace-nowrap overflow-hidden transition-all duration-300 ${
                collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
              }`}
            >
              Keluar
            </span>
          </button>
        </div>
      </nav>

      {/* Global Report Button */}
      <div className="px-3 pb-2.5 shrink-0">
        <Link
          href="/owner/reports"
          title={collapsed ? 'Laporan Global' : undefined}
          className={`w-full bg-primary text-white font-label-md text-[13px] py-2.5 rounded-xl shadow-md hover:opacity-95 transition-all flex items-center justify-center ${
            collapsed ? 'px-0' : 'gap-2 px-3.5'
          }`}
        >
          <span className="material-symbols-outlined text-[18px] shrink-0">analytics</span>
          <span
            className={`whitespace-nowrap overflow-hidden transition-all duration-300 ${
              collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
            }`}
          >
            Laporan Global
          </span>
        </Link>
      </div>

      {/* Profile Footer */}
      <div className="border-t border-outline-variant/30 px-3 py-3 shrink-0">
        <div
          className={`flex items-center p-2 rounded-xl bg-surface-container-low/60 border border-outline-variant/20 ${
            collapsed ? 'justify-center' : 'gap-3'
          }`}
          title={collapsed ? profile?.name || 'Pemilik Klinik' : undefined}
        >
          <div className="w-8 h-8 rounded-full bg-secondary-container flex items-center justify-center text-on-secondary-container font-bold overflow-hidden border border-outline-variant/20 shrink-0 text-[11px]">
            {profile?.imageUrl ? (
              <img src={profile.imageUrl} alt={profile.name} className="w-full h-full object-cover" />
            ) : (
              profile?.initials || 'PN'
            )}
          </div>
          <div
            className={`overflow-hidden transition-all duration-300 whitespace-nowrap ${
              collapsed ? 'w-0 opacity-0' : 'flex-1 opacity-100'
            }`}
          >
            <p className="font-label-md text-[12.5px] text-on-surface truncate leading-tight">
              {profile?.name || 'Memuat...'}
            </p>
            <p className="font-body-sm text-[9.5px] text-primary uppercase tracking-wider font-semibold leading-tight">
              Pemilik Klinik
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
