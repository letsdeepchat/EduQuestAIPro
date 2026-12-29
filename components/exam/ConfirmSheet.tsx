import React, { memo } from 'react';
import { useOverlayBack } from '../../lib/useOverlayBack';

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Small yes/no dialog, centred on every screen size. */
export const ConfirmSheet = memo(({ open, title, message, confirmLabel, cancelLabel = 'Cancel', danger, onConfirm, onCancel }: ConfirmSheetProps) => {
  useOverlayBack(open, onCancel, true);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" role="alertdialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onCancel} className="absolute inset-0 bg-slate-900/40" />
      <div className="menu-in relative max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-2xl">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {message && <p className="mt-1 text-[14px] text-slate-500">{message}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} className="h-12 rounded-lg border border-slate-200 text-[15px] font-semibold text-slate-700 active:bg-slate-50">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className={`h-12 rounded-lg text-[15px] font-semibold text-white ${danger ? 'bg-rose-600 active:bg-rose-700' : 'bg-indigo-600 active:bg-indigo-700'}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
});
ConfirmSheet.displayName = 'ConfirmSheet';
