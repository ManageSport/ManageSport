import React, { useMemo, useState } from 'react';
import { CalendarDays, MapPin, Radio, UserPlus } from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { Court, SportType } from '../../types';
import {
  formatVND,
  getBookingPosTotal,
  getNext7Days,
  SPORT_META,
} from '../../utils/timeAndPrice';
import { StatusLegend } from '../shared/StatusLegend';
import { TimeSlotMatrix } from '../shared/TimeSlotMatrix';
import { StaffPosDrawer } from './StaffPosDrawer';
import { WalkInModal } from './WalkInModal';

export const StaffPortal: React.FC = () => {
  const {
    facilities,
    courts,
    bookings,
    maintenanceBlocks,
    createWalkInBooking,
  } = useSportHub();

  const next7Days = useMemo(() => getNext7Days(), []);
  const [facilityId, setFacilityId] = useState(facilities[0].id);
  const [sportFilter, setSportFilter] = useState<'ALL' | SportType>('ALL');
  const [selectedDate, setSelectedDate] = useState(next7Days[0].iso);

  // Selected booking in POS drawer
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(() => {
    const firstLive = bookings.find((b) => b.status === 'CHECKED_IN');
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

  const selectedBooking = useMemo(
    () =>
      selectedBookingId
        ? bookings.find(
            (b) =>
              b.id === selectedBookingId &&
              b.status !== 'COMPLETED' &&
              b.status !== 'CANCELLED'
          ) ?? null
        : null,
    [bookings, selectedBookingId]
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
            const due = Math.max(
              0,
              lb.totalCourtAmount + getBookingPosTotal(lb) - lb.depositPaid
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

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-emerald-600" />
            <select
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-emerald-500"
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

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
          <StatusLegend compact />

          <TimeSlotMatrix
            mode="STAFF"
            date={selectedDate}
            courts={visibleCourts}
            allCourts={courts}
            bookings={bookings}
            maintenanceBlocks={maintenanceBlocks}
            selectedBookingId={selectedBooking?.id ?? null}
            onStaffEmptySlotClick={(court, slot) => setWalkInTarget({ court, slot })}
            onStaffBookingClick={(booking) => setSelectedBookingId(booking.id)}
          />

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
          onSubmit={(params) => {
            const res = createWalkInBooking({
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
