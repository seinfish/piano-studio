import { describe, expect, it } from 'vitest';
import { pitchToMidi } from '../src/audio/noteUtils';
import { evaluateWaitModeInput } from '../src/hooks/usePracticeSession';
import { STARTER_SONGS } from '../src/songs/starterSongs';
import type { NoteEvent } from '../src/songs/types';

describe('evaluateWaitModeInput', () => {
  const sampleNotes: NoteEvent[] = [
    { pitch: 'C4', beats: 1, finger: 1 },
    { pitch: 'D4', beats: 1, finger: 2 },
    { pitch: 'E4', beats: 2, finger: 3 },
  ];

  it('advances on matching pitch and completes on the final note', () => {
    const r1 = evaluateWaitModeInput(sampleNotes, 0, pitchToMidi('C4'));
    expect(r1).toEqual({ matched: true, nextIndex: 1, completed: false, direction: null });

    const r2 = evaluateWaitModeInput(sampleNotes, 1, pitchToMidi('D4'));
    expect(r2).toEqual({ matched: true, nextIndex: 2, completed: false, direction: null });

    const r3 = evaluateWaitModeInput(sampleNotes, 2, pitchToMidi('E4'));
    expect(r3).toEqual({ matched: true, nextIndex: 3, completed: true, direction: null });
  });

  it('does not advance on wrong pitch and provides directional hint', () => {
    const tooLow = evaluateWaitModeInput(sampleNotes, 2, pitchToMidi('D4'));
    expect(tooLow).toEqual({ matched: false, nextIndex: 2, completed: false, direction: 'up' });

    const tooHigh = evaluateWaitModeInput(sampleNotes, 0, pitchToMidi('G4'));
    expect(tooHigh).toEqual({ matched: false, nextIndex: 0, completed: false, direction: 'down' });
  });

  it('all starter songs have valid playable pitches and bilingual tips', () => {
    expect(STARTER_SONGS.length).toBeGreaterThanOrEqual(5);
    for (const song of STARTER_SONGS) {
      expect(song.hooks.length).toBeGreaterThan(0);
      for (const hook of song.hooks) {
        expect(hook.notes.length).toBeGreaterThan(0);
        expect(hook.tip.en.length).toBeGreaterThan(0);
        expect(hook.tip.sv.length).toBeGreaterThan(0);
        for (const n of hook.notes) {
          expect(() => pitchToMidi(n.pitch)).not.toThrow();
        }
      }
    }
  });
});
