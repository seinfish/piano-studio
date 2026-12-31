import React, { useMemo, useState } from 'react';
import { getNoteLabel, isBlackKey, midiToPitch } from '../audio/noteUtils';
import { soundEngine } from '../audio/soundEngine';

interface KeyboardStripProps {
  minMidi: number;
  maxMidi: number;
  interactive: boolean;
  targetMidi?: number | null;
  targetFinger?: number | null;
  nextMidi?: number | null;
  nextFinger?: number | null;
  afterNextMidi?: number | null;
  heardMidi?: number | null;
  wrongMidi?: number | null;
  showNoteNames: boolean;
  highlightBlackKeyGroups?: boolean;
  accentColor?: string;
  onPlayMidi?: (midi: number) => void;
}

interface KeyDef {
  midi: number;
  pitch: string;
  label: string;
  isBlack: boolean;
  whiteIndex: number; // position among white keys
}

export const KeyboardStrip: React.FC<KeyboardStripProps> = ({
  minMidi,
  maxMidi,
  interactive,
  targetMidi = null,
  targetFinger = null,
  nextMidi = null,
  nextFinger = null,
  afterNextMidi = null,
  heardMidi = null,
  wrongMidi = null,
  showNoteNames,
  highlightBlackKeyGroups = false,
  accentColor = '#3D7A57',
  onPlayMidi,
}) => {
  const [pressedMidis, setPressedMidis] = useState<Set<number>>(new Set());

  const { whiteKeys, blackKeys } = useMemo(() => {
    const whites: KeyDef[] = [];
    const blacks: KeyDef[] = [];
    let whiteCount = 0;

    for (let m = minMidi; m <= maxMidi; m++) {
      const pitch = midiToPitch(m);
      const label = getNoteLabel(pitch);
      if (isBlackKey(m)) {
        blacks.push({
          midi: m,
          pitch,
          label,
          isBlack: true,
          whiteIndex: whiteCount - 1, // anchored to previous white key
        });
      } else {
        whites.push({
          midi: m,
          pitch,
          label,
          isBlack: false,
          whiteIndex: whiteCount,
        });
        whiteCount++;
      }
    }
    return { whiteKeys: whites, blackKeys: blacks };
  }, [minMidi, maxMidi]);

  const handlePress = (midi: number, pitch: string) => {
    soundEngine.unlock();
    soundEngine.startHeldNote(pitch);
    setPressedMidis((prev) => {
      const next = new Set(prev);
      next.add(midi);
      return next;
    });
    onPlayMidi?.(midi);
  };

  const handleRelease = (midi: number, pitch: string) => {
    soundEngine.stopHeldNote(pitch);
    setPressedMidis((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  };

  const whiteWidthPct = 100 / Math.max(1, whiteKeys.length);
  const keyHeightClass = interactive ? 'h-48 sm:h-56' : 'h-28 sm:h-32';
  const blackHeightClass = interactive ? 'h-28 sm:h-34' : 'h-16 sm:h-20';

  return (
    <div className="w-full rounded-2xl border border-[#E5DFD3] bg-[#F5F1E9] p-2.5 sm:p-3">
      {/* Optional 2-black-key / 3-black-key landmark hint for beginners */}
      {highlightBlackKeyGroups && (
        <div className="mb-1.5 flex items-center justify-center gap-4 text-xs font-medium text-[#6C675E]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex gap-0.5">
              <span className="h-2.5 w-1.5 rounded-xs bg-[#1F1D1A]" />
              <span className="h-2.5 w-1.5 rounded-xs bg-[#1F1D1A]" />
            </span>
            <span>2 → C</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex gap-0.5">
              <span className="h-2.5 w-1.5 rounded-xs bg-[#1F1D1A]" />
              <span className="h-2.5 w-1.5 rounded-xs bg-[#1F1D1A]" />
              <span className="h-2.5 w-1.5 rounded-xs bg-[#1F1D1A]" />
            </span>
            <span>3 → F</span>
          </span>
        </div>
      )}

      <div className={`piano-keys-surface relative w-full ${keyHeightClass}`}>
        {/* White Keys */}
        <div className="flex h-full w-full gap-[2px]">
          {whiteKeys.map((key) => {
            const isTarget = targetMidi === key.midi;
            const isRepeatNext = isTarget && nextMidi === key.midi;
            const isNext = !isTarget && nextMidi === key.midi;
            const isAfterNext =
              !isTarget && !isNext && afterNextMidi === key.midi;
            const isWrong = wrongMidi === key.midi;
            const isHeard = heardMidi === key.midi && !isTarget && !isWrong;
            const isPressed = pressedMidis.has(key.midi);
            const isMiddleC = key.midi === 60;

            let bg = 'bg-white';
            if (isWrong) bg = 'bg-[#FBF0E4]';
            else if (isTarget) bg = 'bg-[#E5F1EA]';
            else if (isPressed || isHeard) bg = 'bg-[#EFECE4]';

            return (
              <button
                key={key.midi}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  handlePress(key.midi, key.pitch);
                }}
                onPointerUp={() => handleRelease(key.midi, key.pitch)}
                onPointerLeave={() => handleRelease(key.midi, key.pitch)}
                onPointerCancel={() => handleRelease(key.midi, key.pitch)}
                aria-label={`Piano key ${key.pitch}`}
                className={`relative flex flex-1 cursor-pointer flex-col items-center justify-end rounded-b-xl border border-[#D8D1C4] pb-2.5 transition-colors active:translate-y-[1px] ${bg}`}
                style={
                  isTarget
                    ? {
                        borderColor: accentColor,
                        boxShadow: `inset 0 -4px 0 ${accentColor}`,
                      }
                    : isWrong
                      ? {
                          borderColor: '#C97A2B',
                          boxShadow: 'inset 0 -4px 0 #C97A2B',
                        }
                      : isNext
                        ? {
                            backgroundColor: `${accentColor}12`,
                            borderColor: `${accentColor}88`,
                            boxShadow: `inset 0 -2.5px 0 ${accentColor}75`,
                          }
                        : undefined
                }
              >
                {/* Target finger badge (NOW) */}
                {isTarget && targetFinger && (
                  <span
                    className="mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs"
                    style={{ backgroundColor: accentColor }}
                  >
                    {targetFinger}
                  </span>
                )}

                {/* Repeat indicator when next note is the exact same key */}
                {isRepeatNext && (
                  <span
                    className="mb-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                    style={{
                      backgroundColor: `${accentColor}20`,
                      color: accentColor,
                    }}
                    aria-label="Play again"
                  >
                    ×2
                  </span>
                )}

                {/* Next key indicator (1 step ahead): clean hollow ring */}
                {isNext && (
                  <span
                    className="mb-1 flex h-5 w-5 items-center justify-center rounded-full border-2 bg-white/90 text-[11px] font-bold"
                    style={{
                      borderColor: accentColor,
                      color: accentColor,
                      opacity: 0.82,
                    }}
                    aria-label="Next key"
                  >
                    {nextFinger ?? '•'}
                  </span>
                )}

                {/* +2 key indicator (2 steps ahead): subtle breadcrumb dot */}
                {isAfterNext && (
                  <span
                    className="mb-1.5 h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: accentColor,
                      opacity: 0.38,
                    }}
                    aria-hidden="true"
                  />
                )}

                {/* Wrong-key gentle dot */}
                {isWrong && (
                  <span className="mb-1 h-2.5 w-2.5 rounded-full bg-[#C97A2B]" />
                )}

                {/* Note label or Middle C anchor */}
                {(showNoteNames || isMiddleC || isTarget || isNext) && (
                  <span
                    className={`text-xs font-semibold ${
                      isTarget
                        ? 'text-[#1F1D1A]'
                        : isWrong
                          ? 'text-[#9A5917]'
                          : isNext
                            ? 'text-[#4A453E]'
                            : isMiddleC
                              ? 'text-[#1F1D1A]'
                              : 'text-[#8A8377]'
                    }`}
                  >
                    {key.label}
                    {isMiddleC && !showNoteNames ? '4' : ''}
                  </span>
                )}

                {/* Subtle Middle C dot */}
                {isMiddleC && (
                  <span className="mt-0.5 h-1 w-1 rounded-full bg-[#8A8377]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Black Keys */}
        {blackKeys.map((key) => {
          const leftPct = (key.whiteIndex + 1) * whiteWidthPct - whiteWidthPct * 0.32;
          const widthPct = whiteWidthPct * 0.64;
          const isTarget = targetMidi === key.midi;
          const isRepeatNext = isTarget && nextMidi === key.midi;
          const isNext = !isTarget && nextMidi === key.midi;
          const isAfterNext =
            !isTarget && !isNext && afterNextMidi === key.midi;
          const isWrong = wrongMidi === key.midi;
          const isPressed = pressedMidis.has(key.midi);

          return (
            <button
              key={key.midi}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                handlePress(key.midi, key.pitch);
              }}
              onPointerUp={() => handleRelease(key.midi, key.pitch)}
              onPointerLeave={() => handleRelease(key.midi, key.pitch)}
              onPointerCancel={() => handleRelease(key.midi, key.pitch)}
              aria-label={`Piano key ${key.pitch}`}
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                backgroundColor: isTarget
                  ? accentColor
                  : isWrong
                    ? '#C97A2B'
                    : isPressed
                      ? '#3A3732'
                      : '#22201D',
                boxShadow: isNext
                  ? `inset 0 0 0 2px ${accentColor}`
                  : undefined,
              }}
              className={`absolute top-0 z-10 flex cursor-pointer flex-col items-center justify-end rounded-b-lg pb-2 text-white shadow-sm transition-transform active:translate-y-[1px] ${blackHeightClass}`}
            >
              {isTarget && targetFinger && (
                <span className="mb-0.5 text-[11px] font-bold">
                  {targetFinger}
                  {isRepeatNext ? '×2' : ''}
                </span>
              )}
              {isNext && (
                <span
                  className="mb-0.5 flex h-4 w-4 items-center justify-center rounded-full border text-[10px] font-bold"
                  style={{ borderColor: accentColor, color: '#FFFFFF' }}
                >
                  {nextFinger ?? '•'}
                </span>
              )}
              {isAfterNext && (
                <span
                  className="mb-1 h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: accentColor, opacity: 0.7 }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
