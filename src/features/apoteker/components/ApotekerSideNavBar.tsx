'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSidebar } from '@/components/layout/SidebarContext';

export function ApotekerSideNavBar() {
  const pathname = usePathname();
  const { collapsed, toggleCollapsed } = useSidebar();

  const navItems = [
    { name: 'Stok Barang', href: '/apoteker', icon: 'inventory_2', exact: true },
    { name: 'Sunrise Copilot', href: '/apoteker/copilot', icon: 'smart_toy' },
  ];

  return (
    <aside
      className={`fixed left-0 top-0 flex flex-col h-screen bg-[#F7F0E7] border-r border-outline-variant/30 shadow-sm z-50 transition-all duration-300 ease-in-out ${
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
            Healthy Skin & Anti Aging
          </p>
        </div>
      </div>

      {/* Nav Items with perfectly symmetric px-3 padding & hidden scrollbar */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar px-3 pt-4 pb-3 space-y-1.5">
        {navItems.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.name : undefined}
              className={`flex items-center rounded-xl py-2.5 transition-all duration-200 ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
              } ${
                isActive
                  ? 'bg-primary-container text-on-primary-container active-nav-glow font-semibold'
                  : 'text-on-surface-variant hover:bg-surface-container-high/60'
              }`}
            >
              <span className="material-symbols-outlined text-[20px] shrink-0">{item.icon}</span>
              <span
                className={`font-label-md text-[13px] whitespace-nowrap overflow-hidden transition-all duration-300 ${
                  collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
                }`}
              >
                {item.name}
              </span>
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
            await logout('APOTEKER');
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
