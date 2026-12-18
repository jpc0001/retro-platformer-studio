export function createDefaultSounds() {
  return {
    jump:    { label: 'Jump',        wave: 'square',   pitch: 300, endPitch: 680, duration: 0.14 },
    coin:    { label: 'Coin / ? Block', wave: 'square', pitch: 980, endPitch: 1380, duration: 0.15 },
    blaster: { label: 'Arm Cannon',  wave: 'sawtooth', pitch: 880, endPitch: 240, duration: 0.11 },
    break:   { label: 'Block Break', wave: 'noise',    pitch: 240, endPitch: 80,  duration: 0.16 },
    stomp:   { label: 'Enemy Stomp', wave: 'triangle', pitch: 380, endPitch: 120, duration: 0.12 },
    spring:  { label: 'Spring Boing',wave: 'triangle', pitch: 220, endPitch: 860, duration: 0.22 },
    powerup: { label: 'Power-Up',    wave: 'square',   pitch: 440, endPitch: 990, duration: 0.34 },
    hurt:    { label: 'Hurt',        wave: 'sawtooth', pitch: 260, endPitch: 90,  duration: 0.22 },
    win:     { label: 'Course Clear',wave: 'square',   pitch: 523, endPitch: 1046,duration: 0.45 },
  };
}

export class RetroAudio {
  constructor() {
    this.ctx = null;
    this.volume = 0.65;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
  }

  play(key, soundsMap) {
    if (this.volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const cfg = (soundsMap && soundsMap[key]) || createDefaultSounds()[key];
    if (!cfg) return;

    const now = ctx.currentTime;
    const dur = Math.max(0.04, Math.min(0.8, cfg.duration));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.28, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    gain.connect(ctx.destination);

    // Special multi-note fanfares for powerup & win
    if (key === 'powerup' || key === 'win') {
      const notes = key === 'win'
        ? [1, 1.25, 1.5, 2.0]
        : [1, 1.2, 1.5, 1.8];
      const step = dur / notes.length;
      notes.forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        osc.type = cfg.wave === 'noise' ? 'square' : cfg.wave;
        osc.frequency.setValueAtTime(cfg.pitch * mult, now + idx * step);
        osc.connect(gain);
        osc.start(now + idx * step);
        osc.stop(now + (idx + 1) * step);
      });
      return;
    }

    // Coin classic 2-tone ding
    if (key === 'coin') {
      const osc = ctx.createOscillator();
      osc.type = cfg.wave === 'noise' ? 'square' : cfg.wave;
      osc.frequency.setValueAtTime(cfg.pitch, now);
      osc.frequency.setValueAtTime(cfg.endPitch, now + dur * 0.35);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + dur);
      return;
    }

    if (cfg.wave === 'noise') {
      const bufferSize = Math.floor(ctx.sampleRate * dur);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(cfg.pitch * 3, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, cfg.endPitch * 2), now + dur);

      noise.connect(filter);
      filter.connect(gain);
      noise.start(now);
      noise.stop(now + dur);
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = cfg.wave;
    osc.frequency.setValueAtTime(Math.max(40, cfg.pitch), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.endPitch), now + dur);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + dur);
  }
}
