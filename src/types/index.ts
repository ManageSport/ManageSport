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
  | 'MAINTENANCE';

export type BookingStatus =
  | 'HOLDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export type RefundStatus =
  | 'NONE'
  | 'PENDING_REFUND'
  | 'REFUNDED'
  | 'FORFEITED'
  | 'RESCHEDULE_CREDIT';

export interface Facility {
  id: string;
  name: string;
  shortName: string;
  address: string;
  district: string;
  openHour: number; // 6
  closeHour: number; // 23
  rating: number;
}

export interface CourtPricing {
  normalRatePerHour: number;
  peakRatePerHour: number; // 17:00 - 21:00
  lightingSurchargePerHour: number; // >= 18:00
}

export interface Court {
  id: string;
  facilityId: string;
  name: string;
  sport: SportType;
  surfaceLabel: string;
  parentCourtId?: string;
  childCourtIds?: string[];
  pricing: CourtPricing;
}

export interface PosProduct {
  id: string;
  name: string;
  category: 'DRINK' | 'RENTAL' | 'EQUIPMENT';
  price: number;
  stock: number;
  unit: string;
}

export interface PosOrderItem {
  productId: string;
  name: string;
  category: 'DRINK' | 'RENTAL' | 'EQUIPMENT';
  unitPrice: number;
  quantity: number;
}

export interface PromoCode {
  code: string;
  description: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minAmount?: number;
  facilityId?: string; // undefined = toàn hệ thống
}

export interface Booking {
  id: string;
  code: string;
  facilityId: string;
  courtId: string;
  date: string; // YYYY-MM-DD
  startSlot: number; // 0 = 06:00, 1 = 06:30, ..., 33 = 22:30
  slotCount: number; // each slot = 30 minutes
  customerName: string;
  customerPhone: string;
  isWalkIn?: boolean;
  isMine?: boolean; // belongs to current demo customer
  isRecurring?: boolean;
  recurringGroupId?: string;
  status: BookingStatus;
  holdExpiresAt?: number;
  courtPrice: number;
  lightingFee: number;
  discountAmount: number;
  promoCode?: string;
  totalCourtAmount: number;
  depositPercent: number;
  depositPaid: number;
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
  facilityId: string;
  courtId: string;
  date: string;
  startSlot: number;
  slotCount: number;
  reason: string;
  type: 'MAINTENANCE' | 'EVENT';
}

export interface ActivityLog {
  id: string;
  timestamp: number;
  role: UserRole;
  actor: string;
  action: string;
  detail: string;
  category: 'BOOKING' | 'POS' | 'STAFF' | 'MANAGER' | 'REFUND' | 'SYSTEM';
  facilityId?: string; // undefined = toàn hệ thống
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: StaffRole;
  facilityId?: string;
  shiftLabel?: string;
  active: boolean;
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
