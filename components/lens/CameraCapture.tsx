import React, { useCallback, useEffect, useRef, useState } from 'react';
import { pushBackHandler } from '../../services/backStack';
import { Camera, Check, Crop, ImagePlus, QrCode, RotateCcw, X, Zap, ZapOff } from 'lucide-react';

/**
 * Full-screen in-app camera (getUserMedia), used by Lens and by Custom Exam.
 *
 *   photo  one shot, then a crop box to isolate a single question
 *   pages  several shots in a row (syllabus pages, a worksheet), then Done
 *   qr     scans continuously for a QR code
 *
 * If the camera can't be opened (no permission, no camera, old WebView), the
 * student is offered the phone's own camera / gallery picker instead.
 */

export type CameraMode = 'photo' | 'pages' | 'qr';

export interface CapturedImage { blob: Blob; width: number; height: number; name: string }

interface Props {
  mode: CameraMode;
  onClose: () => void;
  /** photo: one (cropped) image; pages: every page taken. */
  onCapture?: (images: CapturedImage[]) => void;
  onQr?: (text: string) => void;
  /** Switch between photo and QR from inside the camera (Lens). */
  onSwitchMode?: (mode: CameraMode) => void;
  title?: string;
}

/** Crop box in fractions of the image (0..1). */
interface Box { x: number; y: number; w: number; h: number }
const FRAME: Box = { x: 0.06, y: 0.22, w: 0.88, h: 0.42 };

const canvasToBlob = (c: HTMLCanvasElement, q = 0.9): Promise<Blob> =>
  new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('Could not save the photo'))), 'image/jpeg', q));

