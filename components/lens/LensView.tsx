import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle, ArrowLeft, Bookmark, BookmarkCheck, Camera, CheckCircle2, ChevronLeft, ChevronRight, ExternalLink,
  FileText, Images, Lightbulb, ListOrdered, QrCode, RotateCcw, ScanSearch, Search, Square, Trash2, Zap,
} from 'lucide-react';
import type { UserPreferences } from '../../types';
import { formatMathText } from '../exam/mathText';
import { CameraCapture, type CameraMode, type CapturedImage } from './CameraCapture';
import { useOverlayBack } from '../../lib/useOverlayBack';
import { ACCEPT_ALL, ACCEPT_IMAGES, acceptFiles, type Attachment } from '../../services/fileReader';
import {
  closeLensSession, getLensSession, isLensRunning, lensVersion, resumeLensSession, startImageSolve, startImagesSolve,
  startPaperSolve, startTextSolve, stopLensSession, subscribeLens, type LensSession,
} from '../../services/lensSession';
import type { LensItem, LensSolution } from '../../services/lens';
import { deleteNote, hashId, loadNotes, saveNote, studyVersion, subscribeStudy, type MemoryNote } from '../../services/study/store';
import { openExternal } from '../../lib/native';
import { hasAnyStoredKey } from '../../services/aiService';

interface Props {
  prefs: UserPreferences;
  /** Set by Lens: handles the hardware back button first; returns false when there is nothing to close. */
  backRef: React.MutableRefObject<(() => boolean) | null>;
  onOpenAICore: () => void;
}

const useLens = () => {
  useSyncExternalStore(subscribeLens, lensVersion, lensVersion);
  return getLensSession();
};

const useNotes = () => {
  const v = useSyncExternalStore(subscribeStudy, studyVersion, studyVersion);
  return useMemo(() => Object.values(loadNotes()).filter(n => !n.deleted).sort((a, b) => b.createdAt - a.createdAt), [v]);
};

const noteId = (s: LensSolution) => `note-${hashId(`${s.question.slice(0, 200)}|${s.memoryNote}`)}`;

const isUrl = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());

