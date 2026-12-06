import type { Answers, PlaybookQuestion } from '../connection/playbooks.ts';

/** Limits from the playbook spec. */
export const TEXT_MAX = 100;
export const LIST_MAX_ENTRIES = 20;
export const ENTRY_MAX = 50;

/** A message key and its values, for a question whose answer doesn't fit. */
export interface AnswerError {
  key: string;
  values?: Record<string, string | number>;
}

/** What the form holds for each question, defaults filled in. */
export type FormAnswers = Record<string, string | string[] | boolean | null>;

export function initialAnswers(questions: readonly PlaybookQuestion[]): FormAnswers {
  const answers: FormAnswers = {};
  for (const q of questions) {
    const d = q.default;
    switch (q.type) {
      case 'text':
        answers[q.id] = typeof d === 'string' ? d : '';
        break;
      case 'text_list':
        answers[q.id] = Array.isArray(d) ? d.filter((x): x is string => typeof x === 'string') : [];
        break;
      case 'boolean':
        answers[q.id] = typeof d === 'boolean' ? d : null;
        break;
      case 'choice':
        answers[q.id] = typeof d === 'string' && q.options?.some((o) => o.id === d) ? d : null;
        break;
    }
  }
  return answers;
}

/**
 * The form for answers a change set's source recorded: each recorded answer takes the place of
 * the question's default, so answers that no longer fit a question are dropped the same way.
 */
export function answersFromSource(
  questions: readonly PlaybookQuestion[],
  recorded: Record<string, unknown>,
): FormAnswers {
  return initialAnswers(
    questions.map((q) => (Object.hasOwn(recorded, q.id) ? { ...q, default: recorded[q.id] } : q)),
  );
}

function compile(pattern: string): RegExp | undefined {
  try {
    // The server anchors nothing for us: playbooks write ^…$ themselves.
    return new RegExp(pattern, 'u');
  } catch {
    return undefined;
  }
}

/** Why an answer doesn't fit its question, or undefined when it does. */
export function checkAnswer(
  q: PlaybookQuestion,
  value: FormAnswers[string],
): AnswerError | undefined {
  const missing = { key: 'setup.error.required' };
  switch (q.type) {
    case 'text': {
      const text = typeof value === 'string' ? value.trim() : '';
      if (!text) return q.required && q.default === undefined ? missing : undefined;
      if (text.length > TEXT_MAX) return { key: 'setup.error.tooLong', values: { max: TEXT_MAX } };
      const pattern = q.pattern ? compile(q.pattern) : undefined;
      if (pattern && !pattern.test(text)) return { key: 'setup.error.pattern' };
      return undefined;
    }
    case 'text_list': {
      const list = Array.isArray(value) ? value : [];
      if (list.length === 0) return q.required && q.default === undefined ? missing : undefined;
      if (list.length > LIST_MAX_ENTRIES)
        return { key: 'setup.error.tooMany', values: { max: LIST_MAX_ENTRIES } };
      return undefined;
    }
    case 'boolean':
    case 'choice':
      return value === null || value === undefined
        ? q.required && q.default === undefined
          ? missing
          : undefined
        : undefined;
  }
}

export function checkAnswers(
  questions: readonly PlaybookQuestion[],
  answers: FormAnswers,
): Record<string, AnswerError> {
  const errors: Record<string, AnswerError> = {};
  for (const q of questions) {
    const error = checkAnswer(q, answers[q.id] ?? null);
    if (error) errors[q.id] = error;
  }
  return errors;
}

/** The answers as renderPlaybook takes them: text trimmed, and empty answers left to defaults. */
export function toRequest(questions: readonly PlaybookQuestion[], answers: FormAnswers): Answers {
  const request: Answers = {};
  for (const q of questions) {
    const value = answers[q.id];
    if (typeof value === 'string') {
      const text = value.trim();
      if (text) request[q.id] = text;
    } else if (Array.isArray(value)) {
      if (value.length > 0 || q.default !== undefined) request[q.id] = [...value];
    } else if (typeof value === 'boolean') {
      request[q.id] = value;
    }
  }
  return request;
}

/** The question a `playbook.answers_invalid` pointer (`/answers/<id>/…`) names. */
export function pointedQuestion(detail: string | undefined): string | undefined {
  const match = /^\/answers\/([^/]+)/.exec(detail ?? '');
  return match
    ? decodeURIComponent(match[1]!.replaceAll('~1', '/').replaceAll('~0', '~'))
    : undefined;
}

export type AddResult =
  | { ok: true; list: string[]; added: string[] }
  | { ok: false; error: AnswerError };

/**
 * Adds one entry, or several when the text holds commas or line breaks (a paste). Entries are
 * trimmed; empty parts are skipped. Nothing is added when any part breaks a limit.
 */
export function addEntries(list: readonly string[], text: string): AddResult {
  const parts = text
    .split(/[,\n\r]+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, error: { key: 'setup.error.entryEmpty' } };
  const seen = new Set(list.map((entry) => entry.toLocaleLowerCase()));
  const added: string[] = [];
  for (const part of parts) {
    if (part.length > ENTRY_MAX)
      return { ok: false, error: { key: 'setup.error.entryTooLong', values: { max: ENTRY_MAX } } };
    const folded = part.toLocaleLowerCase();
    if (seen.has(folded))
      return { ok: false, error: { key: 'setup.error.entryRepeated', values: { entry: part } } };
    seen.add(folded);
    added.push(part);
  }
  if (list.length + added.length > LIST_MAX_ENTRIES)
    return { ok: false, error: { key: 'setup.error.tooMany', values: { max: LIST_MAX_ENTRIES } } };
  return { ok: true, list: [...list, ...added], added };
}
