import { memo, useMemo } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Ellipse, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { FontFamily, Palette } from '@/constants/theme';
import { measureMeters, VOICES, type PracticeData, type PracticeNote, type Voice } from '@/lib/practice';
import { shapeOf, shapePath, stemAnchor } from '@/lib/shape-notes';

/** Draws practice.json as one long grand staff that scrolls sideways (no MusicXML renderer). */
/**
 * Space per beat (drawing units). Adjustable in the practice tool; wider keeps lyric syllables apart, so it
 * starts at the widest on iPhone and iPad.
 */
export const SPACING = { min: 28, max: 76, step: 6, default: 76 };
const GAP = 8; // staff line spacing
const STEP = GAP / 2;
const SHAPE_W = 11; // seven-shape notehead size (drawing units)
const SHAPE_H = 8.6;
const TREBLE_TOP = 44;
const TREBLE_BOTTOM = TREBLE_TOP + 4 * GAP;
const PAD = 12; // space after each barline
const HEAD_X = 70; // where measure 1 starts, after clefs and key signature
const STEM = 26; // stem length (longer when it reaches up or down to a beam partner)
// The words sit between the staves. The gap above and below them grows with the hymn: the lowest
// alto/soprano note (stem and ledger lines included) and the highest tenor/bass note are measured,
// and the words and the bass staff move down until both clear them.
const LYRIC_SIZE = 11;
const LYRIC_ASCENT = 10; // room above the baseline (accented capitals)
const LYRIC_DESCENT = 3.5; // room below it (g, j, p, q, y)
const LYRIC_CLEAR = 5; // margin between a note and the words
const LYRIC_MIN_GAP = 14; // gap between a staff and the words when no note reaches out of the staff
const BELOW_BASS = 46; // room under the bass staff
/** The whole drawing is scaled up by this much on screen (bigger, easier to tap). */
export const ZOOM = 1.35;
const INK = '#2A2016';
export const VOICE_COLOR: Record<Voice, string> = { soprano: Palette.cyan, alto: '#C9801C', tenor: '#3E9F6B', bass: '#7B63D6' };

const METER_W = 16; // room for a time signature where the meter changes inside the hymn
type MeterMark = { x: number; beats: number; beatType: number };

const ACC: Record<string, string> = { b: '♭', '#': '♯', n: '♮', bb: '𝄫', '##': '𝄪' };
const staffBottom = (layout: Layout, staff: 0 | 1) => (staff === 0 ? TREBLE_TOP : layout.bassTop) + 4 * GAP;

/**
 * `rx`/`rawWidth`/`measureX`/`pxPerBeat`/`lyricY`/`bassTop`/`rawHeight` are drawing units;
 * `xOf`/`width`/`height` are on-screen points (× ZOOM).
 */
export type Layout = {
  measureX: number[];
  /** A new time signature drawn after a barline (centre x), where the meter changes mid-hymn. */
  meterChanges: MeterMark[];
  rawWidth: number;
  pxPerBeat: number;
  rx: (beat: number) => number;
  width: number;
  xOf: (beat: number) => number;
  /** Baseline of the words. */
  lyricY: number;
  /** Top line of the bass staff. */
  bassTop: number;
  rawHeight: number;
  height: number;
};

/** Stem length of `notes[i]`, lengthened to meet its beam partner. */
function stemLength(notes: PracticeNote[], i: number, up: boolean) {
  const n = notes[i];
  const partner = n.beam === 'begin' || n.beam === 'continue' ? notes[i + 1] : n.beam === 'end' ? notes[i - 1] : null;
  if (!partner || partner.rest) return STEM;
  const rise = ((partner.y ?? 0) - (n.y ?? 0)) * STEP; // how far the partner's head sits above this one
  return STEM + Math.max(0, up ? rise : -rise);
}

/**
 * How far a staff's notes reach out of it (drawing units): `below` its bottom line and `above` its
 * top line, counting noteheads, accidentals, stems and beams. Ledger lines never reach past the head.
 */
