import {
  Dimensions,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { LinearGradient } from 'expo-linear-gradient';
import { Cast, Heart, ListMusic, ListPlus, MoreVertical, Pause, Play, Repeat, Repeat1, Maximize2, Share2, Shuffle, SlidersHorizontal, SkipBack, SkipForward, ThumbsUp, type LucideIcon } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import Animated, { LayoutAnimationConfig, useAnimatedScrollHandler, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, type GestureType } from 'react-native-gesture-handler';

import { ThemedText } from '@/components/themed-text';
import { MODE_SWITCHER_HEIGHT, ModeSwitcher } from '@/components/ModeSwitcher';
import { useAudio } from '@/hooks/use-audio';
import { useAuth } from '@/context/auth-context';
import { useFavorites } from '@/context/favorites-context';
import { usePlaylists } from '@/context/playlists-context';
import { useLocale, useSectionLabel } from '@/context/locale-context';

/** Like state for the hymn that's open. `canSave` is false for guests: likes and playlists need an account. */
function useLike(id: string | undefined) {
  const { isFavorite, toggle } = useFavorites();
  const { user } = useAuth();
  return { canSave: Boolean(user), isLiked: id ? isFavorite(id) : false, toggleLike: () => id && toggle(id) };
}
import { hymnModes, useViewMode } from '@/context/view-mode-context';
import { LyricSection } from '@/context/audio-context';
import { AccentColor, BrandGradient, Palette, Spacing } from '@/constants/theme';
import { HymnArt } from '@/components/ui/hymn-art';
import { PracticePanel } from '@/components/practice/PracticeModal';
import { LyricsCarousel } from '@/components/player/LyricsCarousel';
import { withChorusAfterVerses } from '@/lib/lyric-repeat';
import { LyricColumns, lyricIndent, lyricRuns } from '@/components/player/lyric-runs';
import { LayoutSwitch, ReadingSheet } from '@/components/player/ReadingSheet';
import { SheetPages } from '@/components/player/SheetPages';
import { SheetPresenter } from '@/components/player/SheetPresenter';
import { PressScale } from '@/components/ui/press-scale';
import * as haptics from '@/lib/haptics';
import { SoundStyleToggle } from '@/components/player/SoundStyleToggle';
import { LINE_HEIGHT, useReadingSettings } from '@/lib/reading-settings';
import { contentFadeIn } from '@/components/ui/transitions';
import { fullArtSize, PLAYER_CONTENT_MAX, usePlayerAreaWidth, useWideTablet } from '@/hooks/use-desktop';

/** Shares the hymn's page on exalto.app, which shows the lyrics and links to the app. */
function shareHymn(hymn: { id: string; title: string }) {
  const url = `https://exalto.app/himno/${encodeURIComponent(hymn.id)}`;
  Share.share(Platform.OS === 'ios' ? { url, message: hymn.title } : { message: `${hymn.title}\n${url}` }).catch(() => {});
}

function formatTime(secs: number): string {
  if (!secs || isNaN(secs)) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface FullPlayerProps {
  onClose: () => void;
}

interface RootProps extends FullPlayerProps {
  /** Drag-to-dismiss, attached to the handle and top bar so it doesn't fight the lyrics scroll. */
  dragGesture?: GestureType;
  /** How far the Listen view is scrolled, so the floating artwork (drawn above it) moves with the content. */
  artScrollY?: SharedValue<number>;
}

// ─── Audio mode ─────────────────────────────────────────────────────────────

function AudioView({ onClose, artScrollY }: FullPlayerProps & { artScrollY?: SharedValue<number> }) {
  const {
    currentHymn,
    isPlaying,
    positionSecs,
    durationSecs,
    repeatMode,
    shuffleEnabled,
    play,
    pause,
    seekTo,
    skipNext,
    skipPrevious,
    setRepeatMode,
    toggleShuffle,
    openQueue,
  } = useAudio();
  const onScroll = useAnimatedScrollHandler((e) => {
    if (artScrollY) artScrollY.value = e.contentOffset.y;
  });
  // Leaving the Listen view (or closing) puts the artwork back in place.
  useEffect(() => () => {
    if (artScrollY) artScrollY.value = 0;
  }, [artScrollY]);
  const { openPicker } = usePlaylists();
  const [trackWidth, setTrackWidth] = useState(0);
  const { canSave, isLiked, toggleLike } = useLike(currentHymn?.id);
  const { t } = useLocale();
  // Same size as PlayerModal's floating artwork, which covers this placeholder.
  const artSize = fullArtSize(usePlayerAreaWidth());

  if (!currentHymn) return null;

  const progress = durationSecs > 0 ? positionSecs / durationSecs : 0;

  function cycleRepeat() {
    if (repeatMode === 'off') setRepeatMode('all');
    else if (repeatMode === 'all') setRepeatMode('one');
    else setRepeatMode('off');
  }

  const displayTitle = currentHymn.label ? `${currentHymn.label} ${currentHymn.title}` : currentHymn.title;

  return (
    <Animated.ScrollView
      showsVerticalScrollIndicator={false}
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={styles.audioScroll}>
      {/* Transparent placeholder — floating artwork in PlayerModal covers this */}
      <View style={[styles.artwork, { width: artSize, height: artSize }]} />

      {/* Title + artist + like */}
      <View style={styles.titleBlock}>
        <View style={styles.titleRow}>
          <ThemedText style={styles.songTitle} numberOfLines={2}>
            {displayTitle}
          </ThemedText>
          {canSave && (
            <PressScale onPress={toggleLike} pop={isLiked} hitSlop={8} accessibilityRole="button" accessibilityLabel={t(isLiked ? 'home.unlike' : 'home.like', { title: currentHymn.title })} accessibilityState={{ selected: isLiked }}>
              <Heart size={22} color={isLiked ? Palette.cyan : Palette.muted} fill={isLiked ? Palette.cyan : 'transparent'} />
            </PressScale>
          )}
        </View>
        <ThemedText style={styles.artistName}>{currentHymn.artist}</ThemedText>
      </View>

      {/* Piano / A cappella, when the hymn has both recordings */}
      <SoundStyleToggle />

      {/* Action pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.actionRow}>
        {canSave && <ActionPill Icon={ThumbsUp} label={t('player.like')} onPress={toggleLike} haptic={false} />}
        {canSave && <ActionPill Icon={ListPlus} label={t('player.add')} onPress={() => openPicker(currentHymn)} />}
        <ActionPill Icon={ListMusic} label={t('player.queue')} onPress={openQueue} />
        <ActionPill
          Icon={Share2}
          label={t('player.share')}
          onPress={() => shareHymn(currentHymn)}
        />
        {/* Download isn't built yet, so its pill is hidden for now. */}
      </ScrollView>

      {/* Progress */}
      <View style={styles.progressSection}>
        <Pressable
          style={styles.progressTrack}
          hitSlop={{ top: 12, bottom: 12 }}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (!trackWidth || !durationSecs) return;
            const ratio = Math.min(Math.max(e.nativeEvent.locationX / trackWidth, 0), 1);
            haptics.select();
            seekTo(ratio * durationSecs);
          }}>
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          <View style={[styles.progressThumb, { left: `${progress * 100}%` }]} />
        </Pressable>
        <View style={styles.timeRow}>
          <ThemedText style={styles.timeText}>{formatTime(positionSecs)}</ThemedText>
          <ThemedText style={styles.timeText}>{formatTime(durationSecs)}</ThemedText>
        </View>
      </View>

      {/* Playback controls */}
      <View style={styles.controls}>
        <Pressable onPress={() => { haptics.toggle(!shuffleEnabled); toggleShuffle(); }} hitSlop={8}>
          <Shuffle size={24} color={Palette.cyan} opacity={shuffleEnabled ? 1 : 0.55} />
        </Pressable>
        <Pressable onPress={() => { haptics.tap(); skipPrevious(); }} hitSlop={8}>
          <SkipBack size={30} color={Palette.cyan} fill={Palette.cyan} />
        </Pressable>
        <PressScale onPress={isPlaying ? pause : play} haptic="tap" scaleTo={0.92} accessibilityRole="button" accessibilityLabel={t(isPlaying ? 'player.pause' : 'player.play')}>
          <LinearGradient colors={[Palette.cyan, '#0B4E66']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.playButton}>
            {isPlaying ? <Pause size={30} color="#FFFFFF" fill="#FFFFFF" /> : <Play size={30} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 4 }} />}
          </LinearGradient>
        </PressScale>
        <Pressable onPress={() => { haptics.tap(); skipNext(); }} hitSlop={8}>
          <SkipForward size={30} color={Palette.cyan} fill={Palette.cyan} />
        </Pressable>
        <Pressable onPress={() => { haptics.select(); cycleRepeat(); }} hitSlop={8}>
          {repeatMode === 'one' ? <Repeat1 size={24} color={Palette.cyan} /> : <Repeat size={24} color={Palette.cyan} opacity={repeatMode === 'off' ? 0.55 : 1} />}
        </Pressable>
      </View>
    </Animated.ScrollView>
  );
}

