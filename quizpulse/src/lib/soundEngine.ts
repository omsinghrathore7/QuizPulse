// Kahoot-style Game Show Web Audio Sound Engine
// Supports 8 distinct synthesized events, per-user independent volume & mute,
// autoplay unlock on first gesture, and duplicate/overlap protection.

export type SoundCueType =
  | 'correct'
  | 'wrong'
  | 'new_question'
  | 'countdown'
  | 'time_up'
  | 'quiz_started'
  | 'leaderboard'
  | 'winner';

export interface SoundSettings {
  enabled: boolean;
  volume: number; // 0 to 1
}

const SOUND_SETTINGS_KEY = 'quizpulse_sound_settings';

export const SOUND_EFFECT_LABELS: Array<{
  type: SoundCueType;
  label: string;
  description: string;
}> = [
  { type: 'quiz_started', label: 'Quiz Started', description: 'Energetic game-show intro' },
  { type: 'new_question', label: 'New Question', description: 'Crisp whoosh transition' },
  { type: 'countdown', label: 'Countdown (Final 5s)', description: 'Urgent ticking beep' },
  { type: 'time_up', label: 'Time Up', description: 'Dramatic game-show buzzer' },
  { type: 'correct', label: 'Correct Answer', description: 'Exciting success chime' },
  { type: 'wrong', label: 'Wrong Answer', description: 'Short arcade buzzer' },
  { type: 'leaderboard', label: 'Leaderboard', description: 'Rising celebration chord' },
  { type: 'winner', label: 'Winner Fanfare', description: 'Victory podium fanfare' },
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private settings: SoundSettings = { enabled: true, volume: 0.75 };
  private settingsLoaded = false;
  private unlocked = false;
  private unlockBound = false;
  private recentKeys = new Map<string, number>();
  private lastPlayedByType = new Map<SoundCueType, number>();
  private activeNodes: Array<{ stop: (when?: number) => void; disconnect: () => void }> = [];

  private loadSettings(): void {
    if (this.settingsLoaded || typeof window === 'undefined') return;
    this.settingsLoaded = true;
    try {
      const raw = window.localStorage.getItem(SOUND_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SoundSettings>;
        this.settings = {
          enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
          volume:
            typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
              ? Math.min(1, Math.max(0, parsed.volume))
              : 0.75,
        };
      }
    } catch {
      // Ignore storage errors
    }
  }

  private saveSettings(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore
    }
  }

  public getSettings(): SoundSettings {
    this.loadSettings();
    return { ...this.settings };
  }

  public setEnabled(enabled: boolean): void {
    this.loadSettings();
    this.settings.enabled = enabled;
    this.saveSettings();
    if (!enabled) {
      this.stopAllActive();
    } else {
      this.unlock();
    }
    this.syncMasterGain();
  }

  public setMuted(mute: boolean): void {
    this.setEnabled(!mute);
  }

  public isMuted(): boolean {
    this.loadSettings();
    return !this.settings.enabled;
  }

  public setVolume(volume: number): void {
    this.loadSettings();
    this.settings.volume = Math.min(1, Math.max(0, volume));
    this.saveSettings();
    this.syncMasterGain();
  }

  public bindAutoUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const handler = () => {
      this.unlock();
    };
    window.addEventListener('pointerdown', handler, { passive: true });
    window.addEventListener('keydown', handler, { passive: true });
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const ctx = this.getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    this.unlocked = true;
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.settings.enabled ? this.settings.volume : 0,
        this.ctx.currentTime
      );
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.settings.enabled ? this.settings.volume : 0;
    this.masterGain.gain.setValueAtTime(target, this.ctx.currentTime);
  }

  private stopAllActive(): void {
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeNodes = [];
  }

  private shouldPlay(
    type: SoundCueType,
    dedupeKey?: string,
    cooldownMs = 180
  ): boolean {
    this.loadSettings();
    if (!this.settings.enabled || this.settings.volume <= 0) return false;

    const now = Date.now();
    if (dedupeKey) {
      const prev = this.recentKeys.get(dedupeKey);
      if (prev && now - prev < 4000) {
        return false;
      }
      this.recentKeys.set(dedupeKey, now);
      if (this.recentKeys.size > 100) {
        const firstKey = this.recentKeys.keys().next().value;
        if (firstKey) this.recentKeys.delete(firstKey);
      }
    }

    const lastTypeTs = this.lastPlayedByType.get(type);
    if (lastTypeTs && now - lastTypeTs < cooldownMs) {
      return false;
    }
    this.lastPlayedByType.set(type, now);
    return true;
  }

  private scheduleTone(params: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    startOffset: number;
    duration: number;
    gainPeak: number;
  }): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const start = now + params.startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = params.type;
    osc.frequency.setValueAtTime(params.freqStart, start);
    if (params.freqEnd && params.freqEnd !== params.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, params.freqEnd),
        start + params.duration
      );
    }

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(params.gainPeak, start + Math.min(0.02, params.duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.001, start + params.duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + params.duration + 0.02);

    this.activeNodes.push(osc);
    osc.onended = () => {
      this.activeNodes = this.activeNodes.filter((n) => n !== osc);
    };
  }

  public playCue(type: SoundCueType, dedupeKey?: string, forcePreview = false): void {
    if (forcePreview) {
      this.unlock();
      this.stopAllActive();
    } else if (!this.shouldPlay(type, dedupeKey)) {
      return;
    }

    if (!forcePreview && !this.unlocked) {
      this.unlock();
    }

    // Stop lingering audio before major transitions so cues never collide
    if (type !== 'countdown') {
      this.stopAllActive();
    }

    switch (type) {
      case 'correct':
        this.scheduleTone({ type: 'triangle', freqStart: 587.33, startOffset: 0, duration: 0.12, gainPeak: 0.24 });
        this.scheduleTone({ type: 'triangle', freqStart: 783.99, startOffset: 0.08, duration: 0.14, gainPeak: 0.26 });
        this.scheduleTone({ type: 'sine', freqStart: 1046.5, startOffset: 0.16, duration: 0.34, gainPeak: 0.28 });
        this.scheduleTone({ type: 'sine', freqStart: 1318.5, startOffset: 0.2, duration: 0.32, gainPeak: 0.16 });
        break;

      case 'wrong':
        this.scheduleTone({ type: 'sawtooth', freqStart: 240, freqEnd: 155, startOffset: 0, duration: 0.22, gainPeak: 0.14 });
        this.scheduleTone({ type: 'sawtooth', freqStart: 175, freqEnd: 110, startOffset: 0.16, duration: 0.28, gainPeak: 0.15 });
        break;

      case 'new_question':
        // Crisp whoosh transition + bright chime accent
        this.scheduleTone({ type: 'sine', freqStart: 220, freqEnd: 920, startOffset: 0, duration: 0.24, gainPeak: 0.18 });
        this.scheduleTone({ type: 'triangle', freqStart: 880, freqEnd: 1174.66, startOffset: 0.18, duration: 0.18, gainPeak: 0.16 });
        break;

      case 'countdown':
        // Final 5 seconds urgent tick-beep
        this.scheduleTone({ type: 'triangle', freqStart: 1680, freqEnd: 940, startOffset: 0, duration: 0.07, gainPeak: 0.2 });
        this.scheduleTone({ type: 'sine', freqStart: 1960, freqEnd: 1200, startOffset: 0.18, duration: 0.06, gainPeak: 0.15 });
        break;

      case 'time_up':
        // Dramatic double-tone game-show buzzer
        this.scheduleTone({ type: 'sawtooth', freqStart: 311.13, freqEnd: 196, startOffset: 0, duration: 0.24, gainPeak: 0.16 });
        this.scheduleTone({ type: 'square', freqStart: 196, freqEnd: 130.81, startOffset: 0.2, duration: 0.42, gainPeak: 0.14 });
        break;

      case 'quiz_started':
        // Energetic game-show intro
        this.scheduleTone({ type: 'triangle', freqStart: 392.0, startOffset: 0, duration: 0.14, gainPeak: 0.2 });
        this.scheduleTone({ type: 'triangle', freqStart: 523.25, startOffset: 0.11, duration: 0.14, gainPeak: 0.22 });
        this.scheduleTone({ type: 'triangle', freqStart: 659.25, startOffset: 0.22, duration: 0.14, gainPeak: 0.24 });
        this.scheduleTone({ type: 'triangle', freqStart: 783.99, startOffset: 0.34, duration: 0.42, gainPeak: 0.28 });
        this.scheduleTone({ type: 'sine', freqStart: 523.25, startOffset: 0.34, duration: 0.42, gainPeak: 0.16 });
        break;

      case 'leaderboard':
        // Rising celebration chord
        this.scheduleTone({ type: 'triangle', freqStart: 440, startOffset: 0, duration: 0.14, gainPeak: 0.18 });
        this.scheduleTone({ type: 'triangle', freqStart: 554.37, startOffset: 0.1, duration: 0.14, gainPeak: 0.2 });
        this.scheduleTone({ type: 'triangle', freqStart: 659.25, startOffset: 0.2, duration: 0.18, gainPeak: 0.22 });
        this.scheduleTone({ type: 'sine', freqStart: 880, startOffset: 0.3, duration: 0.42, gainPeak: 0.24 });
        break;

      case 'winner':
        // Exciting victory fanfare
        this.scheduleTone({ type: 'triangle', freqStart: 523.25, startOffset: 0.0, duration: 0.16, gainPeak: 0.22 });
        this.scheduleTone({ type: 'triangle', freqStart: 659.25, startOffset: 0.14, duration: 0.16, gainPeak: 0.22 });
        this.scheduleTone({ type: 'triangle', freqStart: 783.99, startOffset: 0.28, duration: 0.16, gainPeak: 0.24 });
        this.scheduleTone({ type: 'triangle', freqStart: 1046.5, startOffset: 0.44, duration: 0.65, gainPeak: 0.28 });
        this.scheduleTone({ type: 'sine', freqStart: 659.25, startOffset: 0.44, duration: 0.65, gainPeak: 0.18 });
        this.scheduleTone({ type: 'sine', freqStart: 783.99, startOffset: 0.44, duration: 0.65, gainPeak: 0.18 });
        break;
    }
  }

  public playTikTick(secondsLeft: number, questionIndex = 0): void {
    if (secondsLeft <= 0) return;
    if (secondsLeft <= 5) {
      this.playCue('countdown', `tick:${questionIndex}:${secondsLeft}`);
      return;
    }
    if (!this.shouldPlay('countdown', `tick:${questionIndex}:${secondsLeft}`, 500)) {
      return;
    }
    this.scheduleTone({
      type: 'triangle',
      freqStart: secondsLeft % 2 === 0 ? 1420 : 1180,
      freqEnd: 520,
      startOffset: 0,
      duration: 0.048,
      gainPeak: 0.12,
    });
  }

  public playCorrectChime(key?: string): void {
    this.playCue('correct', key);
  }

  public playWrongBuzzer(key?: string): void {
    this.playCue('wrong', key);
  }
}

export const soundEngine = new SoundEngine();