function staffReach(data: PracticeData, staff: 0 | 1) {
  let below = 0;
  let above = 0;
  for (const v of VOICES) {
    const voice = data.voices[v];
    if (voice.staff !== staff) continue;
    const up = voice.stem === 'up';
    voice.notes.forEach((n, i) => {
      if (n.rest) return;
      const head = -(n.y ?? 0) * STEP; // head centre, below (+) or above (−) the bottom line
      const half = n.acc ? 9 : 5.5; // an accidental is taller than the notehead
      let lo = head + half;
      let hi = head - half;
      if (n.type !== 'whole') {
        const len = stemLength(voice.notes, i, up);
        if (up) hi = Math.min(hi, head - len);
        else lo = Math.max(lo, head + len);
      }
      below = Math.max(below, lo);
      above = Math.max(above, -hi - 4 * GAP);
    });
  }
  return { below, above };
}

export function scoreLayout(data: PracticeData, pxPerBeat = SPACING.default): Layout {
  const measureX: number[] = [];
  const lead: number[] = []; // room before a measure's first note: the gap after the barline, plus a new time signature
  const meterChanges: MeterMark[] = [];
  const meters = measureMeters(data);
  let x = HEAD_X;
  data.measures.forEach((m, i) => {
    measureX.push(x);
    const changed = meters[i]?.changed;
    if (changed) meterChanges.push({ x: x + PAD / 2 + METER_W / 2, ...meters[i].time });
    lead.push(PAD + (changed ? METER_W : 0));
    x += lead[i] + m.beats * pxPerBeat;
  });
  const rx = (beat: number) => {
    let i = 0;
    while (i + 1 < data.measures.length && data.measures[i + 1].start <= beat) i++;
    const m = data.measures[i];
    return measureX[i] + lead[i] + (beat - m.start) * pxPerBeat;
  };
  const hasLyrics = data.voices.soprano.notes.some((n) => n.lyrics?.some((l) => l.verse === 1));
  const gapFor = (reach: number) => Math.max(LYRIC_MIN_GAP, Math.ceil(reach) + LYRIC_CLEAR);
  const lyricY = TREBLE_BOTTOM + gapFor(staffReach(data, 0).below) + LYRIC_ASCENT;
  const bassReach = staffReach(data, 1).above;
  // Without words the two staves only need to clear each other's notes.
  const bassTop = hasLyrics ? lyricY + LYRIC_DESCENT + gapFor(bassReach) : lyricY - LYRIC_ASCENT + Math.ceil(bassReach);
  const rawHeight = bassTop + 4 * GAP + BELOW_BASS;
  return {
    measureX,
    meterChanges,
    rawWidth: x + 24,
    pxPerBeat,
    rx,
    width: (x + 24) * ZOOM,
    xOf: (beat: number) => rx(beat) * ZOOM,
    lyricY,
    bassTop,
    rawHeight,
    height: rawHeight * ZOOM,
  };
}

/** The point a notehead is drawn at (for callouts). */
export function notePoint(data: PracticeData, layout: Layout, voice: Voice, n: PracticeNote) {
  const staff = data.voices[voice].staff;
  return { x: (layout.rx(n.start) + 5) * ZOOM, y: (staffBottom(layout, staff) - (n.y ?? 0) * STEP) * ZOOM };
}

type Props = {
  data: PracticeData;
  layout: Layout;
  /** Voices drawn faded (another voice is soloed). */
  faded: Set<Voice>;
  /** Highlighted note (tap-a-note). */
  activeId: string | null;
  onNoteIn?: (voice: Voice, n: PracticeNote) => void;
  onNoteOut?: (voice: Voice, n: PracticeNote) => void;
  /** Draw seven-shape noteheads (do triangle, re half-moon…) instead of round ones. */
  shapes?: boolean;
  /** Notes sounding now (during playback), drawn in their voice colour like a tapped note. */
  sounding?: Set<string>;
};

const NONE = new Set<string>();

