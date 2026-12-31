import { freqToNearestNote } from './noteUtils';

export interface PitchDetectionResult {
  freq: number;
  midi: number;
  pitch: string;
  cents: number;
  clarity: number; // 0..1 (1 - yinMin)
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
 * YIN pitch detection algorithm (de Cheveigné & Kawahara, 2002).
 * Tuned for acoustic piano fundamentals with parabolic interpolation.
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

  // Fallback: global minimum only if still cleanly periodic
  if (tauEstimate === -1) {
    let bestTau = -1;
    let bestVal = 0.22;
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
  const nearest = freqToNearestNote(freq);

  return {
    freq,
    midi: nearest.midi,
    pitch: nearest.pitch,
    cents: nearest.cents,
    clarity,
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
  retriggerRmsRatio?: number;
  minRetriggerGapMs?: number;
  minNoteGapMs?: number;
  minOnsetRms?: number;
  ambientMultiplier?: number;
}

const DEFAULT_TRACKER_OPTIONS: Required<TrackerOptions> = {
  minStableFrames: 2,
  maxCentsOffset: 38,
  maxPitchDriftCents: 26,
  minClarity: 0.78,
  retriggerRmsRatio: 1.38,
  minRetriggerGapMs: 170,
  minNoteGapMs: 75,
  minOnsetRms: 0.016,
  ambientMultiplier: 2.0,
};

/**
 * Stateful tracker that converts frame-by-frame YIN pitch estimates into clean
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
      const alpha = rms < this.ambientRms ? 0.12 : 0.03;
      this.ambientRms = this.ambientRms * (1 - alpha) + rms * alpha;
    }
  }

  private effectiveOnsetThreshold(): number {
    if (!this.hasAmbient) return this.opts.minOnsetRms;
    return Math.max(this.opts.minOnsetRms, this.ambientRms * this.opts.ambientMultiplier);
  }

  process(
    detection: PitchDetectionResult | null,
    rms: number,
    timestampMs: number
  ): NoteOnEvent | null {
    const prevRms = this.prevRms;
    this.prevRms = rms;

    if (timestampMs < this.mutedUntilMs) {
      return null;
    }

    const onsetThreshold = this.effectiveOnsetThreshold();

    if (
      !detection ||
      detection.clarity < this.opts.minClarity ||
      Math.abs(detection.cents) > this.opts.maxCentsOffset
    ) {
      // Update ambient noise floor on non-piano frames
      this.updateAmbient(rms);
      if (rms < onsetThreshold * 0.65) {
        this.resetActive();
      }
      return null;
    }

    const timeSinceLast = timestampMs - this.lastNoteOnMs;

    // Track decay trough for repeated-note re-triggering
    if (this.activeMidi === detection.midi) {
      this.minRmsSinceLastNote = Math.min(this.minRmsSinceLastNote, rms);
      const hasAttackSpike =
        rms >= onsetThreshold &&
        (rms > prevRms * this.opts.retriggerRmsRatio ||
          rms > this.minRmsSinceLastNote * this.opts.retriggerRmsRatio);

      if (hasAttackSpike && timeSinceLast >= this.opts.minRetriggerGapMs) {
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
    // (piano strings hold steady pitch; human speech glides)
    if (this.candidateMidi === detection.midi) {
      const nextMin = Math.min(this.candidateCentsMin, detection.cents);
      const nextMax = Math.max(this.candidateCentsMax, detection.cents);
      if (nextMax - nextMin > this.opts.maxPitchDriftCents) {
        // Pitch is gliding (likely speech/singing) — restart stability window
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
      this.candidateFrames >= this.opts.minStableFrames &&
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
