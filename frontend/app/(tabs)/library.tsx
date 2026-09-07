import React, { useState, useRef, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
  TextInput, ActivityIndicator, Animated, Platform, UIManager,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../../hooks/useThemeColor';
import { useStore } from '../../store/useStore';
import { DeckCard } from '../../components/DeckCard';
import { DifficultyLevel, Deck } from '../../types';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type FilterLevel = 'all' | DifficultyLevel;
type ViewMode = 'card' | 'list';

const FILTER_LABELS: { key: FilterLevel; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'simple', label: '初级' },
  { key: 'medium', label: '中级' },
  { key: 'advanced', label: '高级' },
];

export default function LibraryScreen() {
  const colors = useThemeColor();
  const { decks, deleteDeck } = useStore();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterLevel>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('card');
  const [pendingDelete, setPendingDelete] = useState<Deck | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fadeAnims = useRef<Record<string, Animated.Value>>({}).current;

  const getAnim = useCallback((id: string) => {
    if (!fadeAnims[id]) fadeAnims[id] = new Animated.Value(1);
    return fadeAnims[id];
  }, [fadeAnims]);

  async function confirmDelete() {
    if (!pendingDelete) return;
    const deckId = pendingDelete.id;
    setPendingDelete(null);
    setDeletingId(deckId);
    const anim = getAnim(deckId);
    Animated.timing(anim, { toValue: 0, duration: 300, useNativeDriver: false }).start();
    setTimeout(async () => {
      try { await deleteDeck(deckId); } catch {}
      setDeletingId(null);
      delete fadeAnims[deckId];
    }, 320);
  }

  const filtered = decks.filter((d) => {
    const matchLevel = filter === 'all' || d.level === filter;
    const matchSearch =
      search === '' ||
      d.title.includes(search) ||
      d.subject.includes(search) ||
      d.tags.some((t) => t.includes(search));
    return matchLevel && matchSearch;
  });

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      {/* Nav bar */}
      <View style={styles.navBar}>
        <Text style={[styles.navTitle, { color: colors.label }]}>资料库</Text>
        <View style={styles.navRight}>
          <Pressable
            onPress={() => setViewMode(viewMode === 'card' ? 'list' : 'card')}
            style={[styles.navIconBtn, { backgroundColor: colors.fill }]}
          >
            <Ionicons name={viewMode === 'card' ? 'list-outline' : 'grid-outline'} size={18} color={colors.secondaryLabel} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/trash')}
            style={[styles.navIconBtn, { backgroundColor: colors.fill }]}
          >
            <Ionicons name="trash-outline" size={18} color={colors.secondaryLabel} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/upload')}
            style={[styles.addBtn, { backgroundColor: colors.primary }]}
          >
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.addBtnText}>上传</Text>
          </Pressable>
        </View>
      </View>

      {/* Search */}
      <View style={[styles.searchContainer, { backgroundColor: colors.fill }]}>
        <Ionicons name="search" size={16} color={colors.secondaryLabel} />
        <TextInput
          style={[styles.searchInput, { color: colors.label }]}
          placeholder="搜索学科、标签..."
          placeholderTextColor={colors.tertiaryLabel}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
        />
        {search !== '' && (
          <Pressable onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={16} color={colors.secondaryLabel} />
          </Pressable>
        )}
      </View>

      {/* Filter chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterContent}
      >
        {FILTER_LABELS.map(({ key, label }) => (
          <Pressable
            key={key}
            onPress={() => setFilter(key)}
            style={[styles.filterChip, { backgroundColor: filter === key ? colors.primary : colors.fill }]}
          >
            <Text style={[styles.filterChipText, { color: filter === key ? '#fff' : colors.secondaryLabel }]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Summary */}
      <View style={styles.summaryRow}>
        <Text style={[styles.summaryText, { color: colors.secondaryLabel }]}>
          {filtered.length} 个学习本 · 共 {filtered.reduce((s, d) => s + d.cardCount, 0)} 张卡片
        </Text>
      </View>

      {/* Content */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <EmptyState colors={colors} />
        ) : viewMode === 'card' ? (
          // Card view (original DeckCard)
          filtered.map((deck) => (
            <Animated.View
              key={deck.id}
              style={{ opacity: getAnim(deck.id), transform: [{ scale: getAnim(deck.id) }] }}
            >
              <View style={styles.deckRow}>
                <View style={styles.deckCardWrap}>
                  <DeckCard
                    deck={deck}
                    onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
                  />
                </View>
                <Pressable
                  onPress={() => setPendingDelete(deck)}
                  disabled={deletingId === deck.id}
                  style={[styles.deleteBtn, { backgroundColor: '#FFE5E5' }]}
                >
                  <Ionicons name="trash-outline" size={18} color="#FF3B30" />
                </Pressable>
              </View>
            </Animated.View>
          ))
        ) : (
          // List view (背书匠 style)
          filtered.map((deck) => (
            <Animated.View
              key={deck.id}
              style={{ opacity: getAnim(deck.id), transform: [{ scale: getAnim(deck.id) }] }}
            >
              <Pressable
                onPress={() => router.push({ pathname: '/reader', params: { id: deck.id } })}
                style={[styles.docItem, { borderBottomColor: colors.separator }]}
              >
                <View style={[styles.docIcon, { backgroundColor: colors.fill }]}>
                  <Ionicons name="document-text-outline" size={22} color={colors.secondaryLabel} />
                </View>
                <View style={styles.docInfo}>
                  <Text style={[styles.docTitle, { color: colors.label }]} numberOfLines={1}>{deck.title}</Text>
                  <Text style={[styles.docMeta, { color: colors.tertiaryLabel }]}>
                    {deck.cardCount} 卡片 · {deck.subject || '通用'}
                  </Text>
                </View>
                <Pressable onPress={() => setPendingDelete(deck)} style={styles.docMore}>
                  <Ionicons name="ellipsis-horizontal" size={18} color={colors.tertiaryLabel} />
                </Pressable>
              </Pressable>
            </Animated.View>
          ))
        )}

        {/* Guide card */}
        {filtered.length > 0 && (
          <Pressable
            onPress={() => router.push('/knowledge')}
            style={[styles.guideCard, { backgroundColor: colors.secondaryGroupedBackground, borderColor: colors.separator }]}
          >
            <Ionicons name="book-outline" size={24} color={colors.primary} />
            <View style={styles.guideText}>
              <Text style={[styles.guideTitle, { color: colors.label }]}>开启背书之旅！</Text>
              <Text style={[styles.guideSub, { color: colors.secondaryLabel }]}>先从挖空和段落分块开始试试吧</Text>
            </View>
            <Pressable onPress={() => router.push('/knowledge')} style={[styles.guideBtn, { backgroundColor: colors.label }]}>
              <Text style={styles.guideBtnText}>去试试</Text>
            </Pressable>
          </Pressable>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Delete confirmation modal */}
      {pendingDelete !== null && (
        <Pressable style={styles.modalOverlay} onPress={() => setPendingDelete(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.secondaryGroupedBackground }]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: colors.red + '15' }]}>
              <Ionicons name="trash" size={28} color={colors.red} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.label }]}>移入回收站</Text>
            <Text style={[styles.modalDesc, { color: colors.secondaryLabel }]}>
              确定要将「{pendingDelete.title}」移入回收站？{'\n'}30天内可从回收站恢复，超时自动永久删除。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setPendingDelete(null)}
                style={[styles.modalCancelBtn, { borderColor: colors.separator }]}
              >
                <Text style={[styles.modalCancelText, { color: colors.label }]}>取消</Text>
              </Pressable>
              <Pressable
                onPress={confirmDelete}
                style={[styles.modalDeleteBtn, { backgroundColor: colors.red }]}
              >
                <Text style={styles.modalDeleteText}>移入回收站</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

