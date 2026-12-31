import {
  computeHammerFlux,
  computeRms,
  detectPitchYin,
  detectTargetNoteHarmonic,
  PianoNoteTracker,
  type NoteOnEvent,
  type PitchDetectionResult,
} from './pitchDetector';

export type MicStatus =
  | 'idle'
  | 'requesting'
  | 'listening'
  | 'permission-denied'
  | 'https-required'
  | 'unsupported'
  | 'error';

export type MicSensitivity = 'quiet' | 'normal' | 'noisy';

const MIC_GAIN_KEY = 'piano-studio.mic-gain.v1';
const MIC_SENSITIVITY_KEY = 'piano-studio.mic-sensitivity.v1';

function isIosOrIpad(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function loadSavedGain(): number {
  const fallback = isIosOrIpad() ? 3.2 : 1.2;
  if (typeof window === 'undefined') return fallback;
  const raw = window.localStorage.getItem(MIC_GAIN_KEY);
  const parsed = raw ? parseFloat(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 6.0) {
    return parsed;
  }
  return fallback;
}

function loadSavedSensitivity(): MicSensitivity {
  if (typeof window === 'undefined') return 'normal';
  const raw = window.localStorage.getItem(MIC_SENSITIVITY_KEY);
  if (raw === 'quiet' || raw === 'normal' || raw === 'noisy') {
    return raw;
  }
  return 'normal';
}

const SENSITIVITY_PRESETS: Record<
  MicSensitivity,
  {
    minRms: number;
    minOnsetRms: number;
    minClarity: number;
    minHarmonicRatio: number;
    ambientMultiplier: number;
  }
> = {
  quiet: {
    minRms: 0.006,
    minOnsetRms: 0.009,
    minClarity: 0.7,
    minHarmonicRatio: 2.0,
    ambientMultiplier: 1.5,
  },
  normal: {
    minRms: 0.01,
    minOnsetRms: 0.014,
    minClarity: 0.74,
    minHarmonicRatio: 2.5,
    ambientMultiplier: 1.8,
  },
  noisy: {
    minRms: 0.018,
    minOnsetRms: 0.025,
    minClarity: 0.8,
    minHarmonicRatio: 3.8,
    ambientMultiplier: 2.4,
  },
};

export interface MicFrameInfo {
  rms: number;
  ambientRms: number;
  livePitch: PitchDetectionResult | null;
  rawPitch: PitchDetectionResult | null;
}

export interface MicCallbacks {
  onStatusChange?: (status: MicStatus) => void;
  onFrame?: (info: MicFrameInfo) => void;
  onNoteOn?: (event: NoteOnEvent) => void;
}

export class MicInput {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private highpass: BiquadFilterNode | null = null;
  private inputGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private silentGain: GainNode | null = null;
  private buffer: Float32Array<ArrayBuffer> | null = null;
  private rafId: number | null = null;
  private sensitivity: MicSensitivity = loadSavedSensitivity();
  private gainValue = loadSavedGain();
  private targetMidi: number | null = null;
  private tracker = new PianoNoteTracker({
    minOnsetRms: SENSITIVITY_PRESETS[this.sensitivity].minOnsetRms,
    minClarity: SENSITIVITY_PRESETS[this.sensitivity].minClarity,
    minHarmonicRatio: SENSITIVITY_PRESETS[this.sensitivity].minHarmonicRatio,
    ambientMultiplier: SENSITIVITY_PRESETS[this.sensitivity].ambientMultiplier,
  });
  private callbacks: MicCallbacks = {};
  private status: MicStatus = 'idle';
  private paused = false;

  setCallbacks(callbacks: MicCallbacks): void {
    this.callbacks = callbacks;
  }

  setTargetMidi(midi: number | null): void {
    this.targetMidi = midi;
  }

  getStatus(): MicStatus {
    return this.status;
  }

  getSensitivity(): MicSensitivity {
    return this.sensitivity;
  }

  getGain(): number {
    return this.gainValue;
  }

  setGain(gain: number): void {
    const clamped = Math.max(0.5, Math.min(6.0, gain));
    this.gainValue = clamped;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MIC_GAIN_KEY, clamped.toFixed(1));
    }
    if (this.inputGain) {
      this.inputGain.gain.value = clamped;
    }
  }

  setSensitivity(level: MicSensitivity): void {
    this.sensitivity = level;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MIC_SENSITIVITY_KEY, level);
    }
    const preset = SENSITIVITY_PRESETS[level];
    this.tracker.updateOptions({
      minOnsetRms: preset.minOnsetRms,
      minClarity: preset.minClarity,
      minHarmonicRatio: preset.minHarmonicRatio,
      ambientMultiplier: preset.ambientMultiplier,
    });
  }

  private setStatus(status: MicStatus): void {
    this.status = status;
    this.callbacks.onStatusChange?.(status);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.tracker.resetActive();
    }
  }

  muteFor(ms: number): void {
    this.tracker.muteUntil(performance.now() + ms);
  }

  /**
   * Ensures the microphone is actively listening; if iOS/Safari ended the
   * track while backgrounded, restarts cleanly.
   */
  async ensureLive(): Promise<boolean> {
    if (this.status === 'listening') {
      const tracks = this.stream?.getAudioTracks() ?? [];
      const hasLiveTrack = tracks.some((t) => t.readyState === 'live');
      if (hasLiveTrack && this.audioCtx && this.audioCtx.state !== 'closed') {
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume().catch(() => {});
        }
        return true;
      }
      this.stop();
    }
    if (this.status === 'requesting') return false;
    return this.start();
  }

  async start(): Promise<boolean> {
    if (this.status === 'listening') return true;

    if (typeof window === 'undefined') return false;

    const isSecure =
      window.isSecureContext ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (!isSecure) {
      this.setStatus('https-required');
      return false;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus('unsupported');
      return false;
    }

    this.setStatus('requesting');

    try {
      // Disable voice-oriented DSP so acoustic piano harmonics stay intact;
      // fall back to basic audio constraints if a device rejects explicit flags.
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      } catch (constraintErr) {
        const errName = constraintErr instanceof Error ? constraintErr.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);

      // High-pass at 185 Hz to filter out room rumble and adult speech fundamentals
      // while keeping all treble-clef piano notes (C4 = 261.6 Hz and up) untouched.
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 185;
      highpass.Q.value = 0.7;

      // Preamp gain node (iPadOS Safari raw mic input is much quieter with AGC off)
      const inputGain = audioCtx.createGain();
      inputGain.gain.value = this.gainValue;

      // 2048-sample window (~42 ms at 48 kHz): half the latency and much less
      // bleed from the previous note's sustain tail.
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;

      // Connect through a zero-gain node to destination so Safari/WebKit and
      // Chromium always pull live frames into the AnalyserNode.
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(highpass);
      highpass.connect(inputGain);
      inputGain.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      this.stream = stream;
      this.audioCtx = audioCtx;
      this.source = source;
      this.highpass = highpass;
      this.inputGain = inputGain;
      this.analyser = analyser;
      this.silentGain = silentGain;
      this.buffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.tracker.resetActive();
      this.paused = false;

      this.setStatus('listening');
      this.loop();
      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setStatus('permission-denied');
      } else {
        this.setStatus('error');
      }
      return false;
    }
  }

  private loop = (): void => {
    if (this.status !== 'listening' || !this.analyser || !this.buffer || !this.audioCtx) {
      return;
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    this.analyser.getFloatTimeDomainData(this.buffer);
    const rms = computeRms(this.buffer);
    const preset = SENSITIVITY_PRESETS[this.sensitivity];

    if (!this.paused) {
      const now = performance.now();
      const sampleRate = this.audioCtx.sampleRate;
      const hammerFlux = computeHammerFlux(this.buffer, sampleRate);

      let detection = detectPitchYin(this.buffer, sampleRate, {
        minFreq: 210, // Above adult voice fundamentals, covers down to A3
        minRms: preset.minRms,
      });

      // If YIN was masked by a previous note's sustain, check harmonic comb
      // specifically for the expected target note.
      if (
        this.targetMidi !== null &&
        (!detection ||
          detection.clarity < preset.minClarity ||
          detection.harmonicRatio < preset.minHarmonicRatio ||
          (detection.midi !== this.targetMidi &&
            Math.abs(detection.midi - this.targetMidi) !== 12))
      ) {
        const targetDet = detectTargetNoteHarmonic(
          this.buffer,
          sampleRate,
          this.targetMidi,
          preset.minRms
        );
        if (targetDet) {
          detection = targetDet;
        }
      }

      const cleanLivePitch =
        detection &&
        detection.clarity >= preset.minClarity &&
        detection.harmonicRatio >= preset.minHarmonicRatio
          ? detection
          : null;
      this.callbacks.onFrame?.({
        rms,
        ambientRms: this.tracker.getAmbientRms(),
        livePitch: cleanLivePitch,
        rawPitch: detection,
      });

      const noteOn = this.tracker.process(
        detection,
        rms,
        now,
        hammerFlux,
        this.targetMidi
      );
      if (noteOn) {
        this.callbacks.onNoteOn?.(noteOn);
      }
    } else {
      this.callbacks.onFrame?.({
        rms: 0,
        ambientRms: this.tracker.getAmbientRms(),
        livePitch: null,
        rawPitch: null,
      });
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.highpass) {
      try {
        this.highpass.disconnect();
      } catch {
        // ignore
      }
      this.highpass = null;
    }
    if (this.inputGain) {
      try {
        this.inputGain.disconnect();
      } catch {
        // ignore
      }
      this.inputGain = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.buffer = null;
    this.tracker.resetActive();
    this.setStatus('idle');
  }
}

export const micInput = new MicInput();
