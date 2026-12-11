import { DrawSpeed, ThemeId } from './types';

/**
 * Harmonious pentatonic scales tuned to each of the four nature moods.
 * Every interval is purely consonant so rapid or slow captures always sing together.
 */
const THEME_SCALES: Record<ThemeId, number[]> = {
  // Morgentau: bright, dew-clear D-Major pentatonic
  morgentau: [
    146.83, 164.81, 185.0, 220.0, 246.94,
    293.66, 329.63, 369.99, 440.0, 493.88,
    587.33, 659.25, 739.99, 880.0, 987.77,
  ],
  // Abendhimmel: warm, golden C-Major pentatonic
  abendhimmel: [
    130.81, 146.83, 164.81, 196.0, 220.0,
    261.63, 293.66, 329.63, 392.0, 440.0,
    523.25, 587.33, 659.25, 783.99, 880.0,
  ],
  // Tiefsee: deep, crystalline F-Major / D-minor pentatonic
  tiefsee: [
    116.54, 130.81, 146.83, 174.61, 196.0,
    233.08, 261.63, 293.66, 349.23, 392.0,
    466.16, 523.25, 587.33, 698.46, 783.99,
  ],
  // Nachtgarten: silvery, tranquil G-Major pentatonic
  nachtgarten: [
    123.47, 146.83, 164.81, 196.0, 220.0,
    246.94, 293.66, 329.63, 392.0, 440.0,
    493.88, 587.33, 659.25, 783.99, 880.0,
  ],
};

