/**
 * FlashCard — animated flip card with front/back.
 * Used inside the study session screen.
 * Supports swipe gestures: left = Again (1), right = Easy (4).
 */
import React, { useCallback, useImperativeHandle, forwardRef } from 'react';
import {
  View, Text, Pressable, StyleSheet, Dimensions, Image, ScrollView,
} from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withSpring, withTiming,
  interpolate, runOnJS,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';

// expo-haptics rejects on web — must chain .catch, not just try/catch
const safeHaptic = (style: Haptics.ImpactFeedbackStyle) => {
  try { Haptics.impactAsync(style).catch(() => {}); } catch {}
};
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../hooks/useThemeColor';
import { CardRating } from '../types';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const CARD_W = SCREEN_W - 32;
const CARD_H = Math.min(420, Math.max(280, SCREEN_H * 0.4));
const SWIPE_THRESHOLD = SCREEN_W * 0.35;

export interface FlashCardRef {
  flip: () => void;
  resetFlip: () => void;
}

interface Props {
  front: string;
  back: string;
  hint?: string;
  imageUri?: string;
  isFlipped: boolean;
  onFlip: () => void;
  onSwipeRate?: (rating: CardRating) => void;
  cardNumber: number;
  total: number;
  retention: number;
  hideFlipBtn?: boolean;
}

export const FlashCard = forwardRef<FlashCardRef, Props>(
  ({
    front, back, hint, imageUri, isFlipped, onFlip,
    onSwipeRate, cardNumber, total, retention, hideFlipBtn,
  }, ref) => {
    const colors = useThemeColor();
    const flipProgress = useSharedValue(0);
    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);
    const cardOpacity = useSharedValue(1);

    useImperativeHandle(ref, () => ({
      flip: () => {
        flipProgress.value = withSpring(isFlipped ? 0 : 1, {
          damping: 14, stiffness: 120,
        });
      },
      resetFlip: () => {
        flipProgress.value = withTiming(0, { duration: 0 });
        translateX.value = withTiming(0, { duration: 0 });
      },
    }));

    const frontStyle = useAnimatedStyle(() => ({
      transform: [
        { perspective: 1000 },
        { rotateY: `${interpolate(flipProgress.value, [0, 1], [0, 180])}deg` },
        { translateX: translateX.value },
        { translateY: translateY.value },
      ],
      opacity: cardOpacity.value,
      backfaceVisibility: 'hidden',
    }));

    const backStyle = useAnimatedStyle(() => ({
      transform: [
        { perspective: 1000 },
        { rotateY: `${interpolate(flipProgress.value, [0, 1], [180, 360])}deg` },
        { translateX: translateX.value },
        { translateY: translateY.value },
      ],
      opacity: cardOpacity.value,
      backfaceVisibility: 'hidden',
    }));

    const swipeOverlayStyle = useAnimatedStyle(() => {
      const isRight = translateX.value > 0;
      return {
        opacity: Math.min(1, Math.abs(translateX.value) / SWIPE_THRESHOLD) * 0.7,
        backgroundColor: isRight ? colors.green + '30' : colors.red + '30',
      };
    });

    const dismissCard = useCallback(
      (direction: 'left' | 'right') => {
        const targetX = direction === 'right' ? SCREEN_W * 1.5 : -SCREEN_W * 1.5;
        const targetY = -80;
        cardOpacity.value = withTiming(0, { duration: 250 });
        translateX.value = withSpring(targetX, { damping: 15 });
        translateY.value = withSpring(targetY, { damping: 15 }, () => {
          runOnJS(reset)();
        });
      },
      [],
    );

    function reset() {
      translateX.value = withTiming(0, { duration: 0 });
      translateY.value = withTiming(0, { duration: 0 });
      cardOpacity.value = withTiming(1, { duration: 0 });
    }

    const panGesture = Gesture.Pan()
      .onUpdate((e) => {
        translateX.value = e.translationX;
        translateY.value = e.translationY * 0.2;
      })
      .onEnd((e) => {
        if (!isFlipped) {
          // Snap back if not flipped
          translateX.value = withSpring(0);
          translateY.value = withSpring(0);
          return;
        }
        if (e.translationX > SWIPE_THRESHOLD) {
          runOnJS(safeHaptic)(Haptics.ImpactFeedbackStyle.Medium);
          runOnJS(dismissCard)('right');
          runOnJS(onSwipeRate ?? (() => {}))(4);
        } else if (e.translationX < -SWIPE_THRESHOLD) {
          runOnJS(safeHaptic)(Haptics.ImpactFeedbackStyle.Heavy);
          runOnJS(dismissCard)('left');
          runOnJS(onSwipeRate ?? (() => {}))(1);
        } else {
          translateX.value = withSpring(0);
          translateY.value = withSpring(0);
        }
      });

    const retColor =
      retention >= 0.8 ? colors.green : retention >= 0.6 ? colors.orange : colors.red;

    return (
      <GestureDetector gesture={panGesture}>
        <View style={styles.wrapper}>
          {/* Front */}
          <Animated.View
            style={[
              styles.card,
              frontStyle,
              { backgroundColor: colors.cardBackground, borderColor: colors.separator },
              StyleSheet.absoluteFill,
            ]}
          >
            <Animated.View style={[StyleSheet.absoluteFill, styles.swipeOverlay, swipeOverlayStyle]} />

            {/* Card number + retention */}
            <View style={styles.cardTop}>
              <Text style={[styles.cardNum, { color: colors.tertiaryLabel }]}>
                {cardNumber} / {total}
              </Text>
              <View style={[styles.retBadge, { backgroundColor: retColor + '20' }]}>
                <View style={[styles.retDot, { backgroundColor: retColor }]} />
                <Text style={[styles.retText, { color: retColor }]}>
                  {Math.round(retention * 100)}%
                </Text>
              </View>
            </View>

            <View style={styles.cardBody}>
              <Text style={[styles.cardLabel, { color: colors.secondaryLabel }]}>问题</Text>
              <Text style={[styles.frontText, { color: colors.label }]}>{front}</Text>
              {hint && (
                <View style={[styles.hint, { backgroundColor: colors.fill }]}>
                  <Ionicons name="bulb-outline" size={13} color={colors.yellow} />
                  <Text style={[styles.hintText, { color: colors.secondaryLabel }]}>{hint}</Text>
                </View>
              )}
            </View>

            {!isFlipped && !hideFlipBtn && (
              <Pressable
                onPress={() => {
                  safeHaptic(Haptics.ImpactFeedbackStyle.Light);
                  flipProgress.value = withSpring(1, { damping: 14, stiffness: 120 });
                  onFlip();
                }}
                style={[styles.flipBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.flipBtnText}>翻开答案</Text>
                <Ionicons name="arrow-forward" size={16} color="#fff" />
              </Pressable>
            )}

            {isFlipped && (
              <View style={styles.swipeHints}>
                <View style={styles.swipeHint}>
                  <Ionicons name="arrow-back" size={13} color={colors.red} />
                  <Text style={[styles.swipeHintText, { color: colors.secondaryLabel }]}>滑左 = 再来</Text>
                </View>
                <View style={styles.swipeHint}>
                  <Text style={[styles.swipeHintText, { color: colors.secondaryLabel }]}>滑右 = 轻松</Text>
                  <Ionicons name="arrow-forward" size={13} color={colors.green} />
                </View>
              </View>
            )}
          </Animated.View>

          {/* Back */}
          <Animated.View
            style={[
              styles.card,
              backStyle,
              { backgroundColor: colors.cardBackground, borderColor: colors.separator },
              StyleSheet.absoluteFill,
            ]}
          >
            <View style={styles.cardTop}>
              <Text style={[styles.cardNum, { color: colors.tertiaryLabel }]}>
                {cardNumber} / {total}
              </Text>
              <Text style={[styles.answerLabel, { color: colors.green }]}>答案</Text>
            </View>

            <ScrollableBack colors={colors} back={back} imageUri={imageUri} />
          </Animated.View>
        </View>
      </GestureDetector>
    );
  },
);