function EmptyState({ colors }: { colors: ReturnType<typeof useThemeColor> }) {
  return (
    <View style={styles.emptyContainer}>
      <View style={[styles.emptyIconWrap, { backgroundColor: colors.fill }]}>
        <Ionicons name="library-outline" size={40} color={colors.secondaryLabel} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.label }]}>暂无学习本</Text>
      <Text style={[styles.emptyDesc, { color: colors.secondaryLabel }]}>
        上传 PDF、Word 或图片，系统将自动解析并生成记忆卡片
      </Text>
      <Pressable
        onPress={() => router.push('/upload')}
        style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
      >
        <Text style={styles.emptyBtnText}>立即上传</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  navBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  navTitle: { fontSize: 28, fontWeight: '700' },
  navRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navIconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100 },
  addBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },

  searchContainer: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12 },
  searchInput: { flex: 1, fontSize: 15 },

  filterScroll: { flexGrow: 0, marginBottom: 4 },
  filterContent: { paddingHorizontal: 16, gap: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100 },
  filterChipText: { fontSize: 14, fontWeight: '500' },

  summaryRow: { paddingHorizontal: 16, marginBottom: 8 },
  summaryText: { fontSize: 13 },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4 },

  deckRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 0 },
  deckCardWrap: { flex: 1 },
  deleteBtn: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  // List view styles
  docItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  docIcon: { width: 42, height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  docInfo: { flex: 1, gap: 3 },
  docTitle: { fontSize: 15, fontWeight: '500' },
  docMeta: { fontSize: 12 },
  docMore: { padding: 8 },

  guideCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, padding: 16, borderRadius: 14, borderWidth: 1 },
  guideText: { flex: 1 },
  guideTitle: { fontSize: 14, fontWeight: '600' },
  guideSub: { fontSize: 12, marginTop: 2 },
  guideBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  guideBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },

  // Modal
  modalOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 999 },
  modalCard: { width: '100%', maxWidth: 360, borderRadius: 20, padding: 24, alignItems: 'center', gap: 12 },
  modalIconWrap: { width: 60, height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  modalActions: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 8 },
  modalCancelBtn: { flex: 1, borderRadius: 12, borderWidth: 1, paddingVertical: 13, alignItems: 'center' },
  modalCancelText: { fontSize: 15, fontWeight: '600' },
  modalDeleteBtn: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  modalDeleteText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  // Empty
  emptyContainer: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32, gap: 12 },
  emptyIconWrap: { width: 88, height: 88, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 20, fontWeight: '600', textAlign: 'center' },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 100, marginTop: 8 },
  emptyBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
