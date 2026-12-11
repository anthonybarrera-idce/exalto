import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Palette, lyricFont } from '@/constants/theme';
import { useLocale } from '@/context/locale-context';
import { indentOf, indentedRuns, leadOf, rowsOf, type ColumnPart, type Marked } from '@/lib/lyric-format';

/**
 * One lyric line as children for a <Text>: the plain string, or styled runs when the section has bold /
 * italic / underline (`marks`, see lib/lyric-format.ts). `weight` is the weight of the surrounding text;
 * bold is the next heavier Plus Jakarta Sans face (custom fonts ignore fontWeight on Android). The line's indent
 * isn't part of it: give the <Text> `lyricIndent(section, line, fontSize)` too.
 */
export function lyricRuns(section: Marked, line: number, weight: 400 | 500 | 600 = 500): ReactNode {
  // The indent (leading tabs) is drawn as padding by `lyricIndent`, not as characters.
  if (!section.marks?.length) return (section.lines[line] ?? '').slice(leadOf(section.lines[line] ?? ''));
  return indentedRuns(section, line).runs.map((r, k) =>
    r.b || r.i || r.u ? (
      <Text
        key={k}
        style={[
          r.b || r.i ? { fontFamily: lyricFont(weight, r.b, r.i), fontWeight: undefined } : null,
          r.u ? { textDecorationLine: 'underline' } : null,
        ]}>
        {r.text}
      </Text>
    ) : (
      r.text
    ),
  );
}

/** Space before an indented line (1.5em per level), as padding so a wrapped line lines up under its first words. */
export function lyricIndent(section: Marked, line: number, fontSize: number): TextStyle | null {
  const n = indentOf(section.lines[line] ?? '');
  return n ? { paddingLeft: n * fontSize * 1.5 } : null;
}

/**
 * A block's lines, in side-by-side columns when it has them (`columns`, e.g. men's and women's words), each
 * under its title (Men / Women, in the app's language) if it has one. A block can also have columns for only part
 * of it (`rows`): its parts go top to bottom, each full width or in columns. `children` draws one line: call
 * `lyricRuns(part, line)` inside it and key it by `line`.
 */
export function LyricColumns({
  section,
  style,
  labelStyle,
  children,
}: {
  section: Marked;
  /** The style of the lines' container (of each column, when there are columns). */
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  children: (part: ColumnPart, line: number) => ReactNode;
}) {
  const { t } = useLocale();
  const rows = rowsOf(section);
  const row = (parts: ColumnPart[], key?: number) => {
    const titled = parts.some((p) => p.voice);
    if (parts.length < 2 && !titled) return <View key={key} style={style}>{parts[0].lines.map((_, i) => children(parts[0], i))}</View>;
    return (
      <View key={key} style={styles.row}>
        {parts.map((p, c) => (
          <View key={c} style={[style, styles.column]}>
            {titled && <ThemedText style={[styles.label, labelStyle]}>{p.voice ? t(`lyrics.voice.${p.voice}`) : ''}</ThemedText>}
            {p.lines.map((_, i) => children(p, i))}
          </View>
        ))}
      </View>
    );
  };
  if (rows.length < 2) return row(rows[0]);
  // Parts one under the other, a little more apart than lines so the columns read as their own group.
  return <View style={[styles.rows, styles.stretch]}>{rows.map((r, k) => row(r, k))}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  rows: { gap: 10 },
  stretch: { alignSelf: 'stretch' },
  column: { flex: 1, minWidth: 0, alignSelf: 'flex-start' },
  label: { color: Palette.muted, fontSize: 12, lineHeight: 16, fontWeight: '700', marginBottom: 2 },
});
