/**
 * MemoCurve Notification Service
 * Handles scheduling daily study reminders and due-card alerts.
 * Uses expo-notifications for local push notifications on iOS.
 */
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY_ENABLED = 'notif_enabled';
const STORAGE_KEY_HOUR = 'notif_hour';
const STORAGE_KEY_MINUTE = 'notif_minute';

// ─── Configure how notifications appear when app is foregrounded ──────────────

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

// ─── Permissions ──────────────────────────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Device.isDevice) {
    // Simulator — notifications don't work but don't crash
    return false;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  if (existingStatus === 'granted') return true;

  const { status } = await Notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowBadge: true,
      allowSound: false,
    },
  });
  return status === 'granted';
}

// ─── Schedule daily reminder ──────────────────────────────────────────────────

/**
 * Schedule (or re-schedule) a repeating daily reminder at the given hour.
 * Cancels any previously scheduled MemoCurve reminders first.
 */
export async function scheduleDailyReminder(
  hour: number,
  minute: number = 0,
  dueCount?: number,
): Promise<string | null> {
  const granted = await requestNotificationPermission();
  if (!granted) return null;

  // Cancel existing daily reminders
  await cancelDailyReminder();

  const body = dueCount && dueCount > 0
    ? `今天有 ${dueCount} 张卡片待复习，记忆曲线正在等你！`
    : '保持学习习惯，打开 MemoCurve 开始今日复习吧！';

  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: '📚 MemoCurve 学习提醒',
      body,
      badge: dueCount ?? 1,
      sound: false,
      data: { type: 'daily_reminder' },
    },
    trigger: {
      hour,
      minute,
      repeats: true,
    } as Notifications.DailyTriggerInput,
  });

  await AsyncStorage.setItem('notif_daily_id', id);
  await AsyncStorage.setItem(STORAGE_KEY_HOUR, String(hour));
  await AsyncStorage.setItem(STORAGE_KEY_MINUTE, String(minute));
  return id;
}

export async function cancelDailyReminder(): Promise<void> {
  const existingId = await AsyncStorage.getItem('notif_daily_id');
  if (existingId) {
    await Notifications.cancelScheduledNotificationAsync(existingId).catch(() => {});
    await AsyncStorage.removeItem('notif_daily_id');
  }
}

// ─── Due-card alert ───────────────────────────────────────────────────────────

/**
 * Send an immediate notification when a deck has cards due.
 * Called after uploading a file that generated new cards.
 */
export async function sendDueAlert(deckName: string, dueCount: number): Promise<void> {
  const granted = await requestNotificationPermission();
  if (!granted) return;

  await Notifications.scheduleNotificationAsync({
    content: {
      title: `${deckName} 新增 ${dueCount} 张记忆卡`,
      body: '内容已解析完成，现在开始学习效果最佳！',
      badge: dueCount,
      data: { type: 'new_cards', dueCount },
    },
    trigger: null, // immediate
  });
}

/**
 * Schedule a gentle nudge notification for tomorrow morning
 * if the user hasn't studied today (streak at risk).
 */
export async function scheduleStreakNudge(currentStreak: number): Promise<void> {
  const granted = await requestNotificationPermission();
  if (!granted) return;

  const tomorrow8am = new Date();
  tomorrow8am.setDate(tomorrow8am.getDate() + 1);
  tomorrow8am.setHours(8, 0, 0, 0);

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '🔥 连续学习 ' + currentStreak + ' 天！别中断！',
      body: '今天还没有复习，你的记忆连续记录正在等待延续',
      data: { type: 'streak_nudge', streak: currentStreak },
    },
    trigger: { date: tomorrow8am },
  });
}

// ─── Update badge count ───────────────────────────────────────────────────────

export async function setBadgeCount(count: number): Promise<void> {
  if (Platform.OS !== 'ios') return;
  await Notifications.setBadgeCountAsync(count);
}

export async function clearBadge(): Promise<void> {
  await Notifications.setBadgeCountAsync(0);
}

// ─── Settings helpers ─────────────────────────────────────────────────────────

export async function saveNotificationSettings(
  enabled: boolean,
  hour: number,
  minute: number,
): Promise<void> {
  await AsyncStorage.multiSet([
    [STORAGE_KEY_ENABLED, String(enabled)],
    [STORAGE_KEY_HOUR, String(hour)],
    [STORAGE_KEY_MINUTE, String(minute)],
  ]);
  if (enabled) {
    await scheduleDailyReminder(hour, minute);
  } else {
    await cancelDailyReminder();
    await clearBadge();
  }
}

export async function loadNotificationSettings(): Promise<{
  enabled: boolean;
  hour: number;
  minute: number;
}> {
  const results = await AsyncStorage.multiGet([
    STORAGE_KEY_ENABLED,
    STORAGE_KEY_HOUR,
    STORAGE_KEY_MINUTE,
  ]);
  return {
    enabled: results[0][1] !== 'false',
    hour: parseInt(results[1][1] ?? '9'),
    minute: parseInt(results[2][1] ?? '0'),
  };
}

// ─── Notification listener hook ───────────────────────────────────────────────

import { useEffect, useRef } from 'react';
import { router } from 'expo-router';

export function useNotificationListener() {
  const responseListener = useRef<Notifications.Subscription | null>(null);

  useEffect(() => {
    // When user taps the notification
    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, unknown>;
      if (data?.type === 'daily_reminder' || data?.type === 'streak_nudge') {
        router.push('/session');
      } else if (data?.type === 'new_cards') {
        router.push('/(tabs)/library');
      }
    });

    return () => {
      if (responseListener.current) {
        Notifications.removeNotificationSubscription(responseListener.current);
      }
    };
  }, []);
}
