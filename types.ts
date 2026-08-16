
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

export type AIProvider = 'google' | 'openai' | 'anthropic' | 'meta' | 'mistral' | 'deepseek';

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
}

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
