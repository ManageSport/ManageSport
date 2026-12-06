import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getFriendlyErrorMessage,
  isApiError,
  onAuthLost,
} from '../services/apiClient';
import {
  mapBackendRoleToUserRole,
  useAuth,
  type AssignedFacility,
  type AuthUser,
} from '../contexts/AuthContext';
import {
  sportHubApi,
  type ApiAuditLog,
  type ApiAvailabilityResponse,
  type ApiBookingDetail,
  type ApiBookingInvoice,
  type ApiBookingSummary,
  type ApiCancelBookingResponse,
  type ApiConflictStrategy,
  type ApiCourt,
  type ApiCourtBlock,
  type ApiCreatePaymentResponse,
  type ApiCustomerDebtsReport,
  type ApiFacility,
  type ApiOccupancyReport,
  type ApiPayment,
  type ApiPaymentProvider,
  type ApiPosProduct,
  type ApiPricePreview,
  type ApiPricingRule,
  type ApiRevenueReport,
  type ApiUser,
  type ApiVoucher,
  type ApiVoucherValidation,
  type BookingItemInput,
  type CreatePosProductPayload,
  type UpdateCourtPayload,
  type UpdateFacilityPayload,
  type UpdatePosProductPayload,
} from '../services/sportHubApi';
import type {
  ActivityLog,
  AvailabilityMap,
  Booking,
  Court,
  CourtPricing,
  CurrentUserProfile,
  DemoAccountCredential,
  Facility,
  MaintenanceBlock,
  PendingGuestSelection,
  PosOrderItem,
  PosProduct,
  PromoCode,
  RefundStatus,
  SportType,
  StaffMember,
  StaffRole,
  SystemPolicy,
  UserRole,
} from '../types';
import { ROLE_CONFIG } from '../config/roleConfig';
import type { AppTab, RoleConfig } from '../config/roleConfig';
import {
  dateAndSlotToIso,
  formatSlotRange,
  formatVND,
  getAvailabilityKey,
  getTodayISO,
  isoToDateAndSlot,
  jsWeekdayToBackendWeekday,
  OPEN_HOUR,
  slotToTime,
  timeToSlot,
  TOTAL_SLOTS,
} from '../utils/timeAndPrice';

// ---------------------------------------------------------------------------
// Demo Credentials for 1-Click Role Switcher (Verified Live TiDB Cloud)
// ---------------------------------------------------------------------------

export const DEMO_ACCOUNTS: Record<Exclude<UserRole, 'GUEST'>, DemoAccountCredential> = {
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    label: 'Nguyễn Quản Trị',
    phone: '0900000001',
    password: 'Password@123',
    description: 'Quản trị hệ thống (TiDB: ADMIN)',
  },
  BRANCH_MANAGER: {
    role: 'BRANCH_MANAGER',
    label: 'Trần Quản Lý',
    phone: '0900000002',
    password: 'Password@123',
    description: 'Quản lý cơ sở #1 (TiDB: MANAGER)',
  },
  STAFF: {
    role: 'STAFF',
    label: 'Lê Nhân Viên',
    phone: '0900000003',
    password: 'Password@123',
    description: 'Nhân viên vận hành cơ sở #1 (TiDB: STAFF)',
  },
  CUSTOMER: {
    role: 'CUSTOMER',
    label: 'Phạm Khách Hàng',
    phone: '0900000004',
    password: 'Password@123',
    description: 'Khách hàng GOLD (TiDB: CUSTOMER)',
  },
};

const DEV_WEBHOOK_SECRET =
  (import.meta.env.VITE_WEBHOOK_SECRET as string | undefined)?.trim() ||
  'dev-webhook-secret-sports-venue-2026';

const DEFAULT_SYSTEM_POLICY: SystemPolicy = {
  depositOptions: [30, 50, 100],
  freeRefundHours: 24,
  rescheduleMinHours: 6,
  maxReschedules: 1,
  holdMinutes: 10,
};

const SPORT_DEFAULT_SURFACE: Record<SportType, string> = {
  FOOTBALL: 'Cỏ nhân tạo chuẩn FIFA',
  BADMINTON: 'Thảm PVC tiêu chuẩn BWF',
  PICKLEBALL: 'Mặt sân Acrylic chuẩn USAPA',
  TENNIS: 'Sân cứng Acrylic có mái/đèn',
};

// ---------------------------------------------------------------------------
// Role Mapping & Normalization Helpers
// ---------------------------------------------------------------------------

export { mapBackendRoleToUserRole };

function parseHourFromHHMM(hhmm: string | undefined, fallback: number): number {
  if (!hhmm) return fallback;
  const h = Number(hhmm.split(':')[0]);
  return Number.isFinite(h) ? h : fallback;
}

function deriveShortName(name: string | undefined | null): string {
  const safeName = (name ?? '').trim();
  if (!safeName) return 'Cơ sở SportHub';
  const cleaned = safeName
    .replace(/^SportHub\s*[-–—]?\s*/i, '')
    .replace(/^Cụm sân\s*/i, '')
    .trim();
  if (!cleaned) return safeName;
  return cleaned.length > 26 ? `${cleaned.slice(0, 26).trim()}…` : cleaned;
}

