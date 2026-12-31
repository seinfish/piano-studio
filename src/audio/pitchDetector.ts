import { freqToNearestNote, midiToFreq, midiToPitch } from './noteUtils';

export interface PitchDetectionResult {
  freq: number;
  midi: number;
  pitch: string;
  cents: number;
  clarity: number; // 0..1 (1 - yinMin)
  harmonicRatio: number; // peak-to-valley ratio (piano strings >> speech/noise)
  rms: number;
}

export interface YinOptions {
  minFreq?: number;
  maxFreq?: number;
  yinThreshold?: number;
  minRms?: number;
}

const DEFAULT_YIN_OPTIONS: Required<YinOptions> = {
  minFreq: 120,     // ~B2 (covers beginner piano range down to C3 cleanly)
  maxFreq: 1120,    // ~C#6
  yinThreshold: 0.16,
  minRms: 0.01,
};

export function computeRms(buffer: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = buffer[i];
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

/**
 * Computes single-frequency spectral power using a Hann-windowed Goertzel filter.
 * Very fast (~1 pass over buffer) and gives razor-sharp frequency resolution.
 */
export function goertzelPower(
  buffer: Float32Array,
  sampleRate: number,
  targetFreq: number
): number {
  if (targetFreq <= 0 || targetFreq >= sampleRate * 0.48) return 0;
  const n = buffer.length;
  const omega = (2 * Math.PI * targetFreq) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const invNMinus1 = (2 * Math.PI) / Math.max(1, n - 1);

  for (let i = 0; i < n; i++) {
    // Hann window prevents spectral leakage from adjacent frequencies
    const w = 0.5 * (1 - Math.cos(invNMinus1 * i));
    s0 = buffer[i] * w + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }

  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.max(0, power) / (n * n);
}

/**
 * Measures how "piano-string-like" a candidate frequency is by comparing energy
 * at its harmonic series (f0, 2*f0, 3*f0) against the in-between valley
 * frequencies (1.5*f0, 2.5*f0).
 *
 * Struck piano strings have razor-sharp discrete harmonics (ratio typically 10–60+);
 * human speech formants and room noise spread energy into the valleys (ratio ~1–4).
 */
export function computeHarmonicRatio(
  buffer: Float32Array,
  sampleRate: number,
  freq: number
): number {
  const e1 = goertzelPower(buffer, sampleRate, freq);
  const e2 = goertzelPower(buffer, sampleRate, freq * 2);
  const e3 = goertzelPower(buffer, sampleRate, freq * 3);

  const v1 = goertzelPower(buffer, sampleRate, freq * 1.5);
  const v2 = goertzelPower(buffer, sampleRate, freq * 2.5);

  const harmonicEnergy = e1 + e2 + e3;
  const valleyEnergy = v1 + v2 + 1e-12;
  return harmonicEnergy / valleyEnergy;
}

/**
 * Computes high-frequency energy (1.5–4.0 kHz) to help detect piano hammer
 * transients on repeated notes when a string is already vibrating.
 */
export function computeHammerFlux(
  buffer: Float32Array,
  sampleRate: number
): number {
  return (
    goertzelPower(buffer, sampleRate, 1800) +
    goertzelPower(buffer, sampleRate, 2600) +
    goertzelPower(buffer, sampleRate, 3400)
  );
}

/**
 * Target-note harmonic detector: checks if the specific expected piano key is
 * ringing strongly even when a previous note's sustain is still decaying.
 */
export function detectTargetNoteHarmonic(
  buffer: Float32Array,
  sampleRate: number,
  targetMidi: number,
  minRms = 0.012
): PitchDetectionResult | null {
  const rms = computeRms(buffer);
  if (rms < minRms) return null;

  const freq = midiToFreq(targetMidi);
  const e1 = goertzelPower(buffer, sampleRate, freq);
  const e2 = goertzelPower(buffer, sampleRate, freq * 2);
  const e3 = goertzelPower(buffer, sampleRate, freq * 3);
  const targetEnergy = e1 + e2 + e3;

  // Compare against adjacent notes outside the 2048-sample Hann mainlobe:
  // ±2 semitones on f0 (~37 Hz at E4) and ±1 semitone on 2*f0 and 3*f0.
  const lowNeighbor =
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi - 2)) +
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi - 1) * 2) +
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi - 1) * 3);
  const highNeighbor =
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi + 2)) +
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi + 1) * 2) +
    goertzelPower(buffer, sampleRate, midiToFreq(targetMidi + 1) * 3);
  const valley =
    goertzelPower(buffer, sampleRate, freq * 1.5) +
    goertzelPower(buffer, sampleRate, freq * 2.5);

  const neighborMax = Math.max(lowNeighbor, highNeighbor, 1e-12);
  const harmonicRatio = targetEnergy / (valley + 1e-12);
  const neighborRatio = targetEnergy / neighborMax;

  // Must dominate both its adjacent pitches and its inter-harmonic valleys
  if (harmonicRatio < 2.8 || neighborRatio < 2.6) {
    return null;
  }

  // Require the target harmonics to account for a meaningful share of frame energy
  // (Hann-windowed Goertzel scales power by ~1/8 relative to time-domain RMS^2)
  const totalPower = rms * rms + 1e-12;
  const energyShare = targetEnergy / totalPower;
  if (energyShare < 0.015) {
    return null;
  }

  return {
    freq,
    midi: targetMidi,
    pitch: midiToPitch(targetMidi),
    cents: 0,
    clarity: Math.min(0.96, 0.8 + Math.min(0.16, harmonicRatio / 120)),
    harmonicRatio,
    rms,
  };
}

