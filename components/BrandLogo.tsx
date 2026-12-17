import React from 'react';

/**
 * EduQuestAI emblem: an open book whose pages meet at a spine, with a
 * four-point spark above it linked to the page corners by two neural
 * nodes. Pure vector, so it stays sharp at any screen density.
 */
export const BrandMark: React.FC<{ size?: number; className?: string; title?: string }> = ({ size = 36, className, title }) => {
  const id = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="6" y1="4" x2="42" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E08A68" />
          <stop offset="1" stopColor="#B4512F" />
        </linearGradient>
        <linearGradient id={`${id}-page`} x1="24" y1="18" x2="24" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FBEDE5" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="13" fill={`url(#${id}-bg)`} />
      <rect x="1.5" y="1.5" width="45" height="45" rx="12.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" />
      {/* neural links from the spark to the page corners */}
      <path d="M24 13.2 L13.6 19.4 M24 13.2 L34.4 19.4" stroke="#FFF4EC" strokeOpacity="0.75" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="13.2" cy="19.6" r="2.1" fill="#FFF4EC" />
      <circle cx="34.8" cy="19.6" r="2.1" fill="#FFF4EC" />
      {/* open book */}
      <path d="M10.5 22.6c4.6-1.5 9.1-.9 13.5 2.1v13.2c-4.4-2.8-8.9-3.4-13.5-1.9z" fill={`url(#${id}-page)`} />
      <path d="M37.5 22.6c-4.6-1.5-9.1-.9-13.5 2.1v13.2c4.4-2.8 8.9-3.4 13.5-1.9z" fill="#FFFFFF" fillOpacity="0.86" />
      <path d="M24 24.7v13.2" stroke="#B4512F" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M14 27.4c2.5-.5 4.9-.1 7.2 1.1M14 31.1c2.5-.5 4.9-.1 7.2 1.1M34 27.4c-2.5-.5-4.9-.1-7.2 1.1M34 31.1c-2.5-.5-4.9-.1-7.2 1.1" fill="none" stroke="#C96442" strokeOpacity="0.32" strokeWidth="0.9" strokeLinecap="round" />
      {/* spark */}
      <path d="M24 6.4l1.55 3.95 3.95 1.55-3.95 1.55L24 17.4l-1.55-3.95-3.95-1.55 3.95-1.55z" fill="#FFF4EC" />
    </svg>
  );
};

/**
 * A one-line label that always spans exactly the width of its container and
 * never more: the font shrinks if the text is too long (large system font
 * scale), and the letter spacing opens up so both edges line up with the
 * wordmark above. Width 0 + min-width 100% means the label never widens the
 * container; the wordmark alone sets it.
 */
