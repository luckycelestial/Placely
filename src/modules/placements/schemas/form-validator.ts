import type { FormQuestion } from '../types';

/**
 * Validates dynamic placement form inputs against configured question definitions.
 */
export function validatePlacementFormResponses(
  questions: FormQuestion[] = [],
  responses: Record<string, unknown> = {}
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  for (const q of questions) {
    const val = responses[q.id];

    if (q.required) {
      if (val === undefined || val === null || val === '') {
        errors[q.id] = `${q.label} is required.`;
        continue;
      }
    }

    if (val !== undefined && val !== null && val !== '') {
      if (q.type === 'number' && isNaN(Number(val))) {
        errors[q.id] = `${q.label} must be a valid number.`;
      } else if (q.type === 'url') {
        try {
          new URL(String(val));
        } catch {
          errors[q.id] = `${q.label} must be a valid URL (e.g. https://...).`;
        }
      } else if (q.type === 'select' && q.options && !q.options.includes(String(val))) {
        errors[q.id] = `${q.label} must be one of: ${q.options.join(', ')}`;
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
