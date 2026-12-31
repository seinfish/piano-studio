import React, { useEffect, useRef } from 'react';
import { getNoteLabel, getTrebleStaffPosition } from '../audio/noteUtils';
import type { ChordEvent, NoteEvent } from '../songs/types';

interface StaffViewProps {
  notes: NoteEvent[];
  chords?: ChordEvent[];
  currentIndex: number;
  hitIndices: Set<number>;
  showNoteNames: boolean;
  showFingerNumbers: boolean;
  showLyrics: boolean;
  accentColor?: string;
}

const LINE_SPACING = 16; // Distance between staff lines (px)
const HALF_STEP = LINE_SPACING / 2; // 8px per diatonic step
const BOTTOM_LINE_Y = 128; // Y coordinate of E4 (bottom treble line)
const NOTE_SPACING = 66;
const LEFT_MARGIN = 76;
const RIGHT_MARGIN = 48;

function stepToY(step: number): number {
  return BOTTOM_LINE_Y - step * HALF_STEP;
}

export const StaffView: React.FC<StaffViewProps> = ({
  notes,
  chords = [],
  currentIndex,
  hitIndices,
  showNoteNames,
  showFingerNumbers,
  showLyrics,
  accentColor = '#3D7A57',
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Compute beat offsets so we can place barlines and chord symbols accurately
  const noteBeats: number[] = [];
  let runningBeat = 0;
  for (const n of notes) {
    noteBeats.push(runningBeat);
    runningBeat += n.beats + (n.restAfter ?? 0);
  }

  const totalWidth = Math.max(580, LEFT_MARGIN + notes.length * NOTE_SPACING + RIGHT_MARGIN);
  const svgHeight = showLyrics ? 212 : 188;

  // Keep active note smoothly scrolled into view on narrower screens
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const targetX = LEFT_MARGIN + currentIndex * NOTE_SPACING;
    const viewCenter = container.clientWidth / 2;
    const desiredScroll = Math.max(0, targetX - viewCenter);
    container.scrollTo({ left: desiredScroll, behavior: 'smooth' });
  }, [currentIndex]);

  // Compute barline positions every 4 beats
  const barlineXs: number[] = [];
  for (let i = 1; i < notes.length; i++) {
    const prevMeasure = Math.floor(noteBeats[i - 1] / 4);
    const currMeasure = Math.floor(noteBeats[i] / 4);
    if (currMeasure > prevMeasure) {
      const x = LEFT_MARGIN + (i - 0.5) * NOTE_SPACING;
      barlineXs.push(x);
    }
  }

  // Map chords to closest note X position
  const chordMarkers = chords.map((chord) => {
    let bestIdx = 0;
    let bestDiff = Infinity;
    noteBeats.forEach((b, idx) => {
      const diff = Math.abs(b - chord.beat);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    return {
      symbol: chord.symbol,
      x: LEFT_MARGIN + bestIdx * NOTE_SPACING,
    };
  });

  return (
    <div
      ref={scrollRef}
      className="w-full overflow-x-auto rounded-2xl border border-[#E5DFD3] bg-white px-3 py-2 shadow-[0_1px_2px_rgba(31,29,26,0.04)]"
    >
      <svg
        width={totalWidth}
        height={svgHeight}
        viewBox={`0 0 ${totalWidth} ${svgHeight}`}
        className="mx-auto block select-none"
        role="img"
        aria-label="Musical staff notation"
      >
        {/* 5 Treble Staff Lines: E4 (0), G4 (2), B4 (4), D5 (6), F5 (8) */}
        {[0, 2, 4, 6, 8].map((step) => {
          const y = stepToY(step);
          return (
            <line
              key={step}
              x1={16}
              x2={totalWidth - 16}
              y1={y}
              y2={y}
              stroke="#B8B0A2"
              strokeWidth={1.35}
            />
          );
        })}

        {/* Treble Clef */}
        <text
          x={22}
          y={BOTTOM_LINE_Y - 12}
          fontSize="74"
          fontFamily="Georgia, 'Times New Roman', serif"
          fill="#2E2B26"
          aria-hidden="true"
        >
          𝄞
        </text>

        {/* Barlines */}
        {barlineXs.map((x, idx) => (
          <line
            key={idx}
            x1={x}
            x2={x}
            y1={stepToY(8)}
            y2={stepToY(0)}
            stroke="#CFC8BC"
            strokeWidth={1.3}
          />
        ))}

        {/* Final double barline */}
        <line
          x1={totalWidth - 22}
          x2={totalWidth - 22}
          y1={stepToY(8)}
          y2={stepToY(0)}
          stroke="#9D968B"
          strokeWidth={1.4}
        />
        <line
          x1={totalWidth - 16}
          x2={totalWidth - 16}
          y1={stepToY(8)}
          y2={stepToY(0)}
          stroke="#2E2B26"
          strokeWidth={3}
        />

        {/* Chord Symbols above staff */}
        {chordMarkers.map((cm, idx) => (
          <text
            key={idx}
            x={cm.x}
            y={24}
            textAnchor="middle"
            fontSize="13"
            fontWeight="600"
            fill="#8A8377"
          >
            {cm.symbol}
          </text>
        ))}

        {/* Notes */}
        {notes.map((note, idx) => {
          const x = LEFT_MARGIN + idx * NOTE_SPACING;
          const { step, accidental } = getTrebleStaffPosition(note.pitch);
          const y = stepToY(step);

          const isActive = idx === currentIndex;
          const isNext = idx === currentIndex + 1;
          const isHit = hitIndices.has(idx);
          const isHollow = note.beats >= 2;
          const isWhole = note.beats >= 4;
          const isEighth = note.beats <= 0.5;
          const stemUp = step < 4;

          const fillColor = isActive
            ? accentColor
            : isHit
              ? '#3D7A57'
              : '#1F1D1A';

          // Ledger lines below staff (step <= -2) or above staff (step >= 10)
          const ledgerSteps: number[] = [];
          if (step <= -2) {
            for (let s = -2; s >= step; s -= 2) ledgerSteps.push(s);
          } else if (step >= 10) {
            for (let s = 10; s <= step; s += 2) ledgerSteps.push(s);
          }

          return (
            <g key={idx}>
              {/* Active highlight halo */}
              {isActive && (
                <rect
                  x={x - 21}
                  y={stepToY(8) - 18}
                  width={42}
                  height={BOTTOM_LINE_Y - stepToY(8) + 46}
                  rx={12}
                  fill={accentColor}
                  fillOpacity={0.11}
                />
              )}

              {/* Subtle next-note preview halo */}
              {isNext && (
                <rect
                  x={x - 19}
                  y={stepToY(8) - 14}
                  width={38}
                  height={BOTTOM_LINE_Y - stepToY(8) + 38}
                  rx={10}
                  fill={accentColor}
                  fillOpacity={0.045}
                />
              )}

              {/* Ledger lines */}
              {ledgerSteps.map((ls) => (
                <line
                  key={ls}
                  x1={x - 16}
                  x2={x + 16}
                  y1={stepToY(ls)}
                  y2={stepToY(ls)}
                  stroke="#8C857A"
                  strokeWidth={1.5}
                />
              ))}

              {/* Accidental */}
              {accidental && (
                <text
                  x={x - 19}
                  y={y + 5}
                  fontSize="16"
                  fontWeight="600"
                  fill={fillColor}
                >
                  {accidental === '#' ? '♯' : '♭'}
                </text>
              )}

              {/* Notehead */}
              <ellipse
                cx={x}
                cy={y}
                rx={9.5}
                ry={7}
                transform={`rotate(-16 ${x} ${y})`}
                fill={isHollow ? '#FFFFFF' : fillColor}
                stroke={fillColor}
                strokeWidth={isHollow ? 2.4 : 1.5}
              />

              {/* Stem */}
              {!isWhole && (
                <line
                  x1={stemUp ? x + 8.5 : x - 8.5}
                  x2={stemUp ? x + 8.5 : x - 8.5}
                  y1={y}
                  y2={stemUp ? y - 36 : y + 36}
                  stroke={fillColor}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                />
              )}

              {/* Eighth-note flag */}
              {isEighth && !isWhole && (
                <path
                  d={
                    stemUp
                      ? `M ${x + 8.5} ${y - 36} C ${x + 18} ${y - 31}, ${x + 19} ${y - 21}, ${x + 14} ${y - 14}`
                      : `M ${x - 8.5} ${y + 36} C ${x + 1} ${y + 31}, ${x + 2} ${y + 21}, ${x - 3} ${y + 14}`
                  }
                  fill="none"
                  stroke={fillColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              )}

              {/* Finger number badge above staff */}
              {showFingerNumbers && note.finger && (
                <g>
                  <circle
                    cx={x}
                    cy={45}
                    r={10}
                    fill={isActive ? accentColor : '#F2EEE6'}
                  />
                  <text
                    x={x}
                    y={49}
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="700"
                    fill={isActive ? '#FFFFFF' : '#4A453E'}
                  >
                    {note.finger}
                  </text>
                </g>
              )}

              {/* Note letter below staff */}
              {showNoteNames && (
                <text
                  x={x}
                  y={168}
                  textAnchor="middle"
                  fontSize="13.5"
                  fontWeight={isActive ? '700' : '600'}
                  fill={isActive ? accentColor : isHit ? '#3D7A57' : '#57524A'}
                >
                  {getNoteLabel(note.pitch)}
                </text>
              )}

              {/* Lyric syllable */}
              {showLyrics && note.lyric && (
                <text
                  x={x}
                  y={194}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight={isActive ? '600' : '400'}
                  fill={isActive ? '#1F1D1A' : '#6C675E'}
                >
                  {note.lyric}
                </text>
              )}
              {/* Subtle breath/rest mark after phrase when restAfter is set */}
              {note.restAfter && note.restAfter >= 0.5 && idx < notes.length - 1 && (
                <text
                  x={x + NOTE_SPACING * 0.5}
                  y={stepToY(4) + 8}
                  textAnchor="middle"
                  fontSize="20"
                  fill="#B0A89B"
                  aria-hidden="true"
                >
                  𝄽
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
