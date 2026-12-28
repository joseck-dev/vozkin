import { PitchShifter } from './psola.js';

registerProcessor('pitch', class extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.shifter = new PitchShifter(sampleRate);
    this.shifter.setFloor(85);
    this.apply(processorOptions);
    this.port.onmessage = ({ data }) => this.apply(data);
    this.silence = new Float32Array(128);
    this.peak = 0;
    this.count = 0;
  }

  apply({ semitones, follow, bypass }) {
    this.shifter.setSemitones(semitones);
    this.shifter.setFollow(semitones < 0 ? follow * 1.5 : follow);
    this.shifter.setBypass(bypass);
  }

  process([input], [output]) {
    const out = output[0];
    this.shifter.process(input[0] ?? this.silence.subarray(0, out.length), out);
    for (let c = 1; c < output.length; c++) output[c].set(out);
    for (const v of out) this.peak = Math.max(this.peak, Math.abs(v));
    if (++this.count % 16 === 0) {
      this.port.postMessage({ peak: this.peak, f0: this.shifter.f0, ratio: this.shifter.applied, latency: this.shifter.latency });
      this.peak = 0;
    }
    return true;
  }
});
