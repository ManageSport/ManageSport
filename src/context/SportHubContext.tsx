import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type {
  ActivityLog,
  Booking,
  Court,
  CourtPricing,
  Facility,
  MaintenanceBlock,
  PosProduct,
  PromoCode,
  UserRole,
} from '../types';
import {
  createInitialBookings,
  createInitialLogs,
  createInitialMaintenanceBlocks,
  FACILITIES,
  INITIAL_COURTS,
  INITIAL_POS_PRODUCTS,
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

interface SportHubContextValue {
  role: UserRole;
  setRole: (role: UserRole) => void;
  facilities: Facility[];
  courts: Court[];
  bookings: Booking[];
  maintenanceBlocks: MaintenanceBlock[];
  posProducts: PosProduct[];
  promoCodes: PromoCode[];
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
  moveBookingCourt: (bookingId: string, targetCourtId: string) => { ok: boolean; error?: string };
  extendBooking: (bookingId: string, extraSlots: number) => { ok: boolean; error?: string };
  addPosItem: (bookingId: string, productId: string) => void;
  removePosItem: (bookingId: string, productId: string) => void;
  checkoutBooking: (bookingId: string) => void;

  // Manager actions
  updateCourtPricing: (courtId: string, pricing: CourtPricing) => void;
  addMaintenanceBlock: (block: Omit<MaintenanceBlock, 'id'>) => void;
  removeMaintenanceBlock: (id: string) => void;
  markRefundProcessed: (bookingId: string) => void;
}

const SportHubContext = createContext<SportHubContextValue | null>(null);

let codeCounter = 11;

function nextBookingCode(): string {
  const num = String(codeCounter++).padStart(2, '0');
  return `SH-2612-${num}`;
}

export const SportHubProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<UserRole>('CUSTOMER');
  const [courts, setCourts] = useState<Court[]>(INITIAL_COURTS);
  const [bookings, setBookings] = useState<Booking[]>(() => createInitialBookings());
  const [maintenanceBlocks, setMaintenanceBlocks] = useState<MaintenanceBlock[]>(() =>
    createInitialMaintenanceBlocks()
  );
  const [posProducts, setPosProducts] = useState<PosProduct[]>(INITIAL_POS_PRODUCTS);
  const [logs, setLogs] = useState<ActivityLog[]>(() => createInitialLogs());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  const appendLog = useCallback(
    (entry: Omit<ActivityLog, 'id' | 'timestamp'>) => {
      setLogs((prev) => [
        {
          ...entry,
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        },
        ...prev,
      ]);
    },
    []
  );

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
      const holdExpiresAt = now + 10 * 60 * 1000;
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
        customerName: params.customerName || 'Nguyễn Minh Quân',
        customerPhone: params.customerPhone || '0912 345 678',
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
        actor: params.customerName || 'Nguyễn Minh Quân',
        action: params.isRecurring ? 'Giữ chỗ lịch định kỳ' : 'Giữ chỗ 10 phút',
        detail: `${court.name} (${formatSlotRange(params.startSlot, params.slotCount)}) × ${newBookings.length} buổi — chờ thanh toán cọc`,
        category: 'BOOKING',
      });
      return newBookings;
    },
    [courts, appendLog]
  );

  const confirmHoldBookings = useCallback(
    (bookingIds: string[]) => {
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
        actor: 'Khách hàng',
        action: 'Thanh toán cọc thành công',
        detail: `Xác nhận ${bookingIds.length} đơn đặt sân qua VietQR`,
        category: 'BOOKING',
      });
      pushToast({
        type: 'success',
        title: 'Đặt sân thành công!',
        description: `Đã xác nhận ${bookingIds.length} lịch đặt sân và cập nhật trạng thái trên lưới.`,
      });
    },
    [appendLog, pushToast]
  );

  const releaseHoldBookings = useCallback(
    (bookingIds: string[]) => {
      setBookings((prev) => prev.filter((b) => !bookingIds.includes(b.id)));
      appendLog({
        role: 'CUSTOMER',
        actor: 'Hệ thống giữ chỗ',
        action: 'Nhả slot giữ chỗ',
        detail: `Đã giải phóng ${bookingIds.length} slot hết hạn hoặc hủy thanh toán`,
        category: 'BOOKING',
      });
    },
    [appendLog]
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
        role: 'STAFF',
        actor: 'NV Quầy trực sân',
        action: 'Tạo đơn Walk-in',
        detail: `${newBooking.code} • ${newBooking.customerName} tại ${court.name} (${formatSlotRange(params.startSlot, params.slotCount)})`,
        category: 'STAFF',
      });
      pushToast({
        type: 'success',
        title: `Đã tạo đơn Walk-in ${newBooking.code}`,
        description: `${court.name} • ${params.autoCheckIn ? 'Đã Check-in ngay' : 'Đã giữ lịch'}`,
      });
      return { ok: true, booking: newBooking };
    },
    [courts, bookings, maintenanceBlocks, appendLog, pushToast]
  );

  const checkInBooking = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      const court = courts.find((c) => c.id === target.courtId);

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? { ...b, status: 'CHECKED_IN', checkedInAt: Date.now() }
            : b
        )
      );
      appendLog({
        role: 'STAFF',
        actor: 'NV Quầy trực sân',
        action: 'Check-in nhận sân',
        detail: `Check-in ${target.code} (${target.customerName}) tại ${court?.name ?? target.courtId}`,
        category: 'STAFF',
      });
      pushToast({
        type: 'success',
        title: `Check-in thành công: ${court?.name}`,
        description: `${target.customerName} đã vào sân (Live).`,
      });
    },
    [bookings, courts, appendLog, pushToast]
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
        role: 'STAFF',
        actor: 'NV Quầy trực sân',
        action: 'Đổi sân trực tiếp',
        detail: `Chuyển đơn ${target.code} từ ${oldCourt?.name} → ${newCourt.name}`,
        category: 'STAFF',
      });
      pushToast({
        type: 'success',
        title: `Đã đổi sang ${newCourt.name}`,
        description: `Đơn ${target.code} (${target.customerName})`,
      });
      return { ok: true };
    },
    [bookings, courts, maintenanceBlocks, appendLog, pushToast]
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
        role: 'STAFF',
        actor: 'NV Quầy trực sân',
        action: 'Gia hạn giờ chơi',
        detail: `Gia hạn +${extraSlots * 30} phút cho ${target.code} tại ${court.name} → ${formatSlotRange(target.startSlot, newSlotCount)}`,
        category: 'STAFF',
      });
      pushToast({
        type: 'success',
        title: `Đã gia hạn +${extraSlots * 30} phút`,
        description: `${court.name} • Tổng tiền sân mới: ${formatVND(newTotal)}`,
      });
      return { ok: true };
    },
    [bookings, courts, maintenanceBlocks, appendLog, pushToast]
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
        role: 'STAFF',
        actor: 'NV Quầy POS',
        action: 'Thêm dịch vụ POS',
        detail: `+1 ${product.name} (${formatVND(product.price)}) cho ${court?.name ?? bookingId}`,
        category: 'POS',
      });
    },
    [posProducts, bookings, courts, appendLog, pushToast]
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
        role: 'STAFF',
        actor: 'NV Quầy POS',
        action: 'Check-out & Chốt hóa đơn',
        detail: `${target.code} (${court?.name}) — Thu tại quầy ${formatVND(amountDue)} (Tổng ${formatVND(target.totalCourtAmount + posTotal)})`,
        category: 'POS',
      });
      pushToast({
        type: 'success',
        title: `Đã chốt đơn ${target.code}`,
        description: `Thu tại quầy: ${formatVND(amountDue)}. Doanh thu đã cập nhật về Dashboard.`,
      });
    },
    [bookings, courts, appendLog, pushToast]
  );

  const updateCourtPricing = useCallback(
    (courtId: string, pricing: CourtPricing) => {
      const court = courts.find((c) => c.id === courtId);
      setCourts((prev) =>
        prev.map((c) => (c.id === courtId ? { ...c, pricing } : c))
      );
      appendLog({
        role: 'MANAGER',
        actor: 'Quản lý cơ sở',
        action: 'Cập nhật bảng giá',
        detail: `${court?.name}: Thường ${formatVND(pricing.normalRatePerHour)}/g • Vàng ${formatVND(pricing.peakRatePerHour)}/g • Đèn ${formatVND(pricing.lightingSurchargePerHour)}/g`,
        category: 'MANAGER',
      });
      pushToast({
        type: 'success',
        title: `Đã lưu bảng giá ${court?.name}`,
        description: 'Giá mới áp dụng ngay lập tức trên Cổng Khách hàng.',
      });
    },
    [courts, appendLog, pushToast]
  );

  const addMaintenanceBlock = useCallback(
    (block: Omit<MaintenanceBlock, 'id'>) => {
      const court = courts.find((c) => c.id === block.courtId);
      const newBlock: MaintenanceBlock = {
        ...block,
        id: `mt-${Date.now()}`,
      };
      setMaintenanceBlocks((prev) => [newBlock, ...prev]);
      appendLog({
        role: 'MANAGER',
        actor: 'Quản lý cơ sở',
        action: block.type === 'MAINTENANCE' ? 'Khóa lịch bảo trì' : 'Khóa lịch sự kiện',
        detail: `${court?.name} (${block.date} • ${formatSlotRange(block.startSlot, block.slotCount)}): ${block.reason}`,
        category: 'MANAGER',
      });
      pushToast({
        type: 'info',
        title: `Đã khóa ${court?.name}`,
        description: `${formatSlotRange(block.startSlot, block.slotCount)} — ${block.reason}`,
      });
    },
    [courts, appendLog, pushToast]
  );

  const removeMaintenanceBlock = useCallback(
    (id: string) => {
      const block = maintenanceBlocks.find((m) => m.id === id);
      const court = courts.find((c) => c.id === block?.courtId);
      setMaintenanceBlocks((prev) => prev.filter((m) => m.id !== id));
      appendLog({
        role: 'MANAGER',
        actor: 'Quản lý cơ sở',
        action: 'Mở khóa sân',
        detail: `Gỡ khóa ${court?.name ?? ''} (${block?.reason ?? ''})`,
        category: 'MANAGER',
      });
      pushToast({
        type: 'success',
        title: 'Đã mở khóa khung giờ',
        description: `${court?.name ?? ''} đã sẵn sàng nhận lịch trở lại.`,
      });
    },
    [maintenanceBlocks, courts, appendLog, pushToast]
  );

  const markRefundProcessed = useCallback(
    (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      if (!target) return;
      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, refundStatus: 'REFUNDED' } : b
        )
      );
      appendLog({
        role: 'MANAGER',
        actor: 'Quản lý cơ sở',
        action: 'Đã hoàn tiền cọc',
        detail: `Hoàn ${formatVND(target.refundAmount)} cho đơn ${target.code} (${target.customerName})`,
        category: 'REFUND',
      });
      pushToast({
        type: 'success',
        title: `Đã xác nhận hoàn cọc ${target.code}`,
        description: `Số tiền hoàn: ${formatVND(target.refundAmount)}`,
      });
    },
    [bookings, appendLog, pushToast]
  );

  const value = useMemo(
    () => ({
      role,
      setRole,
      facilities: FACILITIES,
      courts,
      bookings,
      maintenanceBlocks,
      posProducts,
      promoCodes: PROMO_CODES,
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
      moveBookingCourt,
      extendBooking,
      addPosItem,
      removePosItem,
      checkoutBooking,
      updateCourtPricing,
      addMaintenanceBlock,
      removeMaintenanceBlock,
      markRefundProcessed,
    }),
    [
      role,
      courts,
      bookings,
      maintenanceBlocks,
      posProducts,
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
      moveBookingCourt,
      extendBooking,
      addPosItem,
      removePosItem,
      checkoutBooking,
      updateCourtPricing,
      addMaintenanceBlock,
      removeMaintenanceBlock,
      markRefundProcessed,
    ]
  );

  return <SportHubContext.Provider value={value}>{children}</SportHubContext.Provider>;
};

export function useSportHub() {
  const ctx = useContext(SportHubContext);
  if (!ctx) throw new Error('useSportHub must be used within SportHubProvider');
  return ctx;
}
