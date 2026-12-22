/**
 * Text out of Office, RTF and old binary documents. Pure string and byte work
 * with no DOM, so it runs in a worker (services/office.worker.ts): a large or
 * damaged file can't freeze the screen, and one that takes too long is
 * stopped. The same code runs in place where workers are missing.
 */
const utf8 = new TextDecoder();
const strFromU8 = (bytes: Uint8Array) => utf8.decode(bytes);

export type OfficeKind = 'docx' | 'pptx' | 'xlsx' | 'rtf' | 'doc' | 'ppt' | 'xls';

/** Most text an Office file may unpack to: a small zip can hide gigabytes. */
export const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;

export class FileTooBigError extends Error {
  constructor() { super('This file unpacks to more than the app can read. Split it into smaller files, or save it as a PDF.'); this.name = 'FileTooBigError'; }
}

const TEXT_PARTS = /^(word\/(document|footnotes|endnotes)|ppt\/(slides\/slide|notesSlides\/notesSlide)\d*|xl\/(sharedStrings|workbook|worksheets\/sheet\d+))\.xml$/;

/** Reads one document. Throws FileTooBigError; anything else unreadable comes back as whatever text was found. */
export async function readOffice(kind: OfficeKind, bytes: Uint8Array): Promise<string> {
  if (kind === 'rtf') return rtfText(strFromU8(bytes));
  if (kind === 'doc' || kind === 'ppt' || kind === 'xls') return legacyOfficeText(bytes);
  let zip: Record<string, Uint8Array>;
  let tooBig = false;
  try {
    const { unzipSync } = await import('fflate'); // loads only when an Office file is attached
    let total = 0;
    zip = unzipSync(bytes, {
      filter: f => {
        if (tooBig || !TEXT_PARTS.test(f.name)) return false;
        // The unzipper never writes past the size the file declares, so this bounds the memory used.
        total += f.originalSize;
        if (total > MAX_UNZIPPED_BYTES) { tooBig = true; return false; }
        return true;
      },
    });
  } catch {
    // Some phones save an old .doc/.xls with the new extension.
    return legacyOfficeText(bytes);
  }
  if (tooBig) throw new FileTooBigError();
  return kind === 'docx' ? docxText(zip) : kind === 'pptx' ? pptxText(zip) : xlsxText(zip);
}

// ------------------------------------------------------------------ text helpers

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Collapses runs of blank lines and trailing spaces. */
export const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const byNumber = (a: string, b: string) => (parseInt(a.match(/(\d+)\.xml$/)?.[1] || '0') - parseInt(b.match(/(\d+)\.xml$/)?.[1] || '0'));

/** Word (.docx): paragraphs, tabs and line breaks from word/document.xml (plus footnotes). */
export function docxText(zip: Record<string, Uint8Array>): string {
  const parts = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'].filter(p => zip[p]);
  return tidy(parts.map(p => xmlParagraphs(strFromU8(zip[p]), 'w')).join('\n\n'));
}

const xmlParagraphs = (xml: string, ns: 'w' | 'a') => decodeEntities(xml
  .replace(new RegExp(`<${ns}:tab\\s*/>`, 'g'), '\t')
  .replace(new RegExp(`<${ns}:br\\s*/>`, 'g'), '\n')
  .replace(new RegExp(`</${ns}:p>`, 'g'), '\n')
  .replace(/<[^>]+>/g, ''));

/** PowerPoint (.pptx): each slide's text, in slide order, with speaker notes. */
export function pptxText(zip: Record<string, Uint8Array>): string {
  const slides = Object.keys(zip).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort(byNumber);
  return tidy(slides.map((p, i) => {
    const body = xmlParagraphs(strFromU8(zip[p]), 'a').trim();
    const notesPath = `ppt/notesSlides/notesSlide${p.match(/(\d+)\.xml$/)![1]}.xml`;
    const notes = zip[notesPath] ? xmlParagraphs(strFromU8(zip[notesPath]), 'a').replace(/^\d+\s*$/m, '').trim() : '';
    return `Slide ${i + 1}:\n${body}${notes ? `\nNotes: ${notes}` : ''}`;
  }).join('\n\n'));
}

const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() || 'A';
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
};

