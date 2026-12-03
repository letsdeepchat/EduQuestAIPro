import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserPreferences } from '../types';
import { chatComplete, formatError, getBestKey } from '../services/aiService';
import {
  FINISH_REQUEST, HELP_PREFIX, TranscriptEntry, averageScore, buildInterviewSystem, interviewHistory, parseInterviewTurn, speechLang, spokenText,
} from '../services/interview';
import { InterviewVoice, VoiceEngineKind, VoicePreference, VoiceState } from '../services/voiceEngine';
import {
  BoardMessage, CandidateMessage, InterviewComposer, InterviewError, InterviewHeader, InterviewIntro, InterviewStatus, ThinkingBubble,
} from './interview/InterviewCards';

interface InterviewSessionProps {
  prefs: UserPreferences;
  onBack: () => void;
}

const VOICE_PREF_KEY = 'edu_quest_interview_voice';
const HINT_REQUEST = 'How should I approach this question?';

const loadVoicePref = (hasGeminiKey: boolean): VoicePreference => {
  try {
    const saved = localStorage.getItem(VOICE_PREF_KEY);
    if (saved === 'natural' || saved === 'device') return saved;
  } catch { /* storage blocked */ }
  return hasGeminiKey ? 'natural' : 'device';
};

const recognitionClass = () => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

/**
 * AI Interview Practice. The interviewer model returns data only (question,
 * score, feedback, mentor tip); the layout comes from components/interview.
 */
