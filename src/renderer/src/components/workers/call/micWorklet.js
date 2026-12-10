/* global AudioWorkletProcessor, registerProcessor */
/**
 * Microphone capture for voice chat: float samples from a 24 kHz audio
 * context, sent on as 50 ms frames of PCM16. Runs on the audio thread.
 */
const FRAME = 1200

class MicCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Int16Array(FRAME)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const s = channel[i] < -1 ? -1 : channel[i] > 1 ? 1 : channel[i]
      this.frame[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff
      if (this.filled === FRAME) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer])
        this.frame = new Int16Array(FRAME)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('eaon-mic-capture', MicCapture)
