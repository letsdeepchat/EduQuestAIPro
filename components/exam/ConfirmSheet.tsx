import React, { memo } from 'react';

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

/** Small yes/no sheet that slides up from the bottom on phones. */
export const ConfirmSheet = memo(({ open, title, message, confirmLabel, cancelLabel = 'Cancel', danger, onConfirm, onCancel }: ConfirmSheetProps) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="alertdialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onCancel} className="absolute inset-0 bg-slate-900/40" />
      <div className="relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {message && <p className="mt-1 text-[14px] text-slate-500">{message}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} className="h-12 rounded-2xl border border-slate-200 text-[15px] font-semibold text-slate-700 active:bg-slate-50">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className={`h-12 rounded-2xl text-[15px] font-semibold text-white ${danger ? 'bg-rose-600 active:bg-rose-700' : 'bg-indigo-600 active:bg-indigo-700'}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
});
ConfirmSheet.displayName = 'ConfirmSheet';
