import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Loader2 } from 'lucide-react';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AuthModal } from './components/customer/AuthModal';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { ProfileModal } from './components/customer/ProfileModal';
import { Header } from './components/layout/Header';
import { ManagerDashboard } from './components/manager/ManagerDashboard';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { ToastContainer } from './components/shared/ToastContainer';
import { StaffPortal } from './components/staff/StaffPortal';
import { ROLE_CONFIG, ROLE_ORDER, type AppTab } from './config/roleConfig';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SportHubProvider, useSportHub } from './context/SportHubContext';
import type { UserRole } from './types';

const CUSTOMER_TABS: AppTab[] = ['EXPLORE_BOOK', 'MY_BOOKINGS'];
const STAFF_TABS: AppTab[] = ['ONSITE_OPS'];
const MANAGER_TABS: AppTab[] = [
  'BRANCH_OVERVIEW',
  'COURTS_AND_PRICING',
  'STAFF_AND_AUDIT',
  'SYSTEM_ADMIN',
];

const TAB_TO_HASH: Record<AppTab, string> = {
  EXPLORE_BOOK: '#/explore',
  MY_BOOKINGS: '#/my-bookings',
  ONSITE_OPS: '#/staff',
  BRANCH_OVERVIEW: '#/manager',
  COURTS_AND_PRICING: '#/courts-pricing',
  STAFF_AND_AUDIT: '#/staff-audit',
  SYSTEM_ADMIN: '#/admin',
};

const HASH_TO_TAB: Record<string, AppTab> = {
  '/explore': 'EXPLORE_BOOK',
  '/my-bookings': 'MY_BOOKINGS',
  '/staff': 'ONSITE_OPS',
  '/manager': 'BRANCH_OVERVIEW',
  '/courts-pricing': 'COURTS_AND_PRICING',
  '/staff-audit': 'STAFF_AND_AUDIT',
  '/admin': 'SYSTEM_ADMIN',
};

const TAB_ALLOWED_ROLES: Record<AppTab, UserRole[]> = {
  EXPLORE_BOOK: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('EXPLORE_BOOK')),
  MY_BOOKINGS: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('MY_BOOKINGS')),
  ONSITE_OPS: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('ONSITE_OPS')),
  BRANCH_OVERVIEW: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('BRANCH_OVERVIEW')),
  COURTS_AND_PRICING: ROLE_ORDER.filter((r) =>
    ROLE_CONFIG[r].allowedTabs.includes('COURTS_AND_PRICING')
  ),
  STAFF_AND_AUDIT: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('STAFF_AND_AUDIT')),
  SYSTEM_ADMIN: ROLE_ORDER.filter((r) => ROLE_CONFIG[r].allowedTabs.includes('SYSTEM_ADMIN')),
};

