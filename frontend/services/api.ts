/**
 * MemoCurve API Client
 * All communication with the FastAPI backend.
 * Base URL configured via environment or AsyncStorage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Deck, MemoryCard, OverallStats } from '../types';

const DEFAULT_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';
const STORAGE_KEY_BASE_URL = 'api_base_url';

// ─── Config ───────────────────────────────────────────────────────────────────

export let _baseUrl = DEFAULT_BASE_URL;

export async function getBaseUrl(): Promise<string> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY_BASE_URL);
  _baseUrl = stored ?? DEFAULT_BASE_URL;
  return _baseUrl;
}

export async function setBaseUrl(url: string): Promise<void> {
  _baseUrl = url;
  await AsyncStorage.setItem(STORAGE_KEY_BASE_URL, url);
}

// ─── Core fetch wrapper ───────────────────────────────────────────────────────

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${_baseUrl}${path}`;
  const resp = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    ...options,
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: resp.statusText }));
    throw new ApiError(resp.status, err.detail ?? 'Unknown error');
  }

  // 204 No Content — return undefined (no body)
  if (resp.status === 204) {
    return undefined as unknown as T;
  }

  return resp.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

// ─── Deck endpoints ───────────────────────────────────────────────────────────

export const deckApi = {
  list: () => apiFetch<DeckOut[]>('/decks'),

  get: (id: string) => apiFetch<DeckOut>(`/decks/${id}`),

  create: (body: DeckCreate) =>
    apiFetch<DeckOut>('/decks', { method: 'POST', body: JSON.stringify(body) }),

  delete: (id: string) =>
    apiFetch<void>(`/decks/${id}`, { method: 'DELETE' }),

  listTrash: () => apiFetch<DeckOut[]>('/decks/trash'),

  restore: (id: string) =>
    apiFetch<{ status: string; deck_id: string }>(`/decks/${id}/restore`, { method: 'POST' }),

  permanentDelete: (id: string) =>
    apiFetch<void>(`/decks/${id}/permanent`, { method: 'DELETE' }),

  purgeExpired: () =>
    apiFetch<{ purged: number }>('/decks/trash/purge', { method: 'DELETE' }),

  updateStages: (id: string, enabledStages: number[]) =>
    apiFetch<DeckOut>(`/decks/${id}/stages`, {
      method: 'PUT',
      body: JSON.stringify({ enabled_stages: enabledStages }),
    }),
};

// ─── Card endpoints ───────────────────────────────────────────────────────────

export const cardApi = {
  /** Get cards due for review, already interleaved */
  getDue: (params?: { deck_id?: string; level?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.deck_id) q.set('deck_id', params.deck_id);
    if (params?.level) q.set('level', params.level);
    if (params?.limit) q.set('limit', String(params.limit));
    return apiFetch<CardOut[]>(`/cards/due?${q.toString()}`);
  },

  get: (cardId: string) => apiFetch<CardOut>(`/cards/${cardId}`),

  create: (body: CardCreate) =>
    apiFetch<CardOut>('/cards', { method: 'POST', body: JSON.stringify(body) }),

  update: (cardId: string, body: CardUpdate) =>
    apiFetch<CardOut>(`/cards/${cardId}`, { method: 'PUT', body: JSON.stringify(body) }),

  delete: (cardId: string) =>
    apiFetch<void>(`/cards/${cardId}`, { method: 'DELETE' }),

  resetSrs: (cardId: string) =>
    apiFetch<CardOut>(`/cards/${cardId}/reset-srs`, { method: 'POST' }),

  review: (cardId: string, rating: 1 | 2 | 3 | 4, timeTakenMs = 0) =>
    apiFetch<CardReviewResponse>(`/cards/${cardId}/review`, {
      method: 'POST',
      body: JSON.stringify({ rating, time_taken_ms: timeTakenMs }),
    }),

  getRetention: (cardId: string, lastReviewDaysAgo: number, stability: number) =>
    apiFetch<{ card_id: string; retention: number; stability: number }>(
      `/cards/retention/${cardId}?last_review_days_ago=${lastReviewDaysAgo}&stability=${stability}`,
    ),
};

// ─── Upload endpoints ─────────────────────────────────────────────────────────

export const uploadApi = {
  upload: async (params: {
    fileUri: string;
    fileName: string;
    mimeType: string;
    subject: string;
    deckId?: string;
    // level is intentionally omitted — all 3 levels are always generated
  }): Promise<UploadResponse> => {
    const form = new FormData();
    form.append('file', {
      uri: params.fileUri,
      name: params.fileName,
      type: params.mimeType,
    } as any);
    form.append('subject', params.subject);
    if (params.deckId) form.append('deck_id', params.deckId);

    const url = `${_baseUrl}/upload`;
    const resp = await fetch(url, { method: 'POST', body: form });
    if (!resp.ok) throw new ApiError(resp.status, await resp.text());
    return resp.json();
  },

  getStatus: (sourceId: string) =>
    apiFetch<ParseStatusResponse>(`/upload/status/${sourceId}`),

  /** Poll until done or error, with a timeout */
  pollUntilDone: async (
    sourceId: string,
    onProgress?: (status: ParseStatusResponse) => void,
    pollIntervalMs = 1500,
    timeoutMs = 120_000,
  ): Promise<ParseStatusResponse> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const status = await uploadApi.getStatus(sourceId);
      onProgress?.(status);
      if (status.status === 'done' || status.status === 'error') return status;
      await sleep(pollIntervalMs);
    }
    throw new Error('解析超时，请重试');
  },
};

