import React, { useRef } from 'react';
import { useOverlayBack } from '../../lib/useOverlayBack';
import { Camera, FileSpreadsheet, FileText, FolderOpen, Image as ImageIcon, Presentation, X } from 'lucide-react';
import { ACCEPT_ALL, SUPPORTED_EXTENSIONS, formatBytes, type Attachment } from '../../services/fileReader';

/**
 * Bottom sheet opened by an Attach button: Camera first, then Gallery / Files.
 * One picker covers the gallery and documents, so a PDF, a photo and a .txt
 * can be chosen together.
 */
export const AttachSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  onCamera: () => void;
  onFiles: (files: FileList) => void;
  title?: string;
}> = ({ open, onClose, onCamera, onFiles, title = 'Attach syllabus or notes' }) => {
  useOverlayBack(open, onClose);
  const input = useRef<HTMLInputElement>(null);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#1F1E1D]/40" />
      <div className="menu-in relative w-full max-w-md rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#E5E2DC] sm:hidden" aria-hidden="true" />
        <h2 className="px-1 text-[16px] font-extrabold text-[#1F1E1D]">{title}</h2>
        <p className="px-1 text-[13px] text-[#75716A]">Pick several at once, in any mix of formats.</p>
        <input ref={input} type="file" multiple accept={ACCEPT_ALL} className="hidden" data-testid="attach-file-input"
          onChange={e => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ''; onClose(); }} />
        <div className="mt-3 space-y-2">
          <button type="button" onClick={() => { onClose(); onCamera(); }}
            className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E2DC] p-3.5 text-left active:bg-[#FAF9F6]">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#C96442] text-white"><Camera className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#1F1E1D]">Camera</span>
              <span className="block text-[13px] text-[#75716A]">Photograph a printed syllabus, an index or handwritten notes, several pages in a row</span>
            </span>
          </button>
          <button type="button" onClick={() => input.current?.click()}
            className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E2DC] p-3.5 text-left active:bg-[#FAF9F6]">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FCF3EE] text-[#C96442]"><FolderOpen className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#1F1E1D]">Gallery / Browse files</span>
              <span className="block text-[13px] leading-snug text-[#75716A]">{SUPPORTED_EXTENSIONS.map(e => e.toUpperCase()).join(', ')}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

const KindIcon: React.FC<{ a: Attachment }> = ({ a }) => {
  const cls = 'h-5 w-5';
  if (a.kind === 'image') return <ImageIcon className={cls} />;
  if (a.kind === 'xlsx' || a.kind === 'xls' || a.kind === 'csv') return <FileSpreadsheet className={cls} />;
  if (a.kind === 'pptx' || a.kind === 'ppt') return <Presentation className={cls} />;
  return <FileText className={cls} />;
};

/** Scrollable row of attached files: thumbnail or type icon, name, size and a remove button. */
export const AttachmentChips: React.FC<{ items: Attachment[]; onRemove: (id: string) => void; disabled?: boolean }> = ({ items, onRemove, disabled }) => {
  if (!items.length) return null;
  return (
    <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 custom-scrollbar" aria-label="Attached files">
      {items.map(a => (
        <li key={a.id} className="flex w-[11.5rem] shrink-0 items-center gap-2 rounded-xl border border-[#E5E2DC] bg-[#FAF9F6] p-1.5 pr-1">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white text-[#C96442]">
            {a.thumb ? <img src={a.thumb} alt="" className="h-full w-full object-cover" /> : <KindIcon a={a} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-bold text-[#1F1E1D]" title={a.name}>{a.name}</span>
            <span className="block text-[12px] text-[#75716A]">{a.name.split('.').pop()?.toUpperCase()} · {formatBytes(a.size)}</span>
          </span>
          <button type="button" onClick={() => onRemove(a.id)} disabled={disabled} aria-label={`Remove ${a.name}`}
            className="shrink-0 rounded-full p-1.5 text-[#75716A] hover:bg-white hover:text-[#B4512F] disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  );
};
