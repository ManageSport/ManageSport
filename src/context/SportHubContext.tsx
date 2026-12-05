import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type {
  ActivityLog,
  Booking,
  Court,
  CourtPricing,
  Facility,
  MaintenanceBlock,
  PendingGuestSelection,
  PosProduct,
  PromoCode,
  StaffMember,
  StaffRole,
  SystemPolicy,
  UserRole,
} from '../types';
import { ROLE_CONFIG } from '../config/roleConfig';
import type { AppTab, RoleConfig } from '../config/roleConfig';
import {
  createInitialBookings,
  createInitialLogs,
  createInitialMaintenanceBlocks,
  FACILITIES,
  INITIAL_COURTS,
  INITIAL_POS_PRODUCTS,
  INITIAL_STAFF_MEMBERS,
  INITIAL_SYSTEM_POLICY,
  PROMO_CODES,
} from '../data/mockData';
import {
  calculatePriceBreakdown,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
  getRefundPolicyEvaluation,
  isRangeAvailable,
} from '../utils/timeAndPrice';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface CustomerProfile {
  name: string;
  phone: string;
}

export interface SportHubContextValue {
  // RBAC & Navigation
  role: UserRole;
  roleConfig: RoleConfig;
  setRole: (role: UserRole) => void;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  assignedFacilityId: string;
  setAssignedFacilityId: (facilityId: string) => void;
  adminFacilityFilter: 'ALL' | string;
  setAdminFacilityFilter: (filter: 'ALL' | string) => void;

  // Guest / Customer auth simulation
  customerProfile: CustomerProfile;
  pendingGuestSelection: PendingGuestSelection | null;
  setPendingGuestSelection: (selection: PendingGuestSelection | null) => void;
  loginAsCustomer: (name?: string, phone?: string) => void;
  logoutToGuest: () => void;

  // Core data
  facilities: Facility[];
  courts: Court[];
  bookings: Booking[];
  maintenanceBlocks: MaintenanceBlock[];
  posProducts: PosProduct[];
  promoCodes: PromoCode[];
  staffMembers: StaffMember[];
  systemPolicy: SystemPolicy;
  logs: ActivityLog[];
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Customer actions
  createHoldBookings: (params: {
    courtId: string;
    dates: string[];
    startSlot: number;
    slotCount: number;
    customerName: string;
    customerPhone: string;
    promo?: PromoCode | null;
    depositPercent: number;
    isRecurring?: boolean;
  }) => Booking[];
  confirmHoldBookings: (bookingIds: string[]) => void;
  releaseHoldBookings: (bookingIds: string[]) => void;
  cancelBooking: (bookingId: string) => void;
  rescheduleBooking: (
    bookingId: string,
    newCourtId: string,
    newDate: string,
    newStartSlot: number,
    newSlotCount: number
  ) => { ok: boolean; error?: string };

  // Staff actions
  createWalkInBooking: (params: {
    courtId: string;
    date: string;
    startSlot: number;
    slotCount: number;
    customerName: string;
    customerPhone: string;
    autoCheckIn: boolean;
  }) => { ok: boolean; booking?: Booking; error?: string };
  checkInBooking: (bookingId: string) => void;
  markNoShow: (bookingId: string) => void;
  moveBookingCourt: (bookingId: string, targetCourtId: string) => { ok: boolean; error?: string };
  extendBooking: (bookingId: string, extraSlots: number) => { ok: boolean; error?: string };
  addPosItem: (bookingId: string, productId: string) => void;
  removePosItem: (bookingId: string, productId: string) => void;
  checkoutBooking: (bookingId: string) => void;

  // Manager & Super Admin actions
  updateCourtPricing: (courtId: string, pricing: CourtPricing) => void;
  addMaintenanceBlock: (block: Omit<MaintenanceBlock, 'id'>) => void;
  removeMaintenanceBlock: (id: string) => void;
  markRefundProcessed: (bookingId: string) => void;
  addFacility: (facility: Omit<Facility, 'id'>) => Facility;
  addCourt: (court: Omit<Court, 'id'>) => Court;
  addPromoCode: (promo: PromoCode) => { ok: boolean; error?: string };
  removePromoCode: (code: string) => void;
  addStaffMember: (member: Omit<StaffMember, 'id'>) => StaffMember;
  toggleStaffActive: (staffId: string) => void;
  updateStaffRole: (staffId: string, newRole: StaffRole, facilityId?: string) => void;
  updateSystemPolicy: (policy: Partial<SystemPolicy>) => void;
}

const SportHubContext = createContext<SportHubContextValue | null>(null);

let codeCounter = 15;

function nextBookingCode(): string {
  const num = String(codeCounter++).padStart(2, '0');
  return `SH-2612-${num}`;
}

