import { ApotekerSideNavBar } from '../../features/apoteker/components/ApotekerSideNavBar';
import { SidebarMainContent, SidebarProvider } from '../../components/layout/SidebarContext';

export default function ApotekerLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="bg-background text-on-surface font-body-md min-h-screen flex overflow-x-hidden">
        <ApotekerSideNavBar />
        <SidebarMainContent>{children}</SidebarMainContent>
      </div>
    </SidebarProvider>
  );
}
