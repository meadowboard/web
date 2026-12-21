import type { StatusCategory } from '../workspace/index.ts';

/** The status categories of the data model, in workflow order. */
export const STATUS_CATEGORIES: readonly StatusCategory[] = [
  'backlog',
  'todo',
  'in_progress',
  'review',
  'done',
  'cancelled',
];
