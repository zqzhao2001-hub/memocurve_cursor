import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { DifficultyLevel } from '../../types';
import { useThemeColor } from '../../hooks/useThemeColor';

const LEVEL_LABELS: Record<DifficultyLevel, string> = {
  simple: '初级',
  medium: '中级',
  advanced: '高级',
};

interface Props {
  level: DifficultyLevel;
  size?: 'sm' | 'md';
}

export function LevelBadge({ level, size = 'md' }: Props) {
  const colors = useThemeColor();
  const colorMap: Record<DifficultyLevel, string> = {
    simple: colors.simple,
    medium: colors.medium,
    advanced: colors.advanced,
  };
  const color = colorMap[level];
  const isSmall = size === 'sm';

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: color + '20',
          borderColor: color + '40',
          paddingHorizontal: isSmall ? 6 : 10,
          paddingVertical: isSmall ? 2 : 4,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          { color, fontSize: isSmall ? 11 : 13, fontWeight: '600' },
        ]}
      >
        {LEVEL_LABELS[level]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: 100,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  label: {
    letterSpacing: 0.3,
  },
});
