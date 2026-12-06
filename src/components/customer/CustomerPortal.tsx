import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarDays,
  Check,
  Clock,
  Eye,
  Flame,
  Lightbulb,
  Link2,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Repeat,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type {
  ApiPricePreview,
  ApiVoucherValidation,
  BookingItemInput,
} from '../../services/sportHubApi';
import type { Booking, ConflictMode, Court, PromoCode, SportType } from '../../types';
import {
  calculatePriceBreakdown,
  formatDateVN,
  formatDuration,
  formatSlotRange,
  formatVND,
  generateRecurringDates,
  getAvailabilityKey,
  getNext7Days,
  isRangeAvailable,
  slotToTime,
  SPORT_META,
} from '../../utils/timeAndPrice';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { StatusLegend } from '../shared/StatusLegend';
import { type CustomerSelection, TimeSlotMatrix } from '../shared/TimeSlotMatrix';
import { HoldPaymentModal } from './HoldPaymentModal';
import { MyBookingsView } from './MyBookingsView';

const WEEKDAYS = [
  { value: 1, label: 'T2' },
  { value: 2, label: 'T3' },
  { value: 3, label: 'T4' },
  { value: 4, label: 'T5' },
  { value: 5, label: 'T6' },
  { value: 6, label: 'T7' },
  { value: 0, label: 'CN' },
];

interface CustomerPortalProps {
  onOpenAuthModal: (reason?: string) => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({ onOpenAuthModal }) => {
  const {
    role,
    activeTab,
    setActiveTab,
    customerProfile,
    pendingGuestSelection,
    setPendingGuestSelection,
    systemPolicy,
    facilities,
    courts,
    bookings,
    maintenanceBlocks,
    promoCodes,
    availabilityMap,
    fetchAvailabilityForDate,
    isLoading,
    apiError,
    refreshAllData,
    previewBookingPrice,
    validateVoucherCode,
    createHoldBookings,
    confirmHoldBookings,
    releaseHoldBookings,
    pushToast,
  } = useSportHub();

  const isGuest = role === 'GUEST';
  const next7Days = useMemo(() => getNext7Days(), []);
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? '');
  const [sport, setSport] = useState<SportType>('FOOTBALL');
  const [selectedDate, setSelectedDate] = useState(next7Days[0].iso);
  const [selection, setSelection] = useState<CustomerSelection | null>(null);

