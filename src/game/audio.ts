export type MusicStation = 'auto' | 'lofi' | 'drive' | 'acoustic' | 'off';
export type ActiveTrackId = 'lofi' | 'drive' | 'acoustic';

export interface AudioStatus {
  playing: boolean;
  muted: boolean;
  station: MusicStation;
  activeTrack: ActiveTrackId;
  trackTitle: string;
  volume: number;
}

const TRACK_TITLES: Record<ActiveTrackId, string> = {
  lofi: 'Sunny Lo-Fi (Raag Breeze)',
  drive: 'Night Drive Groove',
  acoustic: 'Chai Acoustic Calm',
};

// Note frequency helper (MIDI -> Hz)
function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// Warm Indian-inspired sunlit pentatonic (C major pentatonic / Raag Bhupali)
const LOFI_CHORDS: number[][] = [
  [60, 64, 67, 71], // Cmaj7
  [57, 60, 64, 67], // Am7
  [53, 57, 60, 64], // Fmaj7
  [55, 59, 62, 67], // G6
];
const LOFI_MELODY: Array<number | null> = [
  76, null, 74, null, 72, null, 74, 76,
  null, 79, null, 76, 74, null, 72, null,
  72, null, 74, null, 76, null, 79, null,
  81, null, 79, null, 76, null, 74, null,
];

// Energetic Night Drive groove (A minor synth-pop feel)
const DRIVE_CHORDS: number[][] = [
  [57, 60, 64, 67], // Am7
  [53, 57, 60, 64], // Fmaj7
  [60, 64, 67, 71], // Cmaj7
  [55, 59, 62, 67], // G6
];
const DRIVE_ARP: number[] = [
  69, 72, 76, 79, 76, 72, 69, 72,
  65, 69, 72, 76, 72, 69, 65, 69,
  60, 64, 67, 71, 67, 64, 60, 64,
  67, 71, 74, 76, 74, 71, 67, 71,
];

// Calm Chai Acoustic (D major / warm drone + delicate pluck)
const ACOUSTIC_CHORDS: number[][] = [
  [50, 57, 62, 66], // Dadd9 open
  [55, 59, 62, 66], // Gmaj7
  [52, 55, 59, 62], // Em7
  [57, 61, 64, 69], // A
];
const ACOUSTIC_MELODY: Array<number | null> = [
  74, null, null, 78, null, 76, null, null,
  79, null, null, 78, null, 74, null, null,
  71, null, null, 74, null, 76, null, null,
  76, null, null, 73, null, 74, null, null,
];

