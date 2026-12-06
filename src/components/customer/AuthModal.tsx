import React, { useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Info,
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
import { useAuth } from '../../contexts/AuthContext';
import { useSportHub } from '../../context/SportHubContext';
import { formatDateVN, formatSlotRange } from '../../utils/timeAndPrice';

interface AuthModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  triggerReason?: string;
}

const DEMO_AUTOFILL_ACCOUNTS = [
  {
    key: 'CUSTOMER',
    label: 'Khách hàng',
    phone: '0900000004',
    password: 'Password@123',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
  },
  {
    key: 'STAFF',
    label: 'Nhân viên',
    phone: '0900000003',
    password: 'Password@123',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100',
  },
  {
    key: 'BRANCH_MANAGER',
    label: 'Quản lý cơ sở',
    phone: '0900000002',
    password: 'Password@123',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100',
  },
  {
    key: 'SUPER_ADMIN',
    label: 'Chủ hệ thống',
    phone: '0900000001',
    password: 'Password@123',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
  },
] as const;

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen: isOpenProp,
  onClose: onCloseProp,
  triggerReason: triggerReasonProp,
}) => {
  const { authModalOpen, authModalMode, authModalReason, closeAuthModal } = useAuth();
  const isOpen = isOpenProp ?? authModalOpen;
  if (!isOpen) return null;
  return (
    <AuthModalContent
      key={authModalMode}
      initialMode={authModalMode === 'register' ? 'REGISTER' : 'LOGIN'}
      activeReason={triggerReasonProp ?? authModalReason ?? null}
      handleClose={onCloseProp ?? closeAuthModal}
    />
  );
};

const AuthModalContent: React.FC<{
  initialMode: 'LOGIN' | 'REGISTER';
  activeReason: string | null;
  handleClose: () => void;
}> = ({ initialMode, activeReason, handleClose }) => {
  const { pendingGuestSelection, courts, loginWithCredentials, registerCustomer } = useSportHub();

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showDemoAccounts, setShowDemoAccounts] = useState(true);
  const [autofilledLabel, setAutofilledLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const pendingCourt = pendingGuestSelection
    ? courts.find((c) => c.id === pendingGuestSelection.courtId)
    : null;

  const handleSwitchMode = (nextMode: 'LOGIN' | 'REGISTER') => {
    if (submitting) return;
    setMode(nextMode);
    setError(null);
    setAutofilledLabel(null);
  };

  const handleAutofillDemo = (account: (typeof DEMO_AUTOFILL_ACCOUNTS)[number]) => {
    if (submitting) return;
    setIdentifier(account.phone);
    setPassword(account.password);
    setError(null);
    setAutofilledLabel(`${account.label} (${account.phone})`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (mode === 'REGISTER') {
      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();
      const cleanEmail = email.trim();

      if (!cleanName) {
        setError('Vui lòng nhập họ và tên của bạn.');
        return;
      }
      if (!cleanPhone) {
        setError('Vui lòng nhập số điện thoại liên hệ.');
        return;
      }
      if (password.length < 6) {
        setError('Mật khẩu cần tối thiểu 6 ký tự.');
        return;
      }

      setSubmitting(true);
      setError(null);
      try {
        const res = await registerCustomer({
          fullName: cleanName,
          phone: cleanPhone,
          email: cleanEmail || undefined,
          password,
          rememberMe,
        });
        if (res.ok) {
          handleClose();
        } else {
          setError(res.error ?? 'Đăng ký thất bại. Số điện thoại hoặc email có thể đã tồn tại.');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // LOGIN mode
    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier) {
      setError('Vui lòng nhập số điện thoại hoặc email.');
      return;
    }
    if (!password) {
      setError('Vui lòng nhập mật khẩu.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await loginWithCredentials(cleanIdentifier, password, rememberMe);
      if (res.ok) {
        handleClose();
      } else {
        setError(res.error ?? 'Tài khoản hoặc mật khẩu không chính xác.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-blue-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              {mode === 'LOGIN' ? <LogIn className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {mode === 'LOGIN' ? 'Đăng nhập SportHub' : 'Đăng ký khách hàng'}
              </h3>
              <p className="text-xs text-slate-600">
                Xác thực tài khoản trực tiếp qua hệ thống bảo mật JWT
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700 disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {/* Two clean tabs: Đăng nhập / Đăng ký khách hàng */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              disabled={submitting}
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
              disabled={submitting}
              onClick={() => handleSwitchMode('REGISTER')}
              className={`rounded-lg py-2 transition ${
                mode === 'REGISTER'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng ký khách hàng
            </button>
          </div>

          {/* Reason banner (from route guard or pending action) */}
          {activeReason && (
            <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2.5 text-xs font-medium text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span>{activeReason}</span>
            </div>
          )}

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
            {mode === 'LOGIN' ? (
              <div>
                <label className="mb-1 block font-bold text-slate-700">
                  Số điện thoại hoặc Email <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    disabled={submitting}
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      setError(null);
                      setAutofilledLabel(null);
                    }}
                    placeholder="0900000004 hoặc email@sportsvenue.vn"
                    autoComplete="username"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                  />
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1 block font-bold text-slate-700">
                    Họ và tên <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      disabled={submitting}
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

                <div>
                  <label className="mb-1 block font-bold text-slate-700">
                    Số điện thoại <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="tel"
                      disabled={submitting}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setError(null);
                      }}
                      placeholder="09xxxxxxxx"
                      autoComplete="tel"
                      className="tabular-nums w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-bold text-slate-700">
                    Email <span className="font-normal text-slate-400">(không bắt buộc)</span>
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      disabled={submitting}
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
              </>
            )}

            <div>
              <label className="mb-1 block font-bold text-slate-700">
                Mật khẩu <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  disabled={submitting}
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

            {/* Remember Me Checkbox */}
            <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs font-medium text-slate-700 select-none">
              <input
                type="checkbox"
                disabled={submitting}
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 accent-emerald-600"
              />
              <span>Ghi nhớ đăng nhập trên thiết bị này</span>
            </label>

            {/* Backend / Validation Error Banner */}
            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Collapsible Demo Accounts Autofill Section (LOGIN tab only) */}
          {mode === 'LOGIN' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <button
                type="button"
                onClick={() => setShowDemoAccounts((prev) => !prev)}
                className="flex w-full items-center justify-between text-left text-[11px] font-bold text-slate-700"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                  Tài khoản trải nghiệm nhanh (Demo Accounts)
                </span>
                {showDemoAccounts ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>

              {showDemoAccounts && (
                <div className="mt-2.5 space-y-2">
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {DEMO_AUTOFILL_ACCOUNTS.map((acc) => (
                      <button
                        key={acc.key}
                        type="button"
                        disabled={submitting}
                        onClick={() => handleAutofillDemo(acc)}
                        className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition disabled:opacity-60 ${acc.badgeClass}`}
                      >
                        <span className="text-[11px] font-extrabold">{acc.label}</span>
                        <span className="tabular-nums text-[10px] font-semibold opacity-85">
                          {acc.phone}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Mật khẩu chung: <code className="font-mono font-bold text-slate-700">Password@123</code>{' '}
                    • Chọn chip để điền nhanh rồi nhấn <strong>Đăng nhập</strong>.
                  </p>
                  {autofilledLabel && (
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Đã điền sẵn: {autofilledLabel} — nhấn Đăng nhập để xác thực.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Submit & Cancel */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={handleClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Để sau
            </button>
            <button
              type="submit"
              disabled={submitting}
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
                  ? 'Đăng nhập'
                  : 'Đăng ký'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
