import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Coffee,
  Loader2,
  Lock,
  MapPin,
  Radio,
  UserPlus,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { Court, SportType } from '../../types';
import {
  formatVND,
  getAvailabilityKey,
  getBookingPosTotal,
  getNext7Days,
  getTodayISO,
  SPORT_META,
} from '../../utils/timeAndPrice';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { StatusLegend } from '../shared/StatusLegend';
import { TimeSlotMatrix } from '../shared/TimeSlotMatrix';
import { StaffPosDrawer } from './StaffPosDrawer';
import { WalkInModal } from './WalkInModal';

export const StaffPortal: React.FC = () => {
  const {
    roleConfig,
    assignedFacilities,
    assignedFacilityId,
    setAssignedFacilityId,
    adminFacilityFilter,
    facilities,
    courts,
    bookings,
    maintenanceBlocks,
    availabilityMap,
    fetchAvailabilityForDate,
    isLoading,
    createWalkInBooking,
  } = useSportHub();

  const next7Days = useMemo(() => getNext7Days(), []);
  const todayISO = useMemo(() => getTodayISO(), []);

  const [superAdminFacilityId, setSuperAdminFacilityId] = useState<string>(() => {
    if (
      adminFacilityFilter !== 'ALL' &&
      facilities.some((f) => f.id === adminFacilityFilter)
    ) {
      return adminFacilityFilter;
    }
    return facilities[0]?.id ?? '';
  });

  const resolvedSuperAdminFacilityId = useMemo(() => {
    if (
      adminFacilityFilter !== 'ALL' &&
      facilities.some((f) => f.id === adminFacilityFilter)
    ) {
      return adminFacilityFilter;
    }
    if (facilities.some((f) => f.id === superAdminFacilityId)) {
      return superAdminFacilityId;
    }
    return facilities[0]?.id ?? '';
  }, [adminFacilityFilter, facilities, superAdminFacilityId]);

  const scopedFacilities = useMemo(() => {
    if (assignedFacilities.length > 0) {
      return assignedFacilities.map((af) => {
        const matched = facilities.find((f) => f.id === af.facilityId);
        return {
          id: af.facilityId,
          name: matched?.name ?? af.facilityName,
        };
      });
    }
    const fallback = facilities.find((f) => f.id === assignedFacilityId) ?? facilities[0];
    return fallback ? [{ id: fallback.id, name: fallback.name }] : [];
  }, [assignedFacilities, facilities, assignedFacilityId]);

  const facilityId =
    roleConfig.facilityScope === 'all' ? resolvedSuperAdminFacilityId : assignedFacilityId;

  const currentFacility = useMemo(
    () => facilities.find((f) => f.id === facilityId) ?? facilities[0],
    [facilities, facilityId]
  );

  const currentFacilityDisplayName =
    currentFacility?.name ??
    scopedFacilities.find((f) => f.id === facilityId)?.name ??
    '';

  const [sportFilter, setSportFilter] = useState<'ALL' | SportType>('ALL');
  const [selectedDate, setSelectedDate] = useState(next7Days[0].iso);
  const [loadedAvailKey, setLoadedAvailKey] = useState<string | null>(null);
  const currentAvailKey = facilityId && selectedDate ? getAvailabilityKey(facilityId, selectedDate) : null;

  // Fetch live availability from TiDB whenever facilityId or selectedDate changes
  useEffect(() => {
    if (!facilityId || !selectedDate || !currentAvailKey) return;
    let active = true;
    void fetchAvailabilityForDate(facilityId, selectedDate).finally(() => {
      if (active) setLoadedAvailKey(currentAvailKey);
    });
    return () => {
      active = false;
    };
  }, [facilityId, selectedDate, currentAvailKey, fetchAvailabilityForDate]);

  const currentAvailability = useMemo(
    () => (currentAvailKey ? availabilityMap[currentAvailKey] ?? null : null),
    [availabilityMap, currentAvailKey]
  );

  const isLoadingAvailability = Boolean(currentAvailKey) && !currentAvailability && loadedAvailKey !== currentAvailKey;

  // Selected booking in POS drawer
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(() => {
    const firstLive = bookings.find(
      (b) => b.facilityId === facilityId && b.status === 'CHECKED_IN'
    );
    return firstLive?.id ?? null;
  });

  // Walk-in modal state
  const [walkInTarget, setWalkInTarget] = useState<{ court: Court; slot: number } | null>(null);

  const visibleCourts = useMemo(
    () =>
      courts.filter(
        (c) =>
          c.facilityId === facilityId &&
          (sportFilter === 'ALL' || c.sport === sportFilter)
      ),
    [courts, facilityId, sportFilter]
  );

  const liveBookings = useMemo(
    () =>
      bookings.filter(
        (b) => b.facilityId === facilityId && b.status === 'CHECKED_IN'
      ),
    [bookings, facilityId]
  );

  const shiftStats = useMemo(() => {
    const todayBookings = bookings.filter(
      (b) => b.facilityId === facilityId && b.date === todayISO
    );

    const liveCount = todayBookings.filter((b) => b.status === 'CHECKED_IN').length;
    const walkInCount = todayBookings.filter(
      (b) => b.isWalkIn && b.status !== 'CANCELLED' && b.status !== 'NO_SHOW'
    ).length;
    const completedCount = todayBookings.filter((b) => b.status === 'COMPLETED').length;

    const posRevenue = todayBookings
      .filter((b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW')
      .reduce((sum, b) => sum + (b.serviceSubtotal ?? getBookingPosTotal(b)), 0);

    const collectedTotal = todayBookings.reduce((sum, b) => {
      if (b.status === 'COMPLETED') {
        return sum + (b.grandTotal ?? b.totalCourtAmount + (b.serviceSubtotal ?? getBookingPosTotal(b)));
      }
      if (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN' || b.status === 'NO_SHOW') {
        return sum + b.depositPaid;
      }
      return sum;
    }, 0);

    return {
      liveCount,
      walkInCount,
      completedCount,
      posRevenue,
      collectedTotal,
    };
  }, [bookings, facilityId, todayISO]);

  const selectedBooking = useMemo(
    () =>
      selectedBookingId
        ? bookings.find(
            (b) =>
              b.id === selectedBookingId &&
              b.facilityId === facilityId &&
              b.status !== 'COMPLETED' &&
              b.status !== 'CANCELLED' &&
              b.status !== 'NO_SHOW'
          ) ?? null
        : null,
    [bookings, facilityId, selectedBookingId]
  );

  return (
    <div className="space-y-5">
      {/* Header & Live Active Courts Quick Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            Điều Phối Trực Tiếp & Quầy POS
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            Bấm ô trống để tạo đơn Walk-in • Bấm sân đã đặt / đang chơi để Check-in, đổi sân, gia
            hạn & tính tiền POS
          </p>
        </div>

        {/* Live playing pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
            <Radio className="h-4 w-4 animate-pulse" />
            Đang chơi ({liveBookings.length}):
          </span>
          {liveBookings.map((lb) => {
            const c = courts.find((x) => x.id === lb.courtId);
            const active = selectedBooking?.id === lb.id;
            const due =
              lb.remainingAmount ??
              Math.max(
                0,
                lb.totalCourtAmount + (lb.serviceSubtotal ?? getBookingPosTotal(lb)) - lb.depositPaid
              );
            return (
              <button
                key={lb.id}
                type="button"
                onClick={() => setSelectedBookingId(lb.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <span>{c?.name}</span>
                <span className="tabular-nums opacity-85">{formatVND(due)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Current Shift Summary Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
            Tóm tắt ca trực hiện tại • Hôm nay
          </span>
          {currentFacility && (
            <span className="text-[11px] font-semibold text-slate-500">
              {currentFacility.name}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              <span>Đang chơi (Live)</span>
            </div>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-emerald-900">
              {shiftStats.liveCount}
              <span className="ml-1 text-xs font-semibold text-emerald-700">sân</span>
            </p>
          </div>

          <div className="rounded-xl border border-blue-200/80 bg-blue-50/60 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-700">
              <UserPlus className="h-3.5 w-3.5" />
              <span>Đơn Walk-in hôm nay</span>
            </div>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-blue-900">
              {shiftStats.walkInCount}
              <span className="ml-1 text-xs font-semibold text-blue-700">đơn</span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
              <span>Đã Check-out</span>
            </div>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
              {shiftStats.completedCount}
              <span className="ml-1 text-xs font-semibold text-slate-500">đơn</span>
            </p>
          </div>

          <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
              <Coffee className="h-3.5 w-3.5 text-amber-600" />
              <span>Tiền dịch vụ POS</span>
            </div>
            <p className="tabular-nums mt-1 text-base font-extrabold text-amber-950 sm:text-lg">
              {formatVND(shiftStats.posRevenue)}
            </p>
          </div>

          <div className="col-span-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white sm:col-span-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <Banknote className="h-3.5 w-3.5 text-emerald-400" />
              <span>Thực thu trong ca</span>
            </div>
            <p className="tabular-nums mt-1 text-base font-extrabold text-emerald-400 sm:text-lg">
              {formatVND(shiftStats.collectedTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {roleConfig.facilityScope === 'single_assigned' ? (
            scopedFacilities.length > 1 ? (
              <div className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-amber-600" />
                <select
                  aria-label="Chọn cơ sở trực được phân công"
                  value={facilityId}
                  onChange={(e) => {
                    setAssignedFacilityId(e.target.value);
                    setSelectedBookingId(null);
                  }}
                  className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 outline-none focus:border-amber-500"
                >
                  {scopedFacilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      Cơ sở trực: {f.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div
                title="Nhân viên chỉ được điều phối tại cơ sở được gán"
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>Cơ sở trực được gán: {currentFacilityDisplayName}</span>
              </div>
            )
          ) : roleConfig.facilityScope === 'single_managed' ? (
            scopedFacilities.length > 1 ? (
              <div className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-blue-600" />
                <select
                  aria-label="Chọn cơ sở phụ trách"
                  value={facilityId}
                  onChange={(e) => {
                    setAssignedFacilityId(e.target.value);
                    setSelectedBookingId(null);
                  }}
                  className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900 outline-none focus:border-blue-500"
                >
                  {scopedFacilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      Cơ sở quản lý: {f.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div
                title="Quản lý cơ sở chỉ điều phối tại cơ sở phụ trách"
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>Cơ sở quản lý: {currentFacilityDisplayName}</span>
              </div>
            )
          ) : (
            <div className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-emerald-600" />
              <select
                value={facilityId}
                onChange={(e) => {
                  setSuperAdminFacilityId(e.target.value);
                  setSelectedBookingId(null);
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-emerald-500"
              >
                {facilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setSportFilter('ALL')}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                sportFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Tất cả môn
            </button>
            {(Object.keys(SPORT_META) as SportType[]).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSportFilter(sp)}
                className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                  sportFilter === sp
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {SPORT_META[sp].label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-blue-600" />
          <select
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
          >
            {next7Days.map((d) => (
              <option key={d.iso} value={d.iso}>
                {d.isToday ? 'Hôm nay' : d.dayName} — {d.dayNumber}/{d.monthLabel}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split: Live Dispatch Matrix (Left 8) + POS & Checkout Drawer (Right 4) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex-1">
              <StatusLegend compact />
            </div>
            {isLoadingAvailability && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Đang đồng bộ lưới sân...
              </span>
            )}
          </div>

          <ErrorBoundary
            title="Lưới điều phối sân tạm thời gặp sự cố"
            description="Nhấn Thử lại để tải lại lưới điều phối ca trực."
            resetKeys={[facilityId, sportFilter, selectedDate]}
            onReset={() => {
              if (facilityId && selectedDate) {
                void fetchAvailabilityForDate(facilityId, selectedDate);
              }
            }}
          >
            <TimeSlotMatrix
              mode="STAFF"
              date={selectedDate}
              courts={visibleCourts}
              allCourts={courts}
              bookings={bookings}
              maintenanceBlocks={maintenanceBlocks}
              availability={currentAvailability}
              isLoading={isLoading && courts.length === 0}
              selectedBookingId={selectedBooking?.id ?? null}
              onStaffEmptySlotClick={(court, slot) => setWalkInTarget({ court, slot })}
              onStaffBookingClick={(booking) => setSelectedBookingId(booking.id)}
            />
          </ErrorBoundary>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-emerald-600" />
              Mẹo quầy lễ tân: Chạm ô trắng bất kỳ để mở nhanh phiếu <strong>Walk-in không cọc</strong>.
            </span>
            <span className="hidden text-rose-600 sm:inline">
              Vạch đỏ dọc = Giờ hiện tại
            </span>
          </div>
        </div>

        <div className="xl:col-span-4">
          <div className="sticky top-20">
            <StaffPosDrawer
              booking={selectedBooking}
              onClose={() => setSelectedBookingId(null)}
            />
          </div>
        </div>
      </div>

      {/* Walk-in Quick Modal */}
      {walkInTarget && (
        <WalkInModal
          court={walkInTarget.court}
          date={selectedDate}
          startSlot={walkInTarget.slot}
          onClose={() => setWalkInTarget(null)}
          onSubmit={async (params) => {
            const res = await createWalkInBooking({
              courtId: walkInTarget.court.id,
              date: selectedDate,
              startSlot: walkInTarget.slot,
              ...params,
            });
            if (res.ok && res.booking) {
              setSelectedBookingId(res.booking.id);
            }
            return res;
          }}
        />
      )}
    </div>
  );
};
