import { ArrowDown, ArrowUp, Bold, ClipboardPaste, Columns2, Italic, MoreVertical, Plus, Trash2, Underline, X } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { LyricColumns, lyricRuns } from '@/components/player/lyric-runs';
import { Switch } from '@/components/ui/switch';

import { AccountColors, PageHeader, PillButton } from '@/components/account/ui';
import { ThemedText } from '@/components/themed-text';
import { FontFamily, Palette, Spacing } from '@/constants/theme';
import type { LyricSection } from '@/context/audio-context';
import { useLocale } from '@/context/locale-context';
import { numberVerses, splitLyrics } from '@/lib/editing';
import { select, toggle } from '@/lib/haptics';
import { BOLD, ITALIC, MAX_COLUMNS, UNDERLINE, VOICES, blockOf, cleanSection, columnsOf, editFlags, flagsAt, toggleFlags, withBlock, withColumns, type LyricVoice, type Marked } from '@/lib/lyric-format';

/**
 * A block is one column of lines, or several side by side (e.g. men's and women's words). Each column is its
 * lines as one text, with one style value per character (bold / italic / underline, lib/lyric-format.ts).
 */
type Col = { key: string; voice?: LyricVoice; text: string; flags: number[] };
type Block = { key: string; type: LyricSection['type']; cols: Col[] };
let nextKey = 0;
const newCol = (): Col => ({ key: String(nextKey++), text: '', flags: [] });
const toBlocks = (lyrics: LyricSection[]): Block[] =>
  lyrics.map((s) => ({ key: String(nextKey++), type: s.type, cols: columnsOf(s).map((c) => ({ key: String(nextKey++), voice: c.voice, ...blockOf(c) })) }));
const toSection = (b: Block): LyricSection =>
  withColumns(
    { type: b.type, lines: [] },
    b.cols.map((c) => ({ ...withBlock({ lines: [] } as Marked, c.text, c.flags), ...(c.voice ? { voice: c.voice } : {}) })),
  );
/** The block without column `ci`: its words move to the end of the column before it (the next one, for the first). */
function dropColumn(cols: Col[], ci: number): Col[] {
  const into = ci > 0 ? ci - 1 : 1;
  const [a, b] = ci > 0 ? [cols[into], cols[ci]] : [cols[ci], cols[into]];
  const both = a.text.trim() !== '' && b.text.trim() !== '';
  const merged = both ? { text: `${a.text}\n${b.text}`, flags: [...a.flags, 0, ...b.flags] } : a.text.trim() ? a : b;
  return cols.map((c, k) => (k === into ? { ...c, text: merged.text, flags: merged.flags } : c)).filter((_, k) => k !== ci);
}
const toLyrics = (blocks: Block[]): LyricSection[] => numberVerses(blocks.map((b) => cleanSection(toSection(b))).filter((s) => s.lines.length));
const FORMATS = [
  { bit: BOLD, Icon: Bold, label: 'lyrics.bold' },
  { bit: ITALIC, Icon: Italic, label: 'lyrics.italic' },
  { bit: UNDERLINE, Icon: Underline, label: 'lyrics.underline' },
] as const;

