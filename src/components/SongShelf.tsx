import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Cake,
  Flame,
  Gem,
  Music,
  PawPrint,
  Phone,
  Piano,
  RefreshCw,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Square,
  Star,
  Sun,
  Volume2,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { voiceGuide } from '../audio/voiceGuide';
import { useI18n } from '../i18n/useI18n';
import type { Song, SongIcon } from '../songs/types';

interface SongShelfProps {
  songs: Song[];
  updateAvailable: boolean;
  onReloadApp: () => void;
  onSelectSong: (song: Song) => void;
  onOpenBasics: () => void;
  onOpenParent: () => void;
}

function SongEmblem({ icon, color }: { icon?: SongIcon; color: string }) {
  const IconComp =
    icon === 'snowflake'
      ? Snowflake
      : icon === 'phone'
        ? Phone
        : icon === 'sparkles'
          ? Sparkles
          : icon === 'gem'
            ? Gem
            : icon === 'flame'
              ? Flame
              : icon === 'star'
                ? Star
                : icon === 'cake'
                  ? Cake
                  : icon === 'sun'
                    ? Sun
                    : icon === 'paw'
                      ? PawPrint
                      : Music;

  return (
    <div
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
      style={{
        backgroundColor: `${color}18`,
        color,
      }}
      aria-hidden="true"
    >
      <IconComp className="h-6 w-6" strokeWidth={2.1} />
    </div>
  );
}

/**
 * Clean 2-black-keys + C landmark symbol for the Piano Basics card.
 */