export const FitLine: React.FC<{ text: string; maxPx?: number; className?: string }> = ({ text, maxPx = 9.5, className = '' }) => {
  const box = React.useRef<HTMLSpanElement>(null);
  const inner = React.useRef<HTMLSpanElement>(null);
  const [fit, setFit] = React.useState<{ size: number; spacing: number } | null>(null);
  React.useLayoutEffect(() => {
    const el = box.current, label = inner.current;
    if (!el || !label) return;
    const measure = () => {
      const avail = el.clientWidth;
      if (!avail) return;
      // Natural width at the largest size with no extra spacing.
      const prevSize = label.style.fontSize, prevSpacing = label.style.letterSpacing, prevMargin = label.style.marginRight;
      label.style.fontSize = `${maxPx}px`;
      label.style.letterSpacing = '0px';
      label.style.marginRight = '0px';
      const natural = label.scrollWidth || 1;
      const size = Math.max(6, Math.min(maxPx, (maxPx * avail) / natural));
      const width = (natural * size) / maxPx;
      const gaps = Math.max(1, text.length - 1);
      const spacing = Math.max(0, Math.min(size * 0.45, (avail - width) / gaps - 0.05));
      // Put back what React rendered; React re-renders only if the fit changed.
      label.style.fontSize = prevSize;
      label.style.letterSpacing = prevSpacing;
      label.style.marginRight = prevMargin;
      setFit(f => (f && Math.abs(f.size - size) < 0.05 && Math.abs(f.spacing - spacing) < 0.05 ? f : { size, spacing }));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => ro?.disconnect();
  }, [text, maxPx]);
  return (
    <span ref={box} className={`block overflow-hidden whitespace-nowrap ${className}`} style={{ width: 0, minWidth: '100%' }}>
      <span ref={inner} className="inline-block" data-fit
        style={fit ? { fontSize: fit.size, letterSpacing: fit.spacing, marginRight: -fit.spacing } : { fontSize: maxPx, letterSpacing: '0.06em' }}>
        {text}
      </span>
    </span>
  );
};

/**
 * Where the ink of one line of text sits inside its line box: how far the
 * tallest glyph's top is below the box top, and how far the baseline (or
 * the lowest glyph) is above the box bottom. Measured with the font that is
 * actually in use, so it holds for the web font and for its fallback.
 */
export function inkInsets(el: HTMLElement, text: string, toBaseline = false): { top: number; bottom: number } | null {
  const cs = getComputedStyle(el);
  const size = parseFloat(cs.fontSize);
  const lh = cs.lineHeight === 'normal' ? NaN : parseFloat(cs.lineHeight);
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx || !size || !Number.isFinite(lh)) return null;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = ctx.measureText(cs.textTransform === 'uppercase' ? text.toUpperCase() : text);
  const fA = m.fontBoundingBoxAscent ?? size * 0.92, fD = m.fontBoundingBoxDescent ?? size * 0.24;
  const baseline = (lh - (fA + fD)) / 2 + fA;
  const top = baseline - m.actualBoundingBoxAscent;
  const bottom = lh - (baseline + (toBaseline ? 0 : m.actualBoundingBoxDescent));
  return Number.isFinite(top) && Number.isFinite(bottom) ? { top, bottom } : null;
}

const TITLE = 'EduQuestAI';
const SUBTITLE = 'Exam AI Platform';

/**
 * Emblem plus the EduQuestAI wordmark and the "Exam AI Platform" subtitle.
 * The two lines form one block exactly as tall as the emblem: the top of the
 * title's tallest letter lines up with the emblem's top, the subtitle's
 * baseline with its bottom, so the gap between the lines stays tight. The
 * subtitle is never wider than the title.
 */
export const BrandLogo: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
  const title = React.useRef<HTMLSpanElement>(null);
  const sub = React.useRef<HTMLSpanElement>(null);
  const [trim, setTrim] = React.useState<{ t: number; b: number } | null>(null);
  React.useLayoutEffect(() => {
    const measure = () => {
      const label = sub.current?.querySelector<HTMLElement>('[data-fit]');
      if (!title.current || !label) return;
      const t = inkInsets(title.current, TITLE);
      const b = inkInsets(label, SUBTITLE, true);
      if (!t || !b) return;
      setTrim(prev => (prev && Math.abs(prev.t - t.top) < 0.1 && Math.abs(prev.b - b.bottom) < 0.1 ? prev : { t: t.top, b: b.bottom }));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (sub.current) ro?.observe(sub.current);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => ro?.disconnect();
  }, []);
  return (
    <button type="button" onClick={onClick} className="flex min-w-0 items-center gap-2.5 text-left" aria-label="EduQuestAI home">
      <BrandMark size={36} className="shrink-0 drop-shadow-[0_2px_6px_rgba(201,100,66,0.28)]" />
      <span className="inline-flex h-9 min-w-0 flex-col justify-between overflow-visible" data-testid="brand-wordmark">
        <span ref={title} className="whitespace-nowrap font-display text-[clamp(21px,7vw,24px)] font-extrabold leading-none tracking-[-0.025em] text-[#1F1E1D]" data-testid="brand-title"
          style={trim ? { marginTop: -trim.t } : undefined}>
          EduQuest<span className="text-[#C96442]">AI</span>
        </span>
        <span ref={sub} className="block" style={trim ? { marginBottom: -trim.b } : undefined}>
          <FitLine text={SUBTITLE} maxPx={12} className="font-semibold uppercase leading-none text-[#75716A]" />
        </span>
      </span>
    </button>
  );
};

export default BrandLogo;
