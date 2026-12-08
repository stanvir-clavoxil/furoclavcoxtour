// Original sound effects synthesised live with the Web Audio API
// (no recorded / downloaded audio files are used).
let ctx = null;
let master = null;
let volume = 0.7;
let enabled = true;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function unlockAudio() { return !!ac(); }
export function setVolume(v) { volume = Math.max(0, Math.min(1, v)); if (master) master.gain.value = volume; }
export function setEnabled(v) { enabled = !!v; }
export const soundState = () => ({ enabled, volume, ready: !!ctx && ctx.state === 'running' });

function tone(freq, start, dur, { type = 'sine', gain = 0.3, attack = 0.01, release = 0.15, detune = 0 } = {}) {
  const c = ac(); if (!c || !enabled) return;
  const t0 = c.currentTime + start;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.value = freq; o.detune.value = detune;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.setValueAtTime(gain, t0 + Math.max(attack, dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(start, dur, { gain = 0.25, filter = 1200, q = 0.8, type = 'bandpass' } = {}) {
  const c = ac(); if (!c || !enabled) return;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = filter; f.Q.value = q;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(c.currentTime + start);
}

export const sounds = {
  test() { tone(660, 0, 0.18, { type: 'triangle' }); tone(880, 0.2, 0.25, { type: 'triangle' }); },
  tick() { tone(1046, 0, 0.12, { type: 'square', gain: 0.12 }); },
  countdownGo() { tone(1568, 0, 0.35, { type: 'square', gain: 0.14 }); },
  whoosh() { noise(0, 0.6, { gain: 0.3, filter: 900, q: 0.4 }); },
  drumroll(seconds = 4) {
    // snare-like noise hits that accelerate, ending in a crash
    let t = 0; let gap = 0.11;
    while (t < seconds) { noise(t, 0.08, { gain: 0.18 + 0.15 * (t / seconds), filter: 1800, q: 0.6 }); t += gap; gap = Math.max(0.035, gap * 0.985); }
  },
  reveal() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.6, { type: 'triangle', gain: 0.22 })); noise(0, 0.9, { gain: 0.15, filter: 6000, type: 'highpass' }); },
  fanfare(grand = false) {
    const chord = (fs, t, d) => fs.forEach((f) => { tone(f, t, d, { type: 'sawtooth', gain: 0.07 }); tone(f, t, d, { type: 'sawtooth', gain: 0.05, detune: 8 }); });
    chord([392, 493.88, 587.33], 0, 0.25); chord([392, 493.88, 587.33], 0.28, 0.2); chord([523.25, 659.25, 783.99], 0.52, grand ? 1.6 : 1.1);
    if (grand) chord([587.33, 739.99, 880], 1.9, 1.4);
  },
  applause(seconds = 3) {
    for (let t = 0; t < seconds; t += 0.03) noise(t + Math.random() * 0.02, 0.05, { gain: 0.05 + Math.random() * 0.07 * (1 - t / seconds), filter: 2500 + Math.random() * 2000, q: 1.5 });
  },
  confirm() { tone(783.99, 0, 0.2, { type: 'triangle', gain: 0.2 }); tone(1046.5, 0.18, 0.45, { type: 'triangle', gain: 0.22 }); },
};
