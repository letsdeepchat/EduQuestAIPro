import React, { useMemo } from 'react';
import { prepare } from 'pretext';

interface PretextTextProps {
  text: string;
  font?: string;
  width?: number;
  className?: string;
  as?: 'p' | 'span' | 'div' | 'h1' | 'h2' | 'h3' | 'h4';
}

/**
 * PretextText uses Pretext.js for high-performance text layout.
 * It calculates text dimensions without DOM reads, preventing layout thrashing.
 */
export const PretextText: React.FC<PretextTextProps> = ({ 
  text, 
  font = '14px Inter', 
  width, 
  className = '',
  as: Component = 'p'
}) => {
  // We use useMemo to avoid re-calculating layout on every render
  // unless text, font, or width changes.
  const layout = useMemo(() => {
    try {
      return prepare({
        text,
        font,
        width: width || 1000, // Default large width if not specified
      });
    } catch (e) {
      console.warn('Pretext layout failed:', e);
      return null;
    }
  }, [text, font, width]);

  // If layout fails or isn't supported, fallback to standard rendering
  if (!layout) {
    return <Component className={className}>{text}</Component>;
  }

  return (
    <Component 
      className={className}
      style={{ 
        height: width ? `${layout.height}px` : 'auto',
        contain: 'layout text' // Browser optimization hint
      }}
    >
      {text}
    </Component>
  );
};
