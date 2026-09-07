import React, { useState, useMemo } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store/useStore';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export default function StatsScreen() {
  const { stats, decks } = useStore();
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);

  const todayReviewed = stats?.weeklyData?.[stats.weeklyData.length - 1]?.cardsReviewed ?? 0;
  const streak = stats?.currentStreak ?? 0;
  const todayMinutes = stats?.weeklyData?.[stats.weeklyData.length - 1]?.studyTime ?? 0;

  // Mastery breakdown
  const totalCards = decks.reduce((s, d) => s + d.cardCount, 0);
  const familiarCount = Math.round(totalCards * 0.0);
  const vagueCount = Math.round(totalCards * 0.0);
  const forgotCount = Math.round(totalCards * 0.0);
  const unreviewed = totalCards - familiarCount - vagueCount - forgotCount;

  // Calendar data
  const reviewedDays = useMemo(() => {
    const days = new Set<number>();
    if (stats?.heatmapData) {
      for (const entry of stats.heatmapData) {
        const d = new Date(entry.date);
        if (d.getFullYear() === selectedYear && d.getMonth() + 1 === selectedMonth && entry.count > 0) {
          days.add(d.getDate());
        }
      }
    }
    return days;
  }, [stats, selectedYear, selectedMonth]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(selectedYear, selectedMonth - 1, 1);
    let startDow = firstDay.getDay(); // 0=Sun
    startDow = startDow === 0 ? 6 : startDow - 1; // Mon=0

    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    const prevMonthDays = new Date(selectedYear, selectedMonth - 1, 0).getDate();

    const cells: Array<{ day: number; inMonth: boolean }> = [];

    for (let i = startDow - 1; i >= 0; i--) {
      cells.push({ day: prevMonthDays - i, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, inMonth: true });
    }
    const remain = 7 - (cells.length % 7);
    if (remain < 7) {
      for (let d = 1; d <= remain; d++) {
        cells.push({ day: d, inMonth: false });
      }
    }
    return cells;
  }, [selectedYear, selectedMonth]);

  const today = new Date();
  const isToday = (day: number) =>
    selectedYear === today.getFullYear() &&
    selectedMonth === today.getMonth() + 1 &&
    day === today.getDate();

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color="#333" />
        </Pressable>
        <Text style={styles.headerTitle}>复习统计</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {/* Stat cards */}
        <View style={styles.statRow}>
          <StatCard value={todayReviewed} unit="次" label="今日复习" />
          <View style={styles.statDivider} />
          <StatCard value={streak} unit="天" label="连续复习" />
          <View style={styles.statDivider} />
          <StatCard value={todayMinutes} unit="分钟" label="今日用时" />
        </View>

        {/* Mastery pie chart */}
        <Text style={styles.sectionLabel}>掌握情况</Text>
        <View style={styles.pieCard}>
          <View style={styles.pieWrap}>
            <PieChart
              familiar={familiarCount}
              vague={vagueCount}
              forgot={forgotCount}
              unreviewed={unreviewed}
              total={totalCards}
            />
          </View>
          <View style={styles.legendRow}>
            <Legend color="#4A90D9" label="熟悉" />
            <Legend color="#F5A623" label="模糊" />
            <Legend color="#FF6B6B" label="忘记" />
            <Legend color="#E0E0E0" label="未复习" />
          </View>
        </View>

        {/* Review calendar */}
        <Text style={styles.sectionLabel}>复习日历</Text>
        <View style={styles.calendarCard}>
          <View style={styles.calendarHeader}>
            <Text style={styles.calendarYM}>{selectedYear}年    {selectedMonth}月</Text>
            <View style={styles.calendarCheck}>
              <Ionicons name="checkmark-circle" size={16} color="#4A90D9" />
              <Text style={styles.calendarCheckText}>已复习</Text>
            </View>
          </View>

          {/* Weekday header */}
          <View style={styles.weekRow}>
            {WEEKDAYS.map((d) => (
              <Text key={d} style={styles.weekDay}>{d}</Text>
            ))}
          </View>

          {/* Day grid */}
          <View style={styles.dayGrid}>
            {calendarDays.map((cell, i) => {
              const reviewed = cell.inMonth && reviewedDays.has(cell.day);
              const todayCell = cell.inMonth && isToday(cell.day);
              return (
                <View
                  key={i}
                  style={[
                    styles.dayCell,
                    todayCell && styles.dayCellToday,
                    reviewed && !todayCell && styles.dayCellReviewed,
                  ]}
                >
                  <Text style={[
                    styles.dayText,
                    !cell.inMonth && styles.dayTextMuted,
                    todayCell && styles.dayTextToday,
                  ]}>
                    {cell.day}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ value, unit, label }: { value: number; unit: string; label: string }) {
  return (
    <View style={styles.statCard}>
      <View style={styles.statValueRow}>
        <Text style={styles.statValue}>{value}</Text>
        <Text style={styles.statUnit}>{unit}</Text>
      </View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function PieChart({ familiar, vague, forgot, unreviewed, total }: {
  familiar: number; vague: number; forgot: number; unreviewed: number; total: number;
}) {
  if (total === 0) {
    return (
      <View style={styles.pieCircle}>
        <View style={[styles.pieCircleInner, { backgroundColor: '#E8E8E8' }]} />
        <View style={styles.pieCenterLabel}>
          <Text style={styles.pieCenterText}>未复习</Text>
          <Text style={styles.pieCenterCount}>0</Text>
        </View>
      </View>
    );
  }

  // Simple representation - just show as a gray circle with label for now
  const unreviewedPct = total > 0 ? (unreviewed / total) : 1;
  return (
    <View style={styles.pieCircle}>
      <View style={[styles.pieCircleInner, { backgroundColor: '#E8E8E8' }]} />
      <View style={styles.pieCenterLabel}>
        <Text style={styles.pieCenterText}>未复习</Text>
        <Text style={styles.pieCenterCount}>{unreviewed}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backBtn: { padding: 8 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: '#1a1a1a' },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 20 },

  statRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f9f9f9', borderRadius: 14, paddingVertical: 20, marginTop: 8, marginBottom: 24 },
  statCard: { flex: 1, alignItems: 'center' },
  statValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  statValue: { fontSize: 28, fontWeight: '700', color: '#1a1a1a' },
  statUnit: { fontSize: 12, color: '#999' },
  statLabel: { fontSize: 12, color: '#999', marginTop: 4 },
  statDivider: { width: 1, height: 30, backgroundColor: '#eee' },

  sectionLabel: { fontSize: 18, fontWeight: '700', color: '#1a1a1a', marginBottom: 12 },

  pieCard: { alignItems: 'center', backgroundColor: '#f9f9f9', borderRadius: 16, padding: 24, marginBottom: 28 },
  pieWrap: { marginBottom: 20 },
  pieCircle: { width: 180, height: 180, borderRadius: 90, alignItems: 'center', justifyContent: 'center' },
  pieCircleInner: { position: 'absolute', width: 180, height: 180, borderRadius: 90 },
  pieCenterLabel: { alignItems: 'center', zIndex: 1 },
  pieCenterText: { fontSize: 13, color: '#999' },
  pieCenterCount: { fontSize: 20, fontWeight: '700', color: '#666' },

  legendRow: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, color: '#666' },

  calendarCard: { backgroundColor: '#f9f9f9', borderRadius: 16, padding: 16 },
  calendarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  calendarYM: { fontSize: 15, fontWeight: '600', color: '#1a1a1a' },
  calendarCheck: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  calendarCheckText: { fontSize: 12, color: '#666' },

  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekDay: { flex: 1, textAlign: 'center', fontSize: 13, color: '#999', fontWeight: '500' },

  dayGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: '14.28%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  dayCellToday: { backgroundColor: '#4A90D9', borderRadius: 100 },
  dayCellReviewed: { backgroundColor: '#E8F0FE', borderRadius: 100 },
  dayText: { fontSize: 14, color: '#333' },
  dayTextMuted: { color: '#ccc' },
  dayTextToday: { color: '#fff', fontWeight: '700' },
});
