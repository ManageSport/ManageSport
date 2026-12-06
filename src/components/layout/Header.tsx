import React, { useEffect, useMemo, useState } from 'react';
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
  UserCog,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { APP_TAB_META, type AppTab } from '../../config/roleConfig';
import { useAuth } from '../../contexts/AuthContext';
import { useSportHub } from '../../context/SportHubContext';
import type { UserRole } from '../../types';

interface HeaderProps {
  onOpenProfileModal: () => void;
  onSelectTab?: (tab: AppTab) => void;
}

const ROLE_UI_META: Record<
  UserRole,
  {
    displayLabel: string;
    icon: React.ReactNode;
    badgeBg: string;
  }
> = {
  GUEST: {
    displayLabel: 'Khách chưa đăng nhập',
    icon: <Eye className="h-3.5 w-3.5" />,
    badgeBg: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  CUSTOMER: {
    displayLabel: 'Khách hàng',
    icon: <CalendarCheck2 className="h-3.5 w-3.5" />,
    badgeBg: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  STAFF: {
    displayLabel: 'Nhân viên trực sân',
    icon: <ClipboardCheck className="h-3.5 w-3.5" />,
    badgeBg: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  BRANCH_MANAGER: {
    displayLabel: 'Quản lý cơ sở',
    icon: <BarChart3 className="h-3.5 w-3.5" />,
    badgeBg: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  SUPER_ADMIN: {
    displayLabel: 'Chủ hệ thống',
    icon: <Crown className="h-3.5 w-3.5" />,
    badgeBg: 'border-amber-200 bg-amber-50 text-amber-800',
  },
};

const HEADER_TAB_LABELS: Partial<Record<AppTab, string>> = {
  EXPLORE_BOOK: 'Khám phá sân & Lịch trống',
  MY_BOOKINGS: 'Đơn của tôi',
  ONSITE_OPS: 'Điều phối sân & POS',
  BRANCH_OVERVIEW: 'Tổng quan',
  COURTS_AND_PRICING: 'Sân & Bảng giá',
  STAFF_AND_AUDIT: 'Nhân sự & Audit Log',
  SYSTEM_ADMIN: 'Quản trị hệ thống',
};

export const Header: React.FC<HeaderProps> = ({ onOpenProfileModal, onSelectTab }) => {
  const { openAuthModal } = useAuth();
  const {
    role,
    roleConfig,
    currentUser,
    isAuthenticated,
    assignedFacilities,
    activeTab,
    setActiveTab,
    assignedFacilityId,
    setAssignedFacilityId,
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

  const [dismissedApiError, setDismissedApiError] = useState<string | null>(null);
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

  useEffect(() => {
    if (!apiError) {
      setDismissedApiError(null);
    } else if (dismissedApiError && dismissedApiError !== apiError) {
      setDismissedApiError(null);
    }
  }, [apiError, dismissedApiError]);

  const handleTabClick = (tab: AppTab) => {
    if (onSelectTab) {
      onSelectTab(tab);
    } else {
      setActiveTab(tab);
    }
  };

  const handleManualRefresh = () => {
    if (isSyncing || isLoading) return;
    setDismissedApiError(null);
    void refreshAllData();
  };

  // Resolve scoped facilities strictly from assignedFacilities for STAFF / BRANCH_MANAGER
  const scopedFacilities = useMemo(() => {
    if (assignedFacilities.length > 0) {
      return assignedFacilities.map((af) => {
        const matched = facilities.find((f) => f.id === af.facilityId);
        return {
          id: af.facilityId,
          name: matched?.name ?? af.facilityName,
          shortName: matched?.shortName ?? af.facilityName,
        };
      });
    }
    const fallback = facilities.find((f) => f.id === assignedFacilityId) ?? facilities[0];
    return fallback
      ? [{ id: fallback.id, name: fallback.name, shortName: fallback.shortName }]
      : [];
  }, [assignedFacilities, facilities, assignedFacilityId]);

  const activeScopedFacility =
    scopedFacilities.find((f) => f.id === assignedFacilityId) ?? scopedFacilities[0];

  const liveCount = bookings.filter((b) => {
    if (b.status !== 'CHECKED_IN') return false;
    if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
      return b.facilityId === assignedFacilityId;
    }
    return true;
  }).length;

  const myActiveCount = bookings.filter(
    (b) =>
      b.isMine &&
      (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN' || b.status === 'HOLDING')
  ).length;

  const activeMeta = ROLE_UI_META[role];
  const displayUserName = currentUser?.fullName || customerProfile.name;
  const busy = isSyncing || isLoading;
  const showApiErrorBanner = Boolean(apiError && dismissedApiError !== apiError);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      {/* Row 1: Brand + Role/Scope Identity + Auth Controls */}
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={() => handleTabClick(roleConfig.defaultTab)}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 text-white shadow-sm shadow-emerald-500/20">
            <Activity className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                SportHub<span className="text-emerald-600">Pro</span>
              </span>
              <span
                className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold sm:inline-flex ${activeMeta.badgeBg}`}
              >
                {activeMeta.icon}
                {activeMeta.displayLabel}
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-500 lg:block">
              Hệ thống Quản lý & Đặt lịch Sân tập Thể thao
            </p>
          </div>
        </button>

        {/* Right Controls: Live Sync Status + Refresh + Clock + Role-specific Identity / Scope + Auth */}
        <div className="flex flex-wrap items-center gap-2">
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

          {/* STAFF: Locked facility badge (or restricted dropdown if assigned to multiple facilities) */}
          {role === 'STAFF' && activeScopedFacility && (
            scopedFacilities.length > 1 ? (
              <div className="relative flex items-center">
                <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-blue-600" />
                <select
                  aria-label="Chọn cơ sở trực được phân công"
                  value={activeScopedFacility.id}
                  onChange={(e) => setAssignedFacilityId(e.target.value)}
                  className="rounded-xl border border-blue-200 bg-blue-50/80 py-1.5 pr-3 pl-8 text-xs font-bold text-blue-900 outline-none transition focus:border-blue-500"
                >
                  {scopedFacilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      Nhân viên trực sân — {f.shortName}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div
                title={`Phạm vi bị khóa: Nhân viên trực sân chỉ xem và thao tác tại ${activeScopedFacility.name}.`}
                className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-1.5 text-xs font-semibold text-blue-900"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span className="hidden text-blue-700 md:inline">Nhân viên trực sân —</span>
                <span className="font-extrabold">{activeScopedFacility.shortName}</span>
              </div>
            )
          )}

          {/* BRANCH_MANAGER: Facility badge or dropdown restricted strictly to assignedFacilities */}
          {role === 'BRANCH_MANAGER' && activeScopedFacility && (
            scopedFacilities.length > 1 ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-800 xl:inline-flex">
                  <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
                  Quản lý cơ sở
                </span>
                <div className="relative flex items-center">
                  <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-indigo-600" />
                  <select
                    aria-label="Chọn cơ sở phụ trách"
                    value={activeScopedFacility.id}
                    onChange={(e) => setAssignedFacilityId(e.target.value)}
                    className="rounded-xl border border-indigo-200 bg-white py-1.5 pr-3 pl-8 text-xs font-bold text-slate-800 outline-none transition hover:border-indigo-300 focus:border-indigo-500"
                  >
                    {scopedFacilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.shortName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div
                title={`Phạm vi bị khóa: Quản lý cơ sở chỉ quản trị dữ liệu thuộc ${activeScopedFacility.name}.`}
                className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-900"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                <span className="hidden text-indigo-700 md:inline">Quản lý cơ sở —</span>
                <span className="font-extrabold">{activeScopedFacility.shortName}</span>
              </div>
            )
          )}

          {/* SUPER_ADMIN: All-system badge + interactive all-branch dropdown */}
          {role === 'SUPER_ADMIN' && (
            <div className="flex items-center gap-2">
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

          {/* GUEST: Prominent Login / Register button */}
          {role === 'GUEST' && (
            <button
              type="button"
              onClick={() =>
                openAuthModal(
                  'login',
                  'Đăng nhập hoặc đăng ký nhanh để giữ chỗ và quản lý đơn đặt sân'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
            >
              <LogIn className="h-3.5 w-3.5" />
              Đăng nhập / Đăng ký
            </button>
          )}

          {/* AUTHENTICATED USERS: User Badge + Profile Button + Logout */}
          {isAuthenticated && (
            <div className="flex items-center gap-1.5">
              <div
                title={
                  currentUser
                    ? `${currentUser.fullName} • ${currentUser.phone}${currentUser.membershipTier ? ` (${currentUser.membershipTier})` : ''}`
                    : displayUserName
                }
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="max-w-[140px] truncate font-bold text-slate-800">
                  {displayUserName}
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenProfileModal}
                title="Hồ sơ cá nhân & Đổi mật khẩu"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <UserCog className="h-3.5 w-3.5" />
                <span className={role === 'CUSTOMER' ? 'inline' : 'hidden xl:inline'}>
                  Hồ sơ cá nhân
                </span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void logoutToGuest()}
                title="Đăng xuất tài khoản"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Role-Based Navigation Tabs + Scope Strip */}
      <div className="border-t border-slate-100 bg-slate-50/80">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          {/* Active Navigation Tabs from roleConfig.allowedTabs */}
          <nav aria-label="Điều hướng chính" className="flex flex-wrap items-center gap-1.5">
            {roleConfig.allowedTabs.map((tab) => {
              const label = HEADER_TAB_LABELS[tab] ?? APP_TAB_META[tab].label;
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => handleTabClick(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  {tab === 'MY_BOOKINGS' && myActiveCount > 0 && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {myActiveCount}
                    </span>
                  )}
                  {tab === 'ONSITE_OPS' && liveCount > 0 && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {liveCount}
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
                  openAuthModal(
                    'login',
                    'Đăng nhập để xem lịch sử đặt sân, đổi lịch hoặc hủy đơn hoàn cọc'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-100/80 px-3 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Đơn của tôi</span>
              </button>
            )}
          </nav>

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

      {/* Dismissable Live API Error Banner */}
      {showApiErrorBanner && (
        <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 sm:px-6">
          <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{apiError}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                Thử lại
              </button>
              <button
                type="button"
                onClick={() => setDismissedApiError(apiError)}
                aria-label="Ẩn thông báo lỗi"
                className="rounded-lg p-1 text-rose-500 transition hover:bg-rose-100 hover:text-rose-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
