import { midiToFreq, midiToPitch } from './noteUtils';
import type { NoteOnEvent, PitchDetectionResult } from './pitchDetector';

export interface SpectrumDetectorOptions {
  minMidi?: number;
  maxMidi?: number;
  minPeakDb?: number;           // Minimum absolute harmonic peak level (dBFS)
  minProminenceDb?: number;     // Minimum dB above local surrounding frequency floor
  minOnsetJumpDb?: number;      // Minimum peak dB jump to re-trigger an already-ringing key
  minNeighborMarginDb?: number; // Must beat adjacent semitones by this many dB
  minHarmonicsPresent?: number; // Minimum number of harmonics above local floor
  minConfirmFrames?: number;    // Consecutive frames to confirm a strike
  minRetriggerGapMs?: number;   // Per-key cooldown for repeated strikes
}

const DEFAULT_SPECTRUM_OPTIONS: Required<SpectrumDetectorOptions> = {
  minMidi: 48, // C3
  maxMidi: 84, // C6
  minPeakDb: -56,
  minProminenceDb: 13,
  minOnsetJumpDb: 3.5,
  minNeighborMarginDb: 4,
  minHarmonicsPresent: 2,
  minConfirmFrames: 2,
  minRetriggerGapMs: 180,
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

interface ActiveKeyState {
  minPeakDb: number;
  minRms: number;
  lastTriggerMs: number;
  missedFrames: number;
}

/**
 * Polyphonic acoustic-piano onset detector driven by 8192-point FFT spectra.
 *
 * Key invariant: if a piano note is clean enough to appear in `livePitch`
 * for `minConfirmFrames`, it WILL trigger `noteOn` — no separate fragile
 * jump threshold can block a brand-new key strike. Already-ringing keys
 * are held in `activeKeys` so sustain never double-triggers, and re-arm on
 * either key release or a fresh +3.5 dB / 1.25x RMS strike.
 */
export class PianoSpectrumTracker {
  private opts: Required<SpectrumDetectorOptions>;
  private confirmCounts = new Map<number, number>();
  private activeKeys = new Map<number, ActiveKeyState>();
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
    this.activeKeys.clear();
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

    const candidates: Array<{ score: KeySpectrumScore; isTarget: boolean }> = [];

    for (const s of scores) {
      const isTarget =
        targetMidi !== null &&
        (s.midi === targetMidi || Math.abs(s.midi - targetMidi) === 12);

      // Target note is responsive; non-target notes require stricter piano lock so speech stays quiet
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
        octaveBelow.fundamentalProminenceDb >= 10 &&
        octaveBelow.prominenceDb >= s.prominenceDb * 0.72;

      const twelfthBelow = byMidi.get(s.midi - 19);
      const isTwelfthGhost =
        twelfthBelow !== undefined &&
        twelfthBelow.fundamentalProminenceDb >= 10 &&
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
        candidates.push({ score: s, isTarget });
      }
    }

    // Reject broadband impulsive bursts producing many unrelated peaks
    if (candidates.length > 5) {
      this.confirmCounts.clear();
      return { livePitch: null, noteOn: null };
    }

    // Prefer target note if cleanly present, otherwise strongest prominence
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

    const presentMidis = new Set(candidates.map((c) => c.score.midi));
    let noteOn: NoteOnEvent | null = null;

    for (const c of candidates) {
      const midi = c.score.midi;
      const active = this.activeKeys.get(midi);

      if (active) {
        // Key is already ringing: track its decay trough and only re-trigger on a fresh strike
        active.missedFrames = 0;
        active.minPeakDb = Math.min(active.minPeakDb, c.score.peakDb);
        active.minRms = Math.min(active.minRms, rms);

        const peakJumpDb = c.score.peakDb - active.minPeakDb;
        const rmsJump = active.minRms > 0 ? rms / active.minRms : 1;
        const cooldownOk = timestampMs - active.lastTriggerMs >= this.opts.minRetriggerGapMs;

        if (
          !noteOn &&
          cooldownOk &&
          (peakJumpDb >= this.opts.minOnsetJumpDb || rmsJump >= 1.28)
        ) {
          active.lastTriggerMs = timestampMs;
          active.minPeakDb = c.score.peakDb;
          active.minRms = rms;
          noteOn = {
            midi,
            pitch: midiToPitch(midi),
            freq: midiToFreq(midi),
            rms,
            timestampMs,
          };
        }
        continue;
      }

      // Brand-new key (not currently ringing): confirm after consecutive clean frames
      const nextCount = (this.confirmCounts.get(midi) ?? 0) + 1;
      this.confirmCounts.set(midi, nextCount);

      const reqFrames = c.isTarget
        ? this.opts.minConfirmFrames
        : Math.max(this.opts.minConfirmFrames + 1, 3);

      if (!noteOn && nextCount >= reqFrames) {
        this.confirmCounts.delete(midi);
        this.activeKeys.set(midi, {
          minPeakDb: c.score.peakDb,
          minRms: rms,
          lastTriggerMs: timestampMs,
          missedFrames: 0,
        });
        noteOn = {
          midi,
          pitch: midiToPitch(midi),
          freq: midiToFreq(midi),
          rms,
          timestampMs,
        };
      }
    }

    // Decay/release keys that are no longer present in candidates
    for (const midi of this.confirmCounts.keys()) {
      if (!presentMidis.has(midi)) {
        this.confirmCounts.delete(midi);
      }
    }
    for (const [midi, state] of this.activeKeys.entries()) {
      if (!presentMidis.has(midi)) {
        state.missedFrames += 1;
        // Release after 2 frames of absence so lifting a key re-arms it quickly
        if (state.missedFrames >= 2) {
          this.activeKeys.delete(midi);
        }
      }
    }

    return { livePitch, noteOn };
  }
}
