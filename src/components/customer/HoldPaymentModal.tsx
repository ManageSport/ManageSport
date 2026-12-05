import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { ApiCreatePaymentResponse } from '../../services/sportHubApi';
import type { Booking, Court } from '../../types';
import { formatDateVN, formatSlotRange, formatVND } from '../../utils/timeAndPrice';

interface HoldPaymentModalProps {
  bookings: Booking[];
  court: Court;
  onConfirmPayment: () => Promise<void> | void;
  onCancelHold: () => Promise<void> | void;
  onAutoCompleted?: () => void;
}

export const HoldPaymentModal: React.FC<HoldPaymentModalProps> = ({
  bookings,
  court,
  onConfirmPayment,
  onCancelHold,
  onAutoCompleted,
}) => {
  const { systemPolicy, initiateBookingPayment, pollPaymentStatus, pushToast } = useSportHub();
  const first = bookings[0];
  const holdMinutes = systemPolicy.holdMinutes || 10;

  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (first?.holdExpiresAt) {
      const diffSec = Math.max(0, Math.floor((first.holdExpiresAt - Date.now()) / 1000));
      if (diffSec > 0) return diffSec;
    }
    return holdMinutes * 60;
  });

  const [simAlert, setSimAlert] = useState<'NONE' | 'SLOT_TAKEN' | 'HOLD_LIMIT'>('NONE');
  const [copied, setCopied] = useState(false);

  // Real payment initiation & polling state
  const [paymentSession, setPaymentSession] = useState<ApiCreatePaymentResponse | null>(null);
  const [isInitiatingPayment, setIsInitiatingPayment] = useState(false);
  const [paymentInitError, setPaymentInitError] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<string>('PENDING');
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [lastCheckedLabel, setLastCheckedLabel] = useState<string | null>(null);
  const [qrImageFailed, setQrImageFailed] = useState(false);

  // Action loading states
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const completedRef = useRef(false);
  const initiatedBookingIdRef = useRef<string | null>(null);

  // Countdown timer
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Initiate real VIETQR payment record in TiDB on mount
  useEffect(() => {
    if (!first?.id) return;
    if (initiatedBookingIdRef.current === first.id) return;
    initiatedBookingIdRef.current = first.id;

    let cancelled = false;
    const init = async () => {
      setIsInitiatingPayment(true);
      setPaymentInitError(null);
      setQrImageFailed(false);
      try {
        const res = await initiateBookingPayment(first.id, 'VIETQR');
        if (cancelled) return;
        if (res) {
          setPaymentSession(res);
          setPaymentStatus(res.payment.status || 'PENDING');
        } else {
          setPaymentInitError('Chưa khởi tạo được phiên VietQR — vẫn có thể xác nhận thanh toán.');
        }
      } catch {
        if (!cancelled) {
          setPaymentInitError('Không thể khởi tạo giao dịch thanh toán tự động.');
        }
      } finally {
        if (!cancelled) {
          setIsInitiatingPayment(false);
        }
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [first?.id, initiateBookingPayment]);

  const handlePaymentSuccessDetected = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setPaymentStatus('SUCCESS');
    pushToast({
      type: 'success',
      title: 'Thanh toán thành công!',
      description: `Hệ thống đã ghi nhận chuyển khoản cho đơn ${first?.code ?? ''}.`,
    });
    if (onAutoCompleted) {
      onAutoCompleted();
    } else {
      void onConfirmPayment();
    }
  }, [first?.code, onAutoCompleted, onConfirmPayment, pushToast]);

  const checkPaymentStatus = useCallback(
    async (manual = false) => {
      const paymentId = paymentSession?.payment.payment_id;
      if (!paymentId || completedRef.current) return;
      if (manual) setIsCheckingStatus(true);
      try {
        const payment = await pollPaymentStatus(paymentId);
        setLastCheckedLabel(
          new Date().toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
        if (!payment) {
          if (manual) {
            pushToast({
              type: 'info',
              title: 'Chưa nhận được phản hồi trạng thái',
              description: 'Vui lòng thử kiểm tra lại sau vài giây.',
            });
          }
          return;
        }

        const normalizedStatus = String(payment.status || '').toUpperCase();
        setPaymentStatus(normalizedStatus);

        if (
          normalizedStatus === 'SUCCESS' ||
          normalizedStatus === 'PAID' ||
          normalizedStatus === 'SUCCEEDED'
        ) {
          handlePaymentSuccessDetected();
        } else if (manual) {
          pushToast({
            type: 'info',
            title: `Trạng thái giao dịch #${payment.payment_id}: ${normalizedStatus}`,
            description: 'Hệ thống vẫn đang chờ xác nhận chuyển khoản VietQR.',
          });
        }
      } finally {
        if (manual) setIsCheckingStatus(false);
      }
    },
    [paymentSession?.payment.payment_id, pollPaymentStatus, handlePaymentSuccessDetected, pushToast]
  );

  // Poll every 5 seconds while modal is open and payment is pending
  useEffect(() => {
    const paymentId = paymentSession?.payment.payment_id;
    if (!paymentId || completedRef.current) return;

    const interval = setInterval(() => {
      void checkPaymentStatus(false);
    }, 5000);

    return () => clearInterval(interval);
  }, [paymentSession?.payment.payment_id, checkPaymentStatus]);

  if (!first) return null;

  const totalOrderAmount = bookings.reduce(
    (s, b) => s + (b.grandTotal ?? b.totalCourtAmount),
    0
  );
  const totalDeposit = bookings.reduce(
    (s, b) => s + (b.depositRequired ?? Math.round((b.totalCourtAmount * b.depositPercent) / 100)),
    0
  );

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const bankName = paymentSession?.bank || 'Vietcombank';
  const accountNo = paymentSession?.account_no || '0123456789';
  const transferContent = paymentSession?.transfer_note || first.code;
  const qrImageUrl =
    paymentSession?.qr_url || paymentSession?.qr_content || null;
  const isHttpImageUrl =
    Boolean(qrImageUrl) && /^https?:\/\//i.test(qrImageUrl ?? '') && !qrImageFailed;

  const isActionBusy = isConfirming || isCancelling;

  const handleCopy = () => {
    navigator.clipboard?.writeText(transferContent).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleConfirmClick = async () => {
    if (isActionBusy || completedRef.current) return;
    setIsConfirming(true);
    try {
      await onConfirmPayment();
      completedRef.current = true;
    } finally {
      setIsConfirming(false);
    }
  };

  const handleCancelClick = async () => {
    if (isActionBusy) return;
    setIsCancelling(true);
    try {
      await onCancelHold();
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-amber-50/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B] text-white">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Đang giữ chỗ {holdMinutes} phút ({bookings.length} buổi)
              </h3>
              <p className="text-xs text-slate-600">
                Slot đã tạm khóa màu vàng trên lưới lịch chờ bạn hoàn tất cọc
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className={`tabular-nums flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-extrabold ${
                secondsLeft <= 60
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              <Clock className="h-4 w-4" />
              {mins}:{secs}
            </div>
            <button
              type="button"
              disabled={isActionBusy}
              onClick={() => void handleCancelClick()}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-50"
              title="Hủy giữ chỗ"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {/* Simulated Alert Banners (Demo UI edge-cases) */}
          {simAlert === 'SLOT_TAKEN' && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-rose-900">
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold">Cảnh báo xung đột slot (Mô phỏng UI)</p>
                <p className="mt-0.5">
                  Rất tiếc! Khung giờ{' '}
                  <span className="tabular-nums font-semibold">
                    {formatSlotRange(first.startSlot, first.slotCount)}
                  </span>{' '}
                  tại <strong>{court.name}</strong> (hoặc sân ghép liên kết) vừa được người dùng khác
                  xác nhận trước bạn vài giây. Vui lòng chọn khung giờ hoặc sân khác.
                </p>
              </div>
            </div>
          )}

          {simAlert === 'HOLD_LIMIT' && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold">Vượt giới hạn giữ chỗ đồng thời (Mô phỏng UI)</p>
                <p className="mt-0.5">
                  Tài khoản của bạn đang giữ tối đa <strong>2 khung giờ</strong> chưa thanh toán.
                  Vui lòng hoàn tất thanh toán hoặc hủy lượt giữ chỗ cũ trước khi giữ thêm slot mới.
                </p>
              </div>
            </div>
          )}

          {/* Booking Info + QR Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Left: Real VietQR Session from TiDB */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="mb-2 flex flex-wrap items-center justify-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                  <QrCode className="h-3.5 w-3.5" />
                  VietQR Chuyển khoản 24/7
                </span>
                {paymentSession && (
                  <span className="tabular-nums rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    #{paymentSession.payment.payment_id} • {paymentStatus}
                  </span>
                )}
              </div>

              {/* QR Display: real VietQR image with graceful SVG fallback */}
              <div className="relative flex h-40 w-40 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
                {isInitiatingPayment ? (
                  <div className="flex flex-col items-center gap-2 text-slate-500">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                    <span className="text-[11px] font-semibold">Đang tạo mã VietQR...</span>
                  </div>
                ) : isHttpImageUrl && qrImageUrl ? (
                  <img
                    src={qrImageUrl}
                    alt={`Mã VietQR thanh toán đơn ${first.code}`}
                    onError={() => setQrImageFailed(true)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <svg
                    viewBox="0 0 120 120"
                    className="h-36 w-36 text-slate-900"
                    aria-label="Mã QR chuyển khoản minh họa"
                  >
                    <rect width="120" height="120" fill="#ffffff" />
                    <rect x="8" y="8" width="28" height="28" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                    <rect x="16" y="16" width="12" height="12" rx="1" fill="#10B981" />
                    <rect x="84" y="8" width="28" height="28" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                    <rect x="92" y="16" width="12" height="12" rx="1" fill="#2563EB" />
                    <rect x="8" y="84" width="28" height="28" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                    <rect x="16" y="92" width="12" height="12" rx="1" fill="#0F172A" />
                    <rect x="44" y="10" width="8" height="8" fill="currentColor" />
                    <rect x="58" y="10" width="6" height="6" fill="currentColor" />
                    <rect x="70" y="14" width="6" height="10" fill="currentColor" />
                    <rect x="44" y="24" width="12" height="6" fill="currentColor" />
                    <rect x="62" y="26" width="8" height="8" fill="currentColor" />
                    <rect x="10" y="46" width="10" height="8" fill="currentColor" />
                    <rect x="26" y="44" width="8" height="12" fill="currentColor" />
                    <rect x="42" y="42" width="16" height="16" rx="3" fill="#10B981" />
                    <rect x="64" y="44" width="8" height="8" fill="currentColor" />
                    <rect x="78" y="42" width="10" height="10" fill="currentColor" />
                    <rect x="94" y="46" width="16" height="8" fill="currentColor" />
                    <rect x="12" y="62" width="14" height="6" fill="currentColor" />
                    <rect x="34" y="64" width="8" height="12" fill="currentColor" />
                    <rect x="48" y="64" width="10" height="10" fill="currentColor" />
                    <rect x="64" y="60" width="12" height="8" fill="currentColor" />
                    <rect x="82" y="62" width="8" height="14" fill="currentColor" />
                    <rect x="96" y="62" width="14" height="10" fill="currentColor" />
                    <rect x="46" y="82" width="8" height="12" fill="currentColor" />
                    <rect x="60" y="84" width="14" height="8" fill="currentColor" />
                    <rect x="80" y="84" width="10" height="10" fill="currentColor" />
                    <rect x="96" y="80" width="14" height="8" fill="currentColor" />
                    <rect x="44" y="100" width="12" height="10" fill="currentColor" />
                    <rect x="64" y="98" width="8" height="12" fill="currentColor" />
                    <rect x="78" y="102" width="16" height="8" fill="currentColor" />
                    <rect x="100" y="96" width="10" height="14" fill="#2563EB" />
                  </svg>
                )}
              </div>

              {paymentInitError && (
                <p className="mt-2 text-[11px] font-medium text-amber-700">{paymentInitError}</p>
              )}

              <div className="mt-3 w-full space-y-1 text-left text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Ngân hàng:</span>
                  <span className="font-semibold text-slate-800">{bankName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Số TK:</span>
                  <span className="tabular-nums font-bold text-slate-900">{accountNo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Chủ TK:</span>
                  <span className="font-semibold text-slate-800">SPORTHUB PRO JSC</span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                  <span className="tabular-nums truncate font-bold text-blue-700">
                    {transferContent}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-blue-600"
                  >
                    <Copy className="h-3 w-3" />
                    {copied ? 'Đã chép' : 'Chép'}
                  </button>
                </div>

                {/* Live Polling Status + Manual Check Button */}
                {paymentSession && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-1.5">
                    <span className="text-[10px] font-medium text-blue-800">
                      Tự động kiểm tra mỗi 5s
                      {lastCheckedLabel ? ` (${lastCheckedLabel})` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={isCheckingStatus || isActionBusy}
                      onClick={() => void checkPaymentStatus(true)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 text-[10px] font-bold text-blue-700 ring-1 ring-blue-200 transition hover:bg-blue-600 hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${isCheckingStatus ? 'animate-spin' : ''}`}
                      />
                      Kiểm tra trạng thái
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Summary */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4">
              <div className="space-y-2.5 text-xs">
                <div className="border-b border-slate-100 pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">{court.name}</p>
                    <span className="tabular-nums rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      {first.code}
                    </span>
                  </div>
                  <p className="text-slate-500">{court.surfaceLabel}</p>
                </div>

                <div className="flex justify-between">
                  <span className="text-slate-500">Khung giờ:</span>
                  <span className="tabular-nums font-semibold text-slate-800">
                    {formatSlotRange(first.startSlot, first.slotCount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Ngày chơi:</span>
                  <span className="font-semibold text-slate-800">
                    {bookings.length === 1
                      ? formatDateVN(first.date)
                      : `${bookings.length} buổi định kỳ`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tổng tiền sân:</span>
                  <span className="tabular-nums font-semibold text-slate-800">
                    {formatVND(totalOrderAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tỷ lệ cọc:</span>
                  <span className="tabular-nums font-semibold text-blue-700">
                    {first.depositPercent}%
                  </span>
                </div>

                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-800">Cần chuyển cọc ngay</span>
                    <span className="tabular-nums text-lg font-extrabold text-emerald-700">
                      {formatVND(totalDeposit)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-emerald-700/80">
                    Phần còn lại{' '}
                    <span className="tabular-nums font-semibold">
                      {formatVND(Math.max(0, totalOrderAmount - totalDeposit))}
                    </span>{' '}
                    thanh toán tại quầy sau khi chơi.
                  </p>
                </div>
              </div>

              {/* Demo Simulation Controls */}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <Sparkles className="h-3 w-3" />
                  Mô phỏng kịch bản cạnh tranh (Demo UI)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSimAlert((prev) => (prev === 'SLOT_TAKEN' ? 'NONE' : 'SLOT_TAKEN'))
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      simAlert === 'SLOT_TAKEN'
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    Slot bị đặt trước (Demo UI)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSimAlert((prev) => (prev === 'HOLD_LIMIT' ? 'NONE' : 'HOLD_LIMIT'))
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      simAlert === 'HOLD_LIMIT'
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    Vượt giới hạn giữ chỗ (Demo UI)
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isActionBusy}
              onClick={() => void handleCancelClick()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
            >
              {isCancelling && <Loader2 className="h-4 w-4 animate-spin" />}
              {isCancelling ? 'Đang hủy giữ chỗ...' : 'Hủy giữ chỗ'}
            </button>
            <button
              type="button"
              disabled={secondsLeft === 0 || simAlert !== 'NONE' || isActionBusy}
              onClick={() => void handleConfirmClick()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isConfirming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {isConfirming
                ? 'Đang xác nhận webhook...'
                : 'Giả lập thanh toán thành công'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
