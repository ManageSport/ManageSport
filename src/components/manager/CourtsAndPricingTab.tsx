import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Edit3,
  Globe,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Sliders,
  Tag,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { ApiCourtStatus } from '../../services/sportHubApi';
import type { Court, CourtPricing, SportType } from '../../types';
import {
  formatDateVN,
  formatSlotRange,
  formatVND,
  getNext7Days,
  getTodayISO,
  slotToTime,
  SPORT_META,
  TOTAL_SLOTS,
} from '../../utils/timeAndPrice';

interface CourtsAndPricingTabProps {
  effectiveFacilityId: 'ALL' | string;
}

type SubTab = 'COURTS' | 'PRICING' | 'VOUCHERS' | 'BLOCKS';

const SPORT_OPTIONS: SportType[] = ['FOOTBALL', 'BADMINTON', 'PICKLEBALL', 'TENNIS'];

const COURT_STATUS_OPTIONS: Array<{ value: ApiCourtStatus; label: string; badgeClass: string }> = [
  { value: 'ACTIVE', label: 'Hoạt động', badgeClass: 'bg-emerald-100 text-emerald-800' },
  { value: 'MAINTENANCE', label: 'Bảo trì', badgeClass: 'bg-amber-100 text-amber-800' },
  { value: 'INACTIVE', label: 'Tạm ngưng', badgeClass: 'bg-slate-200 text-slate-700' },
];