FlashCard.displayName = 'FlashCard';

function ScrollableBack({
  colors, back, imageUri,
}: { colors: any; back: string; imageUri?: string }) {
  return (
    <ScrollView
      style={styles.backBody}
      contentContainerStyle={styles.backBodyContent}
      showsVerticalScrollIndicator={true}
      nestedScrollEnabled
    >
      {imageUri && (
        <Image
          source={{ uri: imageUri }}
          style={styles.cardImage}
          resizeMode="contain"
        />
      )}
      <Text style={[styles.cardLabel, { color: colors.secondaryLabel }]}>答案</Text>
      <Text style={[styles.backText, { color: colors.label }]}>{back}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: CARD_W,
    height: CARD_H,
    alignSelf: 'center',
  },
  card: {
    width: CARD_W,
    height: CARD_H,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 22,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  swipeOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: 22,
    zIndex: 1,
    pointerEvents: 'none',
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardNum: { fontSize: 12 },
  retBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 100,
  },
  retDot: { width: 6, height: 6, borderRadius: 3 },
  retText: { fontSize: 11, fontWeight: '600' },
  cardBody: { flex: 1, paddingVertical: 12, gap: 10 },
  backBody: { flex: 1, paddingVertical: 12 },
  backBodyContent: { gap: 10, paddingBottom: 8 },
  cardLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  answerLabel: { fontSize: 12, fontWeight: '700' },
  frontText: { fontSize: 20, fontWeight: '600', lineHeight: 28 },
  backText: { fontSize: 16, lineHeight: 24 },
  hint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 10,
    borderRadius: 10,
  },
  hintText: { flex: 1, fontSize: 13, lineHeight: 18 },
  flipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  flipBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  swipeHints: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  swipeHint: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swipeHintText: { fontSize: 11 },
  cardImage: {
    width: '100%',
    height: 100,
    borderRadius: 8,
    marginBottom: 8,
  },
});
