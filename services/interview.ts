import type { UserPreferences } from '../types';
import type { ChatTurn } from './aiService';

/**
 * AI Interview data contract. The model sends only this JSON; the screen is
 * built from pre-built components (components/interview), never from the
 * model's own formatting.
 */
export interface InterviewFeedback {
  /** 0 to 100: factual accuracy, structure and relevance of the last answer. */
  score: number;
  summary: string;
  strengths: string[];
  improve: string[];
}

export interface InterviewTurn {
  feedback: InterviewFeedback | null;
  /** Short spoken reaction or welcome before the question. */
  remark: string;
  /** The next question: exactly one. */
  question: string;
  /** Area of the question, e.g. "Background" or "Ethics". */
  topic: string;
  /** Mentor advice, only when the candidate asked for help. */
  guidance: string;
  closing: boolean;
}

export const HELP_PREFIX = '[HELP]';
export const OPENING_PROMPT = 'Start the interview now.';
export const FINISH_REQUEST = 'I would like to finish the interview now. Please give me your overall assessment.';

export const buildInterviewSystem = (prefs: Pick<UserPreferences, 'examType' | 'language'>) => {
  const exam = prefs.examType || 'competitive exam';
  const lang = prefs.language || 'English';
  return `You are the Chairperson of the ${exam} interview board and conduct a realistic personality test in ${lang}.

Reply with ONLY one JSON object and nothing else (no markdown, no code fence):
{"feedback": null or {"score": 0-100, "summary": "one sentence", "strengths": ["..."], "improve": ["..."]},
 "remark": "one or two short sentences you say before the question",
 "question": "your next question, exactly one",
 "topic": "short area label such as Background, Current affairs, Ethics, Governance, Optional subject, Hobbies, Situational",
 "guidance": "",
 "closing": false}

Rules:
- First turn: "feedback" is null, "remark" is a brief formal welcome, then a standard opening question.
- After each candidate answer: fill "feedback" (score out of 100 for factual accuracy, structure and relevance; 1 to 3 strengths; 1 to 3 improvements), react briefly in "remark", then ask the next question.
- If the candidate's message starts with ${HELP_PREFIX}, they want help with the current question: put 3 to 5 sentences of mentor advice on how to approach it in "guidance", set "feedback" to null, and repeat the current question in "question".
- One question at a time. Follow the real pattern of ${exam} interviews and move across background, current affairs, ethics, governance, optional subject and hobbies.
- "remark" and "question" are spoken aloud: natural, formal yet warm, under 45 words together, no lists, no markdown, no emojis.
- If the candidate asks to finish, set "closing" to true, give overall feedback for the whole interview, and put a polite closing line in "question".
- Every string must be in ${lang}.`;
};

const str = (v: unknown, max = 1200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown) => (Array.isArray(v) ? v.map(x => str(x, 300)).filter(Boolean).slice(0, 4) : []);

const findJsonObject = (text: string): any => {
  const clean = text.replace(/```(?:json)?/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(clean.slice(start, end + 1));
  } catch {
    return null;
  }
};

const normalizeFeedback = (raw: any): InterviewFeedback | null => {
  if (!raw || typeof raw !== 'object') return null;
  const n = Number(String(raw.score ?? '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n) || String(raw.score ?? '').trim() === '') return null;
  return {
    score: Math.max(0, Math.min(100, Math.round(n <= 1 && String(raw.score).includes('.') ? n * 100 : n))),
    summary: str(raw.summary, 400),
    strengths: list(raw.strengths),
    improve: list(raw.improve ?? raw.improvements),
  };
};

/** Reads the model's reply. A model that ignores the JSON format still gives a usable turn. */
export const parseInterviewTurn = (reply: string): InterviewTurn => {
  const raw = findJsonObject(reply || '');
  if (raw && typeof raw === 'object' && (raw.question || raw.remark || raw.guidance)) {
    return {
      feedback: normalizeFeedback(raw.feedback),
      remark: str(raw.remark),
      question: str(raw.question),
      topic: str(raw.topic, 40),
      guidance: str(raw.guidance),
      closing: raw.closing === true,
    };
  }
  // Plain text: keep it whole and pick up a score if the model wrote one.
  const text = (reply || '').replace(/[*#_`]+/g, '').trim();
  const scoreMatch = text.match(/score[^\d]{0,20}(\d{1,3})\s*(?:%|\/\s*100)/i);
  return {
    feedback: scoreMatch ? { score: Math.min(100, Number(scoreMatch[1])), summary: '', strengths: [], improve: [] } : null,
    remark: '',
    question: text || 'Let us continue. Tell me about yourself.',
    topic: '',
    guidance: '',
    closing: false,
  };
};

/** What the interviewer says aloud for a turn. */
export const spokenText = (turn: InterviewTurn) => [turn.remark, turn.guidance, turn.question].filter(Boolean).join(' ');

/** Sentence-sized pieces so speech starts quickly and pauses fall at punctuation. */
export const splitSentences = (text: string, max = 220): string[] => {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return [];
  const parts = flat.match(/[^.!?।]+(?:[.!?।]+["'”’)]*|$)/g) || [flat];
  const out: string[] = [];
  for (const raw of parts) {
    let s = raw.trim();
    while (s.length > max) {
      // Break long sentences at a comma, semicolon or space near the limit.
      const cut = Math.max(s.lastIndexOf(', ', max), s.lastIndexOf('; ', max), s.lastIndexOf(' ', max));
      const at = cut > max * 0.4 ? cut + 1 : max;
      out.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (s) out.push(s);
  }
  return out;
};

export interface BoardEntry { role: 'board'; raw: string; turn: InterviewTurn }
export interface CandidateEntry { role: 'candidate'; text: string; help?: boolean }
export type TranscriptEntry = BoardEntry | CandidateEntry;

/** The transcript sent each turn. It must start with a user turn (Claude requires it). */
export const interviewHistory = (entries: TranscriptEntry[], next?: string): ChatTurn[] => [
  { role: 'user', text: OPENING_PROMPT },
  ...entries.map(e => (e.role === 'board'
    ? { role: 'model' as const, text: e.raw }
    : { role: 'user' as const, text: e.help ? `${HELP_PREFIX} ${e.text}` : e.text })),
  ...(next !== undefined ? [{ role: 'user' as const, text: next }] : []),
];

export const averageScore = (entries: TranscriptEntry[]): number | null => {
  const scores = entries.flatMap(e => (e.role === 'board' && e.turn.feedback ? [e.turn.feedback.score] : []));
  return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
};

export const speechLang = (language?: string) => {
  const l = (language || 'English').toLowerCase();
  if (l.includes('hindi')) return 'hi-IN';
  if (l.includes('marathi')) return 'mr-IN';
  if (l.includes('bengali')) return 'bn-IN';
  if (l.includes('tamil')) return 'ta-IN';
  if (l.includes('telugu')) return 'te-IN';
  if (l.includes('gujarati')) return 'gu-IN';
  if (l.includes('kannada')) return 'kn-IN';
  if (l.includes('malayalam')) return 'ml-IN';
  if (l.includes('punjabi')) return 'pa-IN';
  return 'en-IN';
};
