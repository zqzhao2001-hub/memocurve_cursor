import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  View, Text, Pressable, StyleSheet, SafeAreaView, ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
const safeHaptic = (style: Haptics.ImpactFeedbackStyle) => {
  try { Haptics.impactAsync(style).catch(() => {}); } catch {}
};
import { useThemeColor } from '../hooks/useThemeColor';
import { useStore } from '../store/useStore';
import { useMemoryModel } from '../hooks/useMemoryModel';
import { FlashCard, FlashCardRef } from '../components/FlashCard';
import { CARD_RATING_LABELS } from '../constants/MemoryModel';
import { CardRating, DifficultyLevel, MemoryCard, STAGE_META } from '../types';
import { studyApi, cardApi, cardOutToCard } from '../services/api';
import { reviewRetryQueue } from '../services/reviewRetryQueue';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Return the first sentence of text, capped at ~70 chars — used for MC options */
function firstSentence(text: string): string {
  const clean = text.replace(/\n+/g, ' ').trim();
  for (const sep of ['。', '！', '？', '. ', '! ', '? ']) {
    const idx = clean.indexOf(sep);
    if (idx > 4 && idx < 80) return clean.slice(0, idx + sep.length).trim();
  }
  if (clean.length <= 70) return clean;
  const cut = clean.slice(0, 70);
  const last = Math.max(cut.lastIndexOf('，'), cut.lastIndexOf(','), cut.lastIndexOf(' '));
  return (last > 20 ? cut.slice(0, last) : cut).trim();
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function SessionScreen() {
  const colors = useThemeColor();
  const { preferredLevel, refreshStats } = useStore();
  const { deckId, deckIds, level: levelParam, mode } = useLocalSearchParams<{
    deckId?: string;
    deckIds?: string;   // comma-separated deck IDs for interleaving
    level?: string;
    mode?: string;
  }>();

  const level = (levelParam ?? preferredLevel) as DifficultyLevel;  // kept for session logging
  const memoryModel = useMemoryModel(level);
  const cardRef = useRef<FlashCardRef>(null);

  const [cards, setCards] = useState<MemoryCard[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [finished, setFinished] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionStartTime] = useState(Date.now());

  // Stage 1 question state
  const [choiceOptions, setChoiceOptions] = useState<string[]>([]);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);   // single
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);        // multi
  const [multiSubmitted, setMultiSubmitted] = useState(false);                 // multi revealed
  const [correctAnswer, setCorrectAnswer] = useState<string>('');              // single fallback

  // Track pending review API calls to await before completion
  const pendingReviewsRef = useRef<Promise<unknown>[]>([]);
  const cardTimerRef = useRef<number>(Date.now());
  const sessionStatsRef = useRef<any>(null);

  // ── Load cards from backend ────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        // Resolve deck selection: deckIds (multi) > deckId (single) > all
        const parsedIds = deckIds ? deckIds.split(',').filter(Boolean) : undefined;
        const res = await studyApi.startSession({
          deck_id: deckId,
          deck_ids: parsedIds,
          level,
          mode: (mode as any) ?? 'srs',
          max_cards: 20,
        });
        setSessionId(res.session_id);
        setCards(res.cards.map(cardOutToCard));
        memoryModel.startSession();
        memoryModel.startCardTimer();
        cardTimerRef.current = Date.now();
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : '加载失败');
      } finally {
        setLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = cards[cardIndex];
  const { sessionStats } = memoryModel;
  sessionStatsRef.current = sessionStats;
  const cardStage = (card?.stage ?? 1) as 1 | 2 | 3;
  const isRecognition = cardStage === 1;   // stage 1 → multiple choice
  const isCloze = cardStage === 2;         // stage 2 → fill-in-blank
  const isFeynman = cardStage === 3;       // stage 3 → free recall

  // Promotion toast state
  const [stageToast, setStageToast] = useState<{ promoted: boolean; stageName: string } | null>(null);

  // Build shuffled choices whenever card changes (stage 1 only)
  useEffect(() => {
    if (!card || !isRecognition) return;

    // Reset all selection state
    setSelectedChoice(null);
    setSelectedChoices([]);
    setMultiSubmitted(false);

    const qType = card.questionType ?? 'single';

    // ── judge: no options needed ──────────────────────────────────────────────
    if (qType === 'judge') {
      setChoiceOptions([]);
      return;
    }

    // ── multi: correct_answers + distractors → shuffle all options ────────────
    if (qType === 'multi') {
      const correct = card.correctAnswers ?? [];
      const wrong   = (card.distractors ?? []).slice(0, 3);
      const all = [...correct, ...wrong].sort(() => Math.random() - 0.5);
      setChoiceOptions(all);
      return;
    }

    // ── single ────────────────────────────────────────────────────────────────
    // Correct answer: prefer AI correctAnswers, else first sentence of back
    const correctAns = (card.correctAnswers?.[0]) || firstSentence(card.back);
    setCorrectAnswer(correctAns);

    // Forbidden generic filler phrases — must never appear as options
    const FORBIDDEN = new Set([
      '无法从上下文判断', '以上均不正确', '该概念目前无统一定义',
      '无法确定', '以上都不是', '以上都对', '均不正确',
    ]);
    const isValidOption = (text: string): boolean => {
      if (!text || text === correctAns) return false;
      if (FORBIDDEN.has(text.trim())) return false;
      if (text.length < 2 || text.length > 100) return false;
      if (text.includes('|')) return false;
      if (/概念\s*\d/.test(text)) return false;
      if (/这是.*(simple|medium|advanced|初级|中级|高级).*级别/.test(text)) return false;
      if (/^(front|back|undefined|null)$/i.test(text)) return false;
      if (/^\s*[-=]{3,}/.test(text)) return false;
      const bc = (text.match(/\[[^\]]{1,40}\]/g) || []).length;
      if (bc >= 2) return false;
      if (/→|->|<->/.test(text) && bc >= 1) return false;
      if (/^\d+\.\d+\s/.test(text)) return false;
      return true;
    };

    // Prefer AI-generated distractors
    if (card.distractors && card.distractors.length >= 1) {
      const aiWrong = card.distractors
        .map((d) => d.trim())
        .filter(isValidOption)
        .slice(0, 3);

      if (aiWrong.length >= 2) {
        setChoiceOptions([...aiWrong, correctAns].sort(() => Math.random() - 0.5));
        return;
      }
    }

    // Fallback: cross-card heuristic (no padding with generic phrases)
    const pool = [...new Set(
      cards.filter((_, i) => i !== cardIndex)
        .map((c) => firstSentence(c.back))
        .filter(isValidOption),
    )].sort(() => Math.random() - 0.5).slice(0, 3);

    // Only show options if we have at least 2 real distractors; else show none (flip-card mode)
    if (pool.length >= 2) {
      setChoiceOptions([...pool, correctAns].sort(() => Math.random() - 0.5));
    } else {
      setChoiceOptions([]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardIndex, cards.length]);

  const handleFlip = useCallback(() => {
    setIsFlipped(true);
    safeHaptic(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const handleRate = useCallback(
    async (rating: CardRating) => {
      if (!card) return;
      const timeTakenMs = Date.now() - cardTimerRef.current;

      // Local algorithm update (immediate UI)
      memoryModel.reviewCardLocally(card as any, rating);
      safeHaptic(rating <= 2 ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium);

      // Fire-and-collect backend review; check for stage promotion/demotion
      const reviewPromise = cardApi.review(card.id, rating, timeTakenMs)
        .then((res) => {
          if (res && (res.promoted || res.demoted)) {
            setStageToast({ promoted: res.promoted, stageName: res.stage_name });
            setTimeout(() => setStageToast(null), 2500);
          }
        })
        .catch(() => {
          reviewRetryQueue.add(card.id, rating, timeTakenMs);
        });
      pendingReviewsRef.current.push(reviewPromise);

      if (cardIndex < cards.length - 1) {
        cardRef.current?.resetFlip();
        setIsFlipped(false);
        setCardIndex((i) => i + 1);
        memoryModel.startCardTimer();
        cardTimerRef.current = Date.now();
      } else {
        // Last card — wait for all reviews, then complete the session
        setFinished(true);
        await Promise.all(pendingReviewsRef.current);
        const totalSeconds = Math.round((Date.now() - sessionStartTime) / 1000);
        const { correct, reviewed } = sessionStatsRef.current;

        if (sessionId) {
          await studyApi.completeSession(sessionId, {
            session_id: sessionId,
            cards_reviewed: reviewed + 1,
            cards_correct: correct + (rating >= 3 ? 1 : 0),
            total_time_seconds: totalSeconds,
          }).catch(() => null);
        }
        // Refresh stats in background
        refreshStats();
      }
    },
    [card, cardIndex, cards.length, memoryModel, sessionId, sessionStartTime, refreshStats],
  );

  const handleSwipeRate = useCallback(
    (rating: CardRating) => { handleRate(rating); },
    [handleRate],
  );

  // ── Loading / error states ────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.secondaryLabel }]}>
            正在加载今日复习卡片…
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.centerContent}>
          <Ionicons name="cloud-offline-outline" size={52} color={colors.secondaryLabel} />
          <Text style={[styles.errorTitle, { color: colors.label }]}>连接失败</Text>
          <Text style={[styles.errorSub, { color: colors.secondaryLabel }]}>{loadError}</Text>
          <Pressable
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.back()}
          >
            <Text style={styles.retryBtnText}>返回</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (cards.length === 0) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.centerContent}>
          <View style={[styles.doneIcon, { backgroundColor: colors.green + '20' }]}>
            <Ionicons name="checkmark-circle" size={52} color={colors.green} />
          </View>
          <Text style={[styles.errorTitle, { color: colors.label }]}>今日已全部复习！</Text>
          <Text style={[styles.errorSub, { color: colors.secondaryLabel }]}>
            暂时没有待复习的卡片，继续保持每日学习习惯。
          </Text>
          <Pressable
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.replace('/(tabs)')}
          >
            <Text style={styles.retryBtnText}>返回首页</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (finished) {
    const totalSec = Math.round((Date.now() - sessionStartTime) / 1000);
    return (
      <SessionComplete
        stats={sessionStats}
        total={cards.length}
        totalSeconds={totalSec}
        colors={colors}
      />
    );
  }

  const accuracy =
    sessionStats.reviewed > 0
      ? Math.round((sessionStats.correct / sessionStats.reviewed) * 100)
      : null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* ── Nav ─────────────────────────────────────── */}
      <View style={styles.nav}>
        <Pressable
          onPress={() => { router.canGoBack() ? router.back() : router.replace('/'); }}
          style={[styles.navClose, { backgroundColor: colors.fill }]}
        >
          <Ionicons name="close" size={18} color={colors.secondaryLabel} />
        </Pressable>
        <View style={styles.navCenter}>
          <Text style={[styles.navDeck, { color: STAGE_META[cardStage].color }]}>
            {STAGE_META[cardStage].emoji} 阶段{cardStage}·{STAGE_META[cardStage].name}
            {isRecognition && card && (
              {'single': ' · 单选', 'multi': ' · 多选', 'judge': ' · 判断'}[card.questionType] ?? ''
            )}
          </Text>
          <Text style={[styles.navProgress, { color: colors.label }]}>
            {cardIndex + 1} / {cards.length}
          </Text>
        </View>
        <View style={[styles.accuracyBadge, { backgroundColor: colors.green + '20' }]}>
          <Text style={[styles.accuracyText, { color: colors.green }]}>
            {accuracy !== null ? `${accuracy}%` : '--'}
          </Text>
        </View>
      </View>

      {/* ── Progress bar ─────────────────────────────── */}
      <View style={[styles.progressTrack, { backgroundColor: colors.fill }]}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${(cardIndex / cards.length) * 100}%`,
              backgroundColor: colors.primary,
            },
          ]}
        />
      </View>

      {/* ── Flashcard ────────────────────────────────── */}
      <View style={styles.cardArea}>
        <FlashCard
          ref={cardRef}
          front={card.front}
          back={card.back}
          hint={isRecognition ? undefined : card.hint}
          isFlipped={isFlipped}
          onFlip={handleFlip}
          onSwipeRate={isRecognition ? undefined : handleSwipeRate}
          cardNumber={cardIndex + 1}
          total={cards.length}
          retention={card.retention}
          hideFlipBtn={isRecognition}
        />
      </View>

      {/* ── Stage 1: 单选 ────────────────────────────────── */}
      {isRecognition && !isFlipped && card.questionType === 'single' && choiceOptions.length > 0 && (
        <View style={styles.ratingContainer}>
          <Text style={[styles.ratingLabel, { color: colors.secondaryLabel }]}>单选 · 选出正确答案</Text>
          <View style={styles.choiceCol}>
            {choiceOptions.map((opt, idx) => {
              const isCorrect = opt === correctAnswer;
              const chosen = selectedChoice === opt;
              const revealed = selectedChoice !== null;
              let bg = colors.secondaryGroupedBackground;
              let border = colors.separator;
              if (revealed && isCorrect)             { bg = colors.green + '20'; border = colors.green; }
              else if (revealed && chosen && !isCorrect) { bg = colors.red + '15'; border = colors.red; }
              return (
                <Pressable
                  key={idx}
                  disabled={revealed}
                  onPress={() => {
                    setSelectedChoice(opt);
                    safeHaptic(isCorrect ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Heavy);
                    setTimeout(() => { handleRate(isCorrect ? 3 : 1); setSelectedChoice(null); }, 900);
                  }}
                  style={[styles.choiceBtn, { backgroundColor: bg, borderColor: border }]}
                >
                  <Text style={[styles.choiceLabel, { color: colors.tertiaryLabel }]}>
                    {String.fromCharCode(65 + idx)}
                  </Text>
                  <Text style={[styles.choiceText, { color: colors.label }]} numberOfLines={3}>
                    {opt.length > 100 ? opt.slice(0, 97) + '…' : opt}
                  </Text>
                  {revealed && isCorrect && <Ionicons name="checkmark-circle" size={18} color={colors.green} />}
                  {revealed && chosen && !isCorrect && <Ionicons name="close-circle" size={18} color={colors.red} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* ── Stage 1: 多选 ────────────────────────────────── */}
      {isRecognition && !isFlipped && card.questionType === 'multi' && choiceOptions.length > 0 && (
        <View style={styles.ratingContainer}>
          <Text style={[styles.ratingLabel, { color: colors.secondaryLabel }]}>多选 · 选出所有正确答案</Text>
          <View style={styles.choiceCol}>
            {choiceOptions.map((opt, idx) => {
              const isCorrect = (card.correctAnswers ?? []).includes(opt);
              const checked   = selectedChoices.includes(opt);
              let bg     = colors.secondaryGroupedBackground;
              let border = colors.separator;
              if (multiSubmitted && isCorrect)            { bg = colors.green + '20'; border = colors.green; }
              else if (multiSubmitted && checked && !isCorrect) { bg = colors.red + '15'; border = colors.red; }
              else if (!multiSubmitted && checked)        { bg = colors.primary + '15'; border = colors.primary; }
              return (
                <Pressable
                  key={idx}
                  disabled={multiSubmitted}
                  onPress={() => {
                    safeHaptic(Haptics.ImpactFeedbackStyle.Light);
                    setSelectedChoices((prev) =>
                      prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt],
                    );
                  }}
                  style={[styles.choiceBtn, { backgroundColor: bg, borderColor: border }]}
                >
                  <View style={[styles.multiCheckbox, {
                    borderColor: checked ? colors.primary : colors.separator,
                    backgroundColor: checked ? colors.primary : 'transparent',
                  }]}>
                    {checked && <Ionicons name="checkmark" size={12} color="#fff" />}
                  </View>
                  <Text style={[styles.choiceText, { color: colors.label }]} numberOfLines={3}>
                    {opt.length > 100 ? opt.slice(0, 97) + '…' : opt}
                  </Text>
                  {multiSubmitted && isCorrect && <Ionicons name="checkmark-circle" size={18} color={colors.green} />}
                  {multiSubmitted && checked && !isCorrect && <Ionicons name="close-circle" size={18} color={colors.red} />}
                </Pressable>
              );
            })}
          </View>
          {!multiSubmitted && (
            <Pressable
              onPress={() => {
                setMultiSubmitted(true);
                const correct = card.correctAnswers ?? [];
                const allCorrect =
                  correct.every((a) => selectedChoices.includes(a)) &&
                  selectedChoices.every((s) => correct.includes(s));
                safeHaptic(allCorrect ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Heavy);
                setTimeout(() => {
                  handleRate(allCorrect ? 3 : 1);
                  setSelectedChoices([]);
                  setMultiSubmitted(false);
                }, 1200);
              }}
              disabled={selectedChoices.length === 0}
              style={[styles.multiSubmitBtn, {
                backgroundColor: selectedChoices.length > 0 ? colors.primary : colors.fill,
              }]}
            >
              <Text style={[styles.multiSubmitText, {
                color: selectedChoices.length > 0 ? '#fff' : colors.tertiaryLabel,
              }]}>
                提交答案
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* ── Stage 1: 判断 ────────────────────────────────── */}
      {isRecognition && !isFlipped && card.questionType === 'judge' && (
        <View style={styles.ratingContainer}>
          <Text style={[styles.ratingLabel, { color: colors.secondaryLabel }]}>判断题 · 判断上述陈述是否正确</Text>
          <View style={styles.judgeRow}>
            {(['正确', '错误'] as const).map((choice) => {
              const isRight = (card.correctAnswers?.[0] ?? '正确') === choice;
              const chosen  = selectedChoice === choice;
              const revealed = selectedChoice !== null;
              const isGreen  = choice === '正确';
              const color    = isGreen ? colors.green : colors.red;
              let bg = isGreen ? colors.green + '15' : colors.red + '12';
              let border = isGreen ? colors.green + '50' : colors.red + '50';
              if (revealed && isRight)             { bg = color + '30'; border = color; }
              else if (revealed && chosen && !isRight) { bg = colors.red + '20'; border = colors.red; }
              return (
                <Pressable
                  key={choice}
                  disabled={revealed}
                  onPress={() => {
                    setSelectedChoice(choice);
                    safeHaptic(isRight ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Heavy);
                    setTimeout(() => {
                      handleRate(isRight ? 3 : 1);
                      setSelectedChoice(null);
                    }, 900);
                  }}
                  style={[styles.judgeBtn, { backgroundColor: bg, borderColor: border }]}
                >
                  <Ionicons
                    name={isGreen ? 'checkmark-circle-outline' : 'close-circle-outline'}
                    size={26}
                    color={color}
                  />
                  <Text style={[styles.judgeBtnText, { color }]}>{choice}</Text>
                  {revealed && isRight && <Ionicons name="checkmark-circle" size={18} color={colors.green} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* ── Rating Buttons (shown whenever card is flipped) ─ */}
      {isFlipped && (
        <View style={styles.ratingContainer}>
          <Text style={[styles.ratingLabel, { color: colors.secondaryLabel }]}>你记得多好？</Text>
          <View style={styles.ratingRow}>
            {([1, 2, 3, 4] as CardRating[]).map((r) => {
              const info = CARD_RATING_LABELS[r];
              return (
                <Pressable
                  key={r}
                  onPress={() => handleRate(r)}
                  style={({ pressed }) => [
                    styles.ratingBtn,
                    {
                      backgroundColor: info.color + '18',
                      borderColor: info.color + '45',
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.ratingBtnLabel, { color: info.color }]}>
                    {info.labelCN}
                  </Text>
                  <Text style={[styles.ratingInterval, { color: colors.tertiaryLabel }]}>
                    {r === 1 ? '重来' : r === 2 ? '缩短' : r === 3 ? '正常' : '延长'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={[styles.levelHint, { backgroundColor: colors.fill }]}>
            <Ionicons name="information-circle-outline" size={13} color={colors.secondaryLabel} />
            <Text style={[styles.levelHintText, { color: colors.secondaryLabel }]}>
              {isFeynman
                ? '阶段③费曼：评分前确认你能完整向他人解释这个概念'
                : '阶段②回忆：评分基于你是否能主动填出关键词'}
            </Text>
          </View>
        </View>
      )}

      {/* ── Stage promotion/demotion toast ─────────────── */}
      {stageToast && (
        <View style={[
          styles.stageToast,
          { backgroundColor: stageToast.promoted ? colors.green : colors.orange },
        ]}>
          <Ionicons
            name={stageToast.promoted ? 'arrow-up-circle' : 'arrow-down-circle'}
            size={16}
            color="#fff"
          />
          <Text style={styles.stageToastText}>
            {stageToast.promoted
              ? `晋级 → 阶段：${stageToast.stageName} 🎉`
              : `回到上一阶段：${stageToast.stageName}`}
          </Text>
        </View>
      )}

      {/* ── Session mini stats ────────────────────────── */}
      <View style={[styles.miniStats, { borderTopColor: colors.separator }]}>
        <MiniStat label="再来" value={sessionStats.again} color={colors.red} colors={colors} />
        <MiniStat label="困难" value={sessionStats.hard} color={colors.orange} colors={colors} />
        <MiniStat label="良好" value={sessionStats.good} color={colors.blue} colors={colors} />
        <MiniStat label="轻松" value={sessionStats.easy} color={colors.green} colors={colors} />
        <View style={[styles.miniStatDiv, { backgroundColor: colors.separator }]} />
        <MiniStat
          label="用时"
          value={`${Math.round(sessionStats.avgTimePerCardMs / 1000)}s`}
          color={colors.secondaryLabel}
          colors={colors}
        />
      </View>
    </SafeAreaView>
  );
}

// ─── Session Complete Screen ──────────────────────────────────────────────────

const SessionComplete = React.memo(function SessionComplete({
  stats, total, totalSeconds, colors,
}: {
  stats: ReturnType<typeof useMemoryModel>['sessionStats'];
  total: number;
  totalSeconds: number;
  colors: any;
}) {
  const accuracy = total > 0 ? Math.round((stats.correct / total) * 100) : 0;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  const motivationMsg =
    accuracy >= 85 ? '表现出色！记忆稳定性大幅提升' :
    accuracy >= 65 ? '继续保持，每次复习都在加固记忆' :
    '不要气馁，重复是记忆之母';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      <View style={styles.completeContainer}>
        <View style={[styles.completeIcon, { backgroundColor: colors.green + '20' }]}>
          <Ionicons name="trophy" size={52} color={colors.green} />
        </View>

        <Text style={[styles.completeTitle, { color: colors.label }]}>学习完成</Text>
        <Text style={[styles.completeMotivation, { color: colors.secondaryLabel }]}>
          {motivationMsg}
        </Text>

        <View style={[styles.completeStats, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <CompleteStat label="正确率" value={`${accuracy}%`} color={colors.green} colors={colors} large />
          <CompleteStat label="复习卡片" value={String(total)} color={colors.label} colors={colors} />
          <CompleteStat
            label="用时"
            value={`${minutes}:${String(seconds).padStart(2, '0')}`}
            color={colors.label}
            colors={colors}
          />
          <View style={[styles.completeStatsDivider, { backgroundColor: colors.separator }]} />
          <CompleteStat label="再来" value={String(stats.again)} color={colors.red} colors={colors} />
          <CompleteStat label="困难" value={String(stats.hard)} color={colors.orange} colors={colors} />
          <CompleteStat label="良好" value={String(stats.good)} color={colors.blue} colors={colors} />
          <CompleteStat label="轻松" value={String(stats.easy)} color={colors.green} colors={colors} />
        </View>

        <View style={[styles.algoNote, { backgroundColor: colors.fill }]}>
          <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
          <Text style={[styles.algoNoteText, { color: colors.secondaryLabel }]}>
            系统已根据 MemoCore™ 算法更新每张卡片的下次复习时间
          </Text>
        </View>

        <View style={styles.completeActions}>
          <Pressable
            style={({ pressed }) => [
              styles.completeBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.88 : 1 },
            ]}
            onPress={() => router.replace('/(tabs)')}
          >
            <Text style={styles.completeBtnText}>返回首页</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.completeBtnSec,
              { borderColor: colors.separator, opacity: pressed ? 0.75 : 1 },
            ]}
            onPress={() => router.replace('/session')}
          >
            <Text style={[styles.completeBtnSecText, { color: colors.label }]}>再来一轮</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
});

const CompleteStat = React.memo(function CompleteStat({
  label, value, color, colors, large,
}: { label: string; value: string; color: string; colors: any; large?: boolean }) {
  return (
    <View style={styles.completeStatItem}>
      <Text style={[styles.completeStatValue, { color, fontSize: large ? 32 : 22 }]}>{value}</Text>
      <Text style={[styles.completeStatLabel, { color: colors.secondaryLabel }]}>{label}</Text>
    </View>
  );
});

const MiniStat = React.memo(function MiniStat({
  label, value, color, colors,
}: { label: string; value: string | number; color: string; colors: any }) {
  return (
    <View style={styles.miniStatItem}>
      <Text style={[styles.miniStatValue, { color }]}>{value}</Text>
      <Text style={[styles.miniStatLabel, { color: colors.tertiaryLabel }]}>{label}</Text>
    </View>
  );
});

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },

  centerContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 16,
  },
  loadingText: { fontSize: 15 },
  errorTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  errorSub: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retryBtn: { borderRadius: 14, paddingHorizontal: 32, paddingVertical: 12, marginTop: 8 },
  retryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  doneIcon: { width: 90, height: 90, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },

  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  navClose: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
  },
  navCenter: { flex: 1, alignItems: 'center', gap: 2 },
  navDeck: { fontSize: 11, fontWeight: '500' },
  navProgress: { fontSize: 16, fontWeight: '700' },
  accuracyBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 },
  accuracyText: { fontSize: 13, fontWeight: '600' },

  progressTrack: { height: 3 },
  progressFill: { height: 3 },

  cardArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },

  ratingContainer: { paddingHorizontal: 16, paddingBottom: 8, gap: 10 },
  ratingLabel: { fontSize: 13, textAlign: 'center' },
  ratingRow: { flexDirection: 'row', gap: 8 },
  choiceCol: { gap: 8 },
  choiceBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: 12, borderWidth: 1.5,
    paddingHorizontal: 14, paddingVertical: 10,
  },
  choiceLabel: { fontSize: 13, fontWeight: '700', width: 18 },
  choiceText: { flex: 1, fontSize: 14, lineHeight: 19 },
  ratingBtn: {
    flex: 1, borderRadius: 14, borderWidth: 1.5, paddingVertical: 10, alignItems: 'center', gap: 3,
  },
  ratingBtnLabel: { fontSize: 15, fontWeight: '700' },
  ratingInterval: { fontSize: 10 },
  levelHint: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6, padding: 10, borderRadius: 10,
  },
  levelHintText: { flex: 1, fontSize: 12, lineHeight: 17 },

  miniStats: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 0,
  },
  miniStatItem: { flex: 1, alignItems: 'center', gap: 2 },
  miniStatValue: { fontSize: 16, fontWeight: '700' },
  miniStatLabel: { fontSize: 10 },
  miniStatDiv: { width: StyleSheet.hairlineWidth, height: 24, marginHorizontal: 8 },

  completeContainer: {
    flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14,
  },
  completeIcon: {
    width: 90, height: 90, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  completeTitle: { fontSize: 28, fontWeight: '700' },
  completeMotivation: { fontSize: 14, textAlign: 'center' },

  completeStats: {
    width: '100%',
    borderRadius: 18,
    padding: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: 12,
    marginVertical: 8,
  },
  completeStatsDivider: { width: '100%', height: StyleSheet.hairlineWidth },
  completeStatItem: { alignItems: 'center', gap: 4 },
  completeStatValue: { fontWeight: '700' },
  completeStatLabel: { fontSize: 11 },

  algoNote: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 12,
    borderRadius: 12,
  },
  algoNoteText: { flex: 1, fontSize: 12, lineHeight: 17 },

  stageToast: {
    position: 'absolute', bottom: 120, left: 24, right: 24,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10,
  },
  stageToastText: { color: '#fff', fontSize: 14, fontWeight: '600', flex: 1 },

  completeActions: { width: '100%', gap: 10 },
  completeBtn: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  completeBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  completeBtnSec: { borderRadius: 14, paddingVertical: 14, alignItems: 'center', borderWidth: 1 },
  completeBtnSecText: { fontSize: 16, fontWeight: '500' },

  // Multi-select styles
  multiCheckbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  multiSubmitBtn: {
    borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 4,
  },
  multiSubmitText: { fontSize: 15, fontWeight: '600' },

  // Judge (true/false) styles
  judgeRow: { flexDirection: 'row', gap: 12 },
  judgeBtn: {
    flex: 1, borderRadius: 16, borderWidth: 1.5,
    paddingVertical: 20, alignItems: 'center', gap: 8,
  },
  judgeBtnText: { fontSize: 18, fontWeight: '700' },
});
