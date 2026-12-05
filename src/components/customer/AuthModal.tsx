import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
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
  const { pendingGuestSelection, courts, demoAccounts, loginWithCredentials, registerCustomer } =
    useSportHub();

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickLoggingIn, setQuickLoggingIn] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSubmitting(false);
      setQuickLoggingIn(false);
      setShowPassword(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const pendingCourt = pendingGuestSelection
    ? courts.find((c) => c.id === pendingGuestSelection.courtId)
    : null;

  const isBusy = submitting || quickLoggingIn;

  const handleSwitchMode = (nextMode: 'LOGIN' | 'REGISTER') => {
    if (isBusy) return;
    setMode(nextMode);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    const cleanPhone = phone.trim();
    const cleanPassword = password;

    if (mode === 'REGISTER') {
      if (!fullName.trim()) {
        setError('Vui lòng nhập họ và tên của bạn.');
        return;
      }
      if (!cleanPhone) {
        setError('Vui lòng nhập số điện thoại liên hệ.');
        return;
      }
      if (cleanPassword.length < 6) {
        setError('Mật khẩu cần tối thiểu 6 ký tự.');
        return;
      }

      setSubmitting(true);
      setError(null);
      try {
        const res = await registerCustomer({
          fullName: fullName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          password: cleanPassword,
        });
        if (res.ok) {
          onClose();
        } else {
          setError(res.error ?? 'Đăng ký thất bại. Số điện thoại hoặc email có thể đã tồn tại.');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // LOGIN mode
    if (!cleanPhone) {
      setError('Vui lòng nhập số điện thoại.');
      return;
    }
    if (!cleanPassword) {
      setError('Vui lòng nhập mật khẩu.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await loginWithCredentials(cleanPhone, cleanPassword);
      if (res.ok) {
        onClose();
      } else {
        setError(res.error ?? 'Số điện thoại hoặc mật khẩu không chính xác.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemoCustomerLogin = async () => {
    if (isBusy) return;
    const demo = demoAccounts.CUSTOMER;
    setQuickLoggingIn(true);
    setError(null);
    try {
      const res = await loginWithCredentials(demo.phone, demo.password);
      if (res.ok) {
        onClose();
      } else {
        setError(res.error ?? 'Không thể đăng nhập nhanh tài khoản Demo Khách hàng.');
      }
    } finally {
      setQuickLoggingIn(false);
    }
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
                {mode === 'LOGIN' ? 'Đăng nhập Khách hàng' : 'Đăng ký tài khoản mới'}
              </h3>
              <p className="text-xs text-slate-600">
                {triggerReason || 'Mở khóa giữ chỗ, thanh toán cọc và quản lý đơn đặt sân'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700 disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {/* Two clean tabs: Đăng nhập / Đăng ký */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleSwitchMode('LOGIN')}
              className={`rounded-lg py-2 transition ${
                mode === 'LOGIN'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleSwitchMode('REGISTER')}
              className={`rounded-lg py-2 transition ${
                mode === 'REGISTER'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng ký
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
            {mode === 'REGISTER' && (
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Họ và tên <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    disabled={isBusy}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setError(null);
                    }}
                    placeholder="Nguyễn Văn A"
                    autoComplete="name"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block font-bold text-slate-700">
                Số điện thoại <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="tel"
                  disabled={isBusy}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setError(null);
                  }}
                  placeholder={demoAccounts.CUSTOMER.phone}
                  autoComplete="tel"
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                />
              </div>
            </div>

            {mode === 'REGISTER' && (
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Email <span className="font-normal text-slate-400">(không bắt buộc)</span>
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="email"
                    disabled={isBusy}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                    placeholder="email@example.com"
                    autoComplete="email"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block font-bold text-slate-700">
                Mật khẩu <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  disabled={isBusy}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder={mode === 'REGISTER' ? 'Tối thiểu 6 ký tự' : 'Nhập mật khẩu'}
                  autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-10 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute top-2.5 right-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* 1-Click Quick Demo Customer Login */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-blue-800">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span>Trải nghiệm nhanh với tài khoản thật trên TiDB Cloud</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleQuickDemoCustomerLogin()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-300 bg-white px-3 py-2 text-xs font-extrabold text-blue-700 shadow-xs transition hover:bg-blue-600 hover:text-white disabled:cursor-wait disabled:opacity-60"
            >
              {quickLoggingIn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Đăng nhập nhanh tài khoản Demo Khách hàng ({demoAccounts.CUSTOMER.phone})
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Để sau
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-wait disabled:bg-emerald-400"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {submitting
                ? mode === 'LOGIN'
                  ? 'Đang đăng nhập...'
                  : 'Đang đăng ký...'
                : mode === 'LOGIN'
                  ? 'Đăng nhập & Tiếp tục'
                  : 'Đăng ký & Tiếp tục'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
