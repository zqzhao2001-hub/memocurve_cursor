// ─── Difficulty Level ─────────────────────────────────────────────────────────
export type DifficultyLevel = 'simple' | 'medium' | 'advanced';

// ─── Difficulty Config ────────────────────────────────────────────────────────
export interface LevelConfig {
  level: DifficultyLevel;
  label: string;
  labelCN: string;
  baseIntervals: number[];   // days
  easeFactorRange: [number, number];
  retentionThreshold: number; // 0-1
  sessionDuration: number;   // minutes
  interleavingTopics: number;
  reviewFormat: 'recognition' | 'cloze' | 'generation';
  dctRequired: boolean;
}

// ─── Card Rating ──────────────────────────────────────────────────────────────
export type CardRating = 1 | 2 | 3 | 4;
// 1 = Again (完全忘记), 2 = Hard (困难), 3 = Good (良好), 4 = Easy (轻松)

// ─── MemoProgressive Stage ────────────────────────────────────────────────────
export type CardStage = 1 | 2 | 3;

export const STAGE_META: Record<CardStage, { name: string; format: string; color: string; emoji: string }> = {
  1: { name: '识别', format: '选择/判断', color: '#34C759', emoji: '📗' },
  2: { name: '回忆', format: '完形填空',  color: '#FF9500', emoji: '✍️' },
  3: { name: '生成', format: '费曼技巧',  color: '#FF3B30', emoji: '🧠' },
};

// ─── Memory Card ──────────────────────────────────────────────────────────────
export interface MemoryCard {
  id: string;
  deckId: string;
  front: string;         // stage-appropriate front (backend picks the right one)
  back: string;
  frontS2?: string;      // cloze front (stage 2)
  frontS3?: string;      // feynman front (stage 3)
  hint?: string;
  imageUri?: string;
  tags: string[];

  // MemoProgressive™ stage
  stage: CardStage;
  consecGood: number;

  // AI-generated content & question type
  distractors?: string[];           // wrong-answer options
  correctAnswers?: string[];        // correct answer(s) for Stage 1
  questionType: 'single' | 'multi' | 'judge';  // Stage 1 question format
  aiGenerated?: boolean;

  // SRS state
  interval: number;
  easeFactor: number;
  repetitions: number;
  dueDate: string;
  lastReviewDate?: string;

  stability: number;
  retention: number;

  level: DifficultyLevel;
  createdAt: string;
  updatedAt: string;
}

// ─── Deck ─────────────────────────────────────────────────────────────────────
export interface StageStat {
  cardCount: number;
  dueCount: number;
  mastered: number;   // 0-100
}

export interface Deck {
  id: string;
  title: string;
  description: string;
  subject: string;
  coverEmoji: string;
  level: DifficultyLevel;
  enabledStages: CardStage[];   // which stages are active for this deck
  cardCount: number;
  dueCount: number;
  mastered: number;
  streak: number;
  lastStudied?: string;
  createdAt: string;
  tags: string[];
  color: string;
  stageStats: Record<CardStage, StageStat>;
  deletedAt?: string | null;
}

// ─── Upload Source ────────────────────────────────────────────────────────────
export type UploadSourceType = 'pdf' | 'docx' | 'txt' | 'image' | 'text';

export interface UploadSource {
  id: string;
  name: string;
  type: UploadSourceType;
  uri: string;
  size: number;
  uploadedAt: string;
  parsedAt?: string;
  cardCount: number;
  deckId?: string;
  status: 'pending' | 'parsing' | 'done' | 'error';
}

// ─── Study Session ────────────────────────────────────────────────────────────
export interface StudySession {
  id: string;
  deckId: string;
  startedAt: string;
  completedAt?: string;
  cardsReviewed: number;
  cardsCorrect: number;
  totalTime: number;     // seconds
  level: DifficultyLevel;
}

// ─── Progress Stats ───────────────────────────────────────────────────────────
export interface DailyStats {
  date: string;
  cardsReviewed: number;
  accuracy: number;
  studyTime: number;     // minutes
  streak: number;
}

export interface OverallStats {
  totalCards: number;
  masteredCards: number;
  totalDecks: number;
  currentStreak: number;
  longestStreak: number;
  totalStudyTime: number; // minutes
  avgRetention: number;   // 0-1
  weeklyData: DailyStats[];
  heatmapData: { date: string; count: number }[];
}

// ─── API Responses ────────────────────────────────────────────────────────────
export interface ApiResponse<T> {
  data: T;
  success: boolean;
  message?: string;
}

export interface DueCardsResponse {
  cards: MemoryCard[];
  totalDue: number;
  sessionCards: MemoryCard[];  // interleaved + limited set
}