export class CityAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;

  private muted = false;
  private volume = 0.55;
  private station: MusicStation = 'auto';
  private activeTrack: ActiveTrackId = 'lofi';
  private contextState = { driving: false, night: false };

  private schedulerTimer: number | null = null;
  private birdTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private stepTimer = 0;
  private isUnlocked = false;
  private onStatusChange?: (status: AudioStatus) => void;

  constructor(initialVolume = 0.55) {
    this.volume = Math.max(0, Math.min(1, initialVolume));
  }

  public setStatusListener(cb?: (status: AudioStatus) => void) {
    this.onStatusChange = cb;
  }

  public getStatus(): AudioStatus {
    return {
      playing: this.isUnlocked && !this.muted && this.station !== 'off',
      muted: this.muted,
      station: this.station,
      activeTrack: this.activeTrack,
      trackTitle: this.station === 'off' ? 'Radio Off' : TRACK_TITLES[this.activeTrack],
      volume: this.volume,
    };
  }

  private emitStatus() {
    this.onStatusChange?.(this.getStatus());
  }

  public unlock() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.station === 'off' ? 0 : 0.42;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      // Build reusable soft white-noise buffer for hi-hat / brushed snare
      const bufSize = this.ctx.sampleRate * 0.5;
      this.noiseBuffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.isUnlocked) {
      this.isUnlocked = true;
      this.nextStepTime = this.ctx.currentTime + 0.08;
      this.startSequencer();
      this.startAmbienceLoop();
    }
    this.emitStatus();
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.06);
    }
    if (this.engineGain && this.ctx && m) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
    this.emitStatus();
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.05
      );
    }
    this.emitStatus();
  }

  public setStation(station: MusicStation) {
    this.station = station;
    if (station !== 'off') {
      this.unlock();
      if (this.muted) {
        this.muted = false;
        if (this.masterGain && this.ctx) {
          this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.06);
        }
      }
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(station === 'off' ? 0 : 0.42, this.ctx.currentTime, 0.18);
    }
    this.resolveActiveTrack();
    this.emitStatus();
  }

  public cycleStation(): MusicStation {
    const order: MusicStation[] = ['auto', 'lofi', 'drive', 'acoustic', 'off'];
    const next = order[(order.indexOf(this.station) + 1) % order.length];
    this.setStation(next);
    return next;
  }

  public updateWorldContext(driving: boolean, night: boolean) {
    const changed = this.contextState.driving !== driving || this.contextState.night !== night;
    this.contextState.driving = driving;
    this.contextState.night = night;
    if (changed) {
      this.resolveActiveTrack();
    }
  }

  private resolveActiveTrack() {
    let target: ActiveTrackId = this.activeTrack;
    if (this.station === 'auto') {
      if (this.contextState.driving) target = 'drive';
      else if (this.contextState.night) target = 'acoustic';
      else target = 'lofi';
    } else if (this.station !== 'off') {
      target = this.station;
    }
    if (target !== this.activeTrack) {
      this.activeTrack = target;
      this.emitStatus();
    }
  }

  public isMuted() {
    return this.muted;
  }

  private startSequencer() {
    if (this.schedulerTimer !== null) return;
    this.schedulerTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const lookahead = 0.18;
      while (this.nextStepTime < this.ctx.currentTime + lookahead) {
        if (!this.muted && this.station !== 'off') {
          this.scheduleStep(this.stepIndex, this.nextStepTime, this.activeTrack);
        }
        const bpm = this.activeTrack === 'drive' ? 114 : this.activeTrack === 'lofi' ? 84 : 70;
        const sixteenth = 60 / bpm / 4;
        // Subtle swing for lo-fi feel
        const swing = this.activeTrack === 'lofi' && this.stepIndex % 2 === 1 ? sixteenth * 0.18 : 0;
        this.nextStepTime += sixteenth + swing;
        this.stepIndex = (this.stepIndex + 1) % 32;
      }
    }, 45);
  }

  private startAmbienceLoop() {
    if (this.birdTimer !== null) return;
    this.birdTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
      if (!this.contextState.night && !this.contextState.driving && Math.random() < 0.45) {
        this.playBirdChirp();
      }
    }, 3600);
  }

  private scheduleStep(step: number, time: number, track: ActiveTrackId) {
    if (!this.ctx || !this.musicGain) return;
    const bar = Math.floor(step / 8); // 4 bars across 32 steps
    const localStep = step % 8;

    if (track === 'lofi') {
      // Warm Rhodes chord on start of each bar
      if (localStep === 0) {
        this.playChordPad(LOFI_CHORDS[bar], time, 2.5, 0.085, 'triangle');
      }
      // Deep warm bass note
      if (localStep === 0 || localStep === 5) {
        const root = LOFI_CHORDS[bar][0] - 12;
        this.playBassNote(root, time, 0.55, 0.13);
      }
      // Soft kick & brushed snare
      if (localStep === 0 || localStep === 5) {
        this.playKick(time, 0.16);
      }
      if (localStep === 4) {
        this.playSoftSnare(time, 0.055);
      }
      if (localStep % 2 === 0) {
        this.playHiHat(time, 0.025);
      }
      // Sunlit plucked melody
      const note = LOFI_MELODY[step];
      if (note !== null) {
        this.playPluck(note, time, 0.48, 0.075);
      }
    } else if (track === 'drive') {
      // Punchy night-drive groove
      if (localStep === 0) {
        this.playChordPad(DRIVE_CHORDS[bar], time, 1.9, 0.07, 'sawtooth');
      }
      if (localStep % 2 === 0) {
        this.playBassNote(DRIVE_CHORDS[bar][0] - 12, time, 0.24, 0.14);
        this.playKick(time, 0.2);
      }
      if (localStep === 4) {
        this.playSoftSnare(time, 0.09);
      }
      if (localStep % 2 === 1) {
        this.playHiHat(time, 0.04);
      }
      const arpNote = DRIVE_ARP[step];
      this.playSynthArp(arpNote, time, 0.18, 0.052);
    } else {
      // Chai Acoustic calm ambient
      if (localStep === 0) {
        this.playChordPad(ACOUSTIC_CHORDS[bar], time, 3.2, 0.08, 'sine');
        this.playBassNote(ACOUSTIC_CHORDS[bar][0] - 12, time, 1.6, 0.08);
      }
      const mel = ACOUSTIC_MELODY[step];
      if (mel !== null) {
        this.playPluck(mel, time, 0.9, 0.07);
      }
    }
  }

  private playChordPad(midiNotes: number[], time: number, dur: number, vol: number, type: OscillatorType) {
    if (!this.ctx || !this.musicGain) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(type === 'sawtooth' ? 920 : 1200, time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol / midiNotes.length, time + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    filter.connect(gain);
    gain.connect(this.musicGain);

    for (const m of midiNotes) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(midiToFreq(m), time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    }
  }

  private playBassNote(midi: number, time: number, dur: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playPluck(midi: number, time: number, dur: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playSynthArp(midi: number, time: number, dur: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, time);
    filter.frequency.exponentialRampToValueAtTime(520, time + dur);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playKick(time: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  private playSoftSnare(time: number, vol: number) {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    src.start(time);
    src.stop(time + 0.12);
  }

  private playHiHat(time: number, vol: number) {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(5200, time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    src.start(time);
    src.stop(time + 0.06);
  }

  private playBirdChirp() {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const base = 2400 + Math.random() * 900;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t + i * 0.13);
      osc.frequency.exponentialRampToValueAtTime(base * 1.28, t + i * 0.13 + 0.07);
      gain.gain.setValueAtTime(0.001, t + i * 0.13);
      gain.gain.linearRampToValueAtTime(0.015, t + i * 0.13 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.13 + 0.09);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t + i * 0.13);
      osc.stop(t + i * 0.13 + 0.1);
    }
  }

  public updateFootsteps(dt: number, speed: number, running: boolean, grounded: boolean) {
    if (this.muted || !this.ctx || !grounded || speed < 0.8) {
      this.stepTimer = 0.08;
      return;
    }
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      this.stepTimer = running ? 0.27 : 0.42;
      this.playStep(running ? 0.05 : 0.032);
    }
  }

  private playStep(vol: number) {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, t);
    osc.frequency.exponentialRampToValueAtTime(50, t + 0.055);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  public updateEngine(driving: boolean, speedAbs: number) {
    if (!this.ctx || !this.sfxGain || this.muted || !driving) {
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }
    if (!this.engineOsc || !this.engineGain) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      filter.type = 'lowpass';
      filter.frequency.value = 185;
      gain.gain.value = 0;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start();
      this.engineOsc = osc;
      this.engineGain = gain;
    }
    const t = this.ctx.currentTime;
    const targetFreq = 48 + Math.min(28, speedAbs) * 4.1;
    const targetGain = 0.02 + Math.min(1, speedAbs / 24) * 0.032;
    this.engineOsc.frequency.setTargetAtTime(targetFreq, t, 0.08);
    this.engineGain.gain.setTargetAtTime(targetGain, t, 0.1);
  }

  public playHorn() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    [392, 493.88].forEach((freq) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.02);
      gain.gain.setValueAtTime(0.068, t + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playCoin() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    [659.25, 880, 1174.66].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.065);
      gain.gain.setValueAtTime(0.001, t + i * 0.065);
      gain.gain.linearRampToValueAtTime(0.085, t + i * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.065 + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t + i * 0.065);
      osc.stop(t + i * 0.065 + 0.24);
    });
  }

  public playLevelUp() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.09);
      gain.gain.setValueAtTime(0.001, t + i * 0.09);
      gain.gain.linearRampToValueAtTime(0.11, t + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t + i * 0.09);
      osc.stop(t + i * 0.09 + 0.38);
    });
  }

  public playSip() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 0.16);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  public playChatPop() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.06);
    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  public playDoor() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.11);
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  public playJump() {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.11);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public dispose() {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.birdTimer !== null) {
      window.clearInterval(this.birdTimer);
      this.birdTimer = null;
    }
    try {
      this.engineOsc?.stop();
    } catch {
      // ignore
    }
    void this.ctx?.close();
    this.ctx = null;
  }
}
