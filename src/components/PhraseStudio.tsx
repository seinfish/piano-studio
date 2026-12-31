import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Hand,
  Headphones,
  Mic,
  MicOff,
  Piano,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  Square,
  Volume2,
} from 'lucide-react';
import { micInput, type MicSensitivity, type MicStatus } from '../audio/micInput';
import {
  getKeyboardRangeForPitches,
  getNoteLabel,
  midiToPitch,
  pitchToMidi,
} from '../audio/noteUtils';
import type { PitchDetectionResult } from '../audio/pitchDetector';
import { voiceGuide } from '../audio/voiceGuide';
import { usePracticeSession } from '../hooks/usePracticeSession';
import { useI18n } from '../i18n/useI18n';
import type { Song } from '../songs/types';
import { HandGuide } from './HandGuide';
import { KeyboardStrip } from './KeyboardStrip';
import { StaffView } from './StaffView';

export type InputMode = 'piano' | 'tablet';

interface PhraseStudioProps {
  song: Song;
  inputMode: InputMode;
  micEnabled: boolean;
  onInputModeChange: (mode: InputMode) => void;
  onMicEnabledChange: (enabled: boolean) => void;
  updateAvailable: boolean;
  onReloadApp: () => void;
  onBack: () => void;
}

export const PhraseStudio: React.FC<PhraseStudioProps> = ({
  song,
  inputMode,
  micEnabled,
  onInputModeChange,
  onMicEnabledChange,
  updateAvailable,
  onReloadApp,
  onBack,
}) => {
  const { lang, toggleLang, t, pick } = useI18n();
  const [hookIndex, setHookIndex] = useState(0);
  const hook = song.hooks[hookIndex] ?? song.hooks[0];

  // Practice aids (can be faded out as she grows)
  const [showAidsMenu, setShowAidsMenu] = useState(false);
  const [showNoteNames, setShowNoteNames] = useState(true);
  const [showFingerNumbers, setShowFingerNumbers] = useState(true);
  const [showLyrics, setShowLyrics] = useState(true);
  const [tempoScale, setTempoScale] = useState(0.85);
  const [backingEnabled, setBackingEnabled] = useState(true);

  // Microphone live state
  const [micStatus, setMicStatus] = useState<MicStatus>(micInput.getStatus());
  const [micSensitivity, setMicSensitivity] = useState<MicSensitivity>(
    micInput.getSensitivity()
  );
  const [micGain, setMicGain] = useState<number>(micInput.getGain());
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [liveRms, setLiveRms] = useState(0);
  const [ambientRms, setAmbientRms] = useState(0);
  const [livePitch, setLivePitch] = useState<PitchDetectionResult | null>(null);
  const [rawPitch, setRawPitch] = useState<PitchDetectionResult | null>(null);
  const [isSpeakingTip, setIsSpeakingTip] = useState(false);

  const handlePauseMic = useCallback((paused: boolean) => {
    micInput.setPaused(paused);
  }, []);

  const session = usePracticeSession({
    notes: hook.notes,
    chords: hook.chords,
    bpm: hook.bpm,
    tempoScale,
    backingEnabled,
    onPauseMicChange: handlePauseMic,
  });

  useEffect(() => {
    return voiceGuide.subscribe((speaking, activeId) => {
      setIsSpeakingTip(speaking && activeId === `tip-${hook.id}`);
    });
  }, [hook.id]);

  // Wire up microphone callbacks when in Real Piano mode
  useEffect(() => {
    micInput.setCallbacks({
      onStatusChange: setMicStatus,
      onFrame: ({ rms, ambientRms: amb, livePitch: lp, rawPitch: rp }) => {
        setLiveRms(rms);
        setAmbientRms(amb);
        setLivePitch(lp);
        setRawPitch(rp);
      },
      onNoteOn: (ev) => {
        session.handleNoteInput(ev.midi);
      },
    });
  }, [session.handleNoteInput]);

  // Clear live pitch readout when switching to tablet keys
  useEffect(() => {
    if (inputMode === 'tablet' || !micEnabled) {
      setLivePitch(null);
      setLiveRms(0);
    }
  }, [inputMode, micEnabled]);

  useEffect(() => {
    return () => {
      voiceGuide.stop();
    };
  }, []);

  const speakGuidance = () => {
    const text = `${pick(hook.handAnchor.instruction)} ${pick(hook.tip)}`;
    voiceGuide.speak(text, lang, {
      id: `tip-${hook.id}`,
      onStart: () => micInput.setPaused(true),
      onEnd: () => micInput.setPaused(false),
    });
  };

  const keyboardRange = useMemo(
    () => getKeyboardRangeForPitches(hook.notes.map((n) => n.pitch)),
    [hook.notes]
  );

  const activeNote =
    session.currentIndex < hook.notes.length ? hook.notes[session.currentIndex] : null;
  const nextNote =
    session.currentIndex + 1 < hook.notes.length
      ? hook.notes[session.currentIndex + 1]
      : null;
  const afterNextNote =
    session.currentIndex + 2 < hook.notes.length
      ? hook.notes[session.currentIndex + 2]
      : null;
  const targetMidi = activeNote ? pitchToMidi(activeNote.pitch) : null;
  const nextMidi = nextNote ? pitchToMidi(nextNote.pitch) : null;
  const afterNextMidi = afterNextNote ? pitchToMidi(afterNextNote.pitch) : null;
  const anchorLetter = getNoteLabel(hook.handAnchor.startPitch);

  useEffect(() => {
    micInput.setTargetMidi(targetMidi);
    return () => micInput.setTargetMidi(null);
  }, [targetMidi]);

  const micErrorMessage =
    micStatus === 'permission-denied'
      ? t('micPermissionDenied')
      : micStatus === 'https-required'
        ? t('micHttpsRequired')
        : micStatus === 'unsupported'
          ? t('micUnsupported')
          : micStatus === 'error'
            ? t('micError')
            : null;

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-3.5 px-4 py-4 sm:px-6 sm:py-5">
      {/* Top Bar */}
      <header className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              session.stopPlayback();
              voiceGuide.stop();
              onBack();
            }}
            aria-label={t('back')}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#1F1D1A] transition hover:bg-[#F2EEE6]"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="hidden sm:inline">{t('back')}</span>
          </button>

          <div>
            <h1 className="text-base font-semibold leading-tight text-[#1F1D1A] sm:text-lg">
              {song.title}
            </h1>
            <p className="text-xs text-[#6C675E]">
              {song.artist} · {pick(hook.title)}
            </p>
          </div>
        </div>

        {/* Input Mode Switch + Aids + Language */}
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
                  : 'text-[#6C675E] hover:text-[#1F1D1A]'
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
                  : 'text-[#6C675E] hover:text-[#1F1D1A]'
              }`}
            >
              <Piano className="h-4 w-4" />
              <span>{t('tabletKeys')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAidsMenu((v) => !v)}
            aria-label={t('aids')}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showAidsMenu
                ? 'border-[#1F1D1A] bg-[#1F1D1A] text-white'
                : 'border-[#E5DFD3] bg-white text-[#1F1D1A] hover:bg-[#F2EEE6]'
            }`}
          >
            <Settings2 className="h-4 w-4" />
            <span className="hidden sm:inline">{t('aids')}</span>
          </button>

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
            className="min-h-10 rounded-xl border border-[#E5DFD3] bg-white px-2.5 text-xs font-semibold text-[#1F1D1A] hover:bg-[#F2EEE6]"
          >
            {lang.toUpperCase()}
          </button>
        </div>

        {/* Aids Popover */}
        {showAidsMenu && (
          <div className="absolute top-12 right-0 z-30 w-72 rounded-2xl border border-[#E5DFD3] bg-white p-4 shadow-lg">
            <div className="space-y-3 text-sm">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#1F1D1A]">{t('showNoteNames')}</span>
                <input
                  type="checkbox"
                  checked={showNoteNames}
                  onChange={(e) => setShowNoteNames(e.target.checked)}
                  className="h-4 w-4 accent-[#3D7A57]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#1F1D1A]">{t('showFingerNumbers')}</span>
                <input
                  type="checkbox"
                  checked={showFingerNumbers}
                  onChange={(e) => setShowFingerNumbers(e.target.checked)}
                  className="h-4 w-4 accent-[#3D7A57]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#1F1D1A]">{t('showLyrics')}</span>
                <input
                  type="checkbox"
                  checked={showLyrics}
                  onChange={(e) => setShowLyrics(e.target.checked)}
                  className="h-4 w-4 accent-[#3D7A57]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#1F1D1A]">{t('backingTrack')}</span>
                <input
                  type="checkbox"
                  checked={backingEnabled}
                  onChange={(e) => setBackingEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#3D7A57]"
                />
              </label>
              <div className="border-t border-[#EFEAE0] pt-2.5">
                <div className="mb-1 flex items-center justify-between text-xs font-medium text-[#6C675E]">
                  <span>{t('tempo')}</span>
                  <span>{Math.round(tempoScale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.0}
                  step={0.05}
                  value={tempoScale}
                  onChange={(e) => setTempoScale(parseFloat(e.target.value))}
                  className="w-full accent-[#3D7A57]"
                />
              </div>
              <div className="border-t border-[#EFEAE0] pt-2.5">
                <div className="mb-1.5 text-xs font-medium text-[#6C675E]">
                  {t('micRoom')}
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F2EEE6] p-1">
                  {(['quiet', 'normal', 'noisy'] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => {
                        setMicSensitivity(level);
                        micInput.setSensitivity(level);
                      }}
                      className={`rounded-lg py-1 text-xs font-semibold transition ${
                        micSensitivity === level
                          ? 'bg-white text-[#1F1D1A] shadow-2xs'
                          : 'text-[#6C675E] hover:text-[#1F1D1A]'
                      }`}
                    >
                      {level === 'quiet'
                        ? t('micQuiet')
                        : level === 'normal'
                          ? t('micNormal')
                          : t('micNoisy')}
                    </button>
                  ))}
                </div>
              </div>
              <div className="border-t border-[#EFEAE0] pt-2.5">
                <div className="mb-1 flex items-center justify-between text-xs font-medium text-[#6C675E]">
                  <span>{t('micGain')}</span>
                  <span>{micGain.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={6.0}
                  step={0.2}
                  value={micGain}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setMicGain(val);
                    micInput.setGain(val);
                  }}
                  className="w-full accent-[#3D7A57]"
                />
              </div>
              <label className="flex cursor-pointer items-center justify-between border-t border-[#EFEAE0] pt-2.5">
                <span className="text-xs font-medium text-[#6C675E]">{t('micDiagnostics')}</span>
                <input
                  type="checkbox"
                  checked={showDiagnostics}
                  onChange={(e) => setShowDiagnostics(e.target.checked)}
                  className="h-4 w-4 accent-[#3D7A57]"
                />
              </label>
            </div>
          </div>
        )}
      </header>

      {/* Hook Selector if song has multiple hooks */}
      {song.hooks.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {song.hooks.map((h, idx) => (
            <button
              key={h.id}
              type="button"
              onClick={() => {
                voiceGuide.stop();
                setHookIndex(idx);
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                idx === hookIndex
                  ? 'bg-[#1F1D1A] text-white'
                  : 'border border-[#E5DFD3] bg-white text-[#6C675E] hover:text-[#1F1D1A]'
              }`}
            >
              {pick(h.title)}
            </button>
          ))}
        </div>
      )}

      {/* Real Piano Microphone Strip */}
      {inputMode === 'piano' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5DFD3] bg-white px-4 py-2.5">
          <div className="flex items-center gap-3">
            {micStatus === 'listening' ? (
              <>
                <span className="relative flex h-3 w-3">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#3D7A57] opacity-40" />
                  <span className="relative inline-flex h-3 w-3 rounded-full bg-[#3D7A57]" />
                </span>
                <Mic className="h-4 w-4 text-[#3D7A57]" />
                <div className="h-2.5 w-20 overflow-hidden rounded-full bg-[#F2EEE6]">
                  <div
                    className="h-full rounded-full bg-[#3D7A57] transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.round(Math.sqrt(liveRms) * 280))}%` }}
                  />
                </div>
                {livePitch && (
                  <span className="rounded-lg bg-[#F2EEE6] px-2.5 py-0.5 text-sm font-bold text-[#1F1D1A]">
                    {getNoteLabel(livePitch.pitch)}
                  </span>
                )}
                {showDiagnostics && (
                  <span className="rounded-md bg-[#F5F1E9] px-2 py-0.5 font-mono text-[11px] text-[#57524A]">
                    rms:{liveRms.toFixed(3)} flr:{ambientRms.toFixed(3)}
                    {rawPitch
                      ? ` · ${rawPitch.pitch} c:${rawPitch.clarity.toFixed(2)} h:${rawPitch.harmonicRatio.toFixed(1)}`
                      : ' · —'}
                  </span>
                )}
              </>
            ) : (
              <>
                <MicOff className="h-4 w-4 text-[#8A8377]" />
                <span className="text-sm text-[#6C675E]">
                  {micStatus === 'requesting'
                    ? t('micRequesting')
                    : micErrorMessage ?? t('micOff')}
                </span>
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
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#3D7A57] px-4 py-1.5 text-xs font-semibold text-white transition hover:opacity-95"
              >
                <Mic className="h-4 w-4" />
                <span>{t('micEnable')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pre-Reader Audio + Symbol Hand Position Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5DFD3] bg-[#F5F1E9]/70 px-4 py-3">
        <div className="flex min-w-[240px] flex-1 items-center gap-3.5">
          {/* Large Tap-to-Hear Voice Guide Button */}
          <button
            type="button"
            onClick={speakGuidance}
            aria-label={isSpeakingTip ? t('stopSpeaking') : t('hearTip')}
            title={isSpeakingTip ? t('stopSpeaking') : t('hearTip')}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border transition ${
              isSpeakingTip
                ? 'border-transparent text-white shadow-sm'
                : 'border-[#DDD5C7] bg-white text-[#1F1D1A] hover:bg-[#FAF8F4]'
            }`}
            style={isSpeakingTip ? { backgroundColor: song.accentColor } : undefined}
          >
            {isSpeakingTip ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Volume2 className="h-6 w-6" />
            )}
          </button>

          {/* Visual Anchor Symbol: Finger -> Key Letter (no reading required) */}
          <div
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-2.5 py-1.5"
            aria-label={`Finger ${hook.handAnchor.finger} on ${anchorLetter}`}
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: song.accentColor }}
            >
              {hook.handAnchor.finger}
            </span>
            <ArrowRight className="h-4 w-4 text-[#8A8377]" />
            <span className="flex h-7 min-w-7 items-center justify-center rounded-lg border border-[#D8D1C4] bg-[#FAF8F4] px-1.5 text-sm font-bold text-[#1F1D1A]">
              {anchorLetter}
            </span>
          </div>

          {/* Compact parent-readable text */}
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs leading-snug text-[#4A453E] sm:text-sm">
              {pick(hook.handAnchor.instruction)}
            </p>
            <p className="hidden text-xs leading-snug text-[#6C675E] sm:block">
              {pick(hook.tip)}
            </p>
          </div>
        </div>

        <HandGuide
          activeFinger={activeNote?.finger ?? hook.handAnchor.finger}
          accentColor={song.accentColor}
        />
      </div>

      {/* Count-in indicator (Play Along) */}
      {session.countInBeat !== null && (
        <div className="flex items-center justify-center gap-3 rounded-xl bg-[#1F1D1A] py-2.5 text-base font-bold text-white">
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4].map((beat) => (
              <span
                key={beat}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold transition ${
                  session.countInBeat === beat
                    ? 'scale-110 bg-white text-[#1F1D1A]'
                    : 'bg-white/20 text-white/60'
                }`}
              >
                {beat}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Wrong-note directional badge when using Tablet Keys */}
      {inputMode === 'tablet' && session.lastWrong && (
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#FBF0E4] px-4 py-1 text-sm font-bold text-[#9A5917]">
            {session.lastWrong.direction === 'down' && <ArrowLeft className="h-4 w-4" />}
            <span>{getNoteLabel(midiToPitch(session.lastWrong.midi))}</span>
            {session.lastWrong.direction === 'up' && <ArrowRight className="h-4 w-4" />}
          </span>
        </div>
      )}

      {/* Centerpiece: Real Interactive Musical Staff */}
      <StaffView
        notes={hook.notes}
        chords={hook.chords}
        currentIndex={session.currentIndex}
        hitIndices={session.hitIndices}
        showNoteNames={showNoteNames}
        showFingerNumbers={showFingerNumbers}
        showLyrics={showLyrics}
        accentColor={song.accentColor}
      />

      {/* Completion Banner (Calm, Musical, Symbol-First) */}
      {session.completed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C6DFD0] bg-[#E5F1EA] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-[#3D7A57]" />
            <div>
              <p className="text-sm font-semibold text-[#1F1D1A]">
                {t('phraseCompleteTitle')}
              </p>
              <p className="text-xs text-[#4A5E52]">{t('phraseCompleteSubtitle')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={session.resetToStep}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#B9D5C4] bg-white px-4 py-2 text-xs font-semibold text-[#1F1D1A] hover:bg-[#F7FBF8]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{t('playAgain')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                voiceGuide.stop();
                session.startPlayAlong();
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#3D7A57] px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>{t('tryPlayAlong')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Icon-First Practice Mode Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              voiceGuide.stop();
              if (session.mode === 'listen' && session.isRunning) {
                session.stopPlayback();
              } else {
                session.startListen();
              }
            }}
            className={`inline-flex min-h-12 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              session.mode === 'listen' && session.isRunning
                ? 'border-[#1F1D1A] bg-[#1F1D1A] text-white'
                : 'border-[#E5DFD3] bg-white text-[#1F1D1A] hover:bg-[#F2EEE6]'
            }`}
          >
            {session.mode === 'listen' && session.isRunning ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Headphones className="h-5 w-5" />
            )}
            <span>{t('modeListen')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              voiceGuide.stop();
              session.resetToStep();
            }}
            className={`inline-flex min-h-12 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              session.mode === 'step'
                ? 'border-transparent text-white'
                : 'border-[#E5DFD3] bg-white text-[#1F1D1A] hover:bg-[#F2EEE6]'
            }`}
            style={session.mode === 'step' ? { backgroundColor: song.accentColor } : undefined}
          >
            <Hand className="h-5 w-5" />
            <span>{t('modeStep')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              voiceGuide.stop();
              if (session.mode === 'playAlong' && session.isRunning) {
                session.stopPlayback();
              } else {
                session.startPlayAlong();
              }
            }}
            className={`inline-flex min-h-12 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              session.mode === 'playAlong' && session.isRunning
                ? 'border-[#1F1D1A] bg-[#1F1D1A] text-white'
                : 'border-[#E5DFD3] bg-white text-[#1F1D1A] hover:bg-[#F2EEE6]'
            }`}
          >
            {session.mode === 'playAlong' && session.isRunning ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current" />
            )}
            <span>{t('modePlayAlong')}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            voiceGuide.stop();
            session.resetToStep();
          }}
          aria-label={t('restart')}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-2 text-xs font-semibold text-[#6C675E] transition hover:bg-[#F2EEE6] hover:text-[#1F1D1A]"
        >
          <RotateCcw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('restart')}</span>
        </button>
      </div>

      {/* Bottom Keyboard: Reference Strip (Real Piano) or Playable Keys (Tablet) */}
      <div className="mt-auto pt-1">
        <KeyboardStrip
          minMidi={keyboardRange.minMidi}
          maxMidi={keyboardRange.maxMidi}
          interactive={inputMode === 'tablet'}
          targetMidi={targetMidi}
          targetFinger={showFingerNumbers ? activeNote?.finger ?? null : null}
          nextMidi={nextMidi}
          nextFinger={showFingerNumbers ? nextNote?.finger ?? null : null}
          afterNextMidi={afterNextMidi}
          heardMidi={inputMode === 'piano' ? livePitch?.midi ?? null : null}
          wrongMidi={session.lastWrong?.midi ?? null}
          showNoteNames={showNoteNames}
          accentColor={song.accentColor}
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
