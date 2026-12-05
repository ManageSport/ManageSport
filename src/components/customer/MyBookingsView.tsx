import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { Booking } from '../../types';
import {
  formatDateVN,
  formatDuration,
  formatSlotRange,
  formatVND,
  getNext7Days,
  getRefundPolicyEvaluation,
  slotToTime,
  SPORT_META,
  TOTAL_SLOTS,
} from '../../utils/timeAndPrice';

interface MyBookingsViewProps {
  onOpenAuthModal?: (reason?: string) => void;
}

export const MyBookingsView: React.FC<MyBookingsViewProps> = ({ onOpenAuthModal }) => {
  const { role, systemPolicy, bookings, courts, facilities, cancelBooking, rescheduleBooking } =
    useSportHub();

  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [resDate, setResDate] = useState('');
  const [resCourtId, setResCourtId] = useState('');
  const [resStartSlot, setResStartSlot] = useState(24);
  const [resError, setResError] = useState<string | null>(null);
  const [isRescheduling, setIsRescheduling] = useState(false);

  const next7Days = useMemo(() => getNext7Days(), []);

  const myBookings = useMemo(
    () =>
      bookings
        .filter((b) => b.isMine)
        .sort((a, b) => b.createdAt - a.createdAt),
    [bookings]
  );

  const openCancel = (b: Booking) => {
    setCancelTarget(b);
    setCancelError(null);
    setIsCancelling(false);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || isCancelling) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      const res = await cancelBooking(cancelTarget.id);
      if (!res.ok) {
        setCancelError(res.error ?? 'Không thể hủy đơn đặt sân.');
      } else {
        setCancelTarget(null);
      }
    } finally {
      setIsCancelling(false);
    }
  };

  const openReschedule = (b: Booking) => {
    setRescheduleTarget(b);
    setResDate(b.date);
    setResCourtId(b.courtId);
    setResStartSlot(b.startSlot);
    setResError(null);
    setIsRescheduling(false);
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || isRescheduling) return;
    setIsRescheduling(true);
    setResError(null);
    try {
      const res = await rescheduleBooking(
        rescheduleTarget.id,
        resCourtId,
        resDate,
        resStartSlot,
        rescheduleTarget.slotCount
      );
      if (!res.ok) {
        setResError(res.error ?? 'Không thể đổi lịch.');
      } else {
        setRescheduleTarget(null);
      }
    } finally {
      setIsRescheduling(false);
    }
  };

  const statusBadge = (b: Booking) => {
    switch (b.status) {
      case 'HOLDING':
        return (
          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
            Đang giữ chỗ {systemPolicy.holdMinutes}p
          </span>
        );
      case 'CONFIRMED':
        return (
          <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-700">
            Đã xác nhận
          </span>
        );
      case 'CHECKED_IN':
        return (
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">
            Đang chơi (Live)
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
            Đã hoàn thành
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700">
            Đã hủy
          </span>
        );
      case 'NO_SHOW':
        return (
          <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700">
            Vắng mặt (No-show)
          </span>
        );
      case 'EXPIRED':
        return (
          <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600">
            Hết hạn giữ chỗ
          </span>
        );
    }
  };

  const cancelEval = cancelTarget ? getRefundPolicyEvaluation(cancelTarget) : null;
  const rescheduleCourtOptions = rescheduleTarget
    ? courts.filter((c) => {
        const orig = courts.find((x) => x.id === rescheduleTarget.courtId);
        return orig ? c.sport === orig.sport && c.facilityId === orig.facilityId : true;
      })
    : [];

  if (role === 'GUEST') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-lg font-extrabold text-slate-900">
          Đăng nhập để xem & quản lý đơn của bạn
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
          Khách chưa đăng nhập chỉ có thể xem lưới lịch trống và ước tính chi phí. Đăng nhập tài
          khoản Khách hàng để theo dõi đơn đã đặt, đổi lịch miễn phí hoặc yêu cầu hoàn cọc.
        </p>
        <button
          type="button"
          onClick={() =>
            onOpenAuthModal?.('Đăng nhập tài khoản khách hàng để xem & quản lý đơn đặt sân')
          }
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
        >
          <LogIn className="h-4 w-4" />
          Đăng nhập / Đăng ký ngay
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Refund Policy Banner */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50/70 p-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div className="text-xs">
            <p className="font-bold text-emerald-900">
              Hủy trước ≥ {systemPolicy.freeRefundHours} giờ
            </p>
            <p className="mt-0.5 text-emerald-700">Hoàn 100% tiền cọc về tài khoản</p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 rounded-xl bg-blue-50/70 p-3">
          <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
          <div className="text-xs">
            <p className="font-bold text-blue-900">
              Trước {systemPolicy.rescheduleMinHours} – {systemPolicy.freeRefundHours} giờ
            </p>
            <p className="mt-0.5 text-blue-700">
              Hỗ trợ đổi lịch miễn phí tối đa {systemPolicy.maxReschedules} lần
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 rounded-xl bg-rose-50/70 p-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="text-xs">
            <p className="font-bold text-rose-900">
              Hủy sát giờ &lt; {systemPolicy.rescheduleMinHours} giờ
            </p>
            <p className="mt-0.5 text-rose-700">Không hoàn tiền cọc đã thanh toán</p>
          </div>
        </div>
      </div>

      {/* Booking Cards */}
      {myBookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
          <p className="text-sm font-semibold text-slate-700">Bạn chưa có đơn đặt sân nào</p>
          <p className="mt-1 text-xs text-slate-500">
            Hãy chọn khung giờ trên lưới lịch trống để đặt sân ngay.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {myBookings.map((b) => {
            const court = courts.find((c) => c.id === b.courtId);
            const fac = facilities.find((f) => f.id === b.facilityId);
            const sportMeta = court ? SPORT_META[court.sport] : null;
            const canModify = b.status === 'CONFIRMED';

            return (
              <div
                key={b.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-800">
                        {b.code}
                      </span>
                      {sportMeta && (
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sportMeta.badgeBg} ${sportMeta.badgeText}`}
                        >
                          {sportMeta.label}
                        </span>
                      )}
                      {b.isRecurring && (
                        <span className="rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                          Định kỳ
                        </span>
                      )}
                    </div>
                    {statusBadge(b)}
                  </div>

                  <div className="mt-3.5 flex items-start justify-between gap-3">
                    <div>
                      <h4 className="text-base font-bold text-slate-900">
                        {court?.name ?? b.courtId}
                      </h4>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        {fac?.name}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums text-base font-extrabold text-slate-900">
                        {formatVND(b.totalCourtAmount)}
                      </p>
                      <p className="tabular-nums text-xs font-medium text-emerald-700">
                        Đã cọc: {formatVND(b.depositPaid)} ({b.depositPercent}%)
                      </p>
                    </div>
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CalendarClock className="h-4 w-4 text-blue-600" />
                      {formatDateVN(b.date)}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="tabular-nums font-bold text-slate-900">
                      {formatSlotRange(b.startSlot, b.slotCount)} ({formatDuration(b.slotCount)})
                    </span>
                    {b.rescheduleCount > 0 && (
                      <span className="ml-auto rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                        Đã đổi lịch {b.rescheduleCount} lần
                      </span>
                    )}
                  </div>

                  {b.status === 'CANCELLED' && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      Trạng thái cọc:{' '}
                      <strong className="text-slate-900">
                        {b.refundStatus === 'PENDING_REFUND' &&
                          `Chờ hoàn ${formatVND(b.refundAmount)} (≥ 24h)`}
                        {b.refundStatus === 'REFUNDED' &&
                          `Đã hoàn ${formatVND(b.refundAmount)}`}
                        {b.refundStatus === 'RESCHEDULE_CREDIT' &&
                          'Hủy trong khung 6–24h (không hoàn tiền mặt)'}
                        {b.refundStatus === 'FORFEITED' && 'Mất cọc do hủy sát giờ (< 6h)'}
                      </strong>
                    </div>
                  )}
                </div>

                {canModify && (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3.5">
                    <button
                      type="button"
                      onClick={() => openReschedule(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Đổi lịch
                    </button>
                    <button
                      type="button"
                      onClick={() => openCancel(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Hủy đơn
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Cancel Modal */}
      {cancelTarget && cancelEval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Xác nhận hủy đơn {cancelTarget.code}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDateVN(cancelTarget.date)} •{' '}
                  {formatSlotRange(cancelTarget.startSlot, cancelTarget.slotCount)}
                </p>
              </div>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              className={`mt-4 rounded-xl border p-3.5 text-xs leading-relaxed ${
                cancelEval.tier === 'FULL_REFUND'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : cancelEval.tier === 'RESCHEDULE_ONLY'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <p className="font-bold">{cancelEval.label}</p>
              <p className="mt-1">{cancelEval.description}</p>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Quy tắc hoàn cọc áp dụng:</p>
              <p>• ≥ 24 giờ trước giờ chơi: Hoàn 100% tiền cọc.</p>
              <p>• 6 – 24 giờ trước giờ chơi: Đổi lịch miễn phí 1 lần (hủy không hoàn tiền).</p>
              <p>• &lt; 6 giờ trước giờ chơi: Mất 100% tiền cọc.</p>
            </div>

            {cancelError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{cancelError}</span>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Giữ lại đơn
              </button>
              {cancelEval.tier === 'RESCHEDULE_ONLY' && (
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => {
                    const target = cancelTarget;
                    setCancelTarget(null);
                    openReschedule(target);
                  }}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  Đổi lịch thay vì hủy
                </button>
              )}
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => void handleConfirmCancel()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-wait disabled:bg-rose-400"
              >
                {isCancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isCancelling ? 'Đang hủy...' : 'Xác nhận hủy'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Đổi lịch đơn {rescheduleTarget.code}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Thời lượng giữ nguyên: {formatDuration(rescheduleTarget.slotCount)}
                </p>
              </div>
              <button
                type="button"
                disabled={isRescheduling}
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Chọn ngày mới</label>
                <select
                  disabled={isRescheduling}
                  value={resDate}
                  onChange={(e) => {
                    setResDate(e.target.value);
                    setResError(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-900 outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
                >
                  {next7Days.map((d) => (
                    <option key={d.iso} value={d.iso}>
                      {formatDateVN(d.iso)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Chọn sân</label>
                <select
                  disabled={isRescheduling}
                  value={resCourtId}
                  onChange={(e) => {
                    setResCourtId(e.target.value);
                    setResError(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-900 outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
                >
                  {rescheduleCourtOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.surfaceLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Giờ bắt đầu mới
                </label>
                <select
                  disabled={isRescheduling}
                  value={resStartSlot}
                  onChange={(e) => {
                    setResStartSlot(Number(e.target.value));
                    setResError(null);
                  }}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-900 outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
                >
                  {Array.from(
                    { length: TOTAL_SLOTS - rescheduleTarget.slotCount + 1 },
                    (_, i) => i
                  ).map((s) => (
                    <option key={s} value={s}>
                      {slotToTime(s)} – {slotToTime(s + rescheduleTarget.slotCount)}
                    </option>
                  ))}
                </select>
              </div>

              {resError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{resError}</span>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isRescheduling}
                onClick={() => setRescheduleTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={isRescheduling}
                onClick={() => void handleConfirmReschedule()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-wait disabled:bg-blue-400"
              >
                {isRescheduling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {isRescheduling ? 'Đang lưu...' : 'Lưu lịch mới'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
