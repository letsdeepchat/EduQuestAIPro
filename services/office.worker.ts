/** Reads one Office or RTF document off the main thread (see officeText in fileReader.ts). */
import { FileTooBigError, readOffice, type OfficeKind } from './officeText';

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ kind: OfficeKind; bytes: Uint8Array }>) => void) | null; postMessage: (m: unknown) => void };

scope.onmessage = async e => {
  try {
    scope.postMessage({ text: await readOffice(e.data.kind, e.data.bytes) });
  } catch (err: any) {
    scope.postMessage({ error: String(err?.message || err), tooBig: err instanceof FileTooBigError });
  }
};
