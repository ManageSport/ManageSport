import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { ROLE_CONFIG, type RoleConfig } from '../config/roleConfig';
import {
  clearAuthTokens,
  getFriendlyErrorMessage,
  hasAuthTokens,
  isApiError,
  setOnAuthLost,
} from '../services/apiClient';
import {
  sportHubApi,
  type ApiAssignedFacility,
  type ApiAuthUser,
  type ApiUser,
} from '../services/sportHubApi';
import type { CurrentUserProfile, UserRole } from '../types';

export type AuthModalMode = 'login' | 'register';

export interface AssignedFacility {
  facilityId: string;
  facilityName: string;
  roleInFacility: string;
}

export interface AuthUser extends CurrentUserProfile {
  assignedFacilities: AssignedFacility[];
  permissions: string[];
}

export interface AuthLoginResult {
  ok: boolean;
  error?: string;
  role?: UserRole;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
}

export interface AuthRegisterParams {
  fullName: string;
  phone: string;
  email?: string;
  password: string;
  rememberMe?: boolean;
}

export interface AuthUpdateProfileParams {
  fullName?: string;
  email?: string;
  oldPassword?: string;
  newPassword?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  role: UserRole;
  roleConfig: RoleConfig;
  isAuthenticated: boolean;
  isInitializing: boolean;
  assignedFacilities: AssignedFacility[];
  permissions: string[];
  hasPermission: (perm: string) => boolean;
  canAccessFacility: (facilityId: string) => boolean;
  login: (
    identifier: string,
    password: string,
    rememberMe?: boolean,
  ) => Promise<AuthLoginResult>;
  register: (params: AuthRegisterParams) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfile: (params: AuthUpdateProfileParams) => Promise<AuthActionResult>;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  authModalReason: string | undefined;
  openAuthModal: (mode?: AuthModalMode, reason?: string) => void;
  closeAuthModal: () => void;
}

export function mapBackendRoleToUserRole(backendRole?: string | null): UserRole {
  const upper = (backendRole || '').trim().toUpperCase();
  if (upper === 'ADMIN' || upper === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (upper === 'MANAGER' || upper === 'BRANCH_MANAGER') return 'BRANCH_MANAGER';
  if (upper === 'STAFF') return 'STAFF';
  if (upper === 'CUSTOMER') return 'CUSTOMER';
  return 'GUEST';
}

function normalizeAssignedFacilities(
  rawList?: ApiAssignedFacility[] | null,
): AssignedFacility[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((f) => ({
    facilityId: String(f.facility_id),
    facilityName: f.facility_name,
    roleInFacility: f.role_in_facility,
  }));
}

export function normalizeAuthUser(u: ApiAuthUser | ApiUser): AuthUser {
  const mappedRole = mapBackendRoleToUserRole(u.role);
  const assignedFacilities = normalizeAssignedFacilities(u.assigned_facilities);
  const permissions = Array.isArray(u.permissions)
    ? u.permissions.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];
  const primaryFacilityId =
    u.facility_id != null
      ? String(u.facility_id)
      : assignedFacilities[0]?.facilityId ?? null;

  return {
    userId: u.user_id,
    fullName: u.full_name,
    phone: u.phone,
    email: u.email,
    role: mappedRole,
    backendRole: u.role,
    membershipTier: u.membership_tier,
    facilityId: primaryFacilityId,
    status: u.status,
    assignedFacilities,
    permissions,
  };
}

