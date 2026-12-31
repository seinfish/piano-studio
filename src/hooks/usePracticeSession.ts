import { useCallback, useEffect, useRef, useState } from 'react';
import { pitchToMidi } from '../audio/noteUtils';
import { soundEngine } from '../audio/soundEngine';
import type { ChordEvent, NoteEvent } from '../songs/types';

export type PracticeMode = 'step' | 'listen' | 'playAlong';

export interface WaitModeEvalResult {
  matched: boolean;
  nextIndex: number;
  completed: boolean;
  direction: 'up' | 'down' | null;
}

/**
 * Pure helper for Wait Mode note evaluation (unit-tested directly).
 */
export function evaluateWaitModeInput(
  notes: NoteEvent[],
  currentIndex: number,
  playedMidi: number
): WaitModeEvalResult {
  if (notes.length === 0 || currentIndex >= notes.length) {
    return { matched: false, nextIndex: currentIndex, completed: true, direction: null };
  }
  const expectedMidi = pitchToMidi(notes[currentIndex].pitch);
  const isExactOrOctaveHarmonic =
    playedMidi === expectedMidi || Math.abs(playedMidi - expectedMidi) === 12;

  if (isExactOrOctaveHarmonic) {
    const nextIndex = currentIndex + 1;
    return {
      matched: true,
      nextIndex,
      completed: nextIndex >= notes.length,
      direction: null,
    };
  }
  return {
    matched: false,
    nextIndex: currentIndex,
    completed: false,
    direction: playedMidi < expectedMidi ? 'up' : 'down',
  };
}

export interface UsePracticeSessionArgs {
  notes: NoteEvent[];
  chords?: ChordEvent[];
  bpm: number;
  tempoScale: number; // e.g. 0.7..1.0
  backingEnabled: boolean;
  onPauseMicChange?: (paused: boolean) => void;
}

