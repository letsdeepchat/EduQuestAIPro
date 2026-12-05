import { jsPDF } from 'jspdf';
import { savePdf } from '../../lib/native';
import type { Question } from '../../types';
import { formatMathText } from '../exam/mathText';
import { statusOf } from './reviewModel';

export interface ReviewPdfData {
  questions: Question[];
  answers: (number | null)[];
  score: number;
  total: number;
  accuracy: number;
  examType?: string;
  topicName?: string;
}

/*
 * Full-colour A4 report drawn page by page on a canvas in the app's Cloud
 * palette: header banner, metric cards, section badges, green/red answers and
 * solution blocks. The canvas uses the device's fonts, so every language and
 * maths symbol prints as it looks in the app. One page is held in memory at a time.
 */

const W = 1190, H = 1684, M = 64, PAD = 26, GAP = 18; // A4 at 144 dpi
const FONT = `'Inter','Hind',system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans',sans-serif`;
const C = {
  brand: '#C96442', brandSoft: '#FCF3EE', brandText: '#A84F32', ink: '#1F1E1D', muted: '#5C5A55', line: '#E5E2DC', paper: '#FAF9F6',
  ok: '#2E7D5B', okSoft: '#E8F3EC', bad: '#B42318', badSoft: '#FDECEA', skip: '#75716A', skipSoft: '#F4F3EE',
  sol: '#7A4E00', solSoft: '#FFF6E5', solBar: '#E0A23B', violet: '#6B4FA0', violetSoft: '#F3EEFB',
};
const BADGES = [['#FCF3EE', '#A84F32'], ['#E8F3EC', '#2E7D5B'], ['#EEF2FB', '#3B5BA5'], ['#F3EEFB', '#6B4FA0'], ['#FFF6E5', '#7A4E00'], ['#E9F5F7', '#22707D']];

type G = CanvasRenderingContext2D;
interface Row { h: number; draw: (g: G, y: number) => void }

const setFont = (g: G, size: number, weight = 400) => { g.font = `${weight} ${size}px ${FONT}`; };
const box = (g: G, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) => {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
};
const graphemes = (s: string): string[] => {
  const Seg = (Intl as any).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x: any) => x.segment) : Array.from(s);
};
/** Word wrap; words wider than the line (or scripts without spaces) break between characters. */
const wrap = (g: G, text: string, width: number): string[] => {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.match(/\S+\s*/g) || ['']) {
      if (g.measureText(line + word).width <= width) { line += word; continue; }
      if (line) out.push(line.trimEnd());
      line = '';
      if (g.measureText(word).width <= width) { line = word; continue; }
      for (const ch of graphemes(word)) {
        if (line && g.measureText(line + ch).width > width) { out.push(line); line = ''; }
        line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
};
const pill = (g: G, x: number, y: number, label: string, bg: string, fg: string, right = false) => {
  setFont(g, 17, 700);
  const w = g.measureText(label).width + 26;
  const left = right ? x - w : x;
  box(g, left, y, w, 34, 17, bg);
  g.fillStyle = fg; g.fillText(label, left + 13, y + 23);
  return w;
};

/** Text lines as rows, so a long passage can continue on the next page. */
const textRows = (g: G, text: string, width: number, size: number, weight: number, color: string, x: number, lh = Math.round(size * 1.45), bg?: (g: G, y: number, h: number) => void): Row[] => {
  setFont(g, size, weight);
  return wrap(g, text, width).map(line => ({
    h: lh,
    draw: (gg, y) => { bg?.(gg, y, lh); setFont(gg, size, weight); gg.fillStyle = color; gg.fillText(line, x, y + lh * 0.74); },
  }));
};
const space = (h: number): Row => ({ h, draw: () => {} });

class Pages {
  readonly canvas = document.createElement('canvas');
  readonly g: G;
  readonly pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true });
  y = M;
  count = 0;
  constructor(private footer: string) {
    this.canvas.width = W; this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.start();
  }
  private start() { this.g.fillStyle = '#FFFFFF'; this.g.fillRect(0, 0, W, H); this.y = M; this.count++; }
  room() { return H - M - 40 - this.y; }
  flush() {
    const g = this.g;
    setFont(g, 16, 500); g.fillStyle = C.muted; g.textAlign = 'center';
    g.fillText(`${this.footer} · Page ${this.count}`, W / 2, H - 34);
    g.textAlign = 'left';
    if (this.count > 1) this.pdf.addPage();
    this.pdf.addImage(this.canvas.toDataURL('image/jpeg', 0.8), 'JPEG', 0, 0, 595.28, 841.89, undefined, 'FAST');
  }
  next() { this.flush(); this.start(); }
  /** A card that continues onto the next page when it doesn't fit. */
  card(rows: Row[], fill = '#FFFFFF', stroke = C.line) {
    const total = rows.reduce((a, r) => a + r.h, 0) + PAD * 2;
    // Keep a question on one page unless that would leave a large gap.
    if (total > this.room() && total <= H - 2 * M - 40 && this.room() < (H - 2 * M) * 0.35) this.next();
    let i = 0;
    while (i < rows.length) {
      if (this.room() < PAD * 2 + rows[i].h) this.next();
      let h = PAD, j = i;
      while (j < rows.length && h + rows[j].h + PAD <= this.room()) h += rows[j++].h;
      if (j === i) h += rows[j++].h;
      h += PAD;
      box(this.g, M, this.y, W - 2 * M, h, 16, fill, stroke);
      let y = this.y + PAD;
      for (let k = i; k < j; k++) { rows[k].draw(this.g, y); y += rows[k].h; }
      this.y += h + GAP;
      i = j;
    }
  }
}