/**
 * YIN pitch detection algorithm (de Cheveigné & Kawahara, 2002).
 * Tuned for acoustic piano fundamentals with parabolic interpolation and
 * harmonic-to-valley verification.
 */
export function detectPitchYin(
  buffer: Float32Array,
  sampleRate: number,
  options: YinOptions = {}
): PitchDetectionResult | null {
  const opts = { ...DEFAULT_YIN_OPTIONS, ...options };
  const rms = computeRms(buffer);
  if (rms < opts.minRms) {
    return null;
  }

  const maxLag = Math.min(Math.floor(buffer.length / 2), Math.ceil(sampleRate / opts.minFreq));
  const minLag = Math.max(2, Math.floor(sampleRate / opts.maxFreq));
  if (maxLag <= minLag) {
    return null;
  }

  const yinBuffer = new Float32Array(maxLag + 1);
  const windowSize = buffer.length - maxLag;

  // Step 1 & 2: Difference function d(tau)
  for (let tau = 1; tau <= maxLag; tau++) {
    let diffSum = 0;
    for (let i = 0; i < windowSize; i++) {
      const delta = buffer[i] - buffer[i + tau];
      diffSum += delta * delta;
    }
    yinBuffer[tau] = diffSum;
  }

  // Step 3: Cumulative mean normalized difference d'(tau)
  yinBuffer[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += yinBuffer[tau];
    yinBuffer[tau] = runningSum > 0 ? (yinBuffer[tau] * tau) / runningSum : 1;
  }

  // Step 4: Absolute threshold — pick the first local minimum below threshold
  let tauEstimate = -1;
  for (let tau = minLag; tau < maxLag; tau++) {
    if (yinBuffer[tau] < opts.yinThreshold) {
      while (tau + 1 < maxLag && yinBuffer[tau + 1] < yinBuffer[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback: global minimum if still fairly periodic (helps real acoustic pianos)
  if (tauEstimate === -1) {
    let bestTau = -1;
    let bestVal = 0.28;
    for (let tau = minLag; tau < maxLag; tau++) {
      if (yinBuffer[tau] < bestVal) {
        bestVal = yinBuffer[tau];
        bestTau = tau;
      }
    }
    if (bestTau === -1) return null;
    tauEstimate = bestTau;
  }

  // Step 5: Parabolic interpolation around tauEstimate
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxLag) {
    const s0 = yinBuffer[tauEstimate - 1];
    const s1 = yinBuffer[tauEstimate];
    const s2 = yinBuffer[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / betterTau;
  if (freq < opts.minFreq || freq > opts.maxFreq) {
    return null;
  }

  const clarity = Math.max(0, Math.min(1, 1 - yinBuffer[tauEstimate]));
  const harmonicRatio = computeHarmonicRatio(buffer, sampleRate, freq);
  const nearest = freqToNearestNote(freq);

  return {
    freq,
    midi: nearest.midi,
    pitch: nearest.pitch,
    cents: nearest.cents,
    clarity,
    harmonicRatio,
    rms,
  };
}

export interface NoteOnEvent {
  midi: number;
  pitch: string;
  freq: number;
  rms: number;
  timestampMs: number;
}

export interface TrackerOptions {
  minStableFrames?: number;
  maxCentsOffset?: number;
  maxPitchDriftCents?: number;
  minClarity?: number;
  minHarmonicRatio?: number;
  retriggerRmsRatio?: number;
  minRetriggerGapMs?: number;
  minNoteGapMs?: number;
  minOnsetRms?: number;
  ambientMultiplier?: number;
}

const DEFAULT_TRACKER_OPTIONS: Required<TrackerOptions> = {
  minStableFrames: 3,
  maxCentsOffset: 42,
  maxPitchDriftCents: 28,
  minClarity: 0.72,
  minHarmonicRatio: 2.5,
  retriggerRmsRatio: 1.28,
  minRetriggerGapMs: 160,
  minNoteGapMs: 75,
  minOnsetRms: 0.012,
  ambientMultiplier: 1.8,
};

/**
 * Stateful tracker that converts frame-by-frame pitch estimates into clean
 * acoustic piano NoteOn events while rejecting human speech and ambient noise.
 */
export class PianoNoteTracker {
  private opts: Required<TrackerOptions>;
  private candidateMidi: number | null = null;
  private candidateFrames = 0;
  private candidateCentsMin = Infinity;
  private candidateCentsMax = -Infinity;
  private candidatePeakRms = 0;
  private activeMidi: number | null = null;
  private lastNoteOnMs = -Infinity;
  private prevRms = 0;
  private prevHammerFlux = 0;
  private minRmsSinceLastNote = Infinity;
  private mutedUntilMs = 0;
  private ambientRms = 0;
  private hasAmbient = false;

  constructor(options: TrackerOptions = {}) {
    this.opts = { ...DEFAULT_TRACKER_OPTIONS, ...options };
  }

  updateOptions(options: TrackerOptions): void {
    this.opts = { ...this.opts, ...options };
  }

  muteUntil(timestampMs: number): void {
    this.mutedUntilMs = Math.max(this.mutedUntilMs, timestampMs);
    this.resetActive();
  }

  resetActive(): void {
    this.candidateMidi = null;
    this.candidateFrames = 0;
    this.candidateCentsMin = Infinity;
    this.candidateCentsMax = -Infinity;
    this.candidatePeakRms = 0;
    this.activeMidi = null;
    this.minRmsSinceLastNote = Infinity;
  }

  private updateAmbient(rms: number): void {
    if (!this.hasAmbient) {
      this.ambientRms = rms;
      this.hasAmbient = true;
    } else {
      // Track downward quickly, upward slowly so loud notes don't inflate the floor
      const alpha = rms < this.ambientRms ? 0.12 : 0.035;
      this.ambientRms = this.ambientRms * (1 - alpha) + rms * alpha;
    }
  }

  private effectiveOnsetThreshold(): number {
    if (!this.hasAmbient) return this.opts.minOnsetRms;
    return Math.max(this.opts.minOnsetRms, this.ambientRms * this.opts.ambientMultiplier);
  }

  getAmbientRms(): number {
    return this.ambientRms;
  }

  process(
    detection: PitchDetectionResult | null,
    rms: number,
    timestampMs: number,
    hammerFlux = 0,
    targetMidi: number | null = null
  ): NoteOnEvent | null {
    const prevRms = this.prevRms;
    const prevFlux = this.prevHammerFlux;
    this.prevRms = rms;
    this.prevHammerFlux = hammerFlux;

    if (timestampMs < this.mutedUntilMs) {
      return null;
    }

    const hasTarget = targetMidi !== null;
    const isExpectedPitch =
      detection !== null &&
      hasTarget &&
      (detection.midi === targetMidi || Math.abs(detection.midi - targetMidi) === 12);

    // Asymmetric gating when a target note is active:
    // - Matching the expected note is fast & forgiving so real piano presses never drop.
    // - Non-target notes (wrong-note hints) require stricter piano lock so speech never spams.
    const requiredClarity = !hasTarget
      ? this.opts.minClarity
      : isExpectedPitch
        ? Math.min(this.opts.minClarity, 0.7)
        : Math.max(this.opts.minClarity, 0.86);
    const requiredHarmonic = !hasTarget
      ? this.opts.minHarmonicRatio
      : isExpectedPitch
        ? Math.min(this.opts.minHarmonicRatio, 2.2)
        : Math.max(this.opts.minHarmonicRatio, 5.0);
    const requiredFrames = !hasTarget
      ? this.opts.minStableFrames
      : isExpectedPitch
        ? Math.min(this.opts.minStableFrames, 2)
        : Math.max(this.opts.minStableFrames, 4);
    const onsetThreshold = !hasTarget
      ? this.effectiveOnsetThreshold()
      : isExpectedPitch
        ? Math.max(
            this.opts.minOnsetRms * 0.85,
            this.ambientRms * Math.max(1.5, this.opts.ambientMultiplier * 0.8)
          )
        : Math.max(
            this.opts.minOnsetRms * 1.25,
            this.ambientRms * (this.opts.ambientMultiplier + 0.5)
          );

    if (
      !detection ||
      detection.clarity < requiredClarity ||
      detection.harmonicRatio < requiredHarmonic ||
      Math.abs(detection.cents) > this.opts.maxCentsOffset
    ) {
      // Update ambient noise floor on non-piano frames
      this.updateAmbient(rms);
      if (rms < this.effectiveOnsetThreshold() * 0.65) {
        this.resetActive();
      }
      return null;
    }

    const timeSinceLast = timestampMs - this.lastNoteOnMs;

    // Track decay trough + hammer transient for repeated-note re-triggering
    if (this.activeMidi === detection.midi) {
      this.minRmsSinceLastNote = Math.min(this.minRmsSinceLastNote, rms);
      const hasRmsSpike =
        rms >= onsetThreshold &&
        (rms > prevRms * this.opts.retriggerRmsRatio ||
          rms > this.minRmsSinceLastNote * this.opts.retriggerRmsRatio);
      const hasHammerBurst =
        rms >= onsetThreshold * 0.8 &&
        hammerFlux > 1e-6 &&
        prevFlux > 0 &&
        hammerFlux > prevFlux * 2.4;

      if ((hasRmsSpike || hasHammerBurst) && timeSinceLast >= this.opts.minRetriggerGapMs) {
        this.lastNoteOnMs = timestampMs;
        this.minRmsSinceLastNote = rms;
        return {
          midi: detection.midi,
          pitch: detection.pitch,
          freq: detection.freq,
          rms,
          timestampMs,
        };
      }
      return null;
    }

    // New pitch candidate: require locked pitch with minimal cents drift
    if (this.candidateMidi === detection.midi) {
      const nextMin = Math.min(this.candidateCentsMin, detection.cents);
      const nextMax = Math.max(this.candidateCentsMax, detection.cents);
      if (nextMax - nextMin > this.opts.maxPitchDriftCents) {
        this.candidateFrames = 1;
        this.candidateCentsMin = detection.cents;
        this.candidateCentsMax = detection.cents;
        this.candidatePeakRms = rms;
      } else {
        this.candidateFrames += 1;
        this.candidateCentsMin = nextMin;
        this.candidateCentsMax = nextMax;
        this.candidatePeakRms = Math.max(this.candidatePeakRms, rms);
      }
    } else {
      this.candidateMidi = detection.midi;
      this.candidateFrames = 1;
      this.candidateCentsMin = detection.cents;
      this.candidateCentsMax = detection.cents;
      this.candidatePeakRms = rms;
    }

    if (
      this.candidateFrames >= requiredFrames &&
      this.candidatePeakRms >= onsetThreshold &&
      timeSinceLast >= this.opts.minNoteGapMs
    ) {
      this.activeMidi = detection.midi;
      this.lastNoteOnMs = timestampMs;
      this.minRmsSinceLastNote = rms;
      return {
        midi: detection.midi,
        pitch: detection.pitch,
        freq: detection.freq,
        rms: this.candidatePeakRms,
        timestampMs,
      };
    }

    return null;
  }
}