export const LensView: React.FC<Props> = ({ prefs, backRef, onOpenAICore }) => {
  const session = useLens();
  const notes = useNotes();
  const [tab, setTab] = useState<'solve' | 'notes'>('solve');
  const [camera, setCamera] = useState<CameraMode | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [rejected, setRejected] = useState<string[]>([]);
  const [showSession, setShowSession] = useState(() => isLensRunning());
  const gallery = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const hasKey = hasAnyStoredKey(prefs.apiKeys, prefs.ignoreSystemKeys);

  useEffect(() => {
    backRef.current = () => {
      if (camera) { setCamera(null); return true; }
      if (qr !== null) { setQr(null); return true; }
      if (tab === 'solve' && showSession && session) { setShowSession(false); return true; }
      if (tab === 'notes') { setTab('solve'); return true; }
      return false;
    };
    return () => { backRef.current = null; };
  });

  const openSession = () => { setShowSession(true); setTab('solve'); };

  const onCapture = (shots: CapturedImage[]) => {
    setCamera(null);
    if (!shots.length) return;
    if (shots.length === 1) { startImageSolve(prefs, shots[0].blob, shots[0].name); openSession(); return; }
    const { added } = acceptFiles(shots.map(s => new File([s.blob], s.name, { type: s.blob.type || 'image/jpeg' })), [], 'camera');
    startImagesSolve(prefs, added);
    openSession();
  };

  const onFiles = (files: FileList | null, imagesOnly: boolean) => {
    if (!files?.length) return;
    const { added, rejected: bad } = acceptFiles(files, [], 'file');
    setRejected(bad.map(b => `${b.name}: ${b.reason}`));
    if (!added.length) return;
    const allImages = added.every(a => a.kind === 'image');
    if (allImages && added.length === 1) startImageSolve(prefs, added[0].file, added[0].name);
    else if (allImages && (imagesOnly || added.length <= 10)) startImagesSolve(prefs, added as Attachment[]);
    else startPaperSolve(prefs, added);
    openSession();
  };

  const tiles = [
    { id: 'camera', label: 'Camera', hint: 'Snap one question, crop it', Icon: Camera, run: () => setCamera('photo') },
    { id: 'qr', label: 'Scan QR', hint: 'Question-bank and worksheet codes', Icon: QrCode, run: () => setCamera('qr') },
    { id: 'gallery', label: 'Gallery', hint: 'Screenshots and saved photos', Icon: Images, run: () => gallery.current?.click() },
    { id: 'docs', label: 'PDF & documents', hint: 'Whole papers, 50+ questions', Icon: FileText, run: () => docs.current?.click() },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2 sm:py-4">
      <input ref={gallery} type="file" accept={ACCEPT_IMAGES} multiple className="hidden" data-testid="lens-gallery-input"
        onChange={e => { onFiles(e.target.files, true); e.target.value = ''; }} />
      <input ref={docs} type="file" accept={ACCEPT_ALL} multiple className="hidden" data-testid="lens-docs-input"
        onChange={e => { onFiles(e.target.files, false); e.target.value = ''; }} />

      {!(tab === 'solve' && showSession && session) && (
        <>
          <div className="flex items-end justify-between gap-3 px-1">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 font-display text-[22px] font-extrabold text-[#1F1E1D]"><ScanSearch className="h-6 w-6 text-[#C96442]" /> Lens</h1>
              <p className="text-[13px] text-[#75716A]">Snap, scan or upload. Get the full solution, an exam shortcut and a one-line memory note.</p>
            </div>
          </div>
          <div role="tablist" aria-label="Lens" className="grid grid-cols-2 gap-1 rounded-xl border border-[#E5E2DC] bg-[#F4F3EE] p-1">
            {(['solve', 'notes'] as const).map(t => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`h-10 rounded-lg text-[14px] font-bold ${tab === t ? 'bg-white text-[#C96442] shadow-sm' : 'text-[#5C5A55]'}`}>
                {t === 'solve' ? 'Solve' : `Saved memory notes${notes.length ? ` (${notes.length})` : ''}`}
              </button>
            ))}
          </div>
        </>
      )}

      {tab === 'solve' && !(showSession && session) && (
        <>
          {!hasKey && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[13px] font-semibold text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">Lens needs an AI key. <button type="button" onClick={onOpenAICore} className="font-black underline">Open AI Core</button> to add a free Gemini or OpenRouter key.</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {tiles.map(({ id, label, hint, Icon, run }) => (
              <button key={id} type="button" onClick={run} data-testid={`lens-${id}`}
                className="flex min-h-[120px] flex-col items-start justify-between gap-3 rounded-2xl border border-[#E5E2DC] bg-white p-4 text-left shadow-sm active:bg-[#FAF9F6]">
                <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${id === 'camera' ? 'bg-[#C96442] text-white' : 'bg-[#FCF3EE] text-[#C96442]'}`}><Icon className="h-6 w-6" /></span>
                <span>
                  <span className="block text-[15px] font-extrabold text-[#1F1E1D]">{label}</span>
                  <span className="block text-[12.5px] leading-snug text-[#75716A]">{hint}</span>
                </span>
              </button>
            ))}
          </div>
          {rejected.length > 0 && (
            <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-800">{rejected.map(r => <p key={r}>{r}</p>)}</div>
          )}
          {session && (
            <button type="button" onClick={openSession} className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E2DC] bg-white p-3.5 text-left shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCF3EE] text-[#C96442]"><ListOrdered className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold text-[#1F1E1D]">{isLensRunning() ? 'Solving now: ' : 'Last result: '}{session.title}</span>
                <span className="block text-[13px] text-[#75716A]">{summary(session)}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#9C978E]" />
            </button>
          )}
          <p className="px-1 text-[12.5px] leading-snug text-[#75716A]">Tip: for a long paper, attach the PDF. Lens finds every question and solves the whole paper in one go, then you can move between answers instantly.</p>
        </>
      )}

      {tab === 'solve' && showSession && session && (
        <SessionView session={session} prefs={prefs} onBack={() => setShowSession(false)} onNew={() => { closeLensSession(); setShowSession(false); }} />
      )}

      {tab === 'notes' && <NotesPanel notes={notes} />}

      {camera && (
        <CameraCapture mode={camera} onClose={() => setCamera(null)} onCapture={onCapture} onSwitchMode={setCamera}
          onQr={text => { setCamera(null); setQr(text); }} />
      )}
      {qr !== null && (
        <QrResult text={qr} onClose={() => setQr(null)} onRescan={() => { setQr(null); setCamera('qr'); }}
          onSolve={() => { const t = qr; setQr(null); startTextSolve(prefs, t, 'QR code'); openSession(); }} />
      )}
    </div>
  );
};

const summary = (s: LensSession) => {
  const done = s.items.filter(i => i.status === 'done').length;
  const failed = s.items.filter(i => i.status === 'failed').length;
  if (s.phase === 'reading' || s.phase === 'splitting') return s.message || 'Reading…';
  if (!s.items.length) return s.error || 'No questions found';
  return `${done} of ${s.items.length} solved${failed ? ` · ${failed} failed` : ''}`;
};

// ------------------------------------------------------------------ QR result

const QrResult: React.FC<{ text: string; onClose: () => void; onRescan: () => void; onSolve: () => void }> = ({ text, onClose, onRescan, onSolve }) => {
  useOverlayBack(true, onClose);
  const url = isUrl(text);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="QR code found">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#1F1E1D]/40" />
      <div className="menu-in relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-[#1F1E1D]"><QrCode className="h-5 w-5 text-[#C96442]" /> QR code found</h2>
        <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[#F4F3EE] p-3 text-[14px] text-[#1F1E1D]" data-testid="qr-text">{text}</p>
        <div className="mt-4 grid gap-2">
          {url && (
            <button type="button" onClick={() => openExternal(text.trim())} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#C96442] text-[15px] font-bold text-white">
              <ExternalLink className="h-4 w-4" /> Open link
            </button>
          )}
          {!url && (
            <button type="button" onClick={onSolve} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#C96442] text-[15px] font-bold text-white">
              <Zap className="h-4 w-4" /> Solve this
            </button>
          )}
          {url && <p className="text-[12.5px] leading-snug text-[#75716A]">If the link opens a worksheet or PDF, save it and attach it under PDF & documents, or take a screenshot and use Gallery.</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onRescan} className="h-11 rounded-xl border border-[#E5E2DC] text-[14px] font-bold text-[#45433F]">Scan again</button>
            <button type="button" onClick={() => navigator.clipboard?.writeText(text).catch(() => {})} className="h-11 rounded-xl border border-[#E5E2DC] text-[14px] font-bold text-[#45433F]">Copy text</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ a session

const SessionView: React.FC<{ session: LensSession; prefs: UserPreferences; onBack: () => void; onNew: () => void }> = ({ session, prefs, onBack, onNew }) => {
  const [index, setIndex] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const items = session.items;
  const running = session.phase === 'reading' || session.phase === 'splitting' || session.phase === 'solving';
  const done = items.filter(i => i.status === 'done').length;
  const failed = items.filter(i => i.status === 'failed').length;
  const pending = items.filter(i => i.status === 'pending').length;
  const current = items[Math.min(index, Math.max(0, items.length - 1))];

  // Follow the first answer until the student picks a question themselves.
  const picked = useRef(false);
  useEffect(() => {
    if (picked.current) return;
    const first = items.findIndex(i => i.status === 'done');
    if (first >= 0 && index !== first && items[index]?.status !== 'done') setIndex(first);
  }, [items, index]);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-n="${current?.n}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [current?.n]);

  const go = (i: number) => { picked.current = true; setIndex(Math.max(0, Math.min(items.length - 1, i))); };

  const solvingCount = items.filter(i => i.status === 'solving').length;
  const progressText = session.phase === 'solving' && items.length > 1
    ? (solvingCount && !done ? `Solving all ${solvingCount} questions in one go…`
      : solvingCount ? `${done} of ${items.length} solved · solving the last ${solvingCount}…`
      : `${done} of ${items.length} solved · finishing up…`)
    : session.message || (session.phase === 'splitting' ? 'Finding the questions…' : session.phase === 'reading' ? 'Reading…' : '');

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back to Lens" className="rounded-lg p-2 text-[#5C5A55] hover:bg-[#F4F3EE]"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-extrabold text-[#1F1E1D]">{session.title}</h1>
          <p className="text-[12.5px] text-[#75716A]">{items.length ? `${done} of ${items.length} solved${failed ? ` · ${failed} failed` : ''}` : running ? 'Working…' : ''}</p>
        </div>
        {running ? (
          <button type="button" onClick={stopLensSession} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F]"><Square className="h-3.5 w-3.5" /> Stop</button>
        ) : (
          <button type="button" onClick={onNew} className="inline-flex items-center gap-1.5 rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white"><ScanSearch className="h-4 w-4" /> New</button>
        )}
      </div>

      {running && (
        <div role="status" aria-live="polite" className="rounded-2xl border border-[#F0D5C6] bg-[#FCF3EE] p-3">
          <div className="flex items-center gap-2 text-[14px] font-bold text-[#7A3E26]" data-testid="lens-progress">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#C96442] border-t-transparent" aria-hidden="true" />
            <span className="min-w-0">{progressText}</span>
          </div>
          {items.length > 1 && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white" aria-hidden="true">
              {solvingCount && !done
                // One request for the whole paper: nothing to count until it answers.
                ? <div className="h-full w-full animate-pulse rounded-full bg-[#C96442]/35" />
                : <div className="h-full rounded-full bg-[#C96442] transition-all" style={{ width: `${Math.round(((done + failed) / items.length) * 100)}%` }} />}
            </div>
          )}
        </div>
      )}

      {session.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-800">{session.warnings.slice(0, 4).map(w => <p key={w}>{w}</p>)}</div>
      )}

      {session.phase === 'error' && !items.some(i => i.status === 'done') && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-[13px] font-semibold text-red-700">
          <p className="whitespace-pre-line">{session.error || 'Something went wrong.'}</p>
        </div>
      )}

      {!running && (failed > 0 || pending > 0) && (
        <button type="button" onClick={() => resumeLensSession(prefs)} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C96442] text-[14px] font-bold text-[#C96442]">
          <RotateCcw className="h-4 w-4" /> {pending ? `Continue (${failed + pending} left)` : `Retry ${failed} failed`}
        </button>
      )}

      {items.length > 1 && (
        <div ref={strip} className="-mx-1.5 flex scroll-px-3 gap-1.5 overflow-x-auto px-2 pb-2 pt-1.5 custom-scrollbar" role="tablist" aria-label="Questions" data-testid="lens-strip">
          {items.map((it, i) => (
            <button key={it.n} type="button" data-n={it.n} role="tab" aria-selected={i === index} onClick={() => go(i)}
              aria-label={`Question ${it.n}: ${it.status}`}
              className={`h-9 min-w-9 shrink-0 rounded-lg px-2 text-[13px] font-black ${i === index ? 'ring-2 ring-[#1F1E1D] ring-offset-1' : ''} ${
                it.status === 'done' ? 'bg-emerald-600 text-white' : it.status === 'failed' ? 'bg-red-100 text-red-700' : it.status === 'solving' ? 'animate-pulse bg-[#F8E4D9] text-[#C96442]' : 'bg-[#F4F3EE] text-[#75716A]'}`}>
              {it.n}
            </button>
          ))}
        </div>
      )}

      {current && <ItemCard item={current} prefs={prefs} />}

      {items.length > 1 && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className="flex h-11 items-center justify-center gap-1 rounded-xl border border-[#E5E2DC] bg-white text-[14px] font-bold text-[#45433F] disabled:opacity-40"><ChevronLeft className="h-4 w-4" /> Previous</button>
          <button type="button" onClick={() => go(index + 1)} disabled={index >= items.length - 1} className="flex h-11 items-center justify-center gap-1 rounded-xl border border-[#E5E2DC] bg-white text-[14px] font-bold text-[#45433F] disabled:opacity-40">Next <ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
};

const Section: React.FC<{ title: string; Icon: React.ComponentType<{ className?: string }>; tone?: 'plain' | 'trick' | 'note'; children: React.ReactNode }> = ({ title, Icon, tone = 'plain', children }) => (
  <section className={`rounded-2xl border p-4 ${tone === 'trick' ? 'border-amber-200 bg-amber-50/70' : tone === 'note' ? 'border-[#F0D5C6] bg-[#FCF3EE]' : 'border-[#E5E2DC] bg-white'}`}>
    <h3 className={`mb-2 flex items-center gap-2 text-[13px] font-black uppercase tracking-wider ${tone === 'trick' ? 'text-amber-800' : 'text-[#C96442]'}`}><Icon className="h-4 w-4" />{title}</h3>
    {children}
  </section>
);

/**
 * One fixed template for every question: the question card and the three
 * sections stay mounted and only their text changes, so moving from Q1 to
 * Q50 is instant (nothing is rebuilt and nothing is fetched).
 */
const ItemCard: React.FC<{ item: LensItem; prefs: UserPreferences }> = ({ item, prefs }) => {
  const s = item.solution;
  const notes = useNotes();
  const id = s ? noteId(s) : '';
  const saved = !!s && notes.some(n => n.id === id);
  const toggle = () => {
    if (!s) return;
    if (saved) { deleteNote(id); return; }
    const now = Date.now();
    saveNote({ id, text: s.memoryNote || s.trick, topic: s.topic, exam: prefs.examType || undefined, question: s.question.slice(0, 220), trick: s.trick.slice(0, 300), createdAt: now, updatedAt: now });
  };
  const waiting = item.status === 'failed' ? (item.error || 'Could not be solved.') : item.status === 'solving' ? 'Solving…' : 'Waiting its turn…';
  const placeholder = (lines: number) => (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => <div key={i} className={`h-3.5 rounded bg-[#EFEDE8] ${item.status === 'solving' ? 'animate-pulse' : ''}`} style={{ width: `${92 - i * 14}%` }} />)}
    </div>
  );
  return (
    <div className="space-y-3" data-testid="lens-solution" data-status={item.status} data-n={item.n}>
      <div className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-black uppercase tracking-wider text-[#75716A]">Question {item.n}</p>
          <span className={`truncate rounded-full bg-[#F4F3EE] px-2 py-0.5 text-[12px] font-bold text-[#5C5A55] ${s ? '' : 'invisible'}`}>{s?.topic || '·'}</span>
        </div>
        <p className="mt-1.5 line-clamp-[12] whitespace-pre-wrap text-[15px] leading-relaxed text-[#1F1E1D]">{formatMathText(s?.question || item.source)}</p>
        {!s && <p className={`mt-3 text-[14px] font-semibold ${item.status === 'failed' ? 'text-red-700' : 'text-[#75716A]'}`} data-testid="lens-wait">{waiting}</p>}
      </div>

      <Section title="Step-by-step solution" Icon={ListOrdered}>
        {s ? (
          <ol className="space-y-2">
            {s.steps.map((st, i) => (
              <li key={i} className="flex gap-2.5 text-[14.5px] leading-relaxed text-[#1F1E1D]">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F4F3EE] text-[11px] font-black text-[#5C5A55]">{i + 1}</span>
                <span className="min-w-0 whitespace-pre-wrap">{formatMathText(st)}</span>
              </li>
            ))}
          </ol>
        ) : placeholder(3)}
        <p className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[15px] font-extrabold ${s ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-[#E5E2DC] bg-[#F9F8F5] text-[#9C978E]'}`} data-testid="lens-answer">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> <span className="min-w-0">Answer: {s ? formatMathText(s.answer) : '…'}</span>
        </p>
      </Section>

      <Section title="Short trick / exam shortcut" Icon={Zap} tone="trick">
        {s ? <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-[#1F1E1D]" data-testid="lens-trick">{formatMathText(s.trick)}</p> : placeholder(2)}
      </Section>

      <Section title="One-liner memory note" Icon={Lightbulb} tone="note">
        {s ? <p className="text-[16px] font-bold leading-snug text-[#1F1E1D]" data-testid="lens-note">“{formatMathText(s.memoryNote || s.trick)}”</p> : placeholder(1)}
        <button type="button" onClick={toggle} aria-pressed={saved} data-testid="save-note" disabled={!s}
          className={`mt-3 inline-flex h-10 items-center gap-2 rounded-xl px-3.5 text-[14px] font-bold disabled:opacity-40 ${saved ? 'bg-[#C96442] text-white' : 'border border-[#C96442] bg-white text-[#C96442]'}`}>
          {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}{saved ? 'Saved to memory notes' : 'Save memory note'}
        </button>
      </Section>
    </div>
  );
};

// ------------------------------------------------------------------ saved notes

const NotesPanel: React.FC<{ notes: MemoryNote[] }> = ({ notes }) => {
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const [exam, setExam] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const topics = useMemo(() => {
    const count = new Map<string, number>();
    notes.forEach(n => count.set(n.topic, (count.get(n.topic) || 0) + 1));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 12);
  }, [notes]);
  const exams = useMemo(() => Array.from(new Set(notes.map(n => n.exam).filter(Boolean) as string[])), [notes]);
  const shown = notes.filter(n =>
    (!topic || n.topic === topic) && (!exam || n.exam === exam)
    && (!q.trim() || `${n.text} ${n.topic} ${n.exam || ''} ${n.question || ''}`.toLowerCase().includes(q.trim().toLowerCase())));

  if (!notes.length) {
    return (
      <div className="rounded-2xl border border-dashed border-[#D8D4CC] bg-white p-6 text-center">
        <Lightbulb className="mx-auto h-8 w-8 text-[#C96442]" />
        <p className="mt-2 text-[15px] font-bold text-[#1F1E1D]">No memory notes yet</p>
        <p className="mt-1 text-[13px] text-[#75716A]">Solve a question in Lens and tap “Save memory note”. Your one-liners collect here for a quick revision before the exam.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <label className="flex h-11 items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-3">
        <Search className="h-4 w-4 shrink-0 text-[#9C978E]" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search your notes" aria-label="Search memory notes"
          className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[#9C978E]" />
      </label>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 custom-scrollbar" aria-label="Filter by topic">
        <button type="button" onClick={() => setTopic('')} className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-bold ${!topic ? 'bg-[#1F1E1D] text-white' : 'bg-[#F4F3EE] text-[#45433F]'}`}>All topics</button>
        {topics.map(t => (
          <button key={t} type="button" onClick={() => setTopic(t === topic ? '' : t)} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-bold ${topic === t ? 'bg-[#1F1E1D] text-white' : 'bg-[#F4F3EE] text-[#45433F]'}`}>{t}</button>
        ))}
      </div>
      {exams.length > 1 && (
        <select value={exam} onChange={e => setExam(e.target.value)} aria-label="Filter by exam" className="h-10 w-full rounded-xl border border-[#E5E2DC] bg-white px-3 text-[14px]">
          <option value="">All exams</option>
          {exams.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      )}
      <p className="px-1 text-[12.5px] font-semibold text-[#75716A]">{shown.length} of {notes.length} notes</p>
      <ul className="space-y-2">
        {shown.map(n => (
          <li key={n.id} className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5 shadow-sm">
            <button type="button" onClick={() => setOpen(open === n.id ? null : n.id)} className="w-full text-left" aria-expanded={open === n.id}>
              <p className="text-[15px] font-bold leading-snug text-[#1F1E1D]">{formatMathText(n.text)}</p>
              <p className="mt-1 text-[12.5px] text-[#75716A]">{n.topic}{n.exam ? ` · ${n.exam}` : ''} · {new Date(n.createdAt).toLocaleDateString()}</p>
            </button>
            {open === n.id && (
              <div className="mt-2 space-y-2 border-t border-[#F4F3EE] pt-2 text-[13.5px] text-[#45433F]">
                {n.trick && <p><span className="font-bold text-amber-800">Trick: </span>{formatMathText(n.trick)}</p>}
                {n.question && <p className="line-clamp-5 whitespace-pre-wrap"><span className="font-bold">From: </span>{formatMathText(n.question)}</p>}
                <button type="button" onClick={() => deleteNote(n.id)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] font-bold text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /> Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default LensView;
