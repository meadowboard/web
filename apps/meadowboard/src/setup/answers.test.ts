import { describe, expect, it } from 'vite-plus/test';
import type { PlaybookQuestion } from '../connection/playbooks.ts';
import {
  addEntries,
  answersFromSource,
  checkAnswer,
  checkAnswers,
  initialAnswers,
  pointedQuestion,
  toRequest,
} from './answers.ts';

const KEY: PlaybookQuestion = {
  id: 'project_key',
  type: 'text',
  label: 'Project key',
  required: true,
  pattern: '^[A-Z][A-Z0-9]{1,9}$',
};
const AREAS: PlaybookQuestion = { id: 'areas', type: 'text_list', label: 'Areas', required: false };
const SLA: PlaybookQuestion = {
  id: 'sla',
  type: 'boolean',
  label: 'Track response times?',
  required: true,
  default: false,
};
const SIZE: PlaybookQuestion = {
  id: 'size',
  type: 'choice',
  label: 'Team size',
  required: true,
  options: [
    { id: 'small', label: 'Small' },
    { id: 'large', label: 'Large' },
  ],
};
const QUESTIONS = [KEY, AREAS, SLA, SIZE];

describe('initialAnswers', () => {
  it('fills in defaults and leaves the rest empty', () => {
    expect(initialAnswers(QUESTIONS)).toEqual({
      project_key: '',
      areas: [],
      sla: false,
      size: null,
    });
    expect(initialAnswers([{ ...SIZE, default: 'nope' }])).toEqual({ size: null });
  });
});

describe('answersFromSource', () => {
  it('fills in recorded answers, keeps defaults for the rest and drops ones that no longer fit', () => {
    expect(
      answersFromSource(QUESTIONS, {
        project_key: 'HELP',
        areas: ['Billing', 3],
        size: 'gone',
        removed: 'x',
      }),
    ).toEqual({ project_key: 'HELP', areas: ['Billing'], sla: false, size: null });
  });
});

describe('checkAnswer', () => {
  it.each([
    [KEY, '', 'setup.error.required'],
    [KEY, '  ', 'setup.error.required'],
    [KEY, 'web', 'setup.error.pattern'],
    [KEY, ' WEB ', undefined],
    [{ ...KEY, pattern: undefined }, 'x'.repeat(101), 'setup.error.tooLong'],
    [{ ...KEY, required: false }, '', undefined],
    [{ ...KEY, pattern: '(' }, 'anything', undefined],
    [AREAS, [], undefined],
    [{ ...AREAS, required: true }, [], 'setup.error.required'],
    [AREAS, Array.from({ length: 21 }, (_, i) => `a${i}`), 'setup.error.tooMany'],
    [SLA, null, undefined],
    [{ ...SLA, default: undefined }, null, 'setup.error.required'],
    [SIZE, null, 'setup.error.required'],
    [SIZE, 'small', undefined],
  ] as const)('%# %s', (question, value, key) => {
    expect(checkAnswer(question as PlaybookQuestion, value as never)?.key).toBe(key);
  });

  it('checks every question at once', () => {
    expect(Object.keys(checkAnswers(QUESTIONS, initialAnswers(QUESTIONS)))).toEqual([
      'project_key',
      'size',
    ]);
  });
});

describe('toRequest', () => {
  it('trims text and leaves empty answers to their defaults', () => {
    expect(
      toRequest(QUESTIONS, { project_key: ' WEB ', areas: [], sla: true, size: 'small' }),
    ).toEqual({ project_key: 'WEB', sla: true, size: 'small' });
    expect(
      toRequest(QUESTIONS, { project_key: '', areas: ['Web'], sla: null, size: null }),
    ).toEqual({ areas: ['Web'] });
  });
});

describe('pointedQuestion', () => {
  it('reads the question from a JSON pointer', () => {
    expect(pointedQuestion('/answers/project_key')).toBe('project_key');
    expect(pointedQuestion('/answers/areas/3')).toBe('areas');
    expect(pointedQuestion('something else')).toBeUndefined();
    expect(pointedQuestion(undefined)).toBeUndefined();
  });
});

describe('addEntries', () => {
  it('adds a trimmed entry', () => {
    expect(addEntries(['Web'], '  Mobile ')).toEqual({
      ok: true,
      list: ['Web', 'Mobile'],
      added: ['Mobile'],
    });
  });

  it('splits pasted text on commas and line breaks', () => {
    expect(addEntries([], 'Web, Mobile\nAPI,,')).toMatchObject({
      ok: true,
      list: ['Web', 'Mobile', 'API'],
    });
  });

  it.each([
    [[], '  ', 'setup.error.entryEmpty'],
    [['Web'], 'web', 'setup.error.entryRepeated'],
    [[], 'Web, WEB', 'setup.error.entryRepeated'],
    [[], 'x'.repeat(51), 'setup.error.entryTooLong'],
    [Array.from({ length: 19 }, (_, i) => `a${i}`), 'b, c', 'setup.error.tooMany'],
  ])('refuses %j + %j', (list, text, key) => {
    const result = addEntries(list, text);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.key).toBe(key);
  });
});
