/**
 * Reads the files and photos students attach (Custom Exam, Lens) into text
 * and images for the AI. Everything runs on the device: text is pulled out of
 * documents locally; only photos and scanned pages go to an image-reading
 * model (see readImagesAsText in services/lens.ts).
 *
 * Formats (16): images .jpg .jpeg .png .webp .heic; documents .pdf .doc .docx
 * .rtf; text .txt .md; slides and tables .ppt .pptx .csv .xls .xlsx.
 * Office Open XML files (.docx .pptx .xlsx) are zip archives of XML and are
 * read exactly. The old binary Office formats (.doc .ppt .xls) are read best
 * effort (their text runs); students are told to save as .docx/.pdf if
 * nothing readable comes out.
 */
// fflate (the unzipper) loads only when an Office file is attached.
const utf8 = new TextDecoder();
const strFromU8 = (bytes: Uint8Array) => utf8.decode(bytes);
import type { ImagePart } from './aiService';

export type AttachKind = 'image' | 'pdf' | 'docx' | 'doc' | 'rtf' | 'text' | 'pptx' | 'ppt' | 'csv' | 'xlsx' | 'xls';

const EXT_KIND: Record<string, AttachKind> = {
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', heic: 'image', heif: 'image',
  pdf: 'pdf', doc: 'doc', docx: 'docx', rtf: 'rtf',
  txt: 'text', md: 'text', markdown: 'text',
  ppt: 'ppt', pptx: 'pptx', csv: 'csv', xls: 'xls', xlsx: 'xlsx',
};

/** The extensions shown to students (16). */
export const SUPPORTED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'pdf', 'doc', 'docx', 'rtf', 'txt', 'md', 'ppt', 'pptx', 'csv', 'xls', 'xlsx'];

/** For <input accept>: extensions plus MIME types (some Android pickers filter on MIME only). */
export const ACCEPT_ALL = [
  ...SUPPORTED_EXTENSIONS.map(e => `.${e}`),
  'image/*', 'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'application/rtf', 'text/rtf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',');

export const ACCEPT_IMAGES = 'image/*,.jpg,.jpeg,.png,.webp,.heic';

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 80 * 1024 * 1024;
/** Pages of a scanned PDF sent as images (each one is an AI request). */
export const MAX_SCANNED_PAGES = 40;
/** Pages of a PDF read at all. */
export const MAX_PDF_PAGES = 150;

const MIME_KIND: [RegExp, AttachKind][] = [
  [/^image\//, 'image'], [/pdf/, 'pdf'], [/wordprocessingml/, 'docx'], [/msword/, 'doc'], [/rtf/, 'rtf'],
  [/presentationml/, 'pptx'], [/ms-powerpoint/, 'ppt'], [/spreadsheetml/, 'xlsx'], [/ms-excel/, 'xls'],
  [/csv/, 'csv'], [/^text\//, 'text'],
];

export const extensionOf = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

/** The kind of a file from its extension (then its MIME type), or null if it can't be read. */
export const kindOf = (name: string, mime = ''): AttachKind | null =>
  EXT_KIND[extensionOf(name)] || MIME_KIND.find(([re]) => re.test(mime))?.[1] || null;

export interface Attachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  kind: AttachKind;
  file: Blob;
  /** Object URL of a small preview, for photos. */
  thumb?: string;
  source: 'camera' | 'file';
}

export interface AddResult { added: Attachment[]; rejected: { name: string; reason: string }[] }

let seq = 0;

/** Checks type, size and count, and wraps accepted files as attachments. */
export function acceptFiles(files: File[] | FileList, existing: Attachment[] = [], source: Attachment['source'] = 'file'): AddResult {
  const added: Attachment[] = [];
  const rejected: AddResult['rejected'] = [];
  let total = existing.reduce((n, a) => n + a.size, 0);
  for (const f of Array.from(files)) {
    const kind = kindOf(f.name, f.type);
    if (!kind) { rejected.push({ name: f.name, reason: `.${extensionOf(f.name) || '?'} files can't be read. Use PDF, Word, PowerPoint, Excel, text or a photo.` }); continue; }
    if (f.size === 0) { rejected.push({ name: f.name, reason: 'The file is empty.' }); continue; }
    if (f.size > MAX_FILE_BYTES) { rejected.push({ name: f.name, reason: `Too large (${formatBytes(f.size)}). The limit is ${formatBytes(MAX_FILE_BYTES)} a file.` }); continue; }
    if (existing.length + added.length >= MAX_FILES) { rejected.push({ name: f.name, reason: `Up to ${MAX_FILES} files at a time.` }); continue; }
    if (total + f.size > MAX_TOTAL_BYTES) { rejected.push({ name: f.name, reason: `All files together can be up to ${formatBytes(MAX_TOTAL_BYTES)}.` }); continue; }
    total += f.size;
    added.push({
      id: `att-${Date.now().toString(36)}-${++seq}`,
      name: f.name || `file-${seq}`,
      size: f.size,
      mime: f.type || '',
      kind,
      file: f,
      thumb: kind === 'image' && typeof URL !== 'undefined' && URL.createObjectURL && !/heic|heif/i.test(f.type + f.name) ? URL.createObjectURL(f) : undefined,
      source,
    });
  }
  return { added, rejected };
}

export const releaseAttachment = (a: Attachment) => { if (a.thumb) try { URL.revokeObjectURL(a.thumb); } catch { /* */ } };

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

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

/** File bytes (FileReader where Blob.arrayBuffer is missing, e.g. older WebViews). */
export const readBytes = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error || new Error('Could not read the file'));
    r.readAsArrayBuffer(blob);
  });
};

