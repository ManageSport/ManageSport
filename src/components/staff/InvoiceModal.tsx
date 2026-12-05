import React from 'react';
import { CheckCircle2, Printer, ReceiptText, X } from 'lucide-react';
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
  onConfirmCheckout: () => void;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  booking,
  court,
  facility,
  onClose,
  onConfirmCheckout,
}) => {
  const posTotal = getBookingPosTotal(booking);
  const grandTotal = booking.totalCourtAmount + posTotal;
  const amountDue = Math.max(0, grandTotal - booking.depositPaid);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header (hidden on print) */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">
              Hóa đơn tổng hợp — {booking.code}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Printable Invoice Area */}
        <div id="printable-invoice" className="space-y-4 p-6 text-xs text-slate-700">
          <div className="border-b border-dashed border-slate-300 pb-4 text-center">
            <h4 className="text-lg font-extrabold tracking-tight text-slate-900">
              SPORTHUB PRO
            </h4>
            <p className="mt-0.5 font-semibold text-slate-600">{facility?.name}</p>
            <p className="text-[11px] text-slate-500">{facility?.address}</p>
            <p className="tabular-nums mt-2 text-[11px] text-slate-500">
              Mã hóa đơn: <strong className="text-slate-900">{booking.code}</strong> •{' '}
              {new Date().toLocaleString('vi-VN')}
            </p>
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
                {formatSlotRange(booking.startSlot, booking.slotCount)} ({formatDuration(booking.slotCount)})
              </p>
              <p className="text-[11px] text-slate-500">{formatDateVN(booking.date)}</p>
            </div>
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <p className="font-bold uppercase tracking-wider text-slate-500">
              Chi tiết thanh toán
            </p>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              <div className="flex justify-between px-3 py-2.5">
                <div>
                  <p className="font-semibold text-slate-900">Tiền thuê sân ({court.name})</p>
                  <p className="text-[11px] text-slate-500">
                    {formatSlotRange(booking.startSlot, booking.slotCount)}
                    {booking.lightingFee > 0 && ` • Đã gồm phụ phí đèn ${formatVND(booking.lightingFee)}`}
                  </p>
                </div>
                <span className="tabular-nums font-bold text-slate-900">
                  {formatVND(booking.totalCourtAmount)}
                </span>
              </div>

              {booking.posItems.map((item) => (
                <div key={item.productId} className="flex justify-between px-3 py-2">
                  <div>
                    <p className="font-medium text-slate-800">{item.name}</p>
                    <p className="tabular-nums text-[11px] text-slate-500">
                      {item.quantity} × {formatVND(item.unitPrice)}
                    </p>
                  </div>
                  <span className="tabular-nums font-semibold text-slate-900">
                    {formatVND(item.quantity * item.unitPrice)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="space-y-1.5 border-t border-dashed border-slate-300 pt-3">
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng tiền sân:</span>
              <span className="tabular-nums font-semibold text-slate-900">
                {formatVND(booking.totalCourtAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng dịch vụ POS:</span>
              <span className="tabular-nums font-semibold text-slate-900">
                {formatVND(posTotal)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tổng cộng hóa đơn:</span>
              <span className="tabular-nums font-bold text-slate-900">
                {formatVND(grandTotal)}
              </span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Đã đặt cọc trước:</span>
              <span className="tabular-nums font-bold">-{formatVND(booking.depositPaid)}</span>
            </div>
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
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Printer className="h-4 w-4" />
            In hóa đơn
          </button>
          {booking.status !== 'COMPLETED' && (
            <button
              type="button"
              onClick={onConfirmCheckout}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              Hoàn tất Check-out ({formatVND(amountDue)})
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