function formatAuthError(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    return getFriendlyErrorMessage(
      error.status,
      error.code,
      error.rawMessage ?? error.message,
    );
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(() => hasAuthTokens());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [authModalReason, setAuthModalReason] = useState<string | undefined>(undefined);

  const role: UserRole = user?.role ?? 'GUEST';
  const roleConfig: RoleConfig = ROLE_CONFIG[role];
  const isAuthenticated = user !== null && role !== 'GUEST';
  const assignedFacilities = useMemo<AssignedFacility[]>(
    () => user?.assignedFacilities ?? [],
    [user],
  );
  const permissions = useMemo<string[]>(() => user?.permissions ?? [], [user]);

  const clearSessionState = useCallback(() => {
    setUser(null);
  }, []);

  // Register primary auth-lost callback so expired/revoked tokens immediately drop to GUEST
  useEffect(() => {
    setOnAuthLost(() => {
      clearSessionState();
    });
    return () => {
      setOnAuthLost(null);
    };
  }, [clearSessionState]);

  // Verify persisted tokens on mount via GET /api/v1/users/me
  useEffect(() => {
    let cancelled = false;

    const verifySession = async () => {
      if (!hasAuthTokens()) {
        setIsInitializing(false);
        return;
      }
      setIsInitializing(true);
      try {
        const me = await sportHubApi.getMe();
        if (cancelled) return;
        setUser(normalizeAuthUser(me));
      } catch {
        clearAuthTokens();
        if (!cancelled) {
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    };

    void verifySession();
    return () => {
      cancelled = true;
    };
  }, []);

  const hasPermission = useCallback(
    (perm: string): boolean => {
      const normalized = perm.trim();
      if (!normalized || !isAuthenticated) return false;
      return permissions.includes(normalized);
    },
    [isAuthenticated, permissions],
  );

  const canAccessFacility = useCallback(
    (facilityId: string): boolean => {
      if (!isAuthenticated) return false;
      if (role === 'SUPER_ADMIN') return true;
      if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
        const target = String(facilityId);
        if (assignedFacilities.length > 0) {
          return assignedFacilities.some((f) => f.facilityId === target);
        }
        return user?.facilityId === target;
      }
      return false;
    },
    [isAuthenticated, role, assignedFacilities, user],
  );

  const openAuthModal = useCallback((mode: AuthModalMode = 'login', reason?: string) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthModalReason(undefined);
  }, []);

  const login = useCallback(
    async (
      identifier: string,
      password: string,
      rememberMe = true,
    ): Promise<AuthLoginResult> => {
      try {
        const res = await sportHubApi.login(
          {
            identifier: identifier.trim(),
            password,
          },
          {
            persistTokens: true,
            rememberMe,
          },
        );
        const normalized = normalizeAuthUser(res.user);
        setUser(normalized);
        setAuthModalOpen(false);
        setAuthModalReason(undefined);
        return { ok: true, role: normalized.role };
      } catch (error) {
        return {
          ok: false,
          error: formatAuthError(error, 'Đăng nhập thất bại. Vui lòng thử lại.'),
        };
      }
    },
    [],
  );

  const register = useCallback(
    async (params: AuthRegisterParams): Promise<AuthActionResult> => {
      try {
        const res = await sportHubApi.register(
          {
            full_name: params.fullName.trim(),
            phone: params.phone.trim(),
            email: params.email?.trim() || null,
            password: params.password,
          },
          {
            persistTokens: true,
            rememberMe: params.rememberMe ?? true,
          },
        );
        const normalized = normalizeAuthUser(res.user);
        setUser(normalized);
        setAuthModalOpen(false);
        setAuthModalReason(undefined);
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: formatAuthError(error, 'Đăng ký tài khoản thất bại. Vui lòng thử lại.'),
        };
      }
    },
    [],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      if (hasAuthTokens()) {
        await sportHubApi.logout();
      } else {
        clearAuthTokens();
      }
    } catch {
      clearAuthTokens();
    } finally {
      clearSessionState();
    }
  }, [clearSessionState]);

  const refreshUser = useCallback(async (): Promise<void> => {
    if (!hasAuthTokens()) {
      clearSessionState();
      return;
    }
    try {
      const me = await sportHubApi.getMe();
      setUser(normalizeAuthUser(me));
    } catch {
      clearAuthTokens();
      clearSessionState();
    }
  }, [clearSessionState]);

  const updateProfile = useCallback(
    async (params: AuthUpdateProfileParams): Promise<AuthActionResult> => {
      try {
        const updated = await sportHubApi.updateMe({
          ...(params.fullName !== undefined ? { full_name: params.fullName.trim() } : {}),
          ...(params.email !== undefined ? { email: params.email.trim() || null } : {}),
          ...(params.oldPassword !== undefined ? { old_password: params.oldPassword } : {}),
          ...(params.newPassword !== undefined ? { new_password: params.newPassword } : {}),
        });
        setUser(normalizeAuthUser(updated));
        await refreshUser();
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: formatAuthError(error, 'Không thể cập nhật thông tin tài khoản.'),
        };
      }
    },
    [refreshUser],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      role,
      roleConfig,
      isAuthenticated,
      isInitializing,
      assignedFacilities,
      permissions,
      hasPermission,
      canAccessFacility,
      login,
      register,
      logout,
      refreshUser,
      updateProfile,
      authModalOpen,
      authModalMode,
      authModalReason,
      openAuthModal,
      closeAuthModal,
    }),
    [
      user,
      role,
      roleConfig,
      isAuthenticated,
      isInitializing,
      assignedFacilities,
      permissions,
      hasPermission,
      canAccessFacility,
      login,
      register,
      logout,
      refreshUser,
      updateProfile,
      authModalOpen,
      authModalMode,
      authModalReason,
      openAuthModal,
      closeAuthModal,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
