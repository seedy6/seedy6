// Runs on the audio thread: hands the microphone's samples on in equal steps ("hops"), each stamped
// with the exact sample count, so the detector sees every sample once and knows precisely when.
class KeyglowCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.hop = (options.processorOptions && options.processorOptions.hop) || 720;
    this.buf = new Float32Array(this.hop);
    this.n = 0;
    this.out = null;
    this.port.onmessage = (e) => { if (e.data && e.data.port) this.out = e.data.port; };
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || !this.out) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.hop) {
        // eslint-disable-next-line no-undef
        const end = currentFrame + i + 1;
        this.out.postMessage({ samples: this.buf, end }, [this.buf.buffer]);
        this.buf = new Float32Array(this.hop);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('keyglow-capture', KeyglowCapture);
