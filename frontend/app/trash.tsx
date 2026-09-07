import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, SafeAreaView,
  Animated, LayoutAnimation, Platform, UIManager, ActivityIndicator,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../hooks/useThemeColor';
import { useStore } from '../store/useStore';
import { Deck } from '../types';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export default function TrashScreen() {
  const colors = useThemeColor();
  const { trashDecks, loadTrash, restoreDeck, permanentDeleteDeck } = useStore();
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [confirmPerm, setConfirmPerm] = useState<Deck | null>(null);

  useEffect(() => {
    loadTrash().finally(() => setLoading(false));
  }, []);

  function daysRemaining(deletedAt?: string | null) {
    if (!deletedAt) return 30;
    const deleted = new Date(deletedAt).getTime();
    const now = Date.now();
    const elapsed = Math.floor((now - deleted) / 86400000);
    return Math.max(0, 30 - elapsed);
  }

  async function handleRestore(deckId: string) {
    setActionId(deckId);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    try { await restoreDeck(deckId); } catch {}
    setActionId(null);
  }

  async function handlePermanentDelete() {
    if (!confirmPerm) return;
    const id = confirmPerm.id;
    setConfirmPerm(null);
    setActionId(id);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    try { await permanentDeleteDeck(id); } catch {}
    setActionId(null);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.groupedBackground }]}>
      <View style={styles.navBar}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
        </Pressable>
        <Text style={[styles.navTitle, { color: colors.label }]}>回收站</Text>
        <View style={{ width: 40 }} />
      </View>

      <Text style={[styles.subtitle, { color: colors.secondaryLabel }]}>
        已删除的学习本将在 30 天后自动永久删除
      </Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : trashDecks.length === 0 ? (
        <View style={styles.center}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.fill }]}>
            <Ionicons name="trash-outline" size={44} color={colors.tertiaryLabel} />
          </View>
          <Text style={[styles.emptyText, { color: colors.secondaryLabel }]}>
            回收站为空
          </Text>
        </View>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {trashDecks.map((deck) => (
            <View
              key={deck.id}
              style={[styles.trashCard, { backgroundColor: colors.secondaryGroupedBackground }]}
            >
              <View style={styles.trashInfo}>
                <Text style={[styles.trashEmoji]}>{deck.coverEmoji}</Text>
                <View style={styles.trashMeta}>
                  <Text style={[styles.trashTitle, { color: colors.label }]} numberOfLines={1}>
                    {deck.title}
                  </Text>
                  <Text style={[styles.trashDays, { color: colors.orange }]}>
                    {daysRemaining(deck.deletedAt)} 天后永久删除
                  </Text>
                </View>
              </View>
              <View style={styles.trashActions}>
                <Pressable
                  onPress={() => handleRestore(deck.id)}
                  disabled={actionId === deck.id}
                  style={[styles.restoreBtn, { backgroundColor: colors.primary + '18' }]}
                >
                  {actionId === deck.id ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="arrow-undo-outline" size={18} color={colors.primary} />
                  )}
                </Pressable>
                <Pressable
                  onPress={() => setConfirmPerm(deck)}
                  disabled={actionId === deck.id}
                  style={[styles.permDeleteBtn, { backgroundColor: colors.red + '15' }]}
                >
                  <Ionicons name="close-circle-outline" size={18} color={colors.red} />
                </Pressable>
              </View>
            </View>
          ))}
          <View style={{ height: 60 }} />
        </ScrollView>
      )}

      {confirmPerm && (
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setConfirmPerm(null)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.secondaryGroupedBackground }]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: colors.red + '18' }]}>
              <Ionicons name="warning" size={28} color={colors.red} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.label }]}>永久删除</Text>
            <Text style={[styles.modalDesc, { color: colors.secondaryLabel }]}>
              确定永久删除「{confirmPerm.title}」？{'\n'}此操作不可恢复。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmPerm(null)}
                style={[styles.modalCancelBtn, { borderColor: colors.separator }]}
              >
                <Text style={[styles.modalCancelText, { color: colors.label }]}>取消</Text>
              </Pressable>
              <Pressable
                onPress={handlePermanentDelete}
                style={[styles.modalDeleteBtn, { backgroundColor: colors.red }]}
              >
                <Text style={styles.modalDeleteText}>永久删除</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  navBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 8,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 13, textAlign: 'center', marginBottom: 12 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyIcon: { width: 80, height: 80, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 15, marginTop: 4 },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8 },

  trashCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: 14, borderRadius: 14, marginBottom: 10,
  },
  trashInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 },
  trashEmoji: { fontSize: 28 },
  trashMeta: { flex: 1 },
  trashTitle: { fontSize: 15, fontWeight: '600' },
  trashDays: { fontSize: 12, marginTop: 2 },

  trashActions: { flexDirection: 'row', gap: 8 },
  restoreBtn: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  permDeleteBtn: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  modalOverlay: {
    position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 999,
  },
  modalCard: { width: '100%', maxWidth: 340, borderRadius: 20, padding: 24, alignItems: 'center', gap: 12 },
  modalIconWrap: { width: 56, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalDesc: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  modalActions: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 8 },
  modalCancelBtn: { flex: 1, borderRadius: 12, borderWidth: 1, paddingVertical: 12, alignItems: 'center' },
  modalCancelText: { fontSize: 14, fontWeight: '600' },
  modalDeleteBtn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalDeleteText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