  // Recurring booking state
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringWeekdays, setRecurringWeekdays] = useState<number[]>([
    next7Days[0].weekdayIndex,
  ]);
  const [recurringWeeks, setRecurringWeeks] = useState(4);
  const [conflictMode, setConflictMode] = useState<ConflictMode>('SKIP_CONFLICTS');

  // Pricing & checkout state
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);
  const [validatedVoucher, setValidatedVoucher] = useState<ApiVoucherValidation | null>(null);
  const [isValidatingPromo, setIsValidatingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  // Live server price preview & availability loading state
  const [loadedAvailKey, setLoadedAvailKey] = useState<string | null>(null);
  const [serverPricePreview, setServerPricePreview] = useState<ApiPricePreview | null>(null);
  const [isPreviewingPrice, setIsPreviewingPrice] = useState(false);

  const depositOptions = useMemo(() => {
    const opts = systemPolicy?.depositOptions;
    return Array.isArray(opts) && opts.length > 0 ? opts : [30, 50];
  }, [systemPolicy]);
  const [rawDepositPercent, setDepositPercent] = useState<number>(depositOptions[0] ?? 30);
  const depositPercent = depositOptions.includes(rawDepositPercent)
    ? rawDepositPercent
    : (depositOptions[0] ?? 30);

  const [customerNameOverride, setCustomerNameOverride] = useState<string | null>(null);
  const [customerPhoneOverride, setCustomerPhoneOverride] = useState<string | null>(null);
  const customerName = customerNameOverride ?? customerProfile.name;
  const customerPhone = customerPhoneOverride ?? customerProfile.phone;
  const setCustomerName = (v: string) => setCustomerNameOverride(v);
  const setCustomerPhone = (v: string) => setCustomerPhoneOverride(v);

  // Active Hold modal & hold creation loading state
  const [isCreatingHold, setIsCreatingHold] = useState(false);
  const [activeHoldBookings, setActiveHoldBookings] = useState<Booking[] | null>(null);
  const [activeHoldCourt, setActiveHoldCourt] = useState<Court | null>(null);

  // Derive valid facilityId once facilities hydrate from TiDB
  const resolvedFacilityId = useMemo(() => {
    if (facilities.length === 0) return facilityId;
    if (facilityId && facilities.some((f) => f.id === facilityId)) return facilityId;
    return facilities[0].id;
  }, [facilities, facilityId]);

  // When switching facilities, if current sport has 0 courts at that facility, auto-pick first available sport
  const facilitySports = useMemo(() => {
    if (!resolvedFacilityId) return [] as SportType[];
    const set = new Set<SportType>();
    for (const c of courts) {
      if (c.facilityId === resolvedFacilityId) set.add(c.sport);
    }
    return Array.from(set);
  }, [courts, resolvedFacilityId]);

  const effectiveSport =
    facilitySports.length > 0 && !facilitySports.includes(sport) && !selection
      ? facilitySports[0]
      : sport;

  const handleFacilityChange = (nextFacilityId: string) => {
    setFacilityId(nextFacilityId);
    setSelection(null);
    setValidatedVoucher(null);
    if (appliedPromo?.facilityId && appliedPromo.facilityId !== nextFacilityId) {
      setAppliedPromo(null);
      setPromoInput('');
      setPromoError(null);
    }
    const nextFacCourts = courts.filter((c) => c.facilityId === nextFacilityId);
    if (nextFacCourts.length > 0 && !nextFacCourts.some((c) => c.sport === effectiveSport)) {
      setSport(nextFacCourts[0].sport);
    }
  };

  const currentAvailKey =
    resolvedFacilityId && selectedDate ? getAvailabilityKey(resolvedFacilityId, selectedDate) : null;

  // Fetch live availability from FastAPI/TiDB whenever facilityId or selectedDate changes
  useEffect(() => {
    if (!resolvedFacilityId || !selectedDate || !currentAvailKey) return;
    let active = true;
    void fetchAvailabilityForDate(resolvedFacilityId, selectedDate).finally(() => {
      if (active) setLoadedAvailKey(currentAvailKey);
    });
    return () => {
      active = false;
    };
  }, [resolvedFacilityId, selectedDate, currentAvailKey, fetchAvailabilityForDate]);

  const currentAvailability = useMemo(
    () => (currentAvailKey ? availabilityMap[currentAvailKey] ?? null : null),
    [availabilityMap, currentAvailKey]
  );

  const isLoadingAvailability =
    Boolean(currentAvailKey) && !currentAvailability && loadedAvailKey !== currentAvailKey;

  const selectedFacility = useMemo(
    () => facilities.find((f) => f.id === resolvedFacilityId) ?? null,
    [facilities, resolvedFacilityId]
  );

  // Restore guest's pending selection automatically after signing in as CUSTOMER
  if (role === 'CUSTOMER' && pendingGuestSelection) {
    const pending = pendingGuestSelection;
    setFacilityId(pending.facilityId);
    setSport(pending.sport);
    setSelectedDate(pending.date);
    setSelection({
      courtId: pending.courtId,
      startSlot: pending.startSlot,
      slotCount: pending.slotCount,
    });
    setIsRecurring(pending.isRecurring);
    const matchedDay = next7Days.find((d) => d.iso === pending.date);
    if (matchedDay) {
      setRecurringWeekdays([matchedDay.weekdayIndex]);
    }
    setPendingGuestSelection(null);
  }

  // Filter promo codes to global (!facilityId) or matching current facilityId
  const availablePromoCodes = useMemo(
    () => promoCodes.filter((p) => !p.facilityId || p.facilityId === resolvedFacilityId),
    [promoCodes, resolvedFacilityId]
  );

  const filteredCourts = useMemo(
    () => courts.filter((c) => c.facilityId === resolvedFacilityId && c.sport === effectiveSport),
    [courts, resolvedFacilityId, effectiveSport]
  );

  const selectedCourt = useMemo(
    () => (selection ? courts.find((c) => c.id === selection.courtId) ?? null : null),
    [selection, courts]
  );

  // Compute recurring date evaluation
  const recurringAnalysis = useMemo(() => {
    if (!isRecurring || !selection || !selectedCourt) {
      return {
        allDates: selection ? [selectedDate] : [],
        availableDates: selection ? [selectedDate] : [],
        conflictDates: [] as string[],
      };
    }

    const allDates = generateRecurringDates(
      selectedDate,
      recurringWeekdays,
      recurringWeeks
    );
    const availableDates: string[] = [];
    const conflictDates: string[] = [];

    for (const d of allDates) {
      const dayAvailability = availabilityMap[getAvailabilityKey(facilityId, d)] ?? null;
      const ok = isRangeAvailable(
        selectedCourt,
        d,
        selection.startSlot,
        selection.slotCount,
        courts,
        bookings,
        maintenanceBlocks,
        undefined,
        dayAvailability
      );
      if (ok) availableDates.push(d);
      else conflictDates.push(d);
    }

    return { allDates, availableDates, conflictDates };
  }, [
    isRecurring,
    selection,
    selectedCourt,
    selectedDate,
    recurringWeekdays,
    recurringWeeks,
    courts,
    bookings,
    maintenanceBlocks,
    availabilityMap,
    facilityId,
  ]);

  const effectiveBookableDates = useMemo(() => {
    if (!selection) return [] as string[];
    if (!isRecurring) return [selectedDate];
    if (conflictMode === 'ALL_OR_NOTHING' && recurringAnalysis.conflictDates.length > 0) {
      return [] as string[];
    }
    return recurringAnalysis.availableDates;
  }, [selection, isRecurring, selectedDate, conflictMode, recurringAnalysis]);

  // Build backend BookingItemInput for all bookable dates (per-date pricing across weekdays & weekends)
  const currentBookingItems = useMemo<BookingItemInput[]>(() => {
    if (!selection || !selectedCourt || effectiveBookableDates.length === 0) return [];
    const courtNumId = Number(selectedCourt.id);
    if (!Number.isFinite(courtNumId) || courtNumId <= 0) return [];
    const openHour = selectedFacility?.openHour;
    const startTime = slotToTime(selection.startSlot, openHour);
    const endTime = slotToTime(selection.startSlot + selection.slotCount, openHour);
    return effectiveBookableDates.slice(0, 60).map((d) => ({
      court_id: courtNumId,
      date: d,
      start_time: startTime,
      end_time: endTime,
    }));
  }, [selection, selectedCourt, selectedFacility?.openHour, effectiveBookableDates]);

  // Fetch server-calculated dynamic price breakdown across all bookable dates (authenticated users)
  useEffect(() => {
    if (isGuest || !facilityId || currentBookingItems.length === 0) {
      return;
    }

    let active = true;
    void previewBookingPrice({
      facilityId,
      items: currentBookingItems,
      voucherCode: appliedPromo?.code ?? null,
      source: 'ONLINE',
      depositRate: depositPercent / 100,
    }).then((preview) => {
      if (active) {
        setServerPricePreview(preview);
        setIsPreviewingPrice(false);
      }
    });

    return () => {
      active = false;
    };
  }, [
    isGuest,
    facilityId,
    currentBookingItems,
    appliedPromo?.code,
    depositPercent,
    previewBookingPrice,
  ]);

  const myBookingsCount = useMemo(
    () =>
      bookings.filter(
        (b) => b.isMine && b.status !== 'CANCELLED' && b.status !== 'COMPLETED'
      ).length,
    [bookings]
  );

  // Handle contiguous slot selection on matrix (respects 30-min or 60-min facility slot step)
  const handleSelectSlot = (court: Court, slot: number) => {
    const stepSlots = selectedFacility?.slotStepMinutes === 60 ? 2 : 1;
    const alignedStart = Math.floor(slot / stepSlots) * stepSlots;

    if (!selection || selection.courtId !== court.id) {
      const ok = isRangeAvailable(
        court,
        selectedDate,
        alignedStart,
        stepSlots,
        courts,
        bookings,
        maintenanceBlocks,
        undefined,
        currentAvailability
      );
      if (ok) {
        setSelection({ courtId: court.id, startSlot: alignedStart, slotCount: stepSlots });
      }
      return;
    }

    const endSlot = selection.startSlot + selection.slotCount - 1;

    // Clicking inside selection
    if (slot >= selection.startSlot && slot <= endSlot) {
      if (selection.slotCount <= stepSlots) {
        setSelection(null);
      } else if (alignedStart === selection.startSlot) {
        setSelection({
          courtId: court.id,
          startSlot: selection.startSlot + stepSlots,
          slotCount: selection.slotCount - stepSlots,
        });
      } else if (alignedStart + stepSlots - 1 === endSlot) {
        setSelection({
          courtId: court.id,
          startSlot: selection.startSlot,
          slotCount: selection.slotCount - stepSlots,
        });
      } else {
        setSelection({ courtId: court.id, startSlot: alignedStart, slotCount: stepSlots });
      }
      return;
    }

    // Try extending range contiguously (aligned to facility stepSlots)
    const newStart = Math.min(selection.startSlot, alignedStart);
    const newEnd = Math.max(endSlot, alignedStart + stepSlots - 1);
    const newCount = newEnd - newStart + 1;

    if (newCount > 8) {
      pushToast({
        type: 'warning',
        title: 'Giới hạn 4 giờ liên tiếp',
        description: 'Mỗi lượt đặt tối đa 8 khung giờ (4 tiếng) liền kề.',
      });
      return;
    }

    const allFree = isRangeAvailable(
      court,
      selectedDate,
      newStart,
      newCount,
      courts,
      bookings,
      maintenanceBlocks,
      undefined,
      currentAvailability
    );

    if (allFree) {
      setSelection({ courtId: court.id, startSlot: newStart, slotCount: newCount });
    } else {
      // Jump to new start if slots in between are blocked
      setSelection({ courtId: court.id, startSlot: alignedStart, slotCount: stepSlots });
      pushToast({
        type: 'info',
        title: 'Đã chuyển vùng chọn',
        description: 'Có khung giờ bận nằm giữa nên hệ thống chuyển sang khung giờ mới.',
      });
    }
  };

  const singleBreakdown = useMemo(() => {
    if (!selection || !selectedCourt) return null;
    return calculatePriceBreakdown(
      selectedCourt,
      selection.startSlot,
      selection.slotCount,
      appliedPromo
    );
  }, [selection, selectedCourt, appliedPromo]);

  const bookableDatesCount = effectiveBookableDates.length;

  const activeServerPreview =
    !isGuest && currentBookingItems.length > 0 && serverPricePreview && serverPricePreview.items.length === currentBookingItems.length
      ? serverPricePreview
      : null;

  const effectiveSingleSubtotal = activeServerPreview
    ? activeServerPreview.court_subtotal
    : (singleBreakdown?.subtotal ?? 0) * Math.max(1, bookableDatesCount);

  const effectiveDiscountAmount = activeServerPreview
    ? activeServerPreview.discount_amount
    : validatedVoucher && appliedPromo?.code === validatedVoucher.code
      ? validatedVoucher.discount_amount
      : (singleBreakdown?.discountAmount ?? 0) * Math.max(1, bookableDatesCount);

  const totalOrderAmount =
    bookableDatesCount === 0
      ? 0
      : activeServerPreview
        ? activeServerPreview.grand_total
        : validatedVoucher && appliedPromo?.code === validatedVoucher.code
          ? validatedVoucher.final_amount
          : (singleBreakdown?.finalAmount ?? 0) * bookableDatesCount;

  const depositAmount =
    bookableDatesCount === 0
      ? 0
      : activeServerPreview
        ? activeServerPreview.deposit_required
        : Math.round((totalOrderAmount * depositPercent) / 100);

  const handleApplyPromo = async (codeStr?: string) => {
    const code = (codeStr ?? promoInput).trim().toUpperCase();
    if (!code) {
      setAppliedPromo(null);
      setValidatedVoucher(null);
      setPromoError(null);
      return;
    }

    // When authenticated (CUSTOMER / logged-in), validate directly with FastAPI/TiDB
    if (role === 'CUSTOMER') {
      setIsValidatingPromo(true);
      setPromoError(null);
      try {
        const res = await validateVoucherCode({
          code,
          facilityId,
          subtotal: effectiveSingleSubtotal > 0 ? effectiveSingleSubtotal : undefined,
          items: currentBookingItems.length > 0 ? currentBookingItems : undefined,
        });
        if (!res.ok || !res.data) {
          setAppliedPromo(null);
          setValidatedVoucher(null);
          setPromoError(res.error ?? 'Mã giảm giá không hợp lệ hoặc không áp dụng cho đơn này.');
          return;
        }
        const matched = availablePromoCodes.find((p) => p.code === res.data!.code);
        const nextPromo: PromoCode = matched ?? {
          voucherId: res.data.voucher_id,
          code: res.data.code,
          description: res.data.name,
          type: res.data.discount_type,
          value: res.data.discount_value,
        };
        setPromoInput(res.data.code);
        setAppliedPromo(nextPromo);
        setValidatedVoucher(res.data);
        setPromoError(null);
        pushToast({
          type: 'success',
          title: `Đã áp dụng mã ${res.data.code}`,
          description: `Giảm ${formatVND(res.data.discount_amount)} • ${res.data.name}`,
        });
      } finally {
        setIsValidatingPromo(false);
      }
      return;
    }

    // Guest preview fallback using loaded catalog vouchers
    const found = availablePromoCodes.find((p) => p.code === code);
    if (!found) {
      setAppliedPromo(null);
      setValidatedVoucher(null);
      const sampleCodes = availablePromoCodes.slice(0, 2).map((p) => p.code).join(' hoặc ');
      setPromoError(
        sampleCodes
          ? `Mã giảm giá không hợp lệ tại cơ sở này. Thử: ${sampleCodes}`
          : 'Mã giảm giá không hợp lệ hoặc không áp dụng tại cơ sở này.'
      );
      return;
    }
    if (found.minAmount && effectiveSingleSubtotal < found.minAmount) {
      setAppliedPromo(null);
      setValidatedVoucher(null);
      setPromoError(`Mã ${found.code} áp dụng cho đơn từ ${formatVND(found.minAmount)} trở lên.`);
      return;
    }
    setPromoInput(found.code);
    setAppliedPromo(found);
    setValidatedVoucher(null);
    setPromoError(null);
    pushToast({
      type: 'success',
      title: `Đã áp dụng mã ${found.code}`,
      description: found.description,
    });
  };

  const handleToggleRecurring = (checked: boolean) => {
    if (isGuest && checked) {
      if (selection) {
        setPendingGuestSelection({
          facilityId,
          sport,
          date: selectedDate,
          courtId: selection.courtId,
          startSlot: selection.startSlot,
          slotCount: selection.slotCount,
          isRecurring: true,
        });
      }
      onOpenAuthModal('Đăng nhập để cấu hình & đặt lịch định kỳ hàng tuần');
      return;
    }
    setIsRecurring(checked);
  };

  const handleStartHold = async () => {
    if (!selection || !selectedCourt || isCreatingHold) return;

    if (isGuest) {
      setPendingGuestSelection({
        facilityId,
        sport,
        date: selectedDate,
        courtId: selection.courtId,
        startSlot: selection.startSlot,
        slotCount: selection.slotCount,
        isRecurring,
      });
      onOpenAuthModal('Đăng nhập để giữ chỗ & thanh toán cọc khung giờ bạn vừa chọn');
      return;
    }

    const datesToBook = isRecurring
      ? recurringAnalysis.allDates.length > 0
        ? recurringAnalysis.allDates
        : recurringAnalysis.availableDates
      : [selectedDate];

    if (
      isRecurring &&
      conflictMode === 'ALL_OR_NOTHING' &&
      recurringAnalysis.conflictDates.length > 0
    ) {
      pushToast({
        type: 'error',
        title: 'Có ngày trùng lịch',
        description:
          'Chế độ Tất cả hoặc Không (ALL_OR_NOTHING) đang chặn đặt lịch khi có ngày trùng.',
      });
      return;
    }

    if (datesToBook.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Không có ngày hợp lệ để đặt',
        description: 'Vui lòng chọn ít nhất một thứ trong tuần hoặc khung giờ khác.',
      });
      return;
    }

    setIsCreatingHold(true);
    try {
      const created = await createHoldBookings({
        courtId: selectedCourt.id,
        dates: datesToBook,
        startSlot: selection.startSlot,
        slotCount: selection.slotCount,
        customerName,
        customerPhone,
        promo: appliedPromo,
        depositPercent,
        isRecurring,
        conflictStrategy: isRecurring ? conflictMode : undefined,
      });

      if (created.length > 0) {
        setActiveHoldCourt(selectedCourt);
        setActiveHoldBookings(created);
      }
    } finally {
      setIsCreatingHold(false);
    }
  };

  const linkedCourtNotice = useMemo(() => {
    if (!selectedCourt) return null;
    if (selectedCourt.parentCourtId) {
      const parent = courts.find((c) => c.id === selectedCourt.parentCourtId);
      if (parent) {
        return `Khi giữ/đặt ${selectedCourt.name}, sân ghép ${parent.name} sẽ tự động khóa cùng khung giờ.`;
      }
    }
    if (selectedCourt.childCourtIds?.length) {
      const names = selectedCourt.childCourtIds
        .map((id) => courts.find((c) => c.id === id)?.name)
        .filter(Boolean)
        .join(' & ');
      return `Khi giữ/đặt sân ghép ${selectedCourt.name}, cả ${names} sẽ tự động khóa cùng khung giờ.`;
    }
    return null;
  }, [selectedCourt, courts]);

  const toggleWeekday = (wd: number) => {
    setRecurringWeekdays((prev) =>
      prev.includes(wd)
        ? prev.length > 1
          ? prev.filter((x) => x !== wd)
          : prev
        : [...prev, wd]
    );
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {isGuest ? 'Khám phá Lịch Trống & Bảng Giá' : 'Cổng Đặt Lịch Khách Hàng'}
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            {isGuest
              ? 'Xem lịch trống 7 ngày và chạm vào khung giờ để ước tính chi phí — đăng nhập khi sẵn sàng giữ chỗ'
              : 'Chọn cơ sở, bộ môn và chạm trực tiếp vào khung giờ trống để đặt sân tức thì'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('EXPLORE_BOOK')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
              activeTab === 'EXPLORE_BOOK'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Calendar className="h-4 w-4" />
            Lưới lịch trống
          </button>
          {isGuest ? (
            <button
              type="button"
              title="Đăng nhập để xem & quản lý đơn của bạn"
              onClick={() =>
                onOpenAuthModal('Đăng nhập để xem & quản lý đơn đặt sân của bạn')
              }
              className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 sm:text-sm"
            >
              <Lock className="h-3.5 w-3.5" />
              Đơn của tôi
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('MY_BOOKINGS')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
                activeTab === 'MY_BOOKINGS'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Ticket className="h-4 w-4" />
              Đơn của tôi
              {myBookingsCount > 0 && (
                <span
                  className={`tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
                    activeTab === 'MY_BOOKINGS'
                      ? 'bg-white/20 text-white'
                      : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  {myBookingsCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Guest Info Banner */}
      {isGuest && activeTab === 'EXPLORE_BOOK' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-700">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <p className="font-bold">Bạn đang xem với vai trò Khách chưa đăng nhập (Guest)</p>
              <p className="text-emerald-800">
                Thoải mái chọn khung giờ để xem giá động tham khảo. Khi nhấn{' '}
                <strong>Giữ chỗ & Thanh toán</strong>, lựa chọn của bạn sẽ được giữ nguyên sau khi
                đăng nhập.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenAuthModal('Đăng nhập tài khoản khách hàng để giữ chỗ và thanh toán cọc')
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <LogIn className="h-3.5 w-3.5" />
            Đăng nhập ngay
          </button>
        </div>
      )}

      {activeTab === 'MY_BOOKINGS' ? (
        <MyBookingsView onOpenAuthModal={onOpenAuthModal} />
      ) : (
        <>
          {/* Filter Bar: Facility + Sport + Quick 7-day picker */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:grid-cols-12">
            {/* Facility */}
            <div className="lg:col-span-4">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                Cơ sở sân tập
              </label>
              <select
                value={facilityId}
                disabled={facilities.length === 0}
                onChange={(e) => handleFacilityChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              >
                {facilities.length === 0 ? (
                  <option value="">
                    {isLoading ? 'Đang tải danh sách cơ sở...' : 'Chưa có cơ sở khả dụng'}
                  </option>
                ) : (
                  facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (★ {f.rating})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Sport Pills */}
            <div className="lg:col-span-4">
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Bộ môn thể thao
              </label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(Object.keys(SPORT_META) as SportType[]).map((sp) => {
                  const active = sport === sp;
                  return (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => {
                        setSport(sp);
                        setSelection(null);
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/60'
                      }`}
                    >
                      {SPORT_META[sp].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 7-day quick date strip */}
            <div className="lg:col-span-4">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                Chọn nhanh 7 ngày tới
              </label>
              <div className="grid grid-cols-7 gap-1">
                {next7Days.map((d) => {
                  const active = selectedDate === d.iso;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => {
                        setSelectedDate(d.iso);
                        setSelection(null);
                        setRecurringWeekdays([d.weekdayIndex]);
                      }}
                      className={`flex flex-col items-center rounded-xl border py-1.5 transition ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/60'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-semibold ${
                          active ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {d.isToday ? 'Nay' : d.dayName}
                      </span>
                      <span className="tabular-nums text-sm font-extrabold">
                        {d.dayNumber}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Main Grid: Matrix (Left 8 cols) + Dynamic Pricing & Recurring Checkout (Right 4 cols) */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Matrix Area */}
            <div className="space-y-3 xl:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1">
                  <StatusLegend />
                </div>
                {isLoadingAvailability && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang tải lịch thực...
                  </span>
                )}
              </div>

              {apiError && facilities.length === 0 && !isLoading ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-white px-6 py-12 text-center shadow-xs">
                  <AlertCircle className="h-9 w-9 text-rose-500" />
                  <p className="mt-3 text-sm font-bold text-slate-900">
                    Không thể tải dữ liệu lưới lịch
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600">{apiError}</p>
                  <button
                    type="button"
                    onClick={() => void refreshAllData()}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                  >
                    Thử tải lại dữ liệu
                  </button>
                </div>
              ) : (
                <ErrorBoundary
                  title="Lưới lịch tạm thời gặp lỗi hiển thị"
                  description="Đã có lỗi khi dựng lưới khung giờ. Nhấn Thử lại để khôi phục ngay."
                  resetKeys={[facilityId, sport, selectedDate]}
                  onReset={() => {
                    setSelection(null);
                    if (facilityId && selectedDate) {
                      void fetchAvailabilityForDate(facilityId, selectedDate);
                    }
                  }}
                >
                  <TimeSlotMatrix
                    mode="CUSTOMER"
                    date={selectedDate}
                    courts={filteredCourts}
                    allCourts={courts}
                    bookings={bookings}
                    maintenanceBlocks={maintenanceBlocks}
                    availability={currentAvailability}
                    isLoading={isLoading && courts.length === 0}
                    selection={selection}
                    onSelectSlot={handleSelectSlot}
                  />
                </ErrorBoundary>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Link2 className="h-4 w-4 text-blue-600" />
                  <span>
                    Mẹo: Di chuột vào ô gạch chéo để xem sân đơn / sân ghép đang khóa lịch. Chọn
                    nhiều ô liền kề để tăng thời lượng.
                  </span>
                </span>
                <span className="inline-flex items-center gap-3 font-medium">
                  <span className="inline-flex items-center gap-1 text-amber-600">
                    <Flame className="h-3.5 w-3.5" /> Giờ vàng 17:00–21:00
                  </span>
                  <span className="inline-flex items-center gap-1 text-blue-600">
                    <Lightbulb className="h-3.5 w-3.5" /> Phụ phí đèn từ 18:00
                  </span>
                </span>
              </div>
            </div>

            {/* Right Sticky Summary & Checkout Card */}
            <div className="xl:col-span-4">
              <div className="sticky top-20 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Tóm tắt đặt sân
                    </h2>
                    <p className="text-xs text-slate-500">{formatDateVN(selectedDate)}</p>
                  </div>
                  {selection && (
                    <button
                      type="button"
                      onClick={() => setSelection(null)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Bỏ chọn
                    </button>
                  )}
                </div>

                {!selection || !selectedCourt || !singleBreakdown ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-10 text-center">
                    <Clock className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2.5 text-sm font-bold text-slate-700">
                      Chưa chọn khung giờ
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Chạm vào các ô màu trắng trên lưới lịch để chọn 1 hoặc nhiều khung giờ liền
                      kề. Giá sẽ tự động bóc tách theo khung giờ thường, giờ vàng và phụ phí đèn.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Selected Court Card */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold text-slate-900">
                          {selectedCourt.name}
                        </span>
                        <span className="tabular-nums rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">
                          {formatDuration(selection.slotCount)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {selectedCourt.surfaceLabel}
                      </p>
                      <p className="tabular-nums mt-2 text-sm font-bold text-emerald-800">
                        {formatSlotRange(selection.startSlot, selection.slotCount)}
                      </p>
                      {linkedCourtNotice && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-blue-800">
                          <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                          <span>{linkedCourtNotice}</span>
                        </div>
                      )}
                    </div>

                    {/* Recurring Booking Toggle */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <label className="flex cursor-pointer items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                          <Repeat className="h-4 w-4 text-blue-600" />
                          Đặt lịch định kỳ hàng tuần
                          {isGuest && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              <Lock className="h-2.5 w-2.5" />
                              Cần đăng nhập
                            </span>
                          )}
                        </span>
                        <input
                          type="checkbox"
                          checked={isRecurring}
                          onChange={(e) => handleToggleRecurring(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                      </label>

                      {isRecurring && (
                        <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-xs">
                          {/* Weekdays */}
                          <div>
                            <p className="mb-1.5 font-semibold text-slate-600">
                              Lặp vào các thứ:
                            </p>
                            <div className="grid grid-cols-7 gap-1">
                              {WEEKDAYS.map((wd) => {
                                const on = recurringWeekdays.includes(wd.value);
                                return (
                                  <button
                                    key={wd.value}
                                    type="button"
                                    onClick={() => toggleWeekday(wd.value)}
                                    className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                                      on
                                        ? 'bg-blue-600 text-white'
                                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {wd.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Number of weeks */}
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-600">Số tuần:</span>
                            <div className="flex gap-1">
                              {[2, 4, 6, 8].map((w) => (
                                <button
                                  key={w}
                                  type="button"
                                  onClick={() => setRecurringWeeks(w)}
                                  className={`tabular-nums rounded-lg px-2.5 py-1 text-xs font-bold ${
                                    recurringWeeks === w
                                      ? 'bg-slate-900 text-white'
                                      : 'border border-slate-200 bg-white text-slate-700'
                                  }`}
                                >
                                  {w} tuần
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Conflict Mode */}
                          <div>
                            <p className="mb-1.5 font-semibold text-slate-600">
                              Chế độ xử lý ngày trùng lịch:
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConflictMode('SKIP_CONFLICTS')}
                                className={`rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold ${
                                  conflictMode === 'SKIP_CONFLICTS'
                                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                                    : 'border-slate-200 bg-white text-slate-600'
                                }`}
                              >
                                <span className="block font-bold">SKIP_CONFLICTS</span>
                                <span className="text-[10px] font-normal">Bỏ qua ngày trùng</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConflictMode('ALL_OR_NOTHING')}
                                className={`rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold ${
                                  conflictMode === 'ALL_OR_NOTHING'
                                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                                    : 'border-slate-200 bg-white text-slate-600'
                                }`}
                              >
                                <span className="block font-bold">ALL_OR_NOTHING</span>
                                <span className="text-[10px] font-normal">Trùng là hủy toàn bộ</span>
                              </button>
                            </div>
                          </div>

                          {/* Recurring summary + skipped list */}
                          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                            <div className="flex items-center justify-between font-semibold">
                              <span className="text-slate-600">Tổng buổi quét được:</span>
                              <span className="tabular-nums text-slate-900">
                                {recurringAnalysis.availableDates.length} /{' '}
                                {recurringAnalysis.allDates.length} buổi trống
                              </span>
                            </div>
                            {recurringAnalysis.conflictDates.length > 0 && (
                              <div className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">
                                <p className="flex items-center gap-1 font-bold">
                                  <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                                  {conflictMode === 'SKIP_CONFLICTS'
                                    ? `Sẽ bỏ qua ${recurringAnalysis.conflictDates.length} ngày bị trùng:`
                                    : `Bị chặn do có ${recurringAnalysis.conflictDates.length} ngày trùng:`}
                                </p>
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {recurringAnalysis.conflictDates.map((cd) => (
                                    <span
                                      key={cd}
                                      className="tabular-nums rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200"
                                    >
                                      {cd}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Dynamic Price Breakdown */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-800">Bóc tách giá động (1 buổi)</p>
                        {isPreviewingPrice ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Đang tính giá...
                          </span>
                        ) : serverPricePreview ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            <Sparkles className="h-2.5 w-2.5" />
                            Giá máy chủ
                          </span>
                        ) : null}
                      </div>

                      {serverPricePreview && serverPricePreview.breakdown.length > 0 ? (
                        <div className="space-y-1.5">
                          {serverPricePreview.breakdown.map((seg, idx) => (
                            <div
                              key={`${seg.court_id}-${seg.start_time}-${seg.end_time}-${idx}`}
                              className="space-y-0.5"
                            >
                              <div className="flex justify-between text-slate-600">
                                <span className="truncate pr-2">
                                  {seg.rule_name || 'Khung giờ'}{' '}
                                  <span className="tabular-nums text-slate-400">
                                    ({seg.start_time}–{seg.end_time})
                                  </span>
                                </span>
                                <span className="tabular-nums shrink-0 font-semibold text-slate-800">
                                  {formatVND(seg.subtotal - (seg.lighting_fee || 0))}
                                </span>
                              </div>
                              {seg.lighting_fee > 0 && (
                                <div className="flex justify-between text-blue-700">
                                  <span className="inline-flex items-center gap-1">
                                    <Lightbulb className="h-3 w-3" />
                                    Phụ phí đèn ({seg.start_time}–{seg.end_time})
                                  </span>
                                  <span className="tabular-nums font-semibold">
                                    {formatVND(seg.lighting_fee)}
                                  </span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <>
                          {singleBreakdown.normalSlots > 0 && (
                            <div className="flex justify-between text-slate-600">
                              <span>
                                Giờ thường ({formatDuration(singleBreakdown.normalSlots)})
                              </span>
                              <span className="tabular-nums font-semibold text-slate-800">
                                {formatVND(singleBreakdown.normalAmount)}
                              </span>
                            </div>
                          )}
                          {singleBreakdown.peakSlots > 0 && (
                            <div className="flex justify-between text-amber-700">
                              <span className="inline-flex items-center gap-1">
                                <Flame className="h-3.5 w-3.5" />
                                Giờ vàng 17–21h ({formatDuration(singleBreakdown.peakSlots)})
                              </span>
                              <span className="tabular-nums font-semibold">
                                {formatVND(singleBreakdown.peakAmount)}
                              </span>
                            </div>
                          )}
                          {singleBreakdown.lightingSlots > 0 && (
                            <div className="flex justify-between text-blue-700">
                              <span className="inline-flex items-center gap-1">
                                <Lightbulb className="h-3.5 w-3.5" />
                                Phụ phí bật đèn ({formatDuration(singleBreakdown.lightingSlots)})
                              </span>
                              <span className="tabular-nums font-semibold">
                                {formatVND(singleBreakdown.lightingAmount)}
                              </span>
                            </div>
                          )}
                        </>
                      )}

                      {/* Promo Code */}
                      <div className="pt-2">
                        <div className="flex gap-1.5">
                          <div className="relative flex-1">
                            <Tag className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                            <input
                              type="text"
                              disabled={isValidatingPromo}
                              value={promoInput}
                              onChange={(e) => {
                                setPromoInput(e.target.value.toUpperCase());
                                setPromoError(null);
                              }}
                              placeholder="Mã giảm giá (vd: CHAOBANMOI)"
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-2.5 pl-8 text-xs font-semibold uppercase text-slate-900 outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={isValidatingPromo}
                            onClick={() => void handleApplyPromo()}
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60"
                          >
                            {isValidatingPromo && <Loader2 className="h-3 w-3 animate-spin" />}
                            Áp dụng
                          </button>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {availablePromoCodes.map((p) => (
                            <button
                              key={p.code}
                              type="button"
                              disabled={isValidatingPromo}
                              onClick={() => void handleApplyPromo(p.code)}
                              title={p.description}
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition disabled:opacity-60 ${
                                appliedPromo?.code === p.code
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300'
                              }`}
                            >
                              {p.code}
                              {p.facilityId && (
                                <span className="ml-1 text-[9px] font-semibold text-blue-600">
                                  • CS
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                        {promoError && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600">
                            {promoError}
                          </p>
                        )}
                      </div>

                      {effectiveDiscountAmount > 0 && (
                        <div className="flex justify-between font-semibold text-emerald-700">
                          <span>Giảm giá ({appliedPromo?.code})</span>
                          <span className="tabular-nums">
                            -{formatVND(effectiveDiscountAmount)}
                          </span>
                        </div>
                      )}

                      {isRecurring && bookableDatesCount > 1 && (
                        <div className="space-y-1 border-t border-slate-100 pt-2 text-slate-700">
                          <div className="flex justify-between">
                            <span>
                              {activeServerPreview
                                ? 'Tổng hợp theo từng ngày (đã tính ngày thường / cuối tuần)'
                                : 'Ước tính cho chuỗi định kỳ'}
                            </span>
                            <span className="tabular-nums font-bold">
                              {bookableDatesCount} buổi
                            </span>
                          </div>
                          {activeServerPreview && activeServerPreview.items.length > 1 && (
                            <div className="max-h-24 space-y-0.5 overflow-y-auto rounded-lg bg-slate-50 px-2 py-1.5 text-[11px]">
                              {activeServerPreview.items.map((it) => (
                                <div key={`${it.court_id}-${it.date}-${it.start_time}`} className="flex justify-between">
                                  <span className="tabular-nums text-slate-600">{it.date}</span>
                                  <span className="tabular-nums font-semibold text-slate-800">
                                    {formatVND(it.total)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm">
                        <span className="font-bold text-slate-900">Tổng thanh toán</span>
                        <span className="tabular-nums text-lg font-extrabold text-slate-900">
                          {formatVND(totalOrderAmount)}
                        </span>
                      </div>
                    </div>

                    {/* Deposit Selector */}
                    <div className="space-y-1.5 text-xs">
                      <p className="font-bold text-slate-700">Mức cọc giữ sân:</p>
                      <div className="grid grid-cols-2 gap-2">
                        {depositOptions.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setDepositPercent(pct)}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 font-bold transition ${
                              depositPercent === pct
                                ? 'border-blue-600 bg-blue-50 text-blue-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            <span className="tabular-nums">Cọc {pct}%</span>
                            {depositPercent === pct && <Check className="h-3.5 w-3.5" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Customer Contact (only editable when logged in as CUSTOMER) */}
                    {!isGuest && (
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Tên người đặt"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
                        />
                        <input
                          type="text"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="Số điện thoại"
                          className="tabular-nums rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
                        />
                      </div>
                    )}

                    {/* Submit CTA */}
                    <button
                      type="button"
                      disabled={bookableDatesCount === 0 || isCreatingHold}
                      onClick={() => void handleStartHold()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {isCreatingHold ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Đang giữ chỗ trên hệ thống...
                        </>
                      ) : isGuest ? (
                        <>
                          <Lock className="h-4 w-4" />
                          Giữ chỗ & Thanh toán • Cọc {formatVND(depositAmount)}
                        </>
                      ) : (
                        <>
                          <Clock className="h-4 w-4" />
                          Giữ chỗ {systemPolicy.holdMinutes}p • Cọc {formatVND(depositAmount)}
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 10-min Hold & Payment Modal */}
      {activeHoldBookings && (activeHoldCourt || selectedCourt) && (
        <HoldPaymentModal
          bookings={activeHoldBookings}
          court={(activeHoldCourt || selectedCourt)!}
          onConfirmPayment={async () => {
            const res = await confirmHoldBookings(activeHoldBookings.map((b) => b.id));
            if (res.ok) {
              setActiveHoldBookings(null);
              setActiveHoldCourt(null);
              setSelection(null);
            }
          }}
          onCancelHold={async () => {
            await releaseHoldBookings(activeHoldBookings.map((b) => b.id));
            setActiveHoldBookings(null);
            setActiveHoldCourt(null);
          }}
          onAutoCompleted={() => {
            setActiveHoldBookings(null);
            setActiveHoldCourt(null);
            setSelection(null);
          }}
        />
      )}
    </div>
  );
};
