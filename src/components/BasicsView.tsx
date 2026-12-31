import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Hand,
  Mic,
  MicOff,
  Piano,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { micInput, type MicStatus } from '../audio/micInput';
import { getNoteLabel, midiToPitch, pitchToMidi } from '../audio/noteUtils';
import type { PitchDetectionResult } from '../audio/pitchDetector';
import { voiceGuide } from '../audio/voiceGuide';
import { usePracticeSession } from '../hooks/usePracticeSession';
import { useI18n } from '../i18n/useI18n';
import { BASICS_LESSONS } from '../songs/basicsLessons';
import { HandGuide } from './HandGuide';
import { KeyboardStrip } from './KeyboardStrip';
import type { InputMode } from './PhraseStudio';
import { StaffView } from './StaffView';

interface BasicsViewProps {
  inputMode: InputMode;
  micEnabled: boolean;
  onInputModeChange: (mode: InputMode) => void;
  onMicEnabledChange: (enabled: boolean) => void;
  updateAvailable: boolean;
  onReloadApp: () => void;
  onBack: () => void;
}

function LessonBadge({ index }: { index: number }) {
  if (index === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-bold text-[#1F1D1A]">
        <span className="tracking-tighter text-[#1F1D1A]">●●</span>
        <ArrowRight className="h-3.5 w-3.5 text-[#8A8377]" />
        <span className="text-[#3D7A57]">C</span>
      </span>
    );
  }
  if (index === 1) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-bold text-[#3D7A57]">
        1 · 2 · 3 · 4 · 5
      </span>
    );
  }
  if (index === 2) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-bold text-[#3D7A57]">
        C ↗ E ↘ C
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-bold text-[#3D7A57]">
      C · E · G
    </span>
  );
}