function BasicsKeySymbol() {
  return (
    <div
      className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-[#E5F1EA] text-[#3D7A57]"
      aria-hidden="true"
    >
      <svg width="30" height="24" viewBox="0 0 30 24">
        <rect x="1" y="2" width="28" height="20" rx="3" fill="#FFFFFF" stroke="#3D7A57" strokeWidth="1.6" />
        <line x1="10.5" y1="2" x2="10.5" y2="22" stroke="#C5DFD0" strokeWidth="1.2" />
        <line x1="19.5" y1="2" x2="19.5" y2="22" stroke="#C5DFD0" strokeWidth="1.2" />
        <rect x="7.5" y="2" width="5.5" height="11" rx="1.2" fill="#1F1D1A" />
        <rect x="16.5" y="2" width="5.5" height="11" rx="1.2" fill="#1F1D1A" />
        <circle cx="5.8" cy="17.5" r="2.3" fill="#3D7A57" />
      </svg>
    </div>
  );
}

export const SongShelf: React.FC<SongShelfProps> = ({
  songs,
  updateAvailable,
  onReloadApp,
  onSelectSong,
  onOpenBasics,
  onOpenParent,
}) => {
  const { lang, toggleLang, t } = useI18n();
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return voiceGuide.subscribe((_speaking, activeId) => setSpeakingId(activeId));
  }, []);

  const stopPreview = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    setPreviewingId(null);
  };

  useEffect(() => {
    return () => {
      stopPreview();
      voiceGuide.stop();
    };
  }, []);

  const togglePreview = (song: Song) => {
    voiceGuide.stop();
    if (previewingId === song.id) {
      stopPreview();
      return;
    }
    stopPreview();
    soundEngine.unlock();
    const hook = song.hooks[0];
    if (!hook) return;

    setPreviewingId(song.id);
    const msPerBeat = 60000 / hook.bpm;
    let beatCursor = 0;

    hook.notes.forEach((note) => {
      const startMs = beatCursor * msPerBeat;
      const durSec = Math.max(0.2, ((note.beats * msPerBeat) / 1000) * 0.9);
      const id = window.setTimeout(() => {
        soundEngine.playPianoNote(note.pitch, durSec, 0.72);
      }, startMs);
      timersRef.current.push(id);
      beatCursor += note.beats + (note.restAfter ?? 0);
    });

    hook.chords.forEach((chord, idx) => {
      const startMs = chord.beat * msPerBeat;
      const nextBeat = hook.chords[idx + 1]?.beat ?? beatCursor;
      const durSec = Math.max(0.6, ((nextBeat - chord.beat) * msPerBeat) / 1000);
      const id = window.setTimeout(() => {
        soundEngine.playChord(chord.notes, durSec, 0.13);
      }, startMs);
      timersRef.current.push(id);
    });

    const endId = window.setTimeout(() => {
      setPreviewingId(null);
    }, beatCursor * msPerBeat + 300);
    timersRef.current.push(endId);
  };

  const speakBasicsCard = (e: React.MouseEvent) => {
    e.stopPropagation();
    stopPreview();
    voiceGuide.speak(`${t('basicsCardTitle')}. ${t('basicsCardDesc')}`, lang, {
      id: 'basics-card',
    });
  };

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col px-5 py-6 sm:px-8 sm:py-8">
      {/* Header */}
      <header className="mb-7 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5DFD3] bg-white shadow-2xs">
            <Music className="h-5 w-5 text-[#1F1D1A]" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#1F1D1A] sm:text-2xl">
              {t('appName')}
            </h1>
            <p className="text-sm text-[#6C675E]">{t('homeSubtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReloadApp}
            aria-label={updateAvailable ? t('updateReady') : t('reloadApp')}
            title={updateAvailable ? t('updateReady') : t('reloadApp')}
            className={`relative inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition ${
              updateAvailable
                ? 'border-[#3D7A57] bg-[#E5F1EA] text-[#285A3D] hover:bg-[#D6E9DD]'
                : 'border-[#E5DFD3] bg-white text-[#6C675E] hover:bg-[#F2EEE6] hover:text-[#1F1D1A]'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {updateAvailable && (
              <>
                <span>{t('updateReady')}</span>
                <span className="h-2 w-2 rounded-full bg-[#3D7A57]" />
              </>
            )}
          </button>
          <button
            type="button"
            onClick={toggleLang}
            className="rounded-full border border-[#E5DFD3] bg-white px-3.5 py-2 text-xs font-semibold tracking-wide text-[#1F1D1A] transition hover:bg-[#F2EEE6]"
            aria-label="Switch language"
          >
            {lang === 'en' ? 'EN · SV' : 'SV · EN'}
          </button>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              voiceGuide.stop();
              onOpenParent();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-transparent px-3 py-2 text-xs font-medium text-[#6C675E] transition hover:border-[#E5DFD3] hover:bg-white hover:text-[#1F1D1A]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{t('parentButton')}</span>
          </button>
        </div>
      </header>

      {/* Piano Basics Warmup Card */}
      <div className="group mb-7 flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DFD3] bg-white p-4 shadow-[0_1px_2px_rgba(31,29,26,0.04)] transition hover:border-[#CFC7B8] hover:bg-[#FDFCF9] sm:p-5">
        <button
          type="button"
          onClick={() => {
            stopPreview();
            voiceGuide.stop();
            onOpenBasics();
          }}
          className="flex flex-1 items-center gap-4 text-left"
        >
          <BasicsKeySymbol />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#1F1D1A] sm:text-lg">
                {t('basicsCardTitle')}
              </h2>
              <span className="rounded-full bg-[#F2EEE6] px-2.5 py-0.5 text-xs font-medium text-[#6C675E]">
                1 · 2 · 3 · 4
              </span>
            </div>
            <p className="mt-0.5 text-sm text-[#6C675E]">{t('basicsCardDesc')}</p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={speakBasicsCard}
            aria-label={t('hearTip')}
            title={t('hearTip')}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
              speakingId === 'basics-card'
                ? 'border-[#3D7A57] bg-[#3D7A57] text-white'
                : 'border-[#E5DFD3] bg-[#FAF8F4] text-[#1F1D1A] hover:bg-[#F2EEE6]'
            }`}
          >
            <Volume2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              voiceGuide.stop();
              onOpenBasics();
            }}
            aria-label={t('basicsCardTitle')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3D7A57] text-white transition hover:opacity-95"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Song Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {songs.map((song) => {
          const isPreviewing = previewingId === song.id;
          return (
            <div
              key={song.id}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E5DFD3] bg-white shadow-[0_1px_2px_rgba(31,29,26,0.04)] transition hover:border-[#CFC7B8]"
            >
              <div className="flex items-stretch">
                <div
                  className="w-2.5 shrink-0"
                  style={{ backgroundColor: song.accentColor }}
                />
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div className="flex items-center gap-3.5">
                    <SongEmblem icon={song.icon} color={song.accentColor} />
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-semibold tracking-tight text-[#1F1D1A]">
                        {song.title}
                      </h3>
                      <p className="truncate text-sm text-[#6C675E]">{song.artist}</p>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => togglePreview(song)}
                      aria-label={`${t('previewListen')} ${song.title}`}
                      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                        isPreviewing
                          ? 'border-[#1F1D1A] bg-[#1F1D1A] text-white'
                          : 'border-[#E5DFD3] bg-[#FAF8F4] text-[#1F1D1A] hover:bg-[#F2EEE6]'
                      }`}
                    >
                      {isPreviewing ? (
                        <Square className="h-4 w-4 fill-current" />
                      ) : (
                        <Volume2 className="h-5 w-5" />
                      )}
                      <span className="text-xs sm:text-sm">
                        {isPreviewing ? t('stopPreview') : t('previewListen')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        stopPreview();
                        voiceGuide.stop();
                        onSelectSong(song);
                      }}
                      aria-label={`${t('openSong')} ${song.title}`}
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition hover:opacity-95"
                      style={{ backgroundColor: song.accentColor }}
                    >
                      <Piano className="h-5 w-5" />
                      <span>{t('openSong')}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
