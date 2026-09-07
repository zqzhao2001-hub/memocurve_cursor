import React from 'react';
import {
  View, Text, Pressable, StyleSheet, useColorScheme,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Deck } from '../types';
import { useThemeColor } from '../hooks/useThemeColor';
import { LevelBadge } from './ui/LevelBadge';
import { ProgressRing } from './ProgressRing';

interface Props {
  deck: Deck;
  onPress: () => void;
}

export function DeckCard({ deck, onPress }: Props) {
  const colors = useThemeColor();
  const scheme = useColorScheme();
  const masteredFraction = deck.mastered / 100;

  const formattedLastStudied = deck.lastStudied
    ? getRelativeTime(new Date(deck.lastStudied))
    : '从未学习';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.container,
        {
          backgroundColor: colors.cardBackground,
          opacity: pressed ? 0.92 : 1,
          borderColor: colors.separator,
        },
      ]}
    >
      {/* Color accent bar */}
      <View style={[styles.accentBar, { backgroundColor: deck.color }]} />

      <View style={styles.content}>
        {/* Header row */}
        <View style={styles.headerRow}>
          <View style={[styles.emojiContainer, { backgroundColor: deck.color + '15' }]}>
            <Text style={styles.emoji}>{deck.coverEmoji}</Text>
          </View>
          <View style={styles.headerText}>
            <Text
              style={[styles.title, { color: colors.label }]}
              numberOfLines={1}
            >
              {deck.title}
            </Text>
            <Text
              style={[styles.subject, { color: colors.secondaryLabel }]}
              numberOfLines={1}
            >
              {deck.description}
            </Text>
          </View>
          <ProgressRing
            size={52}
            strokeWidth={5}
            progress={masteredFraction}
            color={deck.color}
            trackColor={deck.color + '20'}
          >
            <Text style={[styles.ringText, { color: deck.color }]}>
              {deck.mastered}%
            </Text>
          </ProgressRing>
        </View>

        {/* Stats row */}
        <View style={[styles.statsRow, { borderTopColor: colors.separator }]}>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: colors.red }]}>
              {deck.dueCount}
            </Text>
            <Text style={[styles.statLabel, { color: colors.secondaryLabel }]}>待复习</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: colors.label }]}>
              {deck.cardCount}
            </Text>
            <Text style={[styles.statLabel, { color: colors.secondaryLabel }]}>总卡片</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.stat}>
            <View style={styles.streakRow}>
              <Ionicons name="flame" size={13} color={colors.orange} />
              <Text style={[styles.statValue, { color: colors.label }]}>{deck.streak}</Text>
            </View>
            <Text style={[styles.statLabel, { color: colors.secondaryLabel }]}>连续天</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.statRight}>
            <LevelBadge level={deck.level} size="sm" />
            <Text style={[styles.lastStudied, { color: colors.tertiaryLabel }]}>
              {formattedLastStudied}
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function getRelativeTime(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return `${diffDays}天前`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}周前`;
  return `${Math.floor(diffDays / 30)}月前`;
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: 12,
  },
  accentBar: {
    height: 3,
    width: '100%',
  },
  content: {
    padding: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  emojiContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: {
    fontSize: 24,
  },
  headerText: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
  },
  subject: {
    fontSize: 13,
  },
  ringText: {
    fontSize: 10,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 0,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statRight: {
    flex: 1.5,
    alignItems: 'flex-end',
    gap: 4,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '600',
  },
  statLabel: {
    fontSize: 11,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  lastStudied: {
    fontSize: 11,
  },
});
