/**
 * Edit Card screen — loads real card data from backend by ID.
 * Allows modifying front, back, hint, image, tags, and level.
 */
import React, { useState, useEffect } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, SafeAreaView,
  TextInput, Alert, ActivityIndicator, Image, KeyboardAvoidingView, Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../../hooks/useThemeColor';
import { LevelBadge } from '../../../components/ui/LevelBadge';
import { DifficultyLevel } from '../../../types';
import { cardApi, CardOut } from '../../../services/api';

export default function EditCardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useThemeColor();

  const [card, setCard] = useState<CardOut | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable fields
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [hint, setHint] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [tags, setTags] = useState('');
  const [level, setLevel] = useState<DifficultyLevel>('medium');
  const [saving, setSaving] = useState(false);
  const [showSrsInfo, setShowSrsInfo] = useState(false);

  // ── Fetch card on mount ───────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const data = await cardApi.get(id);
        setCard(data);
        setFront(data.front);
        setBack(data.back);
        setHint(data.hint ?? '');
        setImageUri(data.image_uri ?? null);
        setTags((data.tags ?? []).join(', '));
        setLevel(data.level as DifficultyLevel);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : '加载失败');
      }
    })();
  }, [id]);

  async function pickImage() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
      aspect: [4, 3],
    });
    if (!result.canceled) setImageUri(result.assets[0].uri);
  }

  async function handleSave() {
    if (!front.trim() || !back.trim()) {
      Alert.alert('提示', '正面和背面不能为空');
      return;
    }
    setSaving(true);
    try {
      await cardApi.update(id!, {
        front: front.trim(),
        back: back.trim(),
        hint: hint.trim() || undefined,
        image_uri: imageUri ?? undefined,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        level,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch {
      Alert.alert('保存失败', '请检查网络连接');
    } finally {
      setSaving(false);
    }
  }

  function handleResetSRS() {
    Alert.alert(
      '重置记忆进度',
      '这将把该卡片的间隔、EF、重复次数全部归零，作为新卡重新开始。确认吗？',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '重置',
          style: 'destructive',
          onPress: async () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            try {
              await cardApi.resetSrs(id!);
              Alert.alert('已重置', '该卡片将在下次学习时作为新卡出现');
            } catch {
              Alert.alert('重置失败', '请检查网络连接');
            }
          },
        },
      ],
    );
  }

  function handleDelete() {
    Alert.alert('删除卡片', '删除后无法恢复，确认吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          try {
            await cardApi.delete(id!);
            router.back();
          } catch {
            Alert.alert('删除失败', '请检查网络连接');
          }
        },
      },
    ]);
  }

  // ── Loading / error ───────────────────────────────────────────────────────
  if (!card && !loadError) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.centerContent}>
          <Ionicons name="alert-circle-outline" size={42} color={colors.red} />
          <Text style={[styles.errorText, { color: colors.label }]}>加载失败</Text>
          <Text style={[styles.errorSub, { color: colors.secondaryLabel }]}>{loadError}</Text>
          <Pressable onPress={() => router.back()} style={[styles.backBtn, { borderColor: colors.separator }]}>
            <Text style={[styles.backBtnText, { color: colors.label }]}>返回</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const retColor =
    (card!.retention ?? 0) >= 0.85 ? colors.green :
    (card!.retention ?? 0) >= 0.6 ? colors.orange : colors.red;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        {/* Nav */}
        <View style={styles.nav}>
          <Pressable onPress={() => router.back()} style={styles.navBtn}>
            <Text style={[styles.navBtnText, { color: colors.primary }]}>取消</Text>
          </Pressable>
          <Text style={[styles.navTitle, { color: colors.label }]}>编辑卡片</Text>
          <Pressable onPress={handleSave} disabled={saving} style={styles.navBtn}>
            {saving
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Text style={[styles.navSave, { color: colors.primary }]}>保存</Text>
            }
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── SRS Status Card ────────────────────────── */}
          <Pressable
            onPress={() => setShowSrsInfo(!showSrsInfo)}
            style={[styles.srsCard, { backgroundColor: retColor + '12', borderColor: retColor + '30' }]}
          >
            <View style={styles.srsCardMain}>
              <View style={[styles.srsRetDot, { backgroundColor: retColor }]} />
              <View style={styles.srsInfo}>
                <Text style={[styles.srsTitle, { color: colors.label }]}>记忆状态</Text>
                <Text style={[styles.srsSub, { color: colors.secondaryLabel }]}>
                  当前保留率 {Math.round((card!.retention ?? 0) * 100)}% ·
                  间隔 {card!.interval}天 · 已复习 {card!.repetitions}次
                </Text>
              </View>
              <Ionicons
                name={showSrsInfo ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={colors.secondaryLabel}
              />
            </View>
            {showSrsInfo && (
              <View style={[styles.srsDetail, { borderTopColor: retColor + '20' }]}>
                <SrsRow label="下次复习" value={`${card!.interval} 天后`} colors={colors} />
                <SrsRow label="当前 EF" value={card!.ease_factor.toFixed(2)} colors={colors} />
                <SrsRow label="记忆稳定性 S" value={card!.stability.toFixed(2)} colors={colors} />
                <Pressable onPress={handleResetSRS} style={styles.resetBtn}>
                  <Ionicons name="refresh-outline" size={13} color={colors.orange} />
                  <Text style={[styles.resetBtnText, { color: colors.orange }]}>重置 SRS 进度</Text>
                </Pressable>
              </View>
            )}
          </Pressable>

          {/* ── Difficulty level ───────────────────────── */}
          <SectionLabel label="难度等级" colors={colors} />
          <View style={[styles.levelRow, { backgroundColor: colors.secondaryGroupedBackground }]}>
            {(['simple', 'medium', 'advanced'] as DifficultyLevel[]).map((l) => (
              <Pressable
                key={l}
                onPress={() => setLevel(l)}
                style={[
                  styles.levelChip,
                  {
                    backgroundColor: level === l ? colors[l] + '18' : 'transparent',
                    borderColor: level === l ? colors[l] : 'transparent',
                  },
                ]}
              >
                <LevelBadge level={l} size="sm" />
              </Pressable>
            ))}
          </View>

          {/* ── Front ─────────────────────────────────── */}
          <SectionLabel label="正面（问题）" colors={colors} />
          <View style={[styles.textAreaWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <TextInput
              style={[styles.textArea, { color: colors.label }]}
              value={front}
              onChangeText={setFront}
              multiline
              textAlignVertical="top"
              placeholder="卡片正面…"
              placeholderTextColor={colors.tertiaryLabel}
            />
          </View>

          {/* ── Back ──────────────────────────────────── */}
          <SectionLabel label="背面（答案）" colors={colors} />
          <View style={[styles.textAreaWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <TextInput
              style={[styles.textArea, { color: colors.label }]}
              value={back}
              onChangeText={setBack}
              multiline
              textAlignVertical="top"
              placeholder="卡片背面…"
              placeholderTextColor={colors.tertiaryLabel}
            />
          </View>

          {/* ── Image ─────────────────────────────────── */}
          <SectionLabel label="图片（DCT 双重编码）" colors={colors} />
          {imageUri ? (
            <View>
              <Image source={{ uri: imageUri }} style={styles.imagePreview} resizeMode="cover" />
              <Pressable onPress={() => setImageUri(null)} style={[styles.removeImageBtn, { backgroundColor: colors.fill }]}>
                <Ionicons name="trash-outline" size={14} color={colors.red} />
                <Text style={[styles.removeImageText, { color: colors.red }]}>移除图片</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={pickImage}
              style={[styles.imagePicker, { backgroundColor: colors.secondaryGroupedBackground, borderColor: colors.separator }]}
            >
              <Ionicons name="image-outline" size={24} color={colors.secondaryLabel} />
              <Text style={[styles.imagePickerText, { color: colors.secondaryLabel }]}>添加图片</Text>
            </Pressable>
          )}

          {/* ── Hint ──────────────────────────────────── */}
          <SectionLabel label="提示（可选）" colors={colors} />
          <View style={[styles.hintWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <Ionicons name="bulb-outline" size={15} color={colors.yellow} />
            <TextInput
              style={[styles.hintInput, { color: colors.label }]}
              value={hint}
              onChangeText={setHint}
              placeholder="学习时显示的提示…"
              placeholderTextColor={colors.tertiaryLabel}
            />
          </View>

          {/* ── Tags ──────────────────────────────────── */}
          <SectionLabel label="标签（逗号分隔）" colors={colors} />
          <View style={[styles.hintWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <Ionicons name="pricetag-outline" size={15} color={colors.secondaryLabel} />
            <TextInput
              style={[styles.hintInput, { color: colors.label }]}
              value={tags}
              onChangeText={setTags}
              placeholder="标签, 标签…"
              placeholderTextColor={colors.tertiaryLabel}
            />
          </View>

          {/* ── Delete ────────────────────────────────── */}
          <Pressable
            onPress={handleDelete}
            style={[styles.deleteBtn, { backgroundColor: colors.red + '12', borderColor: colors.red + '30' }]}
          >
            <Ionicons name="trash-outline" size={16} color={colors.red} />
            <Text style={[styles.deleteBtnText, { color: colors.red }]}>删除此卡片</Text>
          </Pressable>

          <View style={{ height: 80 }} />
        </ScrollView>

        {/* Sticky save */}
        <View style={[styles.saveBar, { backgroundColor: colors.groupedBackground, borderTopColor: colors.separator }]}>
          <Pressable
            onPress={handleSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.saveBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            {saving
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.saveBtnText}>保存更改</Text>
            }
          </Pressable>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function SectionLabel({ label, colors }: { label: string; colors: any }) {
  return <Text style={[styles.sectionLabel, { color: colors.secondaryLabel }]}>{label}</Text>;
}

function SrsRow({ label, value, colors }: { label: string; value: string; colors: any }) {
  return (
    <View style={styles.srsRow}>
      <Text style={[styles.srsRowLabel, { color: colors.secondaryLabel }]}>{label}</Text>
      <Text style={[styles.srsRowValue, { color: colors.label }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },

  centerContent: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  errorText: { fontSize: 18, fontWeight: '700' },
  errorSub: { fontSize: 13, textAlign: 'center' },
  backBtn: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 24, paddingVertical: 10, marginTop: 8 },
  backBtnText: { fontSize: 15 },

  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  navBtn: { minWidth: 48 },
  navBtnText: { fontSize: 16 },
  navTitle: { fontSize: 17, fontWeight: '600' },
  navSave: { fontSize: 16, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },
  sectionLabel: { fontSize: 13, fontWeight: '500', marginBottom: 8, marginTop: 16, marginLeft: 2 },

  srsCard: { borderRadius: 14, borderWidth: 1, marginTop: 8, overflow: 'hidden' },
  srsCardMain: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  srsRetDot: { width: 10, height: 10, borderRadius: 5 },
  srsInfo: { flex: 1 },
  srsTitle: { fontSize: 14, fontWeight: '600' },
  srsSub: { fontSize: 12, marginTop: 2 },
  srsDetail: { borderTopWidth: 1, padding: 14, gap: 8 },
  srsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  srsRowLabel: { fontSize: 13 },
  srsRowValue: { fontSize: 13, fontWeight: '500' },
  resetBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  resetBtnText: { fontSize: 13 },

  levelRow: { flexDirection: 'row', borderRadius: 14, padding: 8, gap: 8 },
  levelChip: { flex: 1, borderRadius: 10, borderWidth: 1.5, padding: 8, alignItems: 'center' },

  textAreaWrap: { borderRadius: 14, padding: 14 },
  textArea: { fontSize: 15, lineHeight: 22, minHeight: 90 },

  imagePreview: { width: '100%', height: 160, borderRadius: 14, marginBottom: 8 },
  removeImageBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 100 },
  removeImageText: { fontSize: 13 },
  imagePicker: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed', padding: 20, alignItems: 'center', gap: 8, flexDirection: 'row', justifyContent: 'center' },
  imagePickerText: { fontSize: 14 },

  hintWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  hintInput: { flex: 1, fontSize: 14 },

  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 14, borderWidth: 1, paddingVertical: 14, marginTop: 24 },
  deleteBtnText: { fontSize: 15, fontWeight: '500' },

  saveBar: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  saveBtn: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
