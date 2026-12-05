import React from 'react';
import { Clock, Wrench } from 'lucide-react';

export const StatusLegend: React.FC<{ compact?: boolean }> = ({ compact }) => {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 ${
        compact ? 'text-[11px]' : ''
      }`}
    >
      <span className="font-semibold text-slate-800">Chú giải trạng thái:</span>

      <span className="inline-flex items-center gap-1.5">
        <span className="h-4 w-4 rounded border border-slate-300 bg-white" />
        Trống
      </span>

      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[#F59E0B] text-white">
          <Clock className="h-2.5 w-2.5" />
        </span>
        Giữ chỗ 10p
      </span>

      <span className="inline-flex items-center gap-1.5">
        <span className="h-4 w-4 rounded bg-[#3B82F6]" />
        Đã đặt
      </span>

      <span className="inline-flex items-center gap-1.5">
        <span className="relative h-4 w-4 rounded bg-[#059669]">
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-300 ring-1 ring-white" />
        </span>
        Đang chơi (Live)
      </span>

      <span className="inline-flex items-center gap-1.5">
        <span className="slot-hatch h-4 w-4 rounded border border-slate-300" />
        Khóa sân ghép/con
      </span>

      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-rose-200 bg-[#FEE2E2] text-rose-600">
          <Wrench className="h-2.5 w-2.5" />
        </span>
        Bảo trì / Sự kiện
      </span>
    </div>
  );
};
