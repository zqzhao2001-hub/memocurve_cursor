import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
  Dimensions, Animated, Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { useRouter } from 'expo-router';

const { width: SCREEN_W } = Dimensions.get('window');

// ─── Tree Growth Stages ──────────────────────────────────────────────────────
const TREE_STAGES = [
  { emoji: '🌱', name: '种子', minXP: 0 },
  { emoji: '🌿', name: '嫩芽', minXP: 30 },
  { emoji: '🪴', name: '小苗', minXP: 80 },
  { emoji: '🌳', name: '小树', minXP: 150 },
  { emoji: '🎄', name: '大树', minXP: 300 },
  { emoji: '🏵️', name: '开花', minXP: 500 },
];

const TREE_TYPES = [
  { id: 'oak', emoji: '🌳', name: '橡树', color: '#4CAF50' },
  { id: 'cherry', emoji: '🌸', name: '樱花树', color: '#F48FB1' },
  { id: 'pine', emoji: '🌲', name: '松树', color: '#2E7D32' },
  { id: 'maple', emoji: '🍁', name: '枫树', color: '#FF6D00' },
  { id: 'bamboo', emoji: '🎋', name: '竹子', color: '#81C784' },
  { id: 'palm', emoji: '🌴', name: '椰子树', color: '#AED581' },
];

function getTreeStage(xp: number) {
  for (let i = TREE_STAGES.length - 1; i >= 0; i--) {
    if (xp >= TREE_STAGES[i].minXP) return TREE_STAGES[i];
  }
  return TREE_STAGES[0];
}