function header(p: Pages, d: ReviewPdfData, counts: Record<string, number>) {
  const g = p.g;
  box(g, M, M, W - 2 * M, 176, 18, C.brand);
  setFont(g, 18, 700); g.fillStyle = '#F8E4D9'; g.fillText('EDUQUESTAI · SOLUTIONS REPORT', M + 36, M + 46);
  setFont(g, 40, 800); g.fillStyle = '#FFFFFF';
  g.fillText(wrap(g, d.examType || 'Exam paper', W - 2 * M - 72)[0], M + 36, M + 100);
  setFont(g, 21, 500); g.fillStyle = '#FCF3EE';
  g.fillText(wrap(g, `${d.topicName ? `${d.topicName} · ` : ''}${new Date().toLocaleDateString()}`, W - 2 * M - 72)[0], M + 36, M + 142);
  p.y = M + 176 + 24;

  const cards: [string, string, string, string][] = [
    [`${d.score}/${d.total}`, 'Score', C.brandSoft, C.brandText],
    [`${Math.round(d.accuracy)}%`, 'Accuracy', C.violetSoft, C.violet],
    [String(counts.correct), 'Correct', C.okSoft, C.ok],
    [String(counts.incorrect), 'Wrong', C.badSoft, C.bad],
    [String(counts.unanswered), 'Skipped', C.skipSoft, C.skip],
  ];
  const cw = (W - 2 * M - 4 * 16) / 5;
  cards.forEach(([value, label, bg, fg], i) => {
    const x = M + i * (cw + 16);
    box(g, x, p.y, cw, 112, 14, bg);
    g.textAlign = 'center';
    setFont(g, 36, 800); g.fillStyle = fg; g.fillText(value, x + cw / 2, p.y + 58);
    setFont(g, 16, 700); g.fillText(label.toUpperCase(), x + cw / 2, p.y + 90);
    g.textAlign = 'left';
  });
  p.y += 112 + 28;
}

