import React, { useState } from 'react';
import { CheckCircle2, Loader2, UserPlus, X } from 'lucide-react';
import type { Court } from '../../types';
import {
  calculatePriceBreakdown,
  formatDateVN,
  formatDuration,
  formatSlotRange,
  formatVND,
  TOTAL_SLOTS,
} from '../../utils/timeAndPrice';

interface WalkInModalProps {
  court: Court;
  date: string;
  startSlot: number;
  onClose: () => void;
  onSubmit: (params: {
    slotCount: number;
    customerName: string;
    customerPhone: string;
    autoCheckIn: boolean;
  }) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

export const WalkInModal: React.FC<WalkInModalProps> = ({
  court,
  date,
  startSlot,
  onClose,
  onSubmit,
}) => {
  const maxSlots = Math.min(6, TOTAL_SLOTS - startSlot);
  const [slotCount, setSlotCount] = useState(Math.min(2, maxSlots));
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [autoCheckIn, setAutoCheckIn] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const breakdown = calculatePriceBreakdown(court, startSlot, slotCount, null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await onSubmit({
        slotCount,
        customerName,
        customerPhone,
        autoCheckIn,
      });
      if (!res.ok) {
        setError(res.error ?? 'Không thể tạo đơn Walk-in.');
      } else {
        onClose();
      }
    } catch {
      setError('Có lỗi xảy ra khi tạo đơn Walk-in. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Tạo nhanh khách vãng lai (Walk-in)
              </h3>
              <p className="text-xs text-slate-500">
                {court.name} • {formatDateVN(date)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5 text-xs">
          {/* Duration selector */}
          <div>
            <label className="mb-1.5 block font-bold text-slate-700">
              Khung giờ & Thời lượng
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {Array.from({ length: maxSlots }, (_, i) => i + 1).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setSlotCount(cnt);
                    setError(null);
                  }}
                  className={`tabular-nums rounded-xl border px-2 py-2 font-bold transition ${
                    slotCount === cnt
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {formatDuration(cnt)}
                </button>
              ))}
            </div>
            <p className="tabular-nums mt-1.5 font-semibold text-blue-700">
              Giờ chơi: {formatSlotRange(startSlot, slotCount)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Tên khách / Đội
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: Anh Hùng (Walk-in)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Số điện thoại</label>
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Không bắt buộc"
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900 outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
            <div>
              <span className="font-bold text-emerald-900">Check-in vào sân ngay (Live)</span>
              <span className="block text-[11px] text-emerald-700">
                Không yêu cầu cọc • mở ngay POS gọi nước / thuê đồ
              </span>
            </div>
            <input
              type="checkbox"
              checked={autoCheckIn}
              onChange={(e) => setAutoCheckIn(e.target.checked)}
              className="h-4 w-4 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
            />
          </label>

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
            <span className="font-semibold text-slate-600">Tiền sân tạm tính (0đ cọc):</span>
            <span className="tabular-nums text-base font-extrabold text-slate-900">
              {formatVND(breakdown.finalAmount)}
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tạo đơn...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Tạo đơn Walk-in
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
