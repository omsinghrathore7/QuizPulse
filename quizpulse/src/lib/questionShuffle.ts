import crypto from 'crypto';
import type { OptionColor, QuizOptionDTO } from '@/types/quiz';

const COLOR_ORDER: OptionColor[] = ['red', 'blue', 'yellow', 'green'];

/**
 * Cryptographic Fisher-Yates shuffle returning a new reordered copy.
 */
export function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shuffles MCQ answer choices uniformly and rebinds the 4 shape colors in order.
 */
export function randomizeMcqOptions(options: QuizOptionDTO[]): QuizOptionDTO[] {
  if (options.length <= 2) {
    return options.map((opt, idx) => ({
      ...opt,
      color: idx === 0 ? 'blue' : 'red',
    }));
  }

  const shuffled = fisherYatesShuffle(options.slice(0, 4));
  return shuffled.map((opt, idx) => ({
    ...opt,
    color: COLOR_ORDER[idx],
  }));
}
