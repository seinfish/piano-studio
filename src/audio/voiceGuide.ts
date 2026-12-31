import type { Language } from '../songs/types';

type SpeakingListener = (speaking: boolean, activeId: string | null) => void;

class VoiceGuide {
  private speaking = false;
  private activeId: string | null = null;
  private listeners = new Set<SpeakingListener>();

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  subscribe(listener: SpeakingListener): () => void {
    this.listeners.add(listener);
    listener(this.speaking, this.activeId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn(this.speaking, this.activeId));
  }

  private pickVoice(lang: Language): SpeechSynthesisVoice | null {
    if (!this.isSupported()) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const targetPrefix = lang === 'sv' ? 'sv' : 'en';
    const matching = voices.filter((v) =>
      v.lang.toLowerCase().startsWith(targetPrefix)
    );
    if (!matching.length) return null;

    // Prefer enhanced/natural Apple or Google voices when available
    const preferred = matching.find((v) =>
      /samantha|alva|klara|oskar|karen|moira|daniel|google|natural/i.test(v.name)
    );
    return preferred ?? matching[0];
  }

  stop(): void {
    if (!this.isSupported()) return;
    window.speechSynthesis.cancel();
    if (this.speaking || this.activeId !== null) {
      this.speaking = false;
      this.activeId = null;
      this.emit();
    }
  }

  speak(
    text: string,
    lang: Language,
    options?: {
      id?: string;
      onStart?: () => void;
      onEnd?: () => void;
    }
  ): void {
    if (!this.isSupported() || !text.trim()) return;

    const requestedId = options?.id ?? text;
    // Tapping the same speaker button while speaking stops it cleanly
    if (this.speaking && this.activeId === requestedId) {
      this.stop();
      options?.onEnd?.();
      return;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'sv' ? 'sv-SE' : 'en-US';
    utterance.rate = 0.94;
    utterance.pitch = 1.02;

    const voice = this.pickVoice(lang);
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => {
      this.speaking = true;
      this.activeId = requestedId;
      this.emit();
      options?.onStart?.();
    };

    const finish = () => {
      if (this.activeId === requestedId) {
        this.speaking = false;
        this.activeId = null;
        this.emit();
      }
      options?.onEnd?.();
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
  }
}

export const voiceGuide = new VoiceGuide();
