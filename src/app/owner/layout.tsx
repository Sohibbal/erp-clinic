import { OwnerSideNavBar } from '../../features/owner/components/OwnerSideNavBar';
import { SidebarMainContent, SidebarProvider } from '../../components/layout/SidebarContext';

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="bg-background text-on-surface font-body-md min-h-screen flex overflow-x-hidden print:overflow-visible print:block">
        <OwnerSideNavBar />
        <SidebarMainContent className="bg-white print:bg-white print:block">
          {children}
        </SidebarMainContent>
      </div>
    </SidebarProvider>
  );
}
