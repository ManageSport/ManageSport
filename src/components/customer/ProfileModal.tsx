import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  User,
  UserCog,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSportHub } from '../../context/SportHubContext';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ isOpen, onClose }) => {
  const { user, roleConfig, updateProfile } = useAuth();
  const { pushToast } = useSportHub();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && user) {
      setFullName(user.fullName || '');
      setEmail(user.email || '');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowOldPassword(false);
      setShowNewPassword(false);
      setError(null);
      setSuccessMessage(null);
      setSubmitting(false);
    }
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const isChangingPassword =
    oldPassword.trim().length > 0 ||
    newPassword.trim().length > 0 ||
    confirmPassword.trim().length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanName) {
      setError('Họ và tên không được để trống.');
      return;
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Định dạng email không hợp lệ.');
      return;
    }

    if (isChangingPassword) {
      if (!oldPassword) {
        setError('Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu.');
        return;
      }
      if (newPassword.length < 6) {
        setError('Mật khẩu mới phải có tối thiểu 6 ký tự.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Xác nhận mật khẩu mới không khớp.');
        return;
      }
      if (oldPassword === newPassword) {
        setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await updateProfile({
        fullName: cleanName,
        email: cleanEmail,
        ...(isChangingPassword
          ? {
              oldPassword,
              newPassword,
            }
          : {}),
      });

      if (res.ok) {
        const msg = isChangingPassword
          ? 'Đã cập nhật thông tin hồ sơ và đổi mật khẩu thành công.'
          : 'Đã cập nhật thông tin hồ sơ thành công.';
        setSuccessMessage(msg);
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        pushToast({
          type: 'success',
          title: 'Cập nhật hồ sơ thành công',
          description: msg,
        });
      } else {
        setError(res.error ?? 'Không thể cập nhật thông tin tài khoản. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-blue-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <UserCog className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Hồ sơ cá nhân</h3>
              <p className="text-xs text-slate-600">
                Cập nhật thông tin tài khoản và bảo mật mật khẩu
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700 disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {/* Account Summary Banner */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                <span className="tabular-nums">{user.phone}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                  <ShieldCheck className="h-3 w-3" />
                  {roleConfig.shortLabel}
                </span>
                {user.membershipTier && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    <Award className="h-3 w-3" />
                    Hạng {user.membershipTier}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Profile Info Fields */}
          <div className="space-y-3 text-xs">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Thông tin cơ bản
            </p>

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
                    setSuccessMessage(null);
                  }}
                  placeholder="Nhập họ và tên"
                  autoComplete="name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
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
                    setSuccessMessage(null);
                  }}
                  placeholder="email@example.com"
                  autoComplete="email"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {/* Change Password Section */}
          <div className="space-y-3 border-t border-slate-200 pt-4 text-xs">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                Đổi mật khẩu
              </p>
              <span className="text-[11px] text-slate-400">Để trống nếu không đổi</span>
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-700">Mật khẩu hiện tại</label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type={showOldPassword ? 'text' : 'password'}
                  disabled={submitting}
                  value={oldPassword}
                  onChange={(e) => {
                    setOldPassword(e.target.value);
                    setError(null);
                    setSuccessMessage(null);
                  }}
                  placeholder="Nhập mật khẩu hiện tại"
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-10 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowOldPassword((prev) => !prev)}
                  aria-label={showOldPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute top-2.5 right-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
                >
                  {showOldPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-bold text-slate-700">Mật khẩu mới</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    disabled={submitting}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setError(null);
                      setSuccessMessage(null);
                    }}
                    placeholder="Tối thiểu 6 ký tự"
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-10 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute top-2.5 right-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-700">Xác nhận mật khẩu mới</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    disabled={submitting}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                      setSuccessMessage(null);
                    }}
                    placeholder="Nhập lại mật khẩu mới"
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Feedback Banners */}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Đóng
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
              {submitting ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