const readText = async (blob: Blob): Promise<string> =>
  typeof blob.text === 'function' ? blob.text() : new TextDecoder().decode(await readBytes(blob));

// ------------------------------------------------------------------ images

const loadImage = (blob: Blob): Promise<CanvasImageSource & { width: number; height: number }> => {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob) as any;
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img as any); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened.')); };
    img.src = url;
  });
};

const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => reject(r.error || new Error('Could not read the file'));
  r.readAsDataURL(blob);
});

/** Draws a source onto a canvas no larger than maxSide and returns JPEG base64. */
export function canvasToImagePart(canvas: HTMLCanvasElement, quality = 0.8): ImagePart {
  return { mime: 'image/jpeg', data: canvas.toDataURL('image/jpeg', quality).replace(/^data:[^,]*,/, '') };
}

export function scaledCanvas(src: CanvasImageSource & { width: number; height: number }, maxSide = 1800, crop?: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const sx = crop ? crop.x : 0, sy = crop ? crop.y : 0;
  const sw = crop ? crop.w : src.width, sh = crop ? crop.h : src.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * A photo as a JPEG for the AI (at most 1800 px a side at 80% quality, which keeps small print
 * readable and the request small). HEIC photos that the phone's browser can't
 * decode are sent as they are (only Gemini reads them).
 */
export async function imageToPart(blob: Blob, name = ''): Promise<ImagePart> {
  try {
    const img = await loadImage(blob);
    const canvas = scaledCanvas(img);
    (img as any).close?.(); // an ImageBitmap holds the full-size decoded photo until closed
    const part = canvasToImagePart(canvas);
    canvas.width = canvas.height = 0; // free the pixels now, not at the next GC
    return part;
  } catch (err) {
    if (/heic|heif/i.test(blob.type + name)) return { mime: 'image/heic', data: await blobToBase64(blob) };
    throw err;
  }
}

// ------------------------------------------------------------------ PDF

let pdfjsPromise: Promise<any> | null = null;
/** pdf.js is loaded only when a PDF is attached (it is large). */
export const loadPdfJs = () => {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.mjs?url'),
    ]).then(([lib, worker]: any[]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    }).catch(err => { pdfjsPromise = null; throw err; });
  }
  return pdfjsPromise;
};

export interface PdfRead {
  pages: number;
  /** Text of each page (empty for scanned pages). */
  pageTexts: string[];
  /** Page images for pages without a text layer (scanned papers). */
  scans: { page: number; image: ImagePart }[];
  truncated: boolean;
}

/** Lines from pdf.js text items, keeping line breaks where the PDF has them. */
const pageLines = (items: any[]) => {
  let out = '';
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    out += it.str;
    if (it.hasEOL) out += '\n';
    else if (it.str && !/\s$/.test(it.str)) out += ' ';
  }
  return out.replace(/ +\n/g, '\n');
};

