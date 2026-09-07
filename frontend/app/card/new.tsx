/**
 * New Card screen — create a card manually or with AI assistance.
 * Presented as a modal from deck/[id] and library screens.
 */
import React, { useState, useRef } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, SafeAreaView,
  TextInput, Alert, ActivityIndicator, Image, KeyboardAvoidingView, Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { LevelBadge } from '../../components/ui/LevelBadge';
import { DifficultyLevel } from '../../types';
import { cardApi, aiApi } from '../../services/api';

type CardType = 'qa' | 'cloze' | 'feynman';

const CARD_TYPES: { key: CardType; label: string; desc: string; icon: string }[] = [
  { key: 'qa', label: '问答卡', desc: '问题 / 答案', icon: 'chatbubble-outline' },
  { key: 'cloze', label: '填空卡', desc: '文字中挖空', icon: 'text-outline' },
  { key: 'feynman', label: '费曼卡', desc: '用自己的话解释', icon: 'bulb-outline' },
];

export default function NewCardScreen() {
  const { deckId } = useLocalSearchParams<{ deckId?: string }>();
  const colors = useThemeColor();
  const { decks, preferredLevel } = useStore();

  const [cardType, setCardType] = useState<CardType>('qa');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [hint, setHint] = useState('');
  const [tags, setTags] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [selectedDeckId, setSelectedDeckId] = useState(deckId ?? decks[0]?.id ?? '');
  const [level, setLevel] = useState<DifficultyLevel>(preferredLevel);
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [showDeckPicker, setShowDeckPicker] = useState(false);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId);
  const backRef = useRef<TextInput>(null);

  /* ── Cloze helper: wrap selected text with _____ ── */
  function handleClozeWrap() {
    const words = front.split(' ');
    if (words.length < 2) {
      Alert.alert('提示', '请先在「正面」输入至少两个词再点击挖空');
      return;
    }
    const mid = Math.floor(words.length / 2);
    const cloze = [...words.slice(0, mid), '_____', ...words.slice(mid + 1)].join(' ');
    setFront(cloze);
    setBack(front); // original goes to back as answer
  }

  /* ── Pick image (DCT dual coding) ── */
  async function pickImage() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('权限不足', '需要相册权限才能添加图片');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
      aspect: [4, 3],
    });
    if (!result.canceled) {
      setImageUri(result.assets[0].uri);
    }
  }

  /* ── AI generate back from front ── */
  async function handleAiGenerate() {
    if (!front.trim()) {
      Alert.alert('提示', '请先填写卡片正面（问题），再用 AI 生成答案');
      return;
    }
    setAiLoading(true);
    try {
      const data = await aiApi.generateBack({
        front: front.trim(),
        level,
        card_type: cardType,
      });
      setBack(data.back ?? '');
      if (data.hint) setHint(data.hint);
      if (data.tags?.length && !tags) setTags(data.tags.join(', '));
    } catch {
      Alert.alert('AI 暂不可用', '请手动填写答案，或检查后端 API 连接和 OPENAI_API_KEY 环境变量');
    } finally {
      setAiLoading(false);
    }
  }

  /* ── Save card ── */
  async function handleSave() {
    if (!front.trim()) {
      Alert.alert('提示', '请填写卡片正面');
      return;
    }
    if (!back.trim() && cardType !== 'feynman') {
      Alert.alert('提示', '请填写卡片背面');
      return;
    }
    if (!selectedDeckId) {
      Alert.alert('提示', '请选择一个学习本');
      return;
    }
    setSaving(true);
    try {
      const tagList = tags.split(/[,，\s]+/).filter(Boolean);
      const backContent = cardType === 'feynman'
        ? back || '（用自己的话解释后对照这张卡片）'
        : back;

      await cardApi.create({
        deck_id: selectedDeckId,
        front: front.trim(),
        back: backContent.trim(),
        image_uri: imageUri ?? undefined,
        tags: tagList,
        level,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      Alert.alert('保存失败', '请检查网络连接');
    } finally {
      setSaving(false);
    }
  }

  const frontPlaceholder =
    cardType === 'qa' ? '输入问题 / 提示词…' :
    cardType === 'cloze' ? '输入完整句子，点击「挖空」自动生成填空…' :
    '输入你要用费曼技巧理解的概念…';

  const backPlaceholder =
    cardType === 'feynman'
      ? '（可选）填写参考答案 / 标准解释，学习时对照用'
      : '输入答案 / 解释…';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        {/* Nav */}
        <View style={styles.nav}>
          <Pressable onPress={() => router.back()} style={styles.navBtn}>
            <Text style={[styles.navBtnText, { color: colors.primary }]}>取消</Text>
          </Pressable>
          <Text style={[styles.navTitle, { color: colors.label }]}>新建卡片</Text>
          <Pressable onPress={handleSave} disabled={saving} style={styles.navBtn}>
            {saving
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Text style={[styles.navBtnText, { color: colors.primary, fontWeight: '600' }]}>保存</Text>
            }
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Card type selector ─────────────────────── */}
          <SectionLabel label="卡片类型" colors={colors} />
          <View style={styles.typeRow}>
            {CARD_TYPES.map(({ key, label, desc, icon }) => {
              const active = cardType === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setCardType(key)}
                  style={[
                    styles.typeBtn,
                    {
                      backgroundColor: active ? colors.primary + '15' : colors.secondaryGroupedBackground,
                      borderColor: active ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  <Ionicons name={icon as any} size={20} color={active ? colors.primary : colors.secondaryLabel} />
                  <Text style={[styles.typeBtnLabel, { color: active ? colors.primary : colors.label }]}>
                    {label}
                  </Text>
                  <Text style={[styles.typeBtnDesc, { color: colors.secondaryLabel }]}>{desc}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* ── Deck selector ──────────────────────────── */}
          <SectionLabel label="所属学习本" colors={colors} />
          <Pressable
            onPress={() => setShowDeckPicker(!showDeckPicker)}
            style={[styles.deckPickerBtn, { backgroundColor: colors.secondaryGroupedBackground }]}
          >
            {selectedDeck ? (
              <View style={styles.deckPickerInner}>
                <Text style={styles.deckPickerEmoji}>{selectedDeck.coverEmoji}</Text>
                <Text style={[styles.deckPickerTitle, { color: colors.label }]}>{selectedDeck.title}</Text>
                <LevelBadge level={selectedDeck.level} size="sm" />
              </View>
            ) : (
              <Text style={[styles.deckPickerPlaceholder, { color: colors.tertiaryLabel }]}>
                选择学习本…
              </Text>
            )}
            <Ionicons
              name={showDeckPicker ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={colors.secondaryLabel}
            />
          </Pressable>

          {showDeckPicker && (
            <View style={[styles.deckPickerList, { backgroundColor: colors.secondaryGroupedBackground }]}>
              {decks.map((d, idx) => (
                <React.Fragment key={d.id}>
                  <Pressable
                    style={styles.deckPickerItem}
                    onPress={() => {
                      setSelectedDeckId(d.id);
                      setLevel(d.level);
                      setShowDeckPicker(false);
                    }}
                  >
                    <Text style={styles.deckPickerItemEmoji}>{d.coverEmoji}</Text>
                    <Text style={[styles.deckPickerItemTitle, { color: colors.label }]}>{d.title}</Text>
                    {selectedDeckId === d.id && (
                      <Ionicons name="checkmark" size={16} color={colors.primary} />
                    )}
                  </Pressable>
                  {idx < decks.length - 1 && (
                    <View style={[styles.divider, { backgroundColor: colors.separator, marginLeft: 52 }]} />
                  )}
                </React.Fragment>
              ))}
            </View>
          )}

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

          {/* ── Front (question) ───────────────────────── */}
          <View style={styles.frontLabelRow}>
            <SectionLabel label="正面（问题）" colors={colors} />
            {cardType === 'cloze' && (
              <Pressable onPress={handleClozeWrap} style={[styles.clozeBtn, { backgroundColor: colors.purple + '18' }]}>
                <Ionicons name="cut-outline" size={13} color={colors.purple} />
                <Text style={[styles.clozeBtnText, { color: colors.purple }]}>自动挖空</Text>
              </Pressable>
            )}
          </View>
          <View style={[styles.textAreaWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <TextInput
              style={[styles.textArea, { color: colors.label }]}
              placeholder={frontPlaceholder}
              placeholderTextColor={colors.tertiaryLabel}
              value={front}
              onChangeText={setFront}
              multiline
              numberOfLines={4}
              returnKeyType="next"
              onSubmitEditing={() => backRef.current?.focus()}
              textAlignVertical="top"
            />
          </View>

          {/* ── Back (answer) ──────────────────────────── */}
          <View style={styles.backLabelRow}>
            <SectionLabel label={cardType === 'feynman' ? '参考答案（可选）' : '背面（答案）'} colors={colors} />
            <Pressable
              onPress={handleAiGenerate}
              disabled={aiLoading}
              style={[styles.aiBtn, { backgroundColor: colors.blue + '15' }]}
            >
              {aiLoading
                ? <ActivityIndicator size="small" color={colors.blue} />
                : <Ionicons name="sparkles" size={13} color={colors.blue} />
              }
              <Text style={[styles.aiBtnText, { color: colors.blue }]}>AI 生成</Text>
            </Pressable>
          </View>
          <View style={[styles.textAreaWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <TextInput
              ref={backRef}
              style={[styles.textArea, { color: colors.label }]}
              placeholder={backPlaceholder}
              placeholderTextColor={colors.tertiaryLabel}
              value={back}
              onChangeText={setBack}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
            />
          </View>

          {/* ── Image (DCT) ────────────────────────────── */}
          <SectionLabel
            label={`图片关联${level !== 'simple' ? '（中/高级推荐）' : '（可选）'}`}
            colors={colors}
          />
          {imageUri ? (
            <View style={styles.imagePreviewWrap}>
              <Image source={{ uri: imageUri }} style={styles.imagePreview} resizeMode="cover" />
              <Pressable
                onPress={() => setImageUri(null)}
                style={[styles.imageRemove, { backgroundColor: colors.red }]}
              >
                <Ionicons name="close" size={14} color="#fff" />
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={pickImage}
              style={[styles.imagePicker, { backgroundColor: colors.secondaryGroupedBackground, borderColor: colors.separator }]}
            >
              <Ionicons name="image-outline" size={28} color={colors.secondaryLabel} />
              <Text style={[styles.imagePickerText, { color: colors.secondaryLabel }]}>
                添加图片（双重编码 DCT）
              </Text>
              <Text style={[styles.imagePickerSub, { color: colors.tertiaryLabel }]}>
                图文配合可提升记忆效果约 40%
              </Text>
            </Pressable>
          )}

          {/* ── Hint ───────────────────────────────────── */}
          <SectionLabel label="提示（可选）" colors={colors} />
          <View style={[styles.hintWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <Ionicons name="bulb-outline" size={16} color={colors.yellow} />
            <TextInput
              style={[styles.hintInput, { color: colors.label }]}
              placeholder="给自己一个思考方向的提示…"
              placeholderTextColor={colors.tertiaryLabel}
              value={hint}
              onChangeText={setHint}
              returnKeyType="next"
            />
          </View>

          {/* ── Tags ───────────────────────────────────── */}
          <SectionLabel label="标签（逗号分隔）" colors={colors} />
          <View style={[styles.hintWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <Ionicons name="pricetag-outline" size={16} color={colors.secondaryLabel} />
            <TextInput
              style={[styles.hintInput, { color: colors.label }]}
              placeholder="例：数学, 函数, 高考…"
              placeholderTextColor={colors.tertiaryLabel}
              value={tags}
              onChangeText={setTags}
              returnKeyType="done"
            />
          </View>

          {/* ── Preview card ───────────────────────────── */}
          {front.trim() !== '' && (
            <View style={styles.previewSection}>
              <SectionLabel label="预览" colors={colors} />
              <View style={[styles.previewCard, { backgroundColor: colors.cardBackground, borderColor: colors.separator }]}>
                <Text style={[styles.previewLabel, { color: colors.secondaryLabel }]}>正面</Text>
                <Text style={[styles.previewFront, { color: colors.label }]}>{front}</Text>
                {back.trim() !== '' && (
                  <>
                    <View style={[styles.divider, { backgroundColor: colors.separator, marginVertical: 12 }]} />
                    <Text style={[styles.previewLabel, { color: colors.secondaryLabel }]}>背面</Text>
                    <Text style={[styles.previewBack, { color: colors.label }]}>{back}</Text>
                  </>
                )}
              </View>
            </View>
          )}

          <View style={{ height: 80 }} />
        </ScrollView>

        {/* Sticky save button */}
        <View style={[styles.saveBar, { backgroundColor: colors.groupedBackground, borderTopColor: colors.separator }]}>
          <Pressable
            onPress={handleSave}
            disabled={saving || !front.trim()}
            style={({ pressed }) => [
              styles.saveBtn,
              {
                backgroundColor: front.trim() ? colors.primary : colors.fill,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            {saving
              ? <ActivityIndicator color="#fff" />
              : <Text style={[styles.saveBtnText, { color: front.trim() ? '#fff' : colors.tertiaryLabel }]}>
                  保存卡片
                </Text>
            }
          </Pressable>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function SectionLabel({ label, colors }: { label: string; colors: any }) {
  return (
    <Text style={[styles.sectionLabel, { color: colors.secondaryLabel }]}>{label}</Text>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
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

  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },

  sectionLabel: {
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 8,
    marginTop: 16,
    marginLeft: 2,
  },

  typeRow: { flexDirection: 'row', gap: 8 },
  typeBtn: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  typeBtnLabel: { fontSize: 13, fontWeight: '600' },
  typeBtnDesc: { fontSize: 11, textAlign: 'center' },

  deckPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    padding: 14,
  },
  deckPickerInner: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  deckPickerEmoji: { fontSize: 20 },
  deckPickerTitle: { fontSize: 15, flex: 1 },
  deckPickerPlaceholder: { flex: 1, fontSize: 15 },
  deckPickerList: {
    borderRadius: 14,
    marginTop: 4,
    overflow: 'hidden',
  },
  deckPickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 10,
  },
  deckPickerItemEmoji: { fontSize: 20 },
  deckPickerItemTitle: { flex: 1, fontSize: 15 },

  levelRow: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 8,
    gap: 8,
  },
  levelChip: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1.5,
    padding: 8,
    alignItems: 'center',
  },

  frontLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 8,
  },
  clozeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 100,
  },
  clozeBtnText: { fontSize: 12, fontWeight: '500' },

  backLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 8,
  },
  aiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 100,
  },
  aiBtnText: { fontSize: 12, fontWeight: '500' },

  textAreaWrap: { borderRadius: 14, padding: 14 },
  textArea: { fontSize: 15, lineHeight: 22, minHeight: 100 },

  imagePreviewWrap: { position: 'relative', alignSelf: 'flex-start' },
  imagePreview: { width: '100%', height: 160, borderRadius: 14 },
  imageRemove: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePicker: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderStyle: 'dashed',
  },
  imagePickerText: { fontSize: 14, fontWeight: '500' },
  imagePickerSub: { fontSize: 12 },

  hintWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  hintInput: { flex: 1, fontSize: 14 },

  divider: { height: StyleSheet.hairlineWidth },

  previewSection: { marginTop: 4 },
  previewCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
  },
  previewLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 },
  previewFront: { fontSize: 17, fontWeight: '600', lineHeight: 24 },
  previewBack: { fontSize: 14, lineHeight: 20 },

  saveBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  saveBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveBtnText: { fontSize: 16, fontWeight: '600' },
});
