import { computeRms, type NoteOnEvent, type PitchDetectionResult } from './pitchDetector';
import {
  PianoSpectrumTracker,
  type SpectrumDetectorOptions,
} from './pianoSpectrumDetector';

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
const FFT_SIZE = 8192; // ~5.86 Hz bin resolution at 48 kHz in native C++ Web Audio

function isIosOrIpad(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function loadSavedGain(): number {
  const fallback = isIosOrIpad() ? 3.2 : 1.4;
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

const SENSITIVITY_PRESETS: Record<MicSensitivity, SpectrumDetectorOptions> = {
  quiet: {
    minPeakDb: -62,
    minProminenceDb: 10.5,
    minOnsetJumpDb: 3.0,
    minNeighborMarginDb: 3.5,
  },
  normal: {
    minPeakDb: -56,
    minProminenceDb: 13,
    minOnsetJumpDb: 3.5,
    minNeighborMarginDb: 4,
  },
  noisy: {
    minPeakDb: -46,
    minProminenceDb: 17,
    minOnsetJumpDb: 5.0,
    minNeighborMarginDb: 5.5,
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
  private timeBuffer: Float32Array<ArrayBuffer> | null = null;
  private freqBuffer: Float32Array<ArrayBuffer> | null = null;
  private rafId: number | null = null;
  private sensitivity: MicSensitivity = loadSavedSensitivity();
  private gainValue = loadSavedGain();
  private targetMidi: number | null = null;
  private tracker = new PianoSpectrumTracker(SENSITIVITY_PRESETS[this.sensitivity]);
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
    this.tracker.updateOptions(SENSITIVITY_PRESETS[level]);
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

      // High-pass at 185 Hz to remove low room rumble & adult speech fundamentals
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 185;
      highpass.Q.value = 0.7;

      // Preamp gain node (iPadOS Safari raw mic input is much quieter with AGC off)
      const inputGain = audioCtx.createGain();
      inputGain.gain.value = this.gainValue;

      // Native 8192-point FFT (~5.86 Hz per bin at 48 kHz) with low smoothing
      // so percussive piano attacks jump cleanly above the local spectral floor.
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.15;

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
      this.timeBuffer = new Float32Array(new ArrayBuffer(2048 * 4));
      this.freqBuffer = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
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
    if (
      this.status !== 'listening' ||
      !this.analyser ||
      !this.timeBuffer ||
      !this.freqBuffer ||
      !this.audioCtx
    ) {
      return;
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    const rms = computeRms(this.timeBuffer);

    if (!this.paused) {
      this.analyser.getFloatFrequencyData(this.freqBuffer);
      const now = performance.now();

      const { livePitch, noteOn } = this.tracker.processSpectrum(
        this.freqBuffer,
        this.audioCtx.sampleRate,
        FFT_SIZE,
        rms,
        now,
        this.targetMidi
      );

      this.callbacks.onFrame?.({
        rms,
        ambientRms: 0,
        livePitch,
        rawPitch: livePitch,
      });

      if (noteOn) {
        this.callbacks.onNoteOn?.(noteOn);
      }
    } else {
      this.callbacks.onFrame?.({
        rms: 0,
        ambientRms: 0,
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
    this.timeBuffer = null;
    this.freqBuffer = null;
    this.tracker.resetActive();
    this.setStatus('idle');
  }
}

export const micInput = new MicInput();
