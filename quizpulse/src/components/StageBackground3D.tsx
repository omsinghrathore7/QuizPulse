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

  const innerJustify = className.includes('justify-center')
    ? 'justify-center'
    : 'justify-between';
  const innerItems = className.includes('items-center') ? 'items-center' : '';

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={
        activeBgImageUrl
          ? {
              backgroundImage: `linear-gradient(180deg, rgba(6, 24, 38, 0.56) 0%, rgba(9, 44, 68, 0.72) 100%), url(${activeBgImageUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : { backgroundImage: preset.gradient }
      }
    >
      <div
        className={`relative z-10 flex min-h-full w-full flex-1 flex-col ${innerJustify} ${innerItems}`}
      >
        {children}
      </div>
    </div>
  );
}
