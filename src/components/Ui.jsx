import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { messageFor } from '../utils/messages';

const TONES = {
  success: { cls: 'bg-emerald-50 border-emerald-200 text-emerald-900', Icon: CheckCircle2, icon: 'text-emerald-600' },
  error: { cls: 'bg-red-50 border-red-200 text-red-900', Icon: XCircle, icon: 'text-red-600' },
  warning: { cls: 'bg-amber-50 border-amber-200 text-amber-900', Icon: AlertTriangle, icon: 'text-amber-600' },
  info: { cls: 'bg-sky border-sea/20 text-ink', Icon: Info, icon: 'text-sea' },
};

export function Alert({ tone = 'info', title, children, className = '', testId }) {
  const t = TONES[tone] || TONES.info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} data-testid={testId}
         className={`flex gap-3 rounded-xl border p-4 ${t.cls} ${className}`}>
      <t.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${t.icon}`} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="mt-0.5 text-sm leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

export function StatusAlert({ code, className, children, testId }) {
  if (!code) return null;
  const m = messageFor(code);
  return (
    <Alert tone={m.tone} title={m.title} className={className} testId={testId || `status-${code}`}>
      {m.text}{children}
    </Alert>
  );
}

export function Spinner({ label = 'Loading…', className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sea ${className}`} role="status">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      <span className="text-sm font-medium">{label}</span>
    </span>
  );
}

export function Modal({ open, onClose, title, children, footer, wide = false, labelledBy = 'modal-title' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector('button, [href], input, select, textarea')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/50 p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
           className={`fade-up w-full ${wide ? 'sm:max-w-4xl' : 'sm:max-w-lg'} max-h-[92vh] overflow-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl`}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-ocean/10 bg-white px-5 py-4">
          <h2 id={labelledBy} className="font-display text-lg font-semibold text-ink">{title}</h2>
          {onClose && (
            <button type="button" onClick={onClose} className="btn-ghost rounded-lg" aria-label="Close dialog">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="sticky bottom-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-ocean/10 bg-white px-5 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }) {
  return (
    <div className="wave-bg border-b border-ocean/10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-12">
        {eyebrow && <p className="chip bg-white text-sea border border-sea/20 mb-3">{eyebrow}</p>}
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">{title}</h1>
        {children && <div className="mt-3 max-w-2xl text-ink/75 leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

// Shown where an approved asset is expected but has not been supplied yet.
// Deliberately plain: we never draw substitute campaign artwork.
export function AssetPlaceholder({ label, aspect = 'aspect-square', className = '', testId }) {
  return (
    <div data-testid={testId} className={`${aspect} w-full rounded-xl border-2 border-dashed border-sea/30 bg-sky/50 flex flex-col items-center justify-center text-center p-4 ${className}`}>
      <Info className="h-6 w-6 text-sea mb-2" aria-hidden="true" />
      <p className="text-sm font-semibold text-ocean">{label}</p>
    </div>
  );
}
