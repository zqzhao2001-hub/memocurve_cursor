import React, { useState } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView, ActivityIndicator, Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { ProgressRing } from '../../components/ProgressRing';
import { CardStage, STAGE_META } from '../../types';
import * as Haptics from 'expo-haptics';
import { deckApi, deckOutToDeck } from '../../services/api';

const safeHaptic = () => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

const STAGE_CONFIGS_FE: Record<CardStage, { promotionReps: number | null; promotionStab: number | null }> = {
  1: { promotionReps: 3,    promotionStab: 7 },
  2: { promotionReps: 4,    promotionStab: 21 },
  3: { promotionReps: null, promotionStab: null },
};

export default function DeckDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useThemeColor();
  const { decks, updateDeck } = useStore();
  const deck = decks.find((d) => d.id === id) ?? decks[0];

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const enabledStages: CardStage[] = (deck?.enabledStages ?? [1, 2]) as CardStage[];

  if (!deck) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.center}>
          <Text style={[{ color: colors.secondaryLabel }]}>找不到该知识库</Text>
        </View>
      </SafeAreaView>
    );
  }

  const totalDue = deck.dueCount;
  const stageStats = deck.stageStats ?? {};

  async function toggleStage(s: CardStage) {
    safeHaptic();
    const current = new Set(enabledStages);
    const wasEnabled = current.has(s);
    if (wasEnabled) {
      if (current.size <= 1) return;  // must keep at least one
      current.delete(s);
    } else {
      current.add(s);
    }
    const nextStages = [...current].sort() as CardStage[];
    setSaving(true);
    try {
      const updated = await deckApi.updateStages(deck.id, nextStages);
      const newDeck = deckOutToDeck(updated);
      updateDeck(newDeck);

      // Calculate how many cards were affected by the migration
      const prevStats = deck.stageStats;
      const affected = wasEnabled
        ? (prevStats[s]?.cardCount ?? 0)
        : 0;  // adding a stage never migrates cards

      if (wasEnabled && affected > 0) {
        const targetStage = Math.max(...nextStages) as CardStage;
        setToast(`${affected} 张卡片已迁移至阶段${targetStage}（${STAGE_META[targetStage].name}）`);
        setTimeout(() => setToast(null), 3000);
      } else if (!wasEnabled) {
        setToast(`已开启阶段${s}·${STAGE_META[s].name}，卡片自动晋级后进入`);
        setTimeout(() => setToast(null), 2500);
      }
    } catch (e: any) {
      const msg = e?.message ?? '保存失败';
      if (Platform.OS === 'web') window.alert(msg);
      else { const { Alert } = require('react-native'); Alert.alert('保存失败', msg); }
    } finally {
      setSaving(false);
    }
  }

  function startStudy() {
    safeHaptic();
    router.push({
      pathname: '/session',
      params: { deckId: deck.id, mode: 'srs' },
    });
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* Nav */}
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={[styles.navBtn, { backgroundColor: colors.fill }]}>
          <Ionicons name="chevron-back" size={18} color={colors.primary} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={() => router.push({ pathname: '/card/new', params: { deckId: id } })}
          style={[styles.navBtn, { backgroundColor: colors.fill }]}
        >
          <Ionicons name="add" size={20} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* ── Deck Header ──────────────────────────────── */}
        <View style={styles.deckHeader}>
          <View style={[styles.deckEmoji, { backgroundColor: deck.color + '18' }]}>
            <Text style={styles.deckEmojiText}>{deck.coverEmoji}</Text>
          </View>
          <View style={styles.deckInfo}>
            <Text style={[styles.deckTitle, { color: colors.label }]}>{deck.title}</Text>
            <Text style={[styles.deckDesc, { color: colors.secondaryLabel }]} numberOfLines={2}>
              {deck.description}
            </Text>
          </View>
        </View>

        {/* ── Start Button ──────────────────────────────── */}
        <Pressable
          onPress={startStudy}
          style={({ pressed }) => [
            styles.startBtn,
            { backgroundColor: colors.primary, opacity: pressed ? 0.88 : 1 },
          ]}
        >
          <Text style={styles.startBtnEmoji}>▶</Text>
          <Text style={styles.startBtnText}>
            {totalDue > 0
              ? `开始复习（${totalDue} 张待复习）`
              : '今日已完成，提前复习'}
          </Text>
          <Ionicons name="play-circle" size={22} color="rgba(255,255,255,0.85)" />
        </Pressable>

        {/* ── Stage Config ──────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.label }]}>学习阶段</Text>
            {saving && <ActivityIndicator size="small" color={colors.primary} />}
          </View>
          <View style={[styles.stageGrid, { backgroundColor: colors.secondaryGroupedBackground }]}>
            {([1, 2, 3] as CardStage[]).map((s, idx) => {
              const meta = STAGE_META[s];
              const stat = stageStats[s] ?? { cardCount: 0, dueCount: 0, mastered: 0 };
              const enabled = enabledStages.includes(s);
              const cfg = STAGE_CONFIGS_FE[s];
              return (
                <React.Fragment key={s}>
                  <Pressable
                    onPress={() => toggleStage(s)}
                    style={[
                      styles.stageRow,
                      enabled && { backgroundColor: meta.color + '0C' },
                    ]}
                  >
                    <View style={[styles.stageCheckbox, {
                      borderColor: enabled ? meta.color : colors.separator,
                      backgroundColor: enabled ? meta.color : 'transparent',
                    }]}>
                      {enabled && <Ionicons name="checkmark" size={12} color="#fff" />}
                    </View>
                    <Text style={[styles.stageEmoji]}>{meta.emoji}</Text>
                    <View style={styles.stageMeta}>
                      <View style={styles.stageNameRow}>
                        <Text style={[styles.stageName, { color: enabled ? meta.color : colors.label }]}>
                          阶段{s}：{meta.name}
                        </Text>
                        <Text style={[styles.stageFormat, { color: colors.tertiaryLabel }]}>
                          {meta.format}
                        </Text>
                      </View>
                      {cfg.promotionReps && (
                        <Text style={[styles.stageHint, { color: colors.secondaryLabel }]}>
                          晋级条件：连续{cfg.promotionReps}次 Good · stability ≥ {cfg.promotionStab}天
                        </Text>
                      )}
                      {!cfg.promotionReps && (
                        <Text style={[styles.stageHint, { color: colors.secondaryLabel }]}>
                          最终阶段，无上限持续维护
                        </Text>
                      )}
                    </View>
                    <View style={styles.stageStatBadge}>
                      <Text style={[styles.stageStatNum, { color: stat.dueCount > 0 ? colors.red : colors.green }]}>
                        {stat.dueCount > 0 ? `${stat.dueCount}` : '✓'}
                      </Text>
                      <Text style={[styles.stageStatLabel, { color: colors.tertiaryLabel }]}>
                        {stat.cardCount}张
                      </Text>
                    </View>
                  </Pressable>
                  {idx < 2 && <View style={[styles.rowDiv, { backgroundColor: colors.separator }]} />}
                </React.Fragment>
              );
            })}
          </View>
          <View style={[styles.stageNote, { backgroundColor: colors.fill }]}>
            <Ionicons name="git-branch-outline" size={13} color={colors.secondaryLabel} />
            <Text style={[styles.stageNoteText, { color: colors.secondaryLabel }]}>
              卡片自动从阶段①识别晋级到②回忆、③生成，进度不会丢失
            </Text>
          </View>
        </View>

        {/* ── Stage Stats Overview ──────────────────────── */}
        <View style={[styles.statsRow, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <StatCell value={String(deck.cardCount)} label="总卡片" colors={colors} />
          <View style={[styles.statDiv, { backgroundColor: colors.separator }]} />
          <StatCell value={String(totalDue)} label="待复习"
            valueColor={totalDue > 0 ? colors.red : colors.green} colors={colors} />
          <View style={[styles.statDiv, { backgroundColor: colors.separator }]} />
          <StatCell
            value={String(enabledStages.reduce((a, s) => a + (stageStats[s]?.cardCount ?? 0) - (stageStats[s]?.dueCount ?? 0), 0))}
            label="已掌握" valueColor={colors.green} colors={colors}
          />
          <View style={[styles.statDiv, { backgroundColor: colors.separator }]} />
          <View style={styles.statCellCenter}>
            <ProgressRing
              size={44} strokeWidth={4}
              progress={deck.mastered / 100}
              color={colors.primary}
              trackColor={colors.primary + '20'}
            >
              <Text style={[styles.ringText, { color: colors.primary }]}>
                {deck.mastered}%
              </Text>
            </ProgressRing>
            <Text style={[styles.statLabel, { color: colors.secondaryLabel }]}>掌握率</Text>
          </View>
        </View>

        {/* ── Add Card ──────────────────────────────────── */}
        <Pressable
          onPress={() => router.push({ pathname: '/card/new', params: { deckId: id } })}
          style={({ pressed }) => [
            styles.addCardBtn,
            { borderColor: colors.primary + '60', opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={[styles.addCardText, { color: colors.primary }]}>手动添加卡片</Text>
        </Pressable>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* ── Migration toast ────────────────────────────── */}
      {toast && (
        <View style={[styles.toast, { backgroundColor: colors.primary }]}>
          <Ionicons name="swap-horizontal" size={15} color="#fff" />
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

function StatCell({ value, label, valueColor, colors }: { value: string; label: string; valueColor?: string; colors: any }) {
  return (
    <View style={styles.statCell}>
      <Text style={[styles.statValue, { color: valueColor ?? colors.label }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.secondaryLabel }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  nav: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  navBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },

  deckHeader: { flexDirection: 'row', gap: 14, marginBottom: 20, alignItems: 'flex-start' },
  deckEmoji: { width: 60, height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  deckEmojiText: { fontSize: 32 },
  deckInfo: { flex: 1, gap: 4 },
  deckTitle: { fontSize: 22, fontWeight: '700' },
  deckDesc: { fontSize: 14, lineHeight: 20 },

  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },

  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },

  stageGrid: { borderRadius: 16, overflow: 'hidden' },
  stageRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  stageCheckbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  stageEmoji: { fontSize: 20, width: 28, textAlign: 'center' },
  stageMeta: { flex: 1, gap: 3 },
  stageNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  stageName: { fontSize: 14, fontWeight: '600' },
  stageFormat: { fontSize: 11 },
  stageHint: { fontSize: 11, lineHeight: 16 },
  stageStatBadge: { alignItems: 'center', gap: 1 },
  stageStatNum: { fontSize: 15, fontWeight: '700' },
  stageStatLabel: { fontSize: 10 },
  stageNote: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    padding: 10, borderRadius: 10, marginTop: 8,
  },
  stageNoteText: { flex: 1, fontSize: 12, lineHeight: 17 },

  statsRow: {
    flexDirection: 'row', borderRadius: 16, paddingVertical: 14,
    paddingHorizontal: 8, marginBottom: 14, alignItems: 'center',
  },
  statCell: { flex: 1, alignItems: 'center', gap: 3 },
  statCellCenter: { flex: 1, alignItems: 'center', gap: 4 },
  statValue: { fontSize: 20, fontWeight: '700' },
  statLabel: { fontSize: 11 },
  statDiv: { width: StyleSheet.hairlineWidth, height: 32 },
  ringText: { fontSize: 10, fontWeight: '700' },

  startBtn: {
    borderRadius: 16, paddingVertical: 15,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, marginBottom: 16,
  },
  startBtnEmoji: { fontSize: 18 },
  startBtnText: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },

  levelInfo: {
    flexDirection: 'row', gap: 8, padding: 12,
    borderRadius: 12, borderWidth: 1, marginBottom: 20, alignItems: 'flex-start',
  },
  levelInfoText: { flex: 1, gap: 3 },
  levelInfoTitle: { fontSize: 13, fontWeight: '600' },
  levelInfoDesc: { fontSize: 12, lineHeight: 18 },

  overviewCard: { borderRadius: 14, overflow: 'hidden' },
  overviewRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  overviewEmoji: { fontSize: 22, width: 32, textAlign: 'center' },
  overviewMeta: { flex: 1, gap: 6 },
  overviewLabel: { fontSize: 14, fontWeight: '500' },
  overviewBarRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  overviewBarTrack: { flex: 1, height: 5, borderRadius: 3, overflow: 'hidden' },
  overviewBarFill: { height: 5, borderRadius: 3 },
  overviewPct: { fontSize: 12, fontWeight: '600', minWidth: 32, textAlign: 'right' },
  overviewDue: { fontSize: 12, fontWeight: '600' },
  rowDiv: { height: StyleSheet.hairlineWidth, marginLeft: 56 },

  toast: {
    position: 'absolute', bottom: 32, left: 20, right: 20,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  toastText: { color: '#fff', fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 },

  addCardBtn: {
    borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed',
    paddingVertical: 14, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  addCardText: { fontSize: 15, fontWeight: '500' },
});
