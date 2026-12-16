import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Bell, ChevronRight, Megaphone } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, PageHeader } from '@/components/account/ui';
import { ThemedText } from '@/components/themed-text';
import { HymnArt } from '@/components/ui/hymn-art';
import { BrandGradient, Palette, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useHymns } from '@/context/hymns-context';
import { useLocale } from '@/context/locale-context';
import { useUpdates } from '@/context/updates-context';
import { useFeatures } from '@/lib/features';
import type { UpdateItem } from '@/lib/updates';

type T = ReturnType<typeof useLocale>['t'];

function ago(at: number, t: T, now = Date.now()) {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return t('updates.justNow');
  if (min < 60) return t('updates.minutes', { count: min });
  if (min < 24 * 60) return t('updates.hours', { count: Math.floor(min / 60) });
  return t('updates.days', { count: Math.floor(min / (24 * 60)) });
}

/**
 * The Updates inbox, opened from the bell in the header: announcements from the Exalto team and new hymns or
 * recordings from followed composers, newest first. Entries newer than the last visit carry a dot; opening the page
 * marks everything read.
 */
export function UpdatesPage({ onBack }: { onBack: () => void }) {
  const { t, language } = useLocale();
  const { user, closeAccount, openComposer } = useAuth();
  const { hymns } = useHymns();
  const { composers: composersOn } = useFeatures();
  const { items, seenAt, loading, refresh, markSeen, following } = useUpdates();
  // Dots for what was new when the page opened, even after it's marked read.
  const [shownSince] = useState(seenAt);

  useEffect(() => {
    refresh(true);
    markSeen();
    // Once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openHymn = (hymnId: string) => {
    closeAccount();
    router.navigate({ pathname: '/', params: { hymn: hymnId } });
  };
  const openHymnal = (hymnalId: string) => {
    closeAccount();
    router.navigate({ pathname: '/hymns', params: { hymnal: hymnalId } });
  };
  const open = (i: UpdateItem) => {
    if (i.hymnId) openHymn(i.hymnId);
    else if (i.type === 'announcement' && i.hymnalId) openHymnal(i.hymnalId);
  };

  return (
    <View style={styles.flex}>
      <PageHeader title={t('updates.title')} onBack={onBack} backLabel={t('account.back')} />
      <ScrollView
        contentContainerStyle={[styles.content, items.length === 0 && styles.emptyContent]}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => refresh(true)} tintColor={Palette.muted} />}
      >
        {items.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Bell size={28} color={Palette.amber} />
            </View>
            <ThemedText style={styles.emptyTitle}>{t('updates.empty')}</ThemedText>
            <ThemedText style={styles.emptyBody}>{t('updates.emptyBody')}</ThemedText>
          </View>
        ) : (
          items.map((i) => {
            const unread = i.at > shownSince;
            const linked = Boolean(i.hymnId || (i.type === 'announcement' && i.hymnalId));
            if (i.type === 'announcement') {
              const en = language === 'en' && i.titleEn && i.bodyEn;
              return (
                <Pressable
                  key={i.id}
                  onPress={() => open(i)}
                  disabled={!linked}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  accessibilityRole={linked ? 'button' : undefined}
                >
                  <LinearGradient colors={[BrandGradient[0], BrandGradient[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.badge}>
                    <Megaphone size={20} color={Palette.bg} />
                  </LinearGradient>
                  <View style={styles.flex}>
                    <ThemedText style={styles.meta}>
                      {t('updates.team')} · {ago(i.at, t)}
                    </ThemedText>
                    <ThemedText style={styles.title}>{en ? i.titleEn : i.title}</ThemedText>
                    <ThemedText style={styles.body}>{en ? i.bodyEn : i.body}</ThemedText>
                  </View>
                  <View style={styles.trail}>
                    {unread && <View style={styles.dot} accessibilityLabel={t('updates.new')} />}
                    {linked && <ChevronRight size={18} color={Palette.muted} />}
                  </View>
                </Pressable>
              );
            }
            const hymn = hymns.find((h) => h.id === i.hymnId);
            const name = i.composerName || t('updates.aComposer');
            return (
              <View key={i.id} style={styles.row}>
                <Pressable
                  onPress={() => openComposer(i.composerUid, 'updates')}
                  disabled={!composersOn}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t('updates.openComposer', { name })}
                >
                  <Avatar name={name} size={44} />
                </Pressable>
                <Pressable onPress={() => open(i)} style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]} accessibilityRole="button">
                  <View style={styles.flex}>
                    <ThemedText style={styles.meta}>{ago(i.at, t)}</ThemedText>
                    <ThemedText style={styles.body}>{t(i.change === 'recording' ? 'updates.recording' : 'updates.newHymn', { name })}</ThemedText>
                    <ThemedText style={styles.title} numberOfLines={2}>
                      {hymn?.title || i.hymnTitle}
                    </ThemedText>
                  </View>
                  <View style={styles.trail}>
                    {unread && <View style={styles.dot} accessibilityLabel={t('updates.new')} />}
                    <HymnArt seed={i.hymnId} hymnalId={hymn?.hymnalId ?? i.hymnalId ?? undefined} size={44} radius={10} label={hymn?.label} />
                  </View>
                </Pressable>
              </View>
            );
          })
        )}
        {user && composersOn && following.length === 0 && <ThemedText style={styles.hint}>{t('updates.followHint')}</ThemedText>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingBottom: Spacing.five, gap: 4 },
  emptyContent: { flexGrow: 1, justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Palette.line,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pressed: { opacity: 0.6 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { color: Palette.muted, fontSize: 12, lineHeight: 16 },
  title: {
    color: Palette.text,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    marginTop: 2,
  },
  body: { color: Palette.text, fontSize: 14, lineHeight: 20, marginTop: 2 },
  trail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
  },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: Palette.cyan },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
  },
  emptyBody: {
    color: Palette.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  hint: {
    color: Palette.muted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: Spacing.three,
  },
});
