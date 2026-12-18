import crypto from 'crypto';
import type { OptionColor, QuizOptionDTO, QuizQuestionDTO } from '@/types/quiz';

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
 * When `targetCorrectSlot` (0..3) is specified for a single-select MCQ, places the
 * correct answer at that exact slot and randomizes distractors across the remaining slots.
 */
export function randomizeMcqOptions(
  options: QuizOptionDTO[],
  targetCorrectSlot?: number
): QuizOptionDTO[] {
  if (options.length <= 2) {
    return options.map((opt, idx) => ({
      ...opt,
      color: idx === 0 ? 'blue' : 'red',
    }));
  }

  const sliced = options.slice(0, 4);
  const correctIndices = sliced
    .map((o, idx) => (o.isCorrect ? idx : -1))
    .filter((i) => i >= 0);

  if (
    typeof targetCorrectSlot === 'number' &&
    targetCorrectSlot >= 0 &&
    targetCorrectSlot < sliced.length &&
    correctIndices.length === 1
  ) {
    const correctOpt = sliced[correctIndices[0]];
    const distractors = fisherYatesShuffle(
      sliced.filter((_, idx) => idx !== correctIndices[0])
    );
    const arranged: QuizOptionDTO[] = [];
    let dIdx = 0;
    for (let slot = 0; slot < sliced.length; slot++) {
      if (slot === targetCorrectSlot) {
        arranged.push({ ...correctOpt, color: COLOR_ORDER[slot] });
      } else {
        arranged.push({ ...distractors[dIdx++], color: COLOR_ORDER[slot] });
      }
    }
    return arranged;
  }

  const shuffled = fisherYatesShuffle(sliced);
  return shuffled.map((opt, idx) => ({
    ...opt,
    color: COLOR_ORDER[idx],
  }));
}

export function getSingleCorrectMcqSlot(
  q?: Pick<QuizQuestionDTO, 'type' | 'options'> | null
): number | undefined {
  if (!q || q.type !== 'multiple_choice' || q.options.length < 3) return undefined;
  const correctIdx = q.options.findIndex((o) => o.isCorrect);
  const correctCount = q.options.filter((o) => o.isCorrect).length;
  return correctCount === 1 && correctIdx >= 0 ? correctIdx : undefined;
}

export function getTrueFalseAnswerValue(
  q?: Pick<QuizQuestionDTO, 'type' | 'options'> | null
): boolean | undefined {
  if (!q || q.type !== 'true_false') return undefined;
  const correct = q.options.find((o) => o.isCorrect);
  if (!correct) return undefined;
  return correct.text.trim().toLowerCase() === 'true';
}

/**
 * Enforces:
 * 1) Consecutive MCQs NEVER land on the same answer slot (A/B/C/D) while still
 *    distributing slots across balanced shuffled 4-slot cycles.
 * 2) Consecutive True/False questions interleave True and False answers where possible
 *    so they alternate cleanly instead of bunching True, True, True.
 */
export function enforceQuizAnswerSequence(
  questions: QuizQuestionDTO[],
  initialContext?: {
    prevMcqSlot?: number;
    nextMcqSlot?: number;
    prevTrueFalseIsTrue?: boolean;
  }
): QuizQuestionDTO[] {
  if (!questions.length) return [];

  // Step 1: Interleave True/False question order inside batch slots to alternate True & False
  const working = questions.map((q) => ({ ...q, options: [...q.options] }));
  const tfIndices: number[] = [];
  const trueBucket: QuizQuestionDTO[] = [];
  const falseBucket: QuizQuestionDTO[] = [];

  working.forEach((q, idx) => {
    if (q.type === 'true_false') {
      tfIndices.push(idx);
      if (getTrueFalseAnswerValue(q)) {
        trueBucket.push(q);
      } else {
        falseBucket.push(q);
      }
    }
  });

  if (tfIndices.length >= 2 && trueBucket.length > 0 && falseBucket.length > 0) {
    let wantTrue =
      typeof initialContext?.prevTrueFalseIsTrue === 'boolean'
        ? !initialContext.prevTrueFalseIsTrue
        : trueBucket.length >= falseBucket.length;

    let tCursor = 0;
    let fCursor = 0;
    for (const targetIdx of tfIndices) {
      if (wantTrue && tCursor < trueBucket.length) {
        working[targetIdx] = trueBucket[tCursor++];
      } else if (!wantTrue && fCursor < falseBucket.length) {
        working[targetIdx] = falseBucket[fCursor++];
      } else if (tCursor < trueBucket.length) {
        working[targetIdx] = trueBucket[tCursor++];
      } else if (fCursor < falseBucket.length) {
        working[targetIdx] = falseBucket[fCursor++];
      }
      wantTrue = !wantTrue;
    }
  }

  // Step 2: Assign non-repeating shuffled A/B/C/D target slots for single-select MCQs
  let prevMcqSlot = initialContext?.prevMcqSlot;
  let slotBag: number[] = [];

  const drawNextNonRepeatingSlot = (
    optionCount: number,
    isLastMcqInBatch: boolean
  ): number => {
    if (slotBag.length === 0) {
      slotBag = fisherYatesShuffle(
        Array.from({ length: Math.min(4, optionCount) }, (_, i) => i)
      );
    }

    const blocked = new Set<number>();
    if (typeof prevMcqSlot === 'number') blocked.add(prevMcqSlot);
    if (isLastMcqInBatch && typeof initialContext?.nextMcqSlot === 'number') {
      blocked.add(initialContext.nextMcqSlot);
    }

    let pickPos = slotBag.findIndex((s) => !blocked.has(s));
    if (pickPos === -1) {
      slotBag = fisherYatesShuffle(
        Array.from({ length: Math.min(4, optionCount) }, (_, i) => i)
      );
      pickPos = slotBag.findIndex((s) => !blocked.has(s));
      if (pickPos === -1) {
        // If all 4 slots in bag somehow failed, avoid at least prevMcqSlot
        pickPos = slotBag.findIndex((s) => s !== prevMcqSlot);
        if (pickPos === -1) pickPos = 0;
      }
    }

    const [chosen] = slotBag.splice(pickPos, 1);
    return chosen;
  };

  let lastSingleMcqIdx = -1;
  working.forEach((q, idx) => {
    if (
      q.type === 'multiple_choice' &&
      q.options.length >= 3 &&
      q.options.filter((o) => o.isCorrect).length === 1
    ) {
      lastSingleMcqIdx = idx;
    }
  });

  return working.map((q, idx) => {
    if (q.type !== 'multiple_choice' || q.options.length < 3) {
      return q;
    }
    const correctCount = q.options.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      return { ...q, options: randomizeMcqOptions(q.options) };
    }
    const nextSlot = drawNextNonRepeatingSlot(
      q.options.length,
      idx === lastSingleMcqIdx
    );
    prevMcqSlot = nextSlot;
    return {
      ...q,
      options: randomizeMcqOptions(q.options, nextSlot),
    };
  });
}