function deriveDistrict(address: string | undefined | null): string {
  const parts = (address ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return parts[0] || 'TP.HCM';
}

function normalizeFacility(f: ApiFacility): Facility {
  return {
    id: String(f.facility_id),
    facilityId: f.facility_id,
    name: f.name,
    shortName: deriveShortName(f.name),
    address: f.address,
    district: deriveDistrict(f.address),
    openHour: parseHourFromHHMM(f.open_time, OPEN_HOUR),
    closeHour: parseHourFromHHMM(f.close_time, 23),
    rating: 4.8,
    openTime: f.open_time,
    closeTime: f.close_time,
    slotStepMinutes: f.slot_step_minutes,
    depositRate: f.deposit_rate,
    amenities: f.amenities,
    status: f.status ?? 'ACTIVE',
    timezone: f.timezone,
  };
}

function deriveCourtPricing(court: ApiCourt, facilityRules: ApiPricingRule[]): CourtPricing {
  const activeRules = facilityRules.filter(
    (r) =>
      r.sport_type === court.sport_type &&
      r.is_active !== false &&
      (r.court_id === court.court_id || r.court_id === null)
  );

  // Prefer court-specific rules if present; otherwise sport-level rules
  const courtSpecific = activeRules.filter((r) => r.court_id === court.court_id);
  const pool = courtSpecific.length > 0 ? courtSpecific : activeRules;
  const weekdayPool = pool.filter((r) => r.day_type === 'WEEKDAY');
  const effective = weekdayPool.length > 0 ? weekdayPool : pool;

  if (effective.length === 0) {
    return {
      normalRatePerHour: 150000,
      peakRatePerHour: 220000,
      lightingSurchargePerHour: 30000,
    };
  }

  const normalCandidates = effective.filter((r) => r.start_time < '17:00');
  const peakCandidates = effective.filter((r) => r.start_time >= '17:00' && r.start_time < '21:00');

  const normalRule =
    normalCandidates.sort((a, b) => b.priority - a.priority || a.price_per_hour - b.price_per_hour)[0] ??
    effective.slice().sort((a, b) => a.price_per_hour - b.price_per_hour)[0];

  const peakRule =
    peakCandidates.sort((a, b) => b.priority - a.priority || b.price_per_hour - a.price_per_hour)[0] ??
    effective.slice().sort((a, b) => b.price_per_hour - a.price_per_hour)[0];

  const maxLighting = effective.reduce(
    (max, r) => Math.max(max, r.lighting_fee_per_hour || 0),
    0
  );

  return {
    normalRatePerHour: normalRule?.price_per_hour ?? 150000,
    peakRatePerHour: peakRule?.price_per_hour ?? normalRule?.price_per_hour ?? 220000,
    lightingSurchargePerHour: maxLighting,
  };
}

function normalizeCourt(
  c: ApiCourt,
  facilityId: number,
  facilityRules: ApiPricingRule[]
): Court {
  const parentIds = Array.isArray(c.parent_court_ids) ? c.parent_court_ids.map(String) : undefined;
  const childIds =
    Array.isArray(c.child_court_ids) && c.child_court_ids.length > 0
      ? c.child_court_ids.map(String)
      : undefined;
  return {
    id: String(c.court_id),
    courtId: c.court_id,
    facilityId: String(c.facility_id ?? facilityId),
    name: c.name ?? `Sân #${c.court_id}`,
    sport: c.sport_type,
    surfaceLabel: c.is_composite
      ? 'Sân ghép liên thông'
      : SPORT_DEFAULT_SURFACE[c.sport_type] || 'Tiêu chuẩn thi đấu',
    isComposite: Boolean(c.is_composite),
    status: c.status ?? 'ACTIVE',
    parentCourtId: parentIds?.[0],
    parentCourtIds: parentIds,
    childCourtIds: childIds,
    pricing: deriveCourtPricing(c, Array.isArray(facilityRules) ? facilityRules : []),
  };
}

function normalizePosProduct(p: ApiPosProduct): PosProduct {
  return {
    id: String(p.product_id),
    productId: p.product_id,
    facilityId: String(p.facility_id),
    name: p.name,
    category: p.category,
    price: p.unit_price,
    stock: p.stock_quantity,
    unit: p.unit,
    isActive: p.is_active,
  };
}

function normalizeVoucher(v: ApiVoucher): PromoCode {
  return {
    voucherId: v.voucher_id,
    code: v.code,
    description: v.name,
    type: v.discount_type,
    value: v.discount_value,
    minAmount: v.min_order_value > 0 ? v.min_order_value : undefined,
    maxDiscount: v.max_discount,
    usageLimit: v.usage_limit,
    usedCount: v.used_count,
    validFrom: v.valid_from,
    validTo: v.valid_to,
    isActive: v.is_active,
    facilityId: v.facility_id != null ? String(v.facility_id) : undefined,
  };
}

function normalizeCourtBlock(b: ApiCourtBlock, openHour = OPEN_HOUR): MaintenanceBlock {
  const start = isoToDateAndSlot(b.start_at, openHour);
  const end = isoToDateAndSlot(b.end_at, openHour);
  const sameDay = start.date === end.date;
  const rawCount = sameDay ? end.slot - start.slot : TOTAL_SLOTS - start.slot;
  const slotCount = Math.max(1, rawCount);
  const lowerReason = (b.reason || '').toLowerCase();
  const isEvent =
    lowerReason.startsWith('[sự kiện]') ||
    lowerReason.includes('sự kiện') ||
    lowerReason.includes('giải đấu');

  return {
    id: String(b.block_id),
    blockId: b.block_id,
    facilityId: String(b.facility_id ?? ''),
    courtId: String(b.court_id),
    courtName: b.court_name,
    date: start.date,
    startSlot: start.slot,
    slotCount,
    startAt: b.start_at,
    endAt: b.end_at,
    reason: (b.reason || '').replace(/^\[Sự kiện\]\s*/i, '') || 'Bảo trì / khóa sân',
    type: isEvent ? 'EVENT' : 'MAINTENANCE',
  };
}

function parseWalkInNote(note: string | null | undefined): { name?: string; phone?: string } {
  if (!note) return {};
  const match = note.match(/Khách:\s*([^|(]+?)(?:\s*\(([^)]+)\))?(?:\s*\||$)/i);
  if (!match) return {};
  return {
    name: match[1]?.trim() || undefined,
    phone: match[2]?.trim() || undefined,
  };
}

function isBookingDetail(b: ApiBookingSummary | ApiBookingDetail): b is ApiBookingDetail {
  return 'services' in b && Array.isArray((b as ApiBookingDetail).services);
}

function normalizeBooking(
  b: ApiBookingSummary | ApiBookingDetail,
  opts: {
    currentUser: CurrentUserProfile | null;
    usersById: Map<number, ApiUser>;
    productsById: Map<number, PosProduct>;
    facilitiesById: Map<number, Facility>;
    existing?: Booking;
  }
): Booking {
  const facility = opts.facilitiesById.get(b.facility_id);
  const openHour = facility?.openHour ?? OPEN_HOUR;
  const detailSlots = isBookingDetail(b) ? b.slots : undefined;
  const firstSlot = b.first_slot ?? detailSlots?.[0] ?? null;

  const startSlot = firstSlot ? timeToSlot(firstSlot.start_time, openHour) : 0;
  const endSlot = firstSlot ? timeToSlot(firstSlot.end_time, openHour) : startSlot + 2;
  const slotCount = Math.max(1, endSlot - startSlot);

  const matchedUser = b.customer_id != null ? opts.usersById.get(b.customer_id) : undefined;
  const noteParsed = parseWalkInNote(b.note);
  const isCurrentCustomer =
    opts.currentUser != null &&
    b.customer_id != null &&
    b.customer_id === opts.currentUser.userId;

  const customerName =
    matchedUser?.full_name ||
    (isCurrentCustomer ? opts.currentUser?.fullName : undefined) ||
    noteParsed.name ||
    opts.existing?.customerName ||
    (b.source === 'WALK_IN'
      ? 'Khách vãng lai'
      : b.customer_id != null
        ? `Khách hàng #${b.customer_id}`
        : 'Khách tại quầy');

  const customerPhone =
    matchedUser?.phone ||
    (isCurrentCustomer ? opts.currentUser?.phone : undefined) ||
    noteParsed.phone ||
    opts.existing?.customerPhone ||
    (b.source === 'WALK_IN' ? 'Tại quầy' : '—');

  const lightingFee = detailSlots
    ? detailSlots.reduce(
        (sum, sl) =>
          sum + (sl.price_breakdown || []).reduce((s2, seg) => s2 + (seg.lighting_fee || 0), 0),
        0
      )
    : (opts.existing?.lightingFee ?? 0);

  const courtPrice = Math.max(0, b.court_subtotal - lightingFee);
  const totalCourtAmount = Math.max(0, b.court_subtotal - b.discount_amount);

  const posItems: PosOrderItem[] = isBookingDetail(b)
    ? b.services.map((s) => {
        const prod = s.product_id != null ? opts.productsById.get(s.product_id) : undefined;
        return {
          serviceItemId: s.item_id,
          productId: s.product_id != null ? String(s.product_id) : `svc-${s.item_id}`,
          name: s.name,
          category: prod?.category ?? 'DRINK',
          unitPrice: s.unit_price,
          quantity: s.quantity,
          lineTotal: s.line_total,
        };
      })
    : (opts.existing?.posItems ?? []);

  let refundStatus: RefundStatus = 'NONE';
  if (b.payment_status === 'REFUND_PENDING') {
    refundStatus = 'PENDING_REFUND';
  } else if (b.payment_status === 'REFUNDED') {
    refundStatus = 'REFUNDED';
  } else if (
    (b.booking_status === 'CANCELLED' || b.booking_status === 'NO_SHOW') &&
    b.paid_amount > 0 &&
    b.refunded_amount === 0
  ) {
    refundStatus = 'FORFEITED';
  }

  const refundAmount =
    b.payment_status === 'REFUND_PENDING'
      ? Math.max(0, b.paid_amount - b.refunded_amount)
      : b.refunded_amount;

  const depositPercent =
    b.grand_total > 0 ? Math.round((b.deposit_required / b.grand_total) * 100) : 0;

  return {
    id: String(b.booking_id),
    bookingId: b.booking_id,
    code: b.booking_code,
    bookingCode: b.booking_code,
    facilityId: String(b.facility_id),
    courtId: firstSlot ? String(firstSlot.court_id) : (opts.existing?.courtId ?? ''),
    courtName: firstSlot?.court_name ?? opts.existing?.courtName,
    date: firstSlot?.date ?? opts.existing?.date ?? getTodayISO(),
    startSlot,
    slotCount,
    startTime: firstSlot?.start_time,
    endTime: firstSlot?.end_time,
    customerId: b.customer_id,
    customerName,
    customerPhone,
    source: b.source,
    isWalkIn: b.source === 'WALK_IN',
    isMine: isCurrentCustomer,
    isRecurring: Boolean(b.recurring_group_id),
    recurringGroupId: b.recurring_group_id ?? undefined,
    status: b.booking_status,
    paymentStatus: b.payment_status,
    holdExpiresAt: b.hold_expires_at ? Date.parse(b.hold_expires_at) : undefined,
    courtPrice,
    lightingFee,
    discountAmount: b.discount_amount,
    promoCode: b.voucher_code ?? undefined,
    totalCourtAmount,
    serviceSubtotal: b.service_subtotal,
    grandTotal: b.grand_total,
    depositPercent,
    depositRequired: b.deposit_required,
    depositPaid: b.paid_amount,
    paidAmount: b.paid_amount,
    refundedAmount: b.refunded_amount,
    remainingAmount: b.remaining_amount,
    posItems,
    refundStatus,
    refundAmount,
    createdAt: b.created_at ? Date.parse(b.created_at) : Date.now(),
    checkedInAt: b.checked_in_at ? Date.parse(b.checked_in_at) : undefined,
    completedAt: b.checked_out_at ? Date.parse(b.checked_out_at) : undefined,
    rescheduleCount: opts.existing?.rescheduleCount ?? 0,
    notes: b.note ?? undefined,
  };
}

function normalizeAuditLog(a: ApiAuditLog, usersById: Map<number, ApiUser>): ActivityLog {
  const actorUser = a.actor_id != null ? usersById.get(a.actor_id) : undefined;
  const mappedRole = mapBackendRoleToUserRole(a.actor_role);
  const actionUpper = (a.action || '').toUpperCase();
  const entityUpper = (a.entity_type || '').toUpperCase();

  let category: ActivityLog['category'] = 'STAFF';
  if (actionUpper.includes('REFUND')) category = 'REFUND';
  else if (actionUpper.includes('POS') || entityUpper.includes('POS')) category = 'POS';
  else if (entityUpper === 'BOOKING' || actionUpper.includes('BOOKING') || actionUpper.includes('PAYMENT')) {
    category = 'BOOKING';
  } else if (entityUpper === 'FACILITY') {
    category = 'SYSTEM';
  } else if (
    entityUpper === 'COURT' ||
    entityUpper === 'COURT_BLOCK' ||
    entityUpper === 'PRICING_RULE' ||
    entityUpper === 'VOUCHER'
  ) {
    category = 'MANAGER';
  }

  let detail = `${a.entity_type}${a.entity_id != null ? ` #${a.entity_id}` : ''}`;
  if (a.after && typeof a.after === 'object') {
    const rec = a.after as Record<string, unknown>;
    const summaryBits: string[] = [];
    if (rec.booking_code) summaryBits.push(String(rec.booking_code));
    if (rec.booking_status) summaryBits.push(`trạng thái ${String(rec.booking_status)}`);
    if (rec.code) summaryBits.push(`mã ${String(rec.code)}`);
    if (rec.name) summaryBits.push(String(rec.name));
    if (typeof rec.amount === 'number') summaryBits.push(formatVND(rec.amount));
    if (typeof rec.grand_total === 'number') summaryBits.push(`tổng ${formatVND(rec.grand_total)}`);
    if (rec.reason) summaryBits.push(String(rec.reason));
    if (summaryBits.length > 0) {
      detail = `${detail} — ${summaryBits.join(' • ')}`;
    }
  }

  return {
    id: String(a.audit_id),
    auditId: a.audit_id,
    timestamp: a.created_at ? Date.parse(a.created_at) : Date.now(),
    role: mappedRole,
    actor: actorUser
      ? `${actorUser.full_name} (${actorUser.role})`
      : a.actor_role || 'SYSTEM',
    action: a.action,
    detail,
    category,
    facilityId: a.facility_id != null ? String(a.facility_id) : undefined,
    entityType: a.entity_type,
    entityId: a.entity_id,
  };
}

function normalizeStaffMember(u: ApiUser): StaffMember | null {
  const mapped = mapBackendRoleToUserRole(u.role);
  if (mapped !== 'STAFF' && mapped !== 'BRANCH_MANAGER' && mapped !== 'SUPER_ADMIN') {
    return null;
  }
  return {
    id: String(u.user_id),
    userId: u.user_id,
    name: u.full_name,
    email: u.email || `${u.phone}@sporthub.vn`,
    phone: u.phone,
    role: mapped as StaffRole,
    facilityId: u.facility_id != null ? String(u.facility_id) : undefined,
    shiftLabel:
      mapped === 'STAFF'
        ? 'Ca trực quầy'
        : mapped === 'BRANCH_MANAGER'
          ? 'Quản lý cơ sở'
          : 'Toàn hệ thống',
    active: u.status === 'ACTIVE',
    status: u.status,
  };
}

function parseNumericId(id: string | number | undefined | null): number | null {
  if (id === undefined || id === null) return null;
  const num = Number(id);
  return Number.isFinite(num) && num > 0 ? num : null;
}

// ---------------------------------------------------------------------------
// Context Interfaces
// ---------------------------------------------------------------------------

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface CustomerProfile {
  name: string;
  phone: string;
  email?: string | null;
  membershipTier?: string;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface SportHubContextValue {
  // RBAC, Auth & Navigation (Single source of truth from AuthContext)
  role: UserRole;
  roleConfig: RoleConfig;
  currentUser: AuthUser | null;
  isAuthenticated: boolean;
  assignedFacilities: AssignedFacility[];
  permissions: string[];
  hasPermission: (perm: string) => boolean;
  canAccessFacility: (facilityId: string) => boolean;
  demoAccounts: typeof DEMO_ACCOUNTS;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  assignedFacilityId: string;
  setAssignedFacilityId: (facilityId: string) => void;
  adminFacilityFilter: 'ALL' | string;
  setAdminFacilityFilter: (filter: 'ALL' | string) => void;

  // Loading & Live API Sync Status
  isLoading: boolean;
  isSyncing: boolean;
  apiError: string | null;
  refreshAllData: () => Promise<void>;
  availabilityMap: AvailabilityMap;
  fetchAvailabilityForDate: (
    facilityId: string,
    date: string,
    sportType?: SportType
  ) => Promise<ApiAvailabilityResponse | null>;

  // Auth Actions (delegating to AuthContext)
  customerProfile: CustomerProfile;
  pendingGuestSelection: PendingGuestSelection | null;
  setPendingGuestSelection: (selection: PendingGuestSelection | null) => void;
  loginWithCredentials: (
    identifier: string,
    password: string,
    rememberMe?: boolean
  ) => Promise<{ ok: boolean; error?: string; role?: UserRole }>;
  registerCustomer: (params: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    rememberMe?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  logoutToGuest: () => Promise<void>;

  // Core Data (Hydrated from FastAPI / TiDB Cloud)
  facilities: Facility[];
  courts: Court[];
  pricingRules: ApiPricingRule[];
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

  // Live Manager Reports
  revenueReport: ApiRevenueReport | null;
  occupancyReport: ApiOccupancyReport | null;
  customerDebts: ApiCustomerDebtsReport | null;
  refreshReports: (params?: {
    facilityId?: string | 'ALL';
    dateFrom?: string;
    dateTo?: string;
    groupBy?: 'day' | 'month';
  }) => Promise<void>;

  // Pricing & Voucher Verification
  previewBookingPrice: (params: {
    facilityId: string;
    items: BookingItemInput[];
    voucherCode?: string | null;
    source?: 'ONLINE' | 'WALK_IN';
    depositRate?: number | null;
  }) => Promise<ApiPricePreview | null>;
  validateVoucherCode: (params: {
    code: string;
    facilityId: string;
    subtotal?: number;
    items?: BookingItemInput[];
  }) => Promise<{ ok: boolean; data?: ApiVoucherValidation; error?: string }>;

  // Customer & Booking Payment Actions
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
    conflictStrategy?: ApiConflictStrategy;
  }) => Promise<Booking[]>;
  initiateBookingPayment: (
    bookingId: string,
    provider?: ApiPaymentProvider,
    options?: { transactionType?: 'DEPOSIT' | 'FINAL'; amount?: number; note?: string }
  ) => Promise<ApiCreatePaymentResponse | null>;
  pollPaymentStatus: (paymentId: number) => Promise<ApiPayment | null>;
  confirmHoldBookings: (
    bookingIds: string[],
    paymentInfo?: { provider?: ApiPaymentProvider; amount?: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  releaseHoldBookings: (bookingIds: string[]) => Promise<void>;
  cancelBooking: (
    bookingId: string,
    reason?: string
  ) => Promise<{ ok: boolean; data?: ApiCancelBookingResponse; error?: string }>;
  rescheduleBooking: (
    bookingId: string,
    newCourtId: string,
    newDate: string,
    newStartSlot: number,
    newSlotCount: number,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  fetchBookingDetail: (bookingId: string) => Promise<Booking | null>;
  fetchBookingInvoice: (bookingId: string) => Promise<ApiBookingInvoice | null>;

  // Staff Actions
  createWalkInBooking: (params: {
    courtId: string;
    date: string;
    startSlot: number;
    slotCount: number;
    customerName: string;
    customerPhone: string;
    autoCheckIn: boolean;
    customerId?: number;
  }) => Promise<{ ok: boolean; booking?: Booking; error?: string }>;
  checkInBooking: (bookingId: string) => Promise<{ ok: boolean; error?: string }>;
  markNoShow: (bookingId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  moveBookingCourt: (
    bookingId: string,
    targetCourtId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  extendBooking: (
    bookingId: string,
    extraSlots: number
  ) => Promise<{ ok: boolean; error?: string }>;
  addPosItem: (
    bookingId: string,
    productId: string,
    quantity?: number
  ) => Promise<{ ok: boolean; error?: string }>;
  removePosItem: (
    bookingId: string,
    productIdOrItemId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  checkoutBooking: (
    bookingId: string,
    paymentMethod?: ApiPaymentProvider,
    note?: string
  ) => Promise<{ ok: boolean; error?: string }>;

  // Manager & Super Admin Actions
  updateCourtPricing: (
    courtId: string,
    pricing: CourtPricing
  ) => Promise<{ ok: boolean; error?: string }>;
  addMaintenanceBlock: (
    block: Omit<MaintenanceBlock, 'id'>
  ) => Promise<{ ok: boolean; error?: string }>;
  removeMaintenanceBlock: (id: string) => Promise<{ ok: boolean; error?: string }>;
  markRefundProcessed: (
    bookingId: string,
    options?: { amount?: number; reason?: string; provider?: ApiPaymentProvider }
  ) => Promise<{ ok: boolean; error?: string }>;
  addFacility: (facility: Omit<Facility, 'id'>) => Promise<Facility | null>;
  updateFacility: (
    facilityId: string,
    payload: UpdateFacilityPayload
  ) => Promise<Facility | null>;
  addCourt: (court: Omit<Court, 'id'>) => Promise<Court | null>;
  updateCourt: (courtId: string, payload: UpdateCourtPayload) => Promise<Court | null>;
  addPromoCode: (promo: PromoCode) => Promise<{ ok: boolean; error?: string }>;
  removePromoCode: (codeOrVoucherId: string) => Promise<{ ok: boolean; error?: string }>;
  createPosProduct: (
    facilityId: string,
    payload: CreatePosProductPayload
  ) => Promise<PosProduct | null>;
  updatePosProduct: (
    productId: string,
    payload: UpdatePosProductPayload
  ) => Promise<PosProduct | null>;
  addStaffMember: (member: Omit<StaffMember, 'id'>) => StaffMember;
  toggleStaffActive: (staffId: string) => void;
  updateStaffRole: (staffId: string, newRole: StaffRole, facilityId?: string) => void;
  updateSystemPolicy: (policy: Partial<SystemPolicy>) => void;
}

const SportHubContext = createContext<SportHubContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider Implementation
// ---------------------------------------------------------------------------

export const SportHubProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user: currentUser,
    role,
    roleConfig,
    isAuthenticated,
    isInitializing: isAuthInitializing,
    assignedFacilities,
    permissions,
    hasPermission,
    canAccessFacility,
    login: authLogin,
    register: authRegister,
    logout: authLogout,
  } = useAuth();

  const [activeTab, setActiveTabState] = useState<AppTab>(ROLE_CONFIG.GUEST.defaultTab);
  const [assignedFacilityId, setAssignedFacilityIdState] = useState<string>('1');
  const [adminFacilityFilterState, setAdminFacilityFilterState] = useState<'ALL' | string>('ALL');
  const [catalogLoaded, setCatalogLoaded] = useState<boolean>(false);

  const [customerProfile, setCustomerProfile] = useState<CustomerProfile>({
    name: 'Khách vãng lai',
    phone: '',
  });
  const [pendingGuestSelection, setPendingGuestSelection] =
    useState<PendingGuestSelection | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [pricingRules, setPricingRules] = useState<ApiPricingRule[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [maintenanceBlocks, setMaintenanceBlocks] = useState<MaintenanceBlock[]>([]);
  const [posProducts, setPosProducts] = useState<PosProduct[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [systemPolicy, setSystemPolicy] = useState<SystemPolicy>(DEFAULT_SYSTEM_POLICY);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [availabilityMap, setAvailabilityMap] = useState<AvailabilityMap>({});
  const [revenueReport, setRevenueReport] = useState<ApiRevenueReport | null>(null);
  const [occupancyReport, setOccupancyReport] = useState<ApiOccupancyReport | null>(null);
  const [customerDebts, setCustomerDebts] = useState<ApiCustomerDebtsReport | null>(null);

  // Refs for stable access inside async loaders without stale closures
  const usersCacheRef = useRef<Map<number, ApiUser>>(new Map());
  const facilitiesRef = useRef<Facility[]>([]);
  const posProductsRef = useRef<PosProduct[]>([]);
  const bookingsRef = useRef<Booking[]>([]);
  const availabilityKeysRef = useRef<Set<string>>(new Set());
  const inFlightAvailabilityRef = useRef<Map<string, Promise<ApiAvailabilityResponse | null>>>(
    new Map()
  );
  const currentUserRef = useRef<AuthUser | null>(null);
  const prevAuthIdentityRef = useRef<string>('GUEST');

  useEffect(() => {
    facilitiesRef.current = facilities;
    posProductsRef.current = posProducts;
    bookingsRef.current = bookings;
    currentUserRef.current = currentUser;
  }, [facilities, posProducts, bookings, currentUser]);

  const allowedScopedFacilityIds = useMemo<string[]>(() => {
    if (role !== 'STAFF' && role !== 'BRANCH_MANAGER') return [];
    if (assignedFacilities.length > 0) {
      return assignedFacilities.map((f) => f.facilityId);
    }
    return currentUser?.facilityId ? [currentUser.facilityId] : [];
  }, [role, assignedFacilities, currentUser]);

  const isScopedFacilityRole = role === 'STAFF' || role === 'BRANCH_MANAGER';
  const adminFacilityFilter: 'ALL' | string = isScopedFacilityRole
    ? assignedFacilityId
    : adminFacilityFilterState;

  // ---------------------------------------------------------------------------
  // Toasts & Error Formatting
  // ---------------------------------------------------------------------------

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const reportApiError = useCallback(
    (error: unknown, title: string, silent = false): string => {
      let message = 'Đã xảy ra lỗi khi kết nối máy chủ.';
      let toastType: ToastMessage['type'] = 'error';

      if (isApiError(error)) {
        message = getFriendlyErrorMessage(
          error.status,
          error.code,
          error.rawMessage ?? error.message
        );
        if (error.status === 409 || error.status === 422 || error.status === 429) {
          toastType = 'warning';
        }
      } else if (error instanceof Error && error.message) {
        message = error.message;
      }

      if (!silent) {
        pushToast({ type: toastType, title, description: message });
      }
      return message;
    },
    [pushToast]
  );

  // ---------------------------------------------------------------------------
  // Internal Data Hydrators (Real FastAPI + TiDB Cloud)
  // ---------------------------------------------------------------------------

  const fetchAvailabilityForDate = useCallback(
    async (
      facilityId: string,
      date: string,
      sportType?: SportType
    ): Promise<ApiAvailabilityResponse | null> => {
      const fid = parseNumericId(facilityId);
      if (!fid || !date) return null;

      const reqKey = `${fid}:${date}:${sportType ?? 'ALL'}`;
      const existingInFlight = inFlightAvailabilityRef.current.get(reqKey);
      if (existingInFlight) {
        return existingInFlight;
      }

      const promise = (async (): Promise<ApiAvailabilityResponse | null> => {
        try {
          // Fetch full facility availability (all sports) so switching sport filters is instant
          const res = await sportHubApi.getAvailability(fid, {
            date,
            ...(sportType ? { sport_type: sportType } : {}),
          });
          if (!res || !Array.isArray(res.courts)) {
            return null;
          }
          const key = getAvailabilityKey(String(fid), date);
          availabilityKeysRef.current.add(key);
          setAvailabilityMap((prev) => {
            // If sportType filter was passed, merge courts into existing response for that key
            if (sportType && prev[key] && Array.isArray(prev[key].courts)) {
              const existingCourts = prev[key].courts.filter((c) => c.sport_type !== sportType);
              return {
                ...prev,
                [key]: {
                  ...res,
                  courts: [...existingCourts, ...res.courts].sort(
                    (a, b) => a.court_id - b.court_id
                  ),
                },
              };
            }
            return { ...prev, [key]: res };
          });
          return res;
        } catch (error) {
          reportApiError(error, 'Không thể tải lịch trống', true);
          return null;
        } finally {
          inFlightAvailabilityRef.current.delete(reqKey);
        }
      })();

      inFlightAvailabilityRef.current.set(reqKey, promise);
      return promise;
    },
    [reportApiError]
  );

  const refreshTrackedAvailability = useCallback(
    async (extraTargets?: Array<{ facilityId: string; date: string }>) => {
      const keys = new Set<string>(availabilityKeysRef.current);
      if (extraTargets) {
        for (const t of extraTargets) {
          if (t.facilityId && t.date) {
            keys.add(getAvailabilityKey(t.facilityId, t.date));
          }
        }
      }
      if (keys.size === 0 && facilitiesRef.current.length > 0) {
        const firstId = facilitiesRef.current[0]?.id;
        if (firstId) {
          keys.add(getAvailabilityKey(firstId, getTodayISO()));
        }
      }
      await Promise.allSettled(
        Array.from(keys).map((key) => {
          const [fid, date] = key.split(':');
          return fetchAvailabilityForDate(fid, date);
        })
      );
    },
    [fetchAvailabilityForDate]
  );

  const loadPublicCatalog = useCallback(async (): Promise<{
    facilities: Facility[];
    courts: Court[];
    pricingRules: ApiPricingRule[];
    posProducts: PosProduct[];
    promoCodes: PromoCode[];
  }> => {
    const [rawFacilitiesRes, rawVouchersRes] = await Promise.all([
      sportHubApi.listFacilities(),
      sportHubApi.listVouchers().catch(() => [] as ApiVoucher[]),
    ]);

    const rawFacilities = Array.isArray(rawFacilitiesRes) ? rawFacilitiesRes : [];
    const rawVouchers = Array.isArray(rawVouchersRes) ? rawVouchersRes : [];

    const normalizedFacilities = rawFacilities.map(normalizeFacility);
    const allCourts: Court[] = [];
    const allRules: ApiPricingRule[] = [];
    const allProducts: PosProduct[] = [];

    await Promise.all(
      rawFacilities.map(async (f) => {
        const [fCourtsRes, fRulesRes, fPosRes] = await Promise.all([
          sportHubApi.listCourts(f.facility_id).catch(() => [] as ApiCourt[]),
          sportHubApi.listPricingRules(f.facility_id).catch(() => [] as ApiPricingRule[]),
          sportHubApi
            .listPosProducts(f.facility_id)
            .then((r) => (Array.isArray(r?.products) ? r.products : []))
            .catch(() => [] as ApiPosProduct[]),
        ]);
        const fCourts = Array.isArray(fCourtsRes) ? fCourtsRes : [];
        const fRules = Array.isArray(fRulesRes) ? fRulesRes : [];
        const fPos = Array.isArray(fPosRes) ? fPosRes : [];
        const rulesWithFac = fRules.map((r) => ({ ...r, facility_id: r.facility_id ?? f.facility_id }));
        allRules.push(...rulesWithFac);
        allCourts.push(...fCourts.map((c) => normalizeCourt(c, f.facility_id, rulesWithFac)));
        allProducts.push(...fPos.map(normalizePosProduct));
      })
    );

    const normalizedVouchers = rawVouchers.map(normalizeVoucher);

    setFacilities(normalizedFacilities);
    setPricingRules(allRules);
    setCourts(allCourts);
    setPosProducts(allProducts);
    setPromoCodes(normalizedVouchers);

    facilitiesRef.current = normalizedFacilities;
    posProductsRef.current = allProducts;

    return {
      facilities: normalizedFacilities,
      courts: allCourts,
      pricingRules: allRules,
      posProducts: allProducts,
      promoCodes: normalizedVouchers,
    };
  }, []);

  const hydrateBookingsList = useCallback(
    async (
      userProfile: CurrentUserProfile,
      scopeFacilityId?: number | null
    ): Promise<Booking[]> => {
      const params: { facility_id?: number; limit: number } = { limit: 100 };
      if (
        (userProfile.role === 'STAFF' || userProfile.role === 'BRANCH_MANAGER') &&
        scopeFacilityId
      ) {
        params.facility_id = scopeFacilityId;
      } else if (userProfile.role === 'SUPER_ADMIN' && scopeFacilityId) {
        params.facility_id = scopeFacilityId;
      }

      const res = await sportHubApi.listBookings(params);
      const facilitiesById = new Map<number, Facility>(
        facilitiesRef.current.map((f) => [Number(f.id), f])
      );
      const productsById = new Map<number, PosProduct>(
        posProductsRef.current.map((p) => [Number(p.id), p])
      );
      const existingById = new Map<string, Booking>(bookingsRef.current.map((b) => [b.id, b]));

      // Hydrate detail for bookings that have POS services so serviceItemId is available immediately
      const detailMap = new Map<number, ApiBookingDetail>();
      const bookingsWithPos = res.items.filter((b) => b.service_subtotal > 0).slice(0, 20);
      if (bookingsWithPos.length > 0) {
        await Promise.allSettled(
          bookingsWithPos.map(async (b) => {
            const detail = await sportHubApi.getBooking(b.booking_id);
            detailMap.set(b.booking_id, detail);
          })
        );
      }

      const normalized = res.items.map((summary) => {
        const sourceObj = detailMap.get(summary.booking_id) ?? summary;
        return normalizeBooking(sourceObj, {
          currentUser: userProfile,
          usersById: usersCacheRef.current,
          productsById,
          facilitiesById,
          existing: existingById.get(String(summary.booking_id)),
        });
      });

      setBookings(normalized);
      bookingsRef.current = normalized;
      return normalized;
    },
    []
  );

  const loadReportsAndAudit = useCallback(
    async (
      userProfile: CurrentUserProfile,
      options?: {
        facilityId?: string | 'ALL';
        dateFrom?: string;
        dateTo?: string;
        groupBy?: 'day' | 'month';
      }
    ) => {
      if (userProfile.role !== 'BRANCH_MANAGER' && userProfile.role !== 'SUPER_ADMIN') {
        setRevenueReport(null);
        setOccupancyReport(null);
        setCustomerDebts(null);
        setLogs([]);
        return;
      }

      const rawFacFilter =
        userProfile.role === 'BRANCH_MANAGER'
          ? options?.facilityId && options.facilityId !== 'ALL'
            ? options.facilityId
            : userProfile.facilityId
          : options?.facilityId && options.facilityId !== 'ALL'
            ? options.facilityId
            : undefined;
      const fid = parseNumericId(rawFacFilter) ?? undefined;

      const [revRes, occRes, debtsRes, auditRes] = await Promise.allSettled([
        sportHubApi.getRevenueReport({
          facility_id: fid,
          date_from: options?.dateFrom,
          date_to: options?.dateTo,
          group_by: options?.groupBy ?? 'day',
        }),
        sportHubApi.getOccupancyReport({
          facility_id: fid,
          date_from: options?.dateFrom,
          date_to: options?.dateTo,
        }),
        sportHubApi.getCustomerDebts({ facility_id: fid }),
        sportHubApi.getAuditLogs({ limit: 100 }),
      ]);

      if (revRes.status === 'fulfilled') setRevenueReport(revRes.value);
      if (occRes.status === 'fulfilled') setOccupancyReport(occRes.value);
      if (debtsRes.status === 'fulfilled') setCustomerDebts(debtsRes.value);
      if (auditRes.status === 'fulfilled') {
        setLogs(auditRes.value.items.map((a) => normalizeAuditLog(a, usersCacheRef.current)));
      }
    },
    []
  );

  const loadRoleScopedData = useCallback(
    async (
      userProfile: CurrentUserProfile | null,
      facilityOverride?: string | 'ALL'
    ) => {
      if (!userProfile || userProfile.role === 'GUEST') {
        setBookings([]);
        setMaintenanceBlocks([]);
        setStaffMembers([]);
        setLogs([]);
        setRevenueReport(null);
        setOccupancyReport(null);
        setCustomerDebts(null);
        return;
      }

      const activeFacilities = facilitiesRef.current;
      const defaultFacilityId =
        (facilityOverride && facilityOverride !== 'ALL' ? facilityOverride : undefined) ||
        userProfile.facilityId ||
        activeFacilities[0]?.id ||
        '1';

      // 1. Users list (for Manager/Admin -> powers Staff tab + customer name lookup on bookings/logs)
      if (userProfile.role === 'BRANCH_MANAGER' || userProfile.role === 'SUPER_ADMIN') {
        try {
          const allUsers = await sportHubApi.listUsers({ limit: 100 });
          const nextMap = new Map<number, ApiUser>();
          for (const u of allUsers) nextMap.set(u.user_id, u);
          usersCacheRef.current = nextMap;
          const staffList = allUsers
            .map(normalizeStaffMember)
            .filter((m): m is StaffMember => m !== null);
          setStaffMembers(staffList);
        } catch {
          setStaffMembers([]);
        }
      } else {
        setStaffMembers([]);
      }

      // 2. Vouchers (for Manager/Admin include facility-scoped vouchers)
      try {
        const vParams =
          userProfile.role === 'BRANCH_MANAGER' || userProfile.role === 'STAFF'
            ? { facility_id: parseNumericId(defaultFacilityId) ?? undefined }
            : undefined;
        const vouchers = await sportHubApi.listVouchers(vParams);
        setPromoCodes(vouchers.map(normalizeVoucher));
      } catch {
        // Keep public vouchers
      }

      // 3. Court blocks (for Staff/Manager/Admin)
      if (
        userProfile.role === 'STAFF' ||
        userProfile.role === 'BRANCH_MANAGER' ||
        userProfile.role === 'SUPER_ADMIN'
      ) {
        const targetFacIds: number[] =
          userProfile.role === 'SUPER_ADMIN'
            ? activeFacilities.map((f) => Number(f.id)).filter((n) => Number.isFinite(n))
            : [parseNumericId(defaultFacilityId)].filter((n): n is number => n !== null);

        const blockResults = await Promise.allSettled(
          targetFacIds.map(async (fid) => {
            const blocks = await sportHubApi.listCourtBlocks(fid);
            const openH =
              activeFacilities.find((f) => Number(f.id) === fid)?.openHour ?? OPEN_HOUR;
            return blocks.map((b) =>
              normalizeCourtBlock({ ...b, facility_id: b.facility_id ?? fid }, openH)
            );
          })
        );
        const mergedBlocks: MaintenanceBlock[] = [];
        for (const r of blockResults) {
          if (r.status === 'fulfilled') mergedBlocks.push(...r.value);
        }
        setMaintenanceBlocks(mergedBlocks);
      } else {
        setMaintenanceBlocks([]);
      }

      // 4. Bookings
      const scopeFid =
        userProfile.role === 'STAFF' || userProfile.role === 'BRANCH_MANAGER'
          ? parseNumericId(defaultFacilityId)
          : facilityOverride && facilityOverride !== 'ALL'
            ? parseNumericId(facilityOverride)
            : null;
      await hydrateBookingsList(userProfile, scopeFid).catch(() => {});

      // 5. Reports & Audit Logs (Manager/Admin)
      await loadReportsAndAudit(userProfile, {
        facilityId:
          userProfile.role === 'SUPER_ADMIN'
            ? (facilityOverride ?? 'ALL')
            : defaultFacilityId,
      });
    },
    [hydrateBookingsList, loadReportsAndAudit]
  );

  // ---------------------------------------------------------------------------
  // Mount Bootstrap, Auth-Lost Toast & Reactive Auth Sync
  // ---------------------------------------------------------------------------

  const clearRoleScopedState = useCallback(() => {
    setCustomerProfile({ name: 'Khách vãng lai', phone: '' });
    setBookings([]);
    setMaintenanceBlocks([]);
    setStaffMembers([]);
    setLogs([]);
    setRevenueReport(null);
    setOccupancyReport(null);
    setCustomerDebts(null);
  }, []);

  // Subscribe to auth-lost (secondary listener; AuthContext owns setOnAuthLost)
  useEffect(() => {
    return onAuthLost(() => {
      setPendingGuestSelection(null);
      clearRoleScopedState();
      pushToast({
        type: 'warning',
        title: 'Phiên đăng nhập đã hết hạn',
        description: 'Bạn đã được chuyển về chế độ Khách vãng lai (Guest). Vui lòng đăng nhập lại.',
      });
    });
  }, [clearRoleScopedState, pushToast]);

  // Load public catalog once on mount
  useEffect(() => {
    let cancelled = false;

    const bootstrapCatalog = async () => {
      setIsLoading(true);
      setApiError(null);
      try {
        const catalog = await loadPublicCatalog();
        if (cancelled) return;

        const firstFacId = catalog.facilities[0]?.id || '';
        if (firstFacId) {
          setAssignedFacilityIdState((prev) => prev || firstFacId);
          // Fire availability fetch without blocking catalogLoaded so the grid renders immediately
          void fetchAvailabilityForDate(firstFacId, getTodayISO());
        }
        if (!cancelled) {
          setCatalogLoaded(true);
        }
      } catch (error) {
        if (!cancelled) {
          const msg = reportApiError(error, 'Không thể kết nối máy chủ SportHub');
          setApiError(msg);
          setIsLoading(false);
        }
      }
    };

    void bootstrapCatalog();
    return () => {
      cancelled = true;
    };
  }, [loadPublicCatalog, fetchAvailabilityForDate, reportApiError]);

  // Sync tab, facility scope & role-scoped data whenever AuthContext identity changes
  useEffect(() => {
    if (isAuthInitializing || !catalogLoaded) {
      return;
    }

    let cancelled = false;
    const identityKey = currentUser ? `${currentUser.userId}:${role}` : 'GUEST';
    const prevIdentity = prevAuthIdentityRef.current;
    prevAuthIdentityRef.current = identityKey;

    const syncForAuthState = async () => {
      // Auto-sync activeTab to default tab on login/logout/role change
      setActiveTabState(ROLE_CONFIG[role].defaultTab);

      if (!currentUser || role === 'GUEST') {
        clearRoleScopedState();
        const firstFacId = facilitiesRef.current[0]?.id || '1';
        setAssignedFacilityIdState(firstFacId);
        setAdminFacilityFilterState('ALL');
        if (prevIdentity !== 'GUEST') {
          await refreshTrackedAvailability();
        }
        if (!cancelled) {
          setIsLoading(false);
        }
        return;
      }

      setCustomerProfile({
        name: currentUser.fullName,
        phone: currentUser.phone,
        email: currentUser.email,
        membershipTier: currentUser.membershipTier,
      });

      const fallbackFacId = facilitiesRef.current[0]?.id || '1';
      const firstAssignedFacId =
        currentUser.assignedFacilities[0]?.facilityId ||
        currentUser.facilityId ||
        fallbackFacId;
      const nextFacId =
        role === 'STAFF' || role === 'BRANCH_MANAGER'
          ? firstAssignedFacId
          : currentUser.facilityId || fallbackFacId;

      setAssignedFacilityIdState(nextFacId);
      setAdminFacilityFilterState(role === 'SUPER_ADMIN' ? 'ALL' : nextFacId);

      try {
        await loadRoleScopedData(currentUser, role === 'SUPER_ADMIN' ? 'ALL' : nextFacId);
        await refreshTrackedAvailability([{ facilityId: nextFacId, date: getTodayISO() }]);
      } catch (error) {
        if (!cancelled) {
          reportApiError(error, 'Không thể tải dữ liệu phiên làm việc', true);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void syncForAuthState();
    return () => {
      cancelled = true;
    };
  }, [
    isAuthInitializing,
    catalogLoaded,
    currentUser,
    role,
    clearRoleScopedState,
    loadRoleScopedData,
    refreshTrackedAvailability,
    reportApiError,
  ]);

  // ---------------------------------------------------------------------------
  // Refresh Helpers
  // ---------------------------------------------------------------------------

  const refreshAllData = useCallback(async () => {
    setIsSyncing(true);
    setApiError(null);
    try {
      await loadPublicCatalog();
      await loadRoleScopedData(currentUserRef.current, adminFacilityFilter);
      await refreshTrackedAvailability();
    } catch (error) {
      const msg = reportApiError(error, 'Lỗi đồng bộ dữ liệu');
      setApiError(msg);
    } finally {
      setIsSyncing(false);
    }
  }, [
    loadPublicCatalog,
    loadRoleScopedData,
    adminFacilityFilter,
    refreshTrackedAvailability,
    reportApiError,
  ]);

  const refreshReports = useCallback(
    async (params?: {
      facilityId?: string | 'ALL';
      dateFrom?: string;
      dateTo?: string;
      groupBy?: 'day' | 'month';
    }) => {
      const user = currentUserRef.current;
      if (!user) return;
      setIsSyncing(true);
      try {
        await loadReportsAndAudit(user, params);
      } catch (error) {
        reportApiError(error, 'Không thể tải báo cáo');
      } finally {
        setIsSyncing(false);
      }
    },
    [loadReportsAndAudit, reportApiError]
  );

  // ---------------------------------------------------------------------------
  // Auth Actions (Delegating to AuthContext) & Facility Scoping
  // ---------------------------------------------------------------------------

  const logoutToGuest = useCallback(async () => {
    setIsSyncing(true);
    try {
      setPendingGuestSelection(null);
      await authLogout();
      pushToast({
        type: 'info',
        title: 'Đã đăng xuất',
        description: 'Bạn đang xem với vai trò Khách vãng lai (Guest).',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [authLogout, pushToast]);

  const loginWithCredentials = useCallback(
    async (
      identifier: string,
      password: string,
      rememberMe = true
    ): Promise<{ ok: boolean; error?: string; role?: UserRole }> => {
      setIsSyncing(true);
      try {
        const res = await authLogin(identifier, password, rememberMe);
        if (res.ok && res.role) {
          pushToast({
            type: 'success',
            title: 'Đăng nhập thành công!',
            description: `Vai trò: ${ROLE_CONFIG[res.role].label}`,
          });
        } else if (!res.ok && res.error) {
          pushToast({
            type: 'error',
            title: 'Đăng nhập thất bại',
            description: res.error,
          });
        }
        return res;
      } finally {
        setIsSyncing(false);
      }
    },
    [authLogin, pushToast]
  );

  const registerCustomer = useCallback(
    async (params: {
      fullName: string;
      phone: string;
      email?: string;
      password: string;
      rememberMe?: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      setIsSyncing(true);
      try {
        const res = await authRegister(params);
        if (res.ok) {
          pushToast({
            type: 'success',
            title: 'Đăng ký thành công!',
            description: `Chào mừng ${params.fullName.trim()} đến với SportHub.`,
          });
        } else if (res.error) {
          pushToast({
            type: 'error',
            title: 'Đăng ký tài khoản thất bại',
            description: res.error,
          });
        }
        return res;
      } finally {
        setIsSyncing(false);
      }
    },
    [authRegister, pushToast]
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
      if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
        if (
          allowedScopedFacilityIds.length > 0 &&
          !allowedScopedFacilityIds.includes(facilityId)
        ) {
          return;
        }
        setAssignedFacilityIdState(facilityId);
        setAdminFacilityFilterState(facilityId);
        if (currentUserRef.current) {
          void loadRoleScopedData(currentUserRef.current, facilityId);
        }
        void fetchAvailabilityForDate(facilityId, getTodayISO());
        return;
      }
      setAssignedFacilityIdState(facilityId);
      void fetchAvailabilityForDate(facilityId, getTodayISO());
    },
    [role, allowedScopedFacilityIds, loadRoleScopedData, fetchAvailabilityForDate]
  );

  const setAdminFacilityFilter = useCallback(
    (filter: 'ALL' | string) => {
      if (role === 'STAFF' || role === 'BRANCH_MANAGER') {
        // Multi-facility BRANCH_MANAGER may switch ONLY among their assignedFacilities
        if (
          role === 'BRANCH_MANAGER' &&
          filter !== 'ALL' &&
          allowedScopedFacilityIds.includes(filter)
        ) {
          setAssignedFacilityIdState(filter);
          setAdminFacilityFilterState(filter);
          if (currentUserRef.current) {
            void loadRoleScopedData(currentUserRef.current, filter);
          }
          void fetchAvailabilityForDate(filter, getTodayISO());
          return;
        }
        setAdminFacilityFilterState(assignedFacilityId);
        return;
      }
      setAdminFacilityFilterState(filter);
      if (currentUserRef.current && currentUserRef.current.role === 'SUPER_ADMIN') {
        void loadReportsAndAudit(currentUserRef.current, { facilityId: filter });
      }
    },
    [
      role,
      allowedScopedFacilityIds,
      assignedFacilityId,
      loadRoleScopedData,
      loadReportsAndAudit,
      fetchAvailabilityForDate,
    ]
  );

  // ---------------------------------------------------------------------------
  // Pricing Preview & Voucher Validation
  // ---------------------------------------------------------------------------

  const previewBookingPrice = useCallback(
    async (params: {
      facilityId: string;
      items: BookingItemInput[];
      voucherCode?: string | null;
      source?: 'ONLINE' | 'WALK_IN';
      depositRate?: number | null;
    }): Promise<ApiPricePreview | null> => {
      const fid = parseNumericId(params.facilityId);
      if (!fid || params.items.length === 0) return null;
      try {
        return await sportHubApi.previewPrice({
          facility_id: fid,
          items: params.items,
          voucher_code: params.voucherCode || null,
          source: params.source ?? 'ONLINE',
          deposit_rate: params.depositRate ?? null,
        });
      } catch (error) {
        reportApiError(error, 'Không thể tính giá chi tiết', true);
        return null;
      }
    },
    [reportApiError]
  );

  const validateVoucherCode = useCallback(
    async (params: {
      code: string;
      facilityId: string;
      subtotal?: number;
      items?: BookingItemInput[];
    }): Promise<{ ok: boolean; data?: ApiVoucherValidation; error?: string }> => {
      const fid = parseNumericId(params.facilityId);
      if (!fid || !params.code.trim()) {
        return { ok: false, error: 'Vui lòng nhập mã giảm giá hợp lệ.' };
      }
      try {
        const data = await sportHubApi.validateVoucher({
          code: params.code.trim().toUpperCase(),
          facility_id: fid,
          subtotal: params.subtotal,
          items: params.items,
        });
        return { ok: true, data };
      } catch (error) {
        const msg = reportApiError(error, 'Mã giảm giá không áp dụng được');
        return { ok: false, error: msg };
      }
    },
    [reportApiError]
  );

  // ---------------------------------------------------------------------------
  // Customer & Booking Lifecycle Actions (Real FastAPI + TiDB Cloud)
  // ---------------------------------------------------------------------------

  const fetchBookingDetail = useCallback(
    async (bookingId: string): Promise<Booking | null> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return null;
      try {
        const detail = await sportHubApi.getBooking(bid);
        const facilitiesById = new Map<number, Facility>(
          facilitiesRef.current.map((f) => [Number(f.id), f])
        );
        const productsById = new Map<number, PosProduct>(
          posProductsRef.current.map((p) => [Number(p.id), p])
        );
        const existing = bookingsRef.current.find((b) => b.id === String(bid));
        const normalized = normalizeBooking(detail, {
          currentUser: currentUserRef.current,
          usersById: usersCacheRef.current,
          productsById,
          facilitiesById,
          existing,
        });
        setBookings((prev) => {
          const exists = prev.some((b) => b.id === normalized.id);
          return exists
            ? prev.map((b) => (b.id === normalized.id ? normalized : b))
            : [normalized, ...prev];
        });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể tải chi tiết đơn', true);
        return null;
      }
    },
    [reportApiError]
  );

  const fetchBookingInvoice = useCallback(
    async (bookingId: string): Promise<ApiBookingInvoice | null> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return null;
      try {
        return await sportHubApi.getBookingInvoice(bid);
      } catch (error) {
        reportApiError(error, 'Không thể tải hóa đơn');
        return null;
      }
    },
    [reportApiError]
  );

  const createHoldBookings = useCallback(
    async (params: {
      courtId: string;
      dates: string[];
      startSlot: number;
      slotCount: number;
      customerName: string;
      customerPhone: string;
      promo?: PromoCode | null;
      depositPercent: number;
      isRecurring?: boolean;
      conflictStrategy?: ApiConflictStrategy;
    }): Promise<Booking[]> => {
      const court = courts.find((c) => c.id === params.courtId);
      if (!court || params.dates.length === 0) {
        pushToast({
          type: 'error',
          title: 'Thiếu thông tin đặt sân',
          description: 'Vui lòng chọn sân và khung giờ hợp lệ.',
        });
        return [];
      }

      const facility = facilities.find((f) => f.id === court.facilityId);
      const openHour = facility?.openHour ?? OPEN_HOUR;
      const startTime = slotToTime(params.startSlot, openHour);
      const endTime = slotToTime(params.startSlot + params.slotCount, openHour);
      const facilityNumId = Number(court.facilityId);
      const courtNumId = Number(court.id);

      setIsSyncing(true);
      try {
        let createdSummaries: ApiBookingSummary[] = [];

        if (params.isRecurring) {
          const sortedDates = [...params.dates].sort();
          const startDate = sortedDates[0];
          const endDate = sortedDates[sortedDates.length - 1];
          const daysSet = new Set<number>();
          for (const dStr of sortedDates) {
            const [y, m, d] = dStr.split('-').map(Number);
            const jsDay = new Date(y, m - 1, d).getDay();
            daysSet.add(jsWeekdayToBackendWeekday(jsDay));
          }

          const recurringRes = await sportHubApi.createRecurringBooking({
            facility_id: facilityNumId,
            court_ids: [courtNumId],
            start_date: startDate,
            end_date: endDate,
            days_of_week: Array.from(daysSet).sort((a, b) => a - b),
            start_time: startTime,
            end_time: endTime,
            conflict_strategy: params.conflictStrategy ?? 'SKIP_CONFLICTS',
            voucher_code: params.promo?.code ?? null,
            source: 'ONLINE',
            deposit_rate: Math.max(0, Math.min(1, params.depositPercent / 100)),
            note: `Đặt định kỳ (${sortedDates.length} buổi)`,
          });
          createdSummaries = recurringRes.bookings;

          if (recurringRes.skipped_count > 0) {
            pushToast({
              type: 'info',
              title: `Đã tạo ${recurringRes.created_count} buổi định kỳ`,
              description: `Đã bỏ qua ${recurringRes.skipped_count} ngày trùng lịch.`,
            });
          }
        } else {
          // Single-session or multi-date online booking (HOLDING with 10-min TTL)
          const items: BookingItemInput[] = params.dates.map((date) => ({
            court_id: courtNumId,
            date,
            start_time: startTime,
            end_time: endTime,
          }));
          const summary = await sportHubApi.createBooking({
            facility_id: facilityNumId,
            items,
            voucher_code: params.promo?.code ?? null,
            source: 'ONLINE',
            deposit_rate: Math.max(0, Math.min(1, params.depositPercent / 100)),
          });
          createdSummaries = [summary];
        }

        const facilitiesById = new Map<number, Facility>(
          facilitiesRef.current.map((f) => [Number(f.id), f])
        );
        const productsById = new Map<number, PosProduct>(
          posProductsRef.current.map((p) => [Number(p.id), p])
        );
        const normalizedCreated = createdSummaries.map((s) =>
          normalizeBooking(s, {
            currentUser: currentUserRef.current,
            usersById: usersCacheRef.current,
            productsById,
            facilitiesById,
          })
        );

        // Refresh bookings + live availability in TiDB
        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability(
          params.dates.slice(0, 4).map((d) => ({ facilityId: court.facilityId, date: d }))
        );

        return normalizedCreated;
      } catch (error) {
        reportApiError(error, 'Không thể giữ chỗ đặt sân');
        return [];
      } finally {
        setIsSyncing(false);
      }
    },
    [
      courts,
      facilities,
      pushToast,
      hydrateBookingsList,
      refreshTrackedAvailability,
      reportApiError,
    ]
  );

  const initiateBookingPayment = useCallback(
    async (
      bookingId: string,
      provider: ApiPaymentProvider = 'VIETQR',
      options?: { transactionType?: 'DEPOSIT' | 'FINAL'; amount?: number; note?: string }
    ): Promise<ApiCreatePaymentResponse | null> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return null;
      try {
        const res = await sportHubApi.createPayment(bid, {
          provider,
          transaction_type: options?.transactionType ?? 'DEPOSIT',
          amount: options?.amount ?? null,
          note: options?.note ?? null,
        });
        return {
          ...res,
          qr_url: res.qr_url ?? res.qr_content ?? res.payment_url,
          qr_payload: res.qr_payload ?? res.qr_content ?? res.transfer_note,
        };
      } catch (error) {
        reportApiError(error, 'Không thể khởi tạo giao dịch thanh toán');
        return null;
      }
    },
    [reportApiError]
  );

  const pollPaymentStatus = useCallback(
    async (paymentId: number): Promise<ApiPayment | null> => {
      try {
        const payment = await sportHubApi.getPayment(paymentId);
        if (payment.status === 'SUCCESS' && currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
          await refreshTrackedAvailability();
        }
        return payment;
      } catch {
        return null;
      }
    },
    [hydrateBookingsList, refreshTrackedAvailability]
  );

  const confirmHoldBookings = useCallback(
    async (
      bookingIds: string[],
      paymentInfo?: { provider?: ApiPaymentProvider; amount?: number }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (bookingIds.length === 0) return { ok: false, error: 'Không có đơn nào để xác nhận.' };
      const provider: ApiPaymentProvider = paymentInfo?.provider ?? 'VIETQR';

      setIsSyncing(true);
      try {
        const affectedDates: Array<{ facilityId: string; date: string }> = [];

        for (const idStr of bookingIds) {
          const bid = parseNumericId(idStr);
          if (!bid) continue;

          // Fetch fresh booking summary/detail from backend for accurate code & amounts
          const detail = await sportHubApi.getBooking(bid);
          const firstDate = detail.first_slot?.date ?? getTodayISO();
          affectedDates.push({ facilityId: String(detail.facility_id), date: firstDate });

          const depositRemaining = Math.max(0, detail.deposit_required - detail.paid_amount);
          const fallbackRemaining = Math.max(0, detail.grand_total - detail.paid_amount);
          const amountToPay =
            paymentInfo?.amount ??
            (depositRemaining > 0 ? depositRemaining : fallbackRemaining);

          if (amountToPay <= 0) {
            continue;
          }

          if (provider === 'CASH') {
            await sportHubApi.createPayment(bid, {
              provider: 'CASH',
              transaction_type: depositRemaining > 0 ? 'DEPOSIT' : 'FINAL',
              amount: amountToPay,
              note: 'Xác nhận thanh toán tiền mặt',
            });
          } else {
            // Try real HMAC-signed webhook first (records VIETQR/VNPAY/MOMO in TiDB and transitions HOLDING -> CONFIRMED)
            try {
              await sportHubApi.simulateWebhookOrMockPay(
                provider,
                {
                  provider_tx_id: `${provider}-${detail.booking_code}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  booking_code: detail.booking_code,
                  amount: amountToPay,
                  status: 'SUCCESS',
                },
                { webhookSecret: DEV_WEBHOOK_SECRET }
              );
            } catch (webhookErr) {
              // If backend uses a custom SV_WEBHOOK_SECRET not matching frontend env, fall back cleanly to CASH settlement
              if (isApiError(webhookErr) && webhookErr.status === 401) {
                await sportHubApi.createPayment(bid, {
                  provider: 'CASH',
                  transaction_type: depositRemaining > 0 ? 'DEPOSIT' : 'FINAL',
                  amount: amountToPay,
                  note: `Xác nhận thanh toán (${provider})`,
                });
              } else {
                throw webhookErr;
              }
            }
          }
        }

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability(affectedDates);

        pushToast({
          type: 'success',
          title: 'Thanh toán & đặt sân thành công!',
          description: `Đã xác nhận ${bookingIds.length} đơn đặt sân trên hệ thống.`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Xác nhận thanh toán thất bại');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [hydrateBookingsList, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const releaseHoldBookings = useCallback(
    async (bookingIds: string[]) => {
      if (bookingIds.length === 0) return;
      setIsSyncing(true);
      try {
        const affectedDates: Array<{ facilityId: string; date: string }> = [];
        for (const idStr of bookingIds) {
          const bid = parseNumericId(idStr);
          if (!bid) continue;
          const existing = bookingsRef.current.find((b) => b.id === idStr);
          if (existing) {
            affectedDates.push({ facilityId: existing.facilityId, date: existing.date });
          }
          await sportHubApi
            .cancelBooking(bid, { reason: 'Hủy giữ chỗ / hết thời gian thanh toán' })
            .catch(() => {});
        }

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability(affectedDates);
      } finally {
        setIsSyncing(false);
      }
    },
    [hydrateBookingsList, refreshTrackedAvailability]
  );

  const cancelBooking = useCallback(
    async (
      bookingId: string,
      reason?: string
    ): Promise<{ ok: boolean; data?: ApiCancelBookingResponse; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      setIsSyncing(true);
      try {
        const data = await sportHubApi.cancelBooking(bid, {
          reason: reason?.trim() || 'Khách hàng hủy lịch',
        });

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
          if (
            currentUserRef.current.role === 'BRANCH_MANAGER' ||
            currentUserRef.current.role === 'SUPER_ADMIN'
          ) {
            await loadReportsAndAudit(currentUserRef.current, {
              facilityId: adminFacilityFilter,
            }).catch(() => {});
          }
        }
        await refreshTrackedAvailability(
          target ? [{ facilityId: target.facilityId, date: target.date }] : undefined
        );

        pushToast({
          type: data.refund_amount > 0 ? 'info' : 'warning',
          title: `Đã hủy đơn ${data.booking_code}`,
          description: data.refund_policy,
        });
        return { ok: true, data };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể hủy đơn đặt sân');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [
      hydrateBookingsList,
      loadReportsAndAudit,
      adminFacilityFilter,
      refreshTrackedAvailability,
      pushToast,
      reportApiError,
    ]
  );

  const rescheduleBooking = useCallback(
    async (
      bookingId: string,
      newCourtId: string,
      newDate: string,
      newStartSlot: number,
      newSlotCount: number,
      reason?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      const cid = parseNumericId(newCourtId);
      if (!bid || !cid) return { ok: false, error: 'Không tìm thấy đơn hoặc sân.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      const court = courts.find((c) => c.id === newCourtId);
      const facility = facilities.find((f) => f.id === (court?.facilityId ?? target?.facilityId));
      const openHour = facility?.openHour ?? OPEN_HOUR;

      setIsSyncing(true);
      try {
        await sportHubApi.rescheduleBooking(bid, {
          items: [
            {
              court_id: cid,
              date: newDate,
              start_time: slotToTime(newStartSlot, openHour),
              end_time: slotToTime(newStartSlot + newSlotCount, openHour),
            },
          ],
          reason: reason?.trim() || 'Đổi lịch đặt sân',
        });

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        const targets: Array<{ facilityId: string; date: string }> = [];
        if (target) targets.push({ facilityId: target.facilityId, date: target.date });
        if (court) targets.push({ facilityId: court.facilityId, date: newDate });
        await refreshTrackedAvailability(targets);

        pushToast({
          type: 'success',
          title: `Đã đổi lịch đơn ${target?.code ?? `#${bid}`}`,
          description: `${court?.name ?? `Sân #${cid}`} • ${formatSlotRange(newStartSlot, newSlotCount)} (${newDate})`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể đổi lịch đặt sân');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [courts, facilities, hydrateBookingsList, refreshTrackedAvailability, pushToast, reportApiError]
  );

  // ---------------------------------------------------------------------------
  // Staff Onsite & POS Actions
  // ---------------------------------------------------------------------------

  const createWalkInBooking = useCallback(
    async (params: {
      courtId: string;
      date: string;
      startSlot: number;
      slotCount: number;
      customerName: string;
      customerPhone: string;
      autoCheckIn: boolean;
      customerId?: number;
    }): Promise<{ ok: boolean; booking?: Booking; error?: string }> => {
      const court = courts.find((c) => c.id === params.courtId);
      if (!court) return { ok: false, error: 'Không tìm thấy sân.' };

      const facility = facilities.find((f) => f.id === court.facilityId);
      const openHour = facility?.openHour ?? OPEN_HOUR;
      const cleanName = params.customerName.trim() || 'Khách vãng lai';
      const cleanPhone = params.customerPhone.trim() || 'Tại quầy';

      setIsSyncing(true);
      try {
        const created = await sportHubApi.createBooking({
          facility_id: Number(court.facilityId),
          items: [
            {
              court_id: Number(court.id),
              date: params.date,
              start_time: slotToTime(params.startSlot, openHour),
              end_time: slotToTime(params.startSlot + params.slotCount, openHour),
            },
          ],
          source: 'WALK_IN',
          customer_id: params.customerId ?? null,
          initial_status: params.autoCheckIn ? 'CHECKED_IN' : 'CONFIRMED',
          note: `Khách: ${cleanName} (${cleanPhone}) | Walk-in tại quầy`,
        });

        const facilitiesById = new Map<number, Facility>(
          facilitiesRef.current.map((f) => [Number(f.id), f])
        );
        const productsById = new Map<number, PosProduct>(
          posProductsRef.current.map((p) => [Number(p.id), p])
        );
        const normalized = normalizeBooking(created, {
          currentUser: currentUserRef.current,
          usersById: usersCacheRef.current,
          productsById,
          facilitiesById,
        });

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability([{ facilityId: court.facilityId, date: params.date }]);

        pushToast({
          type: 'success',
          title: `Đã tạo đơn Walk-in ${normalized.code}`,
          description: `${court.name} • ${params.autoCheckIn ? 'Đã Check-in ngay' : 'Đã giữ lịch'}`,
        });
        return { ok: true, booking: normalized };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể tạo đơn Walk-in');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [courts, facilities, hydrateBookingsList, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const checkInBooking = useCallback(
    async (bookingId: string): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      const court = courts.find((c) => c.id === target?.courtId);

      setIsSyncing(true);
      try {
        await sportHubApi.checkInBooking(bid);
        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability(
          target ? [{ facilityId: target.facilityId, date: target.date }] : undefined
        );
        pushToast({
          type: 'success',
          title: `Check-in thành công: ${court?.name ?? target?.code ?? `#${bid}`}`,
          description: `${target?.customerName ?? 'Khách'} đã vào sân (Live).`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể Check-in');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [courts, hydrateBookingsList, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const markNoShow = useCallback(
    async (bookingId: string, reason?: string): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      setIsSyncing(true);
      try {
        await sportHubApi.markNoShowBooking(bid, { reason: reason ?? 'Khách không đến nhận sân' });
        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
        }
        await refreshTrackedAvailability(
          target ? [{ facilityId: target.facilityId, date: target.date }] : undefined
        );
        pushToast({
          type: 'warning',
          title: `Đã đánh dấu No-show: ${target?.code ?? `#${bid}`}`,
          description: 'Slot đã được giải phóng trên hệ thống.',
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể đánh dấu No-show');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [hydrateBookingsList, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const moveBookingCourt = useCallback(
    async (bookingId: string, targetCourtId: string): Promise<{ ok: boolean; error?: string }> => {
      const target = bookingsRef.current.find((b) => b.id === bookingId);
      if (!target) return { ok: false, error: 'Không tìm thấy đơn đặt sân.' };
      return rescheduleBooking(
        bookingId,
        targetCourtId,
        target.date,
        target.startSlot,
        target.slotCount,
        'Đổi sân tại quầy'
      );
    },
    [rescheduleBooking]
  );

  const extendBooking = useCallback(
    async (bookingId: string, extraSlots: number): Promise<{ ok: boolean; error?: string }> => {
      const target = bookingsRef.current.find((b) => b.id === bookingId);
      if (!target) return { ok: false, error: 'Không tìm thấy đơn đặt sân.' };
      return rescheduleBooking(
        bookingId,
        target.courtId,
        target.date,
        target.startSlot,
        target.slotCount + extraSlots,
        `Gia hạn +${extraSlots * 30} phút`
      );
    },
    [rescheduleBooking]
  );

  const refreshFacilityPosProducts = useCallback(async (facilityId: number) => {
    try {
      const res = await sportHubApi.listPosProducts(facilityId);
      const updated = res.products.map(normalizePosProduct);
      setPosProducts((prev) => {
        const others = prev.filter((p) => p.facilityId !== String(facilityId));
        return [...others, ...updated];
      });
    } catch {
      // ignore
    }
  }, []);

  const addPosItem = useCallback(
    async (
      bookingId: string,
      productId: string,
      quantity = 1
    ): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      const pid = parseNumericId(productId);
      if (!bid || !pid) return { ok: false, error: 'Thiếu mã đơn hoặc sản phẩm.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      setIsSyncing(true);
      try {
        await sportHubApi.addBookingService(bid, {
          items: [{ product_id: pid, quantity }],
        });

        await Promise.all([
          fetchBookingDetail(bookingId),
          target ? refreshFacilityPosProducts(Number(target.facilityId)) : Promise.resolve(),
        ]);

        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể thêm dịch vụ POS');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [fetchBookingDetail, refreshFacilityPosProducts, reportApiError]
  );

  const removePosItem = useCallback(
    async (bookingId: string, productIdOrItemId: string): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      setIsSyncing(true);
      try {
        // Ensure we have real serviceItemId from GET /bookings/{id}
        let target = bookingsRef.current.find((b) => b.id === bookingId);
        if (!target || target.posItems.every((i) => i.serviceItemId == null)) {
          target = (await fetchBookingDetail(bookingId)) ?? target;
        }
        if (!target) return { ok: false, error: 'Không tìm thấy đơn đặt sân.' };

        const matchByItemId = target.posItems.find(
          (i) => i.serviceItemId != null && String(i.serviceItemId) === productIdOrItemId
        );
        // Find the last matching line for this productId
        const matchingByProduct = target.posItems.filter((i) => i.productId === productIdOrItemId);
        const targetItem = matchByItemId ?? matchingByProduct[matchingByProduct.length - 1];

        if (!targetItem?.serviceItemId) {
          return { ok: false, error: 'Không tìm thấy dòng dịch vụ cần xóa.' };
        }

        await sportHubApi.deleteBookingService(bid, targetItem.serviceItemId);

        await Promise.all([
          fetchBookingDetail(bookingId),
          refreshFacilityPosProducts(Number(target.facilityId)),
        ]);
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể xóa dịch vụ POS');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [fetchBookingDetail, refreshFacilityPosProducts, reportApiError]
  );

  const checkoutBooking = useCallback(
    async (
      bookingId: string,
      paymentMethod: ApiPaymentProvider = 'CASH',
      note?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      setIsSyncing(true);
      try {
        const detail = await sportHubApi.checkOutBooking(bid, {
          settle_remaining: true,
          provider: paymentMethod,
          note: note ?? 'Thanh toán tất toán tại quầy',
        });

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
          if (
            currentUserRef.current.role === 'BRANCH_MANAGER' ||
            currentUserRef.current.role === 'SUPER_ADMIN'
          ) {
            await loadReportsAndAudit(currentUserRef.current, {
              facilityId: adminFacilityFilter,
            }).catch(() => {});
          }
        }
        await refreshTrackedAvailability(
          target ? [{ facilityId: target.facilityId, date: target.date }] : undefined
        );

        pushToast({
          type: 'success',
          title: `Đã chốt đơn ${detail.booking_code}`,
          description: `Tổng thanh toán: ${formatVND(detail.grand_total)} • Trạng thái: Hoàn tất.`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể Check-out & chốt đơn');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [
      hydrateBookingsList,
      loadReportsAndAudit,
      adminFacilityFilter,
      refreshTrackedAvailability,
      pushToast,
      reportApiError,
    ]
  );

  // ---------------------------------------------------------------------------
  // Manager & Super Admin Actions (Real FastAPI + TiDB Cloud)
  // ---------------------------------------------------------------------------

  const updateCourtPricing = useCallback(
    async (courtId: string, pricing: CourtPricing): Promise<{ ok: boolean; error?: string }> => {
      const cid = parseNumericId(courtId);
      const court = courts.find((c) => c.id === courtId);
      if (!cid || !court) return { ok: false, error: 'Không tìm thấy sân.' };

      const fid = Number(court.facilityId);
      const facility = facilities.find((f) => f.id === court.facilityId);
      const openTime = facility?.openTime ?? '06:00';
      const closeTime = facility?.closeTime ?? '23:00';

      setIsSyncing(true);
      try {
        const currentRules = await sportHubApi.listPricingRules(fid, {
          sport_type: court.sport,
        });
        const courtRules = currentRules.filter(
          (r) => r.court_id === cid && r.is_active !== false
        );

        if (courtRules.length > 0) {
          // Update existing court-specific pricing rules via PATCH /pricing-rules/{id}
          await Promise.all(
            courtRules.map((rule) => {
              const isPeak = rule.start_time >= '17:00' && rule.start_time < '21:00';
              const isEvening = rule.end_time > '18:00';
              return sportHubApi.updatePricingRule(rule.rule_id, {
                price_per_hour: isPeak ? pricing.peakRatePerHour : pricing.normalRatePerHour,
                lighting_fee_per_hour: isEvening ? pricing.lightingSurchargePerHour : 0,
              });
            })
          );
        } else {
          // Create court-specific override rules (priority 10) for WEEKDAY and WEEKEND
          const dayTypes: Array<'WEEKDAY' | 'WEEKEND'> = ['WEEKDAY', 'WEEKEND'];
          for (const dayType of dayTypes) {
            await sportHubApi.createPricingRule(fid, {
              name: `${court.name} — Giờ thường sáng/chiều (${dayType})`,
              sport_type: court.sport,
              court_id: cid,
              day_type: dayType,
              start_time: openTime,
              end_time: '17:00',
              price_per_hour: pricing.normalRatePerHour,
              lighting_fee_per_hour: 0,
              priority: 10,
            });
            await sportHubApi.createPricingRule(fid, {
              name: `${court.name} — Giờ vàng (${dayType})`,
              sport_type: court.sport,
              court_id: cid,
              day_type: dayType,
              start_time: '17:00',
              end_time: '21:00',
              price_per_hour: pricing.peakRatePerHour,
              lighting_fee_per_hour: pricing.lightingSurchargePerHour,
              priority: 10,
            });
            if (closeTime > '21:00') {
              await sportHubApi.createPricingRule(fid, {
                name: `${court.name} — Giờ tối muộn (${dayType})`,
                sport_type: court.sport,
                court_id: cid,
                day_type: dayType,
                start_time: '21:00',
                end_time: closeTime,
                price_per_hour: pricing.normalRatePerHour,
                lighting_fee_per_hour: pricing.lightingSurchargePerHour,
                priority: 10,
              });
            }
          }
        }

        await loadPublicCatalog();
        await refreshTrackedAvailability();

        pushToast({
          type: 'success',
          title: `Đã lưu bảng giá ${court.name}`,
          description: `Thường ${formatVND(pricing.normalRatePerHour)}/g • Vàng ${formatVND(pricing.peakRatePerHour)}/g • Đèn ${formatVND(pricing.lightingSurchargePerHour)}/g`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể cập nhật bảng giá');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [courts, facilities, loadPublicCatalog, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const addMaintenanceBlock = useCallback(
    async (block: Omit<MaintenanceBlock, 'id'>): Promise<{ ok: boolean; error?: string }> => {
      const cid = parseNumericId(block.courtId);
      if (!cid) return { ok: false, error: 'Sân không hợp lệ.' };

      const court = courts.find((c) => c.id === block.courtId);
      const facility = facilities.find((f) => f.id === (court?.facilityId ?? block.facilityId));
      const openHour = facility?.openHour ?? OPEN_HOUR;

      setIsSyncing(true);
      try {
        const reasonText =
          block.type === 'EVENT' ? `[Sự kiện] ${block.reason.trim()}` : block.reason.trim();
        await sportHubApi.createCourtBlock(cid, {
          start_at: dateAndSlotToIso(block.date, block.startSlot, openHour),
          end_at: dateAndSlotToIso(block.date, block.startSlot + block.slotCount, openHour),
          reason: reasonText,
        });

        await loadRoleScopedData(currentUserRef.current, adminFacilityFilter);
        await refreshTrackedAvailability([
          { facilityId: court?.facilityId ?? block.facilityId, date: block.date },
        ]);

        pushToast({
          type: 'info',
          title: `Đã khóa ${court?.name ?? `Sân #${cid}`}`,
          description: `${formatSlotRange(block.startSlot, block.slotCount)} — ${block.reason}`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể tạo lịch khóa sân');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [
      courts,
      facilities,
      loadRoleScopedData,
      adminFacilityFilter,
      refreshTrackedAvailability,
      pushToast,
      reportApiError,
    ]
  );

  const removeMaintenanceBlock = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const blockId = parseNumericId(id);
      if (!blockId) return { ok: false, error: 'Mã khóa sân không hợp lệ.' };

      const block = maintenanceBlocks.find((m) => m.id === id);
      const court = courts.find((c) => c.id === block?.courtId);

      setIsSyncing(true);
      try {
        await sportHubApi.deleteCourtBlock(blockId);
        await loadRoleScopedData(currentUserRef.current, adminFacilityFilter);
        await refreshTrackedAvailability(
          block ? [{ facilityId: block.facilityId, date: block.date }] : undefined
        );

        pushToast({
          type: 'success',
          title: 'Đã mở khóa khung giờ',
          description: `${court?.name ?? ''} đã sẵn sàng nhận lịch trở lại.`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể gỡ lịch khóa sân');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [
      maintenanceBlocks,
      courts,
      loadRoleScopedData,
      adminFacilityFilter,
      refreshTrackedAvailability,
      pushToast,
      reportApiError,
    ]
  );

  const markRefundProcessed = useCallback(
    async (
      bookingId: string,
      options?: { amount?: number; reason?: string; provider?: ApiPaymentProvider }
    ): Promise<{ ok: boolean; error?: string }> => {
      const bid = parseNumericId(bookingId);
      if (!bid) return { ok: false, error: 'Mã đơn không hợp lệ.' };

      const target = bookingsRef.current.find((b) => b.id === bookingId);
      setIsSyncing(true);
      try {
        const res = await sportHubApi.processRefund(bid, {
          amount: options?.amount ?? null,
          reason: options?.reason ?? 'Hoàn tiền cọc theo phê duyệt của quản lý',
          provider: options?.provider ?? 'VIETQR',
        });

        if (currentUserRef.current) {
          await hydrateBookingsList(currentUserRef.current).catch(() => {});
          await loadReportsAndAudit(currentUserRef.current, {
            facilityId: adminFacilityFilter,
          }).catch(() => {});
        }

        pushToast({
          type: 'success',
          title: `Đã xác nhận hoàn cọc ${target?.code ?? `#${bid}`}`,
          description: `Số tiền hoàn: ${formatVND(res.amount)}`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể xử lý hoàn tiền');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [hydrateBookingsList, loadReportsAndAudit, adminFacilityFilter, pushToast, reportApiError]
  );

  const addFacility = useCallback(
    async (facility: Omit<Facility, 'id'>): Promise<Facility | null> => {
      setIsSyncing(true);
      try {
        const openTime =
          facility.openTime ?? `${String(facility.openHour || 6).padStart(2, '0')}:00`;
        const closeTime =
          facility.closeTime ?? `${String(facility.closeHour || 23).padStart(2, '0')}:00`;
        const created = await sportHubApi.createFacility({
          name: facility.name.trim(),
          address: facility.address.trim(),
          open_time: openTime,
          close_time: closeTime,
          slot_step_minutes: facility.slotStepMinutes === 60 ? 60 : 30,
          deposit_rate: facility.depositRate ?? 0.3,
          amenities: facility.amenities ?? null,
        });
        await loadPublicCatalog();
        const normalized = normalizeFacility(created);
        pushToast({
          type: 'success',
          title: `Đã thêm cơ sở ${normalized.shortName}`,
          description: normalized.address,
        });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể tạo cơ sở mới');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [loadPublicCatalog, pushToast, reportApiError]
  );

  const updateFacility = useCallback(
    async (
      facilityId: string,
      payload: UpdateFacilityPayload
    ): Promise<Facility | null> => {
      const fid = parseNumericId(facilityId);
      if (!fid) return null;
      setIsSyncing(true);
      try {
        const updated = await sportHubApi.updateFacility(fid, payload);
        await loadPublicCatalog();
        const normalized = normalizeFacility(updated);
        pushToast({
          type: 'success',
          title: `Đã cập nhật cơ sở ${normalized.shortName}`,
        });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể cập nhật cơ sở');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [loadPublicCatalog, pushToast, reportApiError]
  );

  const addCourt = useCallback(
    async (court: Omit<Court, 'id'>): Promise<Court | null> => {
      const fid = parseNumericId(court.facilityId);
      if (!fid) return null;

      const childIds = (court.childCourtIds ?? [])
        .map((id) => parseNumericId(id))
        .filter((n): n is number => n !== null);
      const isComposite = court.isComposite ?? childIds.length > 0;

      setIsSyncing(true);
      try {
        const created = await sportHubApi.createCourt(fid, {
          name: court.name.trim(),
          sport_type: court.sport,
          is_composite: isComposite,
          child_court_ids: isComposite ? childIds : [],
          status: court.status ?? 'ACTIVE',
        });

        // If custom pricing was provided, persist court-specific rules right away
        if (court.pricing && court.pricing.normalRatePerHour > 0) {
          const facility = facilities.find((f) => f.id === court.facilityId);
          const openTime = facility?.openTime ?? '06:00';
          const closeTime = facility?.closeTime ?? '23:00';
          for (const dayType of ['WEEKDAY', 'WEEKEND'] as const) {
            await sportHubApi
              .createPricingRule(fid, {
                name: `${created.name} — Giờ thường (${dayType})`,
                sport_type: created.sport_type,
                court_id: created.court_id,
                day_type: dayType,
                start_time: openTime,
                end_time: '17:00',
                price_per_hour: court.pricing.normalRatePerHour,
                lighting_fee_per_hour: 0,
                priority: 10,
              })
              .catch(() => {});
            await sportHubApi
              .createPricingRule(fid, {
                name: `${created.name} — Giờ vàng (${dayType})`,
                sport_type: created.sport_type,
                court_id: created.court_id,
                day_type: dayType,
                start_time: '17:00',
                end_time: '21:00',
                price_per_hour: court.pricing.peakRatePerHour,
                lighting_fee_per_hour: court.pricing.lightingSurchargePerHour,
                priority: 10,
              })
              .catch(() => {});
            if (closeTime > '21:00') {
              await sportHubApi
                .createPricingRule(fid, {
                  name: `${created.name} — Giờ tối (${dayType})`,
                  sport_type: created.sport_type,
                  court_id: created.court_id,
                  day_type: dayType,
                  start_time: '21:00',
                  end_time: closeTime,
                  price_per_hour: court.pricing.normalRatePerHour,
                  lighting_fee_per_hour: court.pricing.lightingSurchargePerHour,
                  priority: 10,
                })
                .catch(() => {});
            }
          }
        }

        const catalog = await loadPublicCatalog();
        await refreshTrackedAvailability();
        const normalized =
          catalog.courts.find((c) => c.id === String(created.court_id)) ??
          normalizeCourt(created, fid, catalog.pricingRules);

        pushToast({
          type: 'success',
          title: `Đã thêm ${normalized.name}`,
          description: 'Sân mới đã lưu lên hệ thống và hiển thị trên lưới đặt sân.',
        });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể thêm sân mới');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [facilities, loadPublicCatalog, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const updateCourt = useCallback(
    async (courtId: string, payload: UpdateCourtPayload): Promise<Court | null> => {
      const cid = parseNumericId(courtId);
      if (!cid) return null;
      setIsSyncing(true);
      try {
        const updated = await sportHubApi.updateCourt(cid, payload);
        const catalog = await loadPublicCatalog();
        await refreshTrackedAvailability();
        const normalized =
          catalog.courts.find((c) => c.id === String(updated.court_id)) ?? null;
        pushToast({
          type: 'success',
          title: `Đã cập nhật sân ${updated.name}`,
        });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể cập nhật sân');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [loadPublicCatalog, refreshTrackedAvailability, pushToast, reportApiError]
  );

  const addPromoCode = useCallback(
    async (promo: PromoCode): Promise<{ ok: boolean; error?: string }> => {
      const normalizedCode = promo.code.trim().toUpperCase();
      if (!normalizedCode) {
        return { ok: false, error: 'Mã khuyến mãi không được để trống.' };
      }

      setIsSyncing(true);
      try {
        await sportHubApi.createVoucher({
          code: normalizedCode,
          facility_id: promo.facilityId ? parseNumericId(promo.facilityId) : null,
          name: promo.description.trim() || normalizedCode,
          discount_type: promo.type,
          discount_value: Math.round(promo.value),
          max_discount: promo.maxDiscount ?? null,
          min_order_value: promo.minAmount ?? 0,
          usage_limit: promo.usageLimit ?? null,
          valid_from: promo.validFrom ?? null,
          valid_to: promo.validTo ?? null,
          is_active: true,
        });

        const vouchers = await sportHubApi.listVouchers();
        setPromoCodes(vouchers.map(normalizeVoucher));

        pushToast({
          type: 'success',
          title: `Đã tạo mã ${normalizedCode}`,
          description: promo.description,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể tạo mã giảm giá');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [pushToast, reportApiError]
  );

  const removePromoCode = useCallback(
    async (codeOrVoucherId: string): Promise<{ ok: boolean; error?: string }> => {
      const target = promoCodes.find(
        (p) =>
          p.code.toUpperCase() === codeOrVoucherId.toUpperCase() ||
          (p.voucherId != null && String(p.voucherId) === codeOrVoucherId)
      );
      const vid = target?.voucherId ?? parseNumericId(codeOrVoucherId);
      if (!vid) {
        return { ok: false, error: 'Không tìm thấy mã giảm giá cần xóa.' };
      }

      setIsSyncing(true);
      try {
        await sportHubApi.deleteVoucher(vid);
        const vouchers = await sportHubApi.listVouchers();
        setPromoCodes(vouchers.map(normalizeVoucher));

        pushToast({
          type: 'info',
          title: `Đã vô hiệu hóa mã ${target?.code ?? `#${vid}`}`,
        });
        return { ok: true };
      } catch (error) {
        const msg = reportApiError(error, 'Không thể xóa mã giảm giá');
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [promoCodes, pushToast, reportApiError]
  );

  const createPosProduct = useCallback(
    async (
      facilityId: string,
      payload: CreatePosProductPayload
    ): Promise<PosProduct | null> => {
      const fid = parseNumericId(facilityId);
      if (!fid) return null;
      setIsSyncing(true);
      try {
        const created = await sportHubApi.createPosProduct(fid, payload);
        await refreshFacilityPosProducts(fid);
        const normalized = normalizePosProduct(created);
        pushToast({ type: 'success', title: `Đã thêm sản phẩm ${normalized.name}` });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể thêm sản phẩm POS');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [refreshFacilityPosProducts, pushToast, reportApiError]
  );

  const updatePosProduct = useCallback(
    async (
      productId: string,
      payload: UpdatePosProductPayload
    ): Promise<PosProduct | null> => {
      const pid = parseNumericId(productId);
      if (!pid) return null;
      setIsSyncing(true);
      try {
        const updated = await sportHubApi.updatePosProduct(pid, payload);
        await refreshFacilityPosProducts(updated.facility_id);
        const normalized = normalizePosProduct(updated);
        pushToast({ type: 'success', title: `Đã cập nhật ${normalized.name}` });
        return normalized;
      } catch (error) {
        reportApiError(error, 'Không thể cập nhật sản phẩm POS');
        return null;
      } finally {
        setIsSyncing(false);
      }
    },
    [refreshFacilityPosProducts, pushToast, reportApiError]
  );

  // ---------------------------------------------------------------------------
  // Local-only Admin UI Helpers (no backend write endpoints exist for these)
  // ---------------------------------------------------------------------------

  const addStaffMember = useCallback(
    (member: Omit<StaffMember, 'id'>): StaffMember => {
      const newMember: StaffMember = {
        ...member,
        id: `local-st-${Date.now()}`,
      };
      setStaffMembers((prev) => [newMember, ...prev]);
      pushToast({
        type: 'info',
        title: `Đã thêm tạm ${newMember.name}`,
        description: 'Backend hiện chưa có API tạo nhân sự trực tiếp; danh sách đồng bộ từ GET /users.',
      });
      return newMember;
    },
    [pushToast]
  );

  const toggleStaffActive = useCallback(
    (staffId: string) => {
      const target = staffMembers.find((s) => s.id === staffId);
      if (!target) return;
      const nextActive = !target.active;
      setStaffMembers((prev) =>
        prev.map((s) => (s.id === staffId ? { ...s, active: nextActive } : s))
      );
      pushToast({
        type: 'info',
        title: `${nextActive ? 'Kích hoạt' : 'Tạm khóa'} (hiển thị cục bộ): ${target.name}`,
        description: 'Backend hiện chưa có endpoint PATCH /users/{id}.',
      });
    },
    [staffMembers, pushToast]
  );

  const updateStaffRole = useCallback(
    (staffId: string, newRole: StaffRole, facilityId?: string) => {
      const target = staffMembers.find((s) => s.id === staffId);
      if (!target) return;
      const nextFacilityId =
        newRole === 'SUPER_ADMIN'
          ? undefined
          : facilityId ?? target.facilityId ?? facilities[0]?.id ?? '1';
      setStaffMembers((prev) =>
        prev.map((s) =>
          s.id === staffId ? { ...s, role: newRole, facilityId: nextFacilityId } : s
        )
      );
      pushToast({
        type: 'info',
        title: `Đổi vai trò (hiển thị cục bộ): ${target.name}`,
        description: `Vai trò mới: ${ROLE_CONFIG[newRole].label}`,
      });
    },
    [staffMembers, facilities, pushToast]
  );

  const updateSystemPolicy = useCallback(
    (policy: Partial<SystemPolicy>) => {
      setSystemPolicy((prev) => ({ ...prev, ...policy }));
      pushToast({
        type: 'success',
        title: 'Đã cập nhật tham số hiển thị',
        description: 'Chính sách nghiệp vụ cốt lõi được máy chủ FastAPI bảo đảm.',
      });
    },
    [pushToast]
  );

  // ---------------------------------------------------------------------------
  // Context Value
  // ---------------------------------------------------------------------------

  const value = useMemo<SportHubContextValue>(
    () => ({
      role,
      roleConfig,
      currentUser,
      isAuthenticated,
      assignedFacilities,
      permissions,
      hasPermission,
      canAccessFacility,
      demoAccounts: DEMO_ACCOUNTS,
      activeTab,
      setActiveTab,
      assignedFacilityId,
      setAssignedFacilityId,
      adminFacilityFilter,
      setAdminFacilityFilter,
      isLoading,
      isSyncing,
      apiError,
      refreshAllData,
      availabilityMap,
      fetchAvailabilityForDate,
      customerProfile,
      pendingGuestSelection,
      setPendingGuestSelection,
      loginWithCredentials,
      registerCustomer,
      logoutToGuest,
      facilities,
      courts,
      pricingRules,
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
      revenueReport,
      occupancyReport,
      customerDebts,
      refreshReports,
      previewBookingPrice,
      validateVoucherCode,
      createHoldBookings,
      initiateBookingPayment,
      pollPaymentStatus,
      confirmHoldBookings,
      releaseHoldBookings,
      cancelBooking,
      rescheduleBooking,
      fetchBookingDetail,
      fetchBookingInvoice,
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
      updateFacility,
      addCourt,
      updateCourt,
      addPromoCode,
      removePromoCode,
      createPosProduct,
      updatePosProduct,
      addStaffMember,
      toggleStaffActive,
      updateStaffRole,
      updateSystemPolicy,
    }),
    [
      role,
      roleConfig,
      currentUser,
      isAuthenticated,
      assignedFacilities,
      permissions,
      hasPermission,
      canAccessFacility,
      activeTab,
      setActiveTab,
      assignedFacilityId,
      setAssignedFacilityId,
      adminFacilityFilter,
      setAdminFacilityFilter,
      isLoading,
      isSyncing,
      apiError,
      refreshAllData,
      availabilityMap,
      fetchAvailabilityForDate,
      customerProfile,
      pendingGuestSelection,
      loginWithCredentials,
      registerCustomer,
      logoutToGuest,
      facilities,
      courts,
      pricingRules,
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
      revenueReport,
      occupancyReport,
      customerDebts,
      refreshReports,
      previewBookingPrice,
      validateVoucherCode,
      createHoldBookings,
      initiateBookingPayment,
      pollPaymentStatus,
      confirmHoldBookings,
      releaseHoldBookings,
      cancelBooking,
      rescheduleBooking,
      fetchBookingDetail,
      fetchBookingInvoice,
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
      updateFacility,
      addCourt,
      updateCourt,
      addPromoCode,
      removePromoCode,
      createPosProduct,
      updatePosProduct,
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
