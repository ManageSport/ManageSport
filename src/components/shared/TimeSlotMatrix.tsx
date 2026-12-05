import React, { useMemo, useState } from 'react';
import { Clock, Flame, Lightbulb, Link2, Radio, Wrench } from 'lucide-react';
import type { Booking, Court, MaintenanceBlock } from '../../types';
import {
  formatSlotRange,
  formatVND,
  getCurrentSlotFraction,
  getSlotCellInfo,
  getTodayISO,
  LIGHTING_START_SLOT,
  PEAK_END_SLOT,
  PEAK_START_SLOT,
  slotToTime,
  TOTAL_SLOTS,
} from '../../utils/timeAndPrice';

export interface CustomerSelection {
  courtId: string;
  startSlot: number;
  slotCount: number;
}

interface TimeSlotMatrixProps {
  mode: 'CUSTOMER' | 'STAFF';
  date: string;
  courts: Court[];
  allCourts: Court[];
  bookings: Booking[];
  maintenanceBlocks: MaintenanceBlock[];
  // Customer selection
  selection?: CustomerSelection | null;
  onSelectSlot?: (court: Court, slot: number) => void;
  // Staff interactions
  selectedBookingId?: string | null;
  onStaffEmptySlotClick?: (court: Court, slot: number) => void;
  onStaffBookingClick?: (booking: Booking) => void;
}

const SLOT_WIDTH_PX = 68;
const COURT_COL_WIDTH_PX = 196;

