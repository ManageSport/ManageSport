import React, { useEffect } from 'react';
import { ArrowLeft, Building2, Loader2, Lock, LogIn, ShieldAlert } from 'lucide-react';
import { ROLE_CONFIG } from '../../config/roleConfig';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types';

export interface AccessDenied403Props {
  allowedRoles?: UserRole[];
  requiredPermission?: string;
  requiredFacilityId?: string;
  title?: string;
  description?: string;
  onFallbackHome?: () => void;
}

export const AccessDenied403: React.FC<AccessDenied403Props> = ({
  allowedRoles,
  requiredPermission,
  requiredFacilityId,
  title = '403 — Không có quyền truy cập',
  description,
  onFallbackHome,
}) => {
  const { role, roleConfig, isAuthenticated, openAuthModal } = useAuth();

  const requiredRoleLabels =
    allowedRoles && allowedRoles.length > 0
      ? allowedRoles.map((r) => ROLE_CONFIG[r]?.shortLabel ?? r).join(', ')
      : null;

  const computedDescription =
    description ??
    (requiredFacilityId
      ? 'Tài khoản của bạn không được phân công quyền vận hành hoặc quản trị tại cơ sở này.'
      : requiredPermission
        ? `Chức năng này yêu cầu quyền hạn "${requiredPermission}" mà vai trò hiện tại của bạn chưa được cấp.`
        : requiredRoleLabels
          ? `Khu vực này chỉ dành cho vai trò: ${requiredRoleLabels}.`
          : 'Bạn không có quyền truy cập vào trang hoặc thao tác này.');

  return (
    <div className="mx-auto my-8 max-w-xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
          {requiredFacilityId ? (
            <Building2 className="h-6 w-6" />
          ) : (
            <ShieldAlert className="h-6 w-6" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-rose-700">
            HTTP 403 Forbidden
          </div>
          <h2 className="mt-2 text-lg font-bold text-slate-900 sm:text-xl">{title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{computedDescription}</p>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Vai trò hiện tại:{' '}
                <strong className="font-semibold text-slate-900">
                  {roleConfig.label} ({role})
                </strong>
              </span>
              {requiredRoleLabels && (
                <span>
                  Yêu cầu:{' '}
                  <strong className="font-semibold text-slate-900">{requiredRoleLabels}</strong>
                </span>
              )}
              {requiredPermission && (
                <span>
                  Quyền:{' '}
                  <code className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-800">
                    {requiredPermission}
                  </code>
                </span>
              )}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={() => openAuthModal('login', 'Vui lòng đăng nhập bằng tài khoản có quyền truy cập.')}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <LogIn className="h-4 w-4" />
                Đăng nhập tài khoản
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (onFallbackHome) {
                    onFallbackHome();
                  } else if (typeof window !== 'undefined') {
                    window.location.hash = '';
                  }
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
                Về trang chính của {roleConfig.shortLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  requiredPermission?: string;
  requiredFacilityId?: string;
  children: React.ReactNode;
  onFallbackHome?: () => void;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  allowedRoles,
  requiredPermission,
  requiredFacilityId,
  children,
  onFallbackHome,
}) => {
  const {
    role,
    isAuthenticated,
    isInitializing,
    hasPermission,
    canAccessFacility,
    openAuthModal,
  } = useAuth();

  const guestAllowed =
    Boolean(allowedRoles && allowedRoles.includes('GUEST')) &&
    !requiredPermission &&
    !requiredFacilityId;

  const requiresAuth = !guestAllowed;
  const needsLogin = !isInitializing && requiresAuth && !isAuthenticated;

  useEffect(() => {
    if (needsLogin) {
      openAuthModal('login', 'Vui lòng đăng nhập để truy cập khu vực này.');
    }
  }, [needsLogin, openAuthModal]);

  if (isInitializing) {
    return (
      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
        <p className="text-sm font-medium text-slate-600">Đang xác thực phiên đăng nhập...</p>
      </div>
    );
  }

  if (needsLogin) {
    return (
      <div className="mx-auto my-8 max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900">Yêu cầu đăng nhập</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Vui lòng đăng nhập tài khoản SportHub để tiếp tục truy cập khu vực này.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => openAuthModal('login', 'Vui lòng đăng nhập để truy cập khu vực này.')}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <LogIn className="h-4 w-4" />
            Đăng nhập ngay
          </button>
          {onFallbackHome && (
            <button
              type="button"
              onClick={onFallbackHome}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </button>
          )}
        </div>
      </div>
    );
  }

  const roleOk = !allowedRoles || allowedRoles.length === 0 || allowedRoles.includes(role);
  const permOk = !requiredPermission || hasPermission(requiredPermission);
  const facilityOk = !requiredFacilityId || canAccessFacility(requiredFacilityId);

  if (!roleOk || !permOk || !facilityOk) {
    return (
      <AccessDenied403
        allowedRoles={!roleOk ? allowedRoles : undefined}
        requiredPermission={!permOk ? requiredPermission : undefined}
        requiredFacilityId={!facilityOk ? requiredFacilityId : undefined}
        onFallbackHome={onFallbackHome}
      />
    );
  }

  return <>{children}</>;
};

export interface PermissionGuardProps {
  permission?: string;
  allowedRoles?: UserRole[];
  facilityId?: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  permission,
  allowedRoles,
  facilityId,
  fallback = null,
  children,
}) => {
  const { role, hasPermission, canAccessFacility } = useAuth();

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    return <>{fallback}</>;
  }
  if (permission && !hasPermission(permission)) {
    return <>{fallback}</>;
  }
  if (facilityId && !canAccessFacility(facilityId)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
};
