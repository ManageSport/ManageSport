import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarCheck2,
  ClipboardCheck,
  Clock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { UserRole } from '../../types';

export const Header: React.FC = () => {
  const { role, setRole, bookings } = useSportHub();
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClock(
        new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const liveCount = bookings.filter((b) => b.status === 'CHECKED_IN').length;
  const pendingRefundCount = bookings.filter((b) => b.refundStatus === 'PENDING_REFUND').length;
  const myActiveCount = bookings.filter(
    (b) => b.isMine && (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN' || b.status === 'HOLDING')
  ).length;

  const roles: {
    id: UserRole;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
    badgeColor?: string;
  }[] = [
    {
      id: 'CUSTOMER',
      label: 'Khách hàng',
      shortLabel: 'Khách',
      icon: <CalendarCheck2 className="h-4 w-4" />,
      badge: myActiveCount > 0 ? myActiveCount : undefined,
      badgeColor: 'bg-emerald-100 text-emerald-700',
    },
    {
      id: 'STAFF',
      label: 'Nhân viên trực sân',
      shortLabel: 'Trực sân & POS',
      icon: <ClipboardCheck className="h-4 w-4" />,
      badge: liveCount > 0 ? liveCount : undefined,
      badgeColor: 'bg-emerald-600 text-white',
    },
    {
      id: 'MANAGER',
      label: 'Quản lý / Chủ sân',
      shortLabel: 'Quản lý',
      icon: <BarChart3 className="h-4 w-4" />,
      badge: pendingRefundCount > 0 ? pendingRefundCount : undefined,
      badgeColor: 'bg-rose-500 text-white',
    },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 text-white shadow-sm shadow-emerald-500/20">
            <Activity className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-extrabold tracking-tight text-slate-900">
                SportHub<span className="text-emerald-600">Pro</span>
              </span>
              <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                Sport-Tech Suite
              </span>
            </div>
            <p className="hidden text-xs text-slate-500 md:block">
              Quản lý & Đặt lịch Sân tập Thể thao Thông minh
            </p>
          </div>
        </div>

        {/* Role Switcher */}
        <nav
          aria-label="Chuyển vai trò"
          className="order-3 flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:order-2 sm:w-auto"
        >
          {roles.map((r) => {
            const active = role === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRole(r.id)}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:flex-none sm:px-3.5 sm:text-sm ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <span className={active ? 'text-emerald-600' : 'text-slate-400'}>{r.icon}</span>
                <span className="hidden lg:inline">{r.label}</span>
                <span className="lg:hidden">{r.shortLabel}</span>
                {r.badge !== undefined && (
                  <span
                    className={`tabular-nums inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${r.badgeColor}`}
                  >
                    {r.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Status & Live Clock */}
        <div className="order-2 flex items-center gap-3 sm:order-3">
          <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 xl:flex">
            <Clock className="h-3.5 w-3.5 text-blue-600" />
            <span className="tabular-nums font-semibold text-slate-800">{clock}</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
            {role === 'CUSTOMER' && (
              <>
                <Users className="h-3.5 w-3.5 text-emerald-600" />
                <span className="font-semibold text-slate-800">Nguyễn Minh Quân</span>
              </>
            )}
            {role === 'STAFF' && (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                <span className="font-semibold text-slate-800">Quầy trực #1</span>
              </>
            )}
            {role === 'MANAGER' && (
              <>
                <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                <span className="font-semibold text-slate-800">Chủ cơ sở</span>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
