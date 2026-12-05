import React from 'react';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { Header } from './components/layout/Header';
import { ManagerDashboard } from './components/manager/ManagerDashboard';
import { ToastContainer } from './components/shared/ToastContainer';
import { StaffPortal } from './components/staff/StaffPortal';
import { SportHubProvider, useSportHub } from './context/SportHubContext';

const MainShell: React.FC = () => {
  const { role } = useSportHub();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <Header />
      <main className="mx-auto max-w-[1480px] px-4 py-6 sm:px-6">
        {role === 'CUSTOMER' && <CustomerPortal />}
        {role === 'STAFF' && <StaffPortal />}
        {role === 'MANAGER' && <ManagerDashboard />}
      </main>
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
