import React from 'react';
import { View, ViewProps, StyleSheet } from 'react-native';
import { useThemeColor } from '../../hooks/useThemeColor';

interface Props extends ViewProps {
  variant?: 'primary' | 'secondary' | 'tertiary' | 'card' | 'grouped';
}

export function ThemedView({ style, variant = 'primary', ...rest }: Props) {
  const colors = useThemeColor();
  const bgMap = {
    primary: colors.background,
    secondary: colors.secondaryBackground,
    tertiary: colors.tertiaryBackground,
    card: colors.cardBackground,
    grouped: colors.groupedBackground,
  };
  return <View style={[{ backgroundColor: bgMap[variant] }, style]} {...rest} />;
}
