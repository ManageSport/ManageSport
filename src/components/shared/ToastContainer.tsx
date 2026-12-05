import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useSportHub } from '../../context/SportHubContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useSportHub();

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const styles = {
          success: {
            border: 'border-emerald-200 bg-white',
            icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
          },
          error: {
            border: 'border-rose-200 bg-white',
            icon: <XCircle className="h-5 w-5 text-rose-600" />,
          },
          warning: {
            border: 'border-amber-200 bg-white',
            icon: <AlertTriangle className="h-5 w-5 text-amber-500" />,
          },
          info: {
            border: 'border-blue-200 bg-white',
            icon: <Info className="h-5 w-5 text-blue-600" />,
          },
        }[t.type];

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-lg shadow-slate-900/10 transition-all ${styles.border}`}
          >
            <div className="mt-0.5 shrink-0">{styles.icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{t.title}</p>
              {t.description && (
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
