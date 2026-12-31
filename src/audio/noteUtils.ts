const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const LETTER_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
  H: 11, // Swedish alias for B
};

const LETTER_TO_DIATONIC: Record<string, number> = {
  C: 0,
  D: 1,
  E: 2,
  F: 3,
  G: 4,
  A: 5,
  B: 6,
  H: 6,
};

export interface ParsedPitch {
  letter: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  accidental: '#' | 'b' | null;
  octave: number;
  midi: number;
}

export function parsePitch(pitch: string): ParsedPitch {
  const match = /^([A-Ga-gHh])([#b]?)(-?\d)$/.exec(pitch.trim());
  if (!match) {
    throw new Error(`Invalid pitch string: "${pitch}"`);
  }
  const rawLetter = match[1].toUpperCase();
  const letter = (rawLetter === 'H' ? 'B' : rawLetter) as ParsedPitch['letter'];
  const accidental = (match[2] || null) as '#' | 'b' | null;
  const octave = parseInt(match[3], 10);

  let semitone = LETTER_TO_SEMITONE[letter];
  if (accidental === '#') semitone += 1;
  if (accidental === 'b') semitone -= 1;

  const midi = (octave + 1) * 12 + semitone;
  return { letter, accidental, octave, midi };
}

export function pitchToMidi(pitch: string): number {
  return parsePitch(pitch).midi;
}

export function midiToPitch(midi: number): string {
  const rounded = Math.round(midi);
  const semitone = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES_SHARP[semitone]}${octave}`;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function pitchToFreq(pitch: string): number {
  return midiToFreq(pitchToMidi(pitch));
}

export function freqToMidiFloat(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export interface NearestNote {
  midi: number;
  pitch: string;
  cents: number;
}

export function freqToNearestNote(freq: number): NearestNote {
  const midiFloat = freqToMidiFloat(freq);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  return {
    midi,
    pitch: midiToPitch(midi),
    cents,
  };
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

/**
 * Returns the diatonic step on the treble staff where E4 (bottom line) = 0.
 * Examples:
 * - C4 (Middle C, 1 ledger line below) = -2
 * - D4 (space below bottom line) = -1
 * - E4 (line 1) = 0
 * - F4 (space 1) = 1
 * - G4 (line 2) = 2
 * - B4 (middle line 3) = 4
 * - F5 (top line 5) = 8
 */
export function getTrebleStaffPosition(pitch: string): {
  step: number;
  accidental: '#' | 'b' | null;
} {
  const parsed = parsePitch(pitch);
  const absoluteDiatonic = parsed.octave * 7 + LETTER_TO_DIATONIC[parsed.letter];
  const e4Diatonic = 4 * 7 + LETTER_TO_DIATONIC['E']; // 30
  return {
    step: absoluteDiatonic - e4Diatonic,
    accidental: parsed.accidental,
  };
}

/**
 * Returns a clean display label for a note (without octave), e.g. "C", "F#", "Bb".
 */
export function getNoteLabel(pitch: string): string {
  const parsed = parsePitch(pitch);
  if (parsed.accidental === '#') return `${parsed.letter}♯`;
  if (parsed.accidental === 'b') return `${parsed.letter}♭`;
  return parsed.letter;
}

/**
 * Computes a clean, visually grounded keyboard range (always starting on C or F
 * and ending on B or E, spanning at least one full octave + a fifth) so a young
 * beginner always sees clear 2-black-key and 3-black-key landmarks.
 */
export function getKeyboardRangeForPitches(pitches: string[]): {
  minMidi: number;
  maxMidi: number;
} {
  if (pitches.length === 0) {
    return { minMidi: 60, maxMidi: 76 }; // C4 to E5
  }
  const midis = pitches.map(pitchToMidi);
  const lowest = Math.min(...midis);
  const highest = Math.max(...midis);

  // Snap min down to C of the lowest octave (or C4 if everything is above C4)
  let minMidi = Math.floor(lowest / 12) * 12;
  if (minMidi > 60) minMidi = 60; // Always include Middle C (C4) as anchor when near it

  // Snap max up to at least E5 (76) or B of highest octave
  let maxMidi = Math.max(76, Math.floor(highest / 12) * 12 + 11);
  if (highest >= 77 && maxMidi < 83) {
    maxMidi = 83; // B5
  }
  // Ensure at least 16 semitones
  if (maxMidi - minMidi < 16) {
    maxMidi = minMidi + 16;
  }
  return { minMidi, maxMidi };
}