export default function ProgressScreen() {
  const colors = useThemeColor();
  const router = useRouter();
  const { stats, decks, currentStreak, dueCards } = useStore();
  const [forestVisible, setForestVisible] = useState(false);

  // Derived values
  const todayXP = stats?.weeklyData?.[6]?.cardsReviewed
    ? stats.weeklyData[6].cardsReviewed * 10
    : 0;
  const totalXP = stats ? stats.totalCards * 5 + Math.round(stats.totalStudyTime * 2) : 0;
  const dailyGoal = 50;
  const dailyProgress = Math.min(1, todayXP / dailyGoal);
  const totalDue = decks.reduce((sum, d) => sum + d.dueCount, 0);
  const currentTree = getTreeStage(todayXP);

  // Forest data (simulated from stats)
  const forestTrees = Array.from({ length: Math.min(30, Math.floor(totalXP / 50)) }, (_, i) => ({
    type: TREE_TYPES[i % TREE_TYPES.length],
    stage: TREE_STAGES[Math.min(5, Math.floor(Math.random() * 6))],
  }));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Header ─────────────────────────────────────── */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: colors.secondaryLabel }]}>
              今日学习
            </Text>
            <Text style={[styles.title, { color: colors.label }]}>
              继续加油 💪
            </Text>
          </View>
          <Pressable
            style={[styles.streakBadge, { backgroundColor: currentStreak > 0 ? '#FF9500' + '20' : colors.fill }]}
            onPress={() => {}}
          >
            <Text style={styles.streakIcon}>🔥</Text>
            <Text style={[styles.streakNum, { color: currentStreak > 0 ? '#FF9500' : colors.secondaryLabel }]}>
              {currentStreak}
            </Text>
          </Pressable>
        </View>

        {/* ── Daily Progress Card (Duolingo style) ────────── */}
        <View style={[styles.dailyCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <View style={styles.dailyTop}>
            <View style={styles.dailyXPRow}>
              <Text style={[styles.dailyXPNum, { color: colors.primary }]}>{todayXP}</Text>
              <Text style={[styles.dailyXPUnit, { color: colors.secondaryLabel }]}>/ {dailyGoal} XP</Text>
            </View>
            <Text style={[styles.dailyLabel, { color: colors.secondaryLabel }]}>每日目标</Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.fill }]}>
            <View
              style={[
                styles.progressBar,
                { width: `${dailyProgress * 100}%`, backgroundColor: colors.primary },
              ]}
            />
          </View>
          <View style={styles.dailyStatsRow}>
            <MiniStat icon="🧠" value={`${stats?.totalCards || 0}`} label="总卡片" colors={colors} />
            <MiniStat icon="✅" value={`${stats?.masteredCards || 0}`} label="已掌握" colors={colors} />
            <MiniStat icon="📅" value={`${totalDue}`} label="待复习" colors={colors} />
            <MiniStat icon="⏱️" value={`${Math.round((stats?.totalStudyTime || 0) / 60)}h`} label="累计" colors={colors} />
          </View>
        </View>

        {/* ── Forest Card (种植小森林) ────────────────────── */}
        <Pressable
          style={[styles.forestCard, { backgroundColor: '#E8F5E9' }]}
          onPress={() => setForestVisible(true)}
        >
          <View style={styles.forestLeft}>
            <Text style={styles.forestEmoji}>{currentTree.emoji}</Text>
            <View style={styles.forestGrowth}>
              <View style={[styles.forestGrowthTrack, { backgroundColor: '#C8E6C9' }]}>
                <View
                  style={[
                    styles.forestGrowthBar,
                    {
                      width: `${Math.min(100, (todayXP / (currentTree.minXP || 50)) * 100)}%`,
                      backgroundColor: '#4CAF50',
                    },
                  ]}
                />
              </View>
            </View>
          </View>
          <View style={styles.forestRight}>
            <Text style={[styles.forestTitle, { color: '#2E7D32' }]}>我的小森林</Text>
            <Text style={[styles.forestSub, { color: '#4CAF50' }]}>
              {forestTrees.length} 棵树 · 学习浇灌成长
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#4CAF50" />
        </Pressable>

        {/* ── Quick Actions (Duolingo lesson-style) ────────── */}
        <Text style={[styles.sectionTitle, { color: colors.label }]}>开始学习</Text>

        {totalDue > 0 && (
          <Pressable
            style={[styles.lessonCard, { backgroundColor: '#58CC02', shadowColor: '#58CC02' }]}
            onPress={() => router.push('/session' as any)}
          >
            <View style={styles.lessonLeft}>
              <View style={styles.lessonIconCircle}>
                <Ionicons name="flash" size={28} color="#FFF" />
              </View>
              <View>
                <Text style={styles.lessonTitle}>复习卡片</Text>
                <Text style={styles.lessonSub}>{totalDue} 张待复习</Text>
              </View>
            </View>
            <View style={styles.lessonArrow}>
              <Ionicons name="play" size={20} color="#FFF" />
            </View>
          </Pressable>
        )}

        {decks.slice(0, 3).map((deck) => (
          <Pressable
            key={deck.id}
            style={[styles.deckRow, { backgroundColor: colors.secondaryGroupedBackground }]}
            onPress={() => router.push(`/deck/${deck.id}` as any)}
          >
            <Text style={styles.deckEmoji}>{deck.coverEmoji}</Text>
            <View style={styles.deckMeta}>
              <Text style={[styles.deckTitle, { color: colors.label }]}>{deck.title}</Text>
              <View style={[styles.deckTrack, { backgroundColor: colors.fill }]}>
                <View style={[styles.deckBar, { width: `${deck.mastered}%`, backgroundColor: colors.green }]} />
              </View>
            </View>
            <Text style={[styles.deckPct, { color: deck.mastered >= 70 ? colors.green : colors.orange }]}>
              {deck.mastered}%
            </Text>
          </Pressable>
        ))}

        {/* ── Streak Calendar ─────────────────────────────── */}
        <Text style={[styles.sectionTitle, { color: colors.label }]}>本周打卡</Text>
        <View style={[styles.weekCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
          {['一', '二', '三', '四', '五', '六', '日'].map((day, idx) => {
            const hasData = (stats?.weeklyData?.[idx]?.cardsReviewed ?? 0) > 0;
            return (
              <View key={day} style={styles.weekDay}>
                <View style={[
                  styles.weekDot,
                  {
                    backgroundColor: hasData ? '#58CC02' : colors.fill,
                    borderColor: hasData ? '#58CC02' : colors.separator,
                  }
                ]}>
                  {hasData && <Ionicons name="checkmark" size={14} color="#FFF" />}
                </View>
                <Text style={[styles.weekLabel, { color: colors.secondaryLabel }]}>{day}</Text>
              </View>
            );
          })}
        </View>

        {/* ── Achievements ────────────────────────────────── */}
        <Text style={[styles.sectionTitle, { color: colors.label }]}>成就</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.achieveScroll}>
          <AchieveBadge emoji="🔥" title="连续7天" earned={currentStreak >= 7} colors={colors} />
          <AchieveBadge emoji="💯" title="100张卡" earned={(stats?.totalCards || 0) >= 100} colors={colors} />
          <AchieveBadge emoji="🌳" title="种5棵树" earned={forestTrees.length >= 5} colors={colors} />
          <AchieveBadge emoji="⚡" title="速度之星" earned={(stats?.avgRetention || 0) >= 0.9} colors={colors} />
          <AchieveBadge emoji="📚" title="学霸" earned={(stats?.masteredCards || 0) >= 50} colors={colors} />
        </ScrollView>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* ── Forest Modal ──────────────────────────────────── */}
      <Modal visible={forestVisible} animationType="slide" presentationStyle="pageSheet">
        <ForestView
          trees={forestTrees}
          todayXP={todayXP}
          currentTree={currentTree}
          onClose={() => setForestVisible(false)}
          colors={colors}
        />
      </Modal>
    </SafeAreaView>
  );
}

// ─── Forest Full View ────────────────────────────────────────────────────────

