/**
 * Microphone capture for "Sing the words": plays a count-in and the notes while it records, on one
 * audio clock, so the take can be lined up with the notes afterwards.
 *
 * The take stays in memory in this window. It is never written to disk or sent anywhere.
 *
 * Timing: a sound scheduled at clock time T is heard a little later (output latency) and the voice
 * answering it is captured a little later again (input latency). Both figures come from the system
 * and are taken off here; what they miss (Bluetooth headphones report too little) is measured from the
 * take itself (onsets.ts `estimateLag`) and can be trimmed by hand in the preview.
 */
// (kept as a file of its own, never inlined: the page's content policy only lets scripts load from the app itself)
import workletUrl from "./capture-worklet.js?url&no-inline"
import type { Take } from "./timeline.ts"

/** A guide note: seconds from the start of the music, length, pitch. */
export type Cue = { at: number; dur: number; hz: number }
export type Click = { at: number; accent: boolean }

export type Recording = {
  /** Resolves with the take, cut to start where the music starts */
  done: Promise<Take>
  /** Seconds since the music started (negative during the count-in) */
  now: () => number
  stop: () => void
}

export type Mic = {
  /** Input level right now, 0..1 (peak) */
  level: () => number
  /** parts: how many voices the guide plays at once (it is turned down to match) */
  record: (o: { lead: number; clicks: Click[]; cues: Cue[]; length: number; parts?: number }) => Recording
  close: () => void
}

/** Open the microphone (asks the system for it the first time). Throws if it is refused or there is none. */
export async function openMic(): Promise<Mic> {
  // The voice as it is: no echo cancelling or noise gate eating the consonants the aligner listens for.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }, video: false })
  const ac = new AudioContext({ latencyHint: "interactive" })
  await ac.resume()
  const rate = ac.sampleRate
  const src = ac.createMediaStreamSource(stream)
  const meter = ac.createAnalyser()
  meter.fftSize = 1024
  src.connect(meter)
  const scope = new Float32Array(meter.fftSize)

  let chunks: { frame: number; data: Float32Array }[] = []
  let capturing = false
  // (nothing of the microphone is played back: the capture node runs into a silent output)
  const sink = ac.createGain()
  sink.gain.value = 0
  sink.connect(ac.destination)
  let node: AudioNode
  try {
    await ac.audioWorklet.addModule(workletUrl)
    const w = new AudioWorkletNode(ac, "sing-capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 })
    w.port.onmessage = (e: MessageEvent<{ frame: number; data: Float32Array }>) => void (capturing && chunks.push(e.data))
    node = w
  } catch {
    // Older way, where the worklet can't load: block times are only known to about a block, which the lag measured from the take absorbs.
    const size = 2048
    const sp = ac.createScriptProcessor(size, 1, 1)
    sp.onaudioprocess = (e) => void (capturing && chunks.push({ frame: Math.round(e.playbackTime * rate) - 2 * size, data: e.inputBuffer.getChannelData(0).slice(0) }))
    node = sp
  }
  src.connect(node)
  node.connect(sink)

  const track = stream.getAudioTracks()[0]
  const latency = () => (ac.outputLatency || 0) + (ac.baseLatency || 0) + ((track.getSettings() as { latency?: number }).latency ?? 0)

  const tone = (at: number, dur: number, hz: number, gain: number, out: AudioScheduledSourceNode[]) => {
    const g = ac.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(gain, at + 0.015)
    g.gain.setValueAtTime(gain, Math.max(at + 0.02, at + dur - 0.04))
    g.gain.linearRampToValueAtTime(0, at + dur)
    g.connect(ac.destination)
    for (const [mult, amp] of [[1, 1], [2, 0.15]] as const) {
      const osc = ac.createOscillator()
      const og = ac.createGain()
      og.gain.value = amp
      osc.frequency.value = hz * mult
      osc.connect(og).connect(g)
      osc.start(at)
      osc.stop(at + dur + 0.05)
      out.push(osc)
    }
  }

  return {
    level: () => {
      meter.getFloatTimeDomainData(scope)
      let peak = 0
      for (const v of scope) peak = Math.max(peak, Math.abs(v))
      return Math.min(1, peak)
    },
    record: ({ lead, clicks, cues, length, parts = 1 }) => {
      chunks = []
      capturing = true
      const t0 = ac.currentTime + 0.2 + lead
      const lat = latency()
      const sources: AudioScheduledSourceNode[] = []
      for (const c of clicks) tone(t0 + c.at, 0.04, c.accent ? 1760 : 1320, c.accent ? 0.3 : 0.2, sources)
      for (const c of cues) tone(t0 + c.at, Math.max(0.08, c.dur - 0.02), c.hz, 0.22 / Math.max(1, parts), sources)
      let finish!: (t: Take) => void
      const done = new Promise<Take>((r) => (finish = r))
      const stop = () => {
        if (!capturing) return
        capturing = false
        window.clearTimeout(timer)
        for (const s of sources) {
          try {
            s.stop()
          } catch {}
        }
        const start = Math.round((t0 + lat) * rate)
        const last = chunks[chunks.length - 1]
        const pcm = new Float32Array(Math.max(0, last ? last.frame + last.data.length - start : 0))
        for (const c of chunks) {
          const at = c.frame - start
          const skip = Math.max(0, -at)
          if (skip < c.data.length && at + skip < pcm.length) pcm.set(c.data.subarray(skip, Math.min(c.data.length, pcm.length - at)), at + skip)
        }
        chunks = []
        finish({ pcm, rate })
      }
      const timer = window.setTimeout(stop, (0.2 + lead + length + 0.6 + lat) * 1000)
      return { done, now: () => ac.currentTime - t0, stop }
    },
    close: () => {
      capturing = false
      stream.getTracks().forEach((t) => t.stop())
      void ac.close()
    },
  }
}

let player: AudioContext | null = null
/** Play a take back (to check it before placing its words). Returns a function that stops it. */
export function playTake(take: Take, onEnd?: () => void): () => void {
  player ??= new AudioContext()
  const buf = player.createBuffer(1, Math.max(1, take.pcm.length), take.rate)
  buf.getChannelData(0).set(take.pcm)
  const src = player.createBufferSource()
  src.buffer = buf
  src.connect(player.destination)
  src.onended = () => onEnd?.()
  src.start()
  return () => {
    try {
      src.stop()
    } catch {}
  }
}
