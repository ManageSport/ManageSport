import React, { useMemo, useState } from 'react';
import {
  Building2,
  ClipboardList,
  Globe,
  Lock,
  Power,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import { ROLE_CONFIG } from '../../config/roleConfig';
import type { ActivityLog, StaffRole } from '../../types';

interface StaffAndAuditTabProps {
  effectiveFacilityId: 'ALL' | string;
}

type LogFilterCategory = 'ALL' | ActivityLog['category'];

const STAFF_ROLE_OPTIONS: StaffRole[] = ['STAFF', 'BRANCH_MANAGER', 'SUPER_ADMIN'];

export const StaffAndAuditTab: React.FC<StaffAndAuditTabProps> = ({ effectiveFacilityId }) => {
  const {
    role,
    roleConfig,
    assignedFacilityId,
    facilities,
    staffMembers,
    logs,
    isSyncing,
    refreshAllData,
    addStaffMember,
    toggleStaffActive,
    updateStaffRole,
  } = useSportHub();

  const isSuperAdmin = role === 'SUPER_ADMIN';
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await refreshAllData();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Scoped staff list
  const scopedStaff = useMemo(() => {
    if (!isSuperAdmin) {
      // Branch Manager: strictly their own facility, never SUPER_ADMIN
      return staffMembers.filter(
        (s) => s.facilityId === assignedFacilityId && s.role !== 'SUPER_ADMIN'
      );
    }
    if (effectiveFacilityId === 'ALL') {
      return staffMembers;
    }
    return staffMembers.filter((s) => s.facilityId === effectiveFacilityId);
  }, [isSuperAdmin, staffMembers, assignedFacilityId, effectiveFacilityId]);

  // Scoped audit logs
  const [logFilter, setLogFilter] = useState<LogFilterCategory>('ALL');

  const scopedLogs = useMemo(() => {
    const base = !isSuperAdmin
      ? logs.filter((l) => !l.facilityId || l.facilityId === assignedFacilityId)
      : effectiveFacilityId === 'ALL'
        ? logs
        : logs.filter((l) => l.facilityId === effectiveFacilityId);

    if (logFilter === 'ALL') return base;
    return base.filter((l) => l.category === logFilter);
  }, [isSuperAdmin, logs, assignedFacilityId, effectiveFacilityId, logFilter]);

  const scopeLabel = useMemo(() => {
    if (!isSuperAdmin) {
      const fac = facilities.find((f) => f.id === assignedFacilityId);
      return fac ? `Chi nhánh: ${fac.shortName}` : 'Chi nhánh phụ trách';
    }
    if (effectiveFacilityId === 'ALL') {
      return `Toàn hệ thống (${facilities.length} cơ sở)`;
    }
    const fac = facilities.find((f) => f.id === effectiveFacilityId);
    return fac ? `Chi nhánh: ${fac.shortName}` : `Cơ sở #${effectiveFacilityId}`;
  }, [isSuperAdmin, effectiveFacilityId, assignedFacilityId, facilities]);

  // Add staff form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [shiftLabel, setShiftLabel] = useState('Ca sáng (06:00–14:00)');
  const [newRole, setNewRole] = useState<StaffRole>('STAFF');
  const [newFacilityId, setNewFacilityId] = useState<string>(
    effectiveFacilityId === 'ALL' ? facilities[0]?.id ?? 'fac-1' : effectiveFacilityId
  );

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    const finalRole: StaffRole = isSuperAdmin ? newRole : 'STAFF';
    const finalFacilityId =
      finalRole === 'SUPER_ADMIN'
        ? undefined
        : isSuperAdmin
          ? effectiveFacilityId === 'ALL'
            ? newFacilityId
            : effectiveFacilityId
          : assignedFacilityId;

    addStaffMember({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim() || '0900 000 000',
      role: finalRole,
      facilityId: finalFacilityId,
      shiftLabel: shiftLabel.trim() || 'Toàn thời gian',
      active: true,
    });

    setName('');
    setEmail('');
    setPhone('');
  };

  if (!roleConfig.canManageStaff && !roleConfig.canViewAuditLogs) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-extrabold text-rose-900">
          Bạn không có quyền truy cập Nhân sự &amp; Nhật ký hoạt động
        </p>
      </div>
    );
  }

  const roleBadgeClass = (r: StaffRole | ActivityLog['role']) => {
    if (r === 'SUPER_ADMIN') return 'bg-violet-100 text-violet-800';
    if (r === 'BRANCH_MANAGER') return 'bg-amber-100 text-amber-800';
    if (r === 'STAFF') return 'bg-blue-100 text-blue-800';
    if (r === 'CUSTOMER') return 'bg-emerald-100 text-emerald-800';
    return 'bg-slate-100 text-slate-700';
  };

  return (
    <div className="space-y-5">
      {/* Live Scope & Refresh Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Đồng bộ từ TiDB (GET /users &amp; /audit-logs)
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-bold text-slate-700">
            {effectiveFacilityId === 'ALL' && isSuperAdmin ? (
              <Globe className="h-3.5 w-3.5 text-violet-600" />
            ) : (
              <Building2 className="h-3.5 w-3.5 text-blue-600" />
            )}
            {scopeLabel}
          </span>
        </div>

        <button
          type="button"
          disabled={isRefreshing || isSyncing}
          onClick={() => void handleRefresh()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing || isSyncing ? 'animate-spin' : ''}`} />
          {isRefreshing ? 'Đang tải lại...' : 'Làm mới dữ liệu'}
        </button>
      </div>

      {/* Staff Management Section */}
      {roleConfig.canManageStaff && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Add Staff Form */}
          <form
            onSubmit={handleAddStaff}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-4"
          >
            <div>
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <UserPlus className="h-4 w-4 text-blue-600" />
                Thêm nhân sự mới
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isSuperAdmin
                  ? 'Super Admin có thể cấp tài khoản Staff, Branch Manager hoặc Super Admin.'
                  : 'Branch Manager chỉ được thêm tài khoản Nhân viên (Staff) cho cơ sở phụ trách.'}
              </p>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Họ và tên *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Nguyễn Văn An"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="an.nv@sporthub.vn"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Số điện thoại</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0909 xxx xxx"
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Vai trò</label>
                {isSuperAdmin ? (
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as StaffRole)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    {STAFF_ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_CONFIG[r].shortLabel}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-600">
                    <Lock className="h-3.5 w-3.5" />
                    Staff
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Cơ sở trực</label>
                {isSuperAdmin ? (
                  newRole === 'SUPER_ADMIN' ? (
                    <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 font-semibold text-violet-700">
                      Toàn hệ thống
                    </div>
                  ) : (
                    <select
                      value={
                        effectiveFacilityId === 'ALL' ? newFacilityId : effectiveFacilityId
                      }
                      disabled={effectiveFacilityId !== 'ALL'}
                      onChange={(e) => setNewFacilityId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900 disabled:bg-slate-100"
                    >
                      {facilities.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.shortName}
                        </option>
                      ))}
                    </select>
                  )
                ) : (
                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-600">
                    <Lock className="h-3.5 w-3.5" />
                    {facilities.find((f) => f.id === assignedFacilityId)?.shortName ?? 'Cơ sở này'}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Ca trực / Ghi chú</label>
              <input
                type="text"
                value={shiftLabel}
                onChange={(e) => setShiftLabel(e.target.value)}
                placeholder="VD: Ca tối (14:00–23:00)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              <UserPlus className="h-4 w-4" />
              Thêm tài khoản nhân sự
            </button>
          </form>

          {/* Staff Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Users className="h-4 w-4 text-emerald-600" />
                  Danh sách nhân sự ({scopedStaff.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Bật/tắt trạng thái hoạt động ngay lập tức
                  {isSuperAdmin ? ' hoặc điều chỉnh phân quyền chi nhánh' : ''}
                </p>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 pr-3">Nhân sự</th>
                    <th className="px-3 py-2.5">Vai trò &amp; Cơ sở</th>
                    <th className="px-3 py-2.5">Ca làm việc</th>
                    <th className="px-3 py-2.5">Trạng thái</th>
                    <th className="py-2.5 pl-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedStaff.map((st) => {
                    const fac = st.facilityId
                      ? facilities.find((f) => f.id === st.facilityId)
                      : undefined;
                    const canToggle = isSuperAdmin || st.role === 'STAFF';
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-slate-900">{st.name}</p>
                            {st.userId != null && (
                              <span className="tabular-nums rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                #{st.userId}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {st.email} • <span className="tabular-nums">{st.phone}</span>
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          {isSuperAdmin ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <select
                                value={st.role}
                                onChange={(e) =>
                                  updateStaffRole(
                                    st.id,
                                    e.target.value as StaffRole,
                                    st.facilityId ?? facilities[0]?.id
                                  )
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
                              >
                                {STAFF_ROLE_OPTIONS.map((r) => (
                                  <option key={r} value={r}>
                                    {ROLE_CONFIG[r].shortLabel}
                                  </option>
                                ))}
                              </select>
                              {st.role !== 'SUPER_ADMIN' && (
                                <select
                                  value={st.facilityId ?? facilities[0]?.id ?? 'fac-1'}
                                  onChange={(e) =>
                                    updateStaffRole(st.id, st.role, e.target.value)
                                  }
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                  {facilities.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.shortName}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${roleBadgeClass(
                                  st.role
                                )}`}
                              >
                                {ROLE_CONFIG[st.role].shortLabel}
                              </span>
                              {fac && (
                                <span className="text-[11px] font-medium text-slate-500">
                                  {fac.shortName}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {st.shiftLabel || '—'}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              st.active
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                st.active ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            {st.active ? 'Hoạt động' : 'Tạm khóa'}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right">
                          {canToggle ? (
                            <button
                              type="button"
                              onClick={() => toggleStaffActive(st.id)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                                st.active
                                  ? 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              {st.active ? 'Tạm khóa' : 'Kích hoạt'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Quản lý cơ sở</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Section */}
      {roleConfig.canViewAuditLogs && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <ClipboardList className="h-5 w-5 text-blue-600" />
                Nhật ký hoạt động (Audit Log)
              </h2>
              <p className="text-xs text-slate-500">
                Truy vết thao tác đặt sân, check-in, POS, đổi giá và hoàn tiền theo phạm vi quyền
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'BOOKING', label: 'Đặt sân' },
                  { id: 'STAFF', label: 'Trực sân' },
                  { id: 'POS', label: 'POS' },
                  { id: 'MANAGER', label: 'Quản lý' },
                  { id: 'REFUND', label: 'Hoàn cọc' },
                  ...(isSuperAdmin ? [{ id: 'SYSTEM' as const, label: 'Hệ thống' }] : []),
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
                    logFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 max-h-96 space-y-2 overflow-y-auto pr-1">
            {scopedLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                Chưa có bản ghi nhật ký nào khớp bộ lọc trong phạm vi này.
              </p>
            ) : (
              scopedLogs.map((log) => {
                const fac = log.facilityId
                  ? facilities.find((f) => f.id === log.facilityId)
                  : undefined;
                return (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${roleBadgeClass(
                            log.role
                          )}`}
                        >
                          {log.role}
                        </span>
                        <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {log.category}
                        </span>
                        {fac ? (
                          <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            {fac.shortName}
                          </span>
                        ) : (
                          <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">
                            Toàn hệ thống
                          </span>
                        )}
                        {log.entityType && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {log.entityType}
                            {log.entityId != null ? ` #${log.entityId}` : ''}
                          </span>
                        )}
                        <span className="font-bold text-slate-900">{log.action}</span>
                        <span className="text-slate-400">•</span>
                        <span className="font-medium text-slate-600">{log.actor}</span>
                      </div>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        {new Date(log.timestamp).toLocaleString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-600">{log.detail}</p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
