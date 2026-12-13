'use client';

import React from 'react';
import { DEFAULT_CLASSROOM_BG_URL } from '@/lib/defaultMedia';
import { STAGE_THEMES, type GamePhase } from '@/types/quiz';

interface StageBackground3DProps {
  themeId?: string;
  customThemeUrl?: string;
  phase?: GamePhase;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Flat 2D Lecture Hall presentation backdrop using the default Classroom image
 * unless a custom background image or color theme is chosen.
 */
export function StageBackground3D({
  themeId = 'royal-3d',
  customThemeUrl,
  className = '',
  children,
}: StageBackground3DProps) {
  const preset =
    STAGE_THEMES.find((t) => t.id === themeId) || STAGE_THEMES[0];

  const activeBgImageUrl =
    customThemeUrl ||
    (themeId === 'royal-3d' || themeId === 'classroom-3d'
      ? DEFAULT_CLASSROOM_BG_URL
      : '');

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={
        activeBgImageUrl
          ? {
              backgroundImage: `linear-gradient(180deg, rgba(24, 12, 54, 0.56) 0%, rgba(16, 8, 40, 0.72) 100%), url(${activeBgImageUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : { backgroundImage: preset.gradient }
      }
    >
      <div className="relative z-10 flex min-h-full w-full flex-1 flex-col justify-between">
        {children}
      </div>
    </div>
  );
}
