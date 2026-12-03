import React, { memo, useEffect, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { UserPreferences } from '../../types';
import { generateDiagram, isDiagramDrawingAvailable } from '../../services/aiService';
import { MathText } from './mathText';

interface DiagramAssetSlotProps {
  /** A figure that already exists (older saved papers). */
  imageUrl?: string;
  /** What the figure shows; drawn on demand when the question is on screen. */
  diagramPrompt?: string;
  /** Needed to draw; without it only the description is shown. */
  prefs?: UserPreferences;
}

/**
 * Space for a question's figure. Text never waits for it: the figure is
 * requested only when this question is shown, cached, and replaced by its
 * written description if it can't be drawn.
 */
export const DiagramAssetSlot = memo(({ imageUrl, diagramPrompt, prefs }: DiagramAssetSlotProps) => {
  const canDraw = !imageUrl && !!diagramPrompt && !!prefs && isDiagramDrawingAvailable(prefs);
  const [src, setSrc] = useState<string | undefined>(imageUrl);
  const [loading, setLoading] = useState(canDraw);

  useEffect(() => {
    setSrc(imageUrl);
    if (!canDraw) { setLoading(false); return; }
    let live = true;
    setLoading(true);
    generateDiagram(diagramPrompt!, prefs!).then(url => {
      if (!live) return;
      setSrc(url);
      setLoading(false);
    });
    return () => { live = false; };
  }, [imageUrl, diagramPrompt, canDraw]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!src && !diagramPrompt) return null;

  if (src) {
    return (
      <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <img src={src} alt={diagramPrompt || 'Question figure'} className="mx-auto h-auto max-h-[42vh] w-full object-contain" referrerPolicy="no-referrer" />
      </figure>
    );
  }

  return (
    <figure className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3.5" aria-busy={loading}>
      {loading && <div className="mb-3 h-36 w-full animate-pulse rounded-xl bg-slate-200/70" />}
      <figcaption className="flex gap-2 text-[13px] leading-relaxed text-slate-600">
        <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span className="min-w-0 flex-1">
          <span className="font-semibold text-slate-700">{loading ? 'Drawing figure… ' : 'Figure: '}</span>
          <MathText text={diagramPrompt} />
        </span>
      </figcaption>
    </figure>
  );
});
DiagramAssetSlot.displayName = 'DiagramAssetSlot';
