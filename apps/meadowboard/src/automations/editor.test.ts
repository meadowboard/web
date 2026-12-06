import { describe, expect, it } from 'vite-plus/test';
import type { Automation, Field } from '../connection/config.ts';
import {
  emptyAction,
  emptyCondition,
  emptyState,
  fieldsInScope,
  fromAutomation,
  missing,
  pointerTarget,
  toAutomation,
} from './editor.ts';

const field = (over: Partial<Field>): Field =>
  ({
    id: 'f',
    project_id: null,
    key: 'k',
    name: 'K',
    type: 'select',
    options: [],
    position: 0,
    archived_at: null,
    version: 1,
    ...over,
  }) as Field;
const FIELDS = [
  field({ key: 'severity', type: 'select' }),
  field({ key: 'tags', type: 'multi_select' }),
  field({ key: 'owner', type: 'actor' }),
  field({ key: 'billable', type: 'checkbox' }),
  field({ key: 'points', type: 'number' }),
];

function automation(over: Partial<Automation>): Automation {
  return {
    id: 'a1',
    project_id: 'p1',
    name: 'Rule',
    enabled: true,
    trigger: { event: 'item.created' },
    actions: [],
    run_as_actor_id: 'ada',
    disabled_reason: null,
    last_failure: null,
    version: 1,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...over,
  };
}
const roundTrip = (a: Automation) => toAutomation(fromAutomation(a), FIELDS);

describe('editor state', () => {
  it('round-trips every action and condition the editor offers', () => {
    const trigger = {
      event: 'item.updated' as const,
      changed: 'field:severity',
      filter: {
        all: [
          { field: 'status', op: 'in', value: ['s1'] },
          { field: 'status_category', op: 'in', value: ['done'] },
          { field: 'priority', op: 'in', value: [1] },
          { field: 'assignee', op: 'in', value: ['@me'] },
          { field: 'assignee', op: 'in', value: [null] },
          { field: 'label', op: 'has_any', value: ['l1'] },
          { field: 'cycle', op: 'in', value: [null] },
          { field: 'field:severity', op: 'in', value: ['o1'] },
          { field: 'field:tags', op: 'has_any', value: ['o2'] },
          { field: 'field:owner', op: 'in', value: ['@me'] },
          { field: 'field:billable', op: 'eq', value: true },
        ],
      },
    };
    const item = { item_id: '@item' };
    const actions = [
      { name: 'setStatus', version: 1, args: { ...item, status_id: 's2' } },
      { name: 'assign', version: 1, args: { ...item, assignee_actor_id: '@actor' } },
      { name: 'assign', version: 1, args: { ...item, assignee_actor_id: null } },
      { name: 'addLabel', version: 1, args: { ...item, label_id: 'l1' } },
      { name: 'removeLabel', version: 1, args: { ...item, label_id: 'l2' } },
      {
        name: 'setCustomFieldValue',
        version: 1,
        args: { ...item, app: 'workspace', key: 'billable', value: false },
      },
      {
        name: 'setCustomFieldValue',
        version: 1,
        args: { ...item, app: 'workspace', key: 'tags', value: ['o3'] },
      },
      {
        name: 'setCustomFieldValue',
        version: 1,
        args: { ...item, app: 'workspace', key: 'points', value: 5 },
      },
      {
        name: 'setCustomFieldValue',
        version: 1,
        args: { ...item, app: 'workspace', key: 'severity', value: null },
      },
      { name: 'updateItemFields', version: 1, args: { ...item, fields: { priority: 2 } } },
      { name: 'updateItemFields', version: 1, args: { ...item, fields: { cycle_id: null } } },
      { name: 'updateItemFields', version: 1, args: { ...item, fields: { release_id: 'r1' } } },
      { name: 'addComment', version: 1, args: { ...item, body_md: 'Thanks!' } },
    ];
    expect(roundTrip(automation({ trigger, actions }))).toEqual({ trigger, actions });
  });

  it('keeps a filter it cannot show, untouched, until it is replaced', () => {
    const filter = { any: [{ field: 'due_on', op: 'before', value: 'today' }] };
    const state = fromAutomation(automation({ trigger: { event: 'item.created', filter } }));
    expect(state.customFilter).toEqual(filter);
    expect(toAutomation(state, FIELDS).trigger.filter).toBe(filter);
    state.customFilter = undefined;
    expect(toAutomation(state, FIELDS).trigger).toEqual({ event: 'item.created' });
  });

  it('keeps actions it has no control for', () => {
    const odd = {
      name: 'updateItemFields',
      version: 1,
      args: { item_id: '@item', fields: { priority: 1, estimate: 3 } },
    };
    const future = { name: 'archiveItem', version: 1, args: { item_id: '@item' } };
    const state = fromAutomation(automation({ actions: [odd, future] }));
    expect(state.actions.map((a) => a.kind)).toEqual(['keep', 'keep']);
    expect(toAutomation(state, FIELDS).actions).toEqual([odd, future]);
  });

  it('drops `changed` for events other than item.updated', () => {
    const state = emptyState('p1');
    state.changed = 'status';
    state.event = 'comment.created';
    expect(toAutomation(state, FIELDS).trigger).toEqual({ event: 'comment.created' });
  });

  it('finds rows with something missing', () => {
    const state = emptyState(null);
    const condition = emptyCondition();
    const comment = emptyAction('addComment');
    const setField = emptyAction('setField');
    state.conditions = [condition];
    state.actions.push(comment, setField);
    expect(missing(state)).toEqual(new Set([condition.key, comment.key, setField.key]));
  });

  it('maps server pointers to rows', () => {
    expect(pointerTarget('/actions/1/args/status_id')).toEqual({ area: 'action', index: 1 });
    expect(pointerTarget('/trigger/filter/all/0/value')).toEqual({ area: 'condition', index: 0 });
    expect(pointerTarget('/trigger/changed')).toEqual({ area: 'trigger' });
    expect(pointerTarget('/name')).toBeUndefined();
    expect(pointerTarget(undefined)).toBeUndefined();
  });

  it('offers workspace fields and the project’s own, not archived ones', () => {
    const fields = [
      field({ key: 'a', project_id: null }),
      field({ key: 'b', project_id: 'p1' }),
      field({ key: 'c', project_id: 'p2' }),
      field({ key: 'd', archived_at: '2026-01-01T00:00:00Z' }),
    ];
    expect(fieldsInScope(fields, 'p1').map((f) => f.key)).toEqual(['a', 'b']);
    expect(fieldsInScope(fields, null).map((f) => f.key)).toEqual(['a']);
  });
});
