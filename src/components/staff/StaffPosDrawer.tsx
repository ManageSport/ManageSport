import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Coffee,
  Loader2,
  Minus,
  Package,
  Plus,
  Radio,
  ReceiptText,
  ShoppingBag,
  Sparkles,
  UserX,
  X,
} from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';
import type { ApiPaymentProvider } from '../../services/sportHubApi';
import type { Booking } from '../../types';
import {
  formatDuration,
  formatSlotRange,
  formatVND,
  getBookingPosTotal,
} from '../../utils/timeAndPrice';
import { InvoiceModal } from './InvoiceModal';

interface StaffPosDrawerProps {
  booking: Booking | null;
  onClose: () => void;
}

const CHECKOUT_PROVIDERS: Array<{ id: ApiPaymentProvider; label: string }> = [
  { id: 'CASH', label: 'Tiền mặt' },
  { id: 'VIETQR', label: 'VietQR' },
  { id: 'MOMO', label: 'MoMo' },
  { id: 'VNPAY', label: 'VNPay' },
];

export const StaffPosDrawer: React.FC<StaffPosDrawerProps> = ({ booking, onClose }) => {
  const {
    roleConfig,
    courts,
    facilities,
    posProducts,
    fetchBookingDetail,
    checkInBooking,
    markNoShow,
    moveBookingCourt,
    extendBooking,
    addPosItem,
    removePosItem,
    checkoutBooking,
  } = useSportHub();

  const [posCategory, setPosCategory] = useState<'ALL' | 'DRINK' | 'RENTAL' | 'EQUIPMENT'>('ALL');
  const [showMoveSelect, setShowMoveSelect] = useState(false);
  const [showInvoice, setShowInvoice] = useState(false);
  const [checkoutProvider, setCheckoutProvider] = useState<ApiPaymentProvider>('CASH');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadedBookingId, setLoadedBookingId] = useState<string | null>(null);
  const [drawerBookingId, setDrawerBookingId] = useState<string | null>(booking?.id ?? null);

  if (booking && booking.id !== drawerBookingId) {
    setDrawerBookingId(booking.id);
    setShowMoveSelect(false);
    setShowInvoice(false);
    setActionError(null);
  }

  const activeBookingId = booking?.id ?? null;

  // Load real booking detail (including TiDB posItems with serviceItemId) whenever selected booking changes
  useEffect(() => {
    if (!activeBookingId) return;
    let cancelled = false;
    void fetchBookingDetail(activeBookingId).finally(() => {
      if (!cancelled) {
        setLoadedBookingId(activeBookingId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeBookingId, fetchBookingDetail]);

  const isLoadingDetail = Boolean(activeBookingId) && loadedBookingId !== activeBookingId;

  const facilityProducts = useMemo(() => {
    if (!booking) return [];
    const scoped = posProducts.filter(
      (p) => (!p.facilityId || p.facilityId === booking.facilityId) && p.isActive !== false
    );
    return scoped.length > 0 ? scoped : posProducts.filter((p) => p.isActive !== false);
  }, [posProducts, booking]);

  const filteredProducts = useMemo(
    () =>
      posCategory === 'ALL'
        ? facilityProducts
        : facilityProducts.filter((p) => p.category === posCategory),
    [facilityProducts, posCategory]
  );

  if (
    !booking ||
    booking.status === 'NO_SHOW' ||
    booking.status === 'CANCELLED' ||
    booking.status === 'COMPLETED'
  ) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <ShoppingBag className="h-10 w-10 text-slate-300" />
        <p className="mt-3 text-sm font-bold text-slate-700">
          Chưa chọn đơn điều phối / POS
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Bấm vào một khung giờ đã đặt hoặc đang chơi (Live) trên lưới để Check-in, đánh dấu
          No-show, đổi sân, gia hạn giờ, gọi nước/thuê đồ POS và xuất hóa đơn Check-out.
        </p>
      </div>
    );
  }

  const isBusy = busyAction !== null;
  const court = courts.find((c) => c.id === booking.courtId);
  const facility = facilities.find((f) => f.id === booking.facilityId);
  const compatibleCourts = courts.filter(
    (c) =>
      court &&
      c.facilityId === court.facilityId &&
      c.sport === court.sport &&
      c.id !== court.id
  );

  const posTotal =
    booking.posItems.length > 0
      ? getBookingPosTotal(booking)
      : (booking.serviceSubtotal ?? 0);
  const grandTotal = booking.grandTotal ?? booking.totalCourtAmount + posTotal;
  const amountDue = booking.remainingAmount ?? Math.max(0, grandTotal - booking.depositPaid);

  const runAction = async (
    actionKey: string,
    fn: () => Promise<{ ok: boolean; error?: string }>,
    onSuccess?: () => void
  ) => {
    if (busyAction !== null) return;
    setActionError(null);
    setBusyAction(actionKey);
    try {
      const res = await fn();
      if (!res.ok) {
        setActionError(res.error ?? 'Thao tác không thành công.');
      } else {
        onSuccess?.();
      }
    } catch {
      setActionError('Có lỗi kết nối máy chủ. Vui lòng thử lại.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckIn = () =>
    runAction('checkin', () => checkInBooking(booking.id));

  const handleMarkNoShow = () =>
    runAction('noshow', () => markNoShow(booking.id), () => onClose());

  const handleExtend = (extraSlots: number) =>
    runAction(`extend-${extraSlots}`, () => extendBooking(booking.id, extraSlots));

  const handleMove = (targetCourtId: string) =>
    runAction(
      `move-${targetCourtId}`,
      () => moveBookingCourt(booking.id, targetCourtId),
      () => setShowMoveSelect(false)
    );

  const handleAddPosItem = (productId: string) =>
    runAction(`pos-add-${productId}`, () => addPosItem(booking.id, productId));

  const handleRemovePosItem = (itemKey: string) =>
    runAction(`pos-del-${itemKey}`, () => removePosItem(booking.id, itemKey));

  const handleCheckout = async () => {
    await runAction(
      'checkout',
      () => checkoutBooking(booking.id, checkoutProvider),
      () => {
        setShowInvoice(false);
        onClose();
      }
    );
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Drawer Header */}
      <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50/80 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-extrabold text-white">
              {booking.code}
            </span>
            {booking.status === 'CHECKED_IN' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                <Radio className="h-3 w-3 animate-pulse" />
                Đang chơi (Live)
              </span>
            ) : booking.status === 'CONFIRMED' ? (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                Đã đặt
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                Giữ chỗ 10p
              </span>
            )}
            {isLoadingDetail && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang tải POS...
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
            {court?.name ?? booking.courtName ?? `Sân #${booking.courtId}`} — {booking.customerName}
          </h3>
          <p className="tabular-nums text-xs font-medium text-slate-500">
            {formatSlotRange(booking.startSlot, booking.slotCount)} (
            {formatDuration(booking.slotCount)}) • {booking.customerPhone}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Inline Error Banner */}
      {actionError && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Quick Onsite Actions */}
      <div className="space-y-2.5 border-b border-slate-200 p-4">
        <div className="flex flex-wrap gap-2">
          {booking.status === 'CONFIRMED' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleCheckIn()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === 'checkin' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Check-in vào sân
            </button>
          )}
          {booking.status === 'CONFIRMED' && roleConfig.canMarkNoShow && (
            <button
              type="button"
              disabled={isBusy}
              title="Đánh dấu khách không đến sau giờ quy định"
              onClick={() => void handleMarkNoShow()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === 'noshow' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserX className="h-3.5 w-3.5" />
              )}
              Đánh dấu NO_SHOW
            </button>
          )}
          <button
            type="button"
            disabled={isBusy || compatibleCourts.length === 0}
            onClick={() => setShowMoveSelect((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
            Đổi sân
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExtend(1)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === 'extend-1' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
            )}
            +30p
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExtend(2)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === 'extend-2' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
            )}
            +60p
          </button>
        </div>

        {showMoveSelect && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs">
            <p className="mb-2 font-bold text-blue-900">Chọn sân chuyển đến (cùng bộ môn):</p>
            <div className="flex flex-wrap gap-1.5">
              {compatibleCourts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleMove(c.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-semibold text-blue-800 hover:bg-blue-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyAction === `move-${c.id}` && <Loader2 className="h-3 w-3 animate-spin" />}
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* POS Quick Service Picker */}
      <div className="space-y-3 border-b border-slate-200 p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
            <Coffee className="h-4 w-4 text-emerald-600" />
            Dịch vụ POS tại sân
          </span>
          <div className="flex gap-1 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'Tất cả' },
                { id: 'DRINK', label: 'Nước' },
                { id: 'RENTAL', label: 'Thuê đồ' },
                { id: 'EQUIPMENT', label: 'Phụ kiện' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setPosCategory(cat.id)}
                className={`rounded-lg px-2 py-1 font-bold transition ${
                  posCategory === cat.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {filteredProducts.map((product) => {
            const addingThis = busyAction === `pos-add-${product.id}`;
            return (
              <button
                key={product.id}
                type="button"
                disabled={product.stock <= 0 || isBusy}
                onClick={() => void handleAddPosItem(product.id)}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate text-xs font-bold text-slate-800">{product.name}</p>
                  <p className="tabular-nums text-[11px] font-semibold text-emerald-700">
                    {formatVND(product.price)}
                    <span className="ml-1.5 font-normal text-slate-400">
                      • Tồn: {product.stock}
                    </span>
                  </p>
                </div>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                  {addingThis ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected POS Items List */}
        {booking.posItems.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500">
              <Package className="h-3.5 w-3.5" />
              Đã gọi cho sân ({booking.posItems.reduce((s, i) => s + i.quantity, 0)} món)
            </p>
            <div className="space-y-1.5">
              {booking.posItems.map((item, idx) => {
                const removeKey =
                  item.serviceItemId != null ? String(item.serviceItemId) : item.productId;
                const removingThis = busyAction === `pos-del-${removeKey}`;
                const addingMore = busyAction === `pos-add-${item.productId}`;
                const canAddMore = /^\d+$/.test(item.productId);
                return (
                  <div
                    key={item.serviceItemId != null ? `svc-${item.serviceItemId}` : `${item.productId}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs shadow-2xs"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <p className="truncate font-semibold text-slate-800">{item.name}</p>
                      <p className="tabular-nums text-[11px] text-slate-500">
                        {formatVND(item.unitPrice)} × {item.quantity} ={' '}
                        <strong className="text-slate-800">
                          {formatVND(item.lineTotal ?? item.unitPrice * item.quantity)}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        title="Xóa dòng dịch vụ này khỏi đơn"
                        onClick={() => void handleRemovePosItem(removeKey)}
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {removingThis ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Minus className="h-3 w-3" />
                        )}
                      </button>
                      <span className="tabular-nums w-5 text-center font-bold text-slate-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={isBusy || !canAddMore}
                        title="Thêm 1 đơn vị sản phẩm này"
                        onClick={() => void handleAddPosItem(item.productId)}
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {addingMore ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Checkout Financial Summary */}
      <div className="space-y-2.5 p-4 text-xs">
        <div className="flex justify-between text-slate-600">
          <span>Tiền sân ({formatDuration(booking.slotCount)}):</span>
          <span className="tabular-nums font-bold text-slate-900">
            {formatVND(booking.totalCourtAmount)}
          </span>
        </div>
        <div className="flex justify-between text-slate-600">
          <span>Tiền dịch vụ POS:</span>
          <span className="tabular-nums font-bold text-slate-900">{formatVND(posTotal)}</span>
        </div>
        {booking.discountAmount > 0 && (
          <div className="flex justify-between text-blue-700">
            <span>Giảm giá voucher{booking.promoCode ? ` (${booking.promoCode})` : ''}:</span>
            <span className="tabular-nums font-bold">-{formatVND(booking.discountAmount)}</span>
          </div>
        )}
        <div className="flex justify-between text-emerald-700">
          <span>Đã thanh toán / đặt cọc:</span>
          <span className="tabular-nums font-bold">-{formatVND(booking.depositPaid)}</span>
        </div>

        {/* Settlement Method Picker */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <span className="font-semibold text-slate-500">Hình thức tất toán:</span>
          <div className="flex gap-1">
            {CHECKOUT_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={isBusy}
                onClick={() => setCheckoutProvider(p.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  checkoutProvider === p.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
          <span className="font-bold">Cần thu khi Check-out</span>
          <span className="tabular-nums text-lg font-extrabold text-emerald-400">
            {formatVND(amountDue)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setShowInvoice(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ReceiptText className="h-4 w-4 text-blue-600" />
            Xem / In hóa đơn
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleCheckout()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyAction === 'checkout' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang chốt...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Chốt Check-out
              </>
            )}
          </button>
        </div>
      </div>

      {showInvoice && court && (
        <InvoiceModal
          booking={booking}
          court={court}
          facility={facility}
          onClose={() => setShowInvoice(false)}
          onConfirmCheckout={handleCheckout}
        />
      )}
    </div>
  );
};
