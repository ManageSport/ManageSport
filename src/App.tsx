import React, { useState } from 'react';
import { AuthModal } from './components/customer/AuthModal';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { Header } from './components/layout/Header';
import { ManagerDashboard } from './components/manager/ManagerDashboard';
import { ToastContainer } from './components/shared/ToastContainer';
import { StaffPortal } from './components/staff/StaffPortal';
import type { AppTab } from './config/roleConfig';
import { SportHubProvider, useSportHub } from './context/SportHubContext';

const CUSTOMER_TABS: AppTab[] = ['EXPLORE_BOOK', 'MY_BOOKINGS'];
const STAFF_TABS: AppTab[] = ['ONSITE_OPS'];
const MANAGER_TABS: AppTab[] = [
  'BRANCH_OVERVIEW',
  'COURTS_AND_PRICING',
  'STAFF_AND_AUDIT',
  'SYSTEM_ADMIN',
];

const MainShell: React.FC = () => {
  const { activeTab, roleConfig } = useSportHub();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTriggerReason, setAuthTriggerReason] = useState<string | undefined>(undefined);

  const handleOpenAuthModal = (reason?: string) => {
    setAuthTriggerReason(reason);
    setAuthModalOpen(true);
  };

  // Strict RBAC route guard: never render a view outside roleConfig.allowedTabs
  const effectiveTab: AppTab = roleConfig.allowedTabs.includes(activeTab)
    ? activeTab
    : roleConfig.defaultTab;

  const renderMainView = () => {
    if (CUSTOMER_TABS.includes(effectiveTab)) {
      return <CustomerPortal onOpenAuthModal={handleOpenAuthModal} />;
    }
    if (STAFF_TABS.includes(effectiveTab)) {
      return <StaffPortal />;
    }
    if (MANAGER_TABS.includes(effectiveTab)) {
      return <ManagerDashboard />;
    }
    return null;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <Header onOpenAuthModal={handleOpenAuthModal} />
      <main className="mx-auto max-w-[1480px] px-4 py-6 sm:px-6">{renderMainView()}</main>
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        triggerReason={authTriggerReason}
      />
      <ToastContainer />
    </div>
  );
};

export function App() {
  return (
    <SportHubProvider>
      <MainShell />
    </SportHubProvider>
  );
}

export default App;
