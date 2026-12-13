import React from 'react';
import type { OptionColor } from '@/types/quiz';

interface ShapeIconProps {
  color: OptionColor;
  className?: string;
}

export function ShapeIcon({ color, className = 'w-6 h-6' }: ShapeIconProps) {
  switch (color) {
    case 'red':
      // Triangle
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 3L22 20H2L12 3Z" />
        </svg>
      );
    case 'blue':
      // Diamond
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2L22 12L12 22L2 12L12 2Z" />
        </svg>
      );
    case 'yellow':
      // Circle
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
        </svg>
      );
    case 'green':
      // Square
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
        </svg>
      );
  }
}
