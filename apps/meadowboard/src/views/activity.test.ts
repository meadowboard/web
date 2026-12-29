import { describe, expect, it } from 'vite-plus/test';
import type { TimelineEvent } from '../connection/timeline.ts';
import { activityLines, foldRuns, lastSetters, type ActivityNames } from './activity.ts';

const names: ActivityNames = {
  actor: (id) => ({ a1: 'Jana', a2: 'Triage bot' })[id],
  status: (id) => ({ s2: 'Done' })[id],
  cycle: (id) => ({ c1: 'Sprint 9' })[id],
  release: (id) => ({ r1: '1.0' })[id],
  label: (id) => ({ l1: 'Bug', l2: 'UI' })[id],
  item: (id) => ({ i2: 'WEB-2 Hero' })[id],
  priority: (value) => `P${value}`,
  day: (value) => `day ${value}`,
  time: (value) => `time ${value}`,
  list: (values) => values.join(' and '),
};

const event = (type: string, payload: Record<string, unknown> = {}): TimelineEvent => ({
  id: 'e1',
  type,
  occurred_at: '2026-12-01T10:00:00Z',
  actor: { id: 'a1', kind: 'human' },
  payload,
});

const lines = (type: string, payload?: Record<string, unknown>) =>
  activityLines(event(type, payload), names);

describe('activityLines', () => {
  it('describes workspace field changes one by one, and app fields together', () => {
    const withFields: ActivityNames = {
      ...names,
      field: (key, value) =>
        key === 'severity' ? { name: 'Severity', value: String(value) } : undefined,
    };
    const update = event('item.updated', {
      changes: {
        custom_fields: {
          workspace: {
            severity: { from: null, to: 'High' },
            gone: { from: 'x', to: 'y' },
          },
          'com.example.files': { path: { from: null, to: '/a' } },
        },
      },
    });
    expect(activityLines(update, withFields)).toEqual([
      { key: 'fieldSet', params: { field: 'Severity', value: 'High' } },
      { key: 'fieldUnknown', params: {} },
      { key: 'customFields', params: {} },
    ]);
    const cleared = event('item.updated', {
      changes: { custom_fields: { workspace: { severity: { from: 'High', to: null } } } },
    });
    expect(activityLines(cleared, withFields)).toEqual([
      { key: 'fieldCleared', params: { field: 'Severity' } },
    ]);
  });

  it('describes each changed field of an update, skipping rank and number', () => {
    expect(
      lines('item.updated', {
        version: 3,
        changes: {
          title: { from: 'Old', to: 'New' },
          status_id: { from: 's1', to: 's2' },
          priority: { from: 0, to: 1 },
          assignee_actor_id: { from: null, to: 'a2' },
          rank: { from: 'a', to: 'b' },
          number: { from: 1, to: 2 },
          estimate: { from: 3, to: null },
          due_on: { from: null, to: '2026-12-24' },
        },
      }),
    ).toEqual([
      { key: 'renamed', params: { from: 'Old', to: 'New' } },
      { key: 'status', params: { status: 'Done' } },
      { key: 'priority', params: { priority: 'P1' } },
      { key: 'assigned', params: { name: 'Triage bot' } },
      { key: 'estimateCleared', params: {} },
      { key: 'due', params: { date: 'day 2026-12-24' } },
    ]);
  });

  it('describes a schedule being set, stopped and handed on to the next occurrence', () => {
    const rule = { frequency: 'monthly', interval: 3, anchor_on: '2026-12-31' };
    expect(lines('item.updated', { changes: { recurrence: { from: null, to: rule } } })).toEqual([
      { key: 'recurrence', params: { frequency: 'monthly', interval: 3 } },
    ]);
    expect(lines('item.updated', { changes: { recurrence: { from: rule, to: null } } })).toEqual([
      { key: 'recurrenceCleared', params: {} },
    ]);
    expect(
      lines('item.updated', {
        changes: {
          status_id: { from: 's1', to: 's2' },
          recurrence: { from: rule, to: null },
        },
      }),
    ).toEqual([
      { key: 'status', params: { status: 'Done' } },
      { key: 'recurrenceMoved', params: {} },
    ]);
  });

  it('falls back to a general line when a name is not known on this device', () => {
    expect(
      lines('item.updated', {
        changes: {
          status_id: { from: 's1', to: 'gone' },
          cycle_id: { from: null, to: 'gone' },
          release_id: { from: 'r1', to: null },
        },
      }),
    ).toEqual([
      { key: 'statusUnknown', params: {} },
      { key: 'cycleUnknown', params: {} },
      { key: 'releaseCleared', params: {} },
    ]);
  });

  it('lists added and removed labels', () => {
    expect(
      lines('item.updated', { changes: { label_ids: { added: ['l1', 'l2'], removed: ['x'] } } }),
    ).toEqual([
      { key: 'labelsAdded', params: { count: 2, labels: 'Bug and UI' } },
      { key: 'labelsRemovedUnknown', params: { count: 1 } },
    ]);
  });

  it('describes confidentiality, links, comments, attachments and proposals', () => {
    expect(
      lines('item.confidentiality_changed', {
        changes: {
          confidential: { from: false, to: true },
          embargo_until: { from: null, to: '2099-01-01T00:00:00Z' },
        },
      }),
    ).toEqual([
      { key: 'confidential', params: {} },
      { key: 'embargo', params: { date: 'time 2099-01-01T00:00:00Z' } },
    ]);
    expect(lines('item.link_added', { to_item_id: 'i2', kind: 'blocks' })).toEqual([
      { key: 'link.blocks', params: { item: 'WEB-2 Hero' } },
    ]);
    expect(lines('item.link_added', { to_item_id: 'i9', kind: 'relates' })).toEqual([
      { key: 'link.relatesUnknown', params: {} },
    ]);
    expect(lines('comment.created')).toEqual([{ key: 'commented', params: {} }]);
    expect(lines('comment.erased')).toEqual([{ key: 'commentErased', params: {} }]);
    expect(lines('attachment.added', { attachment: { name: 'spec.pdf' } })).toEqual([
      { key: 'attached', params: { name: 'spec.pdf' } },
    ]);
    expect(lines('proposal.approved')).toEqual([{ key: 'proposalApproved', params: {} }]);
    expect(lines('item.access_granted', { actor_id: 'a2' })).toEqual([
      { key: 'accessGranted', params: { name: 'Triage bot' } },
    ]);
  });

  it('skips events it does not know', () => {
    expect(lines('item.something_new', { changes: {} })).toEqual([]);
    expect(lines('item.link_added', { to_item_id: 'i2', kind: 'odd' })).toEqual([]);
  });
});

