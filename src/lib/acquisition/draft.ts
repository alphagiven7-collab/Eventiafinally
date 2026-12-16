import { acquisitionAnswersSchema, answersForLocalDraft, type AcquisitionAnswers } from './schema';

export type AcquisitionResumeStage = 'questions' | 'confirmation' | 'ceremonies' | 'recommendation' | 'production';

export const ACQUISITION_DRAFT_LIFETIME = 24 * 60 * 60 * 1000;

export interface AcquisitionDraft {
  reference: string;
  stage: AcquisitionResumeStage;
  questionIndex: number;
  answers: Partial<AcquisitionAnswers>;
  expiresAt: number;
}

export function acquisitionDraft(
  input: Omit<AcquisitionDraft, 'expiresAt'>,
  now = Date.now(),
): AcquisitionDraft {
  return {
    ...input,
    answers: answersForLocalDraft(input.answers),
    expiresAt: now + ACQUISITION_DRAFT_LIFETIME,
  };
}

function clampIndex(value: unknown, lastIndex: number): number {
  return typeof value === 'number' && Number.isInteger(value)
    ? Math.max(0, Math.min(value, lastIndex))
    : 0;
}

export function restoreAcquisitionDraft(raw: string, questionCount: number, now = Date.now()): AcquisitionDraft | null {
  try {
    const state: unknown = JSON.parse(raw);
    if (!state || typeof state !== 'object') return null;
    const saved = state as Record<string, unknown>;
    if (typeof saved.reference !== 'string' || !/^EVT-[A-F0-9]{8}$/.test(saved.reference)) return null;
    if (saved.expiresAt !== undefined && (typeof saved.expiresAt !== 'number' || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= now)) return null;
    // Recover drafts written by the previous version while it showed the contact screen.
    const savedStage = saved.stage === 'contact' ? saved.resumeStage || 'questions' : saved.stage;
    const rawQuestionIndex = typeof saved.questionIndex === 'number' ? saved.questionIndex : 0;
    const legacyResultStage = savedStage === 'checklist' || savedStage === 'assessment';
    const stage = legacyResultStage || (savedStage === 'questions' && rawQuestionIndex === questionCount)
      ? 'confirmation'
      : savedStage;
    if (!['questions', 'confirmation', 'ceremonies', 'recommendation', 'production'].includes(String(stage))) return null;
    const parsed = acquisitionAnswersSchema.safeParse(saved.answers);
    if (!parsed.success) return null;
    return acquisitionDraft({
      reference: saved.reference,
      stage: stage as AcquisitionResumeStage,
      questionIndex: clampIndex(rawQuestionIndex, questionCount - 1),
      answers: parsed.data,
    }, now);
  } catch {
    return null;
  }
}