const InterviewSession: React.FC<InterviewSessionProps> = ({ prefs, onBack }) => {
  const geminiKey = getBestKey('google', prefs);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [input, setInput] = useState('');
  const [started, setStarted] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<{ text: string; retry: () => void } | null>(null);
  const [listening, setListening] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [engine, setEngine] = useState<VoiceEngineKind>('device');
  const [voicePref, setVoicePref] = useState<VoicePreference>(() => loadVoicePref(!!geminiKey));
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const live = useRef({ handsFree, muted, voicePref, geminiKey, input });
  live.current = { handsFree, muted, voicePref, geminiKey, input };
  const mounted = useRef(true);

  const lang = speechLang(prefs.language);
  const system = useMemo(() => buildInterviewSystem(prefs), [prefs.examType, prefs.language]);
  const micAvailable = !!recognitionClass();

  const voiceRef = useRef<InterviewVoice | null>(null);
  if (!voiceRef.current) {
    voiceRef.current = new InterviewVoice({
      lang,
      geminiKey: () => live.current.geminiKey,
      preference: () => live.current.voicePref,
      onState: (state, kind) => {
        if (!mounted.current) return;
        setVoiceState(state);
        setEngine(kind);
        if (state === 'idle') setSpeakingIndex(null);
      },
    });
  }
  const voice = voiceRef.current;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      voice.dispose();
      try { recognitionRef.current?.abort?.(); } catch { /* ignore */ }
    };
  }, [voice]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && started) el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' });
  }, [entries, thinking, error, started]);

  const lastBoardIndex = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].role === 'board') return i;
    return -1;
  }, [entries]);
  const answered = entries.filter(e => e.role === 'candidate' && !e.help).length;
  const average = useMemo(() => averageScore(entries), [entries]);

  // ---- Listening (speech to text) -------------------------------------------------
  const stopListening = useCallback(() => {
    try { recognitionRef.current?.stop?.(); } catch { /* ignore */ }
  }, []);

  const sendRef = useRef<(text?: string) => void>(() => {});

  const startListening = useCallback(() => {
    const Recognition = recognitionClass();
    if (!Recognition || !mounted.current) return;
    voice.pause(); // the candidate has the floor
    const base = live.current.input.trim();
    let finalText = '';
    const rec = new Recognition();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (event: any) => {
      let interim = '';
      finalText = '';
      for (let i = 0; i < event.results.length; i++) {
        const r = event.results[i];
        const t = r?.[0]?.transcript || '';
        if (r.isFinal === false) interim += t;
        else finalText += t;
      }
      setInput([base, finalText, interim].filter(Boolean).join(' ').replace(/\s+/g, ' '));
    };
    rec.onerror = (event: any) => {
      if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') console.warn('Speech recognition error:', event.error);
    };
    rec.onend = () => {
      if (!mounted.current) return;
      setListening(false);
      recognitionRef.current = null;
      const text = [base, finalText].filter(Boolean).join(' ').trim();
      if (live.current.handsFree && finalText.trim()) sendRef.current(text);
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [lang, voice]);

  // ---- Speaking ---------------------------------------------------------------------
  const say = useCallback((text: string, index: number | null, thenListen: boolean) => {
    setSpeakingIndex(index);
    voice.speak(text).then(() => {
      if (thenListen && mounted.current && live.current.handsFree && !recognitionRef.current) startListening();
    });
  }, [voice, startListening]);

  // ---- Talking to the board -------------------------------------------------------
  const ask = useCallback(async (candidate: { text: string; help?: boolean } | null) => {
    voice.stop();
    const prior = entriesRef.current;
    const next: TranscriptEntry[] = candidate ? [...prior, { role: 'candidate', ...candidate }] : prior;
    const message = candidate ? (candidate.help ? `${HELP_PREFIX} ${candidate.text}` : candidate.text) : undefined;
    setEntries(next);
    setError(null);
    setThinking(true);
    try {
      const reply = await chatComplete(prefs, system, interviewHistory(prior, message));
      if (!mounted.current) return;
      const turn = parseInterviewTurn(reply);
      const updated: TranscriptEntry[] = [...next, { role: 'board', raw: JSON.stringify(turn), turn }];
      setEntries(updated);
      say(spokenText(turn), updated.length - 1, !turn.closing);
    } catch (err) {
      if (!mounted.current) return;
      console.error('Interview reply failed:', err);
      setEntries(prior);
      if (candidate && !candidate.help) setInput(candidate.text);
      setError({ text: formatError(err), retry: () => ask(candidate) });
    } finally {
      if (mounted.current) setThinking(false);
    }
  }, [prefs, system, voice, say]);

  const send = useCallback((override?: string) => {
    const text = (override ?? live.current.input).trim();
    if (!text || thinking) return;
    setInput('');
    ask({ text });
  }, [ask, thinking]);
  sendRef.current = send;

  const begin = useCallback(() => {
    voice.unlock(); // inside the tap, so audio may start when the reply arrives
    setStarted(true);
    ask(null);
  }, [ask, voice]);

  // ---- Controls ----------------------------------------------------------------------
  const lastTurn = lastBoardIndex >= 0 ? (entries[lastBoardIndex] as Extract<TranscriptEntry, { role: 'board' }>).turn : null;

  const replay = useCallback(() => {
    if (!lastTurn) return;
    voice.unlock();
    stopListening();
    if (muted) setMuted(false);
    voice.muted = false;
    say(lastTurn.question || spokenText(lastTurn), lastBoardIndex, false);
  }, [lastTurn, lastBoardIndex, muted, voice, say, stopListening]);

  const onWave = useCallback(() => {
    voice.unlock();
    if (listening) return stopListening();
    if (voiceState === 'speaking' || voiceState === 'loading') return voice.pause();
    if (voiceState === 'paused') return voice.resume();
    replay();
  }, [listening, voiceState, voice, stopListening, replay]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    voice.muted = next;
    if (next) voice.stop();
  }, [muted, voice]);

  const toggleMic = useCallback(() => {
    voice.unlock();
    if (listening) stopListening();
    else startListening();
  }, [listening, startListening, stopListening, voice]);

  const onType = useCallback((value: string) => {
    // Typing takes the floor: the interviewer pauses.
    if (value.length > live.current.input.length && (voice.current.state === 'speaking' || voice.current.state === 'loading')) voice.pause();
    setInput(value);
  }, [voice]);

  const hint = useCallback(() => {
    const typed = live.current.input.trim();
    setInput('');
    ask({ text: typed || HINT_REQUEST, help: true });
  }, [ask]);

  const finish = useCallback(() => ask({ text: FINISH_REQUEST }), [ask]);

  const chooseVoice = useCallback((p: VoicePreference) => {
    setVoicePref(p);
    try { localStorage.setItem(VOICE_PREF_KEY, p); } catch { /* storage blocked */ }
  }, []);

  const leave = useCallback(() => {
    voice.stop();
    stopListening();
    onBack();
  }, [voice, stopListening, onBack]);

  // Auto-grow the answer box.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    // Empty: one line from the class (a long placeholder must not grow the box).
    el.style.height = '';
    if (input) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 144)}px`;
    }
  }, [input]);

  return (
    <div className="mx-auto flex h-[calc(100vh-10rem)] min-h-[26rem] w-full min-w-0 max-w-3xl flex-col overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white shadow-xl supports-[height:100dvh]:h-[calc(100dvh-10rem)]">
      <InterviewHeader
        examType={prefs.examType}
        language={prefs.language}
        voiceState={voiceState}
        listening={listening}
        muted={muted}
        canReplay={!!lastTurn}
        onBack={leave}
        onWave={onWave}
        onToggleMute={toggleMute}
      />
      {started && (
        <InterviewStatus
          voiceState={voiceState}
          engine={engine}
          listening={listening}
          thinking={thinking}
          muted={muted}
          handsFree={handsFree}
          deviceVoice={voice.deviceVoiceName}
        />
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#FAF9F6] px-3 py-4 sm:px-5">
        {!started ? (
          <InterviewIntro
            examType={prefs.examType}
            starting={thinking}
            voicePref={voicePref}
            onVoicePref={chooseVoice}
            naturalPossible={!!geminiKey}
            onBegin={begin}
          />
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {entries.map((e, i) => e.role === 'board'
              ? <BoardMessage key={i} turn={e.turn} speaking={speakingIndex === i && voiceState === 'speaking'} onReplay={() => { voice.unlock(); say(spokenText(e.turn), i, false); }} />
              : <CandidateMessage key={i} text={e.text} help={e.help} />)}
            {thinking && <ThinkingBubble />}
            {error && <InterviewError text={error.text} onRetry={error.retry} />}
          </div>
        )}
      </div>

      <InterviewComposer
        ref={inputRef}
        value={input}
        onChange={onType}
        onSend={() => send()}
        onMic={toggleMic}
        onReplay={replay}
        onHint={hint}
        onFinish={finish}
        onHandsFree={() => setHandsFree(h => !h)}
        listening={listening}
        busy={thinking}
        started={started}
        canReplay={!!lastTurn && !thinking}
        handsFree={handsFree}
        micAvailable={micAvailable}
        answered={answered}
        average={average}
      />
    </div>
  );
};

export default InterviewSession;