export const CourtsAndPricingTab: React.FC<CourtsAndPricingTabProps> = ({
  effectiveFacilityId,
}) => {
  const {
    role,
    roleConfig,
    assignedFacilityId,
    facilities,
    courts,
    promoCodes,
    maintenanceBlocks,
    addCourt,
    updateCourt,
    updateCourtPricing,
    addPromoCode,
    removePromoCode,
    addMaintenanceBlock,
    removeMaintenanceBlock,
  } = useSportHub();

  const isSuperAdmin = role === 'SUPER_ADMIN';
  const next7Days = useMemo(() => getNext7Days(), []);
  const todayISO = getTodayISO();

  const [subTab, setSubTab] = useState<SubTab>('COURTS');

  // Scoped data
  const scopedCourts = useMemo(
    () =>
      effectiveFacilityId === 'ALL'
        ? courts
        : courts.filter((c) => c.facilityId === effectiveFacilityId),
    [courts, effectiveFacilityId]
  );

  const scopedBlocks = useMemo(
    () =>
      effectiveFacilityId === 'ALL'
        ? maintenanceBlocks
        : maintenanceBlocks.filter((m) => m.facilityId === effectiveFacilityId),
    [maintenanceBlocks, effectiveFacilityId]
  );

  const scopedPromos = useMemo(() => {
    if (effectiveFacilityId === 'ALL') return promoCodes;
    return promoCodes.filter(
      (p) => !p.facilityId || p.facilityId === effectiveFacilityId
    );
  }, [promoCodes, effectiveFacilityId]);

  // --- Sub-tab 1: Add & Edit Court state ---
  const [newCourtFacilityId, setNewCourtFacilityId] = useState<string>(
    effectiveFacilityId === 'ALL' ? facilities[0]?.id ?? '' : effectiveFacilityId
  );
  const [newCourtName, setNewCourtName] = useState('');
  const [newCourtSport, setNewCourtSport] = useState<SportType>('PICKLEBALL');
  const [newCourtSurface, setNewCourtSurface] = useState('Sân Acrylic chuẩn thi đấu');
  const [newCourtParentId, setNewCourtParentId] = useState('');
  const [newNormalRate, setNewNormalRate] = useState(140000);
  const [newPeakRate, setNewPeakRate] = useState(200000);
  const [newLightingRate, setNewLightingRate] = useState(30000);
  const [isAddingCourt, setIsAddingCourt] = useState(false);
  const [courtError, setCourtError] = useState<string | null>(null);

  // Inline edit court state
  const [editingCourtId, setEditingCourtId] = useState<string | null>(null);
  const [editCourtName, setEditCourtName] = useState('');
  const [editCourtStatus, setEditCourtStatus] = useState<ApiCourtStatus>('ACTIVE');
  const [updatingCourtId, setUpdatingCourtId] = useState<string | null>(null);

  const resolvedNewCourtFacilityId =
    effectiveFacilityId === 'ALL'
      ? facilities.some((f) => f.id === newCourtFacilityId)
        ? newCourtFacilityId
        : facilities[0]?.id ?? ''
      : effectiveFacilityId;

  const parentCourtCandidates = useMemo(
    () =>
      courts.filter(
        (c) => c.facilityId === resolvedNewCourtFacilityId && !c.parentCourtId
      ),
    [courts, resolvedNewCourtFacilityId]
  );

  const handleAddCourt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourtName.trim() || !resolvedNewCourtFacilityId || isAddingCourt) return;
    setCourtError(null);
    setIsAddingCourt(true);
    try {
      const created = await addCourt({
        facilityId: resolvedNewCourtFacilityId,
        name: newCourtName.trim(),
        sport: newCourtSport,
        surfaceLabel: newCourtSurface.trim() || 'Mặt sân tiêu chuẩn',
        parentCourtId: newCourtParentId || undefined,
        pricing: {
          normalRatePerHour: Math.max(0, newNormalRate),
          peakRatePerHour: Math.max(0, newPeakRate),
          lightingSurchargePerHour: Math.max(0, newLightingRate),
        },
      });
      if (!created) {
        setCourtError(
          'Không thể tạo sân mới. Vui lòng kiểm tra quyền truy cập (403) hoặc trùng tên sân (409).'
        );
        return;
      }
      setNewCourtName('');
      setNewCourtParentId('');
    } finally {
      setIsAddingCourt(false);
    }
  };

  const startEditCourt = (court: Court) => {
    setCourtError(null);
    setEditingCourtId(court.id);
    setEditCourtName(court.name);
    setEditCourtStatus(court.status ?? 'ACTIVE');
  };

  const handleSaveCourtEdit = async (courtId: string) => {
    if (!editCourtName.trim() || updatingCourtId !== null) return;
    setCourtError(null);
    setUpdatingCourtId(courtId);
    try {
      const updated = await updateCourt(courtId, {
        name: editCourtName.trim(),
        status: editCourtStatus,
      });
      if (!updated) {
        setCourtError('Không thể cập nhật thông tin sân. Kiểm tra quyền (403) hoặc trùng tên.');
        return;
      }
      setEditingCourtId(null);
    } finally {
      setUpdatingCourtId(null);
    }
  };

  const handleQuickCourtStatus = async (court: Court, nextStatus: ApiCourtStatus) => {
    if (updatingCourtId !== null || (court.status ?? 'ACTIVE') === nextStatus) return;
    setCourtError(null);
    setUpdatingCourtId(court.id);
    try {
      const updated = await updateCourt(court.id, { status: nextStatus });
      if (!updated) {
        setCourtError('Không thể cập nhật trạng thái sân.');
      }
    } finally {
      setUpdatingCourtId(null);
    }
  };

  // --- Sub-tab 2: Dynamic Pricing state ---
  const [editingPricing, setEditingPricing] = useState<Record<string, CourtPricing>>({});
  const [savingPricingCourtId, setSavingPricingCourtId] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);

  const getDraftPricing = (courtId: string, fallback: CourtPricing): CourtPricing =>
    editingPricing[courtId] ?? fallback;

  const handlePricingChange = (
    courtId: string,
    fallback: CourtPricing,
    field: keyof CourtPricing,
    value: number
  ) => {
    setPricingError(null);
    const current = getDraftPricing(courtId, fallback);
    setEditingPricing((prev) => ({
      ...prev,
      [courtId]: { ...current, [field]: Math.max(0, value) },
    }));
  };

  const handleSavePricing = async (courtId: string, fallback: CourtPricing) => {
    if (savingPricingCourtId !== null) return;
    const draft = getDraftPricing(courtId, fallback);
    setPricingError(null);
    setSavingPricingCourtId(courtId);
    try {
      const res = await updateCourtPricing(courtId, draft);
      if (!res.ok) {
        setPricingError(
          res.error || 'Không thể lưu bảng giá (xung đột khung giờ quy tắc giá hoặc không đủ quyền).'
        );
        return;
      }
      setEditingPricing((prev) => {
        const next = { ...prev };
        delete next[courtId];
        return next;
      });
    } finally {
      setSavingPricingCourtId(null);
    }
  };

  // --- Sub-tab 3: Vouchers state ---
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDescInput, setPromoDescInput] = useState('');
  const [promoType, setPromoType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [promoValue, setPromoValue] = useState(15);
  const [promoMinAmount, setPromoMinAmount] = useState(200000);
  const [promoScope, setPromoScope] = useState<'GLOBAL' | string>(
    isSuperAdmin ? 'GLOBAL' : assignedFacilityId
  );
  const [promoError, setPromoError] = useState('');
  const [isAddingPromo, setIsAddingPromo] = useState(false);
  const [deletingPromoCode, setDeletingPromoCode] = useState<string | null>(null);

  const handleAddPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingPromo) return;
    setPromoError('');
    const targetFacilityId = isSuperAdmin
      ? promoScope === 'GLOBAL'
        ? undefined
        : promoScope
      : assignedFacilityId;

    setIsAddingPromo(true);
    try {
      const res = await addPromoCode({
        code: promoCodeInput.trim().toUpperCase(),
        description: promoDescInput.trim() || 'Ưu đãi đặt sân trực tuyến',
        type: promoType,
        value: Math.max(1, promoValue),
        minAmount: promoMinAmount > 0 ? promoMinAmount : undefined,
        facilityId: targetFacilityId,
      });
      if (!res.ok) {
        setPromoError(res.error || 'Không thể tạo mã khuyến mãi.');
        return;
      }
      setPromoCodeInput('');
      setPromoDescInput('');
    } finally {
      setIsAddingPromo(false);
    }
  };

  const handleRemovePromo = async (code: string) => {
    if (deletingPromoCode !== null) return;
    setPromoError('');
    setDeletingPromoCode(code);
    try {
      const res = await removePromoCode(code);
      if (!res.ok) {
        setPromoError(res.error || 'Không thể xóa mã khuyến mãi.');
      }
    } finally {
      setDeletingPromoCode(null);
    }
  };

  // --- Sub-tab 4: Court Blocks state ---
  const [lockCourtId, setLockCourtId] = useState<string>('');
  const [lockDate, setLockDate] = useState(todayISO);
  const [lockStartSlot, setLockStartSlot] = useState(16);
  const [lockSlotCount, setLockSlotCount] = useState(3);
  const [lockType, setLockType] = useState<'MAINTENANCE' | 'EVENT'>('MAINTENANCE');
  const [lockReason, setLockReason] = useState('Bảo dưỡng mặt sân định kỳ');
  const [isCreatingBlock, setIsCreatingBlock] = useState(false);
  const [deletingBlockId, setDeletingBlockId] = useState<string | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);

  const activeLockCourtId =
    scopedCourts.some((c) => c.id === lockCourtId)
      ? lockCourtId
      : scopedCourts[0]?.id ?? '';

  const handleCreateLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingBlock) return;
    const court = scopedCourts.find((c) => c.id === activeLockCourtId);
    if (!court) return;
    setBlockError(null);
    setIsCreatingBlock(true);
    try {
      const res = await addMaintenanceBlock({
        facilityId: court.facilityId,
        courtId: court.id,
        date: lockDate,
        startSlot: lockStartSlot,
        slotCount: lockSlotCount,
        type: lockType,
        reason: lockReason.trim() || 'Khóa sân nội bộ',
      });
      if (!res.ok) {
        setBlockError(
          res.error ||
            'Không thể tạo lịch khóa sân (xung đột với lịch đặt sân hiện có hoặc không có quyền).'
        );
        return;
      }
      setLockReason('');
    } finally {
      setIsCreatingBlock(false);
    }
  };

  const handleRemoveBlock = async (blockId: string) => {
    if (deletingBlockId !== null) return;
    setBlockError(null);
    setDeletingBlockId(blockId);
    try {
      const res = await removeMaintenanceBlock(blockId);
      if (!res.ok) {
        setBlockError(res.error || 'Không thể mở khóa khung giờ này.');
      }
    } finally {
      setDeletingBlockId(null);
    }
  };

  if (!roleConfig.canManagePricingAndCourts) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-extrabold text-rose-900">
          Bạn không có quyền quản lý sân, bảng giá và khuyến mãi
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-tab bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              {
                id: 'COURTS',
                label: `Danh mục sân & Sân ghép (${scopedCourts.length})`,
                icon: LayoutGrid,
              },
              {
                id: 'PRICING',
                label: 'Bảng giá động (pricing_rules)',
                icon: Sliders,
              },
              {
                id: 'VOUCHERS',
                label: `Khuyến mãi (${scopedPromos.length})`,
                icon: Tag,
              },
              {
                id: 'BLOCKS',
                label: `Khóa sân (${scopedBlocks.length})`,
                icon: Wrench,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: COURTS & LINKED COURTS */}
      {subTab === 'COURTS' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Add Court Form */}
          <form
            onSubmit={(e) => void handleAddCourt(e)}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-4"
          >
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Thêm sân mới vào cơ sở</h2>
              <p className="text-[11px] text-slate-500">
                Sân mới xuất hiện ngay trên lưới lịch khách hàng &amp; quầy vận hành
              </p>
            </div>

            {courtError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{courtError}</span>
              </div>
            )}

            {effectiveFacilityId === 'ALL' && isSuperAdmin && (
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Thuộc cơ sở</label>
                <select
                  value={resolvedNewCourtFacilityId}
                  onChange={(e) => {
                    setNewCourtFacilityId(e.target.value);
                    setNewCourtParentId('');
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900"
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Tên sân *</label>
              <input
                type="text"
                required
                disabled={isAddingCourt}
                value={newCourtName}
                onChange={(e) => setNewCourtName(e.target.value)}
                placeholder="VD: Pickleball P4, Sân 5C..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500 disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Bộ môn</label>
                <select
                  disabled={isAddingCourt}
                  value={newCourtSport}
                  onChange={(e) => setNewCourtSport(e.target.value as SportType)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  {SPORT_OPTIONS.map((sp) => (
                    <option key={sp} value={sp}>
                      {SPORT_META[sp].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">
                  Sân ghép cha (tuỳ chọn)
                </label>
                <select
                  disabled={isAddingCourt}
                  value={newCourtParentId}
                  onChange={(e) => setNewCourtParentId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  <option value="">Độc lập</option>
                  {parentCourtCandidates.map((pc) => (
                    <option key={pc.id} value={pc.id}>
                      Con của {pc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Mô tả mặt sân</label>
              <input
                type="text"
                disabled={isAddingCourt}
                value={newCourtSurface}
                onChange={(e) => setNewCourtSurface(e.target.value)}
                placeholder="VD: Cỏ nhân tạo FIFA, Thảm Yonex..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Giá thường</label>
                <input
                  type="number"
                  step={10000}
                  disabled={isAddingCourt}
                  value={newNormalRate}
                  onChange={(e) => setNewNormalRate(Number(e.target.value))}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2 py-2 font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Giờ vàng</label>
                <input
                  type="number"
                  step={10000}
                  disabled={isAddingCourt}
                  value={newPeakRate}
                  onChange={(e) => setNewPeakRate(Number(e.target.value))}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2 py-2 font-semibold text-amber-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Phụ phí đèn</label>
                <input
                  type="number"
                  step={10000}
                  disabled={isAddingCourt}
                  value={newLightingRate}
                  onChange={(e) => setNewLightingRate(Number(e.target.value))}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2 py-2 font-semibold text-blue-800"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isAddingCourt || !resolvedNewCourtFacilityId}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAddingCourt ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tạo sân...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Tạo sân mới
                </>
              )}
            </button>
          </form>

          {/* Court Directory List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
            <h2 className="text-sm font-extrabold text-slate-900">
              Danh sách sân trong phạm vi ({scopedCourts.length} sân)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Hiển thị trạng thái liên kết sân ghép (sân cha ↔ sân con) và hỗ trợ sửa tên / chuyển
              trạng thái trực tiếp
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {scopedCourts.map((c) => {
                const sm = SPORT_META[c.sport] ?? SPORT_META.FOOTBALL;
                const fac = facilities.find((f) => f.id === c.facilityId);
                const parentCourt = c.parentCourtId
                  ? courts.find((p) => p.id === c.parentCourtId)
                  : undefined;
                const childCourts = c.childCourtIds?.length
                  ? courts.filter((ch) => c.childCourtIds?.includes(ch.id))
                  : [];
                const isEditing = editingCourtId === c.id;
                const isUpdatingThis = updatingCourtId === c.id;
                const currentStatus = (c.status ?? 'ACTIVE') as ApiCourtStatus;
                const statusMeta =
                  COURT_STATUS_OPTIONS.find((opt) => opt.value === currentStatus) ??
                  COURT_STATUS_OPTIONS[0];

                return (
                  <div
                    key={c.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs"
                  >
                    <div>
                      {isEditing ? (
                        <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2.5">
                          <input
                            type="text"
                            value={editCourtName}
                            disabled={isUpdatingThis}
                            onChange={(e) => setEditCourtName(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <select
                              value={editCourtStatus}
                              disabled={isUpdatingThis}
                              onChange={(e) =>
                                setEditCourtStatus(e.target.value as ApiCourtStatus)
                              }
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-800"
                            >
                              {COURT_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isUpdatingThis}
                                onClick={() => setEditingCourtId(null)}
                                className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-slate-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isUpdatingThis || !editCourtName.trim()}
                                onClick={() => void handleSaveCourtEdit(c.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                              >
                                {isUpdatingThis ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Check className="h-3 w-3" />
                                )}
                                Lưu
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-extrabold text-slate-900">{c.name}</p>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">{c.surfaceLabel}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${sm.badgeBg} ${sm.badgeText}`}
                            >
                              {sm.label}
                            </span>
                            <button
                              type="button"
                              disabled={updatingCourtId !== null}
                              title="Chỉnh sửa tên hoặc trạng thái sân"
                              onClick={() => startEditCourt(c)}
                              className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
                            >
                              {isUpdatingThis ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Edit3 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {effectiveFacilityId === 'ALL' && fac && (
                        <p className="mt-1.5 text-[11px] font-semibold text-blue-700">
                          {fac.shortName}
                        </p>
                      )}

                      {/* Parent/Child linkage badges */}
                      {(parentCourt || childCourts.length > 0) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {childCourts.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                              <Link2 className="h-3 w-3" />
                              Sân ghép cha ({childCourts.map((ch) => ch.name).join(' + ')})
                            </span>
                          )}
                          {parentCourt && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                              <Link2 className="h-3 w-3" />
                              Sân con của {parentCourt.name}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Quick status toggle pills */}
                      {!isEditing && (
                        <div className="mt-2.5 flex items-center gap-1">
                          {COURT_STATUS_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={updatingCourtId !== null || currentStatus === opt.value}
                              onClick={() => void handleQuickCourtStatus(c, opt.value)}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                                currentStatus === opt.value
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-600">
                      <span>
                        Thường:{' '}
                        <strong className="tabular-nums text-slate-900">
                          {formatVND(c.pricing?.normalRatePerHour ?? 0)}
                        </strong>
                      </span>
                      <span>
                        Vàng:{' '}
                        <strong className="tabular-nums text-amber-700">
                          {formatVND(c.pricing?.peakRatePerHour ?? 0)}
                        </strong>
                      </span>
                      <span>
                        Đèn:{' '}
                        <strong className="tabular-nums text-blue-700">
                          +{formatVND(c.pricing?.lightingSurchargePerHour ?? 0)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DYNAMIC PRICING */}
      {subTab === 'PRICING' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Bảng giá động theo sân (pricing_rules)
            </h2>
            <p className="text-xs text-slate-500">
              Chỉnh sửa trực tiếp giá giờ thường, giờ vàng (17:00–21:00) và phụ phí đèn (≥18:00).
              Lưu xong áp dụng ngay lên cổng đặt sân.
            </p>
          </div>

          {pricingError && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{pricingError}</span>
              <button
                type="button"
                onClick={() => setPricingError(null)}
                className="text-rose-500 hover:text-rose-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3">Sân tập</th>
                  <th className="px-3 py-2.5">Bộ môn</th>
                  <th className="px-3 py-2.5">Giờ thường (đ/giờ)</th>
                  <th className="px-3 py-2.5">Giờ vàng 17–21h (đ/giờ)</th>
                  <th className="px-3 py-2.5">Phụ phí đèn ≥18h (đ/giờ)</th>
                  <th className="py-2.5 pl-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scopedCourts.map((c) => {
                  const draft = getDraftPricing(c.id, c.pricing);
                  const isDirty = Boolean(editingPricing[c.id]);
                  const isSavingThis = savingPricingCourtId === c.id;
                  const sm = SPORT_META[c.sport];
                  const fac = facilities.find((f) => f.id === c.facilityId);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-slate-900">{c.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {effectiveFacilityId === 'ALL' && fac ? `${fac.shortName} • ` : ''}
                          {c.surfaceLabel}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sm.badgeBg} ${sm.badgeText}`}
                        >
                          {sm.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          disabled={isSavingThis}
                          value={draft.normalRatePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'normalRatePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900 outline-none focus:border-blue-500"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          disabled={isSavingThis}
                          value={draft.peakRatePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'peakRatePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-amber-800 outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          step={10000}
                          disabled={isSavingThis}
                          value={draft.lightingSurchargePerHour}
                          onChange={(e) =>
                            handlePricingChange(
                              c.id,
                              c.pricing,
                              'lightingSurchargePerHour',
                              Number(e.target.value)
                            )
                          }
                          className="tabular-nums w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-blue-800 outline-none focus:border-blue-500"
                        />
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          disabled={!isDirty || savingPricingCourtId !== null}
                          onClick={() => void handleSavePricing(c.id, c.pricing)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                        >
                          {isSavingThis ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Đang lưu...
                            </>
                          ) : (
                            <>
                              <Save className="h-3.5 w-3.5" />
                              Lưu giá
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: VOUCHERS */}
      {subTab === 'VOUCHERS' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Create Voucher Form */}
          <form
            onSubmit={(e) => void handleAddPromo(e)}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs lg:col-span-5"
          >
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Tạo mã khuyến mãi mới</h2>
              <p className="text-[11px] text-slate-500">
                {isSuperAdmin
                  ? 'Super Admin có thể tạo mã áp dụng toàn hệ thống hoặc riêng cho từng chi nhánh.'
                  : 'Quản lý cơ sở chỉ được tạo và xóa mã khuyến mãi áp dụng cho cơ sở của mình.'}
              </p>
            </div>

            {promoError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{promoError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Mã voucher *</label>
                <input
                  type="text"
                  required
                  disabled={isAddingPromo}
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                  placeholder="VD: MORNING20"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold uppercase text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Phạm vi áp dụng</label>
                {isSuperAdmin ? (
                  <select
                    disabled={isAddingPromo}
                    value={promoScope}
                    onChange={(e) => setPromoScope(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                  >
                    <option value="GLOBAL">Toàn hệ thống</option>
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        Riêng {f.shortName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-600">
                    <Lock className="h-3.5 w-3.5" />
                    {facilities.find((f) => f.id === assignedFacilityId)?.shortName ?? 'Cơ sở này'}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Mô tả ưu đãi</label>
              <input
                type="text"
                disabled={isAddingPromo}
                value={promoDescInput}
                onChange={(e) => setPromoDescInput(e.target.value)}
                placeholder="VD: Giảm 15% khung giờ thấp điểm buổi trưa"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Loại giảm</label>
                <select
                  disabled={isAddingPromo}
                  value={promoType}
                  onChange={(e) => setPromoType(e.target.value as 'PERCENT' | 'FIXED')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  <option value="PERCENT">Phần trăm (%)</option>
                  <option value="FIXED">Tiền mặt (đ)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">
                  {promoType === 'PERCENT' ? 'Mức giảm (%)' : 'Số tiền (đ)'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={promoType === 'PERCENT' ? 100 : undefined}
                  step={promoType === 'PERCENT' ? 5 : 10000}
                  disabled={isAddingPromo}
                  value={promoValue}
                  onChange={(e) => setPromoValue(Number(e.target.value))}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Đơn tối thiểu</label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  disabled={isAddingPromo}
                  value={promoMinAmount}
                  onChange={(e) => setPromoMinAmount(Number(e.target.value))}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isAddingPromo}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAddingPromo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang phát hành...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Phát hành mã khuyến mãi
                </>
              )}
            </button>
          </form>

          {/* Voucher List */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
            <h2 className="text-sm font-extrabold text-slate-900">
              Danh sách voucher khả dụng ({scopedPromos.length})
            </h2>
            <div className="space-y-2.5">
              {scopedPromos.map((p) => {
                const isGlobal = !p.facilityId;
                const fac = p.facilityId
                  ? facilities.find((f) => f.id === p.facilityId)
                  : undefined;
                const canDelete = isSuperAdmin || (!isGlobal && p.facilityId === assignedFacilityId);
                const isDeletingThis = deletingPromoCode === p.code;

                return (
                  <div
                    key={p.voucherId ?? p.code}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 font-extrabold tracking-wide text-white">
                          {p.code}
                        </span>
                        <span className="tabular-nums rounded-md bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                          {p.type === 'PERCENT' ? `-${p.value}%` : `-${formatVND(p.value)}`}
                        </span>
                        {isGlobal ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                            <Globe className="h-3 w-3" />
                            Toàn hệ thống
                          </span>
                        ) : (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            Chi nhánh: {fac?.shortName ?? p.facilityId}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-medium text-slate-700">{p.description}</p>
                      {p.minAmount && p.minAmount > 0 && (
                        <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                          Đơn tối thiểu: {formatVND(p.minAmount)}
                        </p>
                      )}
                    </div>

                    {canDelete ? (
                      <button
                        type="button"
                        disabled={deletingPromoCode !== null}
                        onClick={() => void handleRemovePromo(p.code)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Xóa mã
                      </button>
                    ) : (
                      <span
                        title="Chỉ Super Admin mới được xóa mã toàn hệ thống"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-500"
                      >
                        <Lock className="h-3 w-3" />
                        Chỉ xem
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: COURT BLOCKS */}
      {subTab === 'BLOCKS' && (
        <div className="grid grid-cols-1 gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:grid-cols-12">
          {/* Add lock form */}
          <form
            onSubmit={(e) => void handleCreateLock(e)}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs lg:col-span-5"
          >
            <p className="text-sm font-extrabold text-slate-900">Tạo lịch khóa sân mới</p>

            {blockError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 font-semibold text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="flex-1">{blockError}</span>
                <button
                  type="button"
                  onClick={() => setBlockError(null)}
                  className="text-rose-500 hover:text-rose-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Chọn sân</label>
                <select
                  disabled={isCreatingBlock}
                  value={activeLockCourtId}
                  onChange={(e) => {
                    setLockCourtId(e.target.value);
                    setBlockError(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  {scopedCourts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({SPORT_META[c.sport].label})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Ngày khóa</label>
                <select
                  disabled={isCreatingBlock}
                  value={lockDate}
                  onChange={(e) => {
                    setLockDate(e.target.value);
                    setBlockError(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  {next7Days.map((d) => (
                    <option key={d.iso} value={d.iso}>
                      {formatDateVN(d.iso)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Bắt đầu</label>
                <select
                  disabled={isCreatingBlock}
                  value={lockStartSlot}
                  onChange={(e) => {
                    setLockStartSlot(Number(e.target.value));
                    setBlockError(null);
                  }}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  {Array.from({ length: TOTAL_SLOTS - 1 }, (_, i) => i).map((s) => (
                    <option key={s} value={s}>
                      {slotToTime(s)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Thời lượng</label>
                <select
                  disabled={isCreatingBlock}
                  value={lockSlotCount}
                  onChange={(e) => {
                    setLockSlotCount(Number(e.target.value));
                    setBlockError(null);
                  }}
                  className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  {[2, 3, 4, 6].map((cnt) => (
                    <option key={cnt} value={cnt}>
                      {cnt * 30} phút
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-600">Loại khóa</label>
                <select
                  disabled={isCreatingBlock}
                  value={lockType}
                  onChange={(e) => setLockType(e.target.value as 'MAINTENANCE' | 'EVENT')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-slate-900"
                >
                  <option value="MAINTENANCE">Bảo trì</option>
                  <option value="EVENT">Sự kiện</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-600">Lý do</label>
              <input
                type="text"
                disabled={isCreatingBlock}
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
                placeholder="VD: Thay lưới cầu môn, Giải đấu nội bộ..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-900 outline-none focus:border-rose-400"
              />
            </div>

            <button
              type="submit"
              disabled={!activeLockCourtId || isCreatingBlock}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isCreatingBlock ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tạo lịch khóa...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  Thêm lịch khóa sân
                </>
              )}
            </button>
          </form>

          {/* Active locks list */}
          <div className="space-y-2.5 lg:col-span-7">
            <p className="text-sm font-extrabold text-slate-900">
              Danh sách khung giờ đang khóa ({scopedBlocks.length})
            </p>
            {scopedBlocks.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                Hiện không có khung giờ nào bị khóa bảo trì hoặc sự kiện trong phạm vi này.
              </p>
            ) : (
              <div className="space-y-2">
                {scopedBlocks.map((mb) => {
                  const court = courts.find((c) => c.id === mb.courtId);
                  const fac = facilities.find((f) => f.id === mb.facilityId);
                  const isDeletingThis = deletingBlockId === mb.id;
                  return (
                    <div
                      key={mb.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            {mb.type === 'EVENT' ? 'SỰ KIỆN' : 'BẢO TRÌ'}
                          </span>
                          <span className="font-extrabold text-slate-900">
                            {court?.name ?? mb.courtName ?? `Sân #${mb.courtId}`}
                          </span>
                          {effectiveFacilityId === 'ALL' && fac && (
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              {fac.shortName}
                            </span>
                          )}
                          <span className="tabular-nums font-bold text-rose-800">
                            {formatSlotRange(mb.startSlot, mb.slotCount)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-700">
                          {formatDateVN(mb.date)} — {mb.reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={deletingBlockId !== null}
                        onClick={() => void handleRemoveBlock(mb.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Mở khóa
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
