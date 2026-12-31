import { midiToFreq, midiToPitch } from './noteUtils';
import type { NoteOnEvent, PitchDetectionResult } from './pitchDetector';

export interface SpectrumDetectorOptions {
  minMidi?: number;
  maxMidi?: number;
  minPeakDb?: number;        // Minimum absolute harmonic peak level (dBFS)
  minProminenceDb?: number;  // Minimum dB above local surrounding frequency floor
  minOnsetJumpDb?: number;   // Minimum sudden dB jump for a percussive hammer strike
  minNeighborMarginDb?: number; // Must beat adjacent semitones by this many dB
  minHarmonicsPresent?: number; // Minimum number of harmonics above local floor
  minConfirmFrames?: number; // Consecutive frames to confirm a strike
  minRetriggerGapMs?: number; // Per-key cooldown for repeated strikes
}

const DEFAULT_SPECTRUM_OPTIONS: Required<SpectrumDetectorOptions> = {
  minMidi: 48, // C3
  maxMidi: 84, // C6
  minPeakDb: -56,
  minProminenceDb: 13,
  minOnsetJumpDb: 6,
  minNeighborMarginDb: 4,
  minHarmonicsPresent: 2,
  minConfirmFrames: 2,
  minRetriggerGapMs: 160,
};

const HARMONIC_WEIGHTS = [1.0, 0.85, 0.6, 0.35] as const;

export interface KeySpectrumScore {
  midi: number;
  prominenceDb: number;
  peakDb: number;
  harmonicsPresent: number;
  fundamentalProminenceDb: number;
}

/**
 * Evaluates all piano keys (C3..C6) against a Web Audio FFT magnitude spectrum
 * (dBFS array from AnalyserNode.getFloatFrequencyData).
 *
 * Uses local spectral prominence (peak dB minus surrounding frequency floor)
 * across harmonics f0, 2*f0, 3*f0, 4*f0 — cleanly separating sharp steel piano
 * strings from smeared vocal formants and broadband room noise.
 */
export function scorePianoSpectrum(
  freqDb: Float32Array,
  sampleRate: number,
  fftSize: number,
  minMidi = 48,
  maxMidi = 84
): KeySpectrumScore[] {
  const binWidth = sampleRate / fftSize;
  const maxBin = freqDb.length - 1;
  const scores: KeySpectrumScore[] = [];

  for (let midi = minMidi; midi <= maxMidi; midi++) {
    const f0 = midiToFreq(midi);
    let weightedProm = 0;
    let totalWeight = 0;
    let bestPeakDb = -160;
    let harmonicsPresent = 0;
    let fundamentalProminenceDb = 0;

    for (let h = 1; h <= HARMONIC_WEIGHTS.length; h++) {
      const freq = f0 * h;
      const centerBin = freq / binWidth;
      if (centerBin < 3 || centerBin >= maxBin - 8) continue;

      // Peak within ±1 bin (~±25 cents around equal-tempered pitch)
      const lo = Math.max(1, Math.floor(centerBin) - 1);
      const hi = Math.min(maxBin, Math.ceil(centerBin) + 1);
      let peakDb = -160;
      for (let b = lo; b <= hi; b++) {
        if (freqDb[b] > peakDb) peakDb = freqDb[b];
      }

      // Local spectral floor: average of bins 4..8 away on both sides
      // (outside the harmonic lobe, inside the local formant/noise neighborhood)
      let floorSum = 0;
      let floorCount = 0;
      for (let offset = 4; offset <= 8; offset++) {
        const bLow = Math.round(centerBin) - offset;
        const bHigh = Math.round(centerBin) + offset;
        if (bLow >= 1 && bLow <= maxBin) {
          floorSum += freqDb[bLow];
          floorCount++;
        }
        if (bHigh >= 1 && bHigh <= maxBin) {
          floorSum += freqDb[bHigh];
          floorCount++;
        }
      }
      const localFloorDb = floorCount > 0 ? floorSum / floorCount : -120;
      const prom = Math.max(0, peakDb - localFloorDb);

      if (h === 1) {
        fundamentalProminenceDb = prom;
      }
      if (prom >= 10) {
        harmonicsPresent++;
      }
      if (peakDb > bestPeakDb) {
        bestPeakDb = peakDb;
      }

      const w = HARMONIC_WEIGHTS[h - 1];
      weightedProm += prom * w;
      totalWeight += w;
    }

    const prominenceDb = totalWeight > 0 ? weightedProm / totalWeight : 0;
    scores.push({
      midi,
      prominenceDb,
      peakDb: bestPeakDb,
      harmonicsPresent,
      fundamentalProminenceDb,
    });
  }

  return scores;
}

