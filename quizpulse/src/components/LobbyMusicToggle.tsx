'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

export function LobbyMusicToggle() {
  const [playing, setPlaying] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (ctxRef.current) {
        void ctxRef.current.close();
      }
    };
  }, []);

  function toggleMusic() {
    if (playing) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      if (ctxRef.current) {
        void ctxRef.current.close();
        ctxRef.current = null;
      }
      setPlaying(false);
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    ctxRef.current = ctx;

    // Upbeat synth bass/pluck loop inspired by game-show lobbies
    const melody = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 349.23];
    let step = 0;

    const playBeat = () => {
      if (!ctxRef.current) return;
      const now = ctxRef.current.currentTime;
      const osc = ctxRef.current.createOscillator();
      const gain = ctxRef.current.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(melody[step % melody.length], now);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctxRef.current.destination);
      osc.start(now);
      osc.stop(now + 0.25);
      step += 1;
    };

    playBeat();
    intervalRef.current = setInterval(playBeat, 320);
    setPlaying(true);
  }

  return (
    <button
      onClick={toggleMusic}
      className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3.5 py-2 text-sm font-bold text-white backdrop-blur transition hover:bg-white/25"
      title={playing ? 'Mute lobby music' : 'Play lobby music'}
    >
      {playing ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      <span>{playing ? 'Music On' : 'Lobby Music'}</span>
    </button>
  );
}
