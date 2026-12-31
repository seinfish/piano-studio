import { describe, expect, it } from 'vitest';
import { midiToFreq } from '../src/audio/noteUtils';
import { PianoSpectrumTracker } from '../src/audio/pianoSpectrumDetector';

const SAMPLE_RATE = 48000;
const FFT_SIZE = 8192;
const BIN_COUNT = FFT_SIZE / 2;
const BIN_WIDTH = SAMPLE_RATE / FFT_SIZE;

function makeNoiseFloorSpectrum(floorDb = -75): Float32Array {
  const arr = new Float32Array(BIN_COUNT);
  arr.fill(floorDb);
  return arr;
}

function addPianoNoteToSpectrum(
  spec: Float32Array,
  midi: number,
  peakDb = -26
): void {
  const f0 = midiToFreq(midi);
  const harmonicOffsets = [0, -3, -7, -12];
  harmonicOffsets.forEach((dbOffset, idx) => {
    const h = idx + 1;
    const bin = Math.round((f0 * h) / BIN_WIDTH);
    const db = peakDb + dbOffset;
    if (bin >= 1 && bin < spec.length - 1) {
      spec[bin] = Math.max(spec[bin], db);
      spec[bin - 1] = Math.max(spec[bin - 1], db - 5);
      spec[bin + 1] = Math.max(spec[bin + 1], db - 5);
    }
  });
}

describe('PianoSpectrumTracker', () => {
  it('registers a gradual 8192-pt FFT ramp, ignores sustain, and re-triggers on repeated C->C', () => {
    const tracker = new PianoSpectrumTracker();
    const quiet = makeNoiseFloorSpectrum(-78);

    // Warm up quiet baseline
    tracker.processSpectrum(quiet, SAMPLE_RATE, FFT_SIZE, 0.002, 0, 60);

    // Simulate gradual 8192-pt FFT ramp-up as C4 enters the buffer
    const ramp1 = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(ramp1, 60, -42);
    const ramp2 = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(ramp2, 60, -30);

    const r1 = tracker.processSpectrum(ramp1, SAMPLE_RATE, FFT_SIZE, 0.04, 20, 60);
    expect(r1.noteOn).toBeNull(); // Frame 1 confirming

    const r2 = tracker.processSpectrum(ramp2, SAMPLE_RATE, FFT_SIZE, 0.08, 40, 60);
    expect(r2.noteOn).not.toBeNull(); // Frame 2 confirmed C4!
    expect(r2.noteOn!.midi).toBe(60);

    // Sustained decay should NOT double-trigger
    const decay = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(decay, 60, -36);
    expect(tracker.processSpectrum(decay, SAMPLE_RATE, FFT_SIZE, 0.05, 100, 60).noteOn).toBeNull();
    expect(tracker.processSpectrum(decay, SAMPLE_RATE, FFT_SIZE, 0.04, 220, 60).noteOn).toBeNull();

    // Second strike on C4 (Twinkle Twinkle C -> C) while still slightly ringing -> re-triggers!
    const repeatC4 = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(repeatC4, 60, -24);
    const rRepeat = tracker.processSpectrum(repeatC4, SAMPLE_RATE, FFT_SIZE, 0.09, 260, 60);
    expect(rRepeat.noteOn).not.toBeNull();
    expect(rRepeat.noteOn!.midi).toBe(60);
  });

  it('detects new target note E4 cleanly while previous note C4 is still sustaining', () => {
    const tracker = new PianoSpectrumTracker();
    const c4Ring = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(c4Ring, 60, -28);

    // C4 is already ringing
    for (let t = 0; t < 200; t += 20) {
      tracker.processSpectrum(c4Ring, SAMPLE_RATE, FFT_SIZE, 0.05, t, 64);
    }

    // E4 (64) is struck while C4 is still ringing
    const c4PlusE4 = makeNoiseFloorSpectrum(-76);
    addPianoNoteToSpectrum(c4PlusE4, 60, -32);
    addPianoNoteToSpectrum(c4PlusE4, 64, -24);

    tracker.processSpectrum(c4PlusE4, SAMPLE_RATE, FFT_SIZE, 0.09, 220, 64);
    const hit = tracker.processSpectrum(c4PlusE4, SAMPLE_RATE, FFT_SIZE, 0.085, 240, 64);
    expect(hit.noteOn).not.toBeNull();
    expect(hit.noteOn!.midi).toBe(64);
  });

  it('rejects broad speech-like formants and broadband clap bursts', () => {
    const tracker = new PianoSpectrumTracker();
    const quiet = makeNoiseFloorSpectrum(-78);
    tracker.processSpectrum(quiet, SAMPLE_RATE, FFT_SIZE, 0.002, 0, 60);

    const speech = makeNoiseFloorSpectrum(-75);
    for (let b = 40; b <= 90; b++) {
      speech[b] = -34 + Math.sin(b * 0.25) * 3;
    }

    for (let t = 20; t <= 200; t += 20) {
      const res = tracker.processSpectrum(speech, SAMPLE_RATE, FFT_SIZE, 0.07, t, 60);
      expect(res.noteOn).toBeNull();
    }

    const clap = makeNoiseFloorSpectrum(-30);
    for (let t = 220; t <= 260; t += 20) {
      const res = tracker.processSpectrum(clap, SAMPLE_RATE, FFT_SIZE, 0.15, t, 60);
      expect(res.noteOn).toBeNull();
    }
  });
});