export const TimeSlotMatrix: React.FC<TimeSlotMatrixProps> = ({
  mode,
  date,
  courts,
  allCourts,
  bookings,
  maintenanceBlocks,
  selection,
  onSelectSlot,
  selectedBookingId,
  onStaffEmptySlotClick,
  onStaffBookingClick,
}) => {
  // Track hover on UNAVAILABLE or linked courts to highlight parent/child relationship
  const [hoveredLink, setHoveredLink] = useState<{
    courtIds: string[];
    slot?: number;
    label?: string;
  } | null>(null);

  const slots = useMemo(() => Array.from({ length: TOTAL_SLOTS }, (_, i) => i), []);
  const isToday = date === getTodayISO();
  const nowFraction = getCurrentSlotFraction();
  const showNowLine = mode === 'STAFF' && isToday && nowFraction >= 0 && nowFraction <= TOTAL_SLOTS;

  // Determine courts that would be locked by current customer selection
  const selectionCourt = useMemo(
    () => (selection ? allCourts.find((c) => c.id === selection.courtId) : null),
    [selection, allCourts]
  );

  const selectionLinkedIds = useMemo(() => {
    if (!selectionCourt) return [];
    const ids: string[] = [];
    if (selectionCourt.parentCourtId) ids.push(selectionCourt.parentCourtId);
    if (selectionCourt.childCourtIds) ids.push(...selectionCourt.childCourtIds);
    return ids;
  }, [selectionCourt]);

  const getLinkedCourtNames = (court: Court): string | null => {
    if (court.childCourtIds?.length) {
      const names = court.childCourtIds
        .map((id) => allCourts.find((c) => c.id === id)?.name)
        .filter(Boolean);
      return `Ghép ${names.join(' + ')}`;
    }
    if (court.parentCourtId) {
      const parent = allCourts.find((c) => c.id === court.parentCourtId);
      return parent ? `Thuộc ${parent.name}` : null;
    }
    return null;
  };

  if (courts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
        <p className="text-sm font-semibold text-slate-700">
          Không có sân nào thuộc bộ môn này tại cơ sở đã chọn
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Vui lòng chọn bộ môn khác hoặc chuyển cơ sở ở thanh bộ lọc phía trên.
        </p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Interactive Linkage Banner when hovering parent/child */}
      {hoveredLink?.label && (
        <div className="flex items-center gap-2 border-b border-blue-200 bg-blue-50/90 px-4 py-2 text-xs font-medium text-blue-800">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span>{hoveredLink.label}</span>
        </div>
      )}

      <div className="matrix-scroll overflow-x-auto">
        <div
          className="relative"
          style={{ minWidth: `${COURT_COL_WIDTH_PX + TOTAL_SLOTS * SLOT_WIDTH_PX}px` }}
        >
          {/* Header Row: Time Slots */}
          <div className="flex border-b border-slate-200 bg-slate-50/95">
            <div
              className="sticky left-0 z-20 flex shrink-0 flex-col justify-center border-r border-slate-200 bg-slate-50 px-3.5 py-2.5"
              style={{ width: COURT_COL_WIDTH_PX }}
            >
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Sân tập ({courts.length})
              </span>
              <span className="text-[11px] text-slate-400">Bước nhảy 30 phút</span>
            </div>

            <div className="relative flex flex-1">
              {slots.map((slot) => {
                const isPeak = slot >= PEAK_START_SLOT && slot < PEAK_END_SLOT;
                const isLighting = slot >= LIGHTING_START_SLOT;
                return (
                  <div
                    key={slot}
                    style={{ width: SLOT_WIDTH_PX }}
                    className={`flex shrink-0 flex-col items-center justify-center border-r border-slate-200/70 py-2 text-center ${
                      isPeak ? 'bg-amber-50/60' : ''
                    }`}
                  >
                    <span className="tabular-nums text-xs font-bold text-slate-700">
                      {slotToTime(slot)}
                    </span>
                    <div className="mt-0.5 flex items-center gap-1">
                      {isPeak && (
                        <span
                          title="Giờ vàng (17:00 – 21:00)"
                          className="inline-flex items-center text-[10px] font-semibold text-amber-600"
                        >
                          <Flame className="h-2.5 w-2.5" />
                        </span>
                      )}
                      {isLighting && (
                        <span
                          title="Phụ phí bật đèn (từ 18:00)"
                          className="inline-flex items-center text-[10px] font-semibold text-blue-600"
                        >
                          <Lightbulb className="h-2.5 w-2.5" />
                        </span>
                      )}
                      {!isPeak && !isLighting && (
                        <span className="text-[10px] text-slate-400">Thường</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Current Time Indicator Line (Staff Live Mode) */}
          {showNowLine && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 bg-rose-500"
              style={{
                left: `${COURT_COL_WIDTH_PX + nowFraction * SLOT_WIDTH_PX}px`,
              }}
            >
              <div className="tabular-nums absolute top-1 -left-7 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                {new Date().toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          )}

          {/* Court Rows */}
          <div className="divide-y divide-slate-200">
            {courts.map((court) => {
              const linkText = getLinkedCourtNames(court);
              const isRowHighlighted = hoveredLink?.courtIds.includes(court.id) ?? false;

              return (
                <div
                  key={court.id}
                  className={`flex transition-colors ${
                    isRowHighlighted ? 'bg-blue-50/40' : 'bg-white'
                  }`}
                >
                  {/* Sticky Court Info Column */}
                  <div
                    style={{ width: COURT_COL_WIDTH_PX }}
                    onMouseEnter={() => {
                      const related: string[] = [court.id];
                      if (court.parentCourtId) related.push(court.parentCourtId);
                      if (court.childCourtIds) related.push(...court.childCourtIds);
                      if (related.length > 1) {
                        setHoveredLink({
                          courtIds: related,
                          label: `Liên kết sân đơn ↔ sân ghép: ${court.name} (${linkText})`,
                        });
                      }
                    }}
                    onMouseLeave={() => setHoveredLink(null)}
                    className={`sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-slate-200 px-3.5 py-2.5 transition-colors ${
                      isRowHighlighted ? 'bg-blue-50 ring-1 ring-inset ring-blue-300' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-sm font-bold text-slate-900">
                        {court.name}
                      </span>
                      {linkText && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                          <Link2 className="h-2.5 w-2.5" />
                          {court.childCourtIds ? 'Ghép' : 'Con'}
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 truncate text-[11px] text-slate-500">
                      {court.surfaceLabel}
                    </span>
                    <span className="tabular-nums mt-1 text-[11px] font-semibold text-emerald-700">
                      {formatVND(court.pricing.normalRatePerHour)}/g
                      <span className="font-normal text-slate-400">
                        {' '}
                        • Vàng {formatVND(court.pricing.peakRatePerHour)}
                      </span>
                    </span>
                  </div>

                  {/* Time Cells */}
                  <div className="flex flex-1">
                    {slots.map((slot) => {
                      const cell = getSlotCellInfo(
                        court,
                        date,
                        slot,
                        allCourts,
                        bookings,
                        maintenanceBlocks
                      );

                      const isSelectedByCustomer =
                        mode === 'CUSTOMER' &&
                        selection &&
                        selection.courtId === court.id &&
                        slot >= selection.startSlot &&
                        slot < selection.startSlot + selection.slotCount;

                      const isPreviewLockedBySelection =
                        mode === 'CUSTOMER' &&
                        selection &&
                        selectionLinkedIds.includes(court.id) &&
                        slot >= selection.startSlot &&
                        slot < selection.startSlot + selection.slotCount &&
                        cell.status === 'AVAILABLE';

                      const isCellHighlighted =
                        hoveredLink &&
                        hoveredLink.courtIds.includes(court.id) &&
                        (hoveredLink.slot === undefined || hoveredLink.slot === slot);

                      const isBookingStart =
                        cell.booking && cell.booking.startSlot === slot;
                      const isSelectedStaffBooking =
                        mode === 'STAFF' &&
                        cell.booking &&
                        selectedBookingId === cell.booking.id;

                      const baseClasses =
                        'relative flex h-16 shrink-0 flex-col items-center justify-center border-r border-slate-200/70 p-1 text-center transition-all select-none';

                      // 1. AVAILABLE
                      if (cell.status === 'AVAILABLE') {
                        return (
                          <button
                            key={slot}
                            type="button"
                            style={{ width: SLOT_WIDTH_PX }}
                            onClick={() => {
                              if (mode === 'CUSTOMER' && onSelectSlot) {
                                onSelectSlot(court, slot);
                              } else if (mode === 'STAFF' && onStaffEmptySlotClick) {
                                onStaffEmptySlotClick(court, slot);
                              }
                            }}
                            title={
                              isPreviewLockedBySelection
                                ? `Sẽ tự động khóa khi đặt ${selectionCourt?.name}`
                                : `${court.name} • ${slotToTime(slot)} – ${slotToTime(slot + 1)} (Trống)`
                            }
                            className={`${baseClasses} ${
                              isSelectedByCustomer
                                ? 'bg-emerald-500 text-white shadow-inner ring-2 ring-inset ring-emerald-700'
                                : isPreviewLockedBySelection
                                  ? 'slot-hatch-highlight border-dashed border-blue-400 text-blue-800'
                                  : 'bg-white text-slate-400 hover:bg-emerald-50 hover:text-emerald-700'
                            }`}
                          >
                            {isSelectedByCustomer ? (
                              <>
                                <span className="text-[10px] font-bold">Đã chọn</span>
                                <span className="tabular-nums text-[10px] opacity-90">
                                  {slotToTime(slot)}
                                </span>
                              </>
                            ) : isPreviewLockedBySelection ? (
                              <span className="px-0.5 text-[9px] leading-tight font-semibold text-blue-800">
                                Khóa theo {selectionCourt?.name}
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium opacity-0 transition-opacity hover:opacity-100">
                                {mode === 'STAFF' ? '+ Walk-in' : '+ Chọn'}
                              </span>
                            )}
                          </button>
                        );
                      }

                      // 2. UNAVAILABLE (Locked by Parent/Child)
                      if (cell.status === 'UNAVAILABLE') {
                        return (
                          <div
                            key={slot}
                            style={{ width: SLOT_WIDTH_PX }}
                            onMouseEnter={() => {
                              const ids = [court.id];
                              if (cell.blockedByCourtId) ids.push(cell.blockedByCourtId);
                              setHoveredLink({
                                courtIds: ids,
                                slot,
                                label: `${court.name} (${slotToTime(slot)}) bị khóa do ${cell.blockedByCourtName} đang có lịch`,
                              });
                            }}
                            onMouseLeave={() => setHoveredLink(null)}
                            title={`Bị khóa do ${cell.blockedByCourtName} đang bận`}
                            className={`${baseClasses} cursor-not-allowed ${
                              isCellHighlighted
                                ? 'slot-hatch-highlight ring-2 ring-inset ring-blue-500'
                                : 'slot-hatch'
                            }`}
                          >
                            <Link2 className="h-3 w-3 text-slate-600" />
                            <span className="mt-0.5 line-clamp-1 text-[9px] font-bold text-slate-700">
                              {cell.blockedByCourtName?.replace('Sân ', '')}
                            </span>
                          </div>
                        );
                      }

                      // 3. MAINTENANCE / EVENT
                      if (cell.status === 'MAINTENANCE') {
                        return (
                          <div
                            key={slot}
                            style={{ width: SLOT_WIDTH_PX }}
                            title={`${cell.maintenance?.type === 'EVENT' ? 'Sự kiện' : 'Bảo trì'}: ${cell.maintenance?.reason}`}
                            className={`${baseClasses} cursor-not-allowed bg-[#FEE2E2] text-rose-800`}
                          >
                            <Wrench className="h-3 w-3 text-rose-600" />
                            <span className="mt-0.5 line-clamp-1 text-[9px] font-semibold">
                              {cell.maintenance?.type === 'EVENT' ? 'Sự kiện' : 'Bảo trì'}
                            </span>
                          </div>
                        );
                      }

                      // 4. HOLDING (#F59E0B)
                      if (cell.status === 'HOLDING') {
                        return (
                          <button
                            key={slot}
                            type="button"
                            style={{ width: SLOT_WIDTH_PX }}
                            onClick={() =>
                              mode === 'STAFF' &&
                              cell.booking &&
                              onStaffBookingClick?.(cell.booking)
                            }
                            title={`Đang giữ chỗ 10p • ${cell.booking?.customerName} (${formatSlotRange(cell.booking!.startSlot, cell.booking!.slotCount)})`}
                            className={`${baseClasses} bg-[#F59E0B] text-white ${
                              mode === 'STAFF' ? 'cursor-pointer hover:brightness-95' : 'cursor-default'
                            } ${isCellHighlighted ? 'ring-2 ring-inset ring-white' : ''}`}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span className="mt-0.5 line-clamp-1 text-[9px] font-bold">
                              {isBookingStart ? 'Giữ 10p' : '•••'}
                            </span>
                          </button>
                        );
                      }

                      // 5. CHECKED_IN (#059669 + Live Badge)
                      if (cell.status === 'CHECKED_IN') {
                        return (
                          <button
                            key={slot}
                            type="button"
                            style={{ width: SLOT_WIDTH_PX }}
                            onClick={() =>
                              mode === 'STAFF' &&
                              cell.booking &&
                              onStaffBookingClick?.(cell.booking)
                            }
                            title={`Đang chơi (Live) • ${cell.booking?.customerName} (${formatSlotRange(cell.booking!.startSlot, cell.booking!.slotCount)})`}
                            className={`${baseClasses} bg-[#059669] text-white ${
                              mode === 'STAFF' ? 'cursor-pointer hover:bg-emerald-700' : 'cursor-default'
                            } ${
                              isSelectedStaffBooking
                                ? 'ring-2 ring-inset ring-yellow-300'
                                : isCellHighlighted
                                  ? 'ring-2 ring-inset ring-white'
                                  : ''
                            }`}
                          >
                            {isBookingStart ? (
                              <>
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-950/40 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-emerald-100">
                                  <Radio className="h-2.5 w-2.5 animate-pulse text-emerald-300" />
                                  LIVE
                                </span>
                                <span className="mt-0.5 line-clamp-1 w-full px-0.5 text-[9px] font-semibold">
                                  {cell.booking?.customerName}
                                </span>
                              </>
                            ) : (
                              <span className="text-[9px] font-medium text-emerald-100">
                                Đang chơi
                              </span>
                            )}
                          </button>
                        );
                      }

                      // 6. BOOKED / CONFIRMED (#3B82F6)
                      return (
                        <button
                          key={slot}
                          type="button"
                          style={{ width: SLOT_WIDTH_PX }}
                          onClick={() =>
                            mode === 'STAFF' &&
                            cell.booking &&
                            onStaffBookingClick?.(cell.booking)
                          }
                          title={`Đã đặt • ${cell.booking?.customerName} (${formatSlotRange(cell.booking!.startSlot, cell.booking!.slotCount)})`}
                          className={`${baseClasses} bg-[#3B82F6] text-white ${
                            mode === 'STAFF' ? 'cursor-pointer hover:bg-blue-600' : 'cursor-default'
                          } ${
                            isSelectedStaffBooking
                              ? 'ring-2 ring-inset ring-yellow-300'
                              : isCellHighlighted
                                ? 'ring-2 ring-inset ring-white'
                                : ''
                          }`}
                        >
                          {isBookingStart ? (
                            <>
                              <span className="text-[9px] font-bold uppercase opacity-90">
                                {cell.booking?.isMine ? 'Của bạn' : 'Đã đặt'}
                              </span>
                              <span className="mt-0.5 line-clamp-1 w-full px-0.5 text-[9px] font-medium">
                                {cell.booking?.customerName}
                              </span>
                            </>
                          ) : (
                            <span className="text-[9px] opacity-80">Đã đặt</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
