import React, { useState, useEffect } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, SafeAreaView,
  Switch, TextInput, Alert, Platform,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import {
  saveNotificationSettings,
  loadNotificationSettings,
  requestNotificationPermission,
} from '../services/notifications';
import { useThemeColor } from '../hooks/useThemeColor';
import { useStore } from '../store/useStore';
import { LevelBadge } from '../components/ui/LevelBadge';
import { LEVEL_CONFIGS } from '../constants/MemoryModel';
import { DifficultyLevel } from '../types';
import { setBaseUrl, getBaseUrl } from '../services/api';

const STORAGE_KEYS = {
  DAILY_GOAL: 'setting_daily_goal',
  NOTIFICATIONS: 'setting_notifications',
  REMINDER_HOUR: 'setting_reminder_hour',
  HAPTICS: 'setting_haptics',
  SHOW_RETENTION: 'setting_show_retention',
};

export default function SettingsScreen() {
  const colors = useThemeColor();
  const { preferredLevel, setPreferredLevel } = useStore();

  const [dailyGoal, setDailyGoal] = useState('20');
  const [notifications, setNotifications] = useState(true);
  const [reminderHour, setReminderHour] = useState('9');
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [showRetention, setShowRetention] = useState(true);
  const [apiUrl, setApiUrl] = useState('http://localhost:8000');
  const [apiUrlEditing, setApiUrlEditing] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    const [goal, haptics, ret, url, notifSettings] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEYS.DAILY_GOAL),
      AsyncStorage.getItem(STORAGE_KEYS.HAPTICS),
      AsyncStorage.getItem(STORAGE_KEYS.SHOW_RETENTION),
      getBaseUrl(),
      loadNotificationSettings(),
    ]);
    if (goal) setDailyGoal(goal);
    setNotifications(notifSettings.enabled);
    setReminderHour(String(notifSettings.hour));
    if (haptics !== null) setHapticsEnabled(haptics === 'true');
    if (ret !== null) setShowRetention(ret === 'true');
    setApiUrl(url);
  }

  async function saveSetting(key: string, value: string) {
    await AsyncStorage.setItem(key, value);
  }

  async function handleNotificationToggle(v: boolean) {
    setNotifications(v);
    const granted = v ? await requestNotificationPermission() : true;
    if (v && !granted) {
      Alert.alert('权限不足', '请在系统设置中开启通知权限');
      setNotifications(false);
      return;
    }
    await saveNotificationSettings(v, parseInt(reminderHour), 0);
  }

  async function saveApiUrl() {
    try {
      await setBaseUrl(apiUrl);
      setApiUrlEditing(false);
      if (hapticsEnabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('已保存', 'API 地址已更新');
    } catch {
      Alert.alert('错误', '无法保存 API 地址');
    }
  }

  function handleReset() {
    Alert.alert(
      '重置所有数据',
      '这将清除所有卡片、学习记录和设置，此操作不可撤销。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认重置',
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.clear();
            if (hapticsEnabled)
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            router.replace('/(tabs)');
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* Nav */}
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={18} color={colors.primary} />
        </Pressable>
        <Text style={[styles.navTitle, { color: colors.label }]}>设置</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* ── Default Level ───────────────────────────── */}
        <SectionHeader title="默认学习等级" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          {(['simple', 'medium', 'advanced'] as DifficultyLevel[]).map((level, idx) => {
            const cfg = LEVEL_CONFIGS[level];
            const isActive = preferredLevel === level;
            const lc = colors[level];
            return (
              <React.Fragment key={level}>
                <Pressable
                  onPress={() => {
                    setPreferredLevel(level);
                    if (hapticsEnabled)
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  }}
                  style={styles.row}
                >
                  <View style={styles.rowLeft}>
                    <LevelBadge level={level} />
                    <View style={styles.rowTextGroup}>
                      <Text style={[styles.rowTitle, { color: colors.label }]}>
                        {cfg.labelCN} {cfg.label}
                      </Text>
                      <Text style={[styles.rowSub, { color: colors.secondaryLabel }]}>
                        {cfg.reviewFormat === 'recognition' ? '选择题' : cfg.reviewFormat === 'cloze' ? '完形填空' : '费曼技巧'}
                        {' · '}间隔 {cfg.baseIntervals.slice(0, 3).join('→')}… 天
                      </Text>
                    </View>
                  </View>
                  {isActive && <Ionicons name="checkmark-circle" size={20} color={lc} />}
                </Pressable>
                {idx < 2 && <RowDivider colors={colors} />}
              </React.Fragment>
            );
          })}
        </View>

        {/* ── Daily Goal ──────────────────────────────── */}
        <SectionHeader title="每日目标" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.blue + '20' }]}>
                <Ionicons name="flag-outline" size={18} color={colors.blue} />
              </View>
              <Text style={[styles.rowTitle, { color: colors.label }]}>每日复习卡片数</Text>
            </View>
            <View style={styles.numberInput}>
              <Pressable
                onPress={() => {
                  const n = Math.max(5, parseInt(dailyGoal) - 5);
                  setDailyGoal(String(n));
                  saveSetting(STORAGE_KEYS.DAILY_GOAL, String(n));
                }}
              >
                <Ionicons name="remove-circle-outline" size={22} color={colors.primary} />
              </Pressable>
              <Text style={[styles.numberValue, { color: colors.label }]}>{dailyGoal}</Text>
              <Pressable
                onPress={() => {
                  const n = Math.min(200, parseInt(dailyGoal) + 5);
                  setDailyGoal(String(n));
                  saveSetting(STORAGE_KEYS.DAILY_GOAL, String(n));
                }}
              >
                <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* ── Notifications ───────────────────────────── */}
        <SectionHeader title="提醒" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.orange + '20' }]}>
                <Ionicons name="notifications-outline" size={18} color={colors.orange} />
              </View>
              <Text style={[styles.rowTitle, { color: colors.label }]}>每日学习提醒</Text>
            </View>
            <Switch
              value={notifications}
              onValueChange={handleNotificationToggle}
              trackColor={{ false: colors.fill, true: colors.primary }}
              thumbColor="#fff"
            />
          </View>
          {notifications && (
            <>
              <RowDivider colors={colors} />
              <View style={styles.row}>
                <View style={styles.rowLeft}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.purple + '20' }]}>
                    <Ionicons name="time-outline" size={18} color={colors.purple} />
                  </View>
                  <Text style={[styles.rowTitle, { color: colors.label }]}>提醒时间</Text>
                </View>
                <Pressable
                onPress={() => {
                  const h = (parseInt(reminderHour) + 1) % 24;
                  setReminderHour(String(h));
                  saveNotificationSettings(notifications, h, 0);
                }}
                style={styles.rowRight}
              >
                <Text style={[styles.rowValue, { color: colors.primary }]}>
                  {reminderHour.padStart(2, '0')}:00
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.tertiaryLabel} />
              </Pressable>
              </View>
            </>
          )}
        </View>

        {/* ── Study Experience ─────────────────────────── */}
        <SectionHeader title="学习体验" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.pink + '20' }]}>
                <Ionicons name="phone-portrait-outline" size={18} color={colors.pink} />
              </View>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.label }]}>触觉反馈</Text>
                <Text style={[styles.rowSub, { color: colors.secondaryLabel }]}>翻牌和评分时振动</Text>
              </View>
            </View>
            <Switch
              value={hapticsEnabled}
              onValueChange={(v) => {
                setHapticsEnabled(v);
                saveSetting(STORAGE_KEYS.HAPTICS, String(v));
              }}
              trackColor={{ false: colors.fill, true: colors.primary }}
              thumbColor="#fff"
            />
          </View>
          <RowDivider colors={colors} />
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.teal + '20' }]}>
                <Ionicons name="analytics-outline" size={18} color={colors.teal} />
              </View>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.label }]}>显示保留率</Text>
                <Text style={[styles.rowSub, { color: colors.secondaryLabel }]}>卡片上显示当前记忆强度</Text>
              </View>
            </View>
            <Switch
              value={showRetention}
              onValueChange={(v) => {
                setShowRetention(v);
                saveSetting(STORAGE_KEYS.SHOW_RETENTION, String(v));
              }}
              trackColor={{ false: colors.fill, true: colors.primary }}
              thumbColor="#fff"
            />
          </View>
        </View>

        {/* ── Backend Config ───────────────────────────── */}
        <SectionHeader title="服务器配置" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <View style={[styles.row, { alignItems: 'flex-start', paddingVertical: 14 }]}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.indigo + '20' }]}>
                <Ionicons name="server-outline" size={18} color={colors.indigo} />
              </View>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.label }]}>后端 API 地址</Text>
                {apiUrlEditing ? (
                  <TextInput
                    style={[styles.apiInput, { color: colors.primary, borderColor: colors.primary + '40' }]}
                    value={apiUrl}
                    onChangeText={setApiUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    placeholder="http://192.168.x.x:8000"
                    placeholderTextColor={colors.tertiaryLabel}
                    returnKeyType="done"
                    onSubmitEditing={saveApiUrl}
                  />
                ) : (
                  <Text style={[styles.rowSub, { color: colors.secondaryLabel }]} numberOfLines={1}>
                    {apiUrl}
                  </Text>
                )}
              </View>
            </View>
            <Pressable onPress={() => apiUrlEditing ? saveApiUrl() : setApiUrlEditing(true)}>
              <Text style={[styles.editBtn, { color: colors.primary }]}>
                {apiUrlEditing ? '保存' : '修改'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ── About ───────────────────────────────────── */}
        <SectionHeader title="关于" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <InfoRow icon="sparkles-outline" iconColor={colors.yellow} label="算法版本" value="MemoCore™ v1.0" colors={colors} />
          <RowDivider colors={colors} />
          <InfoRow icon="code-slash-outline" iconColor={colors.blue} label="前端框架" value="Expo React Native" colors={colors} />
          <RowDivider colors={colors} />
          <InfoRow icon="flask-outline" iconColor={colors.green} label="后端框架" value="FastAPI Python" colors={colors} />
          <RowDivider colors={colors} />
          <InfoRow icon="book-outline" iconColor={colors.purple} label="记忆模型" value="Ebbinghaus + SM-2 + 4 frameworks" colors={colors} />
        </View>

        {/* ── Danger Zone ──────────────────────────────── */}
        <SectionHeader title="危险操作" colors={colors} />
        <View style={[styles.group, { backgroundColor: colors.secondaryGroupedBackground }]}>
          <Pressable onPress={handleReset} style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={[styles.iconWrap, { backgroundColor: colors.red + '20' }]}>
                <Ionicons name="trash-outline" size={18} color={colors.red} />
              </View>
              <Text style={[styles.rowTitle, { color: colors.red }]}>重置所有数据</Text>
            </View>
            <Ionicons name="chevron-forward" size={14} color={colors.tertiaryLabel} />
          </Pressable>
        </View>

        {/* Version */}
        <Text style={[styles.version, { color: colors.tertiaryLabel }]}>
          MemoCurve v1.0.0 · MemoCore™ Algorithm
        </Text>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionHeader({ title, colors }: { title: string; colors: any }) {
  return (
    <Text style={[styles.sectionHeader, { color: colors.secondaryLabel }]}>{title}</Text>
  );
}

function RowDivider({ colors }: { colors: any }) {
  return (
    <View style={[styles.rowDivider, { backgroundColor: colors.separator, marginLeft: 56 }]} />
  );
}

function InfoRow({ icon, iconColor, label, value, colors }: {
  icon: string; iconColor: string; label: string; value: string; colors: any;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowLeft}>
        <View style={[styles.iconWrap, { backgroundColor: iconColor + '20' }]}>
          <Ionicons name={icon as any} size={18} color={iconColor} />
        </View>
        <Text style={[styles.rowTitle, { color: colors.label }]}>{label}</Text>
      </View>
      <Text style={[styles.rowValue, { color: colors.secondaryLabel }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 17, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },

  sectionHeader: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 8,
    marginLeft: 4,
  },
  group: { borderRadius: 16, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
    justifyContent: 'space-between',
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  rowTextGroup: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '400' },
  rowSub: { fontSize: 12, lineHeight: 16 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowValue: { fontSize: 14 },
  rowDivider: { height: StyleSheet.hairlineWidth },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  numberInput: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  numberValue: { fontSize: 18, fontWeight: '600', minWidth: 32, textAlign: 'center' },

  apiInput: {
    fontSize: 13,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 4,
  },
  editBtn: { fontSize: 14, fontWeight: '500' },

  version: { textAlign: 'center', fontSize: 12, marginTop: 24 },
});
