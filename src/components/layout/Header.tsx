import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Building2,
  CalendarCheck2,
  ClipboardCheck,
  Clock,
  Crown,
  Eye,
  Globe,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { APP_TAB_META, ROLE_CONFIG, ROLE_ORDER } from '../../config/roleConfig';
import { useSportHub } from '../../context/SportHubContext';
import type { UserRole } from '../../types';

interface HeaderProps {
  onOpenAuthModal: (reason?: string) => void;
}

const ROLE_UI_META: Record<
  UserRole,
  {
    displayLabel: string;
    compactLabel: string;
    icon: React.ReactNode;
    accentText: string;
    badgeBg: string;
  }
> = {
  GUEST: {
    displayLabel: 'Khách chưa đăng nhập',
    compactLabel: 'Khách',
    icon: <Eye className="h-3.5 w-3.5" />,
    accentText: 'text-slate-600',
    badgeBg: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  CUSTOMER: {
    displayLabel: 'Khách hàng',
    compactLabel: 'Khách hàng',
    icon: <CalendarCheck2 className="h-3.5 w-3.5" />,
    accentText: 'text-emerald-600',
    badgeBg: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  STAFF: {
    displayLabel: 'Nhân viên trực sân',
    compactLabel: 'Nhân viên',
    icon: <ClipboardCheck className="h-3.5 w-3.5" />,
    accentText: 'text-blue-600',
    badgeBg: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  BRANCH_MANAGER: {
    displayLabel: 'Quản lý cơ sở',
    compactLabel: 'Quản lý CS',
    icon: <BarChart3 className="h-3.5 w-3.5" />,
    accentText: 'text-indigo-600',
    badgeBg: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  SUPER_ADMIN: {
    displayLabel: 'Chủ hệ thống',
    compactLabel: 'Chủ HT',
    icon: <Crown className="h-3.5 w-3.5" />,
    accentText: 'text-amber-600',
    badgeBg: 'border-amber-200 bg-amber-50 text-amber-800',
  },
};

export const Header: React.FC<HeaderProps> = ({ onOpenAuthModal }) => {
  const {
    role,
    roleConfig,
    currentUser,
    demoAccounts,
    setRole,
    activeTab,
    setActiveTab,
    assignedFacilityId,
    adminFacilityFilter,
    setAdminFacilityFilter,
    customerProfile,
    logoutToGuest,
    facilities,
    bookings,
    isLoading,
    isSyncing,
    apiError,
    refreshAllData,
  } = useSportHub();

  const [switchingRole, setSwitchingRole] = useState<UserRole | null>(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClock(
        new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleRoleSwitch = async (roleId: UserRole) => {
    if (switchingRole !== null || isSyncing) return;
    setSwitchingRole(roleId);
    try {
      await setRole(roleId);
    } finally {
      setSwitchingRole(null);
    }
  };

  const handleManualRefresh = () => {
    if (isSyncing || isLoading) return;
    void refreshAllData();
  };

  const assignedFacility = facilities.find((f) => f.id === assignedFacilityId) ?? facilities[0];

  const liveCount = bookings.filter((b) => {
    if (b.status !== 'CHECKED_IN') return false;
    if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
      return b.facilityId === assignedFacilityId;
    }
    return true;
  }).length;

  const pendingRefundCount = bookings.filter((b) => {
    if (b.refundStatus !== 'PENDING_REFUND') return false;
    if (role === 'BRANCH_MANAGER') return b.facilityId === assignedFacilityId;
    return true;
  }).length;

  const myActiveCount = bookings.filter(
    (b) =>
      b.isMine &&
      (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN' || b.status === 'HOLDING')
  ).length;

  const getRoleBadge = (r: UserRole): { count: number; color: string } | null => {
    if (r === 'CUSTOMER' && myActiveCount > 0) {
      return { count: myActiveCount, color: 'bg-emerald-100 text-emerald-700' };
    }
    if (r === 'STAFF' && liveCount > 0) {
      return { count: liveCount, color: 'bg-blue-600 text-white' };
    }
    if ((r === 'BRANCH_MANAGER' || r === 'SUPER_ADMIN') && pendingRefundCount > 0) {
      return { count: pendingRefundCount, color: 'bg-rose-500 text-white' };
    }
    return null;
  };

  const activeMeta = ROLE_UI_META[role];
  const displayUserName = currentUser?.fullName || customerProfile.name;
  const busy = isSyncing || isLoading;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      {/* Row 1: Brand + 5-Role Switcher + Auth / Scope Controls */}
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 text-white shadow-sm shadow-emerald-500/20">
            <Activity className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                SportHub<span className="text-emerald-600">Pro</span>
              </span>
              <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 2xl:inline-flex">
                5-Role RBAC
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-500 xl:block">
              Hệ thống Quản lý & Đặt lịch Sân tập Thể thao
            </p>
          </div>
        </div>

        {/* 5-Role Demo Quick-Login Switcher */}
        <nav
          aria-label="Chuyển vai trò RBAC"
          className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1 lg:order-2 lg:w-auto"
        >
          {ROLE_ORDER.map((roleId) => {
            const cfg = ROLE_CONFIG[roleId];
            const ui = ROLE_UI_META[roleId];
            const active = role === roleId;
            const badge = getRoleBadge(roleId);
            const isSwitchingThis = switchingRole === roleId;
            const demoAccount = roleId === 'GUEST' ? null : demoAccounts[roleId];
            const tooltip = demoAccount
              ? `${cfg.label} (${demoAccount.phone}) — ${cfg.description}`
              : `${cfg.label} — ${cfg.description}`;

            return (
              <button
                key={roleId}
                type="button"
                disabled={switchingRole !== null || isSyncing}
                title={tooltip}
                onClick={() => void handleRoleSwitch(roleId)}
                className={`flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all disabled:cursor-wait ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/90'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 disabled:opacity-60'
                }`}
              >
                <span className={active ? ui.accentText : 'text-slate-400'}>
                  {isSwitchingThis ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  ) : (
                    ui.icon
                  )}
                </span>
                <span className="hidden xl:inline">{ui.displayLabel}</span>
                <span className="xl:hidden">{ui.compactLabel}</span>
                {badge && (
                  <span
                    className={`tabular-nums inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${badge.color}`}
                  >
                    {badge.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Live Sync Status + Refresh + Clock + Role-specific Identity / Scope */}
        <div className="order-2 flex items-center gap-2 lg:order-3">
          {/* Live Connection Indicator & Manual Refresh */}
          <div className="flex items-center gap-1">
            <span
              title={
                apiError
                  ? `Lỗi kết nối: ${apiError}`
                  : busy
                    ? 'Đang đồng bộ dữ liệu thực từ máy chủ TiDB Cloud'
                    : 'Đã kết nối trực tiếp máy chủ FastAPI + TiDB Cloud'
              }
              className={`hidden items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-bold sm:inline-flex ${
                apiError
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : busy
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50/70 text-emerald-700'
              }`}
            >
              {apiError ? (
                <>
                  <WifiOff className="h-3 w-3" />
                  <span className="hidden xl:inline">Mất kết nối</span>
                </>
              ) : busy ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span className="hidden xl:inline">Đang đồng bộ</span>
                </>
              ) : (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <Wifi className="h-3 w-3 xl:hidden" />
                  <span className="hidden xl:inline">Live</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={busy}
              title="Làm mới dữ liệu"
              aria-label="Làm mới dữ liệu"
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-wait disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin text-emerald-600' : ''}`} />
            </button>
          </div>

          <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 2xl:flex">
            <Clock className="h-3.5 w-3.5 text-blue-600" />
            <span className="tabular-nums font-semibold text-slate-800">{clock}</span>
          </div>

          {/* GUEST: Prominent Login / Register button */}
          {role === 'GUEST' && (
            <button
              type="button"
              onClick={() =>
                onOpenAuthModal('Đăng nhập hoặc đăng ký nhanh để giữ chỗ và quản lý đơn đặt sân')
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
            >
              <LogIn className="h-3.5 w-3.5" />
              Đăng nhập / Đăng ký
            </button>
          )}

          {/* CUSTOMER: Real User Name + Logout */}
          {role === 'CUSTOMER' && (
            <div className="flex items-center gap-2">
              <div
                title={
                  currentUser
                    ? `${currentUser.fullName} • ${currentUser.phone}${currentUser.membershipTier ? ` (${currentUser.membershipTier})` : ''}`
                    : displayUserName
                }
                className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="max-w-[140px] truncate font-bold text-slate-800">
                  {displayUserName}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void logoutToGuest()}
                title="Đăng xuất về chế độ Khách chưa đăng nhập"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          )}

          {/* STAFF / BRANCH_MANAGER: Real User Name + Locked single-facility scope badge */}
          {(role === 'STAFF' || role === 'BRANCH_MANAGER') && (
            <div className="flex items-center gap-1.5">
              {currentUser?.fullName && (
                <div
                  title={`${currentUser.fullName} (${currentUser.phone})`}
                  className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 md:flex"
                >
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span className="max-w-[120px] truncate">{currentUser.fullName}</span>
                </div>
              )}
              {assignedFacility && (
                <div
                  title={
                    role === 'STAFF'
                      ? `Phạm vi bị khóa: Nhân viên trực sân chỉ xem và thao tác tại ${assignedFacility.name}.`
                      : `Phạm vi bị khóa: Quản lý cơ sở chỉ quản trị dữ liệu thuộc ${assignedFacility.name}.`
                  }
                  className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-1.5 text-xs font-semibold text-blue-900"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span className="hidden text-blue-700 sm:inline">
                    {role === 'STAFF' ? 'Cơ sở trực:' : 'Cơ sở quản lý:'}
                  </span>
                  <span className="font-extrabold">{assignedFacility.shortName}</span>
                </div>
              )}
            </div>
          )}

          {/* SUPER_ADMIN: Real User Name + All-system badge + interactive facility scope dropdown */}
          {role === 'SUPER_ADMIN' && (
            <div className="flex items-center gap-2">
              {currentUser?.fullName && (
                <span
                  title={`${currentUser.fullName} (${currentUser.phone})`}
                  className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 xl:inline-flex"
                >
                  <UserCheck className="h-3.5 w-3.5 text-amber-600" />
                  <span className="max-w-[120px] truncate">{currentUser.fullName}</span>
                </span>
              )}
              <span className="hidden items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 sm:inline-flex">
                <Globe className="h-3.5 w-3.5 text-amber-600" />
                Toàn hệ thống
              </span>
              <div className="relative flex items-center">
                <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
                <select
                  aria-label="Lọc phạm vi cơ sở"
                  value={adminFacilityFilter}
                  onChange={(e) => setAdminFacilityFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs font-bold text-slate-800 outline-none transition hover:border-amber-300 focus:border-amber-500"
                >
                  <option value="ALL">Tất cả cơ sở ({facilities.length})</option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.shortName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Compact Permission / Scope Strip + Active Navigation Tabs */}
      <div className="border-t border-slate-100 bg-slate-50/80">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          {/* Active Navigation Tabs from roleConfig.allowedTabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {roleConfig.allowedTabs.map((tab) => {
              const meta = APP_TAB_META[tab];
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span>{meta.label}</span>
                  {tab === 'MY_BOOKINGS' && myActiveCount > 0 && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {myActiveCount}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Locked "Đơn của tôi" tab for GUEST */}
            {role === 'GUEST' && (
              <button
                type="button"
                title="Đăng nhập để xem & quản lý đơn của bạn"
                onClick={() =>
                  onOpenAuthModal('Đăng nhập để xem lịch sử đặt sân, đổi lịch hoặc hủy đơn hoàn cọc')
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-100/80 px-3 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Đơn của tôi</span>
              </button>
            )}
          </div>

          {/* Scope badge + Role description */}
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${activeMeta.badgeBg}`}
            >
              <ShieldCheck className="h-3 w-3" />
              {roleConfig.scopeBadge}
            </span>
            <p className="hidden truncate text-xs text-slate-500 md:block lg:max-w-[520px]">
              {roleConfig.description}
            </p>
          </div>
        </div>
      </div>

      {/* Live API Error Banner */}
      {apiError && (
        <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 sm:px-6">
          <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{apiError}</span>
            </div>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={busy}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
            >
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
              Thử lại
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
