import React from 'react';
import { Building2, Globe, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import { APP_TAB_META } from '../../config/roleConfig';
import { BranchOverviewTab } from './BranchOverviewTab';
import { CourtsAndPricingTab } from './CourtsAndPricingTab';
import { StaffAndAuditTab } from './StaffAndAuditTab';
import { SystemAdminTab } from './SystemAdminTab';

export const ManagerDashboard: React.FC = () => {
  const {
    role,
    roleConfig,
    activeTab,
    assignedFacilities,
    assignedFacilityId,
    setAssignedFacilityId,
    adminFacilityFilter,
    setAdminFacilityFilter,
    facilities,
  } = useSportHub();

  // Guard: only BRANCH_MANAGER and SUPER_ADMIN may access ManagerDashboard
  if (role !== 'BRANCH_MANAGER' && role !== 'SUPER_ADMIN') {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h2 className="mt-3 text-base font-extrabold text-rose-950">
          Không có quyền truy cập bảng quản trị
        </h2>
        <p className="mt-1 text-xs text-rose-800">
          Vai trò hiện tại ({roleConfig.label}) không được phép truy cập khu vực Quản lý cơ sở /
          Quản trị hệ thống.
        </p>
      </div>
    );
  }

  // Strict scope resolution
  const isSingleManaged = roleConfig.facilityScope === 'single_managed';
  const effectiveFacilityId: 'ALL' | string = isSingleManaged
    ? assignedFacilityId
    : adminFacilityFilter;

  const managerScopedFacilities =
    assignedFacilities.length > 0
      ? assignedFacilities.map((af) => {
          const matched = facilities.find((f) => f.id === af.facilityId);
          return {
            id: af.facilityId,
            name: matched?.name ?? af.facilityName,
          };
        })
      : facilities
          .filter((f) => f.id === assignedFacilityId)
          .map((f) => ({ id: f.id, name: f.name }));

  const assignedFacility =
    managerScopedFacilities.find((f) => f.id === assignedFacilityId) ??
    facilities.find((f) => f.id === assignedFacilityId);
  const filteredFacility =
    effectiveFacilityId !== 'ALL'
      ? facilities.find((f) => f.id === effectiveFacilityId)
      : undefined;

  const scopeBadgeText = isSingleManaged
    ? `Phạm vi: Cơ sở quản lý — ${assignedFacility?.name ?? assignedFacilityId}`
    : effectiveFacilityId === 'ALL'
      ? `Phạm vi: Toàn hệ thống (${facilities.length} cơ sở)`
      : `Phạm vi: Chi nhánh ${filteredFacility?.name ?? effectiveFacilityId}`;

  const tabMeta = APP_TAB_META[activeTab];

  return (
    <div className="space-y-5">
      {/* Unified Header with Scope Badge */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                isSingleManaged
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                  : effectiveFacilityId === 'ALL'
                    ? 'bg-violet-50 text-violet-800 ring-1 ring-violet-200'
                    : 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
              }`}
            >
              {isSingleManaged ? (
                <Building2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : effectiveFacilityId === 'ALL' ? (
                <Globe className="h-3.5 w-3.5 text-violet-600" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
              )}
              {scopeBadgeText}
            </span>
            <span className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600">
              {roleConfig.shortLabel}
            </span>
          </div>

          <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {tabMeta.label}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">{roleConfig.description}</p>
        </div>

        {/* Branch Manager restricted dropdown (only when assigned > 1 facility) */}
        {role === 'BRANCH_MANAGER' && managerScopedFacilities.length > 1 && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-500">Cơ sở phụ trách:</label>
            <select
              aria-label="Chọn cơ sở phụ trách"
              value={assignedFacilityId}
              onChange={(e) => setAssignedFacilityId(e.target.value)}
              className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-900 outline-none focus:border-emerald-500"
            >
              {managerScopedFacilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Super Admin quick facility filter (hidden on SYSTEM_ADMIN which is always chain-wide) */}
        {role === 'SUPER_ADMIN' && activeTab !== 'SYSTEM_ADMIN' && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-500">Lọc cơ sở:</label>
            <select
              value={adminFacilityFilter}
              onChange={(e) => setAdminFacilityFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
            >
              <option value="ALL">Toàn hệ thống ({facilities.length} cơ sở)</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Active Admin Tab View */}
      {activeTab === 'BRANCH_OVERVIEW' && (
        <BranchOverviewTab effectiveFacilityId={effectiveFacilityId} />
      )}
      {activeTab === 'COURTS_AND_PRICING' && (
        <CourtsAndPricingTab effectiveFacilityId={effectiveFacilityId} />
      )}
      {activeTab === 'STAFF_AND_AUDIT' && (
        <StaffAndAuditTab effectiveFacilityId={effectiveFacilityId} />
      )}
      {activeTab === 'SYSTEM_ADMIN' && <SystemAdminTab />}
    </div>
  );
};
