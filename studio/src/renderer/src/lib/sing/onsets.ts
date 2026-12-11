/**
 * What a sung take tells us, worked out on this computer (no model, nothing leaves the app): where
 * new syllables begin (a jump in the sound's spectrum: a consonant, or a vowel starting) and where the
 * singer is singing at all. The aligner (align.ts) uses it to decide which notes start a syllable.
 */

export type Envelope = {
  /** Seconds between frames */
  hop: number
  /** Onset strength per frame, 0..1 (1 = as strong as the take's clear onsets) */
  flux: Float32Array
  /** Loudness per frame, 0..1 of the take's loud parts */
  level: Float32Array
  /** Loudness above which someone is singing */
  floor: number
}

const FRAME = 512

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const t = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = t
      }
    }
  }
}

const percentile = (values: Float32Array, p: number) => {
  if (!values.length) return 0
  const sorted = Float32Array.from(values).sort()
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
}

/** Analyse a mono take (`rate` samples a second). */
export function analyse(pcm: Float32Array, rate: number): Envelope {
  // Down to about 16 kHz: enough for speech sounds, and quick.
  const step = Math.max(1, Math.round(rate / 16000))
  const sr = rate / step
  const x = new Float32Array(Math.floor(pcm.length / step))
  let peak = 1e-9
  for (let i = 0; i < x.length; i++) {
    let s = 0
    for (let k = 0; k < step; k++) s += pcm[i * step + k]
    x[i] = s / step
    peak = Math.max(peak, Math.abs(x[i]))
  }
  const hopN = Math.round(sr / 100)
  const frames = Math.max(0, Math.floor((x.length - FRAME) / hopN) + 1)
  const flux = new Float32Array(frames)
  const level = new Float32Array(frames)
  const win = Float32Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)))
  const re = new Float32Array(FRAME)
  const im = new Float32Array(FRAME)
  // Loudness in wide bands (about a dozen from 150 Hz up, wider as they go): wide enough that a change of
  // pitch on the same vowel barely moves them, while a consonant or a new vowel does. That is what tells
  // a new syllable from a note held under the same one.
  const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700)
  const hz = (m: number) => 700 * (10 ** (m / 2595) - 1)
  const BANDS = 12
  const edges = Array.from({ length: BANDS + 1 }, (_, b) => Math.round((hz(mel(150) + ((mel(sr / 2) - mel(150)) * b) / BANDS) / sr) * FRAME))
  const bands: Float32Array[] = []
  for (let f = 0; f < frames; f++) {
    let e = 0
    for (let i = 0; i < FRAME; i++) {
      const v = x[f * hopN + i] / peak
      e += v * v
      re[i] = v * win[i]
      im[i] = 0
    }
    level[f] = Math.sqrt(e / FRAME)
    fft(re, im)
    const now = new Float32Array(BANDS)
    for (let b = 0; b < BANDS; b++) {
      let p = 0
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) p += re[k] * re[k] + im[k] * im[k]
      now[b] = Math.log(1e-4 + p)
    }
    bands.push(now)
    // (against the frame 30 ms back: a consonant takes a few frames to arrive)
    const before = bands[Math.max(0, f - 3)]
    let sum = 0
    for (let b = 0; b < BANDS; b++) sum += Math.max(0, now[b] - before[b])
    flux[f] = sum
  }
  // Onsets stand out from what is around them: take off the local average (about 0.2 s), keep what rises above it.
  const out = new Float32Array(frames)
  const half = 10
  let acc = 0
  for (let f = 0; f < Math.min(frames, half); f++) acc += flux[f]
  for (let f = 0; f < frames; f++) {
    if (f + half < frames) acc += flux[f + half]
    if (f - half - 1 >= 0) acc -= flux[f - half - 1]
    const count = Math.min(frames - 1, f + half) - Math.max(0, f - half) + 1
    out[f] = Math.max(0, flux[f] - acc / count)
  }
  const top = percentile(out, 0.97) || 1
  for (let f = 0; f < frames; f++) out[f] = Math.min(1, out[f] / top)
  const loud = percentile(level, 0.9) || 1
  for (let f = 0; f < frames; f++) level[f] = Math.min(1, level[f] / loud)
  const quiet = percentile(level, 0.1)
  return { hop: hopN / sr, flux: out, level, floor: Math.max(0.08, Math.min(0.3, quiet * 3)) }
}

/** The strongest onset near time `t` (seconds), looking a little before and somewhat after it. */
export function onsetAt(env: Envelope, t: number, before = 0.06, after = 0.12): number {
  const a = Math.max(0, Math.round((t - before) / env.hop))
  const b = Math.min(env.flux.length - 1, Math.round((t + after) / env.hop))
  let best = 0
  for (let f = a; f <= b; f++) best = Math.max(best, env.flux[f])
  return best
}

/** Is someone singing between `t0` and `t1`? (most of the stretch is above the take's quiet level) */
export function sungBetween(env: Envelope, t0: number, t1: number): boolean {
  const a = Math.max(0, Math.round(t0 / env.hop))
  const b = Math.min(env.level.length - 1, Math.round(t1 / env.hop))
  if (b < a) return false
  let on = 0
  for (let f = a; f <= b; f++) if (env.level[f] > env.floor) on++
  return on / (b - a + 1) > 0.3
}

/**
 * How late (+) or early (-) the singing runs against the notes, in seconds: the shift that puts the
 * most onsets on note starts. Covers what the device's own latency figures miss (Bluetooth headphones,
 * a singer who comes in a touch behind the beat). 0 when the take has no clear answer.
 */
export function estimateLag(env: Envelope, noteTimes: number[], lo = -0.15, hi = 0.4): number {
  if (noteTimes.length < 3 || !env.flux.length) return 0
  const score = (lag: number) => noteTimes.reduce((a, t) => a + onsetAt(env, t + lag, 0.02, 0.02), 0)
  let best = 0
  let bestScore = -1
  let total = 0
  let n = 0
  for (let lag = lo; lag <= hi + 1e-9; lag += 0.01) {
    // (a slight pull towards no shift, so an even take doesn't wander)
    const s = score(lag) - Math.abs(lag) * 0.4
    total += s
    n++
    if (s > bestScore) (bestScore = s), (best = lag)
  }
  const mean = total / n
  return bestScore > mean * 1.25 && bestScore > noteTimes.length * 0.15 ? Math.round(best * 100) / 100 : 0
}
