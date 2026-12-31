import { describe, expect, it } from 'vitest';
import {
  freqToNearestNote,
  getKeyboardRangeForPitches,
  getTrebleStaffPosition,
  isBlackKey,
  midiToFreq,
  midiToPitch,
  pitchToMidi,
} from '../src/audio/noteUtils';

describe('noteUtils', () => {
  it('converts pitch strings to MIDI and back accurately', () => {
    expect(pitchToMidi('C4')).toBe(60);
    expect(pitchToMidi('A4')).toBe(69);
    expect(pitchToMidi('F#4')).toBe(66);
    expect(pitchToMidi('Bb4')).toBe(70);
    expect(pitchToMidi('H4')).toBe(71); // Swedish H = B

    expect(midiToPitch(60)).toBe('C4');
    expect(midiToPitch(69)).toBe('A4');
  });

  it('converts frequencies accurately around A4 = 440Hz and Middle C', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 2);
    expect(midiToFreq(60)).toBeCloseTo(261.63, 2);

    const a4 = freqToNearestNote(440);
    expect(a4.pitch).toBe('A4');
    expect(a4.cents).toBe(0);

    const c4 = freqToNearestNote(261.63);
    expect(c4.pitch).toBe('C4');
    expect(Math.abs(c4.cents)).toBeLessThanOrEqual(2);
  });

  it('computes treble staff positions relative to E4 = 0', () => {
    expect(getTrebleStaffPosition('C4')).toEqual({ step: -2, accidental: null });
    expect(getTrebleStaffPosition('D4')).toEqual({ step: -1, accidental: null });
    expect(getTrebleStaffPosition('E4')).toEqual({ step: 0, accidental: null });
    expect(getTrebleStaffPosition('G4')).toEqual({ step: 2, accidental: null });
    expect(getTrebleStaffPosition('F#4')).toEqual({ step: 1, accidental: '#' });
    expect(getTrebleStaffPosition('F5')).toEqual({ step: 8, accidental: null });
  });

  it('identifies black keys and builds beginner-anchored keyboard ranges', () => {
    expect(isBlackKey(60)).toBe(false); // C4
    expect(isBlackKey(61)).toBe(true);  // C#4
    expect(isBlackKey(64)).toBe(false); // E4
    expect(isBlackKey(65)).toBe(false); // F4

    const range = getKeyboardRangeForPitches(['C4', 'D4', 'E4', 'G4']);
    expect(range.minMidi).toBe(60);
    expect(range.maxMidi).toBeGreaterThanOrEqual(76);
  });
});