// ─── Study / Stats endpoints ──────────────────────────────────────────────────

export const studyApi = {
  startSession: (body: StudySessionStart) =>
    apiFetch<StudySessionOut>('/study/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  completeSession: (sessionId: string, body: SessionComplete) =>
    apiFetch<{ session_id: string; accuracy: number; message: string }>(
      `/study/${sessionId}/complete`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  getStats: () => apiFetch<OverallStatsOut>('/study/stats'),
};

// ─── AI endpoints ─────────────────────────────────────────────────────────────

export const aiApi = {
  /** Generate a card back from the front text (with optional context). */
  generateBack: (body: {
    front: string;
    level: 'simple' | 'medium' | 'advanced';
    card_type: 'qa' | 'cloze' | 'feynman';
    context?: string;
  }) =>
    apiFetch<{ back: string; hint?: string; tags: string[] }>('/ai/generate-back', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** Generate multiple cards from a block of text. */
  generateCardsFromText: (body: {
    text: string;
    level: 'simple' | 'medium' | 'advanced';
    max_cards?: number;
    subject?: string;
  }) =>
    apiFetch<{ cards: Array<{ front: string; back: string; hint?: string; type: string; tags: string[] }>; total: number }>(
      '/ai/generate-cards',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  health: () => apiFetch<{ openai_configured: boolean; status: string }>('/ai/health'),
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

// ─── TypeScript interfaces (mirror backend schemas) ───────────────────────────

export interface StageStat {
  card_count: number;
  due_count: number;
  mastered: number;
}

export interface DeckOut {
  id: string;
  title: string;
  description: string;
  subject: string;
  level: 'simple' | 'medium' | 'advanced';
  enabled_stages: number[];
  cover_emoji: string;
  color: string;
  tags: string[];
  card_count: number;
  due_count: number;
  mastered: number;
  streak: number;
  last_studied?: string;
  created_at: string;
  stage_stats: { 1?: StageStat; 2?: StageStat; 3?: StageStat };
}

export interface DeckCreate {
  title: string;
  description?: string;
  subject: string;
  level: 'simple' | 'medium' | 'advanced';
  cover_emoji?: string;
  color?: string;
  tags?: string[];
}

export interface CardOut {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  hint?: string;
  front_s2?: string;
  front_s3?: string;
  image_uri?: string;
  tags: string[];
  level: 'simple' | 'medium' | 'advanced';
  stage: number;
  consec_good: number;
  distractors?: string[];
  correct_answers?: string[];
  question_type: string;
  ai_generated?: boolean;
  interval: number;
  ease_factor: number;
  repetitions: number;
  due_date: string;
  last_review_date?: string;
  stability: number;
  retention: number;
  created_at: string;
  updated_at: string;
}

export interface CardCreate {
  deck_id: string;
  front: string;
  back: string;
  hint?: string;
  image_uri?: string;
  tags?: string[];
  level?: 'simple' | 'medium' | 'advanced';
}

export interface CardUpdate {
  front?: string;
  back?: string;
  hint?: string;
  image_uri?: string;
  tags?: string[];
  level?: 'simple' | 'medium' | 'advanced';
}

export interface CardReviewResponse {
  card_id: string;
  new_interval: number;
  new_ease_factor: number;
  new_stability: number;
  new_retention: number;
  next_due_date: string;
  stage: number;
  promoted: boolean;
  demoted: boolean;
  stage_name: string;
}

export interface UploadResponse {
  source_id: string;
  deck_id: string;
  card_count: number;
  status: 'parsing' | 'done' | 'error';
  message: string;
}

export interface ParseStatusResponse {
  source_id: string;
  status: 'pending' | 'parsing' | 'done' | 'error';
  card_count: number;
  parsed_at?: string;
  progress: number;   // 0-100
  phase: string;      // human-readable phase label
}

export interface StudySessionStart {
  deck_id?: string;
  deck_ids?: string[];   // multi-deck interleaving; undefined = all decks
  level: 'simple' | 'medium' | 'advanced';
  mode: 'srs' | 'cram' | 'new' | 'review';
  max_cards?: number;
}

export interface StudySessionOut {
  session_id: string;
  cards: CardOut[];
  total_due: number;
}

export interface SessionComplete {
  session_id: string;
  cards_reviewed: number;
  cards_correct: number;
  total_time_seconds: number;
}

export interface DailyStatsOut {
  date: string;
  cards_reviewed: number;
  accuracy: number;
  study_time: number;
  streak: number;
}

export interface OverallStatsOut {
  total_cards: number;
  mastered_cards: number;
  total_decks: number;
  current_streak: number;
  longest_streak: number;
  total_study_time: number;
  avg_retention: number;
  weekly_data: DailyStatsOut[];
  heatmap_data: { date: string; count: number }[];
}

// ─── Converters: snake_case API → camelCase frontend types ───────────────────

export function cardOutToCard(c: CardOut): MemoryCard {
  return {
    id: c.id,
    deckId: c.deck_id,
    front: c.front,
    back: c.back,
    hint: c.hint,
    frontS2: c.front_s2,
    frontS3: c.front_s3,
    imageUri: c.image_uri,
    tags: c.tags,
    level: c.level,
    stage: (c.stage ?? 1) as 1 | 2 | 3,
    consecGood: c.consec_good ?? 0,
    distractors: c.distractors,
    correctAnswers: c.correct_answers,
    questionType: (c.question_type as 'single' | 'multi' | 'judge') || 'single',
    aiGenerated: c.ai_generated,
    interval: c.interval,
    easeFactor: c.ease_factor,
    repetitions: c.repetitions,
    dueDate: c.due_date,
    lastReviewDate: c.last_review_date,
    stability: c.stability,
    retention: c.retention,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}

const DEFAULT_STAGE_STAT = { cardCount: 0, dueCount: 0, mastered: 0 };

export function deckOutToDeck(d: DeckOut): Deck {
  const ss = (d.stage_stats as any) ?? {};
  const toStat = (s: any) => s
    ? { cardCount: s.card_count, dueCount: s.due_count, mastered: s.mastered }
    : DEFAULT_STAGE_STAT;
  return {
    id: d.id,
    title: d.title,
    description: d.description,
    subject: d.subject,
    coverEmoji: d.cover_emoji,
    level: d.level,
    enabledStages: (d.enabled_stages ?? [1, 2]) as (1 | 2 | 3)[],
    cardCount: d.card_count,
    dueCount: d.due_count,
    mastered: d.mastered,
    streak: d.streak,
    lastStudied: d.last_studied,
    createdAt: d.created_at,
    tags: d.tags,
    color: d.color,
    stageStats: {
      1: toStat(ss[1] ?? ss['1']),
      2: toStat(ss[2] ?? ss['2']),
      3: toStat(ss[3] ?? ss['3']),
    },
    deletedAt: (d as any).deleted_at ?? null,
  };
}

export function statsOutToStats(s: OverallStatsOut): OverallStats {
  return {
    totalCards: s.total_cards,
    masteredCards: s.mastered_cards,
    totalDecks: s.total_decks,
    currentStreak: s.current_streak,
    longestStreak: s.longest_streak,
    totalStudyTime: s.total_study_time,
    avgRetention: s.avg_retention,
    weeklyData: s.weekly_data.map((d) => ({
      date: d.date,
      cardsReviewed: d.cards_reviewed,
      accuracy: d.accuracy,
      studyTime: d.study_time,
      streak: d.streak,
    })),
    heatmapData: s.heatmap_data,
  };
}

// ─── Knowledge API (semantic chunking, cloze, mindmap, quiz) ─────────────────

export const knowledgeApi = {
  chunk: (text: string, subject: string = '', maxChunks: number = 20) =>
    apiFetch<{
      source_title: string;
      total_chunks: number;
      chunks: Array<{
        id: string; index: number; title: string;
        content: string; keywords: string[]; summary: string;
      }>;
      outline: Array<{ title: string; children: string[] }>;
    }>('/knowledge/chunk', {
      method: 'POST',
      body: JSON.stringify({ text, subject, max_chunks: maxChunks }),
    }),

  cloze: (content: string, keywords: string[]) =>
    apiFetch<{ cloze_text: string }>('/knowledge/cloze', {
      method: 'POST',
      body: JSON.stringify({ content, keywords }),
    }),

  mindmap: (text: string, subject: string = '') =>
    apiFetch<{
      center: string;
      branches: Array<{ label: string; children: string[] }>;
    }>('/knowledge/mindmap', {
      method: 'POST',
      body: JSON.stringify({ text, subject }),
    }),

  quiz: (chunks: Array<{ id?: string; title: string; content: string; keywords: string[] }>, count: number = 5) =>
    apiFetch<{
      questions: Array<{
        type: string; question: string; options?: string[];
        answer: string; explanation: string; related_chunk?: string;
      }>;
    }>('/knowledge/quiz', {
      method: 'POST',
      body: JSON.stringify({ chunks, count }),
    }),

  evaluateRecitation: (original: string, recited: string) =>
    apiFetch<{
      score: number;
      feedback: string;
      errors: string[];
      missing: string[];
      weak_points?: string[];
    }>('/knowledge/evaluate-recitation', {
      method: 'POST',
      body: JSON.stringify({ original, recited }),
    }),
};