export const ScoreView = memo(function ScoreView({ data, layout, faded, activeId, onNoteIn, onNoteOut, shapes = false, sounding = NONE }: Props) {
  const staticParts = useMemo(() => <Staff data={data} layout={layout} />, [data, layout]);
  // Plain views over the noteheads, so press-in / press-out (tap and hold) work on iOS, Android and web.
  const hitAreas = useMemo(
    () =>
      VOICES.flatMap((v) =>
        data.voices[v].notes
          .filter((n) => !n.rest && !faded.has(v))
          .map((n) => {
            const { x, y } = notePoint(data, layout, v, n);
            return (
              <Pressable
                key={n.id}
                accessibilityLabel={n.name}
                onPressIn={() => onNoteIn?.(v, n)}
                onPressOut={() => onNoteOut?.(v, n)}
                style={{ position: 'absolute', left: x - 14, top: y - 12, width: 28, height: 24 }}
              />
            );
          }),
      ),
    [data, layout, faded, onNoteIn, onNoteOut],
  );
  return (
    <View style={{ width: layout.width, height: layout.height }}>
      <Svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.rawWidth} ${layout.rawHeight}`}>
        {staticParts}
        {VOICES.map((v) => (
          <G key={v} opacity={faded.has(v) ? 0.18 : 1}>
            <VoiceNotes data={data} layout={layout} voice={v} activeId={activeId} shapes={shapes} sounding={sounding} />
          </G>
        ))}
        <Lyrics data={data} layout={layout} />
      </Svg>
      {onNoteIn ? hitAreas : null}
    </View>
  );
});

function Staff({ data, layout }: { data: PracticeData; layout: Layout }) {
  const right = layout.rawWidth - 24;
  const bassTop = layout.bassTop;
  const els = [];
  for (const top of [TREBLE_TOP, bassTop]) for (let i = 0; i < 5; i++) els.push(<Line key={`l${top}${i}`} x1={8} x2={right} y1={top + i * GAP} y2={top + i * GAP} stroke={INK} strokeWidth={0.8} />);
  els.push(<Rect key="brace" x={3} y={TREBLE_TOP} width={2.4} height={bassTop + 4 * GAP - TREBLE_TOP} fill={INK} />);
  for (const x of [8, ...layout.measureX.slice(1), right]) els.push(<Line key={`b${x}`} x1={x} x2={x} y1={TREBLE_TOP} y2={bassTop + 4 * GAP} stroke={INK} strokeWidth={1} />);
  els.push(<SvgText key="g" x={11} y={TREBLE_TOP + 4 * GAP + 7} fontSize={44} fill={INK}>𝄞</SvgText>);
  els.push(<SvgText key="f" x={12} y={bassTop + 3 * GAP + 4} fontSize={30} fill={INK}>𝄢</SvgText>);
  data.staves.forEach((s, si) =>
    s.keyAccidentals.forEach((a, i) =>
      els.push(
        <SvgText key={`k${si}${i}`} x={40 + i * 8} y={staffBottom(layout, si as 0 | 1) - a.y * STEP + 4} fontSize={16} fill={INK}>
          {a.alter < 0 ? '♭' : '♯'}
        </SvgText>,
      ),
    ),
  );
  // A meter change: the new time signature, stacked, on both staves after the barline.
  layout.meterChanges.forEach((c, i) => {
    for (const top of [TREBLE_TOP, bassTop])
      for (const [k, num] of [c.beats, c.beatType].entries())
        els.push(
          <SvgText key={`t${i}${top}${k}`} x={c.x} y={top + (k + 1) * 2 * GAP - 1.5} fontSize={18} fill={INK} textAnchor="middle" fontFamily={FontFamily.bold}>
            {num}
          </SvgText>,
        );
  });
  data.measures.forEach((m, i) =>
    els.push(
      <SvgText key={`n${m.n}`} x={layout.measureX[i] + 3} y={TREBLE_TOP - 14} fontSize={10} fill={INK} opacity={0.55} fontFamily={FontFamily.semibold}>
        {m.n}
      </SvgText>,
    ),
  );
  return <G>{els}</G>;
}

function VoiceNotes({
  data,
  layout,
  voice,
  activeId,
  shapes,
  sounding,
}: {
  data: PracticeData;
  layout: Layout;
  voice: Voice;
  activeId: string | null;
  shapes: boolean;
  sounding: Set<string>;
}) {
  const { notes, stem, staff } = data.voices[voice];
  const up = stem === 'up';
  const bottom = staffBottom(layout, staff);
  const els = [];
  const pt = (n: PracticeNote) => ({ x: layout.rx(n.start) + 5, y: bottom - (n.y ?? 0) * STEP });
  const shapeKind = (n: PracticeNote) => (shapes && n.pitch ? shapeOf(n.pitch, data.key.fifths) : null);
  // A shaped head's stem meets its edge (do: the corner of its base); a round head's meets its side.
  const anchorOf = (n: PracticeNote) => {
    const kind = shapeKind(n);
    return kind ? stemAnchor(kind, SHAPE_W, SHAPE_H, up) : { dx: up ? 4.8 : -4.8, dy: 0 };
  };
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.rest) continue;
    const { x, y } = pt(n);
    const color = n.id === activeId || sounding.has(n.id) ? VOICE_COLOR[voice] : INK;
    const hollow = n.type === 'half' || n.type === 'whole';
    // ledger lines above/below the staff
    for (let s = -2; s >= (n.y ?? 0); s -= 2) els.push(<Line key={`${n.id}l${s}`} x1={x - 8} x2={x + 8} y1={bottom - s * STEP} y2={bottom - s * STEP} stroke={INK} strokeWidth={0.9} />);
    for (let s = 10; s <= (n.y ?? 0); s += 2) els.push(<Line key={`${n.id}l${s}`} x1={x - 8} x2={x + 8} y1={bottom - s * STEP} y2={bottom - s * STEP} stroke={INK} strokeWidth={0.9} />);
    // Every pitched note of every voice gets its shape (the step in the key, whatever the octave or staff).
    const kind = shapeKind(n);
    const shape = kind ? shapePath(kind, x, y, SHAPE_W, SHAPE_H, up) : null;
    els.push(
      shape ? (
        <Path key={n.id} d={shape} fill={hollow ? 'none' : color} stroke={color} strokeWidth={hollow ? 1.3 : 0.6} strokeLinejoin="round" />
      ) : (
        <Ellipse key={n.id} cx={x} cy={y} rx={5.2} ry={3.9} fill={hollow ? 'none' : color} stroke={color} strokeWidth={hollow ? 1.4 : 0} transform={`rotate(-20 ${x} ${y})`} />
      ),
    );
    if (n.acc) els.push(<SvgText key={`${n.id}a`} x={x - 15} y={y + 4} fontSize={14} fill={color}>{ACC[n.acc] ?? ''}</SvgText>);
    for (let d = 0; d < n.dots; d++) els.push(<Ellipse key={`${n.id}d${d}`} cx={x + 9 + d * 4} cy={(n.y ?? 0) % 2 === 0 ? y - STEP / 2 - 0.5 : y} rx={1.4} ry={1.4} fill={color} />);
    if (n.type === 'whole') continue;
    // stem, lengthened to meet a beam partner
    const len = stemLength(notes, i, up);
    const anchor = anchorOf(n);
    const sx = x + anchor.dx;
    const sy2 = up ? y - len : y + len;
    els.push(<Line key={`${n.id}s`} x1={sx} x2={sx} y1={y + anchor.dy} y2={sy2} stroke={color} strokeWidth={1.1} />);
    if ((n.beam === 'begin' || n.beam === 'continue') && notes[i + 1]) {
      const q = pt(notes[i + 1]);
      const by = up ? Math.min(y, q.y) - STEM : Math.max(y, q.y) + STEM;
      const qx = q.x + anchorOf(notes[i + 1]).dx;
      els.push(<Rect key={`${n.id}bm`} x={sx} y={up ? by : by - 3.5} width={qx - sx + 1} height={3.5} fill={INK} />);
    } else if (!n.beam && (n.type === 'eighth' || n.type === '16th')) {
      const d = up ? `M${sx} ${sy2} c1 6 8 8 6 15` : `M${sx} ${sy2} c1 -6 8 -8 6 -15`;
      els.push(<Path key={`${n.id}f`} d={d} stroke={color} strokeWidth={1.5} fill="none" />);
    }
  }
  return <G>{els}</G>;
}

function Lyrics({ data, layout }: { data: PracticeData; layout: Layout }) {
  const y = layout.lyricY;
  return (
    <G>
      {data.voices.soprano.notes.map((n) => {
        const l = n.lyrics?.find((x) => x.verse === 1);
        if (!l) return null;
        const text = l.syllabic === 'begin' || l.syllabic === 'middle' ? `${l.text}-` : l.text;
        return (
          <SvgText key={n.id} x={layout.rx(n.start) + 5} y={y} fontSize={LYRIC_SIZE} textAnchor="middle" fill={INK} fontFamily={FontFamily.regular}>
            {text}
          </SvgText>
        );
      })}
    </G>
  );
}