/** Figma "Lyrics editor": verse, chorus and bridge blocks, so community hymns display like the hymn book. */
export function LyricsEditor({
  lyrics,
  repeatChorus,
  onDone,
}: {
  lyrics: LyricSection[];
  repeatChorus: boolean;
  onDone: (lyrics: LyricSection[], repeatChorus: boolean) => void;
}) {
  const { t } = useLocale();
  const [blocks, setBlocks] = useState<Block[]>(() => toBlocks(lyrics));
  const [repeat, setRepeat] = useState(repeatChorus);
  const [focused, setFocused] = useState<string | null>(null);
  // The selected text of the block last typed in. It outlives the blur, so tapping B / I / U still knows what to style.
  const [sel, setSel] = useState<{ key: string; start: number; end: number } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [paste, setPaste] = useState<string | null>(null);

  const typeLabel = (type: Block['type']) => (type === 'chorus' ? t('lyrics.chorus') : type === 'bridge' ? t('lyrics.bridge') : t('lyrics.typeVerse'));
  const add = (type: Block['type']) => {
    const key = String(nextKey++);
    const col = newCol();
    setBlocks((b) => [...b, { key, type, cols: [col] }]);
    setFocused(col.key);
  };
  const update = (key: string, patch: Partial<Block>) => setBlocks((b) => b.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const updateCol = (key: string, patch: Partial<Col>) =>
    setBlocks((b) => b.map((x) => (x.cols.some((c) => c.key === key) ? { ...x, cols: x.cols.map((c) => (c.key === key ? { ...c, ...patch } : c)) } : x)));
  const move = (key: string, dir: -1 | 1) =>
    setBlocks((b) => {
      const i = b.findIndex((x) => x.key === key);
      const j = i + dir;
      if (j < 0 || j >= b.length) return b;
      const next = [...b];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  // Headings like "ESTROFA 1" / "CORO", numbered as the app will show them.
  let verse = 0;
  const headings = blocks.map((b) => (b.type === 'verse' ? `${typeLabel('verse')} ${++verse}` : typeLabel(b.type)).toUpperCase());

  if (paste !== null) {
    return (
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <PageHeader title={t('lyrics.paste')} onBack={() => setPaste(null)} backLabel={t('account.back')} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.muted}>{t('lyrics.pasteHint')}</ThemedText>
          <TextInput value={paste} onChangeText={setPaste} multiline autoFocus style={[styles.input, styles.pasteBox]} selectionColor={Palette.cyan} />
          <PillButton
            label={t('lyrics.pasteApply')}
            disabled={!paste.trim()}
            onPress={() => {
              setBlocks(toBlocks(splitLyrics(paste)));
              setPaste(null);
            }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <PageHeader
        title={t('edit.lyrics')}
        onBack={() => onDone(toLyrics(blocks), repeat)}
        backLabel={t('account.back')}
        right={
          <Pressable onPress={() => onDone(toLyrics(blocks), repeat)} hitSlop={10} accessibilityRole="button">
            <ThemedText style={styles.done}>{t('settings.done')}</ThemedText>
          </Pressable>
        }
      />
      <View style={styles.toolbar}>
        {(['verse', 'chorus', 'bridge'] as const).map((type, i) => (
          <Pressable key={type} onPress={() => add(type)} style={[styles.pill, i === 0 && styles.pillCyan]} accessibilityRole="button">
            <ThemedText style={[styles.pillText, i === 0 && styles.pillTextCyan]}>{typeLabel(type)}</ThemedText>
          </Pressable>
        ))}
        <View style={styles.flex} />
        <Pressable onPress={() => setPaste('')} hitSlop={8} style={styles.pasteLink} accessibilityRole="button">
          <ClipboardPaste size={14} color={Palette.muted} />
          <ThemedText style={styles.muted}>{t('lyrics.paste')}</ThemedText>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {blocks.map((b, i) => {
          const on = b.cols.some((c) => c.key === focused);
          // The column whose text was last selected: B / I / U style its selection.
          const selCol = b.cols.find((c) => c.key === sel?.key);
          const section = toSection(b);
          return (
            <View key={b.key} style={[styles.block, on && styles.blockOn]}>
              <View style={styles.blockHead}>
                <ThemedText style={[styles.heading, { color: b.type === 'chorus' ? Palette.cyan : b.type === 'bridge' ? Palette.orange : Palette.amber }]}>
                  {headings[i]}
                </ThemedText>
                <Pressable onPress={() => setMenu(menu === b.key ? null : b.key)} hitSlop={10} accessibilityRole="button" accessibilityLabel={headings[i]}>
                  <MoreVertical size={16} color={Palette.muted} />
                </Pressable>
                <View style={styles.flex} />
                {sel && selCol &&
                  FORMATS.map(({ bit, Icon, label }) => {
                    const range = sel.end > sel.start;
                    const active = !!(flagsAt(selCol.text, selCol.flags, sel.start, sel.end) & bit);
                    return (
                      <Pressable
                        key={bit}
                        disabled={!range}
                        onPress={() => (select(), updateCol(selCol.key, { flags: toggleFlags(selCol.text, selCol.flags, sel.start, sel.end, bit) }))}
                        hitSlop={4}
                        style={[styles.format, active && styles.formatOn, !range && styles.formatOff]}
                        accessibilityRole="button"
                        accessibilityLabel={t(label)}
                        accessibilityState={{ selected: active, disabled: !range }}>
                        <Icon size={15} color={active ? Palette.cyan : Palette.text} />
                      </Pressable>
                    );
                  })}
              </View>
              {menu === b.key && (
                <View style={styles.menu}>
                  {(['verse', 'chorus', 'bridge'] as const)
                    .filter((type) => type !== b.type)
                    .map((type) => (
                      <MenuItem key={type} label={t('lyrics.changeType', { type: typeLabel(type) })} onPress={() => (update(b.key, { type }), setMenu(null))} />
                    ))}
                  {b.cols.length < MAX_COLUMNS && (
                    <MenuItem Icon={Columns2} label={t('lyrics.addColumn')} onPress={() => (update(b.key, { cols: [...b.cols, newCol()] }), setMenu(null))} />
                  )}
                  {i > 0 && <MenuItem Icon={ArrowUp} label={t('lyrics.moveUp')} onPress={() => (move(b.key, -1), setMenu(null))} />}
                  {i < blocks.length - 1 && <MenuItem Icon={ArrowDown} label={t('lyrics.moveDown')} onPress={() => (move(b.key, 1), setMenu(null))} />}
                  <MenuItem Icon={Trash2} danger label={t('lyrics.remove')} onPress={() => setBlocks((x) => x.filter((y) => y.key !== b.key))} />
                </View>
              )}
              {/* Columns are edited one under the other (a phone is too narrow to type side by side); the preview shows them side by side. */}
              {b.cols.map((c, ci) => (
                <View key={c.key} style={b.cols.length > 1 ? styles.column : null}>
                  {b.cols.length > 1 && (
                    <View style={styles.columnHead}>
                      {/* Whose column it is: stored as "men" / "women", so each app shows it in its own language. */}
                      {VOICES.map((v) => {
                        const active = c.voice === v;
                        return (
                          <Pressable
                            key={v}
                            onPress={() => (select(), updateCol(c.key, { voice: active ? undefined : v }))}
                            style={[styles.voice, active && styles.voiceOn]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}>
                            <ThemedText style={[styles.voiceText, active && styles.voiceTextOn]}>{t(`lyrics.voice.${v}`)}</ThemedText>
                          </Pressable>
                        );
                      })}
                      <View style={styles.flex} />
                      <Pressable onPress={() => update(b.key, { cols: dropColumn(b.cols, ci) })} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('lyrics.removeColumn')}>
                        <X size={16} color={Palette.muted} />
                      </Pressable>
                    </View>
                  )}
                  <TextInput
                    value={c.text}
                    onChangeText={(text) => updateCol(c.key, { text, flags: editFlags(c.text, c.flags, text) })}
                    onSelectionChange={(e) => setSel({ key: c.key, ...e.nativeEvent.selection })}
                    onFocus={() => setFocused(c.key)}
                    onBlur={() => setFocused((f) => (f === c.key ? null : f))}
                    autoFocus={focused === c.key && !c.text}
                    multiline
                    placeholder={t('lyrics.linesPlaceholder')}
                    placeholderTextColor={Palette.muted}
                    selectionColor={Palette.cyan}
                    style={styles.input}
                  />
                </View>
              ))}
              {(b.cols.length > 1 || b.cols.some((c) => c.flags.some(Boolean))) && (
                // The text fields show plain words, one column under the other; this is the block as the app shows it.
                <View style={styles.preview} accessibilityLabel={t('lyrics.formatPreview')}>
                  <ThemedText style={styles.previewLabel}>{t('lyrics.formatPreview')}</ThemedText>
                  <LyricColumns section={section}>
                    {(part, li) => (
                      <ThemedText key={li} style={styles.previewLine}>
                        {lyricRuns(part, li, 400)}
                      </ThemedText>
                    )}
                  </LyricColumns>
                </View>
              )}
            </View>
          );
        })}
        <Pressable onPress={() => add('verse')} style={styles.addBlock} accessibilityRole="button">
          <Plus size={16} color={Palette.cyan} />
          <ThemedText style={styles.addText}>{t('lyrics.addBlock')}</ThemedText>
        </Pressable>
        <View style={styles.repeat}>
          <ThemedText style={[styles.muted, styles.flex]}>{t('lyrics.repeatChorus')}</ThemedText>
          <Switch value={repeat} onValueChange={(v) => { toggle(v); setRepeat(v); }} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function MenuItem({ label, onPress, Icon, danger }: { label: string; onPress: () => void; Icon?: typeof Trash2; danger?: boolean }) {
  const color = danger ? AccountColors.danger : Palette.text;
  return (
    <Pressable onPress={onPress} style={styles.menuItem} accessibilityRole="menuitem">
      {Icon ? <Icon size={14} color={color} /> : null}
      <ThemedText style={[styles.menuText, { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  done: { color: Palette.cyan, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingBottom: Spacing.two },
  pill: { height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: Palette.pill, justifyContent: 'center' },
  pillCyan: { backgroundColor: Palette.cyan },
  pillText: { color: Palette.text, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  pillTextCyan: { color: '#04131B' },
  pasteLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  content: { gap: 12, paddingHorizontal: 22, paddingBottom: Spacing.five },
  muted: { color: Palette.muted, fontSize: 13, lineHeight: 18 },
  block: { backgroundColor: Palette.surface, borderRadius: 14, borderWidth: 1, borderColor: Palette.line, padding: 12, gap: 6 },
  blockOn: { borderColor: Palette.cyan },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { fontSize: 12, lineHeight: 16, fontWeight: '800', letterSpacing: 0.8 },
  format: { width: 30, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.pill },
  formatOn: { backgroundColor: Palette.surface2, borderWidth: 1, borderColor: Palette.cyan },
  formatOff: { opacity: 0.4 },
  column: { gap: 4, borderTopWidth: 1, borderTopColor: Palette.line, paddingTop: 8 },
  columnHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  voice: { height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: Palette.pill, justifyContent: 'center' },
  voiceOn: { backgroundColor: Palette.cyan },
  voiceText: { color: Palette.text, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  voiceTextOn: { color: '#04131B' },
  preview: { borderTopWidth: 1, borderTopColor: Palette.line, paddingTop: 8, gap: 2 },
  previewLabel: { color: Palette.muted, fontSize: 11, lineHeight: 14, fontWeight: '600', marginBottom: 2 },
  previewLine: { color: Palette.text, fontSize: 15, lineHeight: 22, fontWeight: '400' },
  input: { color: Palette.text, fontSize: 15, lineHeight: 22, fontFamily: FontFamily.regular, minHeight: 44, padding: 0, textAlignVertical: 'top' },
  pasteBox: { minHeight: 240, borderRadius: 10, borderWidth: 1, borderColor: AccountColors.fieldBorder, backgroundColor: Palette.field, padding: 12 },
  menu: { backgroundColor: Palette.surface2, borderRadius: 10, paddingVertical: 4 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  menuText: { fontSize: 14, lineHeight: 18 },
  addBlock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, borderRadius: 14, borderWidth: 1, borderColor: Palette.line, backgroundColor: Palette.surface },
  addText: { color: Palette.cyan, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  repeat: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
});