const cameraError = (err: any): string => {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission was not given. Allow the camera for EduQuestAI in your phone settings, or pick a photo instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device. Pick a photo instead.';
  if (name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again, or pick a photo instead.';
  return 'The camera could not be opened. Pick a photo instead.';
};

/** A 1×1 transparent image: no default poster graphic before the first frame. */
const BLANK_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export const CameraCapture: React.FC<Props> = ({ mode, onClose, onCapture, onQr, onSwitchMode, title }) => {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fallbackInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [shot, setShot] = useState<{ canvas: HTMLCanvasElement; url: string } | null>(null);
  const [box, setBox] = useState<Box>(FRAME);
  const [pages, setPages] = useState<CapturedImage[]>([]);
  const [flash, setFlash] = useState(false);

  // Open the back camera.
  useEffect(() => {
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) { setError('This device does not allow in-app camera use. Pick a photo instead.'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(s => {
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
        stream.current = s;
        const track = s.getVideoTracks()[0];
        const caps: any = track?.getCapabilities?.() || {};
        if (caps.torch) setTorch(false);
        if (video.current) {
          video.current.srcObject = s;
          video.current.play().catch(() => {});
        }
      })
      .catch(err => { if (!cancelled) setError(cameraError(err)); });
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach(t => t.stop());
      stream.current = null;
    };
  }, []);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  /**
   * Cancel: the camera is released at once (the light goes off) and only this
   * overlay closes. The back button and back gesture do exactly the same.
   */
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const close = useCallback(() => {
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    closeRef.current();
  }, []);
  useEffect(() => pushBackHandler(close), [close]);

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch } as any] }); setTorch(!torch); } catch { setTorch(null); }
  };

  // QR: decode a downscaled frame about four times a second.
  useEffect(() => {
    if (mode !== 'qr' || !ready) return;
    let stop = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const Detector = (window as any).BarcodeDetector;
    let detector: any = null;
    try { detector = Detector ? new Detector({ formats: ['qr_code'] }) : null; } catch { detector = null; }
    const tick = async () => {
      const v = video.current;
      if (stop || !v || !ctx || v.readyState < 2) { if (!stop) setTimeout(tick, 250); return; }
      try {
        if (detector) {
          const found = await detector.detect(v);
          if (found?.[0]?.rawValue) { stop = true; navigator.vibrate?.(60); onQr?.(found[0].rawValue); return; }
        } else {
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          // The QR decoder loads only on phones without a built-in barcode reader.
          const jsQR = (await import('jsqr')).default;
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
          if (code?.data) { stop = true; navigator.vibrate?.(60); onQr?.(code.data); return; }
        }
      } catch { /* keep scanning */ }
      if (!stop) setTimeout(tick, 250);
    };
    tick();
    return () => { stop = true; };
  }, [mode, ready, onQr]);

  const grab = (): HTMLCanvasElement | null => {
    const v = video.current;
    if (!v || !v.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    return c;
  };

  /** The part of the frame that the on-screen guide covers (the video is shown with object-cover). */
  const frameInImage = useCallback((): Box => {
    const v = video.current;
    if (!v || !v.videoWidth) return FRAME;
    const vw = v.clientWidth, vh = v.clientHeight, iw = v.videoWidth, ih = v.videoHeight;
    const s = Math.max(vw / iw, vh / ih);
    const offX = (iw * s - vw) / 2, offY = (ih * s - vh) / 2;
    const x = (FRAME.x * vw + offX) / (iw * s), y = (FRAME.y * vh + offY) / (ih * s);
    const w = (FRAME.w * vw) / (iw * s), h = (FRAME.h * vh) / (ih * s);
    return { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(1 - Math.max(0, x), w), h: Math.min(1 - Math.max(0, y), h) };
  }, []);

  const snap = async () => {
    const c = grab();
    if (!c) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 120);
    if (mode === 'pages') {
      const blob = await canvasToBlob(c, 0.88);
      setPages(p => [...p, { blob, width: c.width, height: c.height, name: `page-${p.length + 1}.jpg` }]);
      return;
    }
    const blob = await canvasToBlob(c, 0.92);
    setBox(frameInImage());
    setShot({ canvas: c, url: URL.createObjectURL(blob) });
  };

  const useShot = async (crop: boolean) => {
    if (!shot) return;
    const src = shot.canvas;
    let out = src;
    if (crop) {
      const sx = Math.round(box.x * src.width), sy = Math.round(box.y * src.height);
      const sw = Math.max(16, Math.round(box.w * src.width)), sh = Math.max(16, Math.round(box.h * src.height));
      out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      out.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    }
    const blob = await canvasToBlob(out, 0.92);
    onCapture?.([{ blob, width: out.width, height: out.height, name: `lens-${Date.now()}.jpg` }]);
  };

  const pickInstead = (files: FileList | null) => {
    if (!files?.length) return;
    onCapture?.(Array.from(files).map(f => ({ blob: f, width: 0, height: 0, name: f.name })));
  };

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={title || 'Camera'}>
      <input ref={fallbackInput} type="file" accept="image/*" capture="environment" multiple={mode === 'pages'} className="hidden"
        onChange={e => { pickInstead(e.target.files); e.target.value = ''; }} />

      <div className="relative z-10 flex items-center justify-between gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={close} aria-label="Close camera" className="rounded-full bg-white/10 p-2.5 active:bg-white/20"><X className="h-5 w-5" /></button>
        <span className="min-w-0 truncate text-[15px] font-bold">{title || (mode === 'qr' ? 'Scan a QR code' : mode === 'pages' ? 'Photograph your pages' : 'Snap a question')}</span>
        {torch !== null && !shot ? (
          <button type="button" onClick={toggleTorch} aria-label={torch ? 'Turn flash off' : 'Turn flash on'} className="rounded-full bg-white/10 p-2.5 active:bg-white/20">
            {torch ? <Zap className="h-5 w-5 fill-white" /> : <ZapOff className="h-5 w-5" />}
          </button>
        ) : <span className="w-10" />}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!shot && (
          // Hidden until frames arrive: Android's WebView otherwise paints its own
          // stretched "video" placeholder. The transparent poster removes it too.
          <video ref={video} playsInline muted autoPlay poster={BLANK_POSTER} onPlaying={() => setReady(true)}
            className={`absolute inset-0 h-full w-full bg-black object-cover transition-opacity duration-200 ${ready ? 'opacity-100' : 'opacity-0'}`} aria-label="Camera preview" />
        )}
        {!shot && !ready && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black" data-testid="camera-starting" role="status">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/25 border-t-white" aria-hidden="true" />
            <span className="text-[14px] font-semibold text-white/80">Starting camera…</span>
          </div>
        )}

        {!shot && !error && mode === 'photo' && (
          <div className="pointer-events-none absolute border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
            style={{ left: `${FRAME.x * 100}%`, top: `${FRAME.y * 100}%`, width: `${FRAME.w * 100}%`, height: `${FRAME.h * 100}%`, borderRadius: 14 }}>
            <span className="absolute -top-8 left-0 right-0 text-center text-[13px] font-semibold text-white/90">Fit one question inside the frame</span>
          </div>
        )}
        {!shot && !error && mode === 'qr' && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
            <span className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-[#E8875F]" />
            <span className="absolute -bottom-9 left-0 right-0 text-center text-[13px] font-semibold text-white/90">Point at a QR code</span>
          </div>
        )}
        {flash && <div className="absolute inset-0 bg-white/70" />}

        {shot && <CropEditor url={shot.url} box={box} onBox={setBox} />}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Camera className="h-10 w-10 text-white/70" />
            <p className="max-w-sm text-[15px] font-semibold leading-snug">{error}</p>
            <button type="button" onClick={() => fallbackInput.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-[15px] font-bold text-[#1F1E1D]">
              <ImagePlus className="h-5 w-5" /> {mode === 'qr' ? 'Pick a photo of the QR code' : 'Use the phone camera or gallery'}
            </button>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="relative z-10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {shot ? (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => setShot(null)} className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-[14px] font-bold active:bg-white/20"><RotateCcw className="h-4 w-4" /> Retake</button>
            <button type="button" onClick={() => useShot(false)} className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-[14px] font-bold active:bg-white/20">Full photo</button>
            <button type="button" onClick={() => useShot(true)} className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-[#C96442] text-[14px] font-bold active:bg-[#B4512F]"><Crop className="h-4 w-4" /> Use crop</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="w-24">
              {mode === 'pages' && pages.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="relative h-12 w-10 overflow-hidden rounded-md border border-white/60 bg-white/10">
                    <Thumb blob={pages[pages.length - 1].blob} />
                  </span>
                  <span className="text-[13px] font-bold">{pages.length} page{pages.length === 1 ? '' : 's'}</span>
                </div>
              )}
              {onSwitchMode && mode !== 'pages' && (
                <button type="button" onClick={() => onSwitchMode(mode === 'qr' ? 'photo' : 'qr')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-[13px] font-bold active:bg-white/20">
                  {mode === 'qr' ? <><Camera className="h-4 w-4" /> Photo</> : <><QrCode className="h-4 w-4" /> QR</>}
                </button>
              )}
            </div>
            {mode !== 'qr' ? (
              <button type="button" onClick={snap} disabled={!ready || !!error} aria-label="Take photo"
                className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white/90 disabled:opacity-40">
                <span className="h-[56px] w-[56px] rounded-full bg-white active:scale-95" />
              </button>
            ) : <span className="h-[72px]" />}
            <div className="flex w-24 justify-end">
              {mode === 'pages' ? (
                <button type="button" disabled={!pages.length} onClick={() => onCapture?.(pages)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C96442] px-3.5 py-2.5 text-[14px] font-bold disabled:opacity-40"><Check className="h-4 w-4" /> Done</button>
              ) : (
                <button type="button" onClick={() => fallbackInput.current?.click()} aria-label="Pick from gallery" className="rounded-full bg-white/10 p-3 active:bg-white/20"><ImagePlus className="h-5 w-5" /></button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const Thumb: React.FC<{ blob: Blob }> = ({ blob }) => {
  const [url, setUrl] = useState('');
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null;
};

/**
 * The captured photo with a crop box: drag inside to move it, drag a corner
 * to resize it.
 */
export const CropEditor: React.FC<{ url: string; box: Box; onBox: (b: Box) => void }> = ({ url, box, onBox }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ kind: 'move' | 'tl' | 'tr' | 'bl' | 'br'; x: number; y: number; start: Box } | null>(null);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const measure = useCallback(() => {
    const el = img.current, w = wrap.current;
    if (!el || !w || !el.naturalWidth) return;
    const scale = Math.min(w.clientWidth / el.naturalWidth, w.clientHeight / el.naturalHeight);
    const width = el.naturalWidth * scale, height = el.naturalHeight * scale;
    setRect({ left: (w.clientWidth - width) / 2, top: (w.clientHeight - height) / 2, width, height });
  }, []);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const down = (kind: 'move' | 'tl' | 'tr' | 'bl' | 'br') => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, start: box };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !rect) return;
    const dx = (e.clientX - d.x) / rect.width, dy = (e.clientY - d.y) / rect.height;
    const s = d.start, min = 0.08;
    let { x, y, w, h } = s;
    if (d.kind === 'move') { x = Math.min(1 - w, Math.max(0, s.x + dx)); y = Math.min(1 - h, Math.max(0, s.y + dy)); }
    if (d.kind === 'tl' || d.kind === 'bl') { x = Math.min(s.x + s.w - min, Math.max(0, s.x + dx)); w = s.x + s.w - x; }
    if (d.kind === 'tr' || d.kind === 'br') { w = Math.min(1 - s.x, Math.max(min, s.w + dx)); }
    if (d.kind === 'tl' || d.kind === 'tr') { y = Math.min(s.y + s.h - min, Math.max(0, s.y + dy)); h = s.y + s.h - y; }
    if (d.kind === 'bl' || d.kind === 'br') { h = Math.min(1 - s.y, Math.max(min, s.h + dy)); }
    onBox({ x, y, w, h });
  };
  const up = () => { drag.current = null; };

  return (
    <div ref={wrap} className="absolute inset-0 touch-none select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img ref={img} src={url} alt="Captured photo" onLoad={measure} className="absolute inset-0 h-full w-full object-contain" draggable={false} />
      {rect && (
        <div className="absolute" style={rect}>
          <div className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" aria-label="Crop area"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
            onPointerDown={down('move')}>
            {(['tl', 'tr', 'bl', 'br'] as const).map(k => (
              <span key={k} onPointerDown={down(k)} aria-hidden="true"
                className={`absolute h-7 w-7 border-white ${k[0] === 't' ? '-top-1.5 border-t-4' : '-bottom-1.5 border-b-4'} ${k[1] === 'l' ? '-left-1.5 border-l-4' : '-right-1.5 border-r-4'}`} />
            ))}
          </div>
        </div>
      )}
      <p className="absolute inset-x-0 bottom-2 text-center text-[13px] font-semibold text-white/85">Drag the box or its corners around one question</p>
    </div>
  );
};

export default CameraCapture;