export function usePracticeSession({
  notes,
  chords = [],
  bpm,
  tempoScale,
  backingEnabled,
  onPauseMicChange,
}: UsePracticeSessionArgs) {
  const [mode, setMode] = useState<PracticeMode>('step');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [hitIndices, setHitIndices] = useState<Set<number>>(new Set());
  const [lastWrong, setLastWrong] = useState<{
    midi: number;
    direction: 'up' | 'down';
  } | null>(null);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const timersRef = useRef<number[]>([]);
  const wrongClearTimerRef = useRef<number | null>(null);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    if (wrongClearTimerRef.current !== null) {
      window.clearTimeout(wrongClearTimerRef.current);
      wrongClearTimerRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(() => {
    clearTimers();
    setIsRunning(false);
    setCountInBeat(null);
    onPauseMicChange?.(false);
  }, [clearTimers, onPauseMicChange]);

  const resetToStep = useCallback(() => {
    stopPlayback();
    setMode('step');
    setCurrentIndex(0);
    setCompleted(false);
    setHitIndices(new Set());
    setLastWrong(null);
  }, [stopPlayback]);

  // Reset whenever notes array changes (e.g. switching song/hook/lesson)
  useEffect(() => {
    resetToStep();
    return () => {
      clearTimers();
    };
  }, [notes, resetToStep, clearTimers]);

  const startListen = useCallback(() => {
    soundEngine.unlock();
    stopPlayback();
    setMode('listen');
    setCurrentIndex(0);
    setCompleted(false);
    setHitIndices(new Set());
    setLastWrong(null);
    setIsRunning(true);
    onPauseMicChange?.(true);

    const effectiveBpm = Math.max(40, bpm * tempoScale);
    const msPerBeat = 60000 / effectiveBpm;

    let beatCursor = 0;
    notes.forEach((note, idx) => {
      const startMs = beatCursor * msPerBeat;
      const durSec = Math.max(0.22, ((note.beats * msPerBeat) / 1000) * 0.92);
      const id = window.setTimeout(() => {
        setCurrentIndex(idx);
        soundEngine.playPianoNote(note.pitch, durSec, 0.78);
      }, startMs);
      timersRef.current.push(id);
      beatCursor += note.beats + (note.restAfter ?? 0);
    });

    if (backingEnabled) {
      chords.forEach((chord, idx) => {
        const startMs = chord.beat * msPerBeat;
        const nextBeat = chords[idx + 1]?.beat ?? beatCursor;
        const durSec = Math.max(0.6, ((nextBeat - chord.beat) * msPerBeat) / 1000);
        const id = window.setTimeout(() => {
          soundEngine.playChord(chord.notes, durSec, 0.14);
        }, startMs);
        timersRef.current.push(id);
      });
    }

    const endId = window.setTimeout(() => {
      setIsRunning(false);
      setMode('step');
      setCurrentIndex(0);
      onPauseMicChange?.(false);
    }, beatCursor * msPerBeat + 350);
    timersRef.current.push(endId);
  }, [notes, chords, bpm, tempoScale, backingEnabled, stopPlayback, onPauseMicChange]);

  const startPlayAlong = useCallback(() => {
    soundEngine.unlock();
    stopPlayback();
    setMode('playAlong');
    setCurrentIndex(0);
    setCompleted(false);
    setHitIndices(new Set());
    setLastWrong(null);
    setIsRunning(true);
    onPauseMicChange?.(false);

    const effectiveBpm = Math.max(40, bpm * tempoScale);
    const msPerBeat = 60000 / effectiveBpm;

    // 4-beat warm marimba count-in
    for (let b = 0; b < 4; b++) {
      const id = window.setTimeout(() => {
        setCountInBeat(b + 1);
        soundEngine.playPulse(b === 0);
      }, b * msPerBeat);
      timersRef.current.push(id);
    }

    const offsetMs = 4 * msPerBeat;
    const clearCountId = window.setTimeout(() => {
      setCountInBeat(null);
    }, offsetMs);
    timersRef.current.push(clearCountId);

    let beatCursor = 0;
    notes.forEach((note, idx) => {
      const startMs = offsetMs + beatCursor * msPerBeat;
      const id = window.setTimeout(() => {
        setCurrentIndex(idx);
      }, startMs);
      timersRef.current.push(id);
      beatCursor += note.beats + (note.restAfter ?? 0);
    });

    if (backingEnabled) {
      chords.forEach((chord, idx) => {
        const startMs = offsetMs + chord.beat * msPerBeat;
        const nextBeat = chords[idx + 1]?.beat ?? beatCursor;
        const durSec = Math.max(0.6, ((nextBeat - chord.beat) * msPerBeat) / 1000);
        const id = window.setTimeout(() => {
          soundEngine.playChord(chord.notes, durSec, 0.14);
        }, startMs);
        timersRef.current.push(id);
      });
    }

    // Gentle beat pulse during the phrase
    const totalBeats = Math.ceil(beatCursor);
    for (let b = 0; b < totalBeats; b++) {
      const id = window.setTimeout(() => {
        soundEngine.playPulse(b % 4 === 0);
      }, offsetMs + b * msPerBeat);
      timersRef.current.push(id);
    }

    const endId = window.setTimeout(() => {
      setIsRunning(false);
      setCompleted(true);
      soundEngine.playCompletionBloom();
    }, offsetMs + beatCursor * msPerBeat + 350);
    timersRef.current.push(endId);
  }, [notes, chords, bpm, tempoScale, backingEnabled, stopPlayback, onPauseMicChange]);

  const handleNoteInput = useCallback(
    (playedMidi: number) => {
      if (modeRef.current === 'listen') return;

      if (modeRef.current === 'step') {
        const idx = currentIndexRef.current;
        const result = evaluateWaitModeInput(notes, idx, playedMidi);

        if (result.matched) {
          setLastWrong(null);
          setHitIndices((prev) => {
            const next = new Set(prev);
            next.add(idx);
            return next;
          });
          setCurrentIndex(result.nextIndex);
          if (result.completed) {
            setCompleted(true);
            window.setTimeout(() => {
              soundEngine.playCompletionBloom();
            }, 180);
          }
        } else if (result.direction) {
          setLastWrong({ midi: playedMidi, direction: result.direction });
          soundEngine.playDirectionHint(result.direction);
          if (wrongClearTimerRef.current !== null) {
            window.clearTimeout(wrongClearTimerRef.current);
          }
          wrongClearTimerRef.current = window.setTimeout(() => {
            setLastWrong(null);
          }, 1800);
        }
        return;
      }

      // Play Along mode: match current note (or adjacent note within 1 step)
      if (modeRef.current === 'playAlong') {
        const idx = currentIndexRef.current;
        const candidates = [idx, idx - 1, idx + 1].filter(
          (i) => i >= 0 && i < notes.length
        );
        const matchedIdx = candidates.find((i) => {
          const expected = pitchToMidi(notes[i].pitch);
          return expected === playedMidi || Math.abs(expected - playedMidi) === 12;
        });
        if (matchedIdx !== undefined) {
          setHitIndices((prev) => {
            const next = new Set(prev);
            next.add(matchedIdx);
            return next;
          });
        }
      }
    },
    [notes]
  );

  return {
    mode,
    currentIndex,
    completed,
    hitIndices,
    lastWrong,
    countInBeat,
    isRunning,
    startListen,
    startPlayAlong,
    stopPlayback,
    resetToStep,
    handleNoteInput,
  };
}
