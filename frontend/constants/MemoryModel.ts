import { DifficultyLevel, LevelConfig } from '../types';

// ─── MemoCore™ Algorithm Constants ──────────────────────────────────────────

/** Ebbinghaus forgetting curve: R(t) = e^(-t/S) */
export function calculateRetention(daysSinceReview: number, stability: number): number {
  return Math.exp(-daysSinceReview / stability);
}

/** SM-2 ease factor update */
export function updateEaseFactor(ef: number, rating: number): number {
  const newEF = ef + (0.1 - (4 - rating) * (0.08 + (4 - rating) * 0.02));
  return Math.max(1.3, Math.min(2.5, newEF));
}

/** SM-2 interval calculation */
export function calculateNextInterval(
  repetitions: number,
  interval: number,
  easeFactor: number,
  rating: number,
  levelConfig: LevelConfig,
): number {
  if (rating < 2) {
    // Again — reset
    return levelConfig.baseIntervals[0];
  }
  if (repetitions === 0) {
    return levelConfig.baseIntervals[0];
  }
  if (repetitions === 1) {
    return levelConfig.baseIntervals[1] ?? 2;
  }
  return Math.round(interval * easeFactor);
}

/** Stability update after successful review */
export function updateStability(stability: number, rating: number): number {
  const multiplier = rating === 4 ? 2.5 : rating === 3 ? 2.0 : rating === 2 ? 1.4 : 0.5;
  return stability * multiplier;
}

// ─── Level Configurations ────────────────────────────────────────────────────

export const LEVEL_CONFIGS: Record<DifficultyLevel, LevelConfig> = {
  simple: {
    level: 'simple',
    label: 'Simple',
    labelCN: '初级',
    baseIntervals: [1, 3, 7, 14, 30],
    easeFactorRange: [1.3, 1.8],
    retentionThreshold: 0.85,
    sessionDuration: 15,
    interleavingTopics: 2,
    reviewFormat: 'recognition',
    dctRequired: false,
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    labelCN: '中级',
    baseIntervals: [1, 2, 5, 10, 21],
    easeFactorRange: [1.8, 2.2],
    retentionThreshold: 0.9,
    sessionDuration: 25,
    interleavingTopics: 4,
    reviewFormat: 'cloze',
    dctRequired: true,
  },
  advanced: {
    level: 'advanced',
    label: 'Advanced',
    labelCN: '高级',
    baseIntervals: [1, 2, 4, 8, 16],
    easeFactorRange: [2.2, 2.5],
    retentionThreshold: 0.92,
    sessionDuration: 40,
    interleavingTopics: 5,
    reviewFormat: 'generation',
    dctRequired: true,
  },
};

export const CARD_RATING_LABELS: Record<number, { label: string; labelCN: string; color: string }> = {
  1: { label: 'Again', labelCN: '再来', color: '#FF3B30' },
  2: { label: 'Hard', labelCN: '困难', color: '#FF9500' },
  3: { label: 'Good', labelCN: '良好', color: '#007AFF' },
  4: { label: 'Easy', labelCN: '轻松', color: '#34C759' },
};

// Initial stability values by level
export const INITIAL_STABILITY: Record<DifficultyLevel, number> = {
  simple: 2.5,
  medium: 1.8,
  advanced: 1.2,
};

export const DEFAULT_EASE_FACTOR = 2.5;
