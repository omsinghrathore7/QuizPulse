'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Play, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import {
  SOUND_EFFECT_LABELS,
  soundEngine,
  type SoundCueType,
} from '@/lib/soundEngine';

interface SoundControlsProps {
  showPreviewMenu?: boolean;
  compact?: boolean;
  tone?: 'light' | 'dark';
}

export function SoundControls({
  showPreviewMenu = false,
  compact = false,
  tone = 'light',
}: SoundControlsProps) {
  const [enabled, setEnabled] = useState(true);
  const [volume, setVolume] = useState(0.75);
  const [menuOpen, setMenuOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    soundEngine.bindAutoUnlock();
    const s = soundEngine.getSettings();
    setEnabled(s.enabled);
    setVolume(s.volume);
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  function handleToggle() {
    const next = !enabled;
    setEnabled(next);
    soundEngine.setEnabled(next);
  }

  function handleVolumeChange(val: number) {
    setVolume(val);
    soundEngine.setVolume(val);
    if (val > 0 && !enabled) {
      setEnabled(true);
      soundEngine.setEnabled(true);
    }
  }

  function handlePreview(type: SoundCueType) {
    if (!enabled) {
      setEnabled(true);
      soundEngine.setEnabled(true);
    }
    soundEngine.playCue(type, undefined, true);
  }

  const basePill =
    tone === 'dark'
      ? 'bg-white/15 text-white border-white/20 backdrop-blur'
      : 'bg-white text-slate-800 border-slate-200 shadow-sm';

  return (
    <div ref={popRef} className="relative flex items-center gap-1.5">
      <div
        className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-extrabold ${basePill}`}
      >
        <button
          type="button"
          onClick={handleToggle}
          title={enabled ? 'Turn sound off' : 'Turn sound on'}
          className="inline-flex items-center gap-1"
        >
          {enabled && volume > 0 ? (
            <Volume2 className="h-4 w-4 text-kahoot-purple" />
          ) : (
            <VolumeX className="h-4 w-4 text-red-500" />
          )}
          {!compact && <span>{enabled && volume > 0 ? 'Sound On' : 'Muted'}</span>}
        </button>

        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          aria-label="Sound volume"
          value={enabled ? volume : 0}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          className="h-1.5 w-16 cursor-pointer accent-kahoot-purple sm:w-20"
        />

        {showPreviewMenu && (
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Preview game show sound effects"
            className="rounded-md bg-slate-100 p-1 text-slate-700 hover:bg-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showPreviewMenu && menuOpen && (
        <div className="absolute right-0 top-11 z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 text-left text-slate-900 shadow-2xl">
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black uppercase tracking-wider text-kahoot-purple">
              Sound FX Settings &amp; Preview
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              {Math.round((enabled ? volume : 0) * 100)}%
            </span>
          </div>

          <div className="space-y-1.5">
            {SOUND_EFFECT_LABELS.map((fx) => (
              <div
                key={fx.type}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-2.5 py-1.5"
              >
                <div>
                  <div className="text-xs font-extrabold text-slate-800">
                    {fx.label}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {fx.description}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handlePreview(fx.type)}
                  className="inline-flex items-center gap-1 rounded-lg bg-kahoot-purple px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-kahoot-darkPurple"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Test</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
