import type { Mutation } from '@meadowboard/sync-core';
import { describe, expect, it } from 'vite-plus/test';
import { createI18n, loadMessages } from '../i18n/index.ts';
import type { Item, Project } from '../workspace/index.ts';
import { describeChange } from './describe-change.ts';

const i18n = createI18n({ locale: 'en', messages: await loadMessages('en') });
const project = { id: 'p1', key: 'WEB', name: 'Website' } as Project;
const numbered = { id: 'i1', project_id: 'p1', number: 3, title: 'Hero' } as Item;
const fresh = { id: 'i2', project_id: 'p1', number: null, title: 'Draft the notice' } as Item;
const lookups = {
  items: new Map([
    [numbered.id, numbered],
    [fresh.id, fresh],
  ]),
  projects: new Map([[project.id, project]]),
  statuses: new Map(),
  actors: new Map(),
};
const say = (name: string, args: Record<string, unknown>) =>
  describeChange(
    { client_mutation_id: 'm', name, version: 1, args, issued_at: '' } as Mutation,
    i18n,
    lookups,
  );

describe('describeChange', () => {
  it.each([
    ['createItem', { title: 'Fix the tap' }, 'New item: Fix the tap'],
    ['assign', { item_id: 'i1', assignee_actor_id: null }, 'Unassign WEB-3'],
    ['assign', { item_id: 'i1', assignee_actor_id: 'gone' }, 'Change WEB-3'],
    [
      'setStatus',
      { item_id: 'i1', status_id: 'gone' },
      'Set the status of WEB-3 to Unknown status',
    ],
    ['updateItemFields', { item_id: 'i2', fields: {} }, 'Edit Draft the notice'],
    ['addComment', { item_id: 'i1', body_md: 'Hi' }, 'Comment on WEB-3'],
    ['linkItems', { item_id: 'i1' }, 'Change WEB-3'],
    ['archiveItem', { item_id: 'unknown' }, 'Another change'],
    ['setPreferences', { preferences: { theme: 'dark' } }, 'Change your preferences'],
    ['createProject', { project_id: 'p9' }, 'Another change'],
  ])('%s %j reads "%s"', (name, args, expected) => {
    expect(say(name, args)).toBe(expected);
  });
});