describe('foldRuns', () => {
  const line = (key: string, by: string, at: string, change = true) => ({ key, by, at, change });

  it.each([
    {
      name: 'folds changes by one actor within ten minutes of each other',
      lines: [
        line('a', 'bot|', '2026-12-01T10:20:00Z'),
        line('b', 'bot|', '2026-12-01T10:12:00Z'),
        line('c', 'bot|', '2026-12-01T10:03:00Z'),
      ],
      folded: [['a', 'b', 'c']],
    },
    {
      name: 'starts a new run after a gap of more than ten minutes',
      lines: [line('a', 'bot|', '2026-12-01T10:30:00Z'), line('b', 'bot|', '2026-12-01T10:19:00Z')],
      folded: [['a'], ['b']],
    },
    {
      name: 'keeps another actor, or the same agent for another person, apart',
      lines: [
        line('a', 'bot|jana', '2026-12-01T10:03:00Z'),
        line('b', 'bot|petr', '2026-12-01T10:02:00Z'),
        line('c', 'jana|', '2026-12-01T10:01:00Z'),
      ],
      folded: [['a'], ['b'], ['c']],
    },
    {
      name: 'never folds comments, links or other events that are not field changes',
      lines: [
        line('a', 'bot|', '2026-12-01T10:03:00Z', false),
        line('b', 'bot|', '2026-12-01T10:02:00Z'),
        line('c', 'bot|', '2026-12-01T10:01:00Z', false),
      ],
      folded: [['a'], ['b'], ['c']],
    },
  ])('$name', ({ lines, folded }) => {
    const entries = foldRuns(lines);
    expect(entries.map((e) => e.lines.map((l) => l.key))).toEqual(folded);
    // Each entry reads as its newest line.
    expect(entries.map((e) => e.key)).toEqual(folded.map((run) => run[0]));
  });
});

describe('lastSetters', () => {
  const event = (id: string, type: string, changes: Record<string, unknown> = {}) =>
    ({
      id,
      type,
      occurred_at: '2026-12-01T10:00:00Z',
      actor: { id: 'a1', kind: 'human' },
      payload: { changes },
    }) as TimelineEvent;

  it('takes the newest change to each property, and the creation for the rest', () => {
    const setters = lastSetters([
      event('e3', 'item.updated', { status_id: { to: 's2' }, label_ids: { added: ['l1'] } }),
      event('e2', 'comment.created'),
      event('e1', 'item.updated', { status_id: { to: 's1' }, priority: { to: 2 } }),
      event('e0', 'item.created'),
    ]);
    expect(Object.fromEntries(Object.entries(setters).map(([k, v]) => [k, v!.id]))).toEqual({
      status: 'e3',
      labels: 'e3',
      priority: 'e1',
      assignee: 'e0',
      cycle: 'e0',
      release: 'e0',
    });
  });

  it('leaves out properties the loaded events do not cover', () => {
    expect(lastSetters([event('e1', 'item.updated', { title: { to: 'New' } })])).toEqual({});
  });
});
