// TD-PSOLA: cambia el tono sin mover las formantes

const F0_MIN = 70;
const F0_MAX = 500;
const HOP = 256;

function lowpassCoefs(fc, sr) {
  const w = (2 * Math.PI * fc) / sr;
  const alpha = Math.sin(w) / Math.SQRT2;
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0 };
}

export class PitchShifter {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.maxT = Math.ceil(sampleRate / F0_MIN);
    this.unvoicedHop = Math.round(sampleRate * 0.005);
    this.delay = Math.ceil(2.7 * this.maxT) + 16;

    let size = 1024;
    while (size < this.maxT * 10) size *= 2;
    this.mask = size - 1;
    this.input = new Float32Array(size);
    this.output = new Float32Array(size);
    this.head = 0;

    this.dec = Math.max(1, Math.round(sampleRate / 12000));
    this.lp = lowpassCoefs(1000, sampleRate);
    this.z = new Float64Array(4);
    this.lagMin = Math.floor(sampleRate / this.dec / F0_MAX);
    this.lagMax = Math.ceil(sampleRate / this.dec / F0_MIN);
    this.low = new Float32Array(2 * this.lagMax + 2);
    this.lowRing = new Float32Array(1024);
    this.lowHead = 0;
    this.nd = new Float32Array(this.lagMax + 2);
    this.fullEnergy = 0;
    this.track = new Float32Array(256); // periodo por detección, 0 = sin tono
    this.trackHead = 0;
    this.period = 0;
    this.sure = false;
    this.held = 0;
    this.voiceEnergy = 0;