function ForestView({
  trees,
  todayXP,
  currentTree,
  onClose,
  colors,
}: {
  trees: { type: typeof TREE_TYPES[0]; stage: typeof TREE_STAGES[0] }[];
  todayXP: number;
  currentTree: typeof TREE_STAGES[0];
  onClose: () => void;
  colors: ReturnType<typeof useThemeColor>;
}) {
  return (
    <SafeAreaView style={[styles.forestModal, { backgroundColor: '#E8F5E9' }]}>
      {/* Header */}
      <View style={styles.forestHeader}>
        <Pressable onPress={onClose} style={styles.forestClose}>
          <Ionicons name="close" size={28} color="#2E7D32" />
        </Pressable>
        <Text style={styles.forestModalTitle}>🌲 我的小森林</Text>
        <View style={{ width: 28 }} />
      </View>

      {/* Current growth */}
      <View style={styles.forestGrowingCard}>
        <Text style={styles.forestGrowingEmoji}>{currentTree.emoji}</Text>
        <Text style={styles.forestGrowingName}>{currentTree.name}</Text>
        <Text style={styles.forestGrowingXP}>今日 {todayXP} XP</Text>
        <View style={styles.forestGrowingTrack}>
          <View style={[styles.forestGrowingBar, { width: `${Math.min(100, todayXP / 5)}%` }]} />
        </View>
        <Text style={styles.forestGrowingHint}>继续学习让小树长大吧！</Text>
      </View>

      {/* Forest Grid */}
      <Text style={styles.forestGridTitle}>已种植的树 ({trees.length})</Text>
      <ScrollView contentContainerStyle={styles.forestGrid}>
        {trees.map((tree, idx) => (
          <View key={idx} style={styles.forestTreeCell}>
            <Text style={styles.forestTreeEmoji}>{tree.type.emoji}</Text>
            <Text style={styles.forestTreeName}>{tree.type.name}</Text>
          </View>
        ))}
        {trees.length === 0 && (
          <View style={styles.forestEmpty}>
            <Text style={styles.forestEmptyText}>完成今日学习目标</Text>
            <Text style={styles.forestEmptyText}>种下第一棵树 🌱</Text>
          </View>
        )}
      </ScrollView>

      {/* Stats footer */}
      <View style={styles.forestFooter}>
        <View style={styles.forestFooterItem}>
          <Text style={styles.forestFooterNum}>{trees.length}</Text>
          <Text style={styles.forestFooterLabel}>总树木</Text>
        </View>
        <View style={styles.forestFooterItem}>
          <Text style={styles.forestFooterNum}>{new Set(trees.map(t => t.type.id)).size}</Text>
          <Text style={styles.forestFooterLabel}>树种</Text>
        </View>
        <View style={styles.forestFooterItem}>
          <Text style={styles.forestFooterNum}>{todayXP}</Text>
          <Text style={styles.forestFooterLabel}>今日XP</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

// ─── Helper Components ───────────────────────────────────────────────────────

function MiniStat({ icon, value, label, colors }: {
  icon: string; value: string; label: string;
  colors: ReturnType<typeof useThemeColor>;
}) {
  return (
    <View style={styles.miniStat}>
      <Text style={styles.miniStatIcon}>{icon}</Text>
      <Text style={[styles.miniStatValue, { color: colors.label }]}>{value}</Text>
      <Text style={[styles.miniStatLabel, { color: colors.secondaryLabel }]}>{label}</Text>
    </View>
  );
}

function AchieveBadge({ emoji, title, earned, colors }: {
  emoji: string; title: string; earned: boolean;
  colors: ReturnType<typeof useThemeColor>;
}) {
  return (
    <View style={[styles.achieveCard, {
      backgroundColor: earned ? '#FFF8E1' : colors.secondaryGroupedBackground,
      opacity: earned ? 1 : 0.5,
    }]}>
      <Text style={styles.achieveEmoji}>{emoji}</Text>
      <Text style={[styles.achieveTitle, { color: earned ? '#F57C00' : colors.secondaryLabel }]}>
        {title}
      </Text>
      {earned && <Ionicons name="checkmark-circle" size={16} color="#4CAF50" />}
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16 },

  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  greeting: { fontSize: 14, marginBottom: 2 },
  title: { fontSize: 26, fontWeight: '800' },
  streakBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, gap: 4 },
  streakIcon: { fontSize: 18 },
  streakNum: { fontSize: 18, fontWeight: '800' },

  dailyCard: { borderRadius: 20, padding: 20, marginBottom: 16 },
  dailyTop: { marginBottom: 12 },
  dailyXPRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  dailyXPNum: { fontSize: 32, fontWeight: '800' },
  dailyXPUnit: { fontSize: 16 },
  dailyLabel: { fontSize: 13, marginTop: 2 },
  progressTrack: { height: 12, borderRadius: 6, overflow: 'hidden', marginBottom: 16 },
  progressBar: { height: 12, borderRadius: 6 },
  dailyStatsRow: { flexDirection: 'row', justifyContent: 'space-between' },

  miniStat: { alignItems: 'center', gap: 2 },
  miniStatIcon: { fontSize: 18 },
  miniStatValue: { fontSize: 16, fontWeight: '700' },
  miniStatLabel: { fontSize: 11 },

  forestCard: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 16,
    padding: 16, marginBottom: 20, gap: 12,
  },
  forestLeft: { alignItems: 'center', gap: 6 },
  forestEmoji: { fontSize: 36 },
  forestGrowth: { width: 50 },
  forestGrowthTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  forestGrowthBar: { height: 4, borderRadius: 2 },
  forestRight: { flex: 1 },
  forestTitle: { fontSize: 16, fontWeight: '700' },
  forestSub: { fontSize: 13, marginTop: 2 },

  sectionTitle: { fontSize: 20, fontWeight: '700', marginBottom: 12, marginTop: 8 },

  lessonCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 16, padding: 16, marginBottom: 12,
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 6,
  },
  lessonLeft: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  lessonIconCircle: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center',
  },
  lessonTitle: { fontSize: 17, fontWeight: '700', color: '#FFF' },
  lessonSub: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  lessonArrow: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center',
  },

  deckRow: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 14,
    padding: 14, marginBottom: 8, gap: 12,
  },
  deckEmoji: { fontSize: 28 },
  deckMeta: { flex: 1, gap: 6 },
  deckTitle: { fontSize: 15, fontWeight: '600' },
  deckTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  deckBar: { height: 6, borderRadius: 3 },
  deckPct: { fontSize: 16, fontWeight: '700' },

  weekCard: {
    flexDirection: 'row', borderRadius: 16, padding: 16,
    justifyContent: 'space-between', marginBottom: 20,
  },
  weekDay: { alignItems: 'center', gap: 6 },
  weekDot: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2,
  },
  weekLabel: { fontSize: 12 },

  achieveScroll: { marginBottom: 20 },
  achieveCard: {
    alignItems: 'center', borderRadius: 14, padding: 14,
    marginRight: 10, width: 90, gap: 4,
  },
  achieveEmoji: { fontSize: 28 },
  achieveTitle: { fontSize: 11, fontWeight: '600', textAlign: 'center' },

  // Forest Modal
  forestModal: { flex: 1 },
  forestHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
  },
  forestClose: { padding: 4 },
  forestModalTitle: { fontSize: 20, fontWeight: '700', color: '#2E7D32' },

  forestGrowingCard: {
    alignItems: 'center', backgroundColor: '#FFF', marginHorizontal: 16,
    borderRadius: 20, padding: 24, marginBottom: 20,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 8,
  },
  forestGrowingEmoji: { fontSize: 64, marginBottom: 8 },
  forestGrowingName: { fontSize: 18, fontWeight: '700', color: '#2E7D32', marginBottom: 4 },
  forestGrowingXP: { fontSize: 14, color: '#4CAF50', marginBottom: 12 },
  forestGrowingTrack: { width: '80%', height: 8, borderRadius: 4, backgroundColor: '#C8E6C9', overflow: 'hidden' },
  forestGrowingBar: { height: 8, borderRadius: 4, backgroundColor: '#4CAF50' },
  forestGrowingHint: { fontSize: 13, color: '#66BB6A', marginTop: 12 },

  forestGridTitle: { fontSize: 16, fontWeight: '600', color: '#2E7D32', marginLeft: 20, marginBottom: 12 },
  forestGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, gap: 12 },
  forestTreeCell: {
    width: (SCREEN_W - 32 - 48) / 5, alignItems: 'center',
    backgroundColor: '#FFF', borderRadius: 12, paddingVertical: 10, gap: 4,
  },
  forestTreeEmoji: { fontSize: 28 },
  forestTreeName: { fontSize: 10, color: '#4CAF50' },

  forestEmpty: { alignItems: 'center', paddingVertical: 40, width: '100%' },
  forestEmptyText: { fontSize: 16, color: '#66BB6A', marginBottom: 4 },

  forestFooter: {
    flexDirection: 'row', justifyContent: 'space-around',
    backgroundColor: '#FFF', marginHorizontal: 16, borderRadius: 16,
    padding: 16, position: 'absolute', bottom: 40, left: 0, right: 0,
    shadowColor: '#000', shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.08, shadowRadius: 8,
  },
  forestFooterItem: { alignItems: 'center' },
  forestFooterNum: { fontSize: 22, fontWeight: '800', color: '#2E7D32' },
  forestFooterLabel: { fontSize: 12, color: '#66BB6A', marginTop: 2 },
});