function ActionPill({
  Icon,
  label,
  onPress,
  haptic = 'tap',
}: {
  Icon: LucideIcon;
  label: string;
  onPress?: () => void;
  /** Off for Like, which gives its own. */
  haptic?: 'tap' | false;
}) {
  return (
    <PressScale onPress={onPress} haptic={haptic || undefined} scaleTo={0.95} style={styles.actionPill} accessibilityRole="button">
      <Icon size={15} color={Palette.text} strokeWidth={1.8} />
      <ThemedText style={styles.actionPillText}>{label}</ThemedText>
    </PressScale>
  );
}

// ─── Hymnal mode ─────────────────────────────────────────────────────────────

function HymnalView({ onClose }: FullPlayerProps) {
  const { currentHymn } = useAudio();
  const { t } = useLocale();
  // Like, playlist, share, Present and reading settings are in the player's top bar.
  // Text size, line spacing and verse labels come from the Reading sheet (the page icon), kept on this device.
  const { fontSize, spacing, showLabels, layout } = useReadingSettings();
  if (!currentHymn) return null;

  const displayTitle = currentHymn.label ? `${currentHymn.label} ${currentHymn.title}` : currentHymn.title;

  return (
    <View style={styles.hymnalContainer}>
      {/* Lyrics: one scrolling page, one block at a time, or the sheet music's pages (Reading sheet → View) */}
      {layout === 'sheet' && currentHymn.sheetPages?.length ? (
        <SheetPages key={currentHymn.id} pages={currentHymn.sheetPages} />
      ) : layout === 'carousel' && currentHymn.lyrics?.length ? (
        <LyricsCarousel
          key={currentHymn.id}
          sections={withChorusAfterVerses(currentHymn.lyrics)}
          fontSize={fontSize}
          lineHeight={fontSize * LINE_HEIGHT[spacing]}
          showLabels={showLabels}
        />
      ) : (
        <ScrollView
          style={styles.lyricsScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.lyricsContent}>
          {currentHymn.lyrics?.length ? (
            currentHymn.lyrics.map((section, i) => (
              <LyricBlock key={i} section={section} fontSize={fontSize} lineHeight={fontSize * LINE_HEIGHT[spacing]} showLabel={showLabels} divider={i > 0} dim={false} />
            ))
          ) : (
            <ThemedText style={[styles.noLyrics, { fontSize }]}>
              {t('lyrics.none')}
            </ThemedText>
          )}
        </ScrollView>
      )}

      {/* Bottom mini bar */}
      <View style={styles.hymnalBottom}>
        <HymnArt seed={currentHymn.id} hymnalId={currentHymn.hymnalId} size={52} radius={10} />
        <View style={styles.hymnalInfo}>
          <ThemedText style={styles.hymnalTitle} numberOfLines={1}>
            {displayTitle}
          </ThemedText>
          <ThemedText style={styles.hymnalArtist} numberOfLines={1}>
            {currentHymn.artist}
          </ThemedText>
        </View>
        <Pressable onPress={() => { haptics.select(); onClose(); }} style={styles.closeBtn}>
          <ThemedText style={styles.closeBtnText}>{t('player.close')}</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

function LyricBlock({
  section,
  fontSize,
  lineHeight,
  showLabel,
  divider,
  dim,
}: {
  section: LyricSection;
  fontSize: number;
  lineHeight: number;
  showLabel: boolean;
  /** A thin line above the block, separating it from the one before. */
  divider: boolean;
  dim: boolean;
}) {
  const heading = useSectionLabel()(section);
  const chorus = section.type === 'chorus';

  return (
    <View style={[styles.lyricBlock, divider && styles.lyricDivider]}>
      {showLabel && (
        // A small badge: amber for verses and bridges, cyan for the chorus, so the chorus is easy to find.
        <View style={[styles.lyricBadge, chorus && styles.lyricBadgeChorus, dim && styles.lyricDim]}>
          <ThemedText style={[styles.lyricHeading, chorus && styles.lyricHeadingChorus]}>{heading}</ThemedText>
        </View>
      )}
      <LyricColumns section={section} style={styles.lyricLines} labelStyle={dim && styles.lyricDim}>
        {(part, i) => (
          <ThemedText
            key={i}
            style={[styles.lyricLine, { fontSize, lineHeight }, lyricIndent(part, i, fontSize), dim && styles.lyricDim]}>
            {lyricRuns(part, i, 500)}
          </ThemedText>
        )}
      </LyricColumns>
    </View>
  );
}

// ─── Root FullPlayer ─────────────────────────────────────────────────────────

const KEEP_AWAKE_TAG = 'exalto-hymn-open';

/** Dev-only opt-in: show the bundled sample score for hymns without practice notes. */
const PRACTICE_SAMPLE = __DEV__ && process.env.EXPO_PUBLIC_PRACTICE_SAMPLE === '1';

export function FullPlayer({ onClose, dragGesture, artScrollY }: RootProps) {
  const { viewMode, setViewMode } = useViewMode();
  const { currentHymn, isPlaying, pause } = useAudio();
  const { openMenu, openPicker } = usePlaylists();
  const { canSave, isLiked, toggleLike } = useLike(currentHymn?.id);
  const { t } = useLocale();
  // Practice is offered only for a hymn's own practice notes. The bundled sample (another hymn's
  // score, labelled "Sample") stands in only in dev builds started with EXPO_PUBLIC_PRACTICE_SAMPLE=1.
  const practiceSource = currentHymn ? (currentHymn.practice ?? (PRACTICE_SAMPLE ? ('sample' as const) : null)) : null;
  // Only the modes this hymn has: Read with lyrics, Listen with a recording, Practice with notes.
  const modes = useMemo(
    () => (currentHymn ? hymnModes(currentHymn, practiceSource != null) : []),
    [currentHymn, practiceSource],
  );
  // Render the first available mode straight away when the current one isn't offered (e.g. the
  // next hymn in the queue has no recording), so there's no frame of an empty player.
  const mode = modes.length && !modes.includes(viewMode) ? modes[0] : viewMode;
  const practicing = mode === 'practice' && practiceSource != null;

  // Opening the practice tool pauses the hymn's recording, so only the practice notes sound.
  useEffect(() => {
    if (practicing && isPlaying) pause();
  }, [practicing]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Keep screen on" (Reading sheet): the screen doesn't dim or lock while a hymn is open, in any mode.
  const { keepAwake } = useReadingSettings();
  const open = currentHymn != null;
  useEffect(() => {
    if (!keepAwake || !open) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  }, [keepAwake, open]);
  // A hymn without the current mode moves to its first available one.
  useEffect(() => {
    if (mode !== viewMode) setViewMode(mode);
  }, [mode, viewMode, setViewMode]);

  // Web has no swipe-down to close, so Listen and Practice get the Close button Read already has at the bottom.
  const webClose = Platform.OS === 'web' && mode !== 'hymnal';
  // Read keeps the bar for its two icons: reading settings, and Present while the sheet music is showing.
  const reading = mode === 'hymnal' && !practicing;
  const sheetPages = currentHymn?.sheetPages;
  // Present (full screen) only shows while Read is showing the sheet music's pages, not the lyrics text.
  const { layout: readingLayout } = useReadingSettings();
  const viewingSheet = readingLayout === 'sheet' && !!sheetPages?.length;
  const [readingOpen, setReadingOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  // Tablets: Scroll / Slides / Sheet music right in the top bar while reading (phones use the Reading sheet).
  const showLayoutSwitch = useWideTablet() && reading && !!currentHymn?.lyrics?.length;
  const showTopBar = modes.length > 1 || mode === 'audio' || webClose || reading;

  const header = (
    <View collapsable={false}>
      {/* Drag handle */}
      <View style={styles.dragZone}>
        <View style={styles.dragHandle} />
      </View>

      {/* Top bar: mode switcher + right icons. Left out when there's nothing to put in it (one
          mode, not Listen), so the content starts right under the handle. Listen keeps it for its
          icons and to keep the floating artwork lined up. */}
      {showTopBar ? (
        <View style={[styles.topBar, reading && styles.topBarReading]}>
          <ModeSwitcher variant="inline" modes={modes} />
          {showLayoutSwitch ? <LayoutSwitch hasSheet={!!sheetPages?.length} compact /> : null}

          <View style={{ flex: 1 }} />

          {reading && currentHymn ? (
            <>
              {/* The like gives its own haptic (favorites); it bounces when it turns on. */}
              {canSave ? (
                <>
                  <PressScale onPress={toggleLike} pop={isLiked} hitSlop={8} accessibilityRole="button" accessibilityLabel={t(isLiked ? 'home.unlike' : 'home.like', { title: currentHymn.title })} accessibilityState={{ selected: isLiked }}>
                    <Heart size={22} color={Palette.cyan} fill={isLiked ? Palette.cyan : 'transparent'} strokeWidth={1.8} />
                  </PressScale>
                  <PressScale onPress={() => openPicker(currentHymn)} haptic="tap" hitSlop={8} accessibilityRole="button" accessibilityLabel={t('playlists.addTo')}>
                    <ListPlus size={22} color={Palette.text} strokeWidth={1.6} />
                  </PressScale>
                </>
              ) : null}
              <PressScale onPress={() => shareHymn(currentHymn)} haptic="tap" hitSlop={8} accessibilityRole="button" accessibilityLabel={t('player.share')}>
                <Share2 size={22} color={Palette.text} strokeWidth={1.6} />
              </PressScale>
              {viewingSheet ? (
                <Pressable hitSlop={8} onPress={() => { haptics.tap(); setPresenting(true); }} accessibilityRole="button" accessibilityLabel={t('reading.present')}>
                  <Maximize2 size={22} color={Palette.text} strokeWidth={1.6} />
                </Pressable>
              ) : null}
              <Pressable hitSlop={8} onPress={() => { haptics.tap(); setReadingOpen(true); }} accessibilityRole="button" accessibilityLabel={t('reading.open')}>
                <SlidersHorizontal size={22} color={Palette.text} strokeWidth={1.6} />
              </Pressable>
            </>
          ) : null}
          {mode === 'audio' ? (
            <>
              <Pressable hitSlop={8}>
                <Cast size={22} color={Palette.text} strokeWidth={1.6} />
              </Pressable>
              <Pressable hitSlop={8} onPress={() => currentHymn && openMenu(currentHymn)} accessibilityRole="button" accessibilityLabel={currentHymn ? t('hymns.more', { title: currentHymn.title }) : undefined}>
                <MoreVertical size={22} color={Palette.text} />
              </Pressable>
            </>
          ) : null}
          {webClose ? (
            <Pressable onPress={() => { haptics.select(); onClose(); }} style={styles.closeBtn} accessibilityRole="button">
              <ThemedText style={styles.closeBtnText}>{t('player.close')}</ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {dragGesture ? <GestureDetector gesture={dragGesture}>{header}</GestureDetector> : header}

      {/* Content: a short fade when the mode changes (the floating artwork fades with it, in PlayerModal).
          No fade the first time the sheet shows a mode: the sheet's own slide covers that. */}
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={practicing ? 'practice' : mode} entering={contentFadeIn} style={styles.flex}>
          {practicing && currentHymn && practiceSource ? (
            <PracticePanel key={currentHymn.id} hymnId={currentHymn.id} title={currentHymn.title} source={practiceSource} />
          ) : mode === 'hymnal' ? (
            <HymnalView onClose={onClose} />
          ) : (
            <AudioView onClose={onClose} artScrollY={artScrollY} />
          )}
        </Animated.View>
      </LayoutAnimationConfig>
      {currentHymn ? <ReadingSheet visible={readingOpen} onClose={() => setReadingOpen(false)} hasSheet={!!sheetPages?.length} /> : null}
      {presenting && sheetPages?.length ? <SheetPresenter pages={sheetPages} start={0} onClose={() => setPresenting(false)} /> : null}
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    paddingTop: Spacing.two,
    // Modest side padding in every mode, so lyrics, sheet music and the practice score get more of the screen.
    paddingHorizontal: Spacing.three,
  },
  // Read: five icons beside the switcher, a little closer together so they fit a narrow phone.
  topBarReading: { gap: 14 },
  dragZone: {
    // Taller than the visible handle so it's easy to grab.
    // Same total height as before (keeps the artwork aligned) but grabbable above the handle too.
    paddingTop: Spacing.two,
    marginTop: -Spacing.two,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignSelf: 'center',
    marginBottom: Spacing.three,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    // Same height with or without the switcher, so the floating artwork stays lined up.
    minHeight: MODE_SWITCHER_HEIGHT,
    gap: Spacing.three,
    // (PlayerModal's FULL_ART_TOP counts this row's height and margin: change both together)
    marginBottom: 12,
  },

  // ── Audio ──
  audioScroll: {
    gap: Spacing.three,
    paddingBottom: Spacing.five,
    // Wide web windows: keep the Listen view a readable column in the middle of the full-width sheet.
    width: '100%',
    maxWidth: PLAYER_CONTENT_MAX,
    alignSelf: 'center',
  },
  artwork: {
    alignSelf: 'center',
  },
  titleBlock: {
    gap: 4,
    marginTop: Spacing.two,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  songTitle: {
    color: Palette.text,
    fontSize: 22,
    fontWeight: '700',
  },
  artistName: {
    color: Palette.muted,
    fontSize: 15,
  },
  actionRow: {
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#6B5440',
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  actionPillText: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '500',
  },
  progressSection: {
    gap: Spacing.two,
    marginTop: Spacing.one,
    marginHorizontal: Spacing.three,
  },
  progressTrack: {
    height: 4,
    backgroundColor: 'rgba(240,224,209,0.18)',
    borderRadius: 2,
    position: 'relative',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Palette.cyan,
    borderRadius: 2,
  },
  progressThumb: {
    position: 'absolute',
    top: -6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Palette.cyan,
    marginLeft: -8,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  timeText: {
    color: Palette.muted,
    fontSize: 12,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.two,
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.cyan,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Hymnal ──
  hymnalContainer: {
    flex: 1,
  },
  lyricsScroll: {
    flex: 1,
  },
  lyricsContent: {
    gap: Spacing.four,
    paddingBottom: Spacing.five,
    // Wide web windows: a readable column in the middle of the full-width sheet.
    width: '100%',
    maxWidth: PLAYER_CONTENT_MAX,
    alignSelf: 'center',
  },
  lyricBlock: {
    gap: Spacing.two,
  },
  lyricDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.pill,
    paddingTop: Spacing.four,
  },
  lyricBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(245, 192, 128, 0.14)', // Palette.amber, faint
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  lyricBadgeChorus: {
    backgroundColor: 'rgba(4, 193, 255, 0.14)', // Palette.cyan, faint
  },
  lyricHeading: {
    color: Palette.amber,
    fontSize: 11,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: 0.66,
    textTransform: 'uppercase',
  },
  lyricHeadingChorus: {
    color: Palette.cyan,
  },
  lyricLines: {
    gap: 4,
  },
  lyricLine: {
    color: Palette.text,
  },
  lyricDim: {
    opacity: 0.45,
  },
  noLyrics: {
    color: Palette.muted,
    textAlign: 'center',
    marginTop: Spacing.six,
  },
  hymnalBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    // Full-width divider between the lyrics and the hymn bar.
    marginHorizontal: -Spacing.three,
    paddingHorizontal: Spacing.three,
    borderTopWidth: 1,
    borderTopColor: Palette.line,
    marginTop: Spacing.two,
  },
  hymnalArt: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  hymnalInfo: {
    flex: 1,
    gap: 2,
  },
  hymnalTitle: {
    color: Palette.text,
    fontSize: 14,
    fontWeight: '600',
  },
  hymnalArtist: {
    color: Palette.muted,
    fontSize: 12,
  },
  closeBtn: {
    backgroundColor: 'rgba(240,224,209,0.35)',
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingVertical: 8,
  },
  closeBtnText: {
    color: Palette.text,
    fontSize: 14,
    fontWeight: '500',
  },
});
