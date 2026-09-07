/**
 * ReviewRetryQueue — stores failed review payloads locally and retries them
 * when connectivity returns. Prevents data loss during offline/spotty connections.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cardApi } from './api';

const STORAGE_KEY = '@memocurve:pending_reviews';

interface PendingReview {
  cardId: string;
  rating: number;
  timeTakenMs: number;
  timestamp: number;
}

let queue: PendingReview[] = [];
let retrying = false;

export const reviewRetryQueue = {
  async init() {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      queue = data ? JSON.parse(data) : [];
      if (queue.length > 0) this.flush();
    } catch {
      queue = [];
    }
  },

  async add(cardId: string, rating: number, timeTakenMs: number) {
    queue.push({ cardId, rating, timeTakenMs, timestamp: Date.now() });
    await this._persist();
  },

  get pendingCount() {
    return queue.length;
  },

  async flush() {
    if (retrying || queue.length === 0) return;
    retrying = true;

    const toRetry = [...queue];
    const failed: PendingReview[] = [];

    for (const item of toRetry) {
      try {
        await cardApi.review(item.cardId, item.rating as any, item.timeTakenMs);
      } catch {
        // Only keep items less than 24h old
        if (Date.now() - item.timestamp < 86400000) {
          failed.push(item);
        }
      }
    }

    queue = failed;
    await this._persist();
    retrying = false;
  },

  async _persist() {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
    } catch {}
  },
};
