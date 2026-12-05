import type { ApiAvailabilityResponse } from '../services/sportHubApi';

export type UserRole =
  | 'GUEST'
  | 'CUSTOMER'
  | 'STAFF'
  | 'BRANCH_MANAGER'
  | 'SUPER_ADMIN';

export type StaffRole = 'STAFF' | 'BRANCH_MANAGER' | 'SUPER_ADMIN';

export type SportType = 'FOOTBALL' | 'BADMINTON' | 'PICKLEBALL' | 'TENNIS';

export type SlotStatus =
  | 'AVAILABLE'
  | 'HOLDING'
  | 'BOOKED'
  | 'CHECKED_IN'
  | 'UNAVAILABLE'
  | 'MAINTENANCE'
  | 'PAST';

export type BookingStatus =
  | 'HOLDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'EXPIRED';

export type PaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type RefundStatus =
  | 'NONE'
  | 'PENDING_REFUND'
  | 'REFUNDED'
  | 'FORFEITED'
  | 'RESCHEDULE_CREDIT';

export interface CurrentUserProfile {
  userId: number;
  fullName: string;
  phone: string;
  email: string | null;
  role: UserRole;
  backendRole: string;
  membershipTier: string;
  facilityId: string | null;
  status: string;
}

export interface DemoAccountCredential {
  role: Exclude<UserRole, 'GUEST'>;
  label: string;
  phone: string;
  password: string;
  description: string;
}

export interface Facility {
  id: string;
  facilityId?: number;
  name: string;
  shortName: string;
  address: string;
  district: string;
  openHour: number; // e.g. 6
  closeHour: number; // e.g. 23
  rating: number;
  openTime?: string; // "06:00"
  closeTime?: string; // "23:00"
  slotStepMinutes?: number; // 30 | 60
  depositRate?: number; // 0.3
  amenities?: string | null;
  status?: 'ACTIVE' | 'INACTIVE';
  timezone?: string;
}

export interface CourtPricing {
  normalRatePerHour: number;
  peakRatePerHour: number; // 17:00 - 21:00
  lightingSurchargePerHour: number; // >= 18:00
}

export interface Court {
  id: string;
  courtId?: number;
  facilityId: string;
  name: string;
  sport: SportType;
  surfaceLabel: string;
  isComposite?: boolean;
  status?: 'ACTIVE' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  parentCourtId?: string;
  parentCourtIds?: string[];
  childCourtIds?: string[];
  pricing: CourtPricing;
}

export interface PosProduct {
  id: string;
  productId?: number;
  facilityId?: string;
  name: string;
  category: 'DRINK' | 'RENTAL' | 'EQUIPMENT';
  price: number;
  stock: number;
  unit: string;
  isActive?: boolean;
}

export interface PosOrderItem {
  serviceItemId?: number;
  productId: string;
  name: string;
  category: 'DRINK' | 'RENTAL' | 'EQUIPMENT';
  unitPrice: number;
  quantity: number;
  lineTotal?: number;
}

export interface PromoCode {
  voucherId?: number;
  code: string;
  description: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minAmount?: number;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  usedCount?: number;
  validFrom?: string | null;
  validTo?: string | null;
  isActive?: boolean;
  facilityId?: string; // undefined = toàn hệ thống
}

export interface Booking {
  id: string;
  bookingId?: number;
  code: string;
  bookingCode?: string;
  facilityId: string;
  courtId: string;
  courtName?: string;
  date: string; // YYYY-MM-DD
  startSlot: number; // 0 = 06:00, 1 = 06:30, ..., 33 = 22:30
  slotCount: number; // each slot = 30 minutes
  startTime?: string; // HH:MM
  endTime?: string; // HH:MM
  customerId?: number | null;
  customerName: string;
  customerPhone: string;
  source?: 'ONLINE' | 'WALK_IN';
  isWalkIn?: boolean;
  isMine?: boolean; // belongs to current logged-in customer
  isRecurring?: boolean;
  recurringGroupId?: string;
  status: BookingStatus;
  paymentStatus?: PaymentStatus;
  holdExpiresAt?: number;
  courtPrice: number;
  lightingFee: number;
  discountAmount: number;
  promoCode?: string;
  totalCourtAmount: number;
  serviceSubtotal?: number;
  grandTotal?: number;
  depositPercent: number;
  depositRequired?: number;
  depositPaid: number;
  paidAmount?: number;
  refundedAmount?: number;
  remainingAmount?: number;
  posItems: PosOrderItem[];
  refundStatus: RefundStatus;
  refundAmount: number;
  createdAt: number;
  checkedInAt?: number;
  completedAt?: number;
  rescheduleCount: number;
  notes?: string;
}

export interface MaintenanceBlock {
  id: string;
  blockId?: number;
  facilityId: string;
  courtId: string;
  courtName?: string;
  date: string;
  startSlot: number;
  slotCount: number;
  startAt?: string;
  endAt?: string;
  reason: string;
  type: 'MAINTENANCE' | 'EVENT';
}

export interface ActivityLog {
  id: string;
  auditId?: number;
  timestamp: number;
  role: UserRole;
  actor: string;
  action: string;
  detail: string;
  category: 'BOOKING' | 'POS' | 'STAFF' | 'MANAGER' | 'REFUND' | 'SYSTEM';
  facilityId?: string; // undefined = toàn hệ thống
  entityType?: string;
  entityId?: number | null;
}

export interface StaffMember {
  id: string;
  userId?: number;
  name: string;
  email: string;
  phone: string;
  role: StaffRole;
  facilityId?: string;
  shiftLabel?: string;
  active: boolean;
  status?: string;
}

export interface PendingGuestSelection {
  facilityId: string;
  sport: SportType;
  date: string;
  courtId: string;
  startSlot: number;
  slotCount: number;
  isRecurring: boolean;
}

export interface SystemPolicy {
  depositOptions: number[];
  freeRefundHours: number;
  rescheduleMinHours: number;
  maxReschedules: number;
  holdMinutes: number;
}

export interface SlotCellInfo {
  status: SlotStatus;
  price?: number | null;
  reason?: string;
  booking?: Booking;
  maintenance?: MaintenanceBlock;
  blockedByCourtId?: string;
  blockedByCourtName?: string;
  blockedByBooking?: Booking;
}

export interface PriceBreakdown {
  normalSlots: number;
  peakSlots: number;
  lightingSlots: number;
  normalAmount: number;
  peakAmount: number;
  lightingAmount: number;
  subtotal: number;
  discountAmount: number;
  finalAmount: number;
}

export type ConflictMode = 'ALL_OR_NOTHING' | 'SKIP_CONFLICTS';

export type AvailabilityMap = Record<string, ApiAvailabilityResponse>;
