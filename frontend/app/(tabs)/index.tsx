import React, { useMemo, useEffect } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet,
  SafeAreaView, RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { DeckCard } from '../../components/DeckCard';
import { ProgressRing } from '../../components/ProgressRing';

export default function HomeScreen() {
  const colors = useThemeColor();
  const { decks, stats, currentStreak, isLoading, loadData } = useStore();

  useEffect(() => { loadData(); }, []);

  const totalDue = useMemo(
    () => decks.reduce((sum, d) => sum + d.dueCount, 0),
    [decks],
  );

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return '早上好';
    if (h < 18) return '下午好';
    return '晚上好';
  }, []);

  const todayReviewed = stats?.weeklyData?.[stats.weeklyData.length - 1]?.cardsReviewed ?? 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={loadData} tintColor={colors.primary} />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: colors.secondaryLabel }]}>{greeting}</Text>
            <Text style={[styles.name, { color: colors.label }]}>你的记忆中心</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => router.push('/stats')}
              style={[styles.headerBtn, { backgroundColor: colors.fill }]}
            >
              <Ionicons name="stats-chart-outline" size={18} color={colors.secondaryLabel} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/upload')}
              style={[styles.headerBtn, { backgroundColor: colors.primary }]}
            >
              <Ionicons name="add" size={22} color="#fff" />
            </Pressable>
          </View>
        </View>

        {/* Today banner */}
        <Pressable
          onPress={() => router.push('/session')}
          style={({ pressed }) => [
            styles.todayBanner,
            { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 },
          ]}
        >
          <View style={styles.todayLeft}>
            <Text style={styles.todayTitle}>今日待复习</Text>
            <Text style={styles.todayCount}>{totalDue} 张卡片</Text>
            <View style={styles.todayMeta}>
              <Ionicons name="time-outline" size={13} color="rgba(255,255,255,0.8)" />
              <Text style={styles.todayMetaText}>预计 {Math.max(5, totalDue * 2)} 分钟</Text>
            </View>
          </View>
          <View style={styles.todayRight}>
            <ProgressRing
              progress={totalDue > 0 ? todayReviewed / (todayReviewed + totalDue) : 1}
              size={56}
              strokeWidth={5}
              color="rgba(255,255,255,0.9)"
              trackColor="rgba(255,255,255,0.25)"
            />
          </View>
        </Pressable>

        {/* Stats row */}
        <View style={[styles.statsRow, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <StatItem value={todayReviewed} label="今日复习" icon="checkmark-circle" color="#34C759" />
          <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />
          <StatItem value={currentStreak} label="连续天数" icon="flame" color="#FF9500" />
          <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />
          <StatItem value={decks.length} label="学习本" icon="library" color={colors.primary} />
        </View>

        {/* Due badge + knowledge entry */}
        {totalDue > 0 && (
          <View style={styles.quickActions}>
            <Pressable onPress={() => router.push('/session')} style={[styles.quickBtn, { backgroundColor: '#FFF3E0' }]}>
              <Ionicons name="alarm-outline" size={18} color="#F5A623" />
              <Text style={[styles.quickBtnText, { color: '#F5A623' }]}>待复习 {totalDue}</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/knowledge')} style={[styles.quickBtn, { backgroundColor: '#EDE7F6' }]}>
              <Ionicons name="layers-outline" size={18} color="#6B5CE7" />
              <Text style={[styles.quickBtnText, { color: '#6B5CE7' }]}>智能分块</Text>
            </Pressable>
          </View>
        )}

        {/* Recent documents */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.label }]}>最近学习</Text>
          <Pressable onPress={() => router.push('/(tabs)/library')}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>查看全部</Text>
          </Pressable>
        </View>

        {decks.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={[styles.emptyIcon, { backgroundColor: colors.fill }]}>
              <Ionicons name="library-outline" size={40} color={colors.secondaryLabel} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.label }]}>暂无学习本</Text>
            <Text style={[styles.emptyDesc, { color: colors.secondaryLabel }]}>
              上传 PDF、Word 或图片，自动生成记忆卡片
            </Text>
            <Pressable
              onPress={() => router.push('/upload')}
              style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.emptyBtnText}>立即上传</Text>
            </Pressable>
          </View>
        ) : (
          decks.slice(0, 5).map((deck) => (
            <DeckCard
              key={deck.id}
              deck={deck}
              onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
            />
          ))
        )}

        {/* Guide card */}
        {decks.length > 0 && (
          <Pressable
            onPress={() => router.push('/knowledge')}
            style={[styles.guideCard, { backgroundColor: colors.secondaryGroupedBackground, borderColor: colors.separator }]}
          >
            <Ionicons name="sparkles" size={24} color="#6B5CE7" />
            <View style={styles.guideTextWrap}>
              <Text style={[styles.guideTitle, { color: colors.label }]}>开启背书之旅</Text>
              <Text style={[styles.guideSub, { color: colors.secondaryLabel }]}>试试智能分块、挖空背诵、AI出题</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.tertiaryLabel} />
          </Pressable>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function StatItem({ value, label, icon, color }: { value: number; label: string; icon: string; color: string }) {
  return (
    <View style={styles.statItem}>
      <Ionicons name={icon as any} size={18} color={color} />
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8 },

  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  greeting: { fontSize: 14, marginBottom: 2 },
  name: { fontSize: 24, fontWeight: '700' },
  headerActions: { flexDirection: 'row', gap: 8 },
  headerBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },

  todayBanner: { borderRadius: 16, padding: 20, flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  todayLeft: { flex: 1 },
  todayTitle: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  todayCount: { color: '#fff', fontSize: 26, fontWeight: '700', marginVertical: 4 },
  todayMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  todayMetaText: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  todayRight: { marginLeft: 12 },

  statsRow: { flexDirection: 'row', borderRadius: 14, padding: 16, marginBottom: 16 },
  statItem: { flex: 1, alignItems: 'center', gap: 4 },
  statValue: { fontSize: 20, fontWeight: '700' },
  statLabel: { fontSize: 11, color: '#999' },
  statDivider: { width: 1, marginVertical: 4 },

  quickActions: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  quickBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 100 },
  quickBtnText: { fontSize: 13, fontWeight: '600' },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700' },
  seeAll: { fontSize: 13, fontWeight: '500' },

  emptyWrap: { alignItems: 'center', paddingTop: 40, gap: 10 },
  emptyIcon: { width: 80, height: 80, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 18, fontWeight: '600' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 100, marginTop: 8 },
  emptyBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },

  guideCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, borderWidth: 1, marginTop: 16 },
  guideTextWrap: { flex: 1 },
  guideTitle: { fontSize: 15, fontWeight: '600' },
  guideSub: { fontSize: 12, marginTop: 2 },
});
