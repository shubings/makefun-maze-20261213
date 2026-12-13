// Synthesized harbor sounds — no audio files, everything is WebAudio.
//
// A soft foghorn, footsteps on wet stone, the chime of an ember coin, the
// clunk of the beacon gate. The context is created lazily on the first
// user gesture so browsers never block it, and M (or the Sound button)
// silences the whole harbor.

export class HarborAudio {
  constructor() {
    this.context = null;
    this.muted = false;
    this.master = null;
  }

  /** Create/resume the context. Safe to call on every gesture. */
  wake() {
    if (!this.context) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.context = new AC();
      this.master = this.context.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone({ freq, endFreq = freq, type = 'sine', at = 0, dur = 0.2, gain = 0.15 }) {
    if (!this.context || this.muted) return;
    const t0 = this.context.currentTime + at;
    const osc = this.context.createOscillator();
    const env = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise({ at = 0, dur = 0.08, gain = 0.05, lowpass = 900 }) {
    if (!this.context || this.muted) return;
    const t0 = this.context.currentTime + at;
    const length = Math.max(1, Math.floor(this.context.sampleRate * dur));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    const env = this.context.createGain();
    env.gain.value = gain;
    source.connect(filter).connect(env).connect(this.master);
    source.start(t0);
  }

  footstep() {
    this.noise({ dur: 0.05, gain: 0.025, lowpass: 500 });
  }

  bump() {
    this.tone({ freq: 90, endFreq: 60, type: 'triangle', dur: 0.09, gain: 0.06 });
  }

  coin() {
    this.tone({ freq: 1320, dur: 0.12, gain: 0.1 });
    this.tone({ freq: 1760, at: 0.06, dur: 0.18, gain: 0.09 });
  }

  key() {
    [880, 1174, 1568].forEach((freq, i) =>
      this.tone({ freq, at: i * 0.07, type: 'triangle', dur: 0.22, gain: 0.11 }),
    );
  }

  gateLocked() {
    this.tone({ freq: 160, endFreq: 110, type: 'square', dur: 0.16, gain: 0.05 });
    this.noise({ dur: 0.1, gain: 0.04, lowpass: 700 });
  }

  gateOpen() {
    this.noise({ dur: 0.5, gain: 0.05, lowpass: 400 });
    this.tone({ freq: 98, endFreq: 65, type: 'sawtooth', dur: 0.5, gain: 0.045 });
    this.tone({ freq: 523, at: 0.35, type: 'triangle', dur: 0.3, gain: 0.09 });
  }

  wispTouch() {
    this.tone({ freq: 740, endFreq: 220, type: 'sine', dur: 0.35, gain: 0.12 });
    this.noise({ dur: 0.25, gain: 0.05, lowpass: 1800 });
  }

  foghorn() {
    this.tone({ freq: 87, type: 'sawtooth', dur: 1.4, gain: 0.035 });
    this.tone({ freq: 130, type: 'triangle', dur: 1.4, gain: 0.03 });
  }

  levelClear() {
    [523, 659, 784, 1046].forEach((freq, i) =>
      this.tone({ freq, at: i * 0.11, type: 'triangle', dur: 0.4, gain: 0.11 }),
    );
    this.foghorn();
  }

  victory() {
    [392, 523, 659, 784, 1046, 1318].forEach((freq, i) =>
      this.tone({ freq, at: i * 0.13, type: 'triangle', dur: 0.55, gain: 0.11 }),
    );
  }
}
