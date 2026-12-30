import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserPreferences } from '../types';
import { chatComplete, formatError, getBestKey } from '../services/aiService';
import {
  FINISH_REQUEST, HELP_PREFIX, TranscriptEntry, averageScore, buildInterviewSystem, interviewHistory, parseInterviewTurn, speechLang, spokenText,
} from '../services/interview';
import { InterviewVoice, VoiceEngineKind, VoicePreference, VoiceState } from '../services/voiceEngine';
import { AnswerRecorder, micErrorMessage, recordingToWav } from '../services/voiceRecorder';
import { transcribeAnswer } from '../services/transcribe';
import { useWakeLock } from '../lib/wakeLock';
import type { RecorderState } from './interview/RecorderPanel';
import {
  BoardMessage, CandidateMessage, InterviewComposer, InterviewError, InterviewHeader, InterviewIntro, InterviewLobbyHeader, InterviewOver, InterviewStatus, ThinkingBubble,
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
  const [recState, setRecState] = useState<RecorderState>('idle');
  const [recStartedAt, setRecStartedAt] = useState(0);
  const [cleaned, setCleaned] = useState<{ via: string; tidy: string; exact: string; original: boolean } | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [engine, setEngine] = useState<VoiceEngineKind>('device');
  const [voicePref, setVoicePref] = useState<VoicePreference>(() => loadVoicePref(!!geminiKey));
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  useWakeLock(started); // the screen stays on once the interview begins

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recorderRef = useRef<AnswerRecorder | null>(null);
  if (!recorderRef.current) recorderRef.current = new AnswerRecorder();
  const recorder = recorderRef.current;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const live = useRef({ handsFree, muted, voicePref, geminiKey, input });
  live.current = { handsFree, muted, voicePref, geminiKey, input };
  const mounted = useRef(true);

  const lang = speechLang(prefs.language);
  const system = useMemo(() => buildInterviewSystem(prefs), [prefs.examType, prefs.language]);
  const micAvailable = AnswerRecorder.supported();
  const listening = recState === 'recording';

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
      recorder.cancel();
    };
  }, [voice, recorder]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && started) el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' });
  }, [entries, thinking, error, started]);

  const lastBoardIndex = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].role === 'board') return i;
    return -1;
  }, [entries]);
  const answered = entries.filter(e => e.role === 'candidate' && !e.help && e.text !== FINISH_REQUEST).length;
  const average = useMemo(() => averageScore(entries), [entries]);

  // ---- Recording (in-app recorder, then transcription and clean-up) ------------------
  const sendRef = useRef<(text?: string) => void>(() => {});
  const getLevel = useCallback(() => recorder.level(), [recorder]);

  const starting = useRef(false);
  const startRecording = useCallback(async () => {
    if (!mounted.current || recorder.recording || starting.current) return;
    starting.current = true;
    setError(null);
    try {
      // The candidate has the floor: the interviewer stops at once, and its
      // audio output is closed so the microphone opens on a quiet device.
      await voice.releaseAudio();
      await recorder.start();
      if (!mounted.current) return recorder.cancel();
      setRecStartedAt(Date.now());
      setRecState('recording');
    } catch (err: any) {
      setRecState('idle');
      setError({ text: micErrorMessage(err), retry: () => { setError(null); startRecording(); } });
    } finally {
      starting.current = false;
    }
  }, [recorder, voice]);

  const stopRecording = useCallback(async () => {
    if (!recorder.recording) return;
    setRecState('transcribing');
    const question = (() => {
      const all = entriesRef.current;
      for (let i = all.length - 1; i >= 0; i--) { const e = all[i]; if (e.role === 'board') return e.turn.question; }
      return undefined;
    })();
    try {
      const blob = await recorder.stop();
      const wav = await recordingToWav(blob);
      const result = await transcribeAnswer(prefs, wav, question);
      if (!mounted.current) return;
      const base = live.current.input.trim();
      const join = (t: string) => [base, t].filter(Boolean).join(' ');
      setCleaned({ via: result.via, tidy: join(result.cleaned), exact: join(result.transcript), original: false });
      setInput(join(result.cleaned));
      if (live.current.handsFree) sendRef.current(join(result.cleaned));
    } catch (err: any) {
      if (!mounted.current) return;
      setError({ text: err?.message || 'Could not transcribe the recording.', retry: () => { setError(null); startRecording(); } });
    } finally {
      if (mounted.current) setRecState('idle');
    }
  }, [recorder, prefs, startRecording]);
  recorder.onAutoStop = () => { stopRecording(); };

  const discardRecording = useCallback(() => {
    recorder.cancel();
    setRecState('idle');
  }, [recorder]);

  const stopListening = useCallback(() => { if (recorder.recording) stopRecording(); }, [recorder, stopRecording]);
  const startListening = startRecording;

  // ---- Speaking ---------------------------------------------------------------------
  const say = useCallback((text: string, index: number | null, thenListen: boolean) => {
    setSpeakingIndex(index);
    voice.speak(text).then(() => {
      if (thenListen && mounted.current && live.current.handsFree && !recorder.recording) startListening();
    });
  }, [voice, startListening, recorder]);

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
    setCleaned(null);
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
    // Typing takes the floor: the interviewer stops at once.
    if (value.length > live.current.input.length && voice.current.state !== 'idle') voice.stop();
    setInput(value);
  }, [voice]);

  const toggleCleaned = useCallback(() => setCleaned(c => {
    if (!c) return c;
    setInput(c.original ? c.tidy : c.exact);
    return { ...c, original: !c.original };
  }), []);

  const hint = useCallback(() => {
    const typed = live.current.input.trim();
    setInput('');
    ask({ text: typed || HINT_REQUEST, help: true });
  }, [ask]);

  const finish = useCallback(() => {
    if (recorder.recording) discardRecording(); // no transcription call for an answer that won't be sent
    setHandsFree(false);
    setInput(''); // an answer that was not sent is not part of the interview
    setCleaned(null);
    ask({ text: FINISH_REQUEST });
  }, [ask, recorder, discardRecording]);

  // The board has closed the interview: nothing more to answer, only to leave or start over.
  const over = !!lastTurn?.closing && !thinking && !error;
  const again = useCallback(() => {
    voice.stop();
    setInput('');
    setCleaned(null);
    setEntries([]);
    entriesRef.current = [];
    begin();
  }, [voice, begin]);

  const chooseVoice = useCallback((p: VoicePreference) => {
    setVoicePref(p);
    try { localStorage.setItem(VOICE_PREF_KEY, p); } catch { /* storage blocked */ }
  }, []);

  const leave = useCallback(() => {
    voice.stop();
    recorder.cancel();
    onBack();
  }, [voice, recorder, onBack]);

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
    <div className={`mx-auto flex h-[calc(100vh-10rem)] ${started ? 'min-h-[26rem]' : 'min-h-[14rem]'} w-full min-w-0 max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl supports-[height:100dvh]:h-[calc(100dvh-10rem)]`}>
      {started ? <InterviewHeader
        examType={prefs.examType}
        language={prefs.language}
        voiceState={voiceState}
        listening={listening}
        muted={muted}
        canReplay={!!lastTurn}
        onBack={leave}
        onWave={onWave}
        onToggleMute={toggleMute}
      /> : <InterviewLobbyHeader examType={prefs.examType} language={prefs.language} onBack={leave} />}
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
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#FAF9F6] px-3 py-4 sm:px-5">
          <div className="flex min-w-0 flex-col gap-4">
            {entries.map((e, i) => e.role === 'board'
              ? <BoardMessage key={i} turn={e.turn} speaking={speakingIndex === i && voiceState === 'speaking'} onReplay={() => { voice.unlock(); say(spokenText(e.turn), i, false); }} />
              : <CandidateMessage key={i} text={e.text} help={e.help} />)}
            {thinking && <ThinkingBubble />}
            {error && <InterviewError text={error.text} onRetry={error.retry} />}
          </div>
        </div>
      )}

      {!started ? null : over ? <InterviewOver average={average} answered={answered} onAgain={again} onLeave={leave} /> : <InterviewComposer
        ref={inputRef}
        value={input}
        onChange={onType}
        onSend={() => send()}
        onMic={toggleMic}
        onReplay={replay}
        onHint={hint}
        onFinish={finish}
        onHandsFree={() => setHandsFree(h => !h)}
        recorder={recState}
        getLevel={getLevel}
        recordingStartedAt={recStartedAt}
        onDiscard={discardRecording}
        cleaned={cleaned ? { via: cleaned.via, original: cleaned.original, onToggle: toggleCleaned } : null}
        busy={thinking}
        started={started}
        canReplay={!!lastTurn && !thinking}
        handsFree={handsFree}
        micAvailable={micAvailable}
        answered={answered}
        average={average}
      />}
    </div>
  );
};

export default InterviewSession;
