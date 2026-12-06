import type { ApiAvailabilityResponse } from '../services/sportHubApi';
import type {
  Booking,
  Court,
  MaintenanceBlock,
  PriceBreakdown,
  PromoCode,
  SlotCellInfo,
  SportType,
} from '../types';

export const OPEN_HOUR = 6;
export const CLOSE_HOUR = 23;
export const TOTAL_SLOTS = (CLOSE_HOUR - OPEN_HOUR) * 2; // 34 slots (06:00 -> 22:30)
export const PEAK_START_SLOT = (17 - OPEN_HOUR) * 2; // 17:00 => slot 22
export const PEAK_END_SLOT = (21 - OPEN_HOUR) * 2; // 21:00 => slot 30 (exclusive)
export const LIGHTING_START_SLOT = (18 - OPEN_HOUR) * 2; // 18:00 => slot 24

export const SPORT_META: Record<
  SportType,
  { label: string; badgeBg: string; badgeText: string }
> = {
  FOOTBALL: {
    label: 'Bóng đá',
    badgeBg: 'bg-emerald-50 border-emerald-200',
    badgeText: 'text-emerald-700',
  },
  BADMINTON: {
    label: 'Cầu lông',
    badgeBg: 'bg-sky-50 border-sky-200',
    badgeText: 'text-sky-700',
  },
  PICKLEBALL: {
    label: 'Pickleball',
    badgeBg: 'bg-violet-50 border-violet-200',
    badgeText: 'text-violet-700',
  },
  TENNIS: {
    label: 'Tennis',
    badgeBg: 'bg-amber-50 border-amber-200',
    badgeText: 'text-amber-700',
  },
};