export async function readPdf(blob: Blob, opts: { onPage?: (done: number, total: number) => void; signal?: AbortSignal } = {}): Promise<PdfRead> {
  const pdfjs = await loadPdfJs();
  const data = await readBytes(blob);
  let doc: any;
  try {
    doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and attach it again.');
    throw new Error('This PDF could not be opened. It may be damaged.');
  }
  const total = Math.min(doc.numPages, MAX_PDF_PAGES);
  const pageTexts: string[] = [];
  const scans: PdfRead['scans'] = [];
  for (let n = 1; n <= total; n++) {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const text = tidy(pageLines(content.items));
    pageTexts.push(text);
    // A page with (almost) no text layer is a scan or a photo: render it for the AI to read.
    if (text.replace(/\s/g, '').length < 40 && scans.length < MAX_SCANNED_PAGES) {
      const viewport = page.getViewport({ scale: 1 });
      const scale = Math.min(2.2, 1800 / Math.max(viewport.width, viewport.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      scans.push({ page: n, image: canvasToImagePart(canvas, 0.8) });
    }
    page.cleanup?.();
    opts.onPage?.(n, total);
  }
  doc.destroy?.();
  return { pages: doc.numPages, pageTexts, scans, truncated: doc.numPages > total };
}

// ------------------------------------------------------------------ one attachment

export interface ExtractedFile {
  name: string;
  kind: AttachKind;
  /** Text read on the device. */
  text: string;
  /** Images still to be read by the AI (photos, scanned pages), in order. */
  images: { label: string; image: ImagePart }[];
  warning?: string;
}

/** Reads one attachment on the device. Photos and scans come back as images for the AI. */
export async function extractAttachment(att: Pick<Attachment, 'name' | 'kind' | 'file' | 'mime'>, opts: { onProgress?: (msg: string) => void; signal?: AbortSignal } = {}): Promise<ExtractedFile> {
  const base = { name: att.name, kind: att.kind, text: '', images: [] as ExtractedFile['images'] };
  switch (att.kind) {
    case 'image':
      return { ...base, images: [{ label: att.name, image: await imageToPart(att.file, att.name) }] };
    case 'text':
    case 'csv':
      return { ...base, text: tidy(await readText(att.file)) };
    case 'rtf':
      return { ...base, text: rtfText(await readText(att.file)) };
    case 'docx':
    case 'pptx':
    case 'xlsx': {
      let zip: Record<string, Uint8Array>;
      try {
        const { unzipSync } = await import('fflate');
        zip = unzipSync(await readBytes(att.file), {
          filter: f => /^(word\/(document|footnotes|endnotes)|ppt\/(slides\/slide|notesSlides\/notesSlide)\d*|xl\/(sharedStrings|workbook|worksheets\/sheet\d+))\.xml$/.test(f.name),
        });
      } catch {
        // Some phones save an old .doc/.xls with the new extension.
        const text = legacyOfficeText(await readBytes(att.file));
        return { ...base, text, warning: text ? undefined : `${att.name} could not be opened.` };
      }
      const text = att.kind === 'docx' ? docxText(zip) : att.kind === 'pptx' ? pptxText(zip) : xlsxText(zip);
      return { ...base, text, warning: text ? undefined : `No text found in ${att.name}.` };
    }
    case 'doc':
    case 'ppt':
    case 'xls': {
      const text = legacyOfficeText(await readBytes(att.file));
      return {
        ...base, text,
        warning: text.length < 20 ? `Little text could be read from ${att.name} (old ${att.kind.toUpperCase()} format). Save it as ${att.kind === 'doc' ? '.docx' : att.kind === 'ppt' ? '.pptx' : '.xlsx'} or PDF for a full read.` : undefined,
      };
    }
    case 'pdf': {
      const pdf = await readPdf(att.file, { signal: opts.signal, onPage: (d, t) => opts.onProgress?.(`Reading ${att.name}: page ${d} of ${t}`) });
      const scanned = new Set(pdf.scans.map(s => s.page));
      const text = pdf.pageTexts.map((t, i) => (scanned.has(i + 1) ? '' : t)).filter(Boolean).join('\n\n');
      const skipped = pdf.pageTexts.filter(t => t.replace(/\s/g, '').length < 40).length - pdf.scans.length;
      return {
        ...base,
        text,
        images: pdf.scans.map(s => ({ label: `${att.name}, page ${s.page}`, image: s.image })),
        warning: pdf.truncated ? `Only the first ${MAX_PDF_PAGES} pages of ${att.name} were read.`
          : skipped > 0 ? `${skipped} scanned pages of ${att.name} were skipped (limit ${MAX_SCANNED_PAGES}).` : undefined,
      };
    }
  }
}