/**
 * Procedural pentatonic Web Audio synthesizer (zero external audio files).
 * - Theme-tuned pentatonic singing bowls / harp / marimba tones with gentle stereo reverb
 * - Warm breathing wind & harmonic pad while actively drawing a line
 * - Soft muted water-drop tone on line dissolve / gentle touch
 * - Clean mobile AudioContext unlock via resume() on first tap
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbInput: GainNode | null = null;

  // Breathing wind + harmonic pad while actively drawing
  private padOsc1: OscillatorNode | null = null;
  private padOsc2: OscillatorNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private padGain: GainNode | null = null;

  private themeId: ThemeId = 'morgentau';
  private muted = false;
  private unlocked = false;

  isMuted(): boolean {
    return this.muted;
  }

  setTheme(themeId: ThemeId): void {
    this.themeId = themeId;
    if (this.ctx && this.padOsc1 && this.padOsc2) {
      const scale = THEME_SCALES[themeId];
      const now = this.ctx.currentTime;
      this.padOsc1.frequency.setTargetAtTime(scale[0], now, 0.35);
      this.padOsc2.frequency.setTargetAtTime(scale[3], now, 0.35);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.74, now, 0.06);
    }
  }

  /** Clean mobile AudioContext unlock on the very first user tap/gesture */
  unlock(): void {
    if (typeof window === 'undefined') return;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.74;
      this.masterGain.connect(this.ctx.destination);

      this.setupAmbientReverb();
      this.setupDrawingBreathPad();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Browser will allow resume on next direct gesture
      });
    }
    this.unlocked = true;
  }

  /** Dual-tap warm stereo shimmer delay acting as a light meditative room reverb */
  private setupAmbientReverb(): void {
    if (!this.ctx || !this.masterGain) return;

    this.reverbInput = this.ctx.createGain();
    this.reverbInput.gain.value = 0.32;

    const delayL = this.ctx.createDelay(1.2);
    delayL.delayTime.value = 0.23;
    const delayR = this.ctx.createDelay(1.2);
    delayR.delayTime.value = 0.34;

    const lpL = this.ctx.createBiquadFilter();
    lpL.type = 'lowpass';
    lpL.frequency.value = 1750;

    const lpR = this.ctx.createBiquadFilter();
    lpR.type = 'lowpass';
    lpR.frequency.value = 1550;

    const fbL = this.ctx.createGain();
    fbL.gain.value = 0.34;
    const fbR = this.ctx.createGain();
    fbR.gain.value = 0.31;

    this.reverbInput.connect(delayL);
    delayL.connect(lpL);
    lpL.connect(fbL);
    fbL.connect(delayR);

    this.reverbInput.connect(delayR);
    delayR.connect(lpR);
    lpR.connect(fbR);
    fbR.connect(delayL);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panL = this.ctx.createStereoPanner();
      panL.pan.value = -0.45;
      const panR = this.ctx.createStereoPanner();
      panR.pan.value = 0.45;
      lpL.connect(panL);
      panL.connect(this.masterGain);
      lpR.connect(panR);
      panR.connect(this.masterGain);
    } else {
      lpL.connect(this.masterGain);
      lpR.connect(this.masterGain);
    }
  }

  /** Soft warm harmonic pad + filtered silk-wind breath when actively drawing */
  private setupDrawingBreathPad(): void {
    if (!this.ctx || !this.masterGain) return;

    const scale = THEME_SCALES[this.themeId];

    // Harmonic warm fifth pad
    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0;

    this.padFilter = this.ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 420;
    this.padFilter.Q.value = 1.0;

    this.padOsc1 = this.ctx.createOscillator();
    this.padOsc1.type = 'sine';
    this.padOsc1.frequency.value = scale[0];

    this.padOsc2 = this.ctx.createOscillator();
    this.padOsc2.type = 'triangle';
    this.padOsc2.frequency.value = scale[3];

    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.2;

    this.padOsc1.connect(this.padFilter);
    this.padOsc2.connect(osc2Gain);
    osc2Gain.connect(this.padFilter);
    this.padFilter.connect(this.padGain);
    this.padGain.connect(this.masterGain);

    this.padOsc1.start();
    this.padOsc2.start();

    // Soft filtered pink-noise wind whisper (paper-brush / gentle breeze feel)
    const bufferLen = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferLen, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.04;
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 540;
    this.windFilter.Q.value = 1.4;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    noiseSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    noiseSrc.start();
  }

  /** Soft warm breathing wind/pad while drawing in open space, fades gently on stop */
  updateDrawingPad(active: boolean, speed: DrawSpeed, breathPhase: number): void {
    if (!this.ctx || !this.padGain || !this.padFilter || !this.windGain || !this.windFilter || !this.unlocked) {
      return;
    }

    const now = this.ctx.currentTime;
    const breathMod = 0.84 + 0.16 * Math.sin(breathPhase);
    const canSound = active && !this.muted;

    const targetPad = canSound ? (speed === 'slow' ? 0.048 : 0.032) * breathMod : 0;
    const targetWind = canSound ? (speed === 'slow' ? 0.036 : 0.05) * breathMod : 0;
    const targetCutoff = speed === 'slow' ? 400 + 85 * breathMod : 640 + 100 * breathMod;
    const targetWindFreq = speed === 'slow' ? 480 + 70 * breathMod : 760 + 120 * breathMod;

    this.padGain.gain.setTargetAtTime(targetPad, now, active ? 0.16 : 0.24);
    this.windGain.gain.setTargetAtTime(targetWind, now, active ? 0.12 : 0.22);
    this.padFilter.frequency.setTargetAtTime(targetCutoff, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.18);
  }

  /** Gentle welcoming pentatonic shimmer when starting from the title screen */
  playWelcome(): void {
    if (this.muted || !this.ctx || this.ctx.state === 'suspended') return;
    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    this.triggerBowlTone(scale[5], now, 1.5, 0.11, -0.15);
    this.triggerBowlTone(scale[8], now + 0.09, 1.8, 0.09, 0.15);
  }

  /**
   * Singing-bowl / soft harp-marimba chime when closing a region.
   * Large areas trigger deep, resonant tones; small areas sparkle bright and high.
   */
  playCapture(areaPercent: number, speed: DrawSpeed, panNorm = 0): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') return;

    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    const pan = Math.max(-0.6, Math.min(0.6, panNorm));

    // Logarithmic inverse mapping: tiny facet -> high sparkle, huge capture -> deep singing bowl
    const clamped = Math.max(0.15, Math.min(30, areaPercent));
    const norm = Math.log1p(clamped) / Math.log1p(30); // 0 (tiny) -> 1 (huge)
    const maxIdx = scale.length - 1;
    const baseIdx = Math.max(
      1,
      Math.min(maxIdx - 1, Math.round((1 - norm) * (maxIdx - 2)) + 1),
    );
    const freq = scale[baseIdx];

    const duration = speed === 'slow' ? 1.85 + norm * 1.25 : 0.95 + norm * 0.55;
    const peakGain = speed === 'slow' ? 0.21 : 0.125;

    this.triggerBowlTone(freq, now, duration, peakGain, pan);

    // Slow mindful strokes reward with lush singing-bowl harmonies
    if (speed === 'slow' && areaPercent >= 2.0) {
      const harmonyIdx = Math.min(maxIdx, baseIdx + 2);
      this.triggerBowlTone(scale[harmonyIdx], now + 0.055, duration * 0.88, peakGain * 0.44, -pan * 0.5);
    }
    if (areaPercent >= 10) {
      const deepIdx = Math.max(0, baseIdx - 3);
      this.triggerBowlTone(scale[deepIdx], now + 0.025, duration * 1.22, peakGain * 0.52, pan * 0.3);
    }
  }

  private triggerBowlTone(
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    pan = 0,
  ): void {
    if (!this.ctx || !this.masterGain || !this.reverbInput) return;

    // Singing-bowl beating pair (fundamental + subtly detuned twin for warm shimmer)
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();

    const env = this.ctx.createGain();
    const twinGain = this.ctx.createGain();
    const overtoneGain = this.ctx.createGain();

    oscA.type = 'sine';
    oscA.frequency.setValueAtTime(freq, startTime);

    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(freq * 1.0018, startTime);
    twinGain.gain.setValueAtTime(0.42, startTime);

    // Gentle marimba/harp 2nd harmonic partial that fades earlier than the fundamental
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2.004, startTime);
    overtoneGain.gain.setValueAtTime(0.19, startTime);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration * 0.42);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);

    oscA.connect(env);
    oscB.connect(twinGain);
    twinGain.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, startTime);
      env.connect(panner);
      panner.connect(this.masterGain);
      panner.connect(this.reverbInput);
    } else {
      env.connect(this.masterGain);
      env.connect(this.reverbInput);
    }

    oscA.start(startTime);
    oscB.start(startTime);
    overtone.start(startTime);
    const stopAt = startTime + duration + 0.06;
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    overtone.stop(stopAt);
  }

  /** Soft, muted water-drop tone when a fading thread or touched trail dissolves */
  playDissolve(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;

    // Primary water droplet plop
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.075);
    osc.frequency.exponentialRampToValueAtTime(445, now + 0.19);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.25);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    env.connect(this.reverbInput);

    osc.start(now);
    osc.stop(now + 0.28);

    // Tiny soft secondary ripple droplet
    const osc2 = this.ctx.createOscillator();
    const env2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(680, now + 0.085);
    osc2.frequency.exponentialRampToValueAtTime(520, now + 0.18);
    env2.gain.setValueAtTime(0.0001, now + 0.085);
    env2.gain.linearRampToValueAtTime(0.045, now + 0.098);
    env2.gain.exponentialRampToValueAtTime(0.0004, now + 0.23);

    osc2.connect(env2);
    env2.connect(this.reverbInput);
    osc2.start(now + 0.085);
    osc2.stop(now + 0.26);
  }

  /** Serene ascending pentatonic blossom chord for the 75% light-flower round completion */
  playRoundComplete(festive = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;

    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    const indices = festive ? [2, 4, 5, 7, 9, 10, 12, 14] : [3, 5, 7, 9, 10, 12];
    const step = festive ? 0.085 : 0.13;
    indices.forEach((scaleIdx, i) => {
      const pan = ((i / (indices.length - 1)) - 0.5) * 0.78;
      this.triggerBowlTone(
        scale[Math.min(scale.length - 1, scaleIdx)],
        now + i * step,
        festive ? 2.9 : 2.7,
        festive ? 0.145 : 0.125,
        pan,
      );
    });
  }

  /** Crisp ascending crystalline chime tick while scores count up in the level-end celebration */
  playScoreTick(progress01: number): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') return;

    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    const idx = Math.min(
      scale.length - 1,
      Math.max(5, Math.floor(5 + Math.max(0, Math.min(1, progress01)) * (scale.length - 6))),
    );
    const freq = scale[idx];

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.075, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);

    osc.connect(env);
    env.connect(this.masterGain);
    env.connect(this.reverbInput);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** Radiant final triumph chord when total score finishes counting up */
  playCelebrationGrandChord(isNewHighScore = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;

    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    const chord = isNewHighScore ? [0, 5, 7, 10, 12, 14] : [0, 5, 7, 10, 12];
    chord.forEach((idx, i) => {
      const pan = ((i / (chord.length - 1)) - 0.5) * 0.65;
      this.triggerBowlTone(
        scale[Math.min(scale.length - 1, idx)],
        now + i * 0.045,
        3.2,
        i === 0 ? 0.17 : 0.13,
        pan,
      );
    });
  }

  /** Gentle descending pentatonic cadence when level countdown runs out */
  playTimeUp(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;

    const scale = THEME_SCALES[this.themeId];
    const now = this.ctx.currentTime;
    [9, 7, 5, 3].forEach((idx, i) => {
      this.triggerBowlTone(scale[idx], now + i * 0.15, 1.5, 0.11, (i - 1.5) * 0.2);
    });
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended' && this.unlocked) {
      this.ctx.resume().catch(() => {});
    }
  }

  destroy(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