function questionRows(g: G, q: Question, n: number, answer: number | null, badge: string[] | null): Row[] {
  const x = M + PAD, w = W - 2 * M - 2 * PAD;
  const status = statusOf(q, answer);
  const [stLabel, stBg, stFg] = status === 'correct' ? ['✓ Correct', C.okSoft, C.ok] : status === 'incorrect' ? ['✗ Wrong', C.badSoft, C.bad] : ['Skipped', C.skipSoft, C.skip];
  const section = q.section || q.category;
  const rows: Row[] = [{
    h: 50,
    draw: (gg, y) => {
      let at = x + pill(gg, x, y, `Q${n}`, C.brand, '#FFFFFF') + 10;
      if (section && badge) { setFont(gg, 17, 700); at += pill(gg, at, y, wrap(gg, section, 420)[0], badge[0], badge[1]) + 10; }
      if (q.difficulty) pill(gg, at, y, q.difficulty, C.paper, C.muted);
      pill(gg, x + w, y, stLabel, stBg, stFg, true);
    },
  }];
  const block = (fill: string) => (gg: G, y: number, h: number) => { gg.fillStyle = fill; gg.fillRect(x, y, w, h); };
  if (q.passage) rows.push(...textRows(g, formatMathText(q.passage), w - 32, 19, 400, C.muted, x + 16, 28, block(C.paper)), space(14));
  if (q.assertion && q.reason) rows.push(...textRows(g, `Assertion (A): ${formatMathText(q.assertion)}\nReason (R): ${formatMathText(q.reason)}`, w - 32, 20, 500, C.ink, x + 16, 30, block(C.paper)), space(14));
  rows.push(...textRows(g, formatMathText(q.text || (q as any).question || ''), w, 24, 600, C.ink, x, 35), space(12));

  // Options: two per row when every option fits on one line at half width.
  const opts = q.options.map((opt, i) => {
    const right = i === q.correctAnswer, mine = i === answer;
    const [bg, border, fg] = right ? [C.okSoft, C.ok, C.ok] : mine ? [C.badSoft, C.bad, C.bad] : [C.paper, C.line, C.ink];
    return { text: formatMathText(opt), right, mine, bg, border, fg, tag: right ? (mine ? '✓ Yours' : '✓ Correct') : mine ? '✗ Yours' : '' };
  });
  const tagW = (t: string) => { setFont(g, 16, 700); return t ? g.measureText(t).width + 14 : 0; };
  const half = (w - 12) / 2;
  setFont(g, 20, 600);
  const cols = opts.every(o => g.measureText(o.text).width <= half - 66 - tagW(o.tag)) ? 2 : 1;
  const cw = cols === 2 ? half : w;
  const optBox = (gg: G, o: typeof opts[number], i: number, ox: number, y: number, lines: string[], h: number) => {
    box(gg, ox, y, cw, h, 10, o.bg, o.border);
    gg.beginPath(); gg.arc(ox + 26, y + 23, 14, 0, Math.PI * 2); gg.fillStyle = o.right || o.mine ? o.border : '#FFFFFF'; gg.fill();
    setFont(gg, 15, 800); gg.fillStyle = o.right || o.mine ? '#FFFFFF' : C.muted; gg.textAlign = 'center';
    gg.fillText(String.fromCharCode(65 + i), ox + 26, y + 28); gg.textAlign = 'left';
    setFont(gg, 20, o.right ? 600 : 400); gg.fillStyle = o.fg;
    lines.forEach((l, k) => gg.fillText(l, ox + 50, y + 30 + k * 28));
    if (o.tag) { setFont(gg, 16, 700); gg.fillStyle = o.border; gg.textAlign = 'right'; gg.fillText(o.tag, ox + cw - 12, y + 29); gg.textAlign = 'left'; }
  };
  for (let i = 0; i < opts.length; i += cols) {
    const group = opts.slice(i, i + cols).map((o, k) => {
      setFont(g, 20, o.right ? 600 : 400);
      return { o, i: i + k, lines: wrap(g, o.text, cw - 62 - tagW(o.tag)) };
    });
    const h = Math.max(...group.map(c => c.lines.length)) * 28 + 18;
    rows.push({ h: h + 10, draw: (gg, y) => group.forEach((c, k) => optBox(gg, c.o, c.i, x + k * (half + 12), y, c.lines, h)) });
  }

  const solution = [formatMathText(q.explanation || ''), ...(q.steps || []).map((s, i) => `${i + 1}. ${formatMathText(s)}`)].filter(Boolean).join('\n');
  if (solution) {
    const sol = (gg: G, y: number, h: number) => { gg.fillStyle = C.solSoft; gg.fillRect(x, y, w, h); gg.fillStyle = C.solBar; gg.fillRect(x, y, 6, h); };
    rows.push(space(8), ...textRows(g, 'Solution', w - 40, 18, 800, C.sol, x + 22, 34, sol), ...textRows(g, solution, w - 40, 20, 400, '#5A3A00', x + 22, 30, sol), { h: 12, draw: (gg, y) => sol(gg, y, 12) });
  }
  return rows;
}

/** Builds and saves the colour PDF; falls back to the browser's print dialog if drawing fails. */
export async function downloadReviewPdf(d: ReviewPdfData) {
  try {
    await (document as any).fonts?.ready;
    const counts = { correct: 0, incorrect: 0, unanswered: 0 };
    d.questions.forEach((q, i) => { counts[statusOf(q, d.answers[i])]++; });
    const p = new Pages(`EduQuestAI · ${d.examType || 'Solutions report'}`);
    header(p, d, counts);
    const sections = [...new Set(d.questions.map(q => q.section || q.category).filter(Boolean))] as string[];
    for (let i = 0; i < d.questions.length; i++) {
      const q = d.questions[i];
      const s = sections.indexOf((q.section || q.category) as string);
      p.card(questionRows(p.g, q, i + 1, d.answers[i] ?? null, s >= 0 ? BADGES[s % BADGES.length] : null));
      if (i % 8 === 7) await new Promise(r => setTimeout(r)); // keep the screen responsive on long papers
    }
    p.flush();
    await savePdf(p.pdf, `EduQuestAI_Report_${Date.now()}.pdf`);
  } catch (error) {
    console.error('PDF report failed:', error);
    alert('Could not create the PDF. Please use your browser\'s print option instead.');
  }
}
