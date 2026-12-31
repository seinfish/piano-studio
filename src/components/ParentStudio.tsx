import React, { useState } from 'react';
import { ArrowLeft, Play, Plus, Trash2, FileCode2 } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { useI18n } from '../i18n/useI18n';
import type { Song } from '../songs/types';

const SONG_TEMPLATE: Song = {
  id: 'my-new-favorite',
  title: 'New Favorite Song',
  artist: 'Artist Name',
  accentColor: '#5B7099',
  hooks: [
    {
      id: 'main-hook',
      title: { en: 'Chorus Hook', sv: 'Refrängen' },
      bpm: 100,
      handAnchor: {
        startPitch: 'C4',
        finger: 1,
        instruction: {
          en: 'Place thumb (1) on Middle C.',
          sv: 'Lägg tummen (1) på mitt-C.',
        },
      },
      tip: {
        en: 'Play smoothly and listen to the melody.',
        sv: 'Spela mjukt och lyssna på melodin.',
      },
      notes: [
        { pitch: 'C4', beats: 1, finger: 1, lyric: 'La' },
        { pitch: 'D4', beats: 1, finger: 2, lyric: 'la' },
        { pitch: 'E4', beats: 1, finger: 3, lyric: 'la' },
        { pitch: 'G4', beats: 1, finger: 5, lyric: 'la!' },
        { pitch: 'E4', beats: 2, finger: 3, lyric: 'Oh' },
        { pitch: 'C4', beats: 2, finger: 1, lyric: 'yeah' },
      ],
      chords: [
        { beat: 0, symbol: 'C', notes: ['C3', 'E3', 'G3'] },
        { beat: 4, symbol: 'G', notes: ['G2', 'B2', 'D3'] },
      ],
    },
  ],
};

interface ParentStudioProps {
  customSongs: Song[];
  onSaveSong: (song: Song) => void;
  onDeleteSong: (songId: string) => void;
  onBack: () => void;
}

export const ParentStudio: React.FC<ParentStudioProps> = ({
  customSongs,
  onSaveSong,
  onDeleteSong,
  onBack,
}) => {
  const { t } = useI18n();
  const [jsonText, setJsonText] = useState(() => JSON.stringify(SONG_TEMPLATE, null, 2));
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const parseSong = (): Song | null => {
    setError(null);
    setSavedNotice(false);
    try {
      const parsed = JSON.parse(jsonText) as Song;
      if (
        !parsed ||
        typeof parsed.id !== 'string' ||
        typeof parsed.title !== 'string' ||
        typeof parsed.artist !== 'string' ||
        !Array.isArray(parsed.hooks) ||
        parsed.hooks.length === 0 ||
        !Array.isArray(parsed.hooks[0].notes) ||
        parsed.hooks[0].notes.length === 0
      ) {
        setError(t('parentMissingFields'));
        return null;
      }
      return parsed;
    } catch {
      setError(t('parentInvalidJson'));
      return null;
    }
  };

  const handleTestPlay = () => {
    const song = parseSong();
    if (!song) return;
    soundEngine.unlock();
    const hook = song.hooks[0];
    const msPerBeat = 60000 / (hook.bpm || 100);
    let cursor = 0;
    hook.notes.forEach((n) => {
      const delay = cursor * msPerBeat;
      const dur = Math.max(0.2, ((n.beats * msPerBeat) / 1000) * 0.9);
      window.setTimeout(() => soundEngine.playPianoNote(n.pitch, dur, 0.72), delay);
      cursor += n.beats;
    });
  };

  const handleSave = () => {
    const song = parseSong();
    if (!song) return;
    onSaveSong(song);
    setSavedNotice(true);
  };

  return (
    <div className="mx-auto flex min-h-full max-w-4xl flex-col gap-6 px-5 py-6 sm:px-8">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3 py-1.5 text-sm font-medium text-[#1F1D1A] hover:bg-[#F2EEE6]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t('back')}</span>
        </button>
        <div>
          <h1 className="text-lg font-semibold text-[#1F1D1A]">{t('parentTitle')}</h1>
          <p className="text-xs text-[#6C675E]">{t('parentSubtitle')}</p>
        </div>
      </header>

      {/* JSON Editor */}
      <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#1F1D1A]">{t('parentAddTitle')}</h2>
            <p className="text-xs text-[#6C675E]">{t('parentFormatHint')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setJsonText(JSON.stringify(SONG_TEMPLATE, null, 2));
              setError(null);
              setSavedNotice(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#1F1D1A] hover:bg-[#F2EEE6]"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>{t('parentLoadTemplate')}</span>
          </button>
        </div>

        <textarea
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          rows={15}
          spellCheck={false}
          className="w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 font-mono text-xs text-[#1F1D1A] focus:border-[#3D7A57] focus:outline-none"
        />

        {error && <p className="mt-2 text-xs font-medium text-[#B94A3B]">{error}</p>}
        {savedNotice && (
          <p className="mt-2 text-xs font-semibold text-[#3D7A57]">{t('parentSavedSuccess')}</p>
        )}

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleTestPlay}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5DFD3] bg-white px-4 py-2 text-sm font-semibold text-[#1F1D1A] hover:bg-[#F2EEE6]"
          >
            <Play className="h-4 w-4" />
            <span>{t('parentTestPlay')}</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3D7A57] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            <span>{t('parentSaveSong')}</span>
          </button>
        </div>
      </section>

      {/* Saved Custom Songs */}
      <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5">
        <h2 className="mb-3 text-base font-semibold text-[#1F1D1A]">
          {t('parentSavedSongs')}
        </h2>
        {customSongs.length === 0 ? (
          <p className="text-sm text-[#6C675E]">{t('parentNoCustomSongs')}</p>
        ) : (
          <ul className="divide-y divide-[#EFEAE0]">
            {customSongs.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="text-sm font-semibold text-[#1F1D1A]">{s.title}</p>
                  <p className="text-xs text-[#6C675E]">{s.artist}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSong(s.id)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#B94A3B] hover:bg-[#FDF2F0]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('parentDelete')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
