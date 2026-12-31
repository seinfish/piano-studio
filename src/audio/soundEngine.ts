import { pitchToFreq } from './noteUtils';

interface HeldVoice {
  stop: () => void;
}

/**
 * Warm, felt-piano Web Audio synthesizer + mellow chord backing engine.
 * Designed to sound genuinely musical and gentle on iPad speakers without
 * external sample downloads.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private heldVoices = new Map<string, HeldVoice>();

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.8;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureContext();
  }

  /**
   * Plays a warm felt-piano note for a fixed duration.
   */
  playPianoNote(
    pitch: string,
    durationSec = 0.75,
    velocity = 0.75,
    startTimeOffsetSec = 0
  ): void {
    const ctx = this.ensureContext();
    const out = this.masterGain!;
    const now = ctx.currentTime + Math.max(0, startTimeOffsetSec);
    const freq = pitchToFreq(pitch);

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(4800, freq * 6.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(550, freq * 2.1), now + durationSec + 0.35);
    filter.Q.value = 0.7;

    // Fundamental + warm 2nd & 3rd harmonics
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.24;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.value = 0.08;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    osc3.connect(osc3Gain);
    osc3Gain.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(out);

    const peak = Math.max(0.05, Math.min(0.45, velocity * 0.38));
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peak, now + 0.012);
    voiceGain.gain.exponentialRampToValueAtTime(peak * 0.45, now + Math.min(0.28, durationSec * 0.6));
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.35);

    const stopAt = now + durationSec + 0.4;
    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
  }

  /**
   * Starts a sustained piano key for interactive multi-touch Tablet Keys.
   */
  startHeldNote(pitch: string, velocity = 0.78): void {
    this.stopHeldNote(pitch);
    const ctx = this.ensureContext();
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const freq = pitchToFreq(pitch);

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(4600, freq * 6), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(500, freq * 1.9), now + 1.8);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.22;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(out);

    const peak = Math.max(0.05, Math.min(0.42, velocity * 0.36));
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peak, now + 0.01);
    voiceGain.gain.exponentialRampToValueAtTime(peak * 0.32, now + 1.2);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);

    osc1.start(now);
    osc2.start(now);

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      voiceGain.gain.cancelScheduledValues(t);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc1.stop(t + 0.18);
      osc2.stop(t + 0.18);
    };

    this.heldVoices.set(pitch, { stop });
  }

  stopHeldNote(pitch: string): void {
    const existing = this.heldVoices.get(pitch);
    if (existing) {
      existing.stop();
      this.heldVoices.delete(pitch);
    }
  }

  /**
   * Plays a warm, mellow chord accompaniment underneath the melody.
   */
  playChord(notes: string[], durationSec = 1.6, volume = 0.16): void {
    const ctx = this.ensureContext();
    const out = this.masterGain!;
    const now = ctx.currentTime;

    const chordGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);

    chordGain.connect(filter);
    filter.connect(out);

    const perNote = volume / Math.max(1, notes.length);
    chordGain.gain.setValueAtTime(0.0001, now);
    chordGain.gain.linearRampToValueAtTime(perNote * notes.length, now + 0.045);
    chordGain.gain.exponentialRampToValueAtTime(perNote * notes.length * 0.65, now + durationSec * 0.7);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.3);

    notes.forEach((p, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(pitchToFreq(p), now);
      osc.connect(chordGain);
      osc.start(now + idx * 0.012); // Subtle human roll
      osc.stop(now + durationSec + 0.35);
    });
  }

  /**
   * Soft wooden marimba pulse for count-in & gentle Play Along beat.
   */
  playPulse(accent = false): void {
    const ctx = this.ensureContext();
    const out = this.masterGain!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 760 : 540, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 420 : 320, now + 0.045);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(accent ? 0.14 : 0.08, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /**
   * Warm musical chord bloom when a phrase is completed.
   */
  playCompletionBloom(notes: string[] = ['C4', 'E4', 'G4', 'C5']): void {
    notes.forEach((p, idx) => {
      this.playPianoNote(p, 1.1, 0.55, idx * 0.075);
    });
  }

  /**
   * Gentle two-tone directional cue when a neighbor key is played.
   * Rising two notes = try higher (right); falling two notes = try lower (left).
   */
  playDirectionHint(direction: 'up' | 'down'): void {
    const ctx = this.ensureContext();
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const freqs = direction === 'up' ? [440, 554.37] : [554.37, 440];

    freqs.forEach((freq, idx) => {
      const start = now + idx * 0.095;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }
}

export const soundEngine = new SoundEngine();
