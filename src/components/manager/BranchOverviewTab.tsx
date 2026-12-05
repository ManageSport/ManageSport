import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Coins,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import {
  formatDateVN,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
  SPORT_META,
} from '../../utils/timeAndPrice';

interface BranchOverviewTabProps {
  effectiveFacilityId: 'ALL' | string;
}

export const BranchOverviewTab: React.FC<BranchOverviewTabProps> = ({ effectiveFacilityId }) => {
  const {
    role,
    roleConfig,
    facilities,
    courts,
    bookings,
    revenueReport,
    occupancyReport,
    customerDebts,
    refreshReports,
    isSyncing,
    markRefundProcessed,
    setAdminFacilityFilter,
  } = useSportHub();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [processingRefundId, setProcessingRefundId] = useState<string | null>(null);

  // Sync reports from FastAPI/TiDB whenever branch scope changes
  useEffect(() => {
    if (!roleConfig.canViewReports) return;
    void refreshReports({ facilityId: effectiveFacilityId });
  }, [effectiveFacilityId, roleConfig.canViewReports, refreshReports]);

  const handleRefreshReports = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await refreshReports({ facilityId: effectiveFacilityId });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleApproveRefund = async (bookingId: string) => {
    if (processingRefundId !== null) return;
    setProcessingRefundId(bookingId);
    try {
      await markRefundProcessed(bookingId);
    } finally {
      setProcessingRefundId(null);
    }
  };

  const scopedBookings = useMemo(
    () =>
      effectiveFacilityId === 'ALL'
        ? bookings
        : bookings.filter((b) => b.facilityId === effectiveFacilityId),
    [bookings, effectiveFacilityId]
  );

  // Local fallback metrics + live booking counters
  const localMetrics = useMemo(() => {
    const validBookings = scopedBookings.filter(
      (b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW' && b.status !== 'EXPIRED'
    );
    const courtRevenue = validBookings.reduce((sum, b) => sum + b.totalCourtAmount, 0);
    const posRevenue = validBookings.reduce(
      (sum, b) => sum + (b.serviceSubtotal ?? getBookingPosTotal(b)),
      0
    );
    const depositCollected = scopedBookings.reduce((sum, b) => sum + b.depositPaid, 0);

    const activeRecurringBookings = scopedBookings.filter(
      (b) =>
        b.isRecurring &&
        b.status !== 'CANCELLED' &&
        b.status !== 'NO_SHOW' &&
        b.status !== 'COMPLETED'
    );
    const recurringReceivable = activeRecurringBookings.reduce((sum, b) => {
      const total =
        b.grandTotal ?? b.totalCourtAmount + (b.serviceSubtotal ?? getBookingPosTotal(b));
      return sum + (b.remainingAmount ?? Math.max(0, total - b.depositPaid));
    }, 0);

    const pendingRefunds = scopedBookings.filter((b) => b.refundStatus === 'PENDING_REFUND');
    const pendingRefundTotal = pendingRefunds.reduce((s, b) => s + b.refundAmount, 0);
    const liveCount = scopedBookings.filter((b) => b.status === 'CHECKED_IN').length;
    const completedCount = scopedBookings.filter((b) => b.status === 'COMPLETED').length;

    return {
      courtRevenue,
      posRevenue,
      depositCollected,
      activeRecurringCount: activeRecurringBookings.length,
      recurringReceivable,
      pendingRefunds,
      pendingRefundTotal,
      liveCount,
      completedCount,
    };
  }, [scopedBookings]);

  // Real backend TiDB KPIs (with fallback to local calculations if report hasn't loaded yet)
  const courtRevenue = revenueReport?.summary.court_revenue ?? localMetrics.courtRevenue;
  const posRevenue = revenueReport?.summary.pos_revenue ?? localMetrics.posRevenue;
  const discountAmount = revenueReport?.summary.discount_amount ?? 0;
  const netRevenue =
    revenueReport?.summary.net_revenue ?? Math.max(0, courtRevenue + posRevenue - discountAmount);
  const grossRevenue = courtRevenue + posRevenue;
  const depositsCollected =
    revenueReport?.summary.deposits_collected ?? localMetrics.depositCollected;
  const refundsTotal = revenueReport?.summary.refunds ?? 0;
  const completedCount = revenueReport?.summary.completed_count ?? localMetrics.completedCount;
  const totalBookingCount = revenueReport?.summary.booking_count ?? scopedBookings.length;

  const occupancyRate = occupancyReport?.summary.occupancy_rate ?? 0;
  const peakOccupancyRate = occupancyReport?.summary.peak_occupancy_rate ?? 0;
  const offPeakOccupancyRate = occupancyReport?.summary.off_peak_occupancy_rate ?? 0;
  const bookedHours = occupancyReport
    ? (occupancyReport.summary.booked_minutes / 60).toFixed(1)
    : '0.0';
  const availableHours = occupancyReport
    ? (occupancyReport.summary.available_minutes / 60).toFixed(0)
    : '0';

  const totalDebt = customerDebts?.total_debt ?? localMetrics.recurringReceivable;
  const debtCustomerCount = customerDebts?.customer_count ?? localMetrics.activeRecurringCount;
  const debtCustomers = customerDebts?.customers ?? [];

  const facilityComparison = useMemo(() => {
    if (role !== 'SUPER_ADMIN' || effectiveFacilityId !== 'ALL') return [];
    return facilities.map((fac) => {
      const facCourts = courts.filter((c) => c.facilityId === fac.id);
      const facBookings = bookings.filter((b) => b.facilityId === fac.id);
      const valid = facBookings.filter(
        (b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW' && b.status !== 'EXPIRED'
      );
      const courtRev = valid.reduce((s, b) => s + b.totalCourtAmount, 0);
      const posRev = valid.reduce((s, b) => s + (b.serviceSubtotal ?? getBookingPosTotal(b)), 0);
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
    grossRevenue > 0 ? Math.round((courtRevenue / grossRevenue) * 100) : 100;

  const heatColor = (val: number) => {
    if (val >= 75) return 'bg-emerald-600 text-white';
    if (val >= 50) return 'bg-emerald-400 text-emerald-950';
    if (val >= 25) return 'bg-emerald-200 text-emerald-900';
    if (val > 0) return 'bg-blue-100 text-blue-900';
    return 'bg-slate-100 text-slate-500';
  };

  const periodLabel = revenueReport
    ? `${formatDateVN(revenueReport.period.date_from)} – ${formatDateVN(revenueReport.period.date_to)}`
    : 'Đang đồng bộ kỳ báo cáo...';

  return (
    <div className="space-y-5">
      {/* Live Report Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Dữ liệu trực tiếp TiDB Cloud
          </span>
          <span className="font-semibold text-slate-600">Kỳ báo cáo: {periodLabel}</span>
          {revenueReport && (
            <span className="tabular-nums text-slate-400">
              • {totalBookingCount} đơn hợp lệ ({completedCount} hoàn tất)
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={isRefreshing || isSyncing}
          onClick={() => void handleRefreshReports()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing || isSyncing ? 'animate-spin' : ''}`} />
          {isRefreshing ? 'Đang cập nhật...' : 'Cập nhật báo cáo'}
        </button>
      </div>

      {/* Bento KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Real Revenue split Court vs POS + Deposits + Refunds */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Doanh thu thuần (Tiền sân + POS)
              </p>
              <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-slate-900">
                {formatVND(netRevenue)}
              </p>
              {discountAmount > 0 && (
                <p className="tabular-nums mt-0.5 text-[11px] font-medium text-slate-500">
                  Tổng gộp: {formatVND(grossRevenue)} • Giảm giá voucher: -{formatVND(discountAmount)}
                </p>
              )}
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
                  {formatVND(courtRevenue)}
                </strong>{' '}
                ({courtRevenuePct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                Dịch vụ POS:{' '}
                <strong className="tabular-nums text-slate-900">
                  {formatVND(posRevenue)}
                </strong>{' '}
                ({100 - courtRevenuePct}%)
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                Tiền cọc đã thu:{' '}
                <strong className="tabular-nums">{formatVND(depositsCollected)}</strong>
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">
                Đã hoàn tiền:{' '}
                <strong className="tabular-nums">{formatVND(refundsTotal)}</strong>
              </span>
              {revenueReport && revenueReport.by_provider.length > 0 && (
                <>
                  {revenueReport.by_provider.map((prov) => (
                    <span
                      key={prov.provider}
                      className="tabular-nums inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-semibold text-slate-700"
                    >
                      {prov.provider}: {formatVND(prov.net)} ({prov.transaction_count} GD)
                    </span>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>

        {/* KPI 2: Real Occupancy Rate */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Tỷ lệ lấp đầy sân
              </p>
              <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-blue-600">
                {occupancyRate.toFixed(1)}%
              </p>
              <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                {bookedHours}g / {availableHours}g khả dụng
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 space-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>Giờ vàng (17–21h):</span>
              <strong className="tabular-nums text-amber-700">
                {peakOccupancyRate.toFixed(1)}%
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span>Giờ thường:</span>
              <strong className="tabular-nums text-slate-800">
                {offPeakOccupancyRate.toFixed(1)}%
              </strong>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Đang chơi Live:</span>
              <strong className="tabular-nums text-emerald-700">{localMetrics.liveCount} sân</strong>
            </div>
          </div>
        </div>

        {/* KPI 3: Real Customer & Recurring Debts */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Công nợ khách &amp; lịch cố định
              </p>
              <p className="tabular-nums mt-1.5 text-2xl font-extrabold text-amber-700">
                {formatVND(totalDebt)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <CalendarClock className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
            <span>
              Khách chưa tất toán:{' '}
              <strong className="tabular-nums text-slate-900">{debtCustomerCount}</strong>
            </span>
            <span className="font-semibold text-amber-700">Cần thu hồi</span>
          </div>
        </div>
      </div>

      {/* Pending Refund Alert Banner & Processing List */}
      <div
        className={`rounded-2xl border p-5 shadow-xs ${
          localMetrics.pendingRefunds.length > 0
            ? 'border-rose-200 bg-rose-50/50'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                localMetrics.pendingRefunds.length > 0
                  ? 'bg-rose-100 text-rose-600'
                  : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              {localMetrics.pendingRefunds.length > 0 ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Cảnh báo đơn chờ hoàn tiền cọc ({localMetrics.pendingRefunds.length} đơn)
              </h2>
              <p className="text-xs text-slate-600">
                {localMetrics.pendingRefunds.length > 0 ? (
                  <>
                    Tổng số tiền cần hoàn trả:{' '}
                    <strong className="tabular-nums text-rose-700">
                      {formatVND(localMetrics.pendingRefundTotal)}
                    </strong>
                  </>
                ) : (
                  'Không có yêu cầu hoàn tiền cọc nào đang tồn đọng trong phạm vi hiện tại.'
                )}
              </p>
            </div>
          </div>
        </div>

        {localMetrics.pendingRefunds.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {localMetrics.pendingRefunds.map((rb) => {
              const court = courts.find((c) => c.id === rb.courtId);
              const fac = facilities.find((f) => f.id === rb.facilityId);
              const isProcessingThis = processingRefundId === rb.id;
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
                      {court?.name ?? rb.courtName} • {formatDateVN(rb.date)} (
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
                      disabled={processingRefundId !== null}
                      onClick={() => void handleApproveRefund(rb.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isProcessingThis ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Đang hoàn tiền...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Duyệt &amp; Đã hoàn tiền
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Real Customer & Recurring Debt List (GET /reports/customers/debts) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <Users className="h-5 w-5 text-amber-600" />
              Danh sách công nợ khách hàng &amp; lịch cố định ({debtCustomers.length})
            </h2>
            <p className="text-xs text-slate-500">
              Theo dõi các khoản chưa tất toán từ đơn đặt sân thường và nhóm lịch định kỳ
            </p>
          </div>
          <span className="tabular-nums rounded-lg bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-800">
            Tổng công nợ: {formatVND(totalDebt)}
          </span>
        </div>

        {debtCustomers.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
            Không có khách hàng nào đang dư nợ trong phạm vi hiện tại.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3">Khách hàng</th>
                  <th className="px-3 py-2.5 text-right">Số đơn nợ</th>
                  <th className="px-3 py-2.5 text-right">Nợ lịch cố định</th>
                  <th className="px-3 py-2.5 text-right">Tổng công nợ</th>
                  <th className="py-2.5 pl-3">Đơn chưa tất toán</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debtCustomers.map((item, idx) => (
                  <tr
                    key={item.customer_id != null ? `cust-${item.customer_id}` : `walkin-${idx}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900">{item.customer_name}</span>
                        {item.membership_tier && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            {item.membership_tier}
                          </span>
                        )}
                      </div>
                      {item.phone && (
                        <p className="tabular-nums text-[11px] text-slate-500">{item.phone}</p>
                      )}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right font-bold text-slate-800">
                      {item.booking_count}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right font-semibold text-blue-700">
                      {formatVND(item.recurring_debt)}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right font-extrabold text-amber-700">
                      {formatVND(item.total_debt)}
                    </td>
                    <td className="py-3 pl-3">
                      <div className="flex flex-wrap gap-1">
                        {item.bookings.slice(0, 4).map((b) => (
                          <span
                            key={b.booking_id}
                            className="tabular-nums inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                          >
                            {b.booking_code}
                            {b.recurring_group_id && (
                              <span className="rounded bg-blue-100 px-1 text-[9px] font-bold text-blue-700">
                                ĐK
                              </span>
                            )}
                            <span className="text-amber-700">
                              ({formatVND(b.remaining_amount)})
                            </span>
                          </span>
                        ))}
                        {item.bookings.length > 4 && (
                          <span className="text-[11px] font-semibold text-slate-400">
                            +{item.bookings.length - 4} đơn khác
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
                  const widthPct = Math.max(
                    6,
                    Math.round((row.totalRev / maxFacilityRevenue) * 100)
                  );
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

      {/* Real Occupancy Breakdown: Hourly & Per-Court (GET /reports/occupancy) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Hourly Occupancy Grid */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Clock className="h-5 w-5 text-blue-600" />
                Lấp đầy theo khung giờ (Thật từ TiDB)
              </h2>
              <p className="text-xs text-slate-500">
                Công suất thực tế theo từng giờ mở cửa • Giờ vàng 17:00–21:00
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
              <span className="h-2.5 w-2.5 rounded bg-slate-100" /> 0%
              <span className="ml-1 h-2.5 w-2.5 rounded bg-blue-100" /> 1–24%
              <span className="ml-1 h-2.5 w-2.5 rounded bg-emerald-200" /> 25–49%
              <span className="ml-1 h-2.5 w-2.5 rounded bg-emerald-400" /> 50–74%
              <span className="ml-1 h-2.5 w-2.5 rounded bg-emerald-600" /> ≥75%
            </div>
          </div>

          {!occupancyReport || occupancyReport.by_hour.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
              Chưa có dữ liệu công suất theo khung giờ cho kỳ báo cáo này.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {occupancyReport.by_hour.map((h) => {
                const isPeakHour = h.hour >= '17:00' && h.hour < '21:00';
                return (
                  <div
                    key={h.hour}
                    title={`${h.hour}: ${h.occupancy_rate.toFixed(1)}% (${h.booked_minutes}/${h.available_minutes} phút)`}
                    className={`rounded-xl p-2.5 text-center transition hover:scale-[1.02] ${heatColor(
                      h.occupancy_rate
                    )} ${isPeakHour ? 'ring-1 ring-amber-400/80' : ''}`}
                  >
                    <p className="tabular-nums text-[11px] font-bold opacity-85">{h.hour}</p>
                    <p className="tabular-nums mt-0.5 text-sm font-extrabold">
                      {h.occupancy_rate.toFixed(0)}%
                    </p>
                    <p className="tabular-nums text-[10px] opacity-75">
                      {h.booked_minutes}p
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Per-Court Occupancy Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <BarChart3 className="h-5 w-5 text-emerald-600" />
              Hiệu suất lấp đầy theo từng sân
            </h2>
            <p className="text-xs text-slate-500">
              So sánh tỷ lệ đặt sân giờ vàng và giờ thường trên từng sân hoạt động
            </p>
          </div>

          {!occupancyReport || occupancyReport.courts.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
              Chưa có dữ liệu lấp đầy theo sân cho phạm vi hiện tại.
            </p>
          ) : (
            <div className="mt-4 max-h-80 overflow-y-auto pr-1">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-2 pr-2">Sân</th>
                    <th className="px-2 py-2 text-right">Tổng (%)</th>
                    <th className="px-2 py-2 text-right">Giờ vàng</th>
                    <th className="px-2 py-2 text-right">Giờ thường</th>
                    <th className="py-2 pl-2 text-right">Giờ đặt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {occupancyReport.courts.map((row) => {
                    const sm = SPORT_META[row.sport_type];
                    return (
                      <tr key={row.court_id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-2">
                          <p className="font-bold text-slate-900">{row.court_name}</p>
                          {sm && (
                            <span
                              className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${sm.badgeBg} ${sm.badgeText}`}
                            >
                              {sm.label}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-blue-600"
                                style={{ width: `${Math.min(100, row.occupancy_rate)}%` }}
                              />
                            </div>
                            <span className="tabular-nums font-extrabold text-slate-900">
                              {row.occupancy_rate.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="tabular-nums px-2 py-2.5 text-right font-bold text-amber-700">
                          {row.peak.occupancy_rate.toFixed(1)}%
                        </td>
                        <td className="tabular-nums px-2 py-2.5 text-right font-semibold text-slate-600">
                          {row.off_peak.occupancy_rate.toFixed(1)}%
                        </td>
                        <td className="tabular-nums py-2.5 pl-2 text-right font-semibold text-slate-700">
                          {(row.booked_minutes / 60).toFixed(1)}g
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
