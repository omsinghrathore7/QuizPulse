import { z } from 'zod';

function isSafeMediaUrl(val: string): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  if (trimmed.startsWith('/images/') || trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return true;
  }
  return false;
}

export const optionSchema = z.object({
  id: z.string().min(1),
  text: z.string().trim().min(1, 'Option text cannot be empty').max(220),
  color: z.enum(['red', 'blue', 'yellow', 'green']),
  isCorrect: z.boolean(),
});

export const questionSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(['multiple_choice', 'true_false']),
    prompt: z.string().trim().min(2, 'Question prompt is required').max(400),
    timeLimit: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(60)]),
    pointsMultiplier: z.union([z.literal(1), z.literal(2)]),
    options: z.array(optionSchema).min(2).max(4),
    explanation: z.string().trim().max(600).optional().default(''),
    imageUrl: z
      .string()
      .trim()
      .max(750000)
      .optional()
      .default('')
      .refine(isSafeMediaUrl, 'Unsupported or unsafe image URL.'),
    documentName: z.string().trim().max(200).optional().default(''),
    documentExcerpt: z.string().trim().max(4000).optional().default(''),
    multiSelect: z.boolean().optional().default(false),
    generatedBy: z.string().trim().max(60).optional().default(''),
  })
  .refine((q) => q.options.some((o) => o.isCorrect), {
    message: 'Each question must have at least one correct option.',
  });

export const quizPayloadSchema = z.object({
  title: z.string().trim().min(2, 'Quiz title is required').max(120),
  description: z.string().trim().max(400).optional().default(''),
  category: z.string().trim().max(50).optional().default('General'),
  coverColor: z.string().trim().optional().default('#46178F'),
  themeId: z.string().trim().max(60).optional().default('royal-3d'),
  customThemeUrl: z
    .string()
    .trim()
    .max(850000)
    .optional()
    .default('')
    .refine(isSafeMediaUrl, 'Unsupported or unsafe custom theme URL.'),
  isStarred: z.boolean().optional().default(false),
  questions: z
    .array(questionSchema)
    .min(1, 'Add at least one question.')
    .max(1000, 'A quiz cannot exceed 1,000 questions.'),
});