/** Excel (.xlsx): every sheet as comma-separated rows (first 500 rows a sheet). */
export function xlsxText(zip: Record<string, Uint8Array>): string {
  const shared: string[] = [];
  if (zip['xl/sharedStrings.xml']) {
    const xml = strFromU8(zip['xl/sharedStrings.xml']);
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      shared.push(decodeEntities((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
    }
  }
  const names: string[] = [];
  if (zip['xl/workbook.xml']) {
    for (const m of strFromU8(zip['xl/workbook.xml']).matchAll(/<sheet[^>]*name="([^"]*)"/g)) names.push(decodeEntities(m[1]));
  }
  const sheets = Object.keys(zip).filter(p => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).sort(byNumber);
  return tidy(sheets.map((p, i) => {
    const xml = strFromU8(zip[p]);
    const rows = (xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []).slice(0, 500).map(row => {
      const cells: string[] = [];
      for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const ref = c.match(/\br="([A-Z]+)\d+"/i)?.[1] || String.fromCharCode(65 + cells.length);
        const type = c.match(/\bt="(\w+)"/)?.[1];
        const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const inline = c.match(/<is>[\s\S]*?<\/is>/)?.[0];
        let text = type === 's' && v != null ? shared[Number(v)] ?? ''
          : inline ? decodeEntities(inline.replace(/<[^>]+>/g, ''))
          : v != null ? decodeEntities(v) : '';
        if (/[",\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
        cells[colIndex(ref)] = text;
      }
      return Array.from(cells, c => c ?? '').join(',').replace(/,+$/, '');
    }).filter(Boolean);
    return `Sheet ${names[i] || i + 1}:\n${rows.join('\n')}`;
  }).join('\n\n'));
}

/** Rich Text (.rtf): drops control words, groups and binary data, keeps text and paragraph breaks. */
export function rtfText(rtf: string): string {
  // Drop destination groups that hold no text (font and colour tables, styles, metadata, pictures, \* groups).
  let s = '';
  const skip = /^\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|header|footer|listtable|listoverridetable|generator)/;
  for (let i = 0; i < rtf.length; i++) {
    if (rtf[i] === '{' && rtf[i - 1] !== '\\' && skip.test(rtf.slice(i, i + 24))) {
      let depth = 0;
      for (; i < rtf.length; i++) {
        if (rtf[i] === '\\') { i++; continue; }
        if (rtf[i] === '{') depth++;
        else if (rtf[i] === '}' && --depth === 0) break;
      }
      continue;
    }
    s += rtf[i];
  }
  s = s.replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode((Number(n) + 65536) % 65536))
    .replace(/\\(par|line|row)\b ?/g, '\n')
    .replace(/\\(tab|cell)\b ?/g, '\t')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/\\([{}\\])/g, '$1')
    .replace(/[{}]/g, '');
  return tidy(s);
}

/**
 * Old binary Office files (.doc .ppt .xls): pulls readable text runs out of
 * the file (UTF-16 and 8-bit), skipping the format's own boilerplate. Not
 * exact, but enough for a syllabus or a question list.
 */
export function legacyOfficeText(bytes: Uint8Array): string {
  const runs: string[] = [];
  const ok = (c: number) => (c >= 0x20 && c < 0x7f) || c === 0x09 || c === 0x0a || c === 0x0d || (c >= 0xa0 && c < 0x2000) || (c >= 0x2010 && c <= 0x22ff) || (c >= 0x0900 && c <= 0x0dff);
  // UTF-16LE
  let cur = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    if (ok(c)) cur += String.fromCharCode(c);
    else { if (cur.trim().length >= 6) runs.push(cur); cur = ''; }
  }
  if (cur.trim().length >= 6) runs.push(cur);
  // 8-bit (Word 97 stores plain text this way when it is all Latin-1)
  cur = '';
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if ((c >= 0x20 && c < 0x7f) || c === 0x0d || c === 0x09) cur += String.fromCharCode(c);
    else { if (cur.trim().length >= 12 && /[a-z]{3,}\s+[a-z]{2,}/i.test(cur)) runs.push(cur); cur = ''; }
  }
  if (cur.trim().length >= 12) runs.push(cur);
  const noise = /^(Microsoft|Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|PowerPoint Document|Workbook|Times New Roman|Arial|Calibri|Normal|Default Paragraph Font|Table Normal|Heading \d|_PID_|Office Theme|Title Slide|Click to edit|Arial Unicode)/i;
  const seen = new Set<string>();
  const out = runs
    .map(r => r.replace(/\r/g, '\n').replace(/[\u0000-\u0008]/g, '').trim())
    .filter(r => r.length >= 4 && !noise.test(r) && /[\p{L}]{2,}/u.test(r) && !/^[A-Z0-9_]{4,}$/.test(r))
    .filter(r => (seen.has(r) ? false : (seen.add(r), true)));
  return tidy(out.join('\n'));
}
