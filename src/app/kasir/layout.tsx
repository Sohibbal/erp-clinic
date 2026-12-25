import { SideNavBar } from '../../components/layout/SideNavBar';
import { SidebarMainContent, SidebarProvider } from '../../components/layout/SidebarContext';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider>
      <div className="bg-background text-on-surface font-body-md min-h-screen flex print:bg-white">
        <SideNavBar />
        <SidebarMainContent>{children}</SidebarMainContent>
      </div>
    </SidebarProvider>
  );
}
