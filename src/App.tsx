import React, { useState } from 'react';
import { BasicsView } from './components/BasicsView';
import { ParentStudio } from './components/ParentStudio';
import { PhraseStudio, type InputMode } from './components/PhraseStudio';
import { SongShelf } from './components/SongShelf';
import { I18nProvider } from './i18n/useI18n';
import { addCustomSong, deleteCustomSong, getAllSongs } from './songs/songStore';
import type { Song } from './songs/types';

type Screen =
  | { name: 'home' }
  | { name: 'studio'; songId: string }
  | { name: 'basics' }
  | { name: 'parent' };

const INPUT_MODE_KEY = 'piano-studio.input-mode.v1';

function getInitialInputMode(): InputMode {
  if (typeof window === 'undefined') return 'piano';
  const saved = window.localStorage.getItem(INPUT_MODE_KEY);
  return saved === 'tablet' ? 'tablet' : 'piano';
}

const AppContent: React.FC = () => {
  const [songs, setSongs] = useState<Song[]>(() => getAllSongs());
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [inputMode, setInputModeState] = useState<InputMode>(getInitialInputMode);

  const setInputMode = (mode: InputMode) => {
    setInputModeState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(INPUT_MODE_KEY, mode);
    }
  };

  if (screen.name === 'studio') {
    const song = songs.find((s) => s.id === screen.songId) ?? songs[0];
    return (
      <PhraseStudio
        song={song}
        inputMode={inputMode}
        onInputModeChange={setInputMode}
        onBack={() => setScreen({ name: 'home' })}
      />
    );
  }

  if (screen.name === 'basics') {
    return (
      <BasicsView
        inputMode={inputMode}
        onInputModeChange={setInputMode}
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
      onSelectSong={(song) => setScreen({ name: 'studio', songId: song.id })}
      onOpenBasics={() => setScreen({ name: 'basics' })}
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
