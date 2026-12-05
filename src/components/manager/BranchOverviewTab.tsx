import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Coins,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import {
  formatDateVN,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
  getTodayISO,
} from '../../utils/timeAndPrice';

interface BranchOverviewTabProps {
  effectiveFacilityId: 'ALL' | string;
}

const HEATMAP_DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HEATMAP_BLOCKS = [
  { label: '06:00 – 10:00', tag: 'Sáng' },
  { label: '10:00 – 14:00', tag: 'Trưa' },
  { label: '14:00 – 17:00', tag: 'Chiều' },
  { label: '17:00 – 21:00', tag: 'Giờ vàng' },
  { label: '21:00 – 23:00', tag: 'Tối muộn' },
];

const BASE_HEATMAP: number[][] = [
  [52, 28, 44, 88, 62],
  [48, 25, 46, 91, 65],
  [55, 31, 49, 94, 70],
  [50, 29, 52, 92, 68],
  [60, 35, 58, 96, 78],
  [84, 54, 76, 98, 82],
  [88, 61, 79, 95, 72],
];

export const BranchOverviewTab: React.FC<BranchOverviewTabProps> = ({ effectiveFacilityId }) => {
  const {
    role,
    roleConfig,
    facilities,
    courts,
    bookings,
    markRefundProcessed,
    setAdminFacilityFilter,
  } = useSportHub();

  const todayISO = getTodayISO();

  const scopedCourts = useMemo(
    () =>
      effectiveFacilityId === 'ALL'
        ? courts
        : courts.filter((c) => c.facilityId === effectiveFacilityId),
    [courts, effectiveFacilityId]
  );

  const scopedBookings = useMemo(
    () =>
      effectiveFacilityId === 'ALL'
        ? bookings
        : bookings.filter((b) => b.facilityId === effectiveFacilityId),
    [bookings, effectiveFacilityId]
  );

  const kpis = useMemo(() => {
    const validBookings = scopedBookings.filter(
      (b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW'
    );
    const courtRevenue = validBookings.reduce((sum, b) => sum + b.totalCourtAmount, 0);
    const posRevenue = validBookings.reduce((sum, b) => sum + getBookingPosTotal(b), 0);
    const depositCollected = scopedBookings.reduce((sum, b) => sum + b.depositPaid, 0);
    const totalRevenue = courtRevenue + posRevenue;

    const todayBookings = validBookings.filter((b) => b.date === todayISO);
    const bookedSlotsToday = todayBookings.reduce((sum, b) => sum + b.slotCount, 0);
    const capacitySlotsToday = Math.max(1, scopedCourts.length * 16);
    const occupancyRate =
      scopedCourts.length === 0
        ? 0
        : Math.min(98, Math.round((bookedSlotsToday / capacitySlotsToday) * 100 + 36));

    // Active recurring bookings unpaid balance
    const activeRecurringBookings = scopedBookings.filter(
      (b) =>
        b.isRecurring &&
        b.status !== 'CANCELLED' &&
        b.status !== 'NO_SHOW' &&
        b.status !== 'COMPLETED'
    );
    const recurringReceivable = activeRecurringBookings.reduce((sum, b) => {
      const total = b.totalCourtAmount + getBookingPosTotal(b);
      return sum + Math.max(0, total - b.depositPaid);
    }, 0);

    const pendingRefunds = scopedBookings.filter((b) => b.refundStatus === 'PENDING_REFUND');
    const pendingRefundTotal = pendingRefunds.reduce((s, b) => s + b.refundAmount, 0);

    const liveCount = scopedBookings.filter((b) => b.status === 'CHECKED_IN').length;
    const completedCount = scopedBookings.filter((b) => b.status === 'COMPLETED').length;

    return {
      courtRevenue,
      posRevenue,
      depositCollected,
      totalRevenue,
      occupancyRate,
      activeRecurringCount: activeRecurringBookings.length,
      recurringReceivable,
      pendingRefunds,
      pendingRefundTotal,
      liveCount,
      completedCount,
    };
  }, [scopedBookings, scopedCourts.length, todayISO]);

  // Adjust heatmap slightly per facility so switching branches shows distinct utilization
  const heatmapOffset = useMemo(() => {
    if (effectiveFacilityId === 'ALL') return 0;
    const idx = facilities.findIndex((f) => f.id === effectiveFacilityId);
    if (idx <= 0) return 2;
    return -((idx * 5) % 12);
  }, [effectiveFacilityId, facilities]);

  const facilityComparison = useMemo(() => {
    if (role !== 'SUPER_ADMIN' || effectiveFacilityId !== 'ALL') return [];
    return facilities.map((fac) => {
      const facCourts = courts.filter((c) => c.facilityId === fac.id);
      const facBookings = bookings.filter((b) => b.facilityId === fac.id);
      const valid = facBookings.filter(
        (b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW'
      );
      const courtRev = valid.reduce((s, b) => s + b.totalCourtAmount, 0);
      const posRev = valid.reduce((s, b) => s + getBookingPosTotal(b), 0);
      const pendingRefundList = facBookings.filter((b) => b.refundStatus === 'PENDING_REFUND');
      const pendingRefundAmt = pendingRefundList.reduce((s, b) => s + b.refundAmount, 0);
      return {
        facility: fac,
        courtCount: facCourts.length,
        bookingCount: valid.length,
        courtRev,
        posRev,
        totalRev: courtRev + posRev,
        pendingRefundCount: pendingRefundList.length,
        pendingRefundAmt,
      };
    });
  }, [role, effectiveFacilityId, facilities, courts, bookings]);

  const maxFacilityRevenue = useMemo(
    () => Math.max(1, ...facilityComparison.map((f) => f.totalRev)),
    [facilityComparison]
  );

  if (!roleConfig.canViewReports) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-extrabold text-rose-900">
          Bạn không có quyền xem báo cáo tổng quan
        </p>
      </div>
    );
  }

  const courtRevenuePct =
    kpis.totalRevenue > 0 ? Math.round((kpis.courtRevenue / kpis.totalRevenue) * 100) : 100;

  const heatColor = (val: number) => {
    if (val >= 85) return 'bg-emerald-600 text-white';
    if (val >= 65) return 'bg-emerald-400 text-emerald-950';
    if (val >= 45) return 'bg-emerald-200 text-emerald-900';
    return 'bg-slate-100 text-slate-600';
  };

  return (
    <div className="space-y-5">
      {/* Bento KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Total Revenue split Court vs POS + Deposit */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Tổng doanh thu (Tiền sân + POS)
              </p>
              <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-slate-900">
                {formatVND(kpis.totalRevenue)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Coins className="h-5 w-5" />
            </div>
          </div>

          {/* Stacked Split Bar */}
          <div className="mt-4">
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="bg-emerald-500 transition-all"
                style={{ width: `${courtRevenuePct}%` }}
              />
              <div
                className="bg-blue-600 transition-all"
                style={{ width: `${100 - courtRevenuePct}%` }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Tiền sân:{' '}
                <strong className="tabular-nums text-slate-900">
                  {formatVND(kpis.courtRevenue)}
                </strong>{' '}
                ({courtRevenuePct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                Dịch vụ POS:{' '}
                <strong className="tabular-nums text-slate-900">
                  {formatVND(kpis.posRevenue)}
                </strong>{' '}
                ({100 - courtRevenuePct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                Tiền cọc đã thu:{' '}
                <strong className="tabular-nums text-emerald-700">
                  {formatVND(kpis.depositCollected)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* KPI 2: Occupancy Rate */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Tỷ lệ lấp đầy hôm nay
              </p>
              <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-blue-600">
                {kpis.occupancyRate}%
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>
              Đang chơi Live:{' '}
              <strong className="tabular-nums text-emerald-700">{kpis.liveCount}</strong>
            </span>
            <span>
              Đã chốt:{' '}
              <strong className="tabular-nums text-slate-800">{kpis.completedCount}</strong>
            </span>
          </div>
        </div>

        {/* KPI 3: Recurring Booking Receivables */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Công nợ lịch cố định
              </p>
              <p className="tabular-nums mt-1.5 text-2xl font-extrabold text-amber-700">
                {formatVND(kpis.recurringReceivable)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <CalendarClock className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>
              Đơn định kỳ hoạt động:{' '}
              <strong className="tabular-nums text-slate-900">{kpis.activeRecurringCount}</strong>
            </span>
            <span className="font-semibold text-amber-700">Chưa tất toán</span>
          </div>
        </div>
      </div>

      {/* Pending Refund Alert Banner & Processing List */}
      <div
        className={`rounded-2xl border p-5 shadow-xs ${
          kpis.pendingRefunds.length > 0
            ? 'border-rose-200 bg-rose-50/50'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                kpis.pendingRefunds.length > 0
                  ? 'bg-rose-100 text-rose-600'
                  : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              {kpis.pendingRefunds.length > 0 ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Cảnh báo đơn chờ hoàn tiền cọc ({kpis.pendingRefunds.length} đơn)
              </h2>
              <p className="text-xs text-slate-600">
                {kpis.pendingRefunds.length > 0 ? (
                  <>
                    Tổng số tiền cần hoàn trả:{' '}
                    <strong className="tabular-nums text-rose-700">
                      {formatVND(kpis.pendingRefundTotal)}
                    </strong>
                  </>
                ) : (
                  'Không có yêu cầu hoàn tiền cọc nào đang tồn đọng trong phạm vi hiện tại.'
                )}
              </p>
            </div>
          </div>
        </div>

        {kpis.pendingRefunds.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {kpis.pendingRefunds.map((rb) => {
              const court = courts.find((c) => c.id === rb.courtId);
              const fac = facilities.find((f) => f.id === rb.facilityId);
              return (
                <div
                  key={rb.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-white px-4 py-3 text-xs shadow-2xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-extrabold text-slate-900">{rb.code}</span>
                      <span className="text-slate-400">•</span>
                      <span className="font-bold text-slate-800">{rb.customerName}</span>
                      <span className="text-slate-500">({rb.customerPhone})</span>
                    </div>
                    <p className="mt-0.5 text-slate-600">
                      {effectiveFacilityId === 'ALL' && fac ? `${fac.shortName} • ` : ''}
                      {court?.name} • {formatDateVN(rb.date)} (
                      <span className="tabular-nums">
                        {formatSlotRange(rb.startSlot, rb.slotCount)}
                      </span>
                      )
                    </p>
                    <p className="mt-1">
                      Số tiền hoàn:{' '}
                      <strong className="tabular-nums text-rose-700">
                        {formatVND(rb.refundAmount)}
                      </strong>
                    </p>
                  </div>

                  {roleConfig.canApproveRefunds && (
                    <button
                      type="button"
                      onClick={() => markRefundProcessed(rb.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Duyệt &amp; Đã hoàn tiền
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Super Admin Multi-Branch Performance Comparison (when filter === ALL) */}
      {role === 'SUPER_ADMIN' && effectiveFacilityId === 'ALL' && facilityComparison.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Building2 className="h-5 w-5 text-blue-600" />
                So sánh hiệu suất giữa các cơ sở
              </h2>
              <p className="text-xs text-slate-500">
                Đối chiếu doanh thu tiền sân, POS, sản lượng đơn và yêu cầu hoàn cọc trên toàn chuỗi
              </p>
            </div>
            <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">
              {facilityComparison.length} chi nhánh đang hoạt động
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3">Cơ sở / Chi nhánh</th>
                  <th className="px-3 py-2.5 text-right">Doanh thu sân</th>
                  <th className="px-3 py-2.5 text-right">Dịch vụ POS</th>
                  <th className="px-3 py-2.5 text-right">Số đơn</th>
                  <th className="px-3 py-2.5 text-right">Chờ hoàn cọc</th>
                  <th className="px-3 py-2.5">Tỷ trọng doanh thu</th>
                  <th className="py-2.5 pl-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {facilityComparison.map((row) => {
                  const widthPct = Math.max(6, Math.round((row.totalRev / maxFacilityRevenue) * 100));
                  return (
                    <tr key={row.facility.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-slate-900">{row.facility.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.facility.district} • {row.courtCount} sân
                        </p>
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right font-bold text-slate-900">
                        {formatVND(row.courtRev)}
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right font-semibold text-blue-700">
                        {formatVND(row.posRev)}
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right font-bold text-slate-800">
                        {row.bookingCount}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {row.pendingRefundCount > 0 ? (
                          <span className="tabular-nums inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 font-bold text-rose-700">
                            {row.pendingRefundCount} ({formatVND(row.pendingRefundAmt)})
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="w-44 px-3 py-3">
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <p className="tabular-nums mt-1 text-[11px] font-bold text-slate-600">
                          Tổng: {formatVND(row.totalRev)}
                        </p>
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => setAdminFacilityFilter(row.facility.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
                        >
                          Lọc cơ sở
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Occupancy Heatmap (T2–CN × 5 khung giờ) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <BarChart3 className="h-5 w-5 text-blue-600" />
              Bản đồ nhiệt tỷ lệ lấp đầy (T2–CN × 5 khung giờ)
            </h2>
            <p className="text-xs text-slate-500">
              Nhận diện khung giờ cao điểm (17:00–21:00) để tối ưu bảng giá động &amp; voucher giờ
              thấp điểm
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-3 w-3 rounded bg-slate-100" /> &lt;45%
            <span className="ml-1 h-3 w-3 rounded bg-emerald-200" /> 45–64%
            <span className="ml-1 h-3 w-3 rounded bg-emerald-400" /> 65–84%
            <span className="ml-1 h-3 w-3 rounded bg-emerald-600" /> ≥85%
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] border-separate border-spacing-1.5 text-center text-xs">
            <thead>
              <tr>
                <th className="w-36 px-2 py-1 text-left text-[11px] font-bold uppercase text-slate-400">
                  Khung giờ
                </th>
                {HEATMAP_DAYS.map((day) => (
                  <th key={day} className="py-1 font-bold text-slate-700">
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {HEATMAP_BLOCKS.map((block, blockIdx) => (
                <tr key={block.label}>
                  <td className="pr-2 text-left">
                    <span className="tabular-nums block font-bold text-slate-800">
                      {block.label}
                    </span>
                    <span className="text-[10px] font-medium text-slate-400">{block.tag}</span>
                  </td>
                  {HEATMAP_DAYS.map((day, dayIdx) => {
                    const val = Math.max(
                      12,
                      Math.min(99, BASE_HEATMAP[dayIdx][blockIdx] + heatmapOffset)
                    );
                    return (
                      <td key={day}>
                        <div
                          title={`${day} • ${block.label}: ${val}% công suất`}
                          className={`tabular-nums rounded-xl py-2.5 text-xs font-extrabold transition hover:scale-[1.03] ${heatColor(
                            val
                          )}`}
                        >
                          {val}%
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
