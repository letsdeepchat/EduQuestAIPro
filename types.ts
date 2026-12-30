
export enum ExamCategory {
  OLYMPIAD = "Olympiad",
  ENTRANCE = "Entrance Exam",
  COMPETITIVE = "Competitive Exam"
}

export interface ExamType {
  id: string;
  name: string;
  category: ExamCategory;
  subjects?: string[];
}

export type AIProvider = 'google' | 'openai' | 'anthropic' | 'openrouter' | 'meta' | 'mistral' | 'deepseek';

export interface AIKeyEntry {
  provider: AIProvider;
  key: string;
  status: 'active' | 'exhausted' | 'invalid';
  lastUsed?: number;
  usageCount: number;
}

export interface AIConfig {
  provider: AIProvider;
  model: string;
  apiKey?: string;
  baseURL?: string;
}

export interface TopicProgress {
  topicId: string;
  /** The topic's name and exam: ids repeat between exams (services/study/progression). Absent in older records. */
  topicName?: string;
  examType?: string;
  lastPracticed: number;
  masteryLevel: number; // 0-100
  attempts: number;
}

export interface UserPreferences {
  language: string;
  className: string;
  examType: string;
  subject?: string;
  state?: string;
  aiConfig?: AIConfig;
  apiKeys?: AIKeyEntry[];
  progress?: TopicProgress[];
  ignoreSystemKeys?: boolean;
  /** Student's own failover order (AI Core). Tried top to bottom before the automatic fallbacks. */
  aiPriority?: AIConfig[];
  /**
   * Custom exams: text read from the files and photos the student attached
   * (syllabus, notes), merged with what they typed. Kept on this device only.
   */
  customContext?: string;
}

export interface Topic {
  id: string;
  name: string;
  description: string;
  section: string;
}

export interface SyllabusData {
  title: string;
  examInfo: string;
  studyPlan?: string;
  totalMarks?: string;
  totalQuestions?: string;
  duration?: string;
  negativeMarking?: string;
  /** Official marks for a right answer and marks lost for a wrong one (0 when there is no negative marking). */
  marking?: { correct: number; wrong: number };
  cutoff?: string;
  examPattern?: string;
  rankAnalysis?: string;
  hasInterview?: boolean;
  sections: {
    name: string;
    icon: string;
    description: string;
    topics: Topic[];
    questionCount?: number;
  }[];
  sources?: { title: string; uri: string }[];
  /** True once the detailed research (cutoffs, ranks, study plan, sources) has been merged in. */
  detailed?: boolean;
}

/** How a question is laid out. Every kind is answered by picking one of four options. */
export type QuestionKind = 'mcq' | 'numerical' | 'assertion_reason' | 'passage' | 'stepwise';

export interface Question {
  id: string;
  text: string;
  question?: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  difficulty: string;
  imageUrl?: string;
  section?: string;
  kind?: QuestionKind;
  /** Subject area used to style the explanation, e.g. "Math", "Logical Reasoning", "Science", "GK". */
  category?: string;
  /** Comprehension text shown above the question (kind "passage"). */
  passage?: string;
  /** Assertion and reason statements (kind "assertion_reason"). */
  assertion?: string;
  reason?: string;
  /** Worked solution steps, shown in the explanation drawer. */
  steps?: string[];
  /** Set only when the question genuinely needs a figure; drawn on demand. */
  diagramPrompt?: string;
  /** The specific concept tested (a few words), used to find weak areas. */
  concept?: string;
  /** True when written as revision of a concept the student got wrong before. */
  revision?: boolean;
  /** Set on questions served from the Mistake Repository (revision sets). */
  mistakeId?: string;
}

export interface QuizState {
  questions: Question[];
  currentIndex: number;
  score: number;
  userAnswers: (number | null)[];
  touchedIndices: number[];
  isComplete: boolean;
  startTime: number;
}

export interface AttemptRecord {
  id: string;
  timestamp: number;
  topicId?: string;
  topicName?: string;
  section?: string;
  subject?: string;
  examType?: string;
  score: number;
  total: number;
  percentage: number;
  timeSpentSeconds?: number;
}

export interface ReviewData {
  questions: Question[];
  userAnswers: (number | null)[];
  score: number;
  total: number;
  timeSpentSeconds?: number;
  topicId?: string;
  topicName?: string;
  section?: string;
  subject?: string;
  examType?: string;
  attemptNumber?: number;
  previousBestPercentage?: number;
  previousAttemptPercentage?: number;
  attemptsHistory?: AttemptRecord[];
}
