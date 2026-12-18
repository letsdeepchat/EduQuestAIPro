import { splitSentences } from './interview';
import { geminiSpeech, toAudioBuffer } from './geminiSpeech';

/**
 * The interviewer's voice. Text is spoken sentence by sentence so it starts
 * almost at once and pauses fall at punctuation.
 *  - Natural voice: Gemini neural speech with the student's Gemini key; the
 *    next sentence is fetched while the current one plays.
 *  - Device voice: the best voice on the phone or browser (natural / neural
 *    voices first, legacy robotic voices last) at 0.97x.
 * If the natural voice fails (no key, quota, offline) the device voice takes
 * over for the rest of the session's next 10 minutes.
 */
export type VoiceState = 'idle' | 'loading' | 'speaking' | 'paused';
export type VoicePreference = 'natural' | 'device';
export type VoiceEngineKind = 'natural' | 'device';

const NATURAL_HINT = /natural|neural|online|enhanced|premium|wavenet|studio|journey|chirp|polyglot|google|network/i;
const ROBOTIC_HINT = /espeak|compact|\bfred\b|albert|bad news|good news|bahh|bells|boing|bubbles|cellos|deranged|hysterical|jester|junior|kathy|organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|desktop|-local-low/i;

export const DEVICE_RATE = 0.97;

/** Higher is better; voices in another language score below zero. */
export const voiceScore = (v: Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default'> & { voiceURI?: string }, lang: string) => {
  const want = lang.toLowerCase().replace('_', '-');
  const have = (v.lang || '').toLowerCase().replace('_', '-');
  const [wl, wr] = want.split('-');
  const [hl, hr] = have.split('-');
  if (hl !== wl) return -1;
  const label = `${v.name} ${v.voiceURI || ''}`;
  let score = 10;
  if (hr && wr && hr === wr) score += 60;
  else if (wl === 'en' && hr === 'gb') score += 25;
  else if (wl === 'en' && hr === 'us') score += 20;
  if (NATURAL_HINT.test(label)) score += 40;
  if (v.localService === false) score += 10;
  if (v.default) score += 3;
  if (ROBOTIC_HINT.test(label)) score -= 80;
  return score;
};

export const pickVoice = <V extends Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default'>>(voices: V[], lang: string): V | null => {
  let best: V | null = null;
  let bestScore = 0;
  for (const v of voices) {
    const s = voiceScore(v, lang);
    if (s > bestScore) { best = v; bestScore = s; }
  }
  return best;
};

const NATURAL_COOLDOWN_MS = 10 * 60 * 1000;

interface VoiceEngineOptions {
  lang: string;
  /** The Gemini key for the natural voice, if the student added one. */
  geminiKey: () => string | undefined;
  preference: () => VoicePreference;
  onState: (state: VoiceState, engine: VoiceEngineKind) => void;
}

type ChunkAudio = Promise<AudioBuffer | null>;

export class InterviewVoice {
  private generation = 0;
  private chunks: string[] = [];
  private index = 0;
  private state: VoiceState = 'idle';
  private engine: VoiceEngineKind = 'device';
  private paused = false;
  private resumeWaiters: (() => void)[] = [];
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private stopCurrent: (() => void) | null = null;
  private fetches = new Map<number, ChunkAudio>();
  private abort: AbortController | null = null;
  private naturalOffUntil = 0;
  private voices: SpeechSynthesisVoice[] = [];
  muted = false;

  private onVoicesChanged = () => this.loadVoices();

  constructor(private opts: VoiceEngineOptions) {
    this.loadVoices();
    try {
      window.speechSynthesis?.addEventListener?.('voiceschanged', this.onVoicesChanged);
    } catch { /* not supported */ }
  }

  get current() { return { state: this.state, engine: this.engine }; }

  /** Chosen device voice, for the screen ("Device voice: …"). */
  get deviceVoiceName() { return pickVoice(this.voices, this.opts.lang)?.name || ''; }

  get naturalAvailable() {
    return this.opts.preference() === 'natural' && !!this.opts.geminiKey() && Date.now() > this.naturalOffUntil;
  }

  private loadVoices() {
    try {
      this.voices = window.speechSynthesis?.getVoices?.() || [];
    } catch {
      this.voices = [];
    }
  }

  private setState(state: VoiceState) {
    this.state = state;
    this.opts.onState(state, this.engine);
  }

