import { STARTER_SONGS } from './starterSongs';
import type { Song } from './types';

const STORAGE_KEY = 'piano-studio.custom-songs.v1';

export function loadCustomSongs(): Song[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((s) => ({ ...s, isCustom: true }));
  } catch {
    return [];
  }
}

export function saveCustomSongs(songs: Song[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(songs));
  } catch {
    // ignore storage quota errors
  }
}

export function getAllSongs(): Song[] {
  return [...STARTER_SONGS, ...loadCustomSongs()];
}

export function addCustomSong(song: Song): Song[] {
  const existing = loadCustomSongs();
  const next = [...existing.filter((s) => s.id !== song.id), { ...song, isCustom: true }];
  saveCustomSongs(next);
  return [...STARTER_SONGS, ...next];
}

export function deleteCustomSong(songId: string): Song[] {
  const next = loadCustomSongs().filter((s) => s.id !== songId);
  saveCustomSongs(next);
  return [...STARTER_SONGS, ...next];
}
