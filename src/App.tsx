import React, { useCallback, useEffect, useState } from 'react';
import { micInput } from './audio/micInput';
import { BasicsView } from './components/BasicsView';
import { ParentStudio } from './components/ParentStudio';
import { PhraseStudio, type InputMode } from './components/PhraseStudio';
import { SongShelf } from './components/SongShelf';
import { useAppUpdate } from './hooks/useAppUpdate';
import { I18nProvider } from './i18n/useI18n';
import { addCustomSong, deleteCustomSong, getAllSongs } from './songs/songStore';
import type { Song } from './songs/types';

type Screen =
  | { name: 'home' }
  | { name: 'studio'; songId: string }
  | { name: 'basics' }
  | { name: 'parent' };

const INPUT_MODE_KEY = 'piano-studio.input-mode.v1';
const MIC_ENABLED_KEY = 'piano-studio.mic-enabled.v1';

function getInitialInputMode(): InputMode {
  if (typeof window === 'undefined') return 'piano';
  const saved = window.localStorage.getItem(INPUT_MODE_KEY);
  return saved === 'tablet' ? 'tablet' : 'piano';
}

function getInitialMicEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(MIC_ENABLED_KEY);
  // Assumed ON by default unless explicitly turned off
  return saved === 'false' ? false : true;
}

const AppContent: React.FC = () => {
  const [songs, setSongs] = useState<Song[]>(() => getAllSongs());
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [inputMode, setInputModeState] = useState<InputMode>(getInitialInputMode);
  const [micEnabled, setMicEnabledState] = useState<boolean>(getInitialMicEnabled);
  const { updateAvailable, reloadApp } = useAppUpdate();

  const setInputMode = useCallback((mode: InputMode) => {
    setInputModeState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(INPUT_MODE_KEY, mode);
    }
    if (mode === 'tablet') {
      micInput.stop();
    }
  }, []);

  const setMicEnabled = useCallback((enabled: boolean) => {
    setMicEnabledState(enabled);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MIC_ENABLED_KEY, String(enabled));
    }
    if (enabled) {
      micInput.setPaused(false);
      micInput.ensureLive();
    } else {
      micInput.stop();
    }
  }, []);

  // Keep mic paused on home/parent screens (without tearing down the stream)
  // and resume cleanly when waking the iPad on a practice screen.
  useEffect(() => {
    const onPracticeScreen = screen.name === 'studio' || screen.name === 'basics';
    if (!onPracticeScreen) {
      micInput.setPaused(true);
      return;
    }

    if (inputMode === 'piano' && micEnabled) {
      micInput.setPaused(false);
      micInput.ensureLive();
    } else {
      micInput.stop();
    }

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        inputMode === 'piano' &&
        micEnabled
      ) {
        micInput.setPaused(false);
        micInput.ensureLive();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [screen.name, inputMode, micEnabled]);

  const enterPracticeWithMic = useCallback(() => {
    if (inputMode === 'piano' && micEnabled) {
      // Trigger inside user tap gesture so iPad Safari starts mic immediately
      micInput.setPaused(false);
      micInput.ensureLive();
    }
  }, [inputMode, micEnabled]);

  if (screen.name === 'studio') {
    const song = songs.find((s) => s.id === screen.songId) ?? songs[0];
    return (
      <PhraseStudio
        song={song}
        inputMode={inputMode}
        micEnabled={micEnabled}
        onInputModeChange={setInputMode}
        onMicEnabledChange={setMicEnabled}
        updateAvailable={updateAvailable}
        onReloadApp={reloadApp}
        onBack={() => setScreen({ name: 'home' })}
      />
    );
  }

  if (screen.name === 'basics') {
    return (
      <BasicsView
        inputMode={inputMode}
        micEnabled={micEnabled}
        onInputModeChange={setInputMode}
        onMicEnabledChange={setMicEnabled}
        updateAvailable={updateAvailable}
        onReloadApp={reloadApp}
        onBack={() => setScreen({ name: 'home' })}
      />
    );
  }

  if (screen.name === 'parent') {
    return (
      <ParentStudio
        customSongs={songs.filter((s) => s.isCustom)}
        onSaveSong={(song) => setSongs(addCustomSong(song))}
        onDeleteSong={(id) => setSongs(deleteCustomSong(id))}
        onBack={() => setScreen({ name: 'home' })}
      />
    );
  }

  return (
    <SongShelf
      songs={songs}
      updateAvailable={updateAvailable}
      onReloadApp={reloadApp}
      onSelectSong={(song) => {
        enterPracticeWithMic();
        setScreen({ name: 'studio', songId: song.id });
      }}
      onOpenBasics={() => {
        enterPracticeWithMic();
        setScreen({ name: 'basics' });
      }}
      onOpenParent={() => setScreen({ name: 'parent' })}
    />
  );
};

export const App: React.FC = () => (
  <I18nProvider>
    <AppContent />
  </I18nProvider>
);

export default App;
