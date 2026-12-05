import React, { useEffect, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  LogIn,
  Phone,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import { formatDateVN, formatSlotRange } from '../../utils/timeAndPrice';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  triggerReason?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, triggerReason }) => {
  const { customerProfile, pendingGuestSelection, courts, loginAsCustomer } = useSportHub();
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [name, setName] = useState(customerProfile.name);
  const [phone, setPhone] = useState(customerProfile.phone);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(customerProfile.name);
      setPhone(customerProfile.phone);
      setError(null);
    }
  }, [isOpen, customerProfile.name, customerProfile.phone]);

  if (!isOpen) return null;

  const pendingCourt = pendingGuestSelection
    ? courts.find((c) => c.id === pendingGuestSelection.courtId)
    : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Vui lòng nhập họ và tên của bạn.');
      return;
    }
    if (!phone.trim()) {
      setError('Vui lòng nhập số điện thoại liên hệ.');
      return;
    }
    loginAsCustomer(name.trim(), phone.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-blue-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              {mode === 'LOGIN' ? <LogIn className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {mode === 'LOGIN' ? 'Đăng nhập Khách hàng' : 'Đăng ký tài khoản nhanh'}
              </h3>
              <p className="text-xs text-slate-600">
                {triggerReason || 'Mở khóa giữ chỗ, thanh toán cọc và quản lý đơn đặt sân'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Mode toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMode('LOGIN')}
              className={`rounded-lg py-2 transition ${
                mode === 'LOGIN'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng nhập (Demo)
            </button>
            <button
              type="button"
              onClick={() => setMode('REGISTER')}
              className={`rounded-lg py-2 transition ${
                mode === 'REGISTER'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng ký mới
            </button>
          </div>

          {/* Pending selection restoration notice */}
          {pendingGuestSelection && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900">
              <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">Tự động khôi phục khung giờ bạn vừa chọn</p>
                <p className="mt-0.5 text-emerald-800">
                  {pendingCourt?.name ?? 'Sân đã chọn'} •{' '}
                  <span className="tabular-nums font-semibold">
                    {formatSlotRange(
                      pendingGuestSelection.startSlot,
                      pendingGuestSelection.slotCount
                    )}
                  </span>{' '}
                  ({formatDateVN(pendingGuestSelection.date)})
                  {pendingGuestSelection.isRecurring ? ' • Đặt lịch định kỳ' : ''}
                </p>
              </div>
            </div>
          )}

          {/* Form inputs */}
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-bold text-slate-700">Họ và tên</label>
              <div className="relative">
                <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Nhập họ tên khách hàng"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-700">Số điện thoại</label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setError(null);
                  }}
                  placeholder="0912 345 678"
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
            <span>
              Chế độ mô phỏng demo: thông tin mẫu đã điền sẵn. Nhấn xác nhận để chuyển ngay sang vai
              trò <strong>Khách hàng (Customer)</strong>.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Để sau
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              {mode === 'LOGIN' ? 'Đăng nhập & Tiếp tục' : 'Đăng ký & Tiếp tục'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
