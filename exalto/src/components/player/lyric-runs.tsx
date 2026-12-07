import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Palette, lyricFont } from '@/constants/theme';
import { useLocale } from '@/context/locale-context';
import { columnsOf, lineRuns, type ColumnPart, type Marked } from '@/lib/lyric-format';

/**
 * One lyric line as children for a <Text>: the plain string, or styled runs when the section has bold /
 * italic / underline (`marks`, see lib/lyric-format.ts). `weight` is the weight of the surrounding text;
 * bold is the next heavier Plus Jakarta Sans face (custom fonts ignore fontWeight on Android).
 */
export function lyricRuns(section: Marked, line: number, weight: 400 | 500 | 600 = 500): ReactNode {
  if (!section.marks?.length) return section.lines[line];
  return lineRuns(section, line).map((r, k) =>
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

/**
 * A block's lines, in side-by-side columns when it has them (`columns`, e.g. men's and women's words), each
 * under its title (Men / Women, in the app's language) if it has one. `children` draws one line: call `lyricRuns(part, line)` inside it and key it by `line`.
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
  const parts = columnsOf(section);
  if (parts.length < 2) return <View style={style}>{parts[0].lines.map((_, i) => children(parts[0], i))}</View>;
  const titled = parts.some((p) => p.voice);
  return (
    <View style={styles.row}>
      {parts.map((p, c) => (
        <View key={c} style={[style, styles.column]}>
          {titled && <ThemedText style={[styles.label, labelStyle]}>{p.voice ? t(`lyrics.voice.${p.voice}`) : ''}</ThemedText>}
          {p.lines.map((_, i) => children(p, i))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  column: { flex: 1, minWidth: 0, alignSelf: 'flex-start' },
  label: { color: Palette.muted, fontSize: 12, lineHeight: 16, fontWeight: '700', marginBottom: 2 },
});