function parseHashToTab(rawHash: string): AppTab | null {
  const cleaned = rawHash.replace(/^#/, '').split('?')[0].trim().toLowerCase();
  if (!cleaned || cleaned === '/') return null;
  const normalized = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  const withoutTrailing = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
  return HASH_TO_TAB[withoutTrailing] ?? null;
}

const MainShell: React.FC = () => {
  const { role, roleConfig, isInitializing, openAuthModal } = useAuth();
  const { activeTab, setActiveTab } = useSportHub();

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [forbiddenTab, setForbiddenTab] = useState<AppTab | null>(null);
  const lastProgrammaticHashRef = useRef<string | null>(null);
  const initialHashCheckedRef = useRef(false);
  const prevRoleRef = useRef<UserRole>(role);

  const setHashProgrammatically = useCallback((hash: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.hash !== hash) {
      lastProgrammaticHashRef.current = hash;
      window.location.hash = hash;
    }
  }, []);

  const handleFallbackHome = useCallback(() => {
    const homeTab = roleConfig.defaultTab;
    setForbiddenTab(null);
    setActiveTab(homeTab);
    setHashProgrammatically(TAB_TO_HASH[homeTab]);
  }, [roleConfig.defaultTab, setActiveTab, setHashProgrammatically]);

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      setForbiddenTab(null);
      setActiveTab(tab);
      setHashProgrammatically(TAB_TO_HASH[tab]);
    },
    [setActiveTab, setHashProgrammatically]
  );

  // Evaluate incoming window.location.hash against current role
  const evaluateHashRoute = useCallback(() => {
    if (typeof window === 'undefined' || isInitializing) return;

    const parsed = parseHashToTab(window.location.hash);
    if (!parsed) {
      setForbiddenTab(null);
      const fallbackHash = TAB_TO_HASH[activeTab] ?? TAB_TO_HASH[roleConfig.defaultTab];
      setHashProgrammatically(fallbackHash);
      return;
    }

    // Protected route while GUEST -> redirect to #/explore and prompt login
    if (role === 'GUEST' && parsed !== 'EXPLORE_BOOK') {
      setForbiddenTab(null);
      setActiveTab('EXPLORE_BOOK');
      setHashProgrammatically(TAB_TO_HASH.EXPLORE_BOOK);
      openAuthModal('login', 'Vui lòng đăng nhập để truy cập khu vực này.');
      return;
    }

    // Allowed route for current role
    if (roleConfig.allowedTabs.includes(parsed)) {
      setForbiddenTab(null);
      if (activeTab !== parsed) {
        setActiveTab(parsed);
      }
      return;
    }

    // Authenticated user visiting a route not allowed for their role -> render AccessDenied403
    setForbiddenTab(parsed);
  }, [isInitializing, role, roleConfig, activeTab, setActiveTab, openAuthModal, setHashProgrammatically]);

  const evaluateHashRouteRef = useRef(evaluateHashRoute);
  evaluateHashRouteRef.current = evaluateHashRoute;

  // Run initial hash check once after session verification finishes
  useEffect(() => {
    if (typeof window === 'undefined' || isInitializing) return;
    if (!initialHashCheckedRef.current) {
      initialHashCheckedRef.current = true;
      evaluateHashRouteRef.current();
    }
  }, [isInitializing]);

  // Listen to browser hashchange events (manual URL edit or Back/Forward)
  useEffect(() => {
    if (typeof window === 'undefined' || isInitializing) return;
    const onHashChange = () => {
      if (
        lastProgrammaticHashRef.current !== null &&
        window.location.hash === lastProgrammaticHashRef.current
      ) {
        lastProgrammaticHashRef.current = null;
        return;
      }
      lastProgrammaticHashRef.current = null;
      evaluateHashRouteRef.current();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [isInitializing]);

  // Reset forbidden state & sync hash when role changes (login/logout)
  useEffect(() => {
    if (isInitializing) return;
    if (prevRoleRef.current !== role) {
      prevRoleRef.current = role;
      setForbiddenTab(null);
      const nextDefault = ROLE_CONFIG[role].defaultTab;
      setHashProgrammatically(TAB_TO_HASH[nextDefault]);
    }
  }, [isInitializing, role, setHashProgrammatically]);

  // Keep hash synced whenever activeTab changes normally
  useEffect(() => {
    if (typeof window === 'undefined' || isInitializing || !initialHashCheckedRef.current) return;
    if (forbiddenTab !== null) return;
    if (!roleConfig.allowedTabs.includes(activeTab)) return;
    const targetHash = TAB_TO_HASH[activeTab];
    if (targetHash) {
      setHashProgrammatically(targetHash);
    }
  }, [isInitializing, activeTab, forbiddenTab, roleConfig, setHashProgrammatically]);

  // Close profile modal if user logs out to GUEST
  useEffect(() => {
    if (role === 'GUEST' && profileModalOpen) {
      setProfileModalOpen(false);
    }
  }, [role, profileModalOpen]);

  // Sleek centered session-verification spinner while verifying persisted tokens
  if (isInitializing) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 text-slate-900">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-white px-8 py-7 shadow-sm">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-blue-600 text-white shadow-sm">
            <Activity className="h-6 w-6 stroke-[2.5]" />
          </div>
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            <p className="text-sm font-bold text-slate-800">Đang xác thực phiên đăng nhập...</p>
          </div>
          <p className="text-xs text-slate-500">
            SportHubPro đang kiểm tra quyền truy cập tài khoản của bạn
          </p>
        </div>
      </div>
    );
  }

  const targetTab: AppTab =
    forbiddenTab ??
    (roleConfig.allowedTabs.includes(activeTab) ? activeTab : roleConfig.defaultTab);

  const renderViewForTab = (tab: AppTab) => {
    if (CUSTOMER_TABS.includes(tab)) {
      return (
        <CustomerPortal
          onOpenAuthModal={(reason) => openAuthModal('login', reason)}
        />
      );
    }
    if (STAFF_TABS.includes(tab)) {
      return <StaffPortal />;
    }
    if (MANAGER_TABS.includes(tab)) {
      return <ManagerDashboard />;
    }
    return null;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <Header
        onOpenProfileModal={() => setProfileModalOpen(true)}
        onSelectTab={handleSelectTab}
      />
      <main className="mx-auto max-w-[1480px] px-4 py-6 sm:px-6">
        <ErrorBoundary
          title="Không thể hiển thị màn hình hiện tại"
          description="Đã xảy ra lỗi ngoài dự kiến khi tải giao diện. Nhấn Thử lại hoặc chuyển tab khác để tiếp tục."
          resetKeys={[targetTab, role]}
        >
          <ProtectedRoute
            allowedRoles={TAB_ALLOWED_ROLES[targetTab]}
            onFallbackHome={handleFallbackHome}
          >
            {renderViewForTab(targetTab)}
          </ProtectedRoute>
        </ErrorBoundary>
      </main>
      <AuthModal />
      <ProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
      />
      <ToastContainer />
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary
      title="Ứng dụng SportHubPro gặp sự cố"
      description="Một lỗi ngoài dự kiến đã xảy ra trong phiên làm việc. Vui lòng nhấn Thử lại hoặc Tải lại trang."
    >
      <AuthProvider>
        <SportHubProvider>
          <MainShell />
        </SportHubProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
