'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSidebar } from '@/components/layout/SidebarContext';
import { getPendingChatbotBookings } from '@/actions/booking';

export function SideNavBar() {
  const pathname = usePathname();
  const { collapsed, toggleCollapsed } = useSidebar();
  const [chatbotPendingCount, setChatbotPendingCount] = useState(0);

  useEffect(() => {
    let active = true;
    const fetchCount = () => {
      getPendingChatbotBookings()
        .then((res) => {
          if (active) setChatbotPendingCount(res.count);
        })
        .catch(() => {});
    };
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    window.addEventListener('sunrise:booking-updated', fetchCount);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('sunrise:booking-updated', fetchCount);
    };
  }, []);

  const navItems = [
    { name: 'Dashboard', href: '/kasir', icon: 'dashboard' },
    { name: 'Jadwal Booking', href: '/kasir/booking', icon: 'calendar_month' },
    { name: 'Transaksi', href: '/kasir/billing', icon: 'receipt_long' },
    { name: 'Input Rekam Medis', href: '/kasir/input-rekam-medis', icon: 'medical_information' },
    { name: 'Stok Barang', href: '/kasir/inventory', icon: 'inventory_2' },
    { name: 'Beli Produk Satuan', href: '/kasir/retail', icon: 'point_of_sale' },
    { name: 'Sunrise Copilot', href: '/kasir/copilot', icon: 'smart_toy' },
  ];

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
        <svg className="w-9 h-auto shrink-0 text-[#C2A058]" viewBox="10 15 80 42" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g transform="translate(50, 55)">
            {Array.from({ length: 17 }).map((_, i) => {
              const angle = -180 + i * (180 / 16);
              const rad = (angle * Math.PI) / 180;
              const x1 = Math.cos(rad) * 18;
              const y1 = Math.sin(rad) * 18;
              const x2 = Math.cos(rad) * 38;
              const y2 = Math.sin(rad) * 38;
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth="2" />;
            })}
            <path d="M -15 0 A 15 15 0 0 1 15 0" stroke="currentColor" strokeWidth="2.5" fill="none" />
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
            Healthy Skin & Anti Aging
          </p>
        </div>
      </div>

      {/* Nav Items with perfectly symmetric px-3 padding & hidden scrollbar */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar px-3 pt-4 pb-3 space-y-1.5">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href || (item.href !== '/kasir' && pathname.startsWith(item.href));
          const isBookingItem = item.href === '/kasir/booking';
          const showBadge = isBookingItem && chatbotPendingCount > 0;

          return (
            <Link
              key={item.name}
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
      </nav>

      {/* Logout */}
      <div className="px-3 py-3 mt-auto border-t border-outline-variant/30 shrink-0">
        <button
          title={collapsed ? 'Keluar' : undefined}
          onClick={async () => {
            const { logout } = await import('@/actions/auth');
            await logout('KASIR');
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
    </aside>
  );
}
