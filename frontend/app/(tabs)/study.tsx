import React, { useState, useMemo } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { LevelBadge } from '../../components/ui/LevelBadge';
import { LEVEL_CONFIGS } from '../../constants/MemoryModel';
import { DifficultyLevel } from '../../types';

export default function StudyScreen() {
  const colors = useThemeColor();
  const { decks, preferredLevel, setPreferredLevel } = useStore();

  // ── Deck multi-select state ──────────────────────────────────────────────
  // null set = "全选"，有内容 = 指定牌组
  const allDeckIds = useMemo(() => decks.map((d) => d.id), [decks]);
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null); // null = all

  const isAllSelected = selectedIds === null;
  const effectiveIds = isAllSelected ? allDeckIds : [...(selectedIds ?? new Set())];
  const selectedDueCount = useMemo(() => {
    if (isAllSelected) return decks.reduce((s, d) => s + d.dueCount, 0);
    return decks
      .filter((d) => selectedIds?.has(d.id))
      .reduce((s, d) => s + d.dueCount, 0);
  }, [decks, selectedIds, isAllSelected]);

  function toggleAll() {
    setSelectedIds(isAllSelected ? new Set() : null);
  }

  function toggleDeck(id: string) {
    if (isAllSelected) {
      // 从全选变为只选其他的
      const next = new Set(allDeckIds);
      next.delete(id);
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        // 如果全都选上了，切回 null（全选）
        if (next.size === allDeckIds.length) {
          setSelectedIds(null);
          return;
        }
      }
      setSelectedIds(next);
    }
  }

  function isDeckSelected(id: string) {
    return isAllSelected || (selectedIds?.has(id) ?? false);
  }

  function startSession(mode: string = 'srs') {
    if (effectiveIds.length === 0) return;
    const params: Record<string, string> = {
      mode,
      level: preferredLevel,
    };
    if (!isAllSelected) {
      params.deckIds = effectiveIds.join(',');
    }
    router.push({ pathname: '/session', params });
  }

  const levelConfig = LEVEL_CONFIGS[preferredLevel];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: colors.label }]}>学习中心</Text>

        {/* ── Quick Start ────────────────────────────────────────────────── */}
        <Pressable
          onPress={() => startSession('srs')}
          disabled={selectedDueCount === 0 || effectiveIds.length === 0}
          style={({ pressed }) => [
            styles.quickStart,
            {
              backgroundColor: effectiveIds.length === 0 ? colors.fill : colors.primary,
              opacity: pressed ? 0.92 : 1,
            },
          ]}
        >
          <View style={styles.quickStartLeft}>
            <Text style={styles.quickStartLabel}>
              {isAllSelected ? '全部知识库 · 交错练习' : `已选 ${effectiveIds.length} 个知识库`}
            </Text>
            <Text style={styles.quickStartCount}>
              {selectedDueCount > 0 ? `${selectedDueCount} 张卡片待复习` : '今日任务已完成 ✓'}
            </Text>
            <View style={styles.quickStartMeta}>
              <Ionicons name="layers-outline" size={12} color="rgba(255,255,255,0.75)" />
              <Text style={styles.quickStartMetaText}>
                交错模式 · {levelConfig.interleavingTopics} 个主题
              </Text>
            </View>
          </View>
          <View style={styles.quickStartIcon}>
            <Ionicons
              name={selectedDueCount > 0 ? 'play-circle' : 'checkmark-circle'}
              size={52}
              color="rgba(255,255,255,0.9)"
            />
          </View>
        </Pressable>

        {/* ── Deck Multi-select ──────────────────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.label }]}>选择知识库</Text>
            <Pressable
              onPress={toggleAll}
              style={[
                styles.selectAllBtn,
                {
                  backgroundColor: isAllSelected ? colors.primary + '18' : colors.fill,
                  borderColor: isAllSelected ? colors.primary + '50' : colors.separator,
                },
              ]}
            >
              <Ionicons
                name={isAllSelected ? 'checkmark-circle' : 'ellipse-outline'}
                size={15}
                color={isAllSelected ? colors.primary : colors.secondaryLabel}
              />
              <Text style={[styles.selectAllText, { color: isAllSelected ? colors.primary : colors.secondaryLabel }]}>
                全选
              </Text>
            </Pressable>
          </View>

          <View style={[styles.deckList, { backgroundColor: colors.secondaryGroupedBackground }]}>
            {decks.length === 0 ? (
              <View style={styles.emptyDecks}>
                <Text style={[styles.emptyText, { color: colors.secondaryLabel }]}>
                  还没有知识库，去上传内容创建吧
                </Text>
                <Pressable
                  onPress={() => router.push('/upload')}
                  style={[styles.uploadBtn, { backgroundColor: colors.primary }]}
                >
                  <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
                  <Text style={styles.uploadBtnText}>上传文件</Text>
                </Pressable>
              </View>
            ) : (
              decks.map((deck, idx) => {
                const selected = isDeckSelected(deck.id);
                const deckColor = deck.color ?? colors.primary;
                return (
                  <React.Fragment key={deck.id}>
                    <Pressable
                      onPress={() => toggleDeck(deck.id)}
                      style={({ pressed }) => [
                        styles.deckRow,
                        selected && { backgroundColor: deckColor + '08' },
                        { opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      {/* Checkbox */}
                      <View style={[
                        styles.checkbox,
                        {
                          borderColor: selected ? deckColor : colors.separator,
                          backgroundColor: selected ? deckColor : 'transparent',
                        },
                      ]}>
                        {selected && (
                          <Ionicons name="checkmark" size={12} color="#fff" />
                        )}
                      </View>

                      {/* Emoji */}
                      <Text style={styles.deckEmoji}>{deck.coverEmoji}</Text>

                      {/* Info */}
                      <View style={styles.deckMeta}>
                        <Text style={[styles.deckTitle, { color: colors.label }]} numberOfLines={1}>
                          {deck.title}
                        </Text>
                        <View style={styles.deckSubRow}>
                          <LevelBadge level={deck.level} size="sm" />
                          <Text style={[styles.deckCardCount, { color: colors.tertiaryLabel }]}>
                            {deck.cardCount} 张
                          </Text>
                        </View>
                      </View>

                      {/* Due badge */}
                      <View style={[
                        styles.dueBadge,
                        { backgroundColor: deck.dueCount > 0 ? colors.red + '15' : colors.green + '15' },
                      ]}>
                        <Text style={[
                          styles.dueBadgeText,
                          { color: deck.dueCount > 0 ? colors.red : colors.green },
                        ]}>
                          {deck.dueCount > 0 ? `${deck.dueCount} 待复习` : '已完成'}
                        </Text>
                      </View>
                    </Pressable>
                    {idx < decks.length - 1 && (
                      <View style={[styles.rowDivider, { backgroundColor: colors.separator }]} />
                    )}
                  </React.Fragment>
                );
              })
            )}
          </View>

          {/* Selected summary */}
          {!isAllSelected && (
            <Text style={[styles.selectionHint, { color: colors.secondaryLabel }]}>
              已选 {effectiveIds.length}/{allDeckIds.length} 个知识库 · 交错练习
            </Text>
          )}
        </View>

        {/* ── Difficulty Level ──────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.label }]}>当前学习等级</Text>
          <View style={[styles.levelCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
            {(['simple', 'medium', 'advanced'] as DifficultyLevel[]).map((level) => {
              const cfg = LEVEL_CONFIGS[level];
              const isActive = preferredLevel === level;
              const levelColor = colors[level];
              return (
                <Pressable
                  key={level}
                  onPress={() => setPreferredLevel(level)}
                  style={[
                    styles.levelOption,
                    isActive
                      ? { backgroundColor: levelColor + '15', borderColor: levelColor + '50' }
                      : { borderColor: 'transparent' },
                  ]}
                >
                  <View style={styles.levelOptionHeader}>
                    <LevelBadge level={level} size="sm" />
                    {isActive && <Ionicons name="checkmark-circle" size={16} color={levelColor} />}
                  </View>
                  <Text style={[styles.levelFormat, { color: colors.label }]}>
                    {cfg.reviewFormat === 'recognition' ? '选择 / 判断题' :
                     cfg.reviewFormat === 'cloze' ? '完形填空' : '费曼技巧'}
                  </Text>
                  <Text style={[styles.levelInterval, { color: colors.secondaryLabel }]}>
                    {cfg.baseIntervals.slice(0, 3).join(' → ')}... 天
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* ── Study Modes ───────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.label }]}>学习模式</Text>
          {STUDY_MODES.map((mode) => (
            <Pressable
              key={mode.id}
              onPress={() => startSession(mode.id)}
              disabled={effectiveIds.length === 0}
              style={({ pressed }) => [
                styles.modeCard,
                { backgroundColor: colors.secondaryGroupedBackground, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <View style={[styles.modeIcon, { backgroundColor: mode.color + '18' }]}>
                <Ionicons name={mode.icon as any} size={24} color={mode.color} />
              </View>
              <View style={styles.modeInfo}>
                <Text style={[styles.modeTitle, { color: colors.label }]}>{mode.title}</Text>
                <Text style={[styles.modeDesc, { color: colors.secondaryLabel }]}>{mode.desc}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.tertiaryLabel} />
            </Pressable>
          ))}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Floating action buttons */}
      <View style={styles.fabGroup}>
        <Pressable
          onPress={() => router.push('/knowledge')}
          style={({ pressed }) => [
            styles.fabSecondary,
            { backgroundColor: colors.blue, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="layers-outline" size={20} color="#fff" />
        </Pressable>
        <Pressable
          onPress={() => router.push('/upload')}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="add" size={28} color="#fff" />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const STUDY_MODES = [
  { id: 'srs', title: '间隔重复（SRS）', desc: '系统自动调度最佳复习时机', icon: 'repeat-outline', color: '#007AFF' },
  { id: 'cram', title: '强化突击', desc: '短时内高频复习，考前冲刺', icon: 'timer-outline', color: '#FF9500' },
  { id: 'new', title: '学习新内容', desc: '首次接触新卡片，开始记忆', icon: 'sparkles-outline', color: '#AF52DE' },
  { id: 'review', title: '复习高错误率', desc: '专攻掌握度较低的卡片', icon: 'warning-outline', color: '#FF3B30' },
];

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16 },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 16 },

  quickStart: {
    borderRadius: 20, padding: 20, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', marginBottom: 24,
  },
  quickStartLeft: { flex: 1, gap: 4 },
  quickStartLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  quickStartCount: { color: '#fff', fontSize: 22, fontWeight: '700' },
  quickStartMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  quickStartMetaText: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  quickStartIcon: {},

  section: { marginBottom: 24 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { fontSize: 20, fontWeight: '700' },
  selectAllBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 100, borderWidth: 1,
  },
  selectAllText: { fontSize: 13, fontWeight: '600' },

  deckList: { borderRadius: 16, overflow: 'hidden' },
  deckRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  checkbox: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  deckEmoji: { fontSize: 22 },
  deckMeta: { flex: 1, gap: 4 },
  deckTitle: { fontSize: 15, fontWeight: '500' },
  deckSubRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deckCardCount: { fontSize: 12 },
  dueBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  dueBadgeText: { fontSize: 12, fontWeight: '600' },
  rowDivider: { height: StyleSheet.hairlineWidth, marginLeft: 46 },
  selectionHint: { fontSize: 12, marginTop: 8, textAlign: 'center' },
  emptyDecks: { padding: 24, alignItems: 'center', gap: 12 },
  emptyText: { fontSize: 14, textAlign: 'center' },
  uploadBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10,
  },
  uploadBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },

  fabGroup: {
    position: 'absolute', right: 20, bottom: 100,
    alignItems: 'center', gap: 12,
  },
  fabSecondary: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2, shadowRadius: 4, elevation: 4,
  },
  fab: {
    width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25, shadowRadius: 8, elevation: 8,
  },

  levelCard: { borderRadius: 16, padding: 12, flexDirection: 'row', gap: 8 },
  levelOption: { flex: 1, borderRadius: 12, borderWidth: 1.5, padding: 10, gap: 5 },
  levelOptionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  levelFormat: { fontSize: 12, fontWeight: '500' },
  levelInterval: { fontSize: 11 },

  modeCard: { borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  modeIcon: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modeInfo: { flex: 1, gap: 3 },
  modeTitle: { fontSize: 16, fontWeight: '600' },
  modeDesc: { fontSize: 13 },
});
