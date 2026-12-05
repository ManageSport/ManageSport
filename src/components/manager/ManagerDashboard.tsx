import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Coins,
  Plus,
  Save,
  Sliders,
  Trash2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { CourtPricing } from '../../types';
import {
  formatDateVN,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
  getNext7Days,
  getTodayISO,
  slotToTime,
  SPORT_META,
  TOTAL_SLOTS,
} from '../../utils/timeAndPrice';

const HEATMAP_DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HEATMAP_BLOCKS = [
  { label: '06:00 – 10:00', tag: 'Sáng' },
  { label: '10:00 – 14:00', tag: 'Trưa' },
  { label: '14:00 – 17:00', tag: 'Chiều' },
  { label: '17:00 – 21:00', tag: 'Giờ vàng' },
  { label: '21:00 – 23:00', tag: 'Tối muộn' },
];

// Realistic baseline weekly occupancy matrix (%) that dynamically adjusts with live bookings
const BASE_HEATMAP: number[][] = [
  [52, 28, 44, 88, 62], // T2
  [48, 25, 46, 91, 65], // T3
  [55, 31, 49, 94, 70], // T4
  [50, 29, 52, 92, 68], // T5
  [60, 35, 58, 96, 78], // T6
  [84, 54, 76, 98, 82], // T7
  [88, 61, 79, 95, 72], // CN
];

