import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
  ActivityIndicator, Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store/useStore';
import { knowledgeApi } from '../services/api';

interface Chunk {
  id: string; index: number; title: string;
  content: string; keywords: string[]; summary: string;
}

export default function ReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { decks } = useStore();
  const deck = decks.find((d) => d.id === id);

  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentChunk, setCurrentChunk] = useState(0);
  const [showKeywords, setShowKeywords] = useState(true);

  useEffect(() => {
    if (!deck) return;
    loadChunks();
  }, [deck]);

  const loadChunks = async () => {
    if (!deck) return;
    setLoading(true);
    try {
      const text = deck.title + '\n' + (deck.subject || '');
      const res = await knowledgeApi.chunk(text, deck.subject, 15);
      setChunks(res.chunks);
    } catch {
      // fallback: show deck info
    } finally {
      setLoading(false);
    }
  };

  const handleRate = (rating: 'familiar' | 'vague' | 'forgot') => {
    if (currentChunk < chunks.length - 1) {
      setCurrentChunk((p) => p + 1);
    } else {
      router.back();
    }
  };

  if (!deck) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={styles.errorText}>文档未找到</Text>
      </SafeAreaView>
    );
  }

  const chunk = chunks[currentChunk];

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color="#333" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>{deck.title}</Text>
        <Pressable style={styles.moreBtn}>
          <Ionicons name="ellipsis-horizontal" size={20} color="#333" />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#6B5CE7" />
          <Text style={styles.loadingText}>正在分析文档...</Text>
        </View>
      ) : chunks.length === 0 ? (
        <View style={styles.loadingWrap}>
          <Ionicons name="document-text-outline" size={48} color="#ddd" />
          <Text style={styles.loadingText}>暂无内容可展示</Text>
        </View>
      ) : (
        <>
          {/* Reading content */}
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {/* Section title */}
            <Text style={styles.sectionTitle}>{chunk.title}</Text>

            {/* Content with underlined keywords */}
            <KeywordText
              content={chunk.content}
              keywords={chunk.keywords}
              showKeywords={showKeywords}
            />

            {/* Progress indicator */}
            <View style={styles.progressRow}>
              <Text style={styles.progressText}>
                {currentChunk + 1} / {chunks.length}
              </Text>
            </View>
          </ScrollView>

          {/* Eye toggle + Bottom rating bar */}
          <View style={styles.bottomArea}>
            <Pressable
              onPress={() => setShowKeywords(!showKeywords)}
              style={styles.eyeBtn}
            >
              <Ionicons
                name={showKeywords ? 'eye' : 'eye-off'}
                size={22}
                color="#999"
              />
            </Pressable>

            <View style={styles.ratingBar}>
              <Pressable
                onPress={() => handleRate('familiar')}
                style={[styles.rateBtn, { backgroundColor: '#4A90D9' }]}
              >
                <Text style={styles.rateBtnText}>熟悉</Text>
              </Pressable>
              <Pressable
                onPress={() => handleRate('vague')}
                style={[styles.rateBtn, { backgroundColor: '#F5A623' }]}
              >
                <Text style={styles.rateBtnText}>模糊</Text>
              </Pressable>
              <Pressable
                onPress={() => handleRate('forgot')}
                style={[styles.rateBtn, { backgroundColor: '#FF6B6B' }]}
              >
                <Text style={styles.rateBtnText}>忘记</Text>
              </Pressable>
            </View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function KeywordText({ content, keywords, showKeywords }: { content: string; keywords: string[]; showKeywords: boolean }) {
  if (!keywords || keywords.length === 0) {
    return <Text style={styles.bodyText}>{content}</Text>;
  }

  const parts: Array<{ text: string; isKeyword: boolean }> = [];
  let remaining = content;

  while (remaining.length > 0) {
    let earliest = -1;
    let matchedKw = '';

    for (const kw of keywords) {
      const idx = remaining.indexOf(kw);
      if (idx !== -1 && (earliest === -1 || idx < earliest)) {
        earliest = idx;
        matchedKw = kw;
      }
    }

    if (earliest === -1) {
      parts.push({ text: remaining, isKeyword: false });
      break;
    }

    if (earliest > 0) {
      parts.push({ text: remaining.slice(0, earliest), isKeyword: false });
    }
    parts.push({ text: matchedKw, isKeyword: true });
    remaining = remaining.slice(earliest + matchedKw.length);
  }

  return (
    <Text style={styles.bodyText}>
      {parts.map((part, i) =>
        part.isKeyword ? (
          <Text
            key={i}
            style={[
              styles.keywordSpan,
              !showKeywords && styles.keywordHidden,
            ]}
          >
            {showKeywords ? part.text : '______'}
          </Text>
        ) : (
          <Text key={i}>{part.text}</Text>
        )
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  errorText: { textAlign: 'center', marginTop: 100, color: '#999', fontSize: 16 },

  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#f0f0f0' },
  backBtn: { padding: 8 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: '#1a1a1a' },
  moreBtn: { padding: 8 },

  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { fontSize: 14, color: '#999' },

  scroll: { flex: 1 },
  scrollContent: { padding: 24, paddingBottom: 40 },

  sectionTitle: { fontSize: 22, fontWeight: '700', color: '#1a1a1a', marginBottom: 20, lineHeight: 30 },

  bodyText: { fontSize: 16, lineHeight: 28, color: '#333', letterSpacing: 0.3 },

  keywordSpan: { textDecorationLine: 'underline', textDecorationColor: '#6B5CE7', color: '#1a1a1a', fontWeight: '500' },
  keywordHidden: { textDecorationLine: 'none', backgroundColor: '#f0f0f0', color: '#f0f0f0', borderRadius: 4 },

  progressRow: { marginTop: 30, alignItems: 'center' },
  progressText: { fontSize: 13, color: '#bbb' },

  bottomArea: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#f0f0f0', paddingBottom: Platform.OS === 'ios' ? 24 : 12 },
  eyeBtn: { alignSelf: 'flex-end', padding: 12, marginRight: 12 },

  ratingBar: { flexDirection: 'row', paddingHorizontal: 16, gap: 10 },
  rateBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  rateBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
