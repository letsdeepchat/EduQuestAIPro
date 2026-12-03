import React, { memo } from 'react';

/**
 * Turns the plain-text maths the AI writes (and any LaTeX it slips in) into
 * readable Unicode: x^2 → x², \frac{a}{b} → a/b, \sqrt{x} → √x, $…$ removed.
 * Results are cached, so swapping questions never re-parses the same text.
 */

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', x: 'ˣ', y: 'ʸ' };
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', n: 'ₙ', x: 'ₓ', a: 'ₐ', e: 'ₑ', o: 'ₒ', i: 'ᵢ', r: 'ᵣ', m: 'ₘ', k: 'ₖ' };

const SYMBOLS: [RegExp, string][] = [
  [/\\times/g, '×'], [/\\div/g, '÷'], [/\\cdot/g, '·'], [/\\pm/g, '±'], [/\\mp/g, '∓'],
  [/\\leq?(?![a-z])/g, '≤'], [/\\geq?(?![a-z])/g, '≥'], [/\\neq?(?![a-z])/g, '≠'], [/\\approx/g, '≈'], [/\\equiv/g, '≡'],
  [/\\infty/g, '∞'], [/\\propto/g, '∝'], [/\\therefore/g, '∴'], [/\\because/g, '∵'],
  [/\\rightarrow|\\to(?![a-z])/g, '→'], [/\\leftarrow/g, '←'], [/\\Rightarrow/g, '⇒'], [/\\Leftrightarrow/g, '⇔'],
  [/\\angle/g, '∠'], [/\\triangle/g, '△'], [/\\perp/g, '⊥'], [/\\parallel/g, '∥'], [/\\circ|\\degree/g, '°'],
  [/\\in(?![a-z])/g, '∈'], [/\\cup/g, '∪'], [/\\cap/g, '∩'], [/\\subseteq/g, '⊆'], [/\\subset/g, '⊂'], [/\\emptyset/g, '∅'],
  [/\\sum/g, 'Σ'], [/\\int/g, '∫'], [/\\partial/g, '∂'], [/\\Delta/g, 'Δ'], [/\\nabla/g, '∇'],
  [/\\alpha/g, 'α'], [/\\beta/g, 'β'], [/\\gamma/g, 'γ'], [/\\delta/g, 'δ'], [/\\epsilon|\\varepsilon/g, 'ε'],
  [/\\theta/g, 'θ'], [/\\lambda/g, 'λ'], [/\\mu/g, 'μ'], [/\\pi/g, 'π'], [/\\rho/g, 'ρ'], [/\\sigma/g, 'σ'],
  [/\\tau/g, 'τ'], [/\\phi|\\varphi/g, 'φ'], [/\\omega/g, 'ω'], [/\\Omega/g, 'Ω'], [/\\Sigma/g, 'Σ'], [/\\Pi/g, 'Π'],
  [/\\(sin|cos|tan|cot|sec|csc|log|ln|exp|lim|max|min)(?![a-z])/g, '$1'],
  [/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\quad|\\qquad/g, ' '],
  [/\\text\{([^}]*)\}|\\mathrm\{([^}]*)\}|\\mathbf\{([^}]*)\}|\\operatorname\{([^}]*)\}/g, '$1$2$3$4'],
];

const toScript = (s: string, map: Record<string, string>, mark: string) =>
  s.split('').every(c => map[c]) ? s.split('').map(c => map[c]).join('') : `${mark}(${s})`;

const cache = new Map<string, string>();
const CACHE_LIMIT = 800;

export const formatMathText = (input: string | undefined | null): string => {
  if (!input) return '';
  const hit = cache.get(input);
  if (hit !== undefined) return hit;
  let s = String(input);
  if (/[\\^_$]/.test(s)) {
    const hasLatex = /\\[a-zA-Z]/.test(s);
    // $…$ only when it wraps maths, so "$5 and $7" stays as written.
    s = s.replace(/\$\$?([^$]+?)\$\$?/g, (m, x: string) => (/[\\^_{]/.test(x) ? x : m)).replace(/\\\(|\\\)|\\\[|\\\]/g, '');
    // \frac{a}{b} and \dfrac (nested once) → (a)/(b) or a/b
    for (let i = 0; i < 3; i++) {
      s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_m, a: string, b: string) => {
        const wrap = (x: string) => (/^[\w.√²³]+$/.test(x.trim()) ? x.trim() : `(${x.trim()})`);
        return `${wrap(a)}/${wrap(b)}`;
      });
    }
    s = s.replace(/\\sqrt\[(\d+)\]\{([^{}]*)\}/g, (_m, n: string, x: string) => `${n === '3' ? '∛' : n === '4' ? '∜' : `${n}√`}(${x})`);
    s = s.replace(/\\sqrt\{([^{}]*)\}/g, (_m, x: string) => (/^[\w.]+$/.test(x) ? `√${x}` : `√(${x})`));
    s = s.replace(/\\sqrt\s*(\w)/g, '√$1');
    s = s.replace(/\^\{\\?circ\}|\^\\?circ/g, '°');
    for (const [re, rep] of SYMBOLS) s = s.replace(re, rep);
    s = s.replace(/\^\{([^{}]{1,12})\}/g, (_m, x: string) => toScript(x, SUP, '^'));
    s = s.replace(/\^(\d+|[n+-])/g, (_m, x: string) => toScript(x, SUP, '^'));
    s = s.replace(/_\{([^{}]{1,12})\}/g, (_m, x: string) => toScript(x, SUB, '_'));
    s = s.replace(/([A-Za-z\)])_(\d+)/g, (_m, b: string, x: string) => b + toScript(x, SUB, '_'));
    s = s.replace(/\\\{|\\\}/g, m => m[1]).replace(/\\%/g, '%');
    if (hasLatex) s = s.replace(/[{}]/g, '');
    s = s.replace(/[ \t]{2,}/g, ' ');
  }
  // Markdown emphasis the model sometimes adds.
  s = s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').trim();
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(input, s);
  return s;
};

interface MathTextProps {
  text?: string | null;
  className?: string;
  as?: 'p' | 'span' | 'div';
}

/** Text with readable maths, line breaks kept and long words wrapped. */
export const MathText = memo(({ text, className = '', as: Tag = 'span' }: MathTextProps) => (
  <Tag className={`whitespace-pre-line break-words [overflow-wrap:anywhere] ${className}`}>{formatMathText(text)}</Tag>
));
MathText.displayName = 'MathText';