    this.ts = 0;
    this.mark = -1;
    this.prevMark = -1;
    this.prevHop = this.unvoicedHop;
    this.prevVoiced = false;
    this.ratio = 1;
    this.target = 1;
    this.follow = 0;
    this.floor = 0;
    this.meanF0 = 0;
    this.heard = 0;
    this.applied = 1;
    this.warmth = 0;
    this.lowState = 0;
    this.highState = 0;
    this.lowK = 1 - Math.exp((-2 * Math.PI * 200) / sampleRate);
    this.highK = 1 - Math.exp((-2 * Math.PI * 2500) / sampleRate);
    this.wet = 1;
    this.wetTarget = 1;
  }

  setSemitones(st) { this.target = 2 ** (st / 12); }
  setFollow(k) { this.follow = k; }
  setFloor(hz) { this.floor = hz; }
  setBypass(on) { this.wetTarget = on ? 0 : 1; }
  get latency() { return this.delay / this.sr; }
  get f0() { return this.period ? this.sr / this.period : 0; }

  process(inp, out) {
    const { input, output, mask, z, lp } = this;
    const n = inp.length;
    for (let i = 0; i < n; i++) {
      const x = inp[i];
      input[this.head & mask] = x;
      this.fullEnergy += x * x;
      // dos pasabajos en cascada
      let y = lp.b0 * x + z[0];
      z[0] = lp.b1 * x - lp.a1 * y + z[1];
      z[1] = lp.b0 * x - lp.a2 * y;
      const v = y;
      y = lp.b0 * v + z[2];
      z[2] = lp.b1 * v - lp.a1 * y + z[3];
      z[3] = lp.b0 * v - lp.a2 * y;
      if (this.head % this.dec === 0) this.lowRing[this.lowHead++ & 1023] = y;
      this.head++;
      if (this.head % HOP === 0) this.detect();
    }

    const end = this.head - this.delay;
    while (this.ts < end + this.maxT) this.grain();

    const step = 1 / (0.01 * this.sr);
    for (let i = 0; i < n; i++) {
      const pos = end - n + i;
      const k = pos & mask;
      if (this.wet < this.wetTarget) this.wet = Math.min(this.wetTarget, this.wet + step);
      else if (this.wet > this.wetTarget) this.wet = Math.max(this.wetTarget, this.wet - step);
      const dry = pos >= 0 ? input[k] : 0;
      let y = dry + (this.warm(output[k]) - dry) * this.wet;
      output[k] = 0;
      const a = Math.abs(y);
      if (a > 0.85) y = Math.sign(y) * (0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15));
      out[i] = y;
    }
  }

  warm(x) {
    this.lowState += (x - this.lowState) * this.lowK;
    this.highState += (x - this.highState) * this.highK;
    return x + this.warmth * (0.4 * this.lowState - 0.45 * (x - this.highState));
  }

  detect() {
    const { lagMin, lagMax, low, nd } = this;
    const total = 2 * lagMax;
    let energy = 0;
    for (let i = 0; i < total; i++) {
      low[i] = this.lowRing[(this.lowHead - total + i) & 1023];
      energy += low[i] * low[i];
    }
    energy /= total;
    const full = this.fullEnergy / HOP;
    this.fullEnergy = 0;

    let period = 0;
    const prev = this.period / this.dec;
    if (energy > 1e-6 && energy > full * 0.03) {
      // 0 = periódica, 1 = ruido
      for (let lag = lagMin - 1; lag <= lagMax; lag++) {
        const start = (lagMax - lag) >> 1;
        let d = 0, e = 1e-12;
        for (let j = start; j < start + lagMax; j++) {
          const a = low[j], b = low[j + lag];
          d += (a - b) * (a - b);
          e += a * a + b * b;
        }
        nd[lag] = d / e;
      }
      const usual = this.heard > 40 ? this.sr / this.dec / Math.exp(this.meanF0) : 0;
      let best = Infinity, at = 0;
      for (let lag = lagMin; lag < lagMax; lag++) {
        if (nd[lag] > nd[lag - 1] || nd[lag] >= nd[lag + 1]) continue;
        let cost = nd[lag] + 0.04 * Math.log2(lag / lagMin);
        if (usual) cost += 0.15 * Math.max(0, Math.abs(Math.log2(lag / usual)) - 0.3);
        if (prev) cost += Math.min(0.12, 0.4 * Math.abs(Math.log2(lag / prev)));
        if (cost < best) { best = cost; at = lag; }
      }
      const vocal = energy > full * 0.3;
      if (at && nd[at] < (prev ? 0.45 : vocal ? 0.28 : 0.15)) {
        const a = nd[at - 1], b = nd[at], c = nd[at + 1];
        const den = a - 2 * b + c;
        period = (at + (den > 0 ? (0.5 * (a - c)) / den : 0)) * this.dec;
        this.sure = b < 0.12;
        this.held = 0;
      } else if (prev && vocal && energy > this.voiceEnergy * 0.05 && this.held < 5) {
        period = this.period;
        this.sure = false;
        this.held++;
      }
    }
    if (period) this.voiceEnergy = Math.max(energy, this.voiceEnergy * 0.95);
    else this.voiceEnergy = 0;
    this.period = Math.min(period, this.maxT);
    this.track[this.trackHead++ & 255] = this.period;
    if (this.period && this.sure) {
      const f = Math.log(this.sr / this.period);
      this.meanF0 += (f - this.meanF0) * Math.max(HOP / this.sr, 1 / ++this.heard);
    }
  }

  periodAt(t) {
    // la detección k está centrada en (k+1)*HOP - maxT
    const k = Math.min(this.trackHead - 1, Math.round((t + this.maxT) / HOP) - 1);
    if (k < 1) return 0;
    const a = this.track[(k - 1) & 255], b = this.track[k & 255];
    const c = k + 1 < this.trackHead ? this.track[(k + 1) & 255] : b;
    if (!b || !a || !c) return b;
    return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }

  nextMark(mark, T) {
    const { input, mask } = this;
    const m = Math.round(mark);
    const half = Math.round(T / 2);
    const lo = Math.round(mark + T * 0.85), hi = Math.round(mark + T * 1.15);
    const corr = (c) => {
      let xy = 0, xx = 1e-9, yy = 1e-9;
      for (let j = -half; j <= half; j += 2) {
        const a = input[(m + j) & mask], b = input[(c + j) & mask];
        xy += a * b; xx += a * a; yy += b * b;
      }
      return xy / Math.sqrt(xx * yy);
    };
    let best = -2, at = Math.round(mark + T);
    for (let c = lo; c <= hi; c++) {
      const s = corr(c) - 0.1 * Math.abs(c - mark - T) / T;
      if (s > best) { best = s; at = c; }
    }
    const a = corr(at - 1), b = corr(at), c = corr(at + 1);
    const den = a - 2 * b + c;
    const frac = den < 0 ? (0.5 * (a - c)) / den : 0;
    return at + (Math.abs(frac) < 1 ? frac : 0) + (mark - m);
  }

  firstMark(t, T) {
    let best = -1, at = t;
    const from = Math.round(t - T / 2), to = Math.round(t + T / 2);
    for (let c = from; c <= to; c++) {
      const a = Math.abs(this.input[c & this.mask]);
      if (a > best) { best = a; at = c; }
    }
    return at;
  }

  grain() {
    this.ratio += (this.target - this.ratio) * 0.2;
    if (Math.abs(this.ratio - this.target) < 1e-4) this.ratio = this.target;

    const { ts, ratio } = this;
    this.warmth = this.floor && ratio < 1 ? Math.min(1, -2 * Math.log2(ratio)) : 0;
    const lowest = this.meanF0 ? Math.min(1, this.floor / Math.exp(this.meanF0)) : 0;
    this.applied = ratio < 1 ? Math.max(ratio, lowest) : ratio;
    const T = this.periodAt(ts);
    const voiced = T > 0 && ratio !== 1;
    let center = ts, left, right, hop, gain = 1, stretch = 1;

    if (voiced) {
      if (this.mark < 0) this.mark = this.prevMark = this.firstMark(ts, T);
      while (this.mark < ts) {
        this.prevMark = this.mark;
        this.mark = this.nextMark(this.mark, T);
      }
      center = ts - this.prevMark < this.mark - ts ? this.prevMark : this.mark;
      hop = T / this.applied;
      stretch = Math.max(0.72, ratio ** this.follow);
      right = T / stretch;
      left = this.prevVoiced ? right : this.prevHop;
      gain = Math.sqrt(stretch / this.applied);
    } else {
      this.mark = -1;
      hop = right = this.unvoicedHop;
      left = this.prevHop;
    }
    this.overlapAdd(center, Math.min(left, this.maxT), right, gain, stretch);
    this.prevVoiced = voiced;
    this.prevHop = hop;
    this.ts = ts + hop;
  }

  overlapAdd(center, left, right, gain, stretch) {
    const { input, output, mask, ts } = this;
    const to = Math.floor(ts + right);
    for (let i = Math.ceil(ts - left); i <= to; i++) {
      const d = i - ts;
      const w = gain * (0.5 + 0.5 * Math.cos((Math.PI * d) / (d < 0 ? left : right)));
      // interpolación cúbica
      const pos = center + d * stretch;
      const k = Math.floor(pos);
      const f = pos - k;
      const a = input[(k - 1) & mask], b = input[k & mask], c = input[(k + 1) & mask], e = input[(k + 2) & mask];
      output[i & mask] += w * (b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a))));
    }
  }
}