  /** Call from a tap so the audio output is allowed to start later. */
  unlock() {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (Ctx) this.ctx = new Ctx();
      }
      if (this.ctx?.state === 'suspended' && !this.paused) this.ctx.resume().catch(() => {});
    } catch { /* no Web Audio: the device voice still works */ }
  }

  /** Speaks the text; resolves when finished or stopped. */
  async speak(text: string): Promise<void> {
    this.stop();
    if (this.muted) return;
    const generation = ++this.generation;
    this.chunks = splitSentences(text);
    this.index = 0;
    this.fetches.clear();
    this.abort = new AbortController();
    this.engine = this.naturalAvailable && this.hasAudio() ? 'natural' : 'device';
    this.setState(this.engine === 'natural' ? 'loading' : 'speaking');

    while (this.index < this.chunks.length && generation === this.generation) {
      if (this.paused) {
        await new Promise<void>(resolve => this.resumeWaiters.push(resolve));
        if (generation !== this.generation) return;
      }
      const i = this.index;
      const finished = this.engine === 'natural' ? await this.playNatural(i, generation) : await this.playDevice(this.chunks[i]);
      if (generation !== this.generation) return;
      if (finished) this.index++;
      // Not finished: paused mid-sentence on the device voice; it restarts from this sentence.
    }
    if (generation === this.generation) {
      this.abort = null;
      this.setState('idle');
    }
  }

  private hasAudio() {
    this.unlock();
    return !!this.ctx;
  }

  private fetchChunk(i: number): ChunkAudio {
    if (!this.fetches.has(i)) {
      const key = this.opts.geminiKey();
      const ctx = this.ctx;
      const p: ChunkAudio = !key || !ctx || i >= this.chunks.length
        ? Promise.resolve(null)
        : geminiSpeech(this.chunks[i], key, this.abort?.signal)
            .then(({ bytes, mime }) => toAudioBuffer(ctx, bytes, mime))
            .catch(err => {
              if (!this.abort?.signal.aborted) console.warn('[voice] natural voice unavailable, using device voice', err);
              return null;
            });
      this.fetches.set(i, p);
    }
    return this.fetches.get(i)!;
  }

  private async playNatural(i: number, generation: number): Promise<boolean> {
    const buffer = await this.fetchChunk(i);
    if (generation !== this.generation) return false;
    if (!buffer || !this.ctx) {
      // Natural voice failed: the device voice speaks the rest.
      this.naturalOffUntil = Date.now() + NATURAL_COOLDOWN_MS;
      this.engine = 'device';
      this.setState(this.paused ? 'paused' : 'speaking');
      return this.playDevice(this.chunks[i]);
    }
    this.fetchChunk(i + 1); // prefetch the next sentence while this one plays
    if (this.paused) {
      await new Promise<void>(resolve => this.resumeWaiters.push(resolve));
      if (generation !== this.generation) return false;
    }
    this.setState('speaking');
    const ctx = this.ctx;
    return new Promise<boolean>(resolve => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (this.source === source) this.source = null;
        this.stopCurrent = null;
        resolve(true);
      };
      this.source = source;
      this.stopCurrent = () => resolve(false);
      if (ctx.state === 'suspended' && !this.paused) ctx.resume().catch(() => {});
      source.start(0);
    });
  }

  private playDevice(text: string): Promise<boolean> {
    const synth = window.speechSynthesis;
    const Utterance = (window as any).SpeechSynthesisUtterance;
    if (!synth || !Utterance) return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      let settled = false;
      const done = (finished: boolean) => {
        if (settled) return;
        settled = true;
        this.stopCurrent = null;
        resolve(finished);
      };
      const u = new Utterance(text);
      u.lang = this.opts.lang;
      const voice = pickVoice(this.voices, this.opts.lang);
      if (voice) u.voice = voice;
      u.rate = DEVICE_RATE;
      u.pitch = 1;
      u.volume = 1;
      u.onend = () => done(!this.paused);
      u.onerror = () => done(!this.paused);
      this.stopCurrent = () => done(false);
      try {
        synth.speak(u);
      } catch {
        done(true);
      }
    });
  }

  /** Pauses the interviewer. The natural voice pauses mid-word; the device voice stops and repeats the sentence on resume. */
  pause() {
    if (this.state !== 'speaking' && this.state !== 'loading') return;
    this.paused = true;
    if (this.engine === 'natural' && this.ctx && this.source) {
      this.ctx.suspend().catch(() => {});
    } else {
      try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    }
    this.setState('paused');
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    if (this.engine === 'natural' && this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    this.setState(this.engine === 'natural' && !this.source ? 'loading' : 'speaking');
    const waiters = this.resumeWaiters.splice(0);
    waiters.forEach(w => w());
  }

  /** Stops speech completely. */
  stop() {
    this.generation++;
    this.paused = false;
    this.abort?.abort();
    this.abort = null;
    this.fetches.clear();
    const waiters = this.resumeWaiters.splice(0);
    waiters.forEach(w => w());
    if (this.source) {
      try { this.source.onended = null; this.source.stop(); } catch { /* already stopped */ }
      this.source = null;
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    this.stopCurrent?.();
    this.stopCurrent = null;
    if (this.state !== 'idle') this.setState('idle');
  }

  /**
   * Stops speech and closes the audio output, so the microphone opens on a
   * quiet device (some Android WebViews refuse capture while playback holds
   * the audio session). The next speak() makes a fresh one.
   */
  releaseAudio(): Promise<void> {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    return ctx && ctx.state !== 'closed' ? ctx.close().catch(() => {}) : Promise.resolve();
  }

  dispose() {
    try { window.speechSynthesis?.removeEventListener?.('voiceschanged', this.onVoicesChanged); } catch { /* not supported */ }
    void this.releaseAudio();
  }
}