export const SportHubProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRoleState] = useState<UserRole>('CUSTOMER');
  const [activeTab, setActiveTabState] = useState<AppTab>(ROLE_CONFIG.CUSTOMER.defaultTab);
  const [assignedFacilityId, setAssignedFacilityIdState] = useState<string>('fac-1');
  const [adminFacilityFilterState, setAdminFacilityFilterState] = useState<'ALL' | string>('ALL');

  const [customerProfile, setCustomerProfile] = useState<CustomerProfile>({
    name: 'Nguyễn Minh Quân',
    phone: '0912 345 678',
  });
  const [pendingGuestSelection, setPendingGuestSelection] =
    useState<PendingGuestSelection | null>(null);

  const [facilities, setFacilities] = useState<Facility[]>(FACILITIES);
  const [courts, setCourts] = useState<Court[]>(INITIAL_COURTS);
  const [bookings, setBookings] = useState<Booking[]>(() => createInitialBookings());
  const [maintenanceBlocks, setMaintenanceBlocks] = useState<MaintenanceBlock[]>(() =>
    createInitialMaintenanceBlocks()
  );
  const [posProducts, setPosProducts] = useState<PosProduct[]>(INITIAL_POS_PRODUCTS);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>(PROMO_CODES);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>(INITIAL_STAFF_MEMBERS);
  const [systemPolicy, setSystemPolicy] = useState<SystemPolicy>(INITIAL_SYSTEM_POLICY);
  const [logs, setLogs] = useState<ActivityLog[]>(() => createInitialLogs());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const roleConfig = ROLE_CONFIG[role];

  const isSingleFacilityRole =
    role === 'STAFF' || role === 'BRANCH_MANAGER';

  const adminFacilityFilter: 'ALL' | string = isSingleFacilityRole
    ? assignedFacilityId
    : adminFacilityFilterState;

  const setRole = useCallback(
    (nextRole: UserRole) => {
      setRoleState(nextRole);
      setActiveTabState(ROLE_CONFIG[nextRole].defaultTab);
      if (nextRole === 'STAFF' || nextRole === 'BRANCH_MANAGER') {
        setAdminFacilityFilterState(assignedFacilityId);
      } else if (nextRole === 'SUPER_ADMIN') {
        setAdminFacilityFilterState('ALL');
      }
    },
    [assignedFacilityId]
  );

  const setActiveTab = useCallback(
    (tab: AppTab) => {
      if (!ROLE_CONFIG[role].allowedTabs.includes(tab)) {
        return;
      }
      setActiveTabState(tab);
    },
    [role]
  );

  const setAssignedFacilityId = useCallback(
    (facilityId: string) => {
      setAssignedFacilityIdState(facilityId);
      if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
        setAdminFacilityFilterState(facilityId);
      }
    },
    [role]
  );

  const setAdminFacilityFilter = useCallback(
    (filter: 'ALL' | string) => {
      if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
        setAdminFacilityFilterState(assignedFacilityId);
        return;
      }
      setAdminFacilityFilterState(filter);
    },
    [role, assignedFacilityId]
  );

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const appendLog = useCallback((entry: Omit<ActivityLog, 'id' | 'timestamp'>) => {
    setLogs((prev) => [
      {
        ...entry,
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
  }, []);

  const getManagerActor = useCallback(
    () =>
      role === 'SUPER_ADMIN'
        ? { role: 'SUPER_ADMIN' as UserRole, actor: 'Trần Minh Đức (Super Admin)' }
        : { role: 'BRANCH_MANAGER' as UserRole, actor: 'Quản lý cơ sở' },
    [role]
  );

  const loginAsCustomer = useCallback(
    (name?: string, phone?: string) => {
      const nextName = name?.trim() || customerProfile.name;
      const nextPhone = phone?.trim() || customerProfile.phone;
      setCustomerProfile({ name: nextName, phone: nextPhone });
      setRoleState('CUSTOMER');
      setActiveTabState('EXPLORE_BOOK');
      pushToast({
        type: 'success',
        title: `Xin chào, ${nextName}!`,
        description: pendingGuestSelection
          ? 'Đã đăng nhập — tiếp tục đặt khung giờ bạn vừa chọn.'
          : 'Đã chuyển sang tài khoản Khách hàng.',
      });
    },
    [customerProfile.name, customerProfile.phone, pendingGuestSelection, pushToast]
  );

  const logoutToGuest = useCallback(() => {
    setPendingGuestSelection(null);
    setRoleState('GUEST');
    setActiveTabState('EXPLORE_BOOK');
    pushToast({
      type: 'info',
      title: 'Đã đăng xuất',
      description: 'Bạn đang xem với vai trò Khách vãng lai (Guest).',
    });
  }, [pushToast]);

  const createHoldBookings = useCallback(
    (params: {
      courtId: string;
      dates: string[];
      startSlot: number;
      slotCount: number;
      customerName: string;
      customerPhone: string;
      promo?: PromoCode | null;
      depositPercent: number;
      isRecurring?: boolean;
    }): Booking[] => {
      const court = courts.find((c) => c.id === params.courtId);
      if (!court) return [];

      const recurringGroupId = params.isRecurring ? `rec-${Date.now()}` : undefined;
      const now = Date.now();
      const holdExpiresAt = now + systemPolicy.holdMinutes * 60 * 1000;
      const breakdown = calculatePriceBreakdown(
        court,
        params.startSlot,
        params.slotCount,
        params.promo
      );

      const newBookings: Booking[] = params.dates.map((date) => ({
        id: `bk-${now}-${Math.random().toString(36).slice(2, 6)}`,
        code: nextBookingCode(),
        facilityId: court.facilityId,
        courtId: court.id,
        date,
        startSlot: params.startSlot,
        slotCount: params.slotCount,
        customerName: params.customerName || customerProfile.name,
        customerPhone: params.customerPhone || customerProfile.phone,
        isMine: true,
        isRecurring: params.isRecurring,
        recurringGroupId,
        status: 'HOLDING',
        holdExpiresAt,
        courtPrice: breakdown.normalAmount + breakdown.peakAmount,
        lightingFee: breakdown.lightingAmount,
        discountAmount: breakdown.discountAmount,
        promoCode: params.promo?.code,
        totalCourtAmount: breakdown.finalAmount,
        depositPercent: params.depositPercent,
        depositPaid: 0,
        posItems: [],
        refundStatus: 'NONE',
        refundAmount: 0,
        createdAt: now,
        rescheduleCount: 0,
      }));

      setBookings((prev) => [...newBookings, ...prev]);
      appendLog({
        role: 'CUSTOMER',
        actor: params.customerName || customerProfile.name,
        action: params.isRecurring
          ? 'Giữ chỗ lịch định kỳ'
          : `Giữ chỗ ${systemPolicy.holdMinutes} phút`,
        detail: `${court.name} (${formatSlotRange(params.startSlot, params.slotCount)}) × ${newBookings.length} buổi — chờ thanh toán cọc`,
        category: 'BOOKING',
        facilityId: court.facilityId,
      });
      return newBookings;
    },
    [courts, systemPolicy.holdMinutes, customerProfile.name, customerProfile.phone, appendLog]
  );

  const confirmHoldBookings = useCallback(
    (bookingIds: string[]) => {
      const sample = bookings.find((b) => bookingIds.includes(b.id));
      setBookings((prev) =>
        prev.map((b) => {
          if (!bookingIds.includes(b.id)) return b;
          const depositPaid = Math.round((b.totalCourtAmount * b.depositPercent) / 100);
          return {
            ...b,
            status: 'CONFIRMED',
            depositPaid,
            holdExpiresAt: undefined,
          };
        })
      );
      appendLog({
        role: 'CUSTOMER',
        actor: sample?.customerName || customerProfile.name,
        action: 'Thanh toán cọc thành công',
        detail: `Xác nhận ${bookingIds.length} đơn đặt sân qua VietQR`,
        category: 'BOOKING',
        facilityId: sample?.facilityId,
      });
      pushToast({
        type: 'success',
        title: 'Đặt sân thành công!',
        description: `Đã xác nhận ${bookingIds.length} lịch đặt sân và cập nhật trạng thái trên lưới.`,
      });
    },
    [bookings, customerProfile.name, appendLog, pushToast]
  );

  const releaseHoldBookings = useCallback(
    (bookingIds: string[]) => {
      const sample = bookings.find((b) => bookingIds.includes(b.id));
      setBookings((prev) => prev.filter((b) => !bookingIds.includes(b.id)));
      appendLog({
        role: 'CUSTOMER',
        actor: 'Hệ thống giữ chỗ',
        action: 'Nhả slot giữ chỗ',
        detail: `Đã giải phóng ${bookingIds.length} slot hết hạn hoặc hủy thanh toán`,
        category: 'BOOKING',
        facilityId: sample?.facilityId,
      });
    },
    [bookings, appendLog]
  );

  const cancelBooking = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;

      const evalResult = getRefundPolicyEvaluation(target);
      const refundStatus =
        evalResult.tier === 'FULL_REFUND'
          ? 'PENDING_REFUND'
          : evalResult.tier === 'RESCHEDULE_ONLY'
            ? 'RESCHEDULE_CREDIT'
            : 'FORFEITED';

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: 'CANCELLED',
                refundStatus,
                refundAmount: evalResult.refundAmount,
              }
            : b
        )
      );

      appendLog({
        role: 'CUSTOMER',
        actor: target.customerName,
        action: 'Hủy đơn đặt sân',
        detail: `Hủy đơn ${target.code} — ${evalResult.label}`,
        category: evalResult.tier === 'FULL_REFUND' ? 'REFUND' : 'BOOKING',
        facilityId: target.facilityId,
      });

      pushToast({
        type: evalResult.tier === 'FULL_REFUND' ? 'info' : 'warning',
        title: `Đã hủy đơn ${target.code}`,
        description: evalResult.label,
      });
    },
    [bookings, appendLog, pushToast]
  );

  const rescheduleBooking = useCallback(
    (
      bookingId: string,
      newCourtId: string,
      newDate: string,
      newStartSlot: number,
      newSlotCount: number
    ): { ok: boolean; error?: string } => {
      const target = bookings.find((b) => b.id === bookingId);
      const court = courts.find((c) => c.id === newCourtId);
      if (!target || !court) return { ok: false, error: 'Không tìm thấy đơn hoặc sân.' };

      const available = isRangeAvailable(
        court,
        newDate,
        newStartSlot,
        newSlotCount,
        courts,
        bookings,
        maintenanceBlocks,
        bookingId
      );
      if (!available) {
        return {
          ok: false,
          error: 'Khung giờ mới đã có lịch khác hoặc bị khóa do sân ghép bận.',
        };
      }

      const breakdown = calculatePriceBreakdown(court, newStartSlot, newSlotCount, null);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                courtId: newCourtId,
                facilityId: court.facilityId,
                date: newDate,
                startSlot: newStartSlot,
                slotCount: newSlotCount,
                courtPrice: breakdown.normalAmount + breakdown.peakAmount,
                lightingFee: breakdown.lightingAmount,
                discountAmount: 0,
                totalCourtAmount: breakdown.finalAmount,
                rescheduleCount: b.rescheduleCount + 1,
              }
            : b
        )
      );

      appendLog({
        role: 'CUSTOMER',
        actor: target.customerName,
        action: 'Đổi lịch đặt sân',
        detail: `Đơn ${target.code} chuyển sang ${court.name} • ${newDate} (${formatSlotRange(newStartSlot, newSlotCount)})`,
        category: 'BOOKING',
        facilityId: court.facilityId,
      });

      pushToast({
        type: 'success',
        title: `Đã đổi lịch đơn ${target.code}`,
        description: `${court.name} • ${formatSlotRange(newStartSlot, newSlotCount)} (${newDate})`,
      });
      return { ok: true };
    },
    [bookings, courts, maintenanceBlocks, appendLog, pushToast]
  );

  const createWalkInBooking = useCallback(
    (params: {
      courtId: string;
      date: string;
      startSlot: number;
      slotCount: number;
      customerName: string;
      customerPhone: string;
      autoCheckIn: boolean;
    }): { ok: boolean; booking?: Booking; error?: string } => {
      const court = courts.find((c) => c.id === params.courtId);
      if (!court) return { ok: false, error: 'Không tìm thấy sân.' };

      const available = isRangeAvailable(
        court,
        params.date,
        params.startSlot,
        params.slotCount,
        courts,
        bookings,
        maintenanceBlocks
      );
      if (!available) {
        return { ok: false, error: 'Khung giờ này bị trùng hoặc khóa bởi sân liên kết.' };
      }

      const breakdown = calculatePriceBreakdown(court, params.startSlot, params.slotCount, null);
      const now = Date.now();
      const newBooking: Booking = {
        id: `bk-wi-${now}`,
        code: nextBookingCode(),
        facilityId: court.facilityId,
        courtId: court.id,
        date: params.date,
        startSlot: params.startSlot,
        slotCount: params.slotCount,
        customerName: params.customerName.trim() || 'Khách vãng lai',
        customerPhone: params.customerPhone.trim() || 'Tại quầy',
        isWalkIn: true,
        status: params.autoCheckIn ? 'CHECKED_IN' : 'CONFIRMED',
        courtPrice: breakdown.normalAmount + breakdown.peakAmount,
        lightingFee: breakdown.lightingAmount,
        discountAmount: 0,
        totalCourtAmount: breakdown.finalAmount,
        depositPercent: 0,
        depositPaid: 0,
        posItems: [],
        refundStatus: 'NONE',
        refundAmount: 0,
        createdAt: now,
        checkedInAt: params.autoCheckIn ? now : undefined,
        rescheduleCount: 0,
        notes: 'Khách vãng lai (Walk-in không cọc)',
      };

      setBookings((prev) => [newBooking, ...prev]);
      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy trực sân' : getManagerActor().actor,
        action: 'Tạo đơn Walk-in',
        detail: `${newBooking.code} • ${newBooking.customerName} tại ${court.name} (${formatSlotRange(params.startSlot, params.slotCount)})`,
        category: 'STAFF',
        facilityId: court.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã tạo đơn Walk-in ${newBooking.code}`,
        description: `${court.name} • ${params.autoCheckIn ? 'Đã Check-in ngay' : 'Đã giữ lịch'}`,
      });
      return { ok: true, booking: newBooking };
    },
    [courts, bookings, maintenanceBlocks, role, getManagerActor, appendLog, pushToast]
  );

  const checkInBooking = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      const court = courts.find((c) => c.id === target.courtId);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, status: 'CHECKED_IN', checkedInAt: Date.now() } : b
        )
      );
      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy trực sân' : getManagerActor().actor,
        action: 'Check-in nhận sân',
        detail: `Check-in ${target.code} (${target.customerName}) tại ${court?.name ?? target.courtId}`,
        category: 'STAFF',
        facilityId: target.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Check-in thành công: ${court?.name}`,
        description: `${target.customerName} đã vào sân (Live).`,
      });
    },
    [bookings, courts, role, getManagerActor, appendLog, pushToast]
  );

  const markNoShow = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      const court = courts.find((c) => c.id === target.courtId);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: 'NO_SHOW',
                refundStatus: b.depositPaid > 0 ? 'FORFEITED' : 'NONE',
                refundAmount: 0,
              }
            : b
        )
      );

      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy trực sân' : getManagerActor().actor,
        action: 'Đánh dấu No-show',
        detail: `Đơn ${target.code} (${target.customerName}) vắng mặt tại ${court?.name ?? target.courtId} (${formatSlotRange(target.startSlot, target.slotCount)})`,
        category: 'STAFF',
        facilityId: target.facilityId,
      });

      pushToast({
        type: 'warning',
        title: `Đã đánh dấu No-show: ${target.code}`,
        description: `${target.customerName} không đến nhận sân — slot đã giải phóng.`,
      });
    },
    [bookings, courts, role, getManagerActor, appendLog, pushToast]
  );

  const moveBookingCourt = useCallback(
    (bookingId: string, targetCourtId: string): { ok: boolean; error?: string } => {
      const target = bookings.find((b) => b.id === bookingId);
      const newCourt = courts.find((c) => c.id === targetCourtId);
      if (!target || !newCourt) return { ok: false, error: 'Không tìm thấy sân đích.' };

      const available = isRangeAvailable(
        newCourt,
        target.date,
        target.startSlot,
        target.slotCount,
        courts,
        bookings,
        maintenanceBlocks,
        bookingId
      );
      if (!available) {
        return {
          ok: false,
          error: `${newCourt.name} không trống vào khung giờ ${formatSlotRange(target.startSlot, target.slotCount)}.`,
        };
      }

      const oldCourt = courts.find((c) => c.id === target.courtId);
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, courtId: targetCourtId } : b))
      );
      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy trực sân' : getManagerActor().actor,
        action: 'Đổi sân trực tiếp',
        detail: `Chuyển đơn ${target.code} từ ${oldCourt?.name} → ${newCourt.name}`,
        category: 'STAFF',
        facilityId: target.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã đổi sang ${newCourt.name}`,
        description: `Đơn ${target.code} (${target.customerName})`,
      });
      return { ok: true };
    },
    [bookings, courts, maintenanceBlocks, role, getManagerActor, appendLog, pushToast]
  );

  const extendBooking = useCallback(
    (bookingId: string, extraSlots: number): { ok: boolean; error?: string } => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return { ok: false, error: 'Không tìm thấy đơn.' };
      const court = courts.find((c) => c.id === target.courtId);
      if (!court) return { ok: false, error: 'Không tìm thấy sân.' };

      const newSlotCount = target.slotCount + extraSlots;
      const available = isRangeAvailable(
        court,
        target.date,
        target.startSlot,
        newSlotCount,
        courts,
        bookings,
        maintenanceBlocks,
        bookingId
      );
      if (!available) {
        return {
          ok: false,
          error: 'Khung giờ liền sau đã có lịch đặt hoặc bị khóa sân ghép.',
        };
      }

      const breakdown = calculatePriceBreakdown(court, target.startSlot, newSlotCount, null);
      const newTotal = Math.max(0, breakdown.subtotal - target.discountAmount);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                slotCount: newSlotCount,
                courtPrice: breakdown.normalAmount + breakdown.peakAmount,
                lightingFee: breakdown.lightingAmount,
                totalCourtAmount: newTotal,
              }
            : b
        )
      );

      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy trực sân' : getManagerActor().actor,
        action: 'Gia hạn giờ chơi',
        detail: `Gia hạn +${extraSlots * 30} phút cho ${target.code} tại ${court.name} → ${formatSlotRange(target.startSlot, newSlotCount)}`,
        category: 'STAFF',
        facilityId: target.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã gia hạn +${extraSlots * 30} phút`,
        description: `${court.name} • Tổng tiền sân mới: ${formatVND(newTotal)}`,
      });
      return { ok: true };
    },
    [bookings, courts, maintenanceBlocks, role, getManagerActor, appendLog, pushToast]
  );

  const addPosItem = useCallback(
    (bookingId: string, productId: string) => {
      const product = posProducts.find((p) => p.id === productId);
      if (!product || product.stock <= 0) {
        pushToast({
          type: 'warning',
          title: 'Hết tồn kho',
          description: `${product?.name ?? 'Sản phẩm'} đã hết hàng tại quầy.`,
        });
        return;
      }

      setPosProducts((prev) =>
        prev.map((p) => (p.id === productId ? { ...p, stock: p.stock - 1 } : p))
      );

      setBookings((prev) =>
        prev.map((b) => {
          if (b.id !== bookingId) return b;
          const existing = b.posItems.find((i) => i.productId === productId);
          const nextItems = existing
            ? b.posItems.map((i) =>
                i.productId === productId ? { ...i, quantity: i.quantity + 1 } : i
              )
            : [
                ...b.posItems,
                {
                  productId: product.id,
                  name: product.name,
                  category: product.category,
                  unitPrice: product.price,
                  quantity: 1,
                },
              ];
          return { ...b, posItems: nextItems };
        })
      );

      const bk = bookings.find((b) => b.id === bookingId);
      const court = courts.find((c) => c.id === bk?.courtId);
      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy POS' : getManagerActor().actor,
        action: 'Thêm dịch vụ POS',
        detail: `+1 ${product.name} (${formatVND(product.price)}) cho ${court?.name ?? bookingId}`,
        category: 'POS',
        facilityId: bk?.facilityId,
      });
    },
    [posProducts, bookings, courts, role, getManagerActor, appendLog, pushToast]
  );

  const removePosItem = useCallback(
    (bookingId: string, productId: string) => {
      const bk = bookings.find((b) => b.id === bookingId);
      const existing = bk?.posItems.find((i) => i.productId === productId);
      if (!existing) return;

      setPosProducts((prev) =>
        prev.map((p) => (p.id === productId ? { ...p, stock: p.stock + 1 } : p))
      );

      setBookings((prev) =>
        prev.map((b) => {
          if (b.id !== bookingId) return b;
          const nextItems = b.posItems
            .map((i) =>
              i.productId === productId ? { ...i, quantity: i.quantity - 1 } : i
            )
            .filter((i) => i.quantity > 0);
          return { ...b, posItems: nextItems };
        })
      );
    },
    [bookings]
  );

  const checkoutBooking = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      const court = courts.find((c) => c.id === target.courtId);
      const posTotal = getBookingPosTotal(target);
      const amountDue = Math.max(0, target.totalCourtAmount + posTotal - target.depositPaid);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? { ...b, status: 'COMPLETED', completedAt: Date.now() }
            : b
        )
      );

      appendLog({
        role: role === 'STAFF' ? 'STAFF' : getManagerActor().role,
        actor: role === 'STAFF' ? 'NV Quầy POS' : getManagerActor().actor,
        action: 'Check-out & Chốt hóa đơn',
        detail: `${target.code} (${court?.name}) — Thu tại quầy ${formatVND(amountDue)} (Tổng ${formatVND(target.totalCourtAmount + posTotal)})`,
        category: 'POS',
        facilityId: target.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã chốt đơn ${target.code}`,
        description: `Thu tại quầy: ${formatVND(amountDue)}. Doanh thu đã cập nhật về Dashboard.`,
      });
    },
    [bookings, courts, role, getManagerActor, appendLog, pushToast]
  );

  const updateCourtPricing = useCallback(
    (courtId: string, pricing: CourtPricing) => {
      const court = courts.find((c) => c.id === courtId);
      const { role: actorRole, actor } = getManagerActor();
      setCourts((prev) =>
        prev.map((c) => (c.id === courtId ? { ...c, pricing } : c))
      );
      appendLog({
        role: actorRole,
        actor,
        action: 'Cập nhật bảng giá',
        detail: `${court?.name}: Thường ${formatVND(pricing.normalRatePerHour)}/g • Vàng ${formatVND(pricing.peakRatePerHour)}/g • Đèn ${formatVND(pricing.lightingSurchargePerHour)}/g`,
        category: 'MANAGER',
        facilityId: court?.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã lưu bảng giá ${court?.name}`,
        description: 'Giá mới áp dụng ngay lập tức trên Cổng Khách hàng.',
      });
    },
    [courts, getManagerActor, appendLog, pushToast]
  );

  const addMaintenanceBlock = useCallback(
    (block: Omit<MaintenanceBlock, 'id'>) => {
      const court = courts.find((c) => c.id === block.courtId);
      const { role: actorRole, actor } = getManagerActor();
      const newBlock: MaintenanceBlock = {
        ...block,
        id: `mt-${Date.now()}`,
      };
      setMaintenanceBlocks((prev) => [newBlock, ...prev]);
      appendLog({
        role: actorRole,
        actor,
        action: block.type === 'MAINTENANCE' ? 'Khóa lịch bảo trì' : 'Khóa lịch sự kiện',
        detail: `${court?.name} (${block.date} • ${formatSlotRange(block.startSlot, block.slotCount)}): ${block.reason}`,
        category: 'MANAGER',
        facilityId: block.facilityId,
      });
      pushToast({
        type: 'info',
        title: `Đã khóa ${court?.name}`,
        description: `${formatSlotRange(block.startSlot, block.slotCount)} — ${block.reason}`,
      });
    },
    [courts, getManagerActor, appendLog, pushToast]
  );

  const removeMaintenanceBlock = useCallback(
    (id: string) => {
      const block = maintenanceBlocks.find((m) => m.id === id);
      const court = courts.find((c) => c.id === block?.courtId);
      const { role: actorRole, actor } = getManagerActor();
      setMaintenanceBlocks((prev) => prev.filter((m) => m.id !== id));
      appendLog({
        role: actorRole,
        actor,
        action: 'Mở khóa sân',
        detail: `Gỡ khóa ${court?.name ?? ''} (${block?.reason ?? ''})`,
        category: 'MANAGER',
        facilityId: block?.facilityId,
      });
      pushToast({
        type: 'success',
        title: 'Đã mở khóa khung giờ',
        description: `${court?.name ?? ''} đã sẵn sàng nhận lịch trở lại.`,
      });
    },
    [maintenanceBlocks, courts, getManagerActor, appendLog, pushToast]
  );

  const markRefundProcessed = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      const { role: actorRole, actor } = getManagerActor();
      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, refundStatus: 'REFUNDED' } : b
        )
      );
      appendLog({
        role: actorRole,
        actor,
        action: 'Đã hoàn tiền cọc',
        detail: `Hoàn ${formatVND(target.refundAmount)} cho đơn ${target.code} (${target.customerName})`,
        category: 'REFUND',
        facilityId: target.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã xác nhận hoàn cọc ${target.code}`,
        description: `Số tiền hoàn: ${formatVND(target.refundAmount)}`,
      });
    },
    [bookings, getManagerActor, appendLog, pushToast]
  );

  const addFacility = useCallback(
    (facility: Omit<Facility, 'id'>): Facility => {
      const newFacility: Facility = {
        ...facility,
        id: `fac-${Date.now()}`,
      };
      setFacilities((prev) => [...prev, newFacility]);
      appendLog({
        role: 'SUPER_ADMIN',
        actor: 'Trần Minh Đức (Super Admin)',
        action: 'Thêm chi nhánh mới',
        detail: `Khởi tạo cơ sở ${newFacility.name} (${newFacility.district})`,
        category: 'SYSTEM',
        facilityId: newFacility.id,
      });
      pushToast({
        type: 'success',
        title: `Đã thêm cơ sở ${newFacility.shortName}`,
        description: `${newFacility.address}`,
      });
      return newFacility;
    },
    [appendLog, pushToast]
  );

  const addCourt = useCallback(
    (court: Omit<Court, 'id'>): Court => {
      const { role: actorRole, actor } = getManagerActor();
      const newCourt: Court = {
        ...court,
        id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      };
      setCourts((prev) => [...prev, newCourt]);
      appendLog({
        role: actorRole,
        actor,
        action: 'Thêm sân mới',
        detail: `Tạo ${newCourt.name} (${newCourt.sport}) — ${formatVND(newCourt.pricing.normalRatePerHour)}/g`,
        category: 'MANAGER',
        facilityId: newCourt.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã thêm ${newCourt.name}`,
        description: 'Sân mới đã xuất hiện trên lưới lịch đặt.',
      });
      return newCourt;
    },
    [getManagerActor, appendLog, pushToast]
  );

  const addPromoCode = useCallback(
    (promo: PromoCode): { ok: boolean; error?: string } => {
      const normalizedCode = promo.code.trim().toUpperCase();
      if (!normalizedCode) {
        return { ok: false, error: 'Mã khuyến mãi không được để trống.' };
      }
      if (promoCodes.some((p) => p.code.toUpperCase() === normalizedCode)) {
        return { ok: false, error: `Mã ${normalizedCode} đã tồn tại.` };
      }
      const nextPromo: PromoCode = { ...promo, code: normalizedCode };
      const { role: actorRole, actor } = getManagerActor();
      setPromoCodes((prev) => [nextPromo, ...prev]);
      appendLog({
        role: actorRole,
        actor,
        action: 'Tạo mã khuyến mãi',
        detail: `Mã ${nextPromo.code} (${nextPromo.type === 'PERCENT' ? `-${nextPromo.value}%` : `-${formatVND(nextPromo.value)}`}) — ${nextPromo.facilityId ? 'Theo chi nhánh' : 'Toàn hệ thống'}`,
        category: nextPromo.facilityId ? 'MANAGER' : 'SYSTEM',
        facilityId: nextPromo.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã tạo mã ${nextPromo.code}`,
        description: nextPromo.description,
      });
      return { ok: true };
    },
    [promoCodes, getManagerActor, appendLog, pushToast]
  );

  const removePromoCode = useCallback(
    (code: string) => {
      const target = promoCodes.find((p) => p.code === code);
      const { role: actorRole, actor } = getManagerActor();
      setPromoCodes((prev) => prev.filter((p) => p.code !== code));
      appendLog({
        role: actorRole,
        actor,
        action: 'Xóa mã khuyến mãi',
        detail: `Đã gỡ mã ${code}`,
        category: target?.facilityId ? 'MANAGER' : 'SYSTEM',
        facilityId: target?.facilityId,
      });
      pushToast({
        type: 'info',
        title: `Đã xóa mã ${code}`,
      });
    },
    [promoCodes, getManagerActor, appendLog, pushToast]
  );

  const addStaffMember = useCallback(
    (member: Omit<StaffMember, 'id'>): StaffMember => {
      const { role: actorRole, actor } = getManagerActor();
      const newMember: StaffMember = {
        ...member,
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      };
      setStaffMembers((prev) => [newMember, ...prev]);
      appendLog({
        role: actorRole,
        actor,
        action: 'Thêm nhân sự',
        detail: `Tạo tài khoản ${newMember.name} (${ROLE_CONFIG[newMember.role].shortLabel})`,
        category: newMember.role === 'SUPER_ADMIN' ? 'SYSTEM' : 'MANAGER',
        facilityId: newMember.facilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã thêm nhân sự ${newMember.name}`,
        description: ROLE_CONFIG[newMember.role].label,
      });
      return newMember;
    },
    [getManagerActor, appendLog, pushToast]
  );

  const toggleStaffActive = useCallback(
    (staffId: string) => {
      const target = staffMembers.find((s) => s.id === staffId);
      if (!target) return;
      const nextActive = !target.active;
      const { role: actorRole, actor } = getManagerActor();
      setStaffMembers((prev) =>
        prev.map((s) => (s.id === staffId ? { ...s, active: nextActive } : s))
      );
      appendLog({
        role: actorRole,
        actor,
        action: nextActive ? 'Kích hoạt tài khoản nhân sự' : 'Tạm khóa tài khoản nhân sự',
        detail: `${target.name} (${ROLE_CONFIG[target.role].shortLabel}) → ${nextActive ? 'Hoạt động' : 'Tạm khóa'}`,
        category: target.role === 'SUPER_ADMIN' ? 'SYSTEM' : 'MANAGER',
        facilityId: target.facilityId,
      });
      pushToast({
        type: nextActive ? 'success' : 'warning',
        title: `${nextActive ? 'Đã kích hoạt' : 'Đã tạm khóa'}: ${target.name}`,
      });
    },
    [staffMembers, getManagerActor, appendLog, pushToast]
  );

  const updateStaffRole = useCallback(
    (staffId: string, newRole: StaffRole, facilityId?: string) => {
      const target = staffMembers.find((s) => s.id === staffId);
      if (!target) return;
      const { role: actorRole, actor } = getManagerActor();
      const nextFacilityId =
        newRole === 'SUPER_ADMIN' ? undefined : facilityId ?? target.facilityId ?? 'fac-1';
      setStaffMembers((prev) =>
        prev.map((s) =>
          s.id === staffId ? { ...s, role: newRole, facilityId: nextFacilityId } : s
        )
      );
      appendLog({
        role: actorRole,
        actor,
        action: 'Cập nhật vai trò nhân sự',
        detail: `${target.name}: ${ROLE_CONFIG[target.role].shortLabel} → ${ROLE_CONFIG[newRole].shortLabel}`,
        category: 'SYSTEM',
        facilityId: nextFacilityId,
      });
      pushToast({
        type: 'success',
        title: `Đã đổi vai trò ${target.name}`,
        description: `Vai trò mới: ${ROLE_CONFIG[newRole].label}`,
      });
    },
    [staffMembers, getManagerActor, appendLog, pushToast]
  );

  const updateSystemPolicy = useCallback(
    (policy: Partial<SystemPolicy>) => {
      setSystemPolicy((prev) => ({ ...prev, ...policy }));
      appendLog({
        role: 'SUPER_ADMIN',
        actor: 'Trần Minh Đức (Super Admin)',
        action: 'Cập nhật chính sách hệ thống',
        detail: `Cập nhật tham số đặt sân / hoàn cọc / giữ chỗ toàn hệ thống`,
        category: 'SYSTEM',
      });
      pushToast({
        type: 'success',
        title: 'Đã lưu chính sách hệ thống',
        description: 'Các quy tắc mới đã có hiệu lực trên toàn chuỗi cơ sở.',
      });
    },
    [appendLog, pushToast]
  );

  const value = useMemo<SportHubContextValue>(
    () => ({
      role,
      roleConfig,
      setRole,
      activeTab,
      setActiveTab,
      assignedFacilityId,
      setAssignedFacilityId,
      adminFacilityFilter,
      setAdminFacilityFilter,
      customerProfile,
      pendingGuestSelection,
      setPendingGuestSelection,
      loginAsCustomer,
      logoutToGuest,
      facilities,
      courts,
      bookings,
      maintenanceBlocks,
      posProducts,
      promoCodes,
      staffMembers,
      systemPolicy,
      logs,
      toasts,
      pushToast,
      dismissToast,
      createHoldBookings,
      confirmHoldBookings,
      releaseHoldBookings,
      cancelBooking,
      rescheduleBooking,
      createWalkInBooking,
      checkInBooking,
      markNoShow,
      moveBookingCourt,
      extendBooking,
      addPosItem,
      removePosItem,
      checkoutBooking,
      updateCourtPricing,
      addMaintenanceBlock,
      removeMaintenanceBlock,
      markRefundProcessed,
      addFacility,
      addCourt,
      addPromoCode,
      removePromoCode,
      addStaffMember,
      toggleStaffActive,
      updateStaffRole,
      updateSystemPolicy,
    }),
    [
      role,
      roleConfig,
      setRole,
      activeTab,
      setActiveTab,
      assignedFacilityId,
      setAssignedFacilityId,
      adminFacilityFilter,
      setAdminFacilityFilter,
      customerProfile,
      pendingGuestSelection,
      loginAsCustomer,
      logoutToGuest,
      facilities,
      courts,
      bookings,
      maintenanceBlocks,
      posProducts,
      promoCodes,
      staffMembers,
      systemPolicy,
      logs,
      toasts,
      pushToast,
      dismissToast,
      createHoldBookings,
      confirmHoldBookings,
      releaseHoldBookings,
      cancelBooking,
      rescheduleBooking,
      createWalkInBooking,
      checkInBooking,
      markNoShow,
      moveBookingCourt,
      extendBooking,
      addPosItem,
      removePosItem,
      checkoutBooking,
      updateCourtPricing,
      addMaintenanceBlock,
      removeMaintenanceBlock,
      markRefundProcessed,
      addFacility,
      addCourt,
      addPromoCode,
      removePromoCode,
      addStaffMember,
      toggleStaffActive,
      updateStaffRole,
      updateSystemPolicy,
    ]
  );

  return <SportHubContext.Provider value={value}>{children}</SportHubContext.Provider>;
};

export function useSportHub() {
  const ctx = useContext(SportHubContext);
  if (!ctx) throw new Error('useSportHub must be used within SportHubProvider');
  return ctx;
}
