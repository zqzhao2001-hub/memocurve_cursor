import { create } from 'zustand';
import { Deck, MemoryCard, OverallStats, DifficultyLevel } from '../types';
import { deckApi, studyApi, deckOutToDeck, statsOutToStats } from '../services/api';


interface AppState {
  // User prefs
  preferredLevel: DifficultyLevel;
  setPreferredLevel: (level: DifficultyLevel) => void;
  colorScheme: 'light' | 'dark' | 'auto';

  // Decks
  decks: Deck[];
  setDecks: (decks: Deck[]) => void;
  updateDeck: (deck: Deck) => void;
  deleteDeck: (deckId: string) => Promise<void>;

  // Trash (recycle bin)
  trashDecks: Deck[];
  loadTrash: () => Promise<void>;
  restoreDeck: (deckId: string) => Promise<void>;
  permanentDeleteDeck: (deckId: string) => Promise<void>;

  // Cards
  dueCards: MemoryCard[];
  setDueCards: (cards: MemoryCard[]) => void;

  // Active session
  sessionCards: MemoryCard[];
  sessionIndex: number;
  sessionStartTime: number | null;
  setSessionCards: (cards: MemoryCard[]) => void;
  advanceSession: () => void;
  resetSession: () => void;

  // Stats
  stats: OverallStats | null;
  setStats: (stats: OverallStats) => void;

  // Daily streak (mirrors stats.currentStreak locally)
  currentStreak: number;
  lastStudyDate: string | null;
  checkAndUpdateStreak: () => void;

  // Data loading
  isLoading: boolean;
  loadError: string | null;
  lastFetchedAt: number;
  loadData: (force?: boolean) => Promise<void>;
  refreshStats: () => Promise<void>;
}

export const useStore = create<AppState>((set, get) => ({
  preferredLevel: 'medium',
  setPreferredLevel: (level) => set({ preferredLevel: level }),
  colorScheme: 'auto',

  decks: [],
  setDecks: (decks) => set({ decks }),
  updateDeck: (deck) =>
    set((state) => ({
      decks: state.decks.map((d) => (d.id === deck.id ? deck : d)),
    })),
  deleteDeck: async (deckId) => {
    await deckApi.delete(deckId);
    set((state) => ({ decks: state.decks.filter((d) => d.id !== deckId) }));
  },

  trashDecks: [],
  loadTrash: async () => {
    try {
      const raw = await deckApi.listTrash();
      set({ trashDecks: raw.map(deckOutToDeck) });
    } catch {
      // silent
    }
  },
  restoreDeck: async (deckId) => {
    await deckApi.restore(deckId);
    set((state) => ({
      trashDecks: state.trashDecks.filter((d) => d.id !== deckId),
    }));
    get().loadData();
  },
  permanentDeleteDeck: async (deckId) => {
    await deckApi.permanentDelete(deckId);
    set((state) => ({
      trashDecks: state.trashDecks.filter((d) => d.id !== deckId),
    }));
  },

  dueCards: [],
  setDueCards: (cards) => set({ dueCards: cards }),

  sessionCards: [],
  sessionIndex: 0,
  sessionStartTime: null,
  setSessionCards: (cards) =>
    set({ sessionCards: cards, sessionIndex: 0, sessionStartTime: Date.now() }),
  advanceSession: () =>
    set((state) => ({ sessionIndex: state.sessionIndex + 1 })),
  resetSession: () =>
    set({ sessionCards: [], sessionIndex: 0, sessionStartTime: null }),

  stats: null,
  setStats: (stats) => set({ stats }),

  currentStreak: 0,
  lastStudyDate: null,
  checkAndUpdateStreak: () => {
    const today = new Date().toISOString().split('T')[0];
    const { lastStudyDate, currentStreak } = get();
    if (lastStudyDate === today) return;
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    const newStreak = lastStudyDate === yesterday ? currentStreak + 1 : 1;
    set({ currentStreak: newStreak, lastStudyDate: today });
  },

  isLoading: false,
  loadError: null,
  lastFetchedAt: 0,

  loadData: async (force = false) => {
    const { isLoading, lastFetchedAt } = get();
    // Skip if already loading or fetched within last 30s (unless forced)
    if (isLoading) return;
    if (!force && lastFetchedAt > 0 && Date.now() - lastFetchedAt < 30_000) return;

    set({ isLoading: true, loadError: null });
    try {
      const [rawDecks, rawStats] = await Promise.all([
        deckApi.list(),
        studyApi.getStats(),
      ]);
      const decks = rawDecks.map(deckOutToDeck);
      const stats = statsOutToStats(rawStats);
      set({
        decks,
        stats,
        currentStreak: stats.currentStreak,
        isLoading: false,
        lastFetchedAt: Date.now(),
      });
    } catch (err) {
      set({
        isLoading: false,
        loadError: err instanceof Error ? err.message : '加载失败，请检查后端连接',
      });
    }
  },

  refreshStats: async () => {
    try {
      const rawStats = await studyApi.getStats();
      const stats = statsOutToStats(rawStats);
      set({ stats, currentStreak: stats.currentStreak });
    } catch {
      // silent refresh failure
    }
  },
}));
