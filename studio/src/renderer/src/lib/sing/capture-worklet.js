// Hands the microphone's samples to the page, each block stamped with the audio clock's frame
// (lib/sing/recorder.ts lines them up with the notes it plays on the same clock).
class SingCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    // eslint-disable-next-line no-undef
    if (ch) this.port.postMessage({ frame: currentFrame, data: ch.slice(0) })
    return true
  }
}
registerProcessor("sing-capture", SingCapture)