export const BasicsView: React.FC<BasicsViewProps> = ({
  inputMode,
  micEnabled,
  onInputModeChange,
  onMicEnabledChange,
  updateAvailable,
  onReloadApp,
  onBack,
}) => {
  const { lang, toggleLang, t, pick } = useI18n();
  const [lessonIdx, setLessonIdx] = useState(0);
  const lesson = BASICS_LESSONS[lessonIdx];

  const [micStatus, setMicStatus] = useState<MicStatus>(micInput.getStatus());
  const [livePitch, setLivePitch] = useState<PitchDetectionResult | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const handlePauseMic = useCallback((paused: boolean) => {
    micInput.setPaused(paused);
  }, []);

  const session = usePracticeSession({
    notes: lesson.notes,
    bpm: 84,
    tempoScale: 1,
    backingEnabled: false,
    onPauseMicChange: handlePauseMic,
  });

  useEffect(() => {
    return voiceGuide.subscribe((speaking, activeId) => {
      setIsSpeaking(speaking && activeId === `basics-${lesson.id}`);
    });
  }, [lesson.id]);

  useEffect(() => {
    micInput.setCallbacks({
      onStatusChange: setMicStatus,
      onFrame: ({ livePitch: lp }) => setLivePitch(lp),
      onNoteOn: (ev) => session.handleNoteInput(ev.midi),
    });
  }, [session.handleNoteInput]);

  useEffect(() => {
    if (inputMode === 'tablet' || !micEnabled) {
      setLivePitch(null);
    }
  }, [inputMode, micEnabled]);

  useEffect(() => {
    return () => {
      voiceGuide.stop();
    };
  }, []);

  const speakLesson = (targetIdx = lessonIdx) => {
    const target = BASICS_LESSONS[targetIdx];
    const text = `${pick(target.title)}. ${pick(target.instruction)}`;
    voiceGuide.speak(text, lang, {
      id: `basics-${target.id}`,
      onStart: () => micInput.setPaused(true),
      onEnd: () => micInput.setPaused(false),
    });
  };

  const activeNote =
    session.currentIndex < lesson.notes.length ? lesson.notes[session.currentIndex] : null;
  const nextNote =
    session.currentIndex + 1 < lesson.notes.length
      ? lesson.notes[session.currentIndex + 1]
      : null;
  const afterNextNote =
    session.currentIndex + 2 < lesson.notes.length
      ? lesson.notes[session.currentIndex + 2]
      : null;
  const targetMidi = activeNote ? pitchToMidi(activeNote.pitch) : null;
  const nextMidi = nextNote ? pitchToMidi(nextNote.pitch) : null;
  const afterNextMidi = afterNextNote ? pitchToMidi(afterNextNote.pitch) : null;
  const hasNext = lessonIdx < BASICS_LESSONS.length - 1;

  useEffect(() => {
    micInput.setTargetMidi(targetMidi);
    return () => micInput.setTargetMidi(null);
  }, [targetMidi]);

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              voiceGuide.stop();
              onBack();
            }}
            aria-label={t('back')}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#1F1D1A] hover:bg-[#F2EEE6]"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="hidden sm:inline">{t('back')}</span>
          </button>
          <div>
            <h1 className="text-base font-semibold text-[#1F1D1A] sm:text-lg">
              {t('basicsTitle')}
            </h1>
            <p className="text-xs text-[#6C675E]">{t('basicsSubtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#F2EEE6] p-1">
            <button
              type="button"
              onClick={() => {
                onInputModeChange('piano');
                onMicEnabledChange(true);
              }}
              aria-label={t('realPiano')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                inputMode === 'piano'
                  ? 'bg-white text-[#1F1D1A] shadow-2xs'
                  : 'text-[#6C675E]'
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>{t('realPiano')}</span>
            </button>
            <button
              type="button"
              onClick={() => onInputModeChange('tablet')}
              aria-label={t('tabletKeys')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                inputMode === 'tablet'
                  ? 'bg-white text-[#1F1D1A] shadow-2xs'
                  : 'text-[#6C675E]'
              }`}
            >
              <Piano className="h-4 w-4" />
              <span>{t('tabletKeys')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onReloadApp}
            aria-label={updateAvailable ? t('updateReady') : t('reloadApp')}
            title={updateAvailable ? t('updateReady') : t('reloadApp')}
            className={`relative inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
              updateAvailable
                ? 'border-[#3D7A57] bg-[#E5F1EA] text-[#285A3D] hover:bg-[#D6E9DD]'
                : 'border-[#E5DFD3] bg-white text-[#6C675E] hover:bg-[#F2EEE6] hover:text-[#1F1D1A]'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {updateAvailable && <span className="h-2 w-2 rounded-full bg-[#3D7A57]" />}
          </button>

          <button
            type="button"
            onClick={toggleLang}
            className="min-h-10 rounded-xl border border-[#E5DFD3] bg-white px-2.5 text-xs font-semibold text-[#1F1D1A]"
          >
            {lang.toUpperCase()}
          </button>
        </div>
      </header>

      {/* Numbered Symbol Lesson Tabs */}
      <div className="flex flex-wrap gap-2">
        {BASICS_LESSONS.map((l, idx) => {
          const IconComp =
            idx === 0 ? Piano : idx === 1 ? Hand : idx === 2 ? TrendingUp : Sparkles;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => {
                setLessonIdx(idx);
                speakLesson(idx);
              }}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                idx === lessonIdx
                  ? 'bg-[#3D7A57] text-white'
                  : 'border border-[#E5DFD3] bg-white text-[#6C675E] hover:text-[#1F1D1A]'
              }`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                  idx === lessonIdx
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F2EEE6] text-[#1F1D1A]'
                }`}
              >
                {idx + 1}
              </span>
              <IconComp className="h-4 w-4" />
              <span className="hidden sm:inline">{pick(l.title)}</span>
            </button>
          );
        })}
      </div>

      {/* Mic Bar */}
      {inputMode === 'piano' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5DFD3] bg-white px-4 py-2.5">
          <div className="flex items-center gap-2.5 text-sm">
            {micStatus === 'listening' ? (
              <>
                <span className="h-2.5 w-2.5 rounded-full bg-[#3D7A57]" />
                <Mic className="h-4 w-4 text-[#3D7A57]" />
                {livePitch && (
                  <span className="rounded-lg bg-[#F2EEE6] px-2.5 py-0.5 text-sm font-bold text-[#1F1D1A]">
                    {getNoteLabel(livePitch.pitch)}
                  </span>
                )}
              </>
            ) : (
              <>
                <MicOff className="h-4 w-4 text-[#8A8377]" />
                <span className="text-[#6C675E]">{t('micOff')}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {session.lastWrong && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF0E4] px-3.5 py-1 text-sm font-bold text-[#9A5917]">
                {session.lastWrong.direction === 'down' && (
                  <ArrowLeft className="h-4 w-4" />
                )}
                <span>{getNoteLabel(midiToPitch(session.lastWrong.midi))}</span>
                {session.lastWrong.direction === 'up' && (
                  <ArrowRight className="h-4 w-4" />
                )}
              </span>
            )}
            {micStatus === 'listening' ? (
              <button
                type="button"
                onClick={() => onMicEnabledChange(false)}
                aria-label={t('stop')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E5DFD3] px-3 py-1 text-xs font-medium text-[#6C675E] hover:bg-[#F2EEE6]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{t('stop')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onMicEnabledChange(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#3D7A57] px-4 py-1.5 text-xs font-semibold text-white"
              >
                <Mic className="h-4 w-4" />
                <span>{t('micEnable')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pre-Reader Audio + Symbol Instruction Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5DFD3] bg-[#F5F1E9]/70 px-4 py-3.5">
        <div className="flex min-w-[240px] flex-1 items-center gap-3.5">
          <button
            type="button"
            onClick={() => speakLesson()}
            aria-label={isSpeaking ? t('stopSpeaking') : t('hearTip')}
            title={isSpeaking ? t('stopSpeaking') : t('hearTip')}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border transition ${
              isSpeaking
                ? 'border-transparent bg-[#3D7A57] text-white shadow-sm'
                : 'border-[#DDD5C7] bg-white text-[#1F1D1A] hover:bg-[#FAF8F4]'
            }`}
          >
            {isSpeaking ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Volume2 className="h-6 w-6" />
            )}
          </button>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#1F1D1A] sm:text-base">
                {pick(lesson.title)}
              </h2>
              <LessonBadge index={lessonIdx} />
            </div>
            <p className="text-xs leading-snug text-[#4A453E] sm:text-sm">
              {pick(lesson.instruction)}
            </p>
          </div>
        </div>

        <HandGuide activeFinger={activeNote?.finger ?? 1} accentColor="#3D7A57" />
      </div>

      {/* Staff */}
      <StaffView
        notes={lesson.notes}
        currentIndex={session.currentIndex}
        hitIndices={session.hitIndices}
        showNoteNames={true}
        showFingerNumbers={true}
        showLyrics={false}
        accentColor="#3D7A57"
      />

      {/* Completion */}
      {session.completed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C6DFD0] bg-[#E5F1EA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-6 w-6 text-[#3D7A57]" />
            <span className="text-sm font-semibold text-[#1F1D1A]">
              {t('phraseCompleteTitle')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={session.resetToStep}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#B9D5C4] bg-white px-4 py-2 text-xs font-semibold text-[#1F1D1A]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{t('playAgain')}</span>
            </button>
            {hasNext && (
              <button
                type="button"
                onClick={() => {
                  const nextIdx = lessonIdx + 1;
                  setLessonIdx(nextIdx);
                  speakLesson(nextIdx);
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#3D7A57] px-4 py-2 text-xs font-semibold text-white"
              >
                <span>{t('nextLesson')}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Keyboard */}
      <div className="mt-auto pt-1">
        <KeyboardStrip
          minMidi={60}
          maxMidi={76}
          interactive={inputMode === 'tablet'}
          targetMidi={targetMidi}
          targetFinger={activeNote?.finger ?? null}
          nextMidi={nextMidi}
          nextFinger={nextNote?.finger ?? null}
          afterNextMidi={afterNextMidi}
          heardMidi={inputMode === 'piano' ? livePitch?.midi ?? null : null}
          wrongMidi={session.lastWrong?.midi ?? null}
          showNoteNames={true}
          highlightBlackKeyGroups={lesson.highlightBlackKeyGroups}
          accentColor="#3D7A57"
          onPlayMidi={(midi) => {
            if (inputMode === 'piano') {
              micInput.muteFor(350);
            }
            session.handleNoteInput(midi);
          }}
        />
      </div>
    </div>
  );
};
