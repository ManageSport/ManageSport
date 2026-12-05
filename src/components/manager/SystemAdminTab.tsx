import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Plus,
  Save,
  Settings2,
  ShieldAlert,
  Star,
  Users,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import { formatVND, getBookingPosTotal } from '../../utils/timeAndPrice';

export const SystemAdminTab: React.FC = () => {
  const {
    role,
    roleConfig,
    facilities,
    courts,
    bookings,
    staffMembers,
    systemPolicy,
    addFacility,
    updateSystemPolicy,
    setAdminFacilityFilter,
    setActiveTab,
  } = useSportHub();

  // New facility form state
  const [facName, setFacName] = useState('');
  const [facShortName, setFacShortName] = useState('');
  const [facDistrict, setFacDistrict] = useState('');
  const [facAddress, setFacAddress] = useState('');
  const [facOpenHour, setFacOpenHour] = useState(6);
  const [facCloseHour, setFacCloseHour] = useState(23);
  const [facRating, setFacRating] = useState(4.8);
  const [isCreatingFacility, setIsCreatingFacility] = useState(false);
  const [facilityError, setFacilityError] = useState<string | null>(null);
  const [facilitySuccess, setFacilitySuccess] = useState<string | null>(null);

  // Policy draft state
  const [freeRefundHours, setFreeRefundHours] = useState(systemPolicy.freeRefundHours);
  const [rescheduleMinHours, setRescheduleMinHours] = useState(systemPolicy.rescheduleMinHours);
  const [maxReschedules, setMaxReschedules] = useState(systemPolicy.maxReschedules);
  const [holdMinutes, setHoldMinutes] = useState(systemPolicy.holdMinutes);

  const branchCards = useMemo(
    () =>
      facilities.map((fac) => {
        const facCourts = courts.filter((c) => c.facilityId === fac.id);
        const facBookings = bookings.filter((b) => b.facilityId === fac.id);
        const validBookings = facBookings.filter(
          (b) => b.status !== 'CANCELLED' && b.status !== 'NO_SHOW'
        );
        const revenue = validBookings.reduce(
          (sum, b) => sum + b.totalCourtAmount + (b.serviceSubtotal ?? getBookingPosTotal(b)),
          0
        );
        const activeStaff = staffMembers.filter(
          (s) => s.facilityId === fac.id && s.active
        ).length;
        const pendingRefunds = facBookings.filter(
          (b) => b.refundStatus === 'PENDING_REFUND'
        ).length;

        return {
          facility: fac,
          courtCount: facCourts.length,
          bookingCount: validBookings.length,
          revenue,
          activeStaff,
          pendingRefunds,
        };
      }),
    [facilities, courts, bookings, staffMembers]
  );

  // Strict SUPER_ADMIN guard
  if (role !== 'SUPER_ADMIN' || !roleConfig.canCreateFacility) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h2 className="mt-3 text-base font-extrabold text-rose-950">
          Truy cập bị từ chối — Chỉ dành cho Quản trị hệ thống (Super Admin)
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-rose-800">
          Tính năng khởi tạo chi nhánh mới và chỉnh sửa chính sách đặt cọc/hủy toàn chuỗi chỉ khả
          dụng với vai trò Super Admin.
        </p>
      </div>
    );
  }

  const handleCreateFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!facName.trim() || !facAddress.trim() || isCreatingFacility) return;
    setFacilityError(null);
    setFacilitySuccess(null);
    setIsCreatingFacility(true);
    try {
      const created = await addFacility({
        name: facName.trim(),
        shortName: facShortName.trim() || facName.trim(),
        district: facDistrict.trim() || 'TP. Hồ Chí Minh',
        address: facAddress.trim(),
        openHour: Math.max(0, Math.min(23, facOpenHour)),
        closeHour: Math.max(1, Math.min(24, facCloseHour)),
        rating: Math.max(1, Math.min(5, facRating)),
      });
      if (!created) {
        setFacilityError(
          'Không thể tạo cơ sở mới trên máy chủ. Kiểm tra lại dữ liệu (giờ mở/đóng cửa) hoặc quyền Super Admin.'
        );
        return;
      }
      setFacilitySuccess(`Đã khởi tạo cơ sở "${created.name}" thành công và lưu lên TiDB Cloud.`);
      setFacName('');
      setFacShortName('');
      setFacDistrict('');
      setFacAddress('');
    } finally {
      setIsCreatingFacility(false);
    }
  };

  const handleSavePolicy = (e: React.FormEvent) => {
    e.preventDefault();
    updateSystemPolicy({
      freeRefundHours: Math.max(1, freeRefundHours),
      rescheduleMinHours: Math.max(1, rescheduleMinHours),
      maxReschedules: Math.max(0, maxReschedules),
      holdMinutes: Math.max(1, holdMinutes),
    });
  };

  const isPolicyDirty =
    freeRefundHours !== systemPolicy.freeRefundHours ||
    rescheduleMinHours !== systemPolicy.rescheduleMinHours ||
    maxReschedules !== systemPolicy.maxReschedules ||
    holdMinutes !== systemPolicy.holdMinutes;

  return (
    <div className="space-y-5">
      {/* Multi-branch Directory Cards */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <Building2 className="h-5 w-5 text-blue-600" />
              Danh mục cơ sở &amp; chi nhánh ({facilities.length})
            </h2>
            <p className="text-xs text-slate-500">
              Theo dõi chỉ số trực tiếp từng cơ sở và chuyển nhanh sang bảng điều hành chi nhánh
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {branchCards.map((item) => (
            <div
              key={item.facility.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-blue-200"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                      {item.facility.district}
                    </span>
                    <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                      {item.facility.name}
                    </h3>
                  </div>
                  <span className="tabular-nums inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {item.facility.rating.toFixed(1)}
                  </span>
                </div>

                <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {item.facility.address}
                </p>

                <div className="mt-2 flex items-center gap-3 text-[11px] font-semibold text-slate-500">
                  <span className="tabular-nums inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    {String(item.facility.openHour).padStart(2, '0')}:00 –{' '}
                    {String(item.facility.closeHour).padStart(2, '0')}:00
                  </span>
                  <span className="tabular-nums inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    {item.activeStaff} nhân sự
                  </span>
                </div>

                {/* Live Metrics Grid */}
                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-400">Số sân</p>
                    <p className="tabular-nums mt-0.5 text-sm font-extrabold text-slate-900">
                      {item.courtCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-400">Đơn đặt</p>
                    <p className="tabular-nums mt-0.5 text-sm font-extrabold text-blue-700">
                      {item.bookingCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-400">Hoàn cọc</p>
                    <p
                      className={`tabular-nums mt-0.5 text-sm font-extrabold ${
                        item.pendingRefunds > 0 ? 'text-rose-600' : 'text-slate-700'
                      }`}
                    >
                      {item.pendingRefunds}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">Doanh thu</p>
                  <p className="tabular-nums text-sm font-extrabold text-emerald-700">
                    {formatVND(item.revenue)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdminFacilityFilter(item.facility.id);
                    setActiveTab('BRANCH_OVERVIEW');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
                >
                  Xem tổng quan
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Row: Create New Branch + Global System Policy */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Create New Facility Form */}
        <form
          onSubmit={(e) => void handleCreateFacility(e)}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-6"
        >
          <div>
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Plus className="h-4 w-4 text-emerald-600" />
              Tạo cơ sở / chi nhánh mới
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Chi nhánh mới sẽ lập tức xuất hiện trong bộ lọc toàn hệ thống và danh mục đặt sân
            </p>
          </div>

          {facilityError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{facilityError}</span>
            </div>
          )}

          {facilitySuccess && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{facilitySuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Tên đầy đủ cơ sở *</label>
              <input
                type="text"
                required
                value={facName}
                onChange={(e) => setFacName(e.target.value)}
                placeholder="VD: SportHub Arena Quận 7"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Tên viết tắt</label>
              <input
                type="text"
                value={facShortName}
                onChange={(e) => setFacShortName(e.target.value)}
                placeholder="VD: SportHub Q7"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Quận / Khu vực</label>
              <input
                type="text"
                value={facDistrict}
                onChange={(e) => setFacDistrict(e.target.value)}
                placeholder="VD: Quận 7, TP.HCM"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Địa chỉ chi tiết *</label>
              <input
                type="text"
                required
                value={facAddress}
                onChange={(e) => setFacAddress(e.target.value)}
                placeholder="VD: 120 Nguyễn Văn Linh, Phú Mỹ Hưng"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Giờ mở cửa</label>
              <input
                type="number"
                min={0}
                max={23}
                value={facOpenHour}
                onChange={(e) => setFacOpenHour(Number(e.target.value))}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Giờ đóng cửa</label>
              <input
                type="number"
                min={1}
                max={24}
                value={facCloseHour}
                onChange={(e) => setFacCloseHour(Number(e.target.value))}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Đánh giá ban đầu</label>
              <input
                type="number"
                step={0.1}
                min={1}
                max={5}
                value={facRating}
                onChange={(e) => setFacRating(Number(e.target.value))}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isCreatingFacility}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isCreatingFacility ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang khởi tạo cơ sở...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Khởi tạo cơ sở mới
              </>
            )}
          </button>
        </form>

        {/* Global System Policy Editor */}
        <form
          onSubmit={handleSavePolicy}
          className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-6"
        >
          <div className="space-y-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Settings2 className="h-4 w-4 text-blue-600" />
                Chính sách cọc &amp; hủy toàn hệ thống
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Áp dụng thống nhất cho toàn bộ quy trình giữ chỗ QR, hoàn cọc và đổi lịch trực tuyến
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="block font-bold text-slate-700">
                  Hủy miễn phí hoàn 100% cọc (giờ)
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Khách hủy trước mốc này được hoàn toàn bộ cọc
                </p>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={freeRefundHours}
                  onChange={(e) => setFreeRefundHours(Number(e.target.value))}
                  className="tabular-nums mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="block font-bold text-slate-700">
                  Đổi lịch tối thiểu trước (giờ)
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Ngưỡng thời gian tối thiểu trước giờ bóng lăn
                </p>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={rescheduleMinHours}
                  onChange={(e) => setRescheduleMinHours(Number(e.target.value))}
                  className="tabular-nums mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="block font-bold text-slate-700">
                  Số lần đổi lịch tối đa / đơn
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Giới hạn số lần khách tự dời lịch trên cổng online
                </p>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={maxReschedules}
                  onChange={(e) => setMaxReschedules(Number(e.target.value))}
                  className="tabular-nums mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="block font-bold text-slate-700">
                  Thời gian giữ chỗ QR (phút)
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Tự động nhả slot nếu khách chưa thanh toán cọc
                </p>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={holdMinutes}
                  onChange={(e) => setHoldMinutes(Number(e.target.value))}
                  className="tabular-nums mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-[11px] text-blue-900">
              <span className="font-bold">Mức đặt cọc hỗ trợ:</span>
              {systemPolicy.depositOptions.map((pct) => (
                <span
                  key={pct}
                  className="tabular-nums rounded-md bg-white px-2 py-0.5 font-extrabold text-blue-700 shadow-2xs"
                >
                  {pct}%
                </span>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={!isPolicyDirty}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            <Save className="h-4 w-4" />
            Lưu chính sách toàn hệ thống
          </button>
        </form>
      </div>
    </div>
  );
};
