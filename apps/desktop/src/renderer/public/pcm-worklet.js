// Runs on the audio thread. Converts mic audio (already resampled to the context rate, 16 kHz) to
// 16-bit PCM in 100 ms frames for Amazon Transcribe, and reports a smoothed loudness level for the glow.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(1600); // 100 ms @ 16 kHz
    this.idx = 0;
    this.level = 0;
    this.sinceLevel = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    let sum = 0;
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      sum += s * s;
      this.frame[this.idx++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.idx === this.frame.length) {
        const out = this.frame;
        this.port.postMessage({ type: "pcm", buffer: out.buffer }, [out.buffer]);
        this.frame = new Int16Array(1600);
        this.idx = 0;
      }
    }
    const rms = Math.sqrt(sum / input.length);
    // Fast attack, slow release, so the glow "breathes" with speech instead of flickering.
    this.level = rms > this.level ? this.level * 0.4 + rms * 0.6 : this.level * 0.92 + rms * 0.08;
    this.sinceLevel += input.length;
    if (this.sinceLevel >= 640) {
      this.sinceLevel = 0;
      this.port.postMessage({ type: "level", value: this.level });
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
