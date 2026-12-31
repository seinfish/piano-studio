import {
  computeRms,
  detectPitchYin,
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

function isIosOrIpad(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

const SENSITIVITY_PRESETS: Record<
  MicSensitivity,
  { minRms: number; minOnsetRms: number; minClarity: number; ambientMultiplier: number }
> = {
  quiet: { minRms: 0.008, minOnsetRms: 0.01, minClarity: 0.74, ambientMultiplier: 1.7 },
  normal: { minRms: 0.012, minOnsetRms: 0.016, minClarity: 0.78, ambientMultiplier: 2.0 },
  noisy: { minRms: 0.022, minOnsetRms: 0.028, minClarity: 0.84, ambientMultiplier: 2.5 },
};

export interface MicCallbacks {
  onStatusChange?: (status: MicStatus) => void;
  onFrame?: (info: { rms: number; livePitch: PitchDetectionResult | null }) => void;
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
  private sensitivity: MicSensitivity = 'normal';
  private gainValue = isIosOrIpad() ? 2.8 : 1.2;
  private tracker = new PianoNoteTracker({
    minOnsetRms: SENSITIVITY_PRESETS.normal.minOnsetRms,
    minClarity: SENSITIVITY_PRESETS.normal.minClarity,
    ambientMultiplier: SENSITIVITY_PRESETS.normal.ambientMultiplier,
  });
  private callbacks: MicCallbacks = {};
  private status: MicStatus = 'idle';
  private paused = false;

  setCallbacks(callbacks: MicCallbacks): void {
    this.callbacks = callbacks;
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
    const clamped = Math.max(0.5, Math.min(5.0, gain));
    this.gainValue = clamped;
    if (this.inputGain) {
      this.inputGain.gain.value = clamped;
    }
  }

  setSensitivity(level: MicSensitivity): void {
    this.sensitivity = level;
    const preset = SENSITIVITY_PRESETS[level];
    this.tracker.updateOptions({
      minOnsetRms: preset.minOnsetRms,
      minClarity: preset.minClarity,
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

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 4096;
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
      const detection = detectPitchYin(this.buffer, this.audioCtx.sampleRate, {
        minFreq: 210, // Above adult voice fundamentals, covers down to A3
        minRms: preset.minRms,
      });
      const cleanLivePitch =
        detection && detection.clarity >= preset.minClarity ? detection : null;
      this.callbacks.onFrame?.({ rms, livePitch: cleanLivePitch });

      const noteOn = this.tracker.process(detection, rms, now);
      if (noteOn) {
        this.callbacks.onNoteOn?.(noteOn);
      }
    } else {
      this.callbacks.onFrame?.({ rms: 0, livePitch: null });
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
