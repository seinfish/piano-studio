export type Language = 'en' | 'sv';

export interface BilingualText {
  en: string;
  sv: string;
}

export interface NoteEvent {
  pitch: string; // e.g. "C4", "D4", "E4"
  beats: number; // duration in beats (0.5, 1, 1.5, 2, 4)
  restAfter?: number; // optional breath/rest in beats after this note
  finger?: 1 | 2 | 3 | 4 | 5;
  lyric?: string;
}

export interface ChordEvent {
  beat: number; // beat offset from start of hook
  symbol: string; // e.g. "C", "G", "Am", "F"
  notes: string[]; // backing voicing, e.g. ["C3", "E3", "G3"]
}

export interface SongHook {
  id: string;
  title: BilingualText;
  bpm: number;
  handAnchor: {
    startPitch: string;
    finger: 1 | 2 | 3 | 4 | 5;
    instruction: BilingualText;
  };
  tip: BilingualText;
  notes: NoteEvent[];
  chords: ChordEvent[];
}

export type SongIcon =
  | 'snowflake'
  | 'phone'
  | 'sparkles'
  | 'gem'
  | 'flame'
  | 'star'
  | 'cake'
  | 'sun'
  | 'paw'
  | 'music';

export interface Song {
  id: string;
  title: string;
  artist: string;
  accentColor: string;
  icon?: SongIcon;
  isCustom?: boolean;
  hooks: SongHook[];
}

export interface BasicsLesson {
  id: string;
  title: BilingualText;
  subtitle: BilingualText;
  instruction: BilingualText;
  tip: BilingualText;
  notes: NoteEvent[];
  highlightBlackKeyGroups?: boolean;
}
