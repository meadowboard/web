import { describe as group, expect, it } from 'vite-plus/test';
import type { Automation, Field } from '../connection/config.ts';
import { catalogues } from '../i18n/catalog.ts';
import { createI18n } from '../i18n/index.ts';
import { describeAction, describeAutomation, failedActionName } from './automation-words.ts';
import { describeFilter } from './filter-words.ts';
import { plainText, rich, richList, type Part } from './parts.ts';
import type { WordsContext } from './words-context.ts';

const i18n = createI18n({ locale: 'en', messages: catalogues.en! });
const SEVERITY: Field = {
  id: 'f1',
  project_id: null,
  key: 'severity',
  name: 'Severity',
  type: 'select',
  options: [
    { id: 'o-high', name: 'High', color: 'red' },
    { id: 'o-low', name: 'Low', color: 'gray' },
  ],
  position: 0,
  archived_at: null,
  version: 1,
} as Field;
const OWNER: Field = {
  ...SEVERITY,
  id: 'f2',
  key: 'owner',
  name: 'Owner',
  type: 'actor',
  options: [],
};
const BILLABLE: Field = {
  ...SEVERITY,
  id: 'f3',
  key: 'billable',
  name: 'Billable',
  type: 'checkbox',
  options: [],
};
const FIELDS = new Map([SEVERITY, OWNER, BILLABLE].map((f) => [f.key, f]));

const ctx: WordsContext = {
  t: (key, values) => i18n.t(key, values),
  list: (items, options) => i18n.list(items, options),
  date: (value) => `date(${value})`,
  status: (id) =>
    ({ s1: { name: 'Waiting on us', category: 'todo' }, s2: { name: 'Done', category: 'done' } })[
      id
    ],
  label: (id) => ({ l1: { name: 'Billing' }, l2: { name: 'Bug' } })[id],
  cycle: (id) => (id === 'c1' ? { name: 'Week 49' } : undefined),
  release: (id) => (id === 'r1' ? { name: '1.0' } : undefined),
  project: () => undefined,
  actor: (id) => ({ ada: 'Ada', bot: 'Triage agent' })[id],
  field: (key) => FIELDS.get(key),
};

function automation(over: Partial<Automation> = {}): Automation {
  return {
    id: 'a1',
    project_id: 'p1',
    name: 'Reopen on reply',
    enabled: true,
    trigger: { event: 'comment.created' },
    actions: [{ name: 'setStatus', version: 1, args: { item_id: '@item', status_id: 's1' } }],
    run_as_actor_id: 'ada',
    disabled_reason: null,
    last_failure: null,
    version: 1,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...over,
  };
}
const sentence = (over: Partial<Automation>) =>
  plainText(describeAutomation(automation(over), ctx).sentence);
const action = (name: string, args: Record<string, unknown>) =>
  describeAction({ name, version: 1, args: { item_id: '@item', ...args } }, ctx).map(plainText);

group('rich', () => {
  it('keeps chips where the message puts them', () => {
    const chip: Part = { kind: 'chip', chip: 'label', text: 'Billing' };
    const parts = rich((v) => i18n.t('automations.action.addLabel', v), { label: [chip] });
    expect(parts).toEqual([{ kind: 'text', text: 'add label ' }, chip]);
  });

  it('joins sentences as a list', () => {
    const parts = richList(
      (items) => i18n.list(items),
      [
        [{ kind: 'text', text: 'a' }],
        [{ kind: 'chip', chip: 'value', text: 'b' }],
        [{ kind: 'text', text: 'c' }],
      ],
    );
    expect(plainText(parts)).toBe('a, b, and c');
    expect(parts.filter((p) => p.kind === 'chip')).toHaveLength(1);
  });
});

group('describeAutomation', () => {
  it('says every trigger', () => {
    expect(sentence({ trigger: { event: 'comment.created' } })).toBe(
      'When a comment is added: set status to Waiting on us.',
    );
    expect(sentence({ trigger: { event: 'item.created' } })).toBe(
      'When an item is created: set status to Waiting on us.',
    );
    expect(sentence({ trigger: { event: 'item.updated' } })).toBe(
      'When an item changes: set status to Waiting on us.',
    );
    expect(sentence({ trigger: { event: 'item.updated', changed: 'due_on' } })).toBe(
      'When an item’s due date changes: set status to Waiting on us.',
    );
    expect(sentence({ trigger: { event: 'item.updated', changed: 'field:severity' } })).toBe(
      'When an item’s Severity changes: set status to Waiting on us.',
    );
    expect(sentence({ trigger: { event: 'item.updated', changed: 'field:gone' } })).toBe(
      'When an item’s an unknown field changes: set status to Waiting on us.',
    );
  });

  it('adds the filter and joins the actions', () => {
    expect(
      sentence({
        trigger: {
          event: 'comment.created',
          filter: {
            all: [
              { field: 'status', op: 'in', value: ['s2'] },
              { field: 'assignee', op: 'not_in', value: ['@me'] },
            ],
          },
        },
        actions: [
          { name: 'setStatus', version: 1, args: { item_id: '@item', status_id: 's1' } },
          { name: 'assign', version: 1, args: { item_id: '@item', assignee_actor_id: '@actor' } },
        ],
      }),
    ).toBe(
      'When a comment is added, if status is Done and assignee is not the person who triggered it: set status to Waiting on us and assign to the person who triggered it.',
    );
  });

  it('calls a filter it cannot say a custom condition', () => {
    const described = describeAutomation(
      automation({
        trigger: {
          event: 'item.created',
          filter: { any: [{ field: 'status', op: 'in', value: ['s1'] }] },
        },
      }),
      ctx,
    );
    expect(plainText(described.sentence)).toBe(
      'When an item is created, if a custom condition: set status to Waiting on us.',
    );
    expect(described.customFilter).toBe(true);
  });

  it('shows the status as a chip with its category', () => {
    const chips = describeAutomation(automation(), ctx).sentence.filter((p) => p.kind === 'chip');
    expect(chips).toEqual([
      { kind: 'chip', chip: 'status', text: 'Waiting on us', category: 'todo', color: undefined },
    ]);
  });
});

