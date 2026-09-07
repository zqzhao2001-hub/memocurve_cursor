// iOS 17 system color palette
export const Colors = {
  light: {
    // System backgrounds
    background: '#FFFFFF',
    secondaryBackground: '#F2F2F7',
    tertiaryBackground: '#FFFFFF',
    groupedBackground: '#F2F2F7',
    secondaryGroupedBackground: '#FFFFFF',

    // Labels
    label: '#000000',
    secondaryLabel: '#3C3C43',   // 60% opacity
    tertiaryLabel: '#3C3C43',    // 30% opacity
    quaternaryLabel: '#3C3C43',  // 18% opacity

    // Fills
    fill: '#78788033',
    secondaryFill: '#78788028',
    tertiaryFill: '#7676801E',
    quaternaryFill: '#74748014',

    // Separators
    separator: '#3C3C4349',
    opaqueSeparator: '#C6C6C8',

    // System colors
    blue: '#007AFF',
    green: '#34C759',
    indigo: '#5856D6',
    orange: '#FF9500',
    pink: '#FF2D55',
    purple: '#AF52DE',
    red: '#FF3B30',
    teal: '#5AC8FA',
    yellow: '#FFCC00',
    mint: '#00C7BE',

    // Custom app colors
    primary: '#007AFF',
    cardBackground: '#FFFFFF',
    tabBar: 'rgba(255,255,255,0.85)',

    // Level colors
    simple: '#34C759',
    medium: '#FF9500',
    advanced: '#FF3B30',

    // Retention gradient
    retentionHigh: '#34C759',
    retentionMid: '#FFCC00',
    retentionLow: '#FF3B30',
  },
  dark: {
    background: '#000000',
    secondaryBackground: '#1C1C1E',
    tertiaryBackground: '#2C2C2E',
    groupedBackground: '#000000',
    secondaryGroupedBackground: '#1C1C1E',

    label: '#FFFFFF',
    secondaryLabel: '#EBEBF5',
    tertiaryLabel: '#EBEBF599',
    quaternaryLabel: '#EBEBF528',

    fill: '#7878805C',
    secondaryFill: '#78788050',
    tertiaryFill: '#7676803D',
    quaternaryFill: '#7474802D',

    separator: '#54545899',
    opaqueSeparator: '#38383A',

    blue: '#0A84FF',
    green: '#30D158',
    indigo: '#5E5CE6',
    orange: '#FF9F0A',
    pink: '#FF375F',
    purple: '#BF5AF2',
    red: '#FF453A',
    teal: '#64D2FF',
    yellow: '#FFD60A',
    mint: '#63E6E2',

    primary: '#0A84FF',
    cardBackground: '#1C1C1E',
    tabBar: 'rgba(28,28,30,0.85)',

    simple: '#30D158',
    medium: '#FF9F0A',
    advanced: '#FF453A',

    retentionHigh: '#30D158',
    retentionMid: '#FFD60A',
    retentionLow: '#FF453A',
  },
};

export type ColorScheme = 'light' | 'dark';
export type AppColors = typeof Colors.light;
