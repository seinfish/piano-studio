import { describe, expect, it } from 'vitest';
import { midiToFreq, pitchToMidi } from '../src/audio/noteUtils';
import {
  computeHarmonicRatio,
  detectPitchYin,
  detectTargetNoteHarmonic,
  PianoNoteTracker,
} from '../src/audio/pitchDetector';

function synthesizePianoFrame(
  freq: number,
  sampleRate: number,
  length: number,
  amplitude = 0.25
): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Piano-like harmonic series (fundamental + 2nd + 3rd + 4th overtones)
    const sample =
      Math.sin(2 * Math.PI * freq * t) * 1.0 +
      Math.sin(2 * Math.PI * freq * 2 * t) * 0.45 +
      Math.sin(2 * Math.PI * freq * 3 * t) * 0.22 +
      Math.sin(2 * Math.PI * freq * 4 * t) * 0.1;
    buf[i] = (sample / 1.77) * amplitude;
  }
  return buf;
}

describe('detectPitchYin', () => {
  const sampleRate = 44100;
  const frameSize = 4096;

  it('accurately detects piano-like harmonic notes across C3 to C6', () => {
    const testPitches = ['C3', 'G3', 'C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'G5', 'C6'];
    for (const pitch of testPitches) {
      const midi = pitchToMidi(pitch);
      const freq = midiToFreq(midi);
      const frame = synthesizePianoFrame(freq, sampleRate, frameSize, 0.22);
      const result = detectPitchYin(frame, sampleRate);

      expect(result).not.toBeNull();
      expect(result!.midi).toBe(midi);
      expect(Math.abs(result!.cents)).toBeLessThanOrEqual(15);
      expect(result!.clarity).toBeGreaterThan(0.85);
    }
  });

  it('returns null on silence or very quiet room noise', () => {
    const silence = new Float32Array(frameSize);
    expect(detectPitchYin(silence, sampleRate)).toBeNull();

    const tiny = synthesizePianoFrame(261.63, sampleRate, frameSize, 0.002);
    expect(detectPitchYin(tiny, sampleRate)).toBeNull();
  });
});

describe('PianoNoteTracker', () => {
  const sampleRate = 44100;
  const frameSize = 4096;

  it('fires onNoteOn for stable new notes and re-triggers repeated notes on RMS attack', () => {
    const tracker = new PianoNoteTracker({ minStableFrames: 2, minRetriggerGapMs: 150 });

    const c4Loud = synthesizePianoFrame(midiToFreq(60), sampleRate, frameSize, 0.28);
    const c4Decay = synthesizePianoFrame(midiToFreq(60), sampleRate, frameSize, 0.08);
    const e4Loud = synthesizePianoFrame(midiToFreq(64), sampleRate, frameSize, 0.26);

    const detC4Loud = detectPitchYin(c4Loud, sampleRate);
    const detC4Decay = detectPitchYin(c4Decay, sampleRate);
    const detE4Loud = detectPitchYin(e4Loud, sampleRate);

    // Frame 1: candidate C4 (needs 2 frames)
    expect(tracker.process(detC4Loud, detC4Loud!.rms, 100)).toBeNull();
    // Frame 2: confirmed C4
    const first = tracker.process(detC4Loud, detC4Loud!.rms, 120);
    expect(first?.pitch).toBe('C4');

    // Sustained decay should NOT re-trigger
    expect(tracker.process(detC4Decay, detC4Decay!.rms, 200)).toBeNull();
    expect(tracker.process(detC4Decay, detC4Decay!.rms, 250)).toBeNull();

    // Fresh strike on the same key (C4) after gap -> should re-trigger!
    const repeat = tracker.process(detC4Loud, detC4Loud!.rms, 360);
    expect(repeat?.pitch).toBe('C4');

    // Move to E4
    expect(tracker.process(detE4Loud, detE4Loud!.rms, 420)).toBeNull();
    const nextNote = tracker.process(detE4Loud, detE4Loud!.rms, 440);
    expect(nextNote?.pitch).toBe('E4');
  });

  it('rejects gliding voice-like pitch and steady ambient room noise', () => {
    const tracker = new PianoNoteTracker({ minStableFrames: 4, minOnsetRms: 0.02 });

    // Gliding pitch (e.g., human speech vowel drifting 35+ cents over 4 frames)
    const glideFrames = [
      { freq: 261.63, midi: 60, pitch: 'C4', cents: -20, clarity: 0.9, harmonicRatio: 12, rms: 0.06 },
      { freq: 262.8, midi: 60, pitch: 'C4', cents: -5, clarity: 0.9, harmonicRatio: 12, rms: 0.06 },
      { freq: 264.5, midi: 60, pitch: 'C4', cents: 12, clarity: 0.9, harmonicRatio: 12, rms: 0.06 },
      { freq: 266.2, midi: 60, pitch: 'C4', cents: 26, clarity: 0.9, harmonicRatio: 12, rms: 0.06 },
    ];
    for (let i = 0; i < glideFrames.length; i++) {
      expect(tracker.process(glideFrames[i], glideFrames[i].rms, 100 + i * 20)).toBeNull();
    }

    // Low-harmonicity speech/ambient noise never triggers even at high volume
    const noisyFrame = {
      freq: 330,
      midi: 64,
      pitch: 'E4',
      cents: 2,
      clarity: 0.88,
      harmonicRatio: 2.2,
      rms: 0.08,
    };
    for (let i = 0; i < 6; i++) {
      expect(tracker.process(noisyFrame, noisyFrame.rms, 300 + i * 20)).toBeNull();
    }
  });

  it('distinguishes piano harmonics from broadband noise and detects target note through sustain', () => {
    const pianoC4 = synthesizePianoFrame(midiToFreq(60), sampleRate, 2048, 0.2);
    const pianoE4 = synthesizePianoFrame(midiToFreq(64), sampleRate, 2048, 0.16);
    const ratio = computeHarmonicRatio(pianoC4, sampleRate, midiToFreq(60));
    expect(ratio).toBeGreaterThan(20);

    // Mixed sustain (C4 still ringing while E4 is struck) -> target detector finds E4!
    const mixed = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) {
      mixed[i] = pianoC4[i] * 0.55 + pianoE4[i];
    }
    const targetHit = detectTargetNoteHarmonic(mixed, sampleRate, 64, 0.01);
    expect(targetHit).not.toBeNull();
    expect(targetHit!.midi).toBe(64);

    // Wrong target note (F4 = 65) should NOT match C4+E4
    expect(detectTargetNoteHarmonic(mixed, sampleRate, 65, 0.01)).toBeNull();
  });
});
