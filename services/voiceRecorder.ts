/**
 * In-app answer recorder: the microphone is recorded with MediaRecorder until
 * the student taps Stop (no silence cut-off), while an AnalyserNode feeds the
 * live waveform. The recording is converted to 16 kHz mono WAV for transcription.
 */
export const MAX_RECORDING_MS = 3 * 60 * 1000;

const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** Errors where the microphone exists but this way of opening it failed, so a plainer request may work. */
const RETRYABLE = new Set(['NotReadableError', 'OverconstrainedError', 'AbortError', 'TrackStartError', 'ConstraintNotSatisfiedError']);

/**
 * Opens the microphone with the plainest request, `{ audio: true }`, which
 * every WebView accepts. If the device still can't start it (a busy or
 * half-released audio session), it tries once more with the raw microphone:
 * no echo cancellation, noise suppression or gain processing.
 */
export async function openMicrophone(media: MediaDevices = navigator.mediaDevices): Promise<MediaStream> {
  try {
    return await media.getUserMedia({ audio: true });
  } catch (err: any) {
    if (!RETRYABLE.has(err?.name)) throw err;
    await new Promise(r => setTimeout(r, 250));
    return media.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  }
}

/** A sentence a student can act on, for a failed microphone start. */
export function micErrorMessage(err: any): string {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'Microphone access is off. Allow the microphone for EduQuestAI in your phone settings, or type your answer.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone was found on this device. You can type your answer instead.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'The microphone is busy or could not start. Close other apps that use it (calls, voice notes, screen recorders) and tap Try again, or type your answer.';
    default:
      return `Could not start recording: ${err?.message || err}`;
  }
}

export class AnswerRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Uint8Array<ArrayBuffer> | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  onAutoStop?: () => void;

  static supported(): boolean {
    return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof (window as any).MediaRecorder === 'function';
  }

  get recording() { return this.recorder?.state === 'recording'; }
  get elapsedMs() { return this.startedAt ? Date.now() - this.startedAt : 0; }

  async start(): Promise<void> {
    this.cancel();
    try { window.speechSynthesis?.cancel(); } catch { /* no speech engine */ }
    this.stream = await openMicrophone();
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (Ctx) {
        this.ctx = new Ctx();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        this.samples = new Uint8Array(this.analyser.fftSize);
        this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
      }
    } catch { /* no waveform, the recording still works */ }
    const mimeType = MIME_TYPES.find(t => (window as any).MediaRecorder.isTypeSupported?.(t));
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = e => { if (e.data?.size) this.chunks.push(e.data); };
    this.recorder.start(1000);
    this.startedAt = Date.now();
    this.timer = setTimeout(() => this.onAutoStop?.(), MAX_RECORDING_MS);
  }

  /** Loudness 0..1 right now, for the waveform. */
  level(): number {
    if (!this.analyser || !this.samples) return 0;
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4);
  }

  stop(): Promise<Blob> {
    const rec = this.recorder;
    if (!rec || rec.state === 'inactive') { this.release(); return Promise.resolve(new Blob(this.chunks)); }
    return new Promise(resolve => {
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
        this.release();
        resolve(blob);
      };
      rec.stop();
    });
  }

  cancel() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.onstop = null;
      try { this.recorder.stop(); } catch { /* already stopped */ }
    }
    this.chunks = [];
    this.release();
  }

  private release() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
    this.recorder = null;
    this.startedAt = 0;
  }
}

/** 16-bit PCM WAV bytes from mono samples. */
export const encodeWav = (samples: Float32Array, sampleRate: number): Uint8Array => {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  write(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVE');
  write(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, sampleRate, true); out.setUint32(28, sampleRate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  write(36, 'data'); out.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Uint8Array(out.buffer);
};

/** Decodes a recording and resamples it to 16 kHz mono WAV (small, and every speech model reads it). */
export async function recordingToWav(blob: Blob, sampleRate = 16000): Promise<Uint8Array> {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * sampleRate)), sampleRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    return encodeWav((await offline.startRendering()).getChannelData(0), sampleRate);
  } finally {
    ctx.close().catch(() => {});
  }
}

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