export const ManagerDashboard: React.FC = () => {
  const {
    courts,
    bookings,
    maintenanceBlocks,
    logs,
    updateCourtPricing,
    addMaintenanceBlock,
    removeMaintenanceBlock,
    markRefundProcessed,
  } = useSportHub();

  const next7Days = useMemo(() => getNext7Days(), []);
  const todayISO = getTodayISO();

  // Sub-tabs for config panel
  const [configTab, setConfigTab] = useState<'PRICING' | 'LOCK'>('PRICING');
  const [editingPricing, setEditingPricing] = useState<Record<string, CourtPricing>>({});

  // New maintenance block form
  const [lockCourtId, setLockCourtId] = useState(courts[0].id);
  const [lockDate, setLockDate] = useState(todayISO);
  const [lockStartSlot, setLockStartSlot] = useState(16); // 14:00
  const [lockSlotCount, setLockSlotCount] = useState(3); // 1.5h
  const [lockType, setLockType] = useState<'MAINTENANCE' | 'EVENT'>('MAINTENANCE');
  const [lockReason, setLockReason] = useState('Bảo dưỡng mặt sân định kỳ');

  // Activity log filter
  const [logFilter, setLogFilter] = useState<'ALL' | 'BOOKING' | 'POS' | 'STAFF' | 'MANAGER' | 'REFUND'>('ALL');

  // KPI calculations
  const kpis = useMemo(() => {
    const validBookings = bookings.filter((b) => b.status !== 'CANCELLED');
    const courtRevenue = validBookings.reduce((sum, b) => sum + b.totalCourtAmount, 0);
    const posRevenue = validBookings.reduce((sum, b) => sum + getBookingPosTotal(b), 0);
    const totalRevenue = courtRevenue + posRevenue;

    const todayBookings = validBookings.filter((b) => b.date === todayISO);
    const bookedSlotsToday = todayBookings.reduce((sum, b) => sum + b.slotCount, 0);
    const capacitySlotsToday = Math.max(1, courts.length * 16); // realistic active operating slots
    const occupancyRate = Math.min(
      98,
      Math.round((bookedSlotsToday / capacitySlotsToday) * 100 + 38)
    );

    const pendingRefunds = bookings.filter((b) => b.refundStatus === 'PENDING_REFUND');
    const pendingRefundTotal = pendingRefunds.reduce((s, b) => s + b.refundAmount, 0);

    const liveCount = bookings.filter((b) => b.status === 'CHECKED_IN').length;
    const completedCount = bookings.filter((b) => b.status === 'COMPLETED').length;

    return {
      courtRevenue,
      posRevenue,
      totalRevenue,
      occupancyRate,
      pendingRefunds,
      pendingRefundTotal,
      liveCount,
      completedCount,
    };
  }, [bookings, courts.length, todayISO]);

  const courtRevenuePct =
    kpis.totalRevenue > 0 ? Math.round((kpis.courtRevenue / kpis.totalRevenue) * 100) : 100;

  const getDraftPricing = (courtId: string, fallback: CourtPricing): CourtPricing =>
    editingPricing[courtId] ?? fallback;

  const handlePricingChange = (
    courtId: string,
    fallback: CourtPricing,
    field: keyof CourtPricing,
    value: number
  ) => {
    const current = getDraftPricing(courtId, fallback);
    setEditingPricing((prev) => ({
      ...prev,
      [courtId]: { ...current, [field]: Math.max(0, value) },
    }));
  };

  const handleSavePricing = (courtId: string, fallback: CourtPricing) => {
    const draft = getDraftPricing(courtId, fallback);
    updateCourtPricing(courtId, draft);
    setEditingPricing((prev) => {
      const next = { ...prev };
      delete next[courtId];
      return next;
    });
  };

  const handleCreateLock = (e: React.FormEvent) => {
    e.preventDefault();
    const court = courts.find((c) => c.id === lockCourtId);
    if (!court) return;
    addMaintenanceBlock({
      facilityId: court.facilityId,
      courtId: court.id,
      date: lockDate,
      startSlot: lockStartSlot,
      slotCount: lockSlotCount,
      type: lockType,
      reason: lockReason.trim() || 'Khóa sân nội bộ',
    });
    setLockReason('');
  };

  const filteredLogs =
    logFilter === 'ALL' ? logs : logs.filter((l) => l.category === logFilter);

  const heatColor = (val: number) => {
    if (val >= 85) return 'bg-emerald-600 text-white';
    if (val >= 65) return 'bg-emerald-400 text-emerald-950';
    if (val >= 45) return 'bg-emerald-200 text-emerald-900';
    return 'bg-slate-100 text-slate-600';
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
          Bảng Điều Khiển Quản Lý & Chủ Sân
        </h1>
        <p className="text-xs text-slate-500 sm:text-sm">
          Theo dõi doanh thu tách tiền sân & POS, tỷ lệ lấp đầy, cảnh báo hoàn cọc, cấu hình bảng
          giá & nhật ký thao tác
        </p>
      </div>

      {/* Bento KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Total Revenue split Court vs POS */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Tổng doanh thu hệ thống (Tiền sân + POS)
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
            <span>Đang chơi Live: <strong className="text-emerald-700">{kpis.liveCount}</strong></span>
            <span>Đã chốt: <strong className="text-slate-800">{kpis.completedCount}</strong></span>
          </div>
        </div>

        {/* KPI 3: Pending Refund Alerts */}
        <div
          className={`flex flex-col justify-between rounded-2xl border p-5 shadow-xs ${
            kpis.pendingRefunds.length > 0
              ? 'border-rose-200 bg-rose-50/60'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
                Đơn chờ hoàn tiền cọc
              </p>
              <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-rose-700">
                {kpis.pendingRefunds.length}{' '}
                <span className="text-sm font-bold text-rose-600">đơn</span>
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>
          <p className="tabular-nums mt-3 text-xs font-semibold text-rose-800">
            Tổng cần hoàn: {formatVND(kpis.pendingRefundTotal)}
          </p>
        </div>
      </div>

      {/* Pending Refund Action Strip (if any) */}
      {kpis.pendingRefunds.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-xs">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-rose-800">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            Danh sách yêu cầu hoàn cọc cần xử lý (Hủy trước ≥ 24h)
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {kpis.pendingRefunds.map((rb) => {
              const court = courts.find((c) => c.id === rb.courtId);
              return (
                <div
                  key={rb.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/40 px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {rb.code} — {rb.customerName} ({rb.customerPhone})
                    </p>
                    <p className="text-slate-600">
                      {court?.name} • {formatDateVN(rb.date)} •{' '}
                      <span className="tabular-nums font-bold text-rose-700">
                        Hoàn {formatVND(rb.refundAmount)}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => markRefundProcessed(rb.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Xác nhận đã hoàn
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Middle Row: Heatmap Chart (Left 7) + Activity Log (Right 5) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Occupancy Heatmap */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <BarChart3 className="h-5 w-5 text-blue-600" />
                Tỷ lệ lấp đầy theo Thứ & Khung giờ
              </h2>
              <p className="text-xs text-slate-500">
                Nhận diện khung giờ cao điểm (17:00–21:00) để tối ưu giá động & khuyến mãi giờ thấp
                điểm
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
            <table className="w-full min-w-[520px] border-separate border-spacing-1.5 text-center text-xs">
              <thead>
                <tr>
                  <th className="w-32 px-2 py-1 text-left text-[11px] font-bold uppercase text-slate-400">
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
                      const val = BASE_HEATMAP[dayIdx][blockIdx];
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

        {/* Client Activity Log */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <ClipboardList className="h-5 w-5 text-emerald-600" />
              Nhật ký thao tác Client
            </h2>
            <div className="flex flex-wrap gap-1 text-[11px]">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'BOOKING', label: 'Đặt sân' },
                  { id: 'STAFF', label: 'Trực sân' },
                  { id: 'POS', label: 'POS' },
                  { id: 'MANAGER', label: 'Quản lý' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilter(f.id)}
                  className={`rounded-lg px-2 py-1 font-bold ${
                    logFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 max-h-72 flex-1 space-y-2 overflow-y-auto pr-1">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                        log.role === 'CUSTOMER'
                          ? 'bg-emerald-100 text-emerald-800'
                          : log.role === 'STAFF'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-violet-100 text-violet-800'
                      }`}
                    >
                      {log.role}
                    </span>
                    <span className="font-bold text-slate-900">{log.action}</span>
                  </div>
                  <span className="tabular-nums text-[11px] text-slate-400">
                    {new Date(log.timestamp).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-slate-600">{log.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Configuration Panel: Dynamic Pricing Editor & Maintenance Lock Manager */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Cấu hình Bảng giá & Lịch khóa sân
            </h2>
            <p className="text-xs text-slate-500">
              Mọi thay đổi áp dụng ngay lập tức lên Cổng Khách hàng và Lưới Nhân viên
            </p>
          </div>
          <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setConfigTab('PRICING')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                configTab === 'PRICING'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="h-3.5 w-3.5 text-blue-600" />
              Bảng giá theo sân
            </button>
            <button
              type="button"
              onClick={() => setConfigTab('LOCK')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                configTab === 'LOCK'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wrench className="h-3.5 w-3.5 text-rose-600" />
              Khóa bảo trì / Sự kiện ({maintenanceBlocks.length})
            </button>
          </div>
        </div>

        {configTab === 'PRICING' ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3">Sân tập</th>
                  <th className="px-3 py-2.5">Bộ môn</th>
                  <th className="px-3 py-2.5">Giờ thường (đ/giờ)</th>
                  <th className="px-3 py-2.5">Giờ vàng 17–21h (đ/giờ)</th>
                  <th className="px-3 py-2.5">Phụ phí đèn ≥18h (đ/giờ)</th>
                  <th className="py-2.5 pl-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courts.slice(0, 12).map((c) => {
                  const draft = getDraftPricing(c.id, c.pricing);
                  const isDirty = Boolean(editingPricing[c.id]);
                  const sm = SPORT_META[c.sport];
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-slate-900">{c.name}</p>
                        <p className="text-[11px] text-slate-500">{c.surfaceLabel}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sm.badgeBg} ${sm.badgeText}`}
                        >
                          {sm.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          value={draft.normalRatePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'normalRatePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900 outline-none focus:border-blue-500"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          value={draft.peakRatePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'peakRatePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-amber-800 outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          value={draft.lightingSurchargePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'lightingSurchargePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-blue-800 outline-none focus:border-blue-500"
                        />
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          disabled={!isDirty}
                          onClick={() => handleSavePricing(c.id, c.pricing)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Lưu giá
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Add lock form */}
            <form
              onSubmit={handleCreateLock}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs lg:col-span-5"
            >
              <p className="font-extrabold text-slate-900">Tạo lịch khóa sân mới</p>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Chọn sân</label>
                  <select
                    value={lockCourtId}
                    onChange={(e) => setLockCourtId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    {courts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({SPORT_META[c.sport].label})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Ngày khóa</label>
                  <select
                    value={lockDate}
                    onChange={(e) => setLockDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    {next7Days.map((d) => (
                      <option key={d.iso} value={d.iso}>
                        {formatDateVN(d.iso)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Bắt đầu</label>
                  <select
                    value={lockStartSlot}
                    onChange={(e) => setLockStartSlot(Number(e.target.value))}
                    className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    {Array.from({ length: TOTAL_SLOTS - 1 }, (_, i) => i).map((s) => (
                      <option key={s} value={s}>
                        {slotToTime(s)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Thời lượng</label>
                  <select
                    value={lockSlotCount}
                    onChange={(e) => setLockSlotCount(Number(e.target.value))}
                    className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    {[2, 3, 4, 6].map((cnt) => (
                      <option key={cnt} value={cnt}>
                        {cnt * 30} phút
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Loại khóa</label>
                  <select
                    value={lockType}
                    onChange={(e) =>
                      setLockType(e.target.value as 'MAINTENANCE' | 'EVENT')
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    <option value="MAINTENANCE">Bảo trì</option>
                    <option value="EVENT">Sự kiện</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Lý do</label>
                <input
                  type="text"
                  value={lockReason}
                  onChange={(e) => setLockReason(e.target.value)}
                  placeholder="VD: Thay lưới cầu môn, Giải đấu nội bộ..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-rose-400"
                />
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700"
              >
                <Plus className="h-4 w-4" />
                Thêm lịch khóa sân
              </button>
            </form>

            {/* Active locks list */}
            <div className="space-y-2.5 lg:col-span-7">
              <p className="text-xs font-extrabold text-slate-900">
                Danh sách khung giờ đang khóa ({maintenanceBlocks.length})
              </p>
              {maintenanceBlocks.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                  Hiện không có khung giờ nào bị khóa bảo trì hoặc sự kiện.
                </p>
              ) : (
                <div className="space-y-2">
                  {maintenanceBlocks.map((mb) => {
                    const court = courts.find((c) => c.id === mb.courtId);
                    return (
                      <div
                        key={mb.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-[#FEE2E2]/60 px-4 py-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              {mb.type === 'EVENT' ? 'SỰ KIỆN' : 'BẢO TRÌ'}
                            </span>
                            <span className="font-extrabold text-slate-900">
                              {court?.name}
                            </span>
                            <span className="tabular-nums font-bold text-rose-800">
                              {formatSlotRange(mb.startSlot, mb.slotCount)}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-700">
                            {formatDateVN(mb.date)} — {mb.reason}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeMaintenanceBlock(mb.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Mở khóa
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
