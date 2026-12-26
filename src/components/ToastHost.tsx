import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { appStore, useAppStore } from '../store/appStore.ts';

export const ToastHost: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-16 right-4 z-50 flex flex-col gap-2 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.kind === 'success' ? CheckCircle2 : toast.kind === 'error' ? AlertCircle : Info;
        const tone =
          toast.kind === 'success'
            ? 'bg-emerald-950 text-white border-emerald-800'
            : toast.kind === 'error'
              ? 'bg-red-950 text-white border-red-800'
              : 'bg-neutral-950 text-white border-neutral-800';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-lg text-xs ${tone}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5 opacity-90" />
            <p className="flex-1 leading-snug">{toast.text}</p>
            <button
              type="button"
              onClick={() => appStore.dismissToast(toast.id)}
              className="text-white/70 hover:text-white shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
