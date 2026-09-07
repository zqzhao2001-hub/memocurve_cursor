import React, { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
  TextInput, ActivityIndicator, Platform,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../hooks/useThemeColor';
import { knowledgeApi } from '../services/api';
import { ttsService } from '../services/tts';

type Mode = 'chunks' | 'cloze' | 'listen' | 'mindmap' | 'quiz';

interface Chunk {
  id: string; index: number; title: string;
  content: string; keywords: string[]; summary: string;
}

interface QuizItem {
  type: string; question: string; options?: string[];
  answer: string; explanation: string;
}

export default function KnowledgeScreen() {
  const colors = useThemeColor();
  const [inputText, setInputText] = useState('');
  const [subject, setSubject] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>('chunks');

  // Data states
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [outline, setOutline] = useState<Array<{ title: string; children: string[] }>>([]);
  const [mindmap, setMindmap] = useState<{ center: string; branches: Array<{ label: string; children: string[] }> } | null>(null);
  const [quiz, setQuiz] = useState<QuizItem[]>([]);
  const [clozeVisible, setClozeVisible] = useState<Record<string, boolean>>({});
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsPlaying, setTtsPlaying] = useState<string | null>(null);

  // Paste support
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handlePaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text/plain');
      if (text && text.length > 50 && !inputText) {
        setInputText(text);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [inputText]);

  const handleChunk = useCallback(async () => {
    if (inputText.trim().length < 20) return;
    setLoading(true);
    try {
      const res = await knowledgeApi.chunk(inputText, subject);
      setChunks(res.chunks);
      setOutline(res.outline);
      setMode('chunks');
    } catch (e: any) {
      if (Platform.OS === 'web') window.alert?.(`分块失败: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [inputText, subject]);

  const handleMindmap = useCallback(async () => {
    setLoading(true);
    try {
      const res = await knowledgeApi.mindmap(inputText, subject);
      setMindmap(res);
      setMode('mindmap');
    } catch (e: any) {
      if (Platform.OS === 'web') window.alert?.(`导图生成失败: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [inputText, subject]);

  const handleQuiz = useCallback(async () => {
    if (chunks.length === 0) return;
    setLoading(true);
    try {
      const res = await knowledgeApi.quiz(chunks, 5);
      setQuiz(res.questions);
      setMode('quiz');
    } catch (e: any) {
      if (Platform.OS === 'web') window.alert?.(`出题失败: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [chunks]);

  const toggleCloze = (chunkId: string) => {
    setClozeVisible((prev) => ({ ...prev, [chunkId]: !prev[chunkId] }));
  };

  const playChunkTTS = (chunk: Chunk) => {
    if (ttsPlaying === chunk.id) {
      ttsService.stop();
      setTtsPlaying(null);
    } else {
      ttsService.speak(chunk.content, ttsRate, () => setTtsPlaying(null));
      setTtsPlaying(chunk.id);
    }
  };

  const playAllTTS = () => {
    if (ttsPlaying === 'all') {
      ttsService.stop();
      setTtsPlaying(null);
      return;
    }
    const allText = chunks.map((c) => `${c.title}。${c.content}`).join('\n');
    ttsService.speak(allText, ttsRate, () => setTtsPlaying(null));
    setTtsPlaying('all');
  };

  const mergeChunks = (indexA: number, indexB: number) => {
    setChunks((prev) => {
      const copy = [...prev];
      const a = copy[indexA];
      const b = copy[indexB];
      const merged: Chunk = {
        ...a,
        content: a.content + '\n' + b.content,
        keywords: [...new Set([...a.keywords, ...b.keywords])].slice(0, 6),
        summary: a.summary,
      };
      copy.splice(indexA, 2, merged);
      return copy.map((c, i) => ({ ...c, index: i, id: `chunk_${i}` }));
    });
  };

  const splitChunk = (index: number) => {
    setChunks((prev) => {
      const chunk = prev[index];
      const mid = Math.floor(chunk.content.length / 2);
      const breakAt = chunk.content.indexOf('\n', mid - 20);
      const splitPos = breakAt > 0 ? breakAt : mid;
      const partA: Chunk = { ...chunk, content: chunk.content.slice(0, splitPos).trim() };
      const partB: Chunk = { ...chunk, id: `chunk_new_${Date.now()}`, title: chunk.title + ' (续)', content: chunk.content.slice(splitPos).trim() };
      const copy = [...prev];
      copy.splice(index, 1, partA, partB);
      return copy.map((c, i) => ({ ...c, index: i, id: `chunk_${i}` }));
    });
  };

  const removeKeyword = (chunkIndex: number, kwIndex: number) => {
    setChunks((prev) => {
      const copy = [...prev];
      copy[chunkIndex] = { ...copy[chunkIndex], keywords: copy[chunkIndex].keywords.filter((_, i) => i !== kwIndex) };
      return copy;
    });
  };

  const addKeywordPrompt = (chunkIndex: number) => {
    if (Platform.OS === 'web') {
      const kw = window.prompt?.('输入关键词');
      if (kw && kw.trim()) {
        setChunks((prev) => {
          const copy = [...prev];
          copy[chunkIndex] = { ...copy[chunkIndex], keywords: [...copy[chunkIndex].keywords, kw.trim()] };
          return copy;
        });
      }
    }
  };

  const hasData = chunks.length > 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* Nav */}
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
        </Pressable>
        <Text style={[styles.navTitle, { color: colors.label }]}>智能分块</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {/* Input area */}
        {!hasData && (
          <View style={styles.inputSection}>
            <TextInput
              style={[styles.subjectInput, { color: colors.label, borderColor: colors.separator, backgroundColor: colors.secondaryGroupedBackground }]}
              placeholder="学科/主题（可选）"
              placeholderTextColor={colors.tertiaryLabel}
              value={subject}
              onChangeText={setSubject}
            />
            <TextInput
              style={[styles.textArea, { color: colors.label, borderColor: colors.separator, backgroundColor: colors.secondaryGroupedBackground }]}
              placeholder="粘贴或输入需要学习的文本内容…"
              placeholderTextColor={colors.tertiaryLabel}
              value={inputText}
              onChangeText={setInputText}
              multiline
              textAlignVertical="top"
            />
            <Pressable
              onPress={handleChunk}
              disabled={loading || inputText.trim().length < 20}
              style={[styles.actionBtn, { backgroundColor: inputText.trim().length >= 20 ? colors.primary : colors.fill }]}
            >
              {loading ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="sparkles" size={16} color="#fff" />
                  <Text style={styles.actionBtnText}>AI 智能分块</Text>
                </>
              )}
            </Pressable>
          </View>
        )}

        {/* Mode tabs */}
        {hasData && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.modeTabScroll}>
              {([
                { key: 'chunks', label: '知识块', icon: 'layers-outline' },
                { key: 'cloze', label: '挖空背诵', icon: 'eye-off-outline' },
                { key: 'listen', label: '听觉强化', icon: 'headset-outline' },
                { key: 'mindmap', label: '思维导图', icon: 'git-network-outline' },
                { key: 'quiz', label: 'AI出题', icon: 'help-circle-outline' },
              ] as const).map((tab) => (
                <Pressable
                  key={tab.key}
                  onPress={() => {
                    if (tab.key === 'mindmap' && !mindmap) handleMindmap();
                    else if (tab.key === 'quiz' && quiz.length === 0) handleQuiz();
                    else setMode(tab.key as Mode);
                  }}
                  style={[styles.modeTab, { backgroundColor: mode === tab.key ? colors.primary : colors.fill }]}
                >
                  <Ionicons name={tab.icon as any} size={14} color={mode === tab.key ? '#fff' : colors.secondaryLabel} />
                  <Text style={[styles.modeTabText, { color: mode === tab.key ? '#fff' : colors.secondaryLabel }]}>
                    {tab.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {loading && (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loadingText, { color: colors.secondaryLabel }]}>AI 正在处理…</Text>
              </View>
            )}

            {/* Chunks view */}
            {!loading && mode === 'chunks' && chunks.map((chunk, ci) => (
              <View key={chunk.id} style={[styles.chunkCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
                <View style={styles.chunkHeader}>
                  <View style={[styles.chunkBadge, { backgroundColor: colors.primary + '20' }]}>
                    <Text style={[styles.chunkBadgeText, { color: colors.primary }]}>{chunk.index + 1}</Text>
                  </View>
                  <Text style={[styles.chunkTitle, { color: colors.label }]}>{chunk.title}</Text>
                  <View style={styles.chunkActions}>
                    {ci > 0 && (
                      <Pressable onPress={() => mergeChunks(ci - 1, ci)} style={styles.chunkActionBtn}>
                        <Ionicons name="git-merge-outline" size={14} color={colors.secondaryLabel} />
                      </Pressable>
                    )}
                    <Pressable onPress={() => splitChunk(ci)} style={styles.chunkActionBtn}>
                      <Ionicons name="cut-outline" size={14} color={colors.secondaryLabel} />
                    </Pressable>
                  </View>
                </View>
                <Text style={[styles.chunkContent, { color: colors.secondaryLabel }]} numberOfLines={4}>
                  {chunk.content}
                </Text>
                <View style={styles.keywordRow}>
                  {chunk.keywords.map((kw, i) => (
                    <Pressable key={i} onPress={() => removeKeyword(ci, i)} style={[styles.keyword, { backgroundColor: colors.orange + '18' }]}>
                      <Text style={[styles.keywordText, { color: colors.orange }]}>{kw} ×</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => addKeywordPrompt(ci)} style={[styles.keyword, { backgroundColor: colors.fill }]}>
                    <Text style={[styles.keywordText, { color: colors.tertiaryLabel }]}>+ 添加</Text>
                  </Pressable>
                </View>
              </View>
            ))}

            {/* Cloze view */}
            {!loading && mode === 'cloze' && chunks.map((chunk) => {
              const hidden = !clozeVisible[chunk.id];
              const clozeText = hidden
                ? chunk.keywords.reduce((t, kw) => t.replace(kw, '______'), chunk.content)
                : chunk.content;
              return (
                <Pressable
                  key={chunk.id}
                  onPress={() => toggleCloze(chunk.id)}
                  style={[styles.chunkCard, { backgroundColor: colors.secondaryGroupedBackground }]}
                >
                  <Text style={[styles.chunkTitle, { color: colors.label, marginBottom: 8 }]}>
                    {chunk.title}
                  </Text>
                  <Text style={[styles.clozeText, { color: colors.label }]}>
                    {clozeText}
                  </Text>
                  <Text style={[styles.clozeHint, { color: colors.tertiaryLabel }]}>
                    {hidden ? '点击显示答案' : '点击隐藏关键词'}
                  </Text>
                </Pressable>
              );
            })}

            {/* Listen mode */}
            {!loading && mode === 'listen' && (
              <View style={[styles.chunkCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
                <Text style={[styles.chunkTitle, { color: colors.label, marginBottom: 12 }]}>
                  听觉强化
                </Text>
                <View style={styles.ttsControls}>
                  <Pressable onPress={playAllTTS} style={[styles.ttsBtn, { backgroundColor: ttsPlaying === 'all' ? colors.red : colors.primary }]}>
                    <Ionicons name={ttsPlaying === 'all' ? 'stop' : 'play'} size={16} color="#fff" />
                    <Text style={styles.ttsBtnText}>{ttsPlaying === 'all' ? '停止' : '全文朗读'}</Text>
                  </Pressable>
                  <View style={styles.ttsRateRow}>
                    {[0.75, 1.0, 1.25, 1.5, 2.0].map((r) => (
                      <Pressable
                        key={r}
                        onPress={() => setTtsRate(r)}
                        style={[styles.ttsRateBtn, { backgroundColor: ttsRate === r ? colors.primary : colors.fill }]}
                      >
                        <Text style={{ color: ttsRate === r ? '#fff' : colors.secondaryLabel, fontSize: 12, fontWeight: '500' }}>
                          {r}x
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                {chunks.map((chunk) => (
                  <Pressable
                    key={chunk.id}
                    onPress={() => playChunkTTS(chunk)}
                    style={[styles.ttsItem, { borderColor: colors.separator, backgroundColor: ttsPlaying === chunk.id ? colors.primary + '10' : 'transparent' }]}
                  >
                    <Ionicons
                      name={ttsPlaying === chunk.id ? 'volume-high' : 'volume-medium-outline'}
                      size={18}
                      color={ttsPlaying === chunk.id ? colors.primary : colors.secondaryLabel}
                    />
                    <Text style={[styles.ttsItemText, { color: colors.label }]} numberOfLines={1}>
                      {chunk.title}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {/* Mindmap view */}
            {!loading && mode === 'mindmap' && mindmap && (
              <View style={[styles.mindmapCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
                <View style={[styles.mindmapCenter, { backgroundColor: colors.primary }]}>
                  <Text style={styles.mindmapCenterText}>{mindmap.center}</Text>
                </View>
                {mindmap.branches.map((branch, i) => (
                  <View key={i} style={styles.branch}>
                    <View style={[styles.branchLabel, { backgroundColor: colors.blue + '20' }]}>
                      <Text style={[styles.branchLabelText, { color: colors.blue }]}>{branch.label}</Text>
                    </View>
                    <View style={styles.branchChildren}>
                      {branch.children.map((child, j) => (
                        <View key={j} style={[styles.branchChild, { backgroundColor: colors.fill }]}>
                          <Text style={[styles.branchChildText, { color: colors.label }]}>{child}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Quiz view */}
            {!loading && mode === 'quiz' && quiz.map((q, i) => (
              <QuizCard key={i} item={q} index={i} colors={colors} />
            ))}

            {/* Reset button */}
            <Pressable
              onPress={() => { setChunks([]); setMindmap(null); setQuiz([]); setInputText(''); }}
              style={[styles.resetBtn, { borderColor: colors.separator }]}
            >
              <Ionicons name="refresh-outline" size={16} color={colors.secondaryLabel} />
              <Text style={[styles.resetBtnText, { color: colors.secondaryLabel }]}>重新输入</Text>
            </Pressable>
          </>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function QuizCard({ item, index, colors }: { item: QuizItem; index: number; colors: any }) {
  const [revealed, setRevealed] = useState(false);
  const typeLabel = { choice: '选择题', fill: '填空题', judge: '判断题' }[item.type] || '题目';

  return (
    <View style={[styles.chunkCard, { backgroundColor: colors.secondaryGroupedBackground }]}>
      <View style={styles.chunkHeader}>
        <View style={[styles.chunkBadge, { backgroundColor: colors.green + '20' }]}>
          <Text style={[styles.chunkBadgeText, { color: colors.green }]}>{index + 1}</Text>
        </View>
        <Text style={[styles.quizType, { color: colors.secondaryLabel }]}>{typeLabel}</Text>
      </View>
      <Text style={[styles.quizQuestion, { color: colors.label }]}>{item.question}</Text>
      {item.options && item.options.map((opt, i) => (
        <Text key={i} style={[styles.quizOption, { color: colors.secondaryLabel }]}>
          {String.fromCharCode(65 + i)}. {opt}
        </Text>
      ))}
      <Pressable onPress={() => setRevealed(!revealed)} style={[styles.revealBtn, { backgroundColor: colors.primary + '15' }]}>
        <Text style={[styles.revealBtnText, { color: colors.primary }]}>
          {revealed ? '隐藏答案' : '查看答案'}
        </Text>
      </Pressable>
      {revealed && (
        <View style={[styles.answerBox, { backgroundColor: colors.green + '10' }]}>
          <Text style={[styles.answerText, { color: colors.green }]}>答案：{item.answer}</Text>
          {item.explanation && (
            <Text style={[styles.explanationText, { color: colors.secondaryLabel }]}>{item.explanation}</Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 18, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8 },

  inputSection: { gap: 12 },
  subjectInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  textArea: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, minHeight: 200, lineHeight: 22 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, paddingVertical: 14 },
  actionBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },

  modeTabScroll: { flexGrow: 0, marginBottom: 12 },
  modeTab: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100, marginRight: 8 },
  modeTabText: { fontSize: 13, fontWeight: '500' },

  loadingWrap: { alignItems: 'center', paddingVertical: 40, gap: 12 },
  loadingText: { fontSize: 14 },

  chunkCard: { borderRadius: 14, padding: 16, marginBottom: 12, gap: 8 },
  chunkHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chunkActions: { flexDirection: 'row', gap: 4, marginLeft: 'auto' },
  chunkActionBtn: { width: 28, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  chunkBadge: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  chunkBadgeText: { fontSize: 12, fontWeight: '700' },
  chunkTitle: { fontSize: 15, fontWeight: '600', flex: 1 },
  chunkContent: { fontSize: 13, lineHeight: 20 },
  keywordRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  keyword: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  keywordText: { fontSize: 11, fontWeight: '500' },

  clozeText: { fontSize: 14, lineHeight: 22 },
  clozeHint: { fontSize: 11, textAlign: 'center', marginTop: 4 },

  mindmapCard: { borderRadius: 16, padding: 20, gap: 16, alignItems: 'center' },
  mindmapCenter: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 100 },
  mindmapCenterText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  branch: { width: '100%', gap: 8 },
  branchLabel: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  branchLabelText: { fontSize: 14, fontWeight: '600' },
  branchChildren: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 12 },
  branchChild: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  branchChildText: { fontSize: 12 },

  quizType: { fontSize: 12 },
  quizQuestion: { fontSize: 15, fontWeight: '500', lineHeight: 22 },
  quizOption: { fontSize: 14, lineHeight: 20, paddingLeft: 8 },
  revealBtn: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, marginTop: 4 },
  revealBtnText: { fontSize: 13, fontWeight: '500' },
  answerBox: { borderRadius: 8, padding: 10, marginTop: 4, gap: 4 },
  answerText: { fontSize: 13, fontWeight: '600' },
  explanationText: { fontSize: 12, lineHeight: 18 },

  resetBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderRadius: 12, paddingVertical: 12, marginTop: 16 },
  resetBtnText: { fontSize: 14 },

  ttsControls: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' },
  ttsBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100 },
  ttsBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  ttsRateRow: { flexDirection: 'row', gap: 6 },
  ttsRateBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100 },
  ttsItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, marginBottom: 8 },
  ttsItemText: { fontSize: 14, flex: 1 },
});