/**
 * Polyphonic acoustic-piano onset detector driven by 8192-point FFT spectra.
 * Tracks per-key baseline prominence so:
 * - Sudden percussive piano hammer strikes trigger cleanly even while previous notes ring.
 * - Smooth vocal swells, conversations, and ambient noise are rejected.
 * - Octave/12th overtone ghosts are suppressed in favor of the true fundamental.
 */
export class PianoSpectrumTracker {
  private opts: Required<SpectrumDetectorOptions>;
  private baselines = new Map<number, number>();
  private confirmCounts = new Map<number, number>();
  private lastTriggerMs = new Map<number, number>();
  private mutedUntilMs = 0;

  constructor(options: SpectrumDetectorOptions = {}) {
    this.opts = { ...DEFAULT_SPECTRUM_OPTIONS, ...options };
  }

  updateOptions(options: SpectrumDetectorOptions): void {
    this.opts = { ...this.opts, ...options };
  }

  muteUntil(timestampMs: number): void {
    this.mutedUntilMs = Math.max(this.mutedUntilMs, timestampMs);
    this.resetActive();
  }

  resetActive(): void {
    this.confirmCounts.clear();
  }

  processSpectrum(
    freqDb: Float32Array,
    sampleRate: number,
    fftSize: number,
    rms: number,
    timestampMs: number,
    targetMidi: number | null = null
  ): { livePitch: PitchDetectionResult | null; noteOn: NoteOnEvent | null } {
    if (timestampMs < this.mutedUntilMs) {
      return { livePitch: null, noteOn: null };
    }

    const scores = scorePianoSpectrum(
      freqDb,
      sampleRate,
      fftSize,
      this.opts.minMidi,
      this.opts.maxMidi
    );

    const byMidi = new Map<number, KeySpectrumScore>();
    for (const s of scores) {
      byMidi.set(s.midi, s);
    }

    const candidates: Array<{ score: KeySpectrumScore; jumpDb: number; isTarget: boolean }> = [];

    for (const s of scores) {
      const prevBase = this.baselines.get(s.midi) ?? s.prominenceDb;
      const jumpDb = s.prominenceDb - prevBase;

      const isTarget =
        targetMidi !== null &&
        (s.midi === targetMidi || Math.abs(s.midi - targetMidi) === 12);

      // Slightly more responsive for the expected target note; stricter for non-targets
      const reqPeak = isTarget ? this.opts.minPeakDb - 4 : this.opts.minPeakDb + 4;
      const reqProm = isTarget ? this.opts.minProminenceDb - 2.5 : this.opts.minProminenceDb + 4;
      const reqMargin = isTarget
        ? Math.max(2.5, this.opts.minNeighborMarginDb - 1)
        : this.opts.minNeighborMarginDb + 2;

      const leftProm = byMidi.get(s.midi - 1)?.prominenceDb ?? 0;
      const rightProm = byMidi.get(s.midi + 1)?.prominenceDb ?? 0;
      const beatsNeighbors =
        s.prominenceDb >= leftProm + reqMargin &&
        s.prominenceDb >= rightProm + reqMargin;

      // Suppress octave (m - 12) and 12th (m - 19) overtone ghosts
      const octaveBelow = byMidi.get(s.midi - 12);
      const isOctaveGhost =
        octaveBelow !== undefined &&
        octaveBelow.fundamentalProminenceDb >= 12 &&
        octaveBelow.prominenceDb >= s.prominenceDb * 0.72;

      const twelfthBelow = byMidi.get(s.midi - 19);
      const isTwelfthGhost =
        twelfthBelow !== undefined &&
        twelfthBelow.fundamentalProminenceDb >= 12 &&
        twelfthBelow.prominenceDb >= s.prominenceDb * 0.85;

      if (
        !isOctaveGhost &&
        !isTwelfthGhost &&
        beatsNeighbors &&
        s.fundamentalProminenceDb >= 10 &&
        s.peakDb >= reqPeak &&
        s.prominenceDb >= reqProm &&
        s.harmonicsPresent >= this.opts.minHarmonicsPresent
      ) {
        candidates.push({ score: s, jumpDb, isTarget });
      }

      // Update per-key baseline VERY slowly upward so the 8192-pt FFT ramp-up
      // never erases the onset jump; track downward fast so repeated notes re-arm.
      const alpha = s.prominenceDb > prevBase ? 0.04 : 0.35;
      this.baselines.set(s.midi, prevBase * (1 - alpha) + s.prominenceDb * alpha);
    }

    // Reject broadband impulsive bursts (e.g., loud clap/crash producing many unrelated peaks)
    if (candidates.length > 5) {
      this.confirmCounts.clear();
      return { livePitch: null, noteOn: null };
    }

    // Pick strongest candidate (preferring target note if cleanly present)
    candidates.sort((a, b) => {
      if (a.isTarget !== b.isTarget) return a.isTarget ? -1 : 1;
      return b.score.prominenceDb - a.score.prominenceDb;
    });

    const top = candidates[0] ?? null;
    const livePitch: PitchDetectionResult | null = top
      ? {
          freq: midiToFreq(top.score.midi),
          midi: top.score.midi,
          pitch: midiToPitch(top.score.midi),
          cents: 0,
          clarity: Math.min(0.99, Math.max(0.5, top.score.prominenceDb / 30)),
          harmonicRatio: Math.max(1, top.score.prominenceDb / 3),
          rms,
        }
      : null;

    // Require sharp onset jump + consecutive frame confirmation for NoteOn
    let noteOn: NoteOnEvent | null = null;
    const activeSet = new Set<number>();

    for (const c of candidates) {
      const reqProm = c.isTarget
        ? this.opts.minProminenceDb - 2.5
        : this.opts.minProminenceDb + 4;
      const reqJump = c.isTarget
        ? Math.max(4, this.opts.minOnsetJumpDb - 1.5)
        : this.opts.minOnsetJumpDb + 3;
      const prevCount = this.confirmCounts.get(c.score.midi) ?? 0;

      // Start confirming on an onset jump, or continue confirming if still strongly prominent
      if (c.jumpDb >= reqJump || (prevCount > 0 && c.score.prominenceDb >= reqProm)) {
        const nextCount = prevCount + 1;
        this.confirmCounts.set(c.score.midi, nextCount);
        activeSet.add(c.score.midi);

        // Target note confirms immediately once it passes prominence + onset jump;
        // non-target notes require 3 steady frames so speech stays silent.
        const reqFrames = c.isTarget ? 1 : Math.max(this.opts.minConfirmFrames + 1, 3);
        const lastMs = this.lastTriggerMs.get(c.score.midi) ?? -Infinity;

        if (
          !noteOn &&
          nextCount >= reqFrames &&
          timestampMs - lastMs >= this.opts.minRetriggerGapMs
        ) {
          this.lastTriggerMs.set(c.score.midi, timestampMs);
          // Snap baseline up to current prominence so sustained decay won't re-trigger
          this.baselines.set(c.score.midi, c.score.prominenceDb);
          this.confirmCounts.set(c.score.midi, 0);
          noteOn = {
            midi: c.score.midi,
            pitch: midiToPitch(c.score.midi),
            freq: midiToFreq(c.score.midi),
            rms,
            timestampMs,
          };
        }
      }
    }

    // Clear stale confirmation counters for keys no longer active
    for (const midi of this.confirmCounts.keys()) {
      if (!activeSet.has(midi)) {
        this.confirmCounts.delete(midi);
      }
    }

    return { livePitch, noteOn };
  }
}