group('describeAction', () => {
  it('says every action and placeholder', () => {
    expect(action('assign', { assignee_actor_id: 'ada' })).toEqual(['assign to Ada']);
    expect(action('assign', { assignee_actor_id: '@actor' })).toEqual([
      'assign to the person who triggered it',
    ]);
    expect(action('assign', { assignee_actor_id: null })).toEqual(['remove the assignee']);
    expect(action('addLabel', { label_id: 'l1' })).toEqual(['add label Billing']);
    expect(action('removeLabel', { label_id: 'gone' })).toEqual(['remove label unknown']);
    expect(
      action('setCustomFieldValue', { app: 'workspace', key: 'severity', value: 'O-HIGH' }),
    ).toEqual(['set Severity to High']);
    expect(
      action('setCustomFieldValue', { app: 'workspace', key: 'owner', value: '@actor' }),
    ).toEqual(['set Owner to the person who triggered it']);
    expect(
      action('setCustomFieldValue', { app: 'workspace', key: 'billable', value: true }),
    ).toEqual(['set Billable to ticked']);
    expect(
      action('setCustomFieldValue', { app: 'workspace', key: 'severity', value: null }),
    ).toEqual(['clear Severity']);
    expect(
      action('updateItemFields', {
        fields: {
          priority: 1,
          cycle_id: 'c1',
          release_id: null,
          due_on: '2026-12-24',
          estimate: 3,
        },
      }),
    ).toEqual([
      'set priority to Urgent',
      'set cycle to Week 49',
      'remove the release',
      'set the due date to date(2026-12-24)',
      'set the estimate to 3',
    ]);
    expect(action('addComment', { body_md: 'Thanks!' })).toEqual(['add a comment']);
    expect(action('archiveItem', {})).toEqual(['run archiveItem']);
    expect(action('updateItemFields', { fields: {} })).toEqual(['run updateItemFields']);
  });

  it('names the action a failure happened in', () => {
    expect(failedActionName(automation(), 0, ctx)).toBe('set status');
    expect(failedActionName(automation(), 3, ctx)).toBeUndefined();
    expect(failedActionName(automation(), null, ctx)).toBeUndefined();
  });
});

group('describeFilter', () => {
  const say = (filter: unknown) => {
    const parts = describeFilter(filter, ctx);
    return parts && plainText(parts);
  };

  it('says the conditions the editor offers', () => {
    expect(say({ field: 'status_category', op: 'in', value: ['todo', 'in_progress'] })).toBe(
      'status category is To do or In progress',
    );
    expect(say({ field: 'priority', op: 'in', value: [1, 2] })).toBe('priority is Urgent or High');
    expect(say({ field: 'assignee', op: 'in', value: [null, 'bot'] })).toBe(
      'assignee is no one or Triage agent',
    );
    expect(say({ field: 'label', op: 'has_any', value: ['l1', 'l2'] })).toBe(
      'it has the label Billing or Bug',
    );
    expect(say({ field: 'label', op: 'has_all', value: ['l1', 'l2'] })).toBe(
      'it has the labels Billing and Bug',
    );
    expect(say({ field: 'cycle', op: 'in', value: ['c1'] })).toBe('cycle is Week 49');
    expect(say({ field: 'field:severity', op: 'in', value: ['o-low'] })).toBe('Severity is Low');
    expect(say({ field: 'field:billable', op: 'eq', value: false })).toBe('Billable is not ticked');
    expect(say({ field: 'field:owner', op: 'is_not_set' })).toBe('Owner is empty');
    expect(say({ all: [] })).toBeUndefined();
  });

  it('gives up on shapes it cannot say', () => {
    expect(say({ not: { field: 'status', op: 'in', value: ['s1'] } })).toBeUndefined();
    expect(say({ field: 'due_on', op: 'before', value: 'today' })).toBeUndefined();
    expect(say({ field: 'status', op: 'in', value: [] })).toBeUndefined();
    expect(
      say({ all: [{ field: 'status', op: 'in', value: ['s1'] }, { any: [] }] }),
    ).toBeUndefined();
    expect(say('nonsense')).toBeUndefined();
  });
});
