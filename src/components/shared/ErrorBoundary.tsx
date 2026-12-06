import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
  description?: string;
  resetKeys?: unknown[];
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  prevResetKeys?: readonly unknown[];
}

function haveResetKeysChanged(prev: readonly unknown[] = [], next: readonly unknown[] = []): boolean {
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, prevResetKeys: props.resetKeys };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  static getDerivedStateFromProps(
    nextProps: ErrorBoundaryProps,
    prevState: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    if (
      prevState.hasError &&
      nextProps.resetKeys &&
      haveResetKeysChanged(prevState.prevResetKeys, nextProps.resetKeys)
    ) {
      return { hasError: false, error: null, prevResetKeys: nextProps.resetKeys };
    }
    if (haveResetKeysChanged(prevState.prevResetKeys, nextProps.resetKeys)) {
      return { prevResetKeys: nextProps.resetKeys };
    }
    return null;
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[SportHub ErrorBoundary]', error, errorInfo);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.title ?? 'Không thể hiển thị khu vực này';
    const description =
      this.props.description ??
      'Hệ thống vừa gặp lỗi ngoài dự kiến khi xử lý dữ liệu. Bạn có thể bấm Thử lại để khôi phục ngay mà không cần tải lại toàn bộ trang.';
    const errorMessage = this.state.error?.message?.trim();

    return (
      <div
        role="alert"
        className="mx-auto my-4 max-w-2xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">{description}</p>

            {errorMessage && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] break-words text-rose-700">
                {errorMessage}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Thử lại
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Tải lại trang
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
