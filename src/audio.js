const VALID_WAVES = new Set(['square', 'triangle', 'sawtooth', 'noise']);

export function createDefaultSounds() {
  return {
    jump:    { label: 'Jump',           wave: 'square',   pitch: 300, endPitch: 680,  duration: 0.14 },
    coin:    { label: 'Coin / ? Block', wave: 'square',   pitch: 980, endPitch: 1380, duration: 0.15 },
    blaster: { label: 'Arm Cannon',     wave: 'sawtooth', pitch: 880, endPitch: 240,  duration: 0.11 },
    break:   { label: 'Block Break',    wave: 'noise',    pitch: 240, endPitch: 80,   duration: 0.16 },
    stomp:   { label: 'Enemy Stomp',    wave: 'triangle', pitch: 380, endPitch: 120,  duration: 0.12 },
    spring:  { label: 'Spring Boing',   wave: 'triangle', pitch: 220, endPitch: 860,  duration: 0.22 },
    cape:    { label: 'Cape Swoop',     wave: 'triangle', pitch: 260, endPitch: 640,  duration: 0.19 },
    door:    { label: 'Switch / Door',  wave: 'square',   pitch: 520, endPitch: 780,  duration: 0.18 },
    powerup: { label: 'Power-Up',       wave: 'square',   pitch: 440, endPitch: 990,  duration: 0.34 },
    hurt:    { label: 'Hurt',           wave: 'sawtooth', pitch: 260, endPitch: 90,   duration: 0.22 },
    win:     { label: 'Course Clear',   wave: 'square',   pitch: 523, endPitch: 1046, duration: 0.45 },
  };
}

function clampFinite(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export class RetroAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.volume = 0.65;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.ratio.value = 6;

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  getNoiseBuffer(ctx) {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  setVolume(v) {
    this.volume = clampFinite(v, 0, 1, 0.65);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  play(key, soundsMap, { allowResumePlay = false } = {}) {
    if (this.volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Avoid scheduling queued audio bursts while context is still suspended
    if (ctx.state !== 'running') {
      if (allowResumePlay) {
        ctx.resume()
          .then(() => {
            if (ctx.state === 'running') this.triggerVoice(ctx, key, soundsMap);
          })
          .catch(() => {});
      }
      return;
    }

    this.triggerVoice(ctx, key, soundsMap);
  }

  triggerVoice(ctx, key, soundsMap) {
    const defaults = createDefaultSounds();
    const fallback = defaults[key] || defaults.jump;
    const raw = (soundsMap && soundsMap[key]) || fallback;

    const maxFreq = Math.max(1600, ctx.sampleRate / 2 - 200);
    const wave = VALID_WAVES.has(raw.wave) ? raw.wave : fallback.wave;
    const pitch = clampFinite(raw.pitch, 40, maxFreq, fallback.pitch);
    const endPitch = clampFinite(raw.endPitch, 40, maxFreq, fallback.endPitch);
    const dur = clampFinite(raw.duration, 0.04, 0.8, fallback.duration);

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(this.masterGain);

    // Multi-note fanfares: single click-free oscillator stepping through notes with sustained body
    if (key === 'powerup' || key === 'win') {
      const osc = ctx.createOscillator();
      osc.type = wave === 'noise' ? 'square' : wave;
      const ratios = key === 'win'
        ? [0, 0.33, 0.66, 1]
        : [0, 0.35, 0.7, 1];
      const step = dur / ratios.length;

      ratios.forEach((t, idx) => {
        const freq = pitch + (endPitch - pitch) * t;
        osc.frequency.setValueAtTime(clampFinite(freq, 40, maxFreq, pitch), now + idx * step);
      });

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.26, now + 0.012);
      gain.gain.setValueAtTime(0.24, now + dur * 0.75);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + dur + 0.01);
      return;
    }

    // Classic NES/SNES descending defeat jingle for the death cutscene
    if (key === 'death') {
      const notes = [440, 415.3, 392, 349.2, 246.9];
      const offsets = [0, 0.11, 0.22, 0.34, 0.47];
      const totalDur = 0.78;

      const lead = ctx.createOscillator();
      const bass = ctx.createOscillator();
      const bassGain = ctx.createGain();
      lead.type = 'square';
      bass.type = 'triangle';
      bassGain.gain.value = 0.55;

      notes.forEach((freq, idx) => {
        const t = now + offsets[idx];
        const safeFreq = clampFinite(freq, 40, maxFreq, 320);
        lead.frequency.setValueAtTime(safeFreq, t);
        bass.frequency.setValueAtTime(clampFinite(safeFreq * 0.5, 40, maxFreq, 160), t);
      });
      // Slight downward pitch droop on the final note for retro arcade drama
      lead.frequency.exponentialRampToValueAtTime(196, now + totalDur);
      bass.frequency.exponentialRampToValueAtTime(98, now + totalDur);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.012);
      gain.gain.setValueAtTime(0.22, now + 0.52);
      gain.gain.exponentialRampToValueAtTime(0.001, now + totalDur);

      lead.connect(gain);
      bass.connect(bassGain);
      bassGain.connect(gain);

      lead.onended = () => {
        lead.disconnect();
        bass.disconnect();
        bassGain.disconnect();
        gain.disconnect();
      };
      lead.start(now);
      bass.start(now);
      lead.stop(now + totalDur + 0.01);
      bass.stop(now + totalDur + 0.01);
      return;
    }

    // Classic 2-tone coin chime
    if (key === 'coin') {
      const osc = ctx.createOscillator();
      osc.type = wave === 'noise' ? 'square' : wave;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.setValueAtTime(endPitch, now + dur * 0.35);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.25, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + dur + 0.01);
      return;
    }

    // Cached retro white-noise channel for block breaks/explosions
    if (wave === 'noise') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(clampFinite(pitch * 3, 80, maxFreq, 720), now);
      filter.frequency.exponentialRampToValueAtTime(clampFinite(endPitch * 2, 80, maxFreq, 160), now + dur);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.3, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noise.connect(filter);
      filter.connect(gain);
      noise.onended = () => {
        noise.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      noise.start(now);
      noise.stop(now + dur + 0.01);
      return;
    }

    // Standard retro pitch-sweep voice
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(endPitch, now + dur);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }
}
