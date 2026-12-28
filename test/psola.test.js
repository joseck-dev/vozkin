import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchShifter } from '../src/psola.js';

const SR = 48000;
const FORMANTS = [[700, 90], [1220, 110], [2600, 160], [3500, 250]];

function vowel(f0, seconds = 2, scale = 1) {
  const x = new Float32Array(SR * seconds);
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    phase += (f0 * (1 + 0.01 * Math.sin((2 * Math.PI * 5 * i) / SR))) / SR;
    let s = 0;
    for (let h = 1; h * f0 < 5000; h++) s += Math.cos(2 * Math.PI * h * phase) / h;
    x[i] = s;
  }
  for (const [f, bw] of FORMANTS.map((p) => p.map((v) => v * scale))) {
    const r = Math.exp((-Math.PI * bw) / SR);
    const a1 = 2 * r * Math.cos((2 * Math.PI * f) / SR), a2 = -r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = (1 - a1 - a2) * x[i] + a1 * y1 + a2 * y2;
      y2 = y1; y1 = y; x[i] = y;
    }
  }
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return x.map((v) => (0.4 * v) / peak);
}

export function run(x, semitones, follow = 0, floor = 0) {
  const ps = new PitchShifter(SR);
  ps.setSemitones(semitones);
  ps.setFollow(follow);
  ps.setFloor(floor);
  const out = new Float32Array(x.length);
  for (let i = 0; i + 128 <= x.length; i += 128) ps.process(x.subarray(i, i + 128), out.subarray(i, i + 128));
  return { out, ps };
}

function pitch(x, at = SR) {
  let best = -1, lag = 0;
  for (let L = Math.floor(SR / 600); L <= SR / 50; L++) {
    let c = 0, e = 1e-9, g = 1e-9;
    for (let i = at; i < at + 4000; i++) { c += x[i] * x[i + L]; e += x[i] ** 2; g += x[i + L] ** 2; }
    c /= Math.sqrt(e * g);
    if (c > best + 0.02) { best = c; lag = L; }
  }
  return SR / lag;
}

function bands(x) {
  const N = 8192, at = SR, edges = [300, 550, 850, 1100, 1450, 2000, 2800, 3800];
  const p = new Array(edges.length - 1).fill(0);
  for (let k = Math.ceil((300 * N) / SR); k < (3800 * N) / SR; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) {
      const w = x[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)), a = (2 * Math.PI * k * i) / N;
      re += w * Math.cos(a); im += w * Math.sin(a);
    }
    p[edges.findIndex((e) => e > (k * SR) / N) - 1] += re * re + im * im;
  }
  const total = p.reduce((a, b) => a + b);
  return p.map((v) => 10 * Math.log10(v / total));
}

for (const f0 of [110, 210]) for (const st of [-7, -4, 4, 7]) {
  test(`voz de ${f0} Hz a ${st} semitonos: tono exacto y mismo timbre`, (t) => {
    const want = f0 * 2 ** (st / 12);
    const { out } = run(vowel(f0), st);
    const got = pitch(out);
    const a = bands(out), b = bands(vowel(want));
    const err = Math.max(...a.map((v, i) => (b[i] > -25 ? Math.abs(v - b[i]) : 0)));
    t.diagnostic(`tono ${got.toFixed(1)} (ideal ${want.toFixed(1)}), desvío máximo de timbre ${err.toFixed(1)} dB`);
    assert.ok(Math.abs(got / want - 1) < 0.02);
    assert.ok(err < 6);
  });
}

for (const st of [-12, -7, -4, 4, 7]) {
  test(`a ${st} semitonos la resonancia acompaña al tono`, (t) => {
    const ratio = 2 ** (st / 12);
    const { out } = run(vowel(180), st, 0.35);
    const got = pitch(out);
    const a = bands(out), b = bands(vowel(180 * ratio, 2, ratio ** 0.35)), old = bands(run(vowel(180), st).out);
    const diff = (u) => Math.max(...u.map((v, i) => (b[i] > -25 ? Math.abs(v - b[i]) : 0)));
    t.diagnostic(`tono ${got.toFixed(1)}, desvío ${diff(a).toFixed(1)} dB (sin acompañar: ${diff(old).toFixed(1)} dB)`);
    assert.ok(Math.abs(got / (180 * ratio) - 1) < 0.02);
    assert.ok(diff(a) < 6);
  });
}

test('una voz de hombre no baja a la zona de carraspeo, y la aguda no se limita', () => {
  const low = pitch(run(vowel(115), -12, 0.5, 85).out);
  assert.ok(low > 82 && low < 88, `${low} Hz`);
  const soft = pitch(run(vowel(115), -3, 0.5, 85).out);
  assert.ok(Math.abs(soft / (115 * 2 ** (-3 / 12)) - 1) < 0.02, `${soft} Hz`);
  const high = pitch(run(vowel(115), 7, 0.35, 85).out);
  assert.ok(Math.abs(high / (115 * 2 ** (7 / 12)) - 1) < 0.02, `${high} Hz`);
});

test('a 0 semitonos la señal sale idéntica, solo con retardo', () => {
  const x = vowel(130);
  const { out, ps } = run(x, 0);
  let max = 0;
  for (let i = 10000; i < x.length - 128; i++) max = Math.max(max, Math.abs(out[i] - x[i - ps.delay]));
  assert.ok(max < 1e-4, `error ${max}`);
  assert.ok(ps.latency < 0.045);
});

test('el ruido (s, f) pasa sin alterarse aunque cambie el tono', () => {
  let s = 1, prev = 0;
  const x = new Float32Array(SR).map(() => { s = (s * 16807) % 2147483647; const w = s / 2147483647 - 0.5; const y = (w - prev) * 0.3; prev = w; return y; });
  const { out, ps } = run(x, 7);
  let err = 0, e = 0;
  for (let i = 10000; i < x.length - 128; i++) { err += (out[i] - x[i - ps.delay]) ** 2; e += x[i - ps.delay] ** 2; }
  assert.ok(err / e < 0.01, `error ${err / e}`);
});

test('mucho más rápido que el tiempo real', (t) => {
  const x = vowel(200, 4), t0 = performance.now();
  run(x, 5);
  const load = (performance.now() - t0) / 4000;
  t.diagnostic(`uso de un núcleo: ${(load * 100).toFixed(1)} %`);
  assert.ok(load < 0.4);
});
