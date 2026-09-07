import React from 'react';
import { Text, TextProps, StyleSheet } from 'react-native';
import { useThemeColor } from '../../hooks/useThemeColor';

interface Props extends TextProps {
  variant?: 'label' | 'secondary' | 'tertiary' | 'quaternary';
  size?: 'largeTitle' | 'title1' | 'title2' | 'title3' | 'headline' | 'body' | 'callout' | 'subhead' | 'footnote' | 'caption1' | 'caption2';
  weight?: 'ultraLight' | 'thin' | 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy' | 'black';
}

const FONT_SIZES = {
  largeTitle: 34,
  title1: 28,
  title2: 22,
  title3: 20,
  headline: 17,
  body: 17,
  callout: 16,
  subhead: 15,
  footnote: 13,
  caption1: 12,
  caption2: 11,
};

const FONT_WEIGHTS: Record<string, string> = {
  ultraLight: '100',
  thin: '200',
  light: '300',
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  heavy: '800',
  black: '900',
};

export function ThemedText({
  style,
  variant = 'label',
  size = 'body',
  weight = 'regular',
  ...rest
}: Props) {
  const colors = useThemeColor();
  const colorMap = {
    label: colors.label,
    secondary: colors.secondaryLabel,
    tertiary: colors.tertiaryLabel,
    quaternary: colors.quaternaryLabel,
  };
  return (
    <Text
      style={[
        {
          color: colorMap[variant],
          fontSize: FONT_SIZES[size],
          fontWeight: FONT_WEIGHTS[weight] as any,
          fontFamily: 'System',
        },
        style,
      ]}
      {...rest}
    />
  );
}
