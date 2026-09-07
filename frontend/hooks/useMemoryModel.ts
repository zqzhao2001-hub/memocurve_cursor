/**
 * useMemoryModel — React hook that exposes the MemoCore™ algorithm
 * to any component. Manages local card state and syncs with backend.
 */
import { useState, useCallback, useRef } from 'react';
import {
  calculateRetention,
  calculateNextInterval,
  updateEaseFactor,
  updateStability,
  LEVEL_CONFIGS,
  INITIAL_STABILITY,
  DEFAULT_EASE_FACTOR,
} from '../constants/MemoryModel';
import { MemoryCard, CardRating, DifficultyLevel } from '../types';
import { cardApi } from '../services/api';
import { addDays, formatISO } from 'date-fns';

// ─── Card state after a review ────────────────────────────────────────────────

export interface ReviewResult {
  newInterval: number;
  newEaseFactor: number;
  newStability: number;
  newRetention: number;
  nextDueDate: string;
  repetitions: number;
}

// ─── Session statistics ───────────────────────────────────────────────────────

export interface SessionStats {
  reviewed: number;
  correct: number;   // rating >= 3
  again: number;     // rating === 1
  hard: number;      // rating === 2
  good: number;      // rating === 3
  easy: number;      // rating === 4
  totalTimeMs: number;
  avgTimePerCardMs: number;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useMemoryModel(level: DifficultyLevel = 'medium') {
  const config = LEVEL_CONFIGS[level];
  const sessionStartRef = useRef<number | null>(null);
  const cardStartRef = useRef<number>(Date.now());

  const [sessionStats, setSessionStats] = useState<SessionStats>({
    reviewed: 0,
    correct: 0,
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
    totalTimeMs: 0,
    avgTimePerCardMs: 0,
  });

  // Start tracking session time
  const startSession = useCallback(() => {
    sessionStartRef.current = Date.now();
    cardStartRef.current = Date.now();
  }, []);

  // Mark the start of a new card display (for per-card timing)
  const startCardTimer = useCallback(() => {
    cardStartRef.current = Date.now();
  }, []);

  /**
   * Process a card review locally (without API call).
   * Returns the new card state — caller is responsible for persisting.
   */
  const reviewCardLocally = useCallback(
    (card: MemoryCard, rating: CardRating): ReviewResult => {
      const timeTakenMs = Date.now() - cardStartRef.current;

      const newEF = updateEaseFactor(card.easeFactor, rating);
      // Pick stage-appropriate config for local preview; fall back to session level config
      const stageConfigMap: Record<number, LevelConfig> = {
        1: LEVEL_CONFIGS['simple'],
        2: LEVEL_CONFIGS['medium'],
        3: LEVEL_CONFIGS['advanced'],
      };
      const cardConfig = stageConfigMap[(card as any).stage as number] ?? config;
      const newInterval = calculateNextInterval(
        card.repetitions,
        card.interval,
        newEF,
        rating,
        cardConfig,
      );
      const newStability = updateStability(card.stability, rating);
      const newRetention = calculateRetention(0, newStability);
      const nextDue = formatISO(addDays(new Date(), newInterval));
      const newReps = rating >= 2 ? card.repetitions + 1 : 0;

      // Update session stats
      setSessionStats((prev) => {
        const totalMs = prev.totalTimeMs + timeTakenMs;
        const reviewed = prev.reviewed + 1;
        return {
          reviewed,
          correct: rating >= 3 ? prev.correct + 1 : prev.correct,
          again: rating === 1 ? prev.again + 1 : prev.again,
          hard: rating === 2 ? prev.hard + 1 : prev.hard,
          good: rating === 3 ? prev.good + 1 : prev.good,
          easy: rating === 4 ? prev.easy + 1 : prev.easy,
          totalTimeMs: totalMs,
          avgTimePerCardMs: Math.round(totalMs / reviewed),
        };
      });

      cardStartRef.current = Date.now();

      return {
        newInterval,
        newEaseFactor: newEF,
        newStability,
        newRetention,
        nextDueDate: nextDue,
        repetitions: newReps,
      };
    },
    [level],
  );

  /**
   * Process a review and immediately sync with backend.
   */
  const reviewCardWithSync = useCallback(
    async (card: MemoryCard, rating: CardRating): Promise<ReviewResult> => {
      const timeTakenMs = Date.now() - cardStartRef.current;
      const result = reviewCardLocally(card, rating);

      // Fire-and-forget sync — don't block the UI
      cardApi.review(card.id, rating, timeTakenMs).catch((err) => {
        console.warn('[MemoryModel] Sync failed, will retry:', err);
        // TODO: queue for offline retry
      });

      return result;
    },
    [reviewCardLocally],
  );

  /**
   * Calculate current retention for a card based on last review date.
   */
  const getCurrentRetention = useCallback(
    (card: MemoryCard): number => {
      if (!card.lastReviewDate) return 0;
      const daysSince =
        (Date.now() - new Date(card.lastReviewDate).getTime()) / 86_400_000;
      return calculateRetention(daysSince, card.stability);
    },
    [],
  );

  /**
   * Check if a card is due for review (retention < threshold).
   */
  const isDue = useCallback(
    (card: MemoryCard): boolean => {
      const retention = getCurrentRetention(card);
      return retention < config.retentionThreshold || new Date(card.dueDate) <= new Date();
    },
    [config.retentionThreshold, getCurrentRetention],
  );

  /**
   * Create a brand-new card state (for newly added cards).
   */
  const createInitialCardState = useCallback(
    (deckId: string, front: string, back: string): Omit<MemoryCard, 'id'> => {
      const now = new Date().toISOString();
      const stability = INITIAL_STABILITY[level];
      const firstInterval = config.baseIntervals[0];
      return {
        deckId,
        front,
        back,
        tags: [],
        interval: firstInterval,
        easeFactor: DEFAULT_EASE_FACTOR,
        repetitions: 0,
        dueDate: formatISO(addDays(new Date(), firstInterval)),
        lastReviewDate: undefined,
        stability,
        retention: calculateRetention(0, stability),
        level,
        createdAt: now,
        updatedAt: now,
      };
    },
    [level, config.baseIntervals],
  );

  /**
   * Sort a list of cards for the session:
   * 1. Overdue cards first
   * 2. Apply interleaving (alternating deck topics)
   * 3. Limit to session size
   */
  const buildSession = useCallback(
    (cards: MemoryCard[], maxCards = 20): MemoryCard[] => {
      const due = cards.filter(isDue).sort((a, b) => {
        const ra = getCurrentRetention(a);
        const rb = getCurrentRetention(b);
        return ra - rb; // lowest retention first
      });

      // Interleave by deckId
      const grouped: Record<string, MemoryCard[]> = {};
      for (const c of due) {
        grouped[c.deckId] = grouped[c.deckId] ?? [];
        grouped[c.deckId].push(c);
      }

      const interleaved: MemoryCard[] = [];
      const buckets = Object.values(grouped);
      let i = 0;
      while (interleaved.length < maxCards && buckets.some((b) => b.length)) {
        const bucket = buckets[i % buckets.length];
        if (bucket?.length) interleaved.push(bucket.shift()!);
        i++;
      }
      return interleaved;
    },
    [isDue, getCurrentRetention],
  );

  const resetSessionStats = useCallback(() => {
    setSessionStats({
      reviewed: 0, correct: 0, again: 0, hard: 0,
      good: 0, easy: 0, totalTimeMs: 0, avgTimePerCardMs: 0,
    });
  }, []);

  return {
    config,
    sessionStats,
    startSession,
    startCardTimer,
    reviewCardLocally,
    reviewCardWithSync,
    getCurrentRetention,
    isDue,
    createInitialCardState,
    buildSession,
    resetSessionStats,
  };
}
