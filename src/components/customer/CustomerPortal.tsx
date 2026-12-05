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
  Lock,
  LogIn,
  MapPin,
  Repeat,
  Tag,
  Ticket,
  Trash2,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { Booking, ConflictMode, Court, PromoCode, SportType } from '../../types';
import {
  calculatePriceBreakdown,
  formatDateVN,
  formatDuration,
  formatSlotRange,
  formatVND,
  generateRecurringDates,
  getNext7Days,
  isRangeAvailable,
  SPORT_META,
} from '../../utils/timeAndPrice';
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
    createHoldBookings,
    confirmHoldBookings,
    releaseHoldBookings,
    pushToast,
  } = useSportHub();

  const isGuest = role === 'GUEST';
  const next7Days = useMemo(() => getNext7Days(), []);
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? 'fac-1');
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
  const [promoError, setPromoError] = useState<string | null>(null);
  const depositOptions =
    systemPolicy.depositOptions.length > 0 ? systemPolicy.depositOptions : [30, 50];
  const [depositPercent, setDepositPercent] = useState<number>(depositOptions[0] ?? 30);
  const [customerName, setCustomerName] = useState(customerProfile.name);
  const [customerPhone, setCustomerPhone] = useState(customerProfile.phone);

  // Active Hold modal
  const [activeHoldBookings, setActiveHoldBookings] = useState<Booking[] | null>(null);

  // Keep contact inputs synced with authenticated customer profile
  useEffect(() => {
    setCustomerName(customerProfile.name);
    setCustomerPhone(customerProfile.phone);
  }, [customerProfile.name, customerProfile.phone]);

  // Keep depositPercent valid if systemPolicy changes
  useEffect(() => {
    if (!depositOptions.includes(depositPercent)) {
      setDepositPercent(depositOptions[0] ?? 30);
    }
  }, [depositOptions, depositPercent]);

  // Restore guest's pending selection automatically after signing in as CUSTOMER
  useEffect(() => {
    if (role === 'CUSTOMER' && pendingGuestSelection) {
      setFacilityId(pendingGuestSelection.facilityId);
      setSport(pendingGuestSelection.sport);
      setSelectedDate(pendingGuestSelection.date);
      setSelection({
        courtId: pendingGuestSelection.courtId,
        startSlot: pendingGuestSelection.startSlot,
        slotCount: pendingGuestSelection.slotCount,
      });
      setIsRecurring(pendingGuestSelection.isRecurring);
      const matchedDay = next7Days.find((d) => d.iso === pendingGuestSelection.date);
      if (matchedDay) {
        setRecurringWeekdays([matchedDay.weekdayIndex]);
      }
      setPendingGuestSelection(null);
    }
  }, [role, pendingGuestSelection, next7Days, setPendingGuestSelection]);

  // Filter promo codes to global (!facilityId) or matching current facilityId
  const availablePromoCodes = useMemo(
    () => promoCodes.filter((p) => !p.facilityId || p.facilityId === facilityId),
    [promoCodes, facilityId]
  );

  // Clear applied promo if facility changes and promo is bound to another facility
  useEffect(() => {
    if (appliedPromo?.facilityId && appliedPromo.facilityId !== facilityId) {
      setAppliedPromo(null);
      setPromoInput('');
      setPromoError(null);
    }
  }, [facilityId, appliedPromo]);

  const filteredCourts = useMemo(
    () => courts.filter((c) => c.facilityId === facilityId && c.sport === sport),
    [courts, facilityId, sport]
  );

  const selectedCourt = useMemo(
    () => (selection ? courts.find((c) => c.id === selection.courtId) ?? null : null),
    [selection, courts]
  );

  const myBookingsCount = useMemo(
    () =>
      bookings.filter(
        (b) => b.isMine && b.status !== 'CANCELLED' && b.status !== 'COMPLETED'
      ).length,
    [bookings]
  );

  // Handle contiguous slot selection on matrix
  const handleSelectSlot = (court: Court, slot: number) => {
    if (!selection || selection.courtId !== court.id) {
      setSelection({ courtId: court.id, startSlot: slot, slotCount: 1 });
      return;
    }

    const endSlot = selection.startSlot + selection.slotCount - 1;

    // Clicking inside selection
    if (slot >= selection.startSlot && slot <= endSlot) {
      if (selection.slotCount === 1) {
        setSelection(null);
      } else if (slot === selection.startSlot) {
        setSelection({
          courtId: court.id,
          startSlot: selection.startSlot + 1,
          slotCount: selection.slotCount - 1,
        });
      } else if (slot === endSlot) {
        setSelection({
          courtId: court.id,
          startSlot: selection.startSlot,
          slotCount: selection.slotCount - 1,
        });
      } else {
        setSelection({ courtId: court.id, startSlot: slot, slotCount: 1 });
      }
      return;
    }

    // Try extending range contiguously
    const newStart = Math.min(selection.startSlot, slot);
    const newEnd = Math.max(endSlot, slot);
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
      maintenanceBlocks
    );

    if (allFree) {
      setSelection({ courtId: court.id, startSlot: newStart, slotCount: newCount });
    } else {
      // Jump to new start if slots in between are blocked
      setSelection({ courtId: court.id, startSlot: slot, slotCount: 1 });
      pushToast({
        type: 'info',
        title: 'Đã chuyển vùng chọn',
        description: 'Có khung giờ bận nằm giữa nên hệ thống chuyển sang khung giờ mới.',
      });
    }
  };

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
      const ok = isRangeAvailable(
        selectedCourt,
        d,
        selection.startSlot,
        selection.slotCount,
        courts,
        bookings,
        maintenanceBlocks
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
  ]);

  const singleBreakdown = useMemo(() => {
    if (!selection || !selectedCourt) return null;
    return calculatePriceBreakdown(
      selectedCourt,
      selection.startSlot,
      selection.slotCount,
      appliedPromo
    );
  }, [selection, selectedCourt, appliedPromo]);

  const bookableDatesCount = isRecurring
    ? conflictMode === 'ALL_OR_NOTHING' && recurringAnalysis.conflictDates.length > 0
      ? 0
      : recurringAnalysis.availableDates.length
    : selection
      ? 1
      : 0;

  const totalOrderAmount = singleBreakdown ? singleBreakdown.finalAmount * bookableDatesCount : 0;
  const depositAmount = Math.round((totalOrderAmount * depositPercent) / 100);

  const handleApplyPromo = (codeStr?: string) => {
    const code = (codeStr ?? promoInput).trim().toUpperCase();
    if (!code) {
      setAppliedPromo(null);
      setPromoError(null);
      return;
    }
    const found = availablePromoCodes.find((p) => p.code === code);
    if (!found) {
      setAppliedPromo(null);
      const sampleCodes = availablePromoCodes.slice(0, 2).map((p) => p.code).join(' hoặc ');
      setPromoError(
        sampleCodes
          ? `Mã giảm giá không hợp lệ tại cơ sở này. Thử: ${sampleCodes}`
          : 'Mã giảm giá không hợp lệ hoặc không áp dụng tại cơ sở này.'
      );
      return;
    }
    if (
      found.minAmount &&
      singleBreakdown &&
      singleBreakdown.subtotal < found.minAmount
    ) {
      setAppliedPromo(null);
      setPromoError(`Mã ${found.code} áp dụng cho đơn từ ${formatVND(found.minAmount)} trở lên.`);
      return;
    }
    setPromoInput(found.code);
    setAppliedPromo(found);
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

  const handleStartHold = () => {
    if (!selection || !selectedCourt) return;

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
      ? recurringAnalysis.availableDates
      : [selectedDate];

    if (isRecurring && conflictMode === 'ALL_OR_NOTHING' && recurringAnalysis.conflictDates.length > 0) {
      pushToast({
        type: 'error',
        title: 'Có ngày trùng lịch',
        description: 'Chế độ Tất cả hoặc Không (ALL_OR_NOTHING) đang chặn đặt lịch khi có ngày trùng.',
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

    const created = createHoldBookings({
      courtId: selectedCourt.id,
      dates: datesToBook,
      startSlot: selection.startSlot,
      slotCount: selection.slotCount,
      customerName,
      customerPhone,
      promo: appliedPromo,
      depositPercent,
      isRecurring,
    });

    if (created.length > 0) {
      setActiveHoldBookings(created);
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
                onChange={(e) => {
                  setFacilityId(e.target.value);
                  setSelection(null);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white"
              >
                {facilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} (★ {f.rating})
                  </option>
                ))}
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
              <StatusLegend />

              <TimeSlotMatrix
                mode="CUSTOMER"
                date={selectedDate}
                courts={filteredCourts}
                allCourts={courts}
                bookings={bookings}
                maintenanceBlocks={maintenanceBlocks}
                selection={selection}
                onSelectSlot={handleSelectSlot}
              />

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
                      <p className="font-bold text-slate-800">Bóc tách giá động (1 buổi)</p>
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

                      {/* Promo Code */}
                      <div className="pt-2">
                        <div className="flex gap-1.5">
                          <div className="relative flex-1">
                            <Tag className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                            <input
                              type="text"
                              value={promoInput}
                              onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                              placeholder="Mã giảm giá (vd: CHAOBANMOI)"
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-2.5 pl-8 text-xs font-semibold uppercase text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApplyPromo()}
                            className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                          >
                            Áp dụng
                          </button>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {availablePromoCodes.map((p) => (
                            <button
                              key={p.code}
                              type="button"
                              onClick={() => handleApplyPromo(p.code)}
                              title={p.description}
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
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

                      {singleBreakdown.discountAmount > 0 && (
                        <div className="flex justify-between font-semibold text-emerald-700">
                          <span>Giảm giá ({appliedPromo?.code})</span>
                          <span className="tabular-nums">
                            -{formatVND(singleBreakdown.discountAmount)}
                          </span>
                        </div>
                      )}

                      {isRecurring && bookableDatesCount > 1 && (
                        <div className="flex justify-between border-t border-slate-100 pt-2 text-slate-700">
                          <span>Nhân số buổi hợp lệ</span>
                          <span className="tabular-nums font-bold">
                            × {bookableDatesCount} buổi
                          </span>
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
                      disabled={bookableDatesCount === 0}
                      onClick={handleStartHold}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {isGuest ? (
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
      {activeHoldBookings && selectedCourt && (
        <HoldPaymentModal
          bookings={activeHoldBookings}
          court={selectedCourt}
          onConfirmPayment={() => {
            confirmHoldBookings(activeHoldBookings.map((b) => b.id));
            setActiveHoldBookings(null);
            setSelection(null);
          }}
          onCancelHold={() => {
            releaseHoldBookings(activeHoldBookings.map((b) => b.id));
            setActiveHoldBookings(null);
          }}
        />
      )}
    </div>
  );
};
