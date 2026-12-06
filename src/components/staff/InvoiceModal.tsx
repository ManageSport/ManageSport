import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Printer,
  ReceiptText,
  RefreshCw,
  X,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { ApiBookingInvoice } from '../../services/sportHubApi';
import type { Booking, Court, Facility } from '../../types';
import {
  formatDateVN,
  formatDuration,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
} from '../../utils/timeAndPrice';

interface InvoiceModalProps {
  booking: Booking;
  court: Court;
  facility?: Facility;
  onClose: () => void;
  onConfirmCheckout: () => Promise<void> | void;
}

const TX_TYPE_LABEL: Record<string, string> = {
  DEPOSIT: 'Đặt cọc',
  FINAL: 'Tất toán',
  REFUND: 'Hoàn tiền',
};

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  SUCCESS: 'Thành công',
  PENDING: 'Chờ xử lý',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
};

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  booking,
  court,
  facility,
  onClose,
  onConfirmCheckout,
}) => {
  const { fetchBookingInvoice } = useSportHub();

  const [invoice, setInvoice] = useState<ApiBookingInvoice | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const [fallbackIssuedAt] = useState(() => new Date().toLocaleString('vi-VN'));

  const loadInvoice = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await fetchBookingInvoice(booking.id);
      if (data) {
        setInvoice(data);
      } else {
        setLoadError('Không tải được hóa đơn chi tiết từ máy chủ; đang hiển thị tạm tính.');
      }
    } catch {
      setLoadError('Lỗi kết nối khi tải hóa đơn từ máy chủ; đang hiển thị tạm tính.');
    } finally {
      setIsLoading(false);
    }
  }, [booking.id, fetchBookingInvoice]);

  useEffect(() => {
    let active = true;
    void fetchBookingInvoice(booking.id)
      .then((data) => {
        if (!active) return;
        if (data) {
          setInvoice(data);
          setLoadError(null);
        } else {
          setLoadError('Không tải được hóa đơn chi tiết từ máy chủ; đang hiển thị tạm tính.');
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('Lỗi kết nối khi tải hóa đơn từ máy chủ; đang hiển thị tạm tính.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [booking.id, fetchBookingInvoice]);

  const fallbackPosTotal =
    booking.posItems.length > 0
      ? getBookingPosTotal(booking)
      : (booking.serviceSubtotal ?? 0);
  const fallbackGrandTotal = booking.grandTotal ?? booking.totalCourtAmount + fallbackPosTotal;
  const fallbackAmountDue =
    booking.remainingAmount ?? Math.max(0, fallbackGrandTotal - booking.depositPaid);

  const summary = invoice?.summary;
  const courtSubtotal = summary?.court_subtotal ?? booking.courtPrice + booking.lightingFee;
  const serviceSubtotal = summary?.service_subtotal ?? fallbackPosTotal;
  const discountAmount = summary?.discount_amount ?? booking.discountAmount;
  const grandTotal = summary?.grand_total ?? fallbackGrandTotal;
  const paidAmount = summary?.paid_amount ?? booking.depositPaid;
  const refundedAmount = summary?.refunded_amount ?? booking.refundedAmount ?? 0;
  const amountDue = summary?.remaining_amount ?? fallbackAmountDue;
  const invoiceNo = invoice?.invoice_no ?? booking.code;
  const issuedAtLabel = invoice?.issued_at
    ? new Date(invoice.issued_at).toLocaleString('vi-VN')
    : fallbackIssuedAt;

  const handleConfirm = async () => {
    if (isCheckingOut) return;
    setIsCheckingOut(true);
    try {
      await onConfirmCheckout();
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header (hidden on print) */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 print:hidden">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Hóa đơn tổng hợp — {invoiceNo}
              </h3>
              {invoice && (
                <p className="text-[11px] font-medium text-emerald-700">
                  Đồng bộ hóa đơn thật từ hệ thống ({invoice.booking_code})
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isLoading}
              title="Tải lại hóa đơn từ máy chủ"
              onClick={() => void loadInvoice()}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={isCheckingOut}
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Loading / Fallback Notice */}
        {isLoading && (
          <div className="mx-6 mt-4 flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-700 print:hidden">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang tải chi tiết hóa đơn chính thức từ máy chủ...
          </div>
        )}
        {!isLoading && loadError && (
          <div className="mx-6 mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 print:hidden">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{loadError}</span>
          </div>
        )}

        {/* Printable Invoice Area */}
        <div id="printable-invoice" className="space-y-4 p-6 text-xs text-slate-700">
          <div className="border-b border-dashed border-slate-300 pb-4 text-center">
            <h4 className="text-lg font-extrabold tracking-tight text-slate-900">
              SPORTHUB PRO
            </h4>
            <p className="mt-0.5 font-semibold text-slate-600">{facility?.name}</p>
            <p className="text-[11px] text-slate-500">{facility?.address}</p>
            <p className="tabular-nums mt-2 text-[11px] text-slate-500">
              Số hóa đơn: <strong className="text-slate-900">{invoiceNo}</strong> • Mã đơn:{' '}
              <strong className="text-slate-900">{invoice?.booking_code ?? booking.code}</strong>
            </p>
            <p className="tabular-nums mt-0.5 text-[11px] text-slate-400">{issuedAtLabel}</p>
          </div>

          {/* Customer & Court info */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
            <div>
              <span className="text-slate-400">Khách hàng:</span>
              <p className="font-bold text-slate-900">{booking.customerName}</p>
              <p className="tabular-nums text-slate-500">{booking.customerPhone}</p>
            </div>
            <div className="text-right">
              <span className="text-slate-400">Sân & Khung giờ:</span>
              <p className="font-bold text-slate-900">{court.name}</p>
              <p className="tabular-nums font-semibold text-slate-700">
                {formatSlotRange(booking.startSlot, booking.slotCount)} (
                {formatDuration(booking.slotCount)})
              </p>
              <p className="text-[11px] text-slate-500">{formatDateVN(booking.date)}</p>
            </div>
          </div>

          {/* Line items (real backend invoice lines or fallback) */}
          <div className="space-y-2">
            <p className="font-bold uppercase tracking-wider text-slate-500">
              Chi tiết thanh toán
            </p>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {invoice && invoice.lines.length > 0 ? (
                invoice.lines.map((line, idx) => (
                  <div
                    key={`${line.line_type}-${line.item_id ?? line.court_id ?? idx}-${idx}`}
                    className="flex items-start justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            line.line_type === 'COURT'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {line.line_type === 'COURT' ? 'SÂN' : 'POS'}
                        </span>
                        <p className="font-semibold text-slate-900">{line.description}</p>
                      </div>
                      <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                        {line.quantity} × {formatVND(line.unit_price)}
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 font-bold text-slate-900">
                      {formatVND(line.line_total)}
                    </span>
                  </div>
                ))
              ) : (
                <>
                  <div className="flex justify-between px-3 py-2.5">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Tiền thuê sân ({court.name})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatSlotRange(booking.startSlot, booking.slotCount)}
                        {booking.lightingFee > 0 &&
                          ` • Đã gồm phụ phí đèn ${formatVND(booking.lightingFee)}`}
                      </p>
                    </div>
                    <span className="tabular-nums font-bold text-slate-900">
                      {formatVND(booking.totalCourtAmount)}
                    </span>
                  </div>

                  {booking.posItems.map((item, idx) => (
                    <div
                      key={item.serviceItemId != null ? `svc-${item.serviceItemId}` : `${item.productId}-${idx}`}
                      className="flex justify-between px-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-slate-800">{item.name}</p>
                        <p className="tabular-nums text-[11px] text-slate-500">
                          {item.quantity} × {formatVND(item.unitPrice)}
                        </p>
                      </div>
                      <span className="tabular-nums font-semibold text-slate-900">
                        {formatVND(item.lineTotal ?? item.quantity * item.unitPrice)}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          {/* Real Backend Payment History */}
          {invoice && invoice.payments.length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-500">
                <CreditCard className="h-3.5 w-3.5" />
                Lịch sử giao dịch thanh toán ({invoice.payments.length})
              </p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
                {invoice.payments.map((pm) => (
                  <div
                    key={pm.payment_id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                  >
                    <div>
                      <span className="font-bold text-slate-800">
                        {TX_TYPE_LABEL[pm.transaction_type] ?? pm.transaction_type} • {pm.provider}
                      </span>
                      <span
                        className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          pm.status === 'SUCCESS'
                            ? 'bg-emerald-100 text-emerald-700'
                            : pm.status === 'PENDING'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {PAYMENT_STATUS_LABEL[pm.status] ?? pm.status}
                      </span>
                      {pm.paid_at && (
                        <p className="tabular-nums text-[10px] text-slate-400">
                          {new Date(pm.paid_at).toLocaleString('vi-VN')}
                        </p>
                      )}
                    </div>
                    <span
                      className={`tabular-nums font-bold ${
                        pm.transaction_type === 'REFUND' ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {pm.transaction_type === 'REFUND' ? '-' : ''}
                      {formatVND(pm.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Totals */}
          <div className="space-y-1.5 border-t border-dashed border-slate-300 pt-3">
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng tiền sân:</span>
              <span className="tabular-nums font-semibold text-slate-900">
                {formatVND(courtSubtotal)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng dịch vụ POS:</span>
              <span className="tabular-nums font-semibold text-slate-900">
                {formatVND(serviceSubtotal)}
              </span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-blue-700">
                <span>Giảm giá voucher:</span>
                <span className="tabular-nums font-semibold">-{formatVND(discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng cộng hóa đơn:</span>
              <span className="tabular-nums font-bold text-slate-900">
                {formatVND(grandTotal)}
              </span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Đã thanh toán / đặt cọc:</span>
              <span className="tabular-nums font-bold">-{formatVND(paidAmount)}</span>
            </div>
            {refundedAmount > 0 && (
              <div className="flex justify-between text-rose-700">
                <span>Đã hoàn tiền:</span>
                <span className="tabular-nums font-bold">{formatVND(refundedAmount)}</span>
              </div>
            )}
            <div className="mt-2 flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
              <span className="text-xs font-bold uppercase tracking-wide">
                Cần thu khi Check-out
              </span>
              <span className="tabular-nums text-xl font-extrabold text-emerald-400">
                {formatVND(amountDue)}
              </span>
            </div>
          </div>

          <p className="pt-2 text-center text-[11px] text-slate-400">
            Cảm ơn quý khách đã sử dụng dịch vụ tại SportHub Pro!
          </p>
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 print:hidden">
          <button
            type="button"
            disabled={isCheckingOut}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            In hóa đơn
          </button>
          {booking.status !== 'COMPLETED' && (
            <button
              type="button"
              disabled={isCheckingOut}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCheckingOut ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang hoàn tất...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Hoàn tất Check-out ({formatVND(amountDue)})
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
