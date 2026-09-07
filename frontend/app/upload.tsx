import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, SafeAreaView,
  TextInput, Alert, Animated, Easing, Platform,
} from 'react-native';
import { router } from 'expo-router';
import { useStore } from '../store/useStore';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../hooks/useThemeColor';
import { uploadApi, getBaseUrl } from '../services/api';

type ParseStatus = 'idle' | 'parsing' | 'done' | 'error';

interface PickedFile {
  name: string;
  type: string;
  uri: string;
  size: number;
  webFile?: File;  // web only: raw File object for FormData upload
}

export default function UploadScreen() {
  const colors = useThemeColor();
  const { loadData } = useStore();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [subject, setSubject] = useState('');
  const [selectedStage, setSelectedStage] = useState<number>(1);
  const [status, setStatus] = useState<ParseStatus>('idle');
  const [parsedCards, setParsedCards] = useState(0);
  const [parseProgress, setParseProgress] = useState(0);   // 0-100
  const [parsePhase, setParsePhase] = useState('准备中…'); // phase label

  // Animated values for the water-wave effect
  const waveAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  // Start the looping wave animation when parsing begins
  useEffect(() => {
    if (status === 'parsing') {
      Animated.loop(
        Animated.timing(waveAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.linear,
          useNativeDriver: false,
        }),
      ).start();
    } else {
      waveAnim.stopAnimation();
      waveAnim.setValue(0);
    }
  }, [status]);

  // Animate the progress bar width smoothly
  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: parseProgress,
      duration: 600,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, [parseProgress]);

  // Web: listen for paste (Ctrl+V / right-click paste) to add images
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: PickedFile[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const ext = file.type.split('/')[1] || 'png';
            imageFiles.push({
              name: `paste_${Date.now()}_${i}.${ext}`,
              type: file.type,
              uri: URL.createObjectURL(file),
              size: file.size,
              webFile: file,
            });
          }
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        setFiles((prev) => [...prev, ...imageFiles]);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, []);

  async function pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain'],
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (!result.canceled) {
      setFiles((prev) => [
        ...prev,
        ...result.assets.map((a) => ({
          name: a.name,
          type: a.mimeType ?? 'application/octet-stream',
          uri: a.uri,
          size: a.size ?? 0,
          webFile: (a as any).file ?? undefined,
        })),
      ]);
    }
  }

  async function pickImage() {
    const { status: permStatus } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permStatus !== 'granted') {
      Alert.alert('权限不足', '需要相册访问权限才能上传图片');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (!result.canceled) {
      setFiles((prev) => [
        ...prev,
        ...result.assets.map((a) => ({
          name: `image_${Date.now()}.jpg`,
          type: 'image/jpeg',
          uri: a.uri,
          size: a.fileSize ?? 0,
        })),
      ]);
    }
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function startParsing() {
    if (files.length === 0) return;
    setStatus('parsing');
    setParseProgress(2);
    setParsePhase('正在上传文件…');
    const subjectName = subject.trim() || files[0].name.replace(/\.[^.]+$/, '');
    let totalCards = 0;

    // Fake progress ticker — slowly advances progress even when backend is idle
    let fakeProgress = 2;
    const fakeTicker = setInterval(() => {
      fakeProgress += Math.random() * 1.5;
      if (fakeProgress > 90) fakeProgress = 90;
      setParseProgress((prev: number) => Math.max(prev, fakeProgress));
    }, 2000);

    try {
      for (const file of files) {
        const form = new FormData();
        if (file.webFile) {
          form.append('file', file.webFile);
        } else {
          form.append('file', { uri: file.uri, name: file.name, type: file.type } as any);
        }
        form.append('subject', subjectName);
        form.append('start_stage', String(selectedStage));

        const url = `${await getBaseUrl()}/upload`;
        const resp = await fetch(url, { method: 'POST', body: form });
        if (!resp.ok) throw new Error(`上传失败 (${resp.status}): ${await resp.text()}`);
        const uploadRes = await resp.json();

        const finalStatus = await uploadApi.pollUntilDone(
          uploadRes.source_id,
          (s) => {
            const real = s.progress ?? 0;
            fakeProgress = Math.max(fakeProgress, real);
            setParseProgress(fakeProgress);
            setParsePhase(s.phase ?? '解析中…');
          },
          800,
          300_000,
        );
        if (finalStatus.status === 'error') throw new Error('后端解析失败，请重试');
        totalCards += finalStatus.card_count ?? 0;
      }
      clearInterval(fakeTicker);
      setParseProgress(100);
      setParsePhase('完成！');
      setParsedCards(totalCards);
      setStatus('done');
      loadData().catch(() => {});
    } catch (e: any) {
      clearInterval(fakeTicker);
      setStatus('idle');
      setParseProgress(0);
      const msg = e?.message ?? '无法连接到后端，请确认后端已启动';
      if (typeof window !== 'undefined' && window.alert) {
        window.alert(`解析失败：${msg}`);
      } else {
        Alert.alert('解析失败', msg);
      }
    }
  }

  function fileIcon(type: string): string {
    if (type.includes('pdf')) return 'document-text';
    if (type.includes('word') || type.includes('document')) return 'document';
    if (type.includes('image')) return 'image';
    return 'document-outline';
  }

  function fileColor(type: string): string {
    if (type.includes('pdf')) return colors.red;
    if (type.includes('word') || type.includes('document')) return colors.blue;
    if (type.includes('image')) return colors.orange;
    return colors.secondaryLabel;
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  if (status === 'done') {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
        <View style={styles.doneContainer}>
          <View style={[styles.doneIcon, { backgroundColor: colors.green + '20' }]}>
            <Ionicons name="checkmark-circle" size={64} color={colors.green} />
          </View>
          <Text style={[styles.doneTitle, { color: colors.label }]}>解析完成！</Text>
          <Text style={[styles.doneDesc, { color: colors.secondaryLabel }]}>
            已生成 <Text style={{ color: colors.primary, fontWeight: '700' }}>{parsedCards}</Text> 张记忆卡片
          </Text>
          <Text style={[styles.doneSubDesc, { color: colors.secondaryLabel }]}>
            已按 SQ3R 框架拆解内容，同时生成初级 · 中级 · 高级三套卡片，可在学习中心按需选择难度复习
          </Text>
          <View style={styles.doneActions}>
            <Pressable
              style={[styles.doneBtn, { backgroundColor: colors.primary }]}
              onPress={() => router.replace('/session')}
            >
              <Text style={styles.doneBtnText}>立即开始学习</Text>
            </Pressable>
            <Pressable
              style={[styles.doneBtnSec, { borderColor: colors.separator }]}
              onPress={() => router.back()}
            >
              <Text style={[styles.doneBtnSecText, { color: colors.label }]}>返回首页</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* Nav bar */}
      <View style={styles.navBar}>
        <Pressable onPress={() => router.back()} style={styles.closeBtn}>
          <Ionicons name="close" size={22} color={colors.primary} />
        </Pressable>
        <Text style={[styles.navTitle, { color: colors.label }]}>上传内容</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* Upload area */}
        <View style={styles.uploadZoneRow}>
          <Pressable
            onPress={pickDocument}
            style={({ pressed }) => [
              styles.uploadZone,
              { backgroundColor: colors.secondaryGroupedBackground, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Ionicons name="cloud-upload-outline" size={32} color={colors.primary} />
            <Text style={[styles.uploadZoneTitle, { color: colors.label }]}>文档</Text>
            <Text style={[styles.uploadZoneSub, { color: colors.secondaryLabel }]}>PDF / Word / TXT</Text>
          </Pressable>
          <Pressable
            onPress={pickImage}
            style={({ pressed }) => [
              styles.uploadZone,
              { backgroundColor: colors.secondaryGroupedBackground, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Ionicons name="image-outline" size={32} color={colors.orange} />
            <Text style={[styles.uploadZoneTitle, { color: colors.label }]}>图片</Text>
            <Text style={[styles.uploadZoneSub, { color: colors.secondaryLabel }]}>
              JPG / PNG{'\n'}
              <Text style={{ fontSize: 11 }}>支持 Ctrl+V 粘贴</Text>
            </Text>
          </Pressable>
        </View>

        {/* Selected files */}
        {files.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.secondaryLabel }]}>
              已选择 {files.length} 个文件
            </Text>
            <View style={[styles.fileList, { backgroundColor: colors.secondaryGroupedBackground }]}>
              {files.map((f, idx) => (
                <React.Fragment key={idx}>
                  <View style={styles.fileRow}>
                    <View style={[styles.fileIconWrap, { backgroundColor: fileColor(f.type) + '18' }]}>
                      <Ionicons name={fileIcon(f.type) as any} size={20} color={fileColor(f.type)} />
                    </View>
                    <View style={styles.fileMeta}>
                      <Text style={[styles.fileName, { color: colors.label }]} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text style={[styles.fileSize, { color: colors.secondaryLabel }]}>
                        {formatSize(f.size)}
                      </Text>
                    </View>
                    <Pressable onPress={() => removeFile(idx)}>
                      <Ionicons name="close-circle" size={20} color={colors.secondaryLabel} />
                    </Pressable>
                  </View>
                  {idx < files.length - 1 && (
                    <View style={[styles.fileDivider, { backgroundColor: colors.separator }]} />
                  )}
                </React.Fragment>
              ))}
            </View>
          </View>
        )}

        {/* Subject input */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.secondaryLabel }]}>学科 / 主题名称</Text>
          <View style={[styles.inputWrap, { backgroundColor: colors.secondaryGroupedBackground }]}>
            <Ionicons name="book-outline" size={18} color={colors.secondaryLabel} />
            <TextInput
              style={[styles.input, { color: colors.label }]}
              placeholder="例：高中数学、英语词汇..."
              placeholderTextColor={colors.tertiaryLabel}
              value={subject}
              onChangeText={setSubject}
              returnKeyType="done"
            />
          </View>
        </View>

        {/* MemoProgressive™ stage selection */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.secondaryLabel }]}>起始学习阶段（可任选）</Text>
          <View style={[styles.allLevelsCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
            {STAGE_INFO.map((info, idx) => {
              const isSelected = selectedStage === info.stage;
              return (
                <React.Fragment key={info.stage}>
                  <Pressable
                    onPress={() => setSelectedStage(info.stage)}
                    style={[styles.levelPreviewRow, isSelected && { backgroundColor: info.color + '0D' }]}
                  >
                    <View style={[styles.levelPreviewIcon, { backgroundColor: info.color + '20' }]}>
                      <Text style={{ fontSize: 18 }}>{info.emoji}</Text>
                    </View>
                    <View style={styles.levelPreviewMeta}>
                      <View style={styles.levelPreviewTitleRow}>
                        <Text style={[styles.levelPreviewFormat, { color: isSelected ? info.color : colors.label }]}>
                          阶段{info.stage}：{info.name}
                        </Text>
                        {isSelected && (
                          <View style={[styles.defaultTag, { backgroundColor: info.color + '20' }]}>
                            <Text style={[styles.defaultTagText, { color: info.color }]}>
                              {info.stage === 1 ? '默认起点' : '已选择'}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.levelPreviewDesc, { color: colors.secondaryLabel }]}>{info.desc}</Text>
                    </View>
                    {isSelected
                      ? <Ionicons name="checkmark-circle" size={20} color={info.color} />
                      : <Ionicons name="radio-button-off" size={20} color={colors.tertiaryLabel} />
                    }
                  </Pressable>
                  {idx < STAGE_INFO.length - 1 && (
                    <View style={[styles.fileDivider, { backgroundColor: colors.separator }]} />
                  )}
                </React.Fragment>
              );
            })}
          </View>
        </View>

        {/* AI parsing info */}
        <View style={[styles.infoBox, { backgroundColor: colors.blue + '10', borderColor: colors.blue + '30' }]}>
          <Ionicons name="sparkles" size={16} color={colors.blue} />
          <Text style={[styles.infoText, { color: colors.blue }]}>
            MemoProgressive™：选择起始阶段后，卡片从该阶段开始学习，达标后自动晋级到下一阶段。
          </Text>
        </View>

        {/* Submit button / Water-wave progress bar */}
        {status === 'parsing' ? (
          <WaterProgressBar
            progress={parseProgress}
            phase={parsePhase}
            waveAnim={waveAnim}
            progressAnim={progressAnim}
            color={colors.primary}
          />
        ) : (
          <Pressable
            onPress={startParsing}
            disabled={files.length === 0}
            style={({ pressed }) => [
              styles.submitBtn,
              {
                backgroundColor: files.length === 0 ? colors.secondaryLabel : colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={styles.submitBtnText}>
              {files.length === 0
                ? '请先选择文件'
                : `解析 ${files.length} 个文件`}
            </Text>
          </Pressable>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Ocean Wave Progress Bar ──────────────────────────────────────────────────
interface WaterBarProps {
  progress: number;
  phase: string;
  waveAnim: Animated.Value;
  progressAnim: Animated.Value;
  color: string;
}

function WaterProgressBar({ progress, phase, waveAnim, progressAnim, color }: WaterBarProps) {
  const wave1 = useRef(new Animated.Value(0)).current;
  const wave2 = useRef(new Animated.Value(0)).current;
  const loopsStarted = useRef(false);

  useEffect(() => {
    if (loopsStarted.current) return;
    loopsStarted.current = true;

    Animated.loop(
      Animated.timing(wave1, {
        toValue: 1,
        duration: 2000,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    ).start();
    Animated.loop(
      Animated.timing(wave2, {
        toValue: 1,
        duration: 3000,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    ).start();
  }, []);

  const translateX1 = wave1.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -200],
  });
  const translateX2 = wave2.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -160],
  });

  const barWidthPct = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['2%', '100%'],
  });

  return (
    <View style={styles.waterContainer}>
      {/* Track */}
      <View style={[styles.waterTrack, { backgroundColor: color + '15' }]}>
        {/* Filled portion */}
        <Animated.View style={[styles.waterFill, { width: barWidthPct, backgroundColor: color }]}>
          {/* Wave layer 1 */}
          <Animated.View style={[styles.waveLayer, { transform: [{ translateX: translateX1 }] }]}>
            {Array.from({ length: 8 }).map((_, i) => (
              <View key={`w1-${i}`} style={[styles.waveBump, {
                left: i * 50,
                backgroundColor: 'rgba(255,255,255,0.2)',
                width: 50, height: 50, borderRadius: 25,
                top: -20,
              }]} />
            ))}
          </Animated.View>
          {/* Wave layer 2 (slower, different offset) */}
          <Animated.View style={[styles.waveLayer, { transform: [{ translateX: translateX2 }] }]}>
            {Array.from({ length: 8 }).map((_, i) => (
              <View key={`w2-${i}`} style={[styles.waveBump, {
                left: i * 40 + 20,
                backgroundColor: 'rgba(255,255,255,0.12)',
                width: 40, height: 40, borderRadius: 20,
                top: -14,
              }]} />
            ))}
          </Animated.View>
          {/* Shimmer highlight */}
          <Animated.View style={[styles.waveLayer, { transform: [{ translateX: translateX1 }] }]}>
            {Array.from({ length: 6 }).map((_, i) => (
              <View key={`s-${i}`} style={{
                position: 'absolute',
                left: i * 70 + 15,
                top: 20,
                width: 30,
                height: 4,
                borderRadius: 2,
                backgroundColor: 'rgba(255,255,255,0.25)',
              }} />
            ))}
          </Animated.View>
        </Animated.View>
      </View>

      {/* Labels */}
      <View style={styles.waterLabels}>
        <Text style={[styles.waterPhase, { color: '#fff' }]} numberOfLines={1}>
          {phase}
        </Text>
        <Text style={[styles.waterPct, { color: '#fff' }]}>
          {Math.round(progress)}%
        </Text>
      </View>
    </View>
  );
}

const STAGE_INFO = [
  { stage: 1, name: '识别', emoji: '📗', desc: '选择/判断，快速建立认知 · 3次Good+稳定≥7天自动晋级', color: '#34C759' },
  { stage: 2, name: '回忆', emoji: '✍️', desc: '完形填空，加深主动回忆 · 4次Good+稳定≥21天自动晋级', color: '#FF9500' },
  { stage: 3, name: '生成', emoji: '🧠', desc: '费曼技巧，深度掌握，永久维护', color: '#FF3B30' },
];

const styles = StyleSheet.create({
  safe: { flex: 1 },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: { fontSize: 17, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { padding: 16 },

  uploadZoneRow: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  uploadZone: {
    flex: 1,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  uploadZoneTitle: { fontSize: 16, fontWeight: '600' },
  uploadZoneSub: { fontSize: 12 },

  section: { marginBottom: 20 },
  sectionLabel: { fontSize: 13, marginBottom: 8, marginLeft: 4 },

  fileList: { borderRadius: 14, overflow: 'hidden' },
  fileRow: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  fileIconWrap: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  fileMeta: { flex: 1, gap: 2 },
  fileName: { fontSize: 14, fontWeight: '500' },
  fileSize: { fontSize: 12 },
  fileDivider: { height: StyleSheet.hairlineWidth, marginLeft: 60 },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  input: { flex: 1, fontSize: 15 },

  allLevelsCard: { borderRadius: 14, overflow: 'hidden' },
  levelPreviewRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  levelPreviewIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  levelPreviewMeta: { flex: 1, gap: 2 },
  levelPreviewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  levelPreviewFormat: { fontSize: 14, fontWeight: '600' },
  levelPreviewDesc: { fontSize: 12 },
  defaultTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  defaultTagText: { fontSize: 11, fontWeight: '600' },

  infoBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'flex-start',
    marginBottom: 24,
  },
  infoText: { flex: 1, fontSize: 13, lineHeight: 18 },

  submitBtn: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  submitBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },

  // Ocean wave progress bar
  waterContainer: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  waterTrack: {
    borderRadius: 14,
    height: 56,
    overflow: 'hidden',
    position: 'relative' as const,
  },
  waterFill: {
    position: 'absolute' as const,
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 14,
    overflow: 'hidden',
    minWidth: 60,
  },
  waveLayer: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: -400,
    bottom: 0,
    flexDirection: 'row' as const,
  },
  waveBump: {
    position: 'absolute' as const,
  },
  waterLabels: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    top: 0,
    height: 56,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 18,
  },
  waterPhase: {
    fontSize: 14,
    fontWeight: '600' as const,
    flex: 1,
    textShadowColor: 'rgba(0,0,0,0.15)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  waterPct: {
    fontSize: 16,
    fontWeight: '700' as const,
    marginLeft: 8,
    textShadowColor: 'rgba(0,0,0,0.15)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },

  doneContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  doneIcon: { width: 100, height: 100, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  doneTitle: { fontSize: 26, fontWeight: '700' },
  doneDesc: { fontSize: 17, textAlign: 'center' },
  doneSubDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  doneActions: { width: '100%', gap: 10, marginTop: 16 },
  doneBtn: { borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  doneBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  doneBtnSec: { borderRadius: 14, paddingVertical: 14, alignItems: 'center', borderWidth: 1 },
  doneBtnSecText: { fontSize: 16, fontWeight: '500' },
});