export function formatVND(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

export function slotToTime(slot: number, openHour = OPEN_HOUR): string {
  const totalMinutes = openHour * 60 + slot * 30;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeToSlot(hhmm: string, openHour = OPEN_HOUR): number {
  const parts = hhmm.trim().split(':');
  const h = Number(parts[0] ?? openHour);
  const m = Number(parts[1] ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.round((h * 60 + m - openHour * 60) / 30));
}

export function isoToDateAndSlot(
  isoStr: string,
  openHour = OPEN_HOUR
): { date: string; slot: number } {
  // Handle ISO strings like "2026-12-06T14:30:00+07:00" or "2026-12-06T14:30:00"
  const match = isoStr.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (match) {
    return {
      date: match[1],
      slot: timeToSlot(match[2], openHour),
    };
  }
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) {
    return { date: getTodayISO(), slot: 0 };
  }
  const hhmm = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  return {
    date: toISODate(dt),
    slot: timeToSlot(hhmm, openHour),
  };
}

export function dateAndSlotToIso(dateISO: string, slot: number, openHour = OPEN_HOUR): string {
  const hhmm = slotToTime(slot, openHour);
  return `${dateISO}T${hhmm}:00+07:00`;
}

/**
 * Convert JS Date.getDay() (0=Sunday, 1=Monday..6=Saturday)
 * to Python/FastAPI days_of_week (0=Monday..6=Sunday).
 */
export function jsWeekdayToBackendWeekday(jsDay: number): number {
  return (jsDay + 6) % 7;
}

export function getAvailabilityKey(facilityId: string, dateISO: string): string {
  return `${facilityId}:${dateISO}`;
}

export function formatSlotRange(startSlot: number, slotCount: number): string {
  return `${slotToTime(startSlot)} – ${slotToTime(startSlot + slotCount)}`;
}

export function formatDuration(slotCount: number): string {
  const mins = slotCount * 30;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h}g ${m}p`;
}

export function getTodayISO(): string {
  const now = new Date();
  return toISODate(now);
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toISODate(dt);
}

export function getNext7Days(): {
  iso: string;
  dayName: string;
  dayNumber: string;
  monthLabel: string;
  isToday: boolean;
  weekdayIndex: number; // 0=CN, 1=T2..6=T7
}[] {
  const today = new Date();
  const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    return {
      iso: toISODate(dt),
      dayName: i === 0 ? 'Hôm nay' : dayNames[dt.getDay()],
      dayNumber: String(dt.getDate()).padStart(2, '0'),
      monthLabel: `Th${dt.getMonth() + 1}`,
      isToday: i === 0,
      weekdayIndex: dt.getDay(),
    };
  });
}

export function formatDateVN(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const days = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  return `${days[dt.getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function calculatePriceBreakdown(
  court: Court,
  startSlot: number,
  slotCount: number,
  promo?: PromoCode | null
): PriceBreakdown {
  let normalSlots = 0;
  let peakSlots = 0;
  let lightingSlots = 0;

  for (let s = startSlot; s < startSlot + slotCount; s++) {
    if (s >= PEAK_START_SLOT && s < PEAK_END_SLOT) {
      peakSlots++;
    } else {
      normalSlots++;
    }
    if (s >= LIGHTING_START_SLOT) {
      lightingSlots++;
    }
  }

  const normalRate = court?.pricing?.normalRatePerHour ?? 0;
  const peakRate = court?.pricing?.peakRatePerHour ?? normalRate;
  const lightingRate = court?.pricing?.lightingSurchargePerHour ?? 0;

  const normalAmount = (normalSlots * normalRate) / 2;
  const peakAmount = (peakSlots * peakRate) / 2;
  const lightingAmount = (lightingSlots * lightingRate) / 2;
  const subtotal = normalAmount + peakAmount + lightingAmount;

  let discountAmount = 0;
  if (promo) {
    if (!promo.minAmount || subtotal >= promo.minAmount) {
      if (promo.type === 'PERCENT') {
        discountAmount = Math.round((subtotal * promo.value) / 100);
        if (promo.maxDiscount && promo.maxDiscount > 0) {
          discountAmount = Math.min(discountAmount, promo.maxDiscount);
        }
      } else {
        discountAmount = Math.min(subtotal, promo.value);
      }
    }
  }

  return {
    normalSlots,
    peakSlots,
    lightingSlots,
    normalAmount,
    peakAmount,
    lightingAmount,
    subtotal,
    discountAmount,
    finalAmount: Math.max(0, subtotal - discountAmount),
  };
}

/**
 * Computes the status of a specific (court, date, slot) taking into account:
 * - Live backend availability response (if supplied via optional 7th arg)
 * - Maintenance / Event blocks
 * - Direct bookings (HOLDING, CONFIRMED, CHECKED_IN)
 * - Parent <-> Child court linkage (if a child court is busy, parent is UNAVAILABLE;
 *   if parent court is busy, all children are UNAVAILABLE).
 */
export function getSlotCellInfo(
  court: Court,
  date: string,
  slot: number,
  allCourts: Court[],
  bookings: Booking[],
  maintenanceBlocks: MaintenanceBlock[],
  availability?: ApiAvailabilityResponse | null
): SlotCellInfo {
  const safeCourts = Array.isArray(allCourts) ? allCourts : [];
  const safeBookings = Array.isArray(bookings) ? bookings : [];
  const safeBlocks = Array.isArray(maintenanceBlocks) ? maintenanceBlocks : [];

  const directMaint = safeBlocks.find(
    (m) =>
      m.courtId === court.id &&
      m.date === date &&
      slot >= m.startSlot &&
      slot < m.startSlot + m.slotCount
  );

  const activeBookings = safeBookings.filter(
    (b) =>
      b.date === date &&
      b.status !== 'CANCELLED' &&
      b.status !== 'COMPLETED' &&
      b.status !== 'NO_SHOW' &&
      b.status !== 'EXPIRED'
  );

  const directBooking = activeBookings.find(
    (b) =>
      b.courtId === court.id &&
      slot >= b.startSlot &&
      slot < b.startSlot + b.slotCount
  );

  // 0. Prefer live backend availability when present for this facility + date
  if (availability && availability.date === date && Array.isArray(availability.courts)) {
    const availCourt = availability.courts.find((c) => String(c.court_id) === court.id);
    const availSlots = Array.isArray(availCourt?.slots) ? availCourt.slots : [];
    if (availCourt && availSlots.length > 0) {
      const targetTime = slotToTime(slot);
      // Match exact start_time OR range containment (supports 60-min slot_step_minutes facilities)
      const availSlot = availSlots.find(
        (s) =>
          s.start_time === targetTime ||
          (Boolean(s.start_time) &&
            Boolean(s.end_time) &&
            s.start_time <= targetTime &&
            targetTime < s.end_time)
      );
      if (availSlot) {
        if (availSlot.status === 'PAST') {
          if (directBooking) {
            return {
              status: directBooking.status === 'CHECKED_IN' ? 'CHECKED_IN' : 'BOOKED',
              price: availSlot.price,
              booking: directBooking,
            };
          }
          return { status: 'PAST', price: availSlot.price, reason: availSlot.reason };
        }
        if (availSlot.status === 'MAINTENANCE') {
          return {
            status: 'MAINTENANCE',
            price: availSlot.price,
            reason: availSlot.reason,
            maintenance: directMaint ?? {
              id: `avail-mt-${court.id}-${date}-${slot}`,
              facilityId: court.facilityId,
              courtId: court.id,
              date,
              startSlot: slot,
              slotCount: 1,
              reason: availSlot.reason || 'Bảo trì / khóa sân',
              type: 'MAINTENANCE',
            },
          };
        }
        if (availSlot.status === 'HOLDING') {
          return {
            status: 'HOLDING',
            price: availSlot.price,
            reason: availSlot.reason,
            booking: directBooking,
          };
        }
        if (availSlot.status === 'BOOKED') {
          return {
            status: directBooking?.status === 'CHECKED_IN' ? 'CHECKED_IN' : 'BOOKED',
            price: availSlot.price,
            reason: availSlot.reason,
            booking: directBooking,
          };
        }
        if (availSlot.status === 'UNAVAILABLE') {
          // Try to find linked court/booking details for rich tooltip
          const linkedIds: string[] = [];
          if (court.parentCourtId) linkedIds.push(court.parentCourtId);
          if (Array.isArray(court.parentCourtIds)) {
            for (const pid of court.parentCourtIds) {
              if (!linkedIds.includes(pid)) linkedIds.push(pid);
            }
          }
          if (Array.isArray(court.childCourtIds)) linkedIds.push(...court.childCourtIds);
          for (const linkedId of linkedIds) {
            const linkedCourt = safeCourts.find((c) => c.id === linkedId);
            if (!linkedCourt) continue;
            const linkedBooking = activeBookings.find(
              (b) =>
                b.courtId === linkedId &&
                slot >= b.startSlot &&
                slot < b.startSlot + b.slotCount
            );
            if (linkedBooking) {
              return {
                status: 'UNAVAILABLE',
                price: availSlot.price,
                reason: availSlot.reason,
                blockedByCourtId: linkedCourt.id,
                blockedByCourtName: linkedCourt.name,
                blockedByBooking: linkedBooking,
              };
            }
          }
          return {
            status: 'UNAVAILABLE',
            price: availSlot.price,
            reason: availSlot.reason,
            blockedByCourtName: availSlot.reason || 'Sân ghép liên quan đang bận',
          };
        }
        if (availSlot.status === 'AVAILABLE') {
          return { status: 'AVAILABLE', price: availSlot.price };
        }
      } else {
        // Slot is outside facility's open_time..close_time returned by backend (e.g., 22:00-23:00 for a 22:00-closing venue)
        return { status: 'PAST', reason: 'Ngoài giờ mở cửa' };
      }
    }
  }

  // 1. Direct maintenance block
  if (directMaint) {
    return { status: 'MAINTENANCE', maintenance: directMaint };
  }

  // 2. Direct active booking
  if (directBooking) {
    const status =
      directBooking.status === 'HOLDING'
        ? 'HOLDING'
        : directBooking.status === 'CHECKED_IN'
          ? 'CHECKED_IN'
          : 'BOOKED';
    return { status, booking: directBooking };
  }

  // 3. Linked court check (parent or children)
  const linkedIds: string[] = [];
  if (court.parentCourtId) linkedIds.push(court.parentCourtId);
  if (Array.isArray(court.parentCourtIds)) {
    for (const pid of court.parentCourtIds) {
      if (!linkedIds.includes(pid)) linkedIds.push(pid);
    }
  }
  if (Array.isArray(court.childCourtIds)) linkedIds.push(...court.childCourtIds);

  for (const linkedId of linkedIds) {
    const linkedCourt = safeCourts.find((c) => c.id === linkedId);
    if (!linkedCourt) continue;

    const linkedBooking = activeBookings.find(
      (b) =>
        b.courtId === linkedId &&
        slot >= b.startSlot &&
        slot < b.startSlot + b.slotCount
    );
    if (linkedBooking) {
      return {
        status: 'UNAVAILABLE',
        blockedByCourtId: linkedCourt.id,
        blockedByCourtName: linkedCourt.name,
        blockedByBooking: linkedBooking,
      };
    }

    const linkedMaint = safeBlocks.find(
      (m) =>
        m.courtId === linkedId &&
        m.date === date &&
        slot >= m.startSlot &&
        slot < m.startSlot + m.slotCount
    );
    if (linkedMaint) {
      return {
        status: 'UNAVAILABLE',
        blockedByCourtId: linkedCourt.id,
        blockedByCourtName: `${linkedCourt.name} (Bảo trì)`,
      };
    }
  }

  return { status: 'AVAILABLE' };
}

export function isRangeAvailable(
  court: Court,
  date: string,
  startSlot: number,
  slotCount: number,
  allCourts: Court[],
  bookings: Booking[],
  maintenanceBlocks: MaintenanceBlock[],
  ignoreBookingId?: string,
  availability?: ApiAvailabilityResponse | null
): boolean {
  if (startSlot < 0 || startSlot + slotCount > TOTAL_SLOTS) return false;
  const filteredBookings = ignoreBookingId
    ? bookings.filter((b) => b.id !== ignoreBookingId)
    : bookings;

  for (let s = startSlot; s < startSlot + slotCount; s++) {
    const info = getSlotCellInfo(
      court,
      date,
      s,
      allCourts,
      filteredBookings,
      maintenanceBlocks,
      ignoreBookingId ? null : availability
    );
    if (info.status !== 'AVAILABLE') return false;
  }
  return true;
}

export function getHoursUntilBooking(dateISO: string, startSlot: number): number {
  const [y, m, d] = dateISO.split('-').map(Number);
  const totalMinutes = OPEN_HOUR * 60 + startSlot * 30;
  const h = Math.floor(totalMinutes / 60);
  const min = totalMinutes % 60;
  const bookingDate = new Date(y, m - 1, d, h, min, 0);
  const diffMs = bookingDate.getTime() - Date.now();
  return diffMs / (1000 * 60 * 60);
}

export function getRefundPolicyEvaluation(booking: Booking): {
  tier: 'FULL_REFUND' | 'RESCHEDULE_ONLY' | 'FORFEIT';
  hoursLeft: number;
  refundAmount: number;
  label: string;
  description: string;
} {
  const hoursLeft = getHoursUntilBooking(booking.date, booking.startSlot);
  if (hoursLeft >= 24) {
    return {
      tier: 'FULL_REFUND',
      hoursLeft,
      refundAmount: booking.depositPaid,
      label: 'Hoàn 100% tiền cọc',
      description: `Còn ${Math.floor(hoursLeft)} giờ trước giờ chơi (≥ 24h). Tiền cọc ${formatVND(booking.depositPaid)} sẽ được chuyển vào danh sách chờ hoàn tiền.`,
    };
  }
  if (hoursLeft >= 6) {
    return {
      tier: 'RESCHEDULE_ONLY',
      hoursLeft,
      refundAmount: 0,
      label: 'Hỗ trợ đổi lịch 1 lần (không hoàn tiền)',
      description: `Còn ${Math.max(0, Math.floor(hoursLeft))} giờ trước giờ chơi (6–24h). Bạn nên dùng chức năng Đổi lịch 1 lần miễn phí thay vì hủy mất cọc.`,
    };
  }
  return {
    tier: 'FORFEIT',
    hoursLeft,
    refundAmount: 0,
    label: 'Mất tiền cọc (< 6 giờ)',
    description: `Chỉ còn dưới 6 giờ trước giờ chơi. Hủy đơn lúc này sẽ không được hoàn tiền cọc ${formatVND(booking.depositPaid)}.`,
  };
}

export function getBookingPosTotal(booking: Booking): number {
  if (booking.posItems.length > 0) {
    return booking.posItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  }
  return booking.serviceSubtotal ?? 0;
}

export function getCurrentSlotFraction(): number {
  const now = new Date();
  const minutesFromOpen = (now.getHours() - OPEN_HOUR) * 60 + now.getMinutes();
  return minutesFromOpen / 30;
}

export function generateRecurringDates(
  startDateISO: string,
  weekdays: number[], // 0=CN, 1=T2..6=T7
  weeks: number
): string[] {
  if (weekdays.length === 0 || weeks <= 0) return [];
  const [y, m, d] = startDateISO.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const result: string[] = [];
  const totalDays = weeks * 7;

  for (let offset = 0; offset < totalDays; offset++) {
    const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    if (weekdays.includes(dt.getDay())) {
      result.push(toISODate(dt));
    }
  }
  return result;
}
