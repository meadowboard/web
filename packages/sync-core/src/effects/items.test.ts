import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import type { LocalRecord } from '../protocol.ts';
import { getRecord, listRecords, putRecord, type Tables } from '../tables.ts';
import { itemEffects } from './items.ts';

const base: LocalRecord = {
  id: 'i1',
  project_id: 'p1',
  number: 7,
  title: 'Draft',
  status_id: 's1',
  priority: 0,
  label_ids: ['l1'],
  assignee_actor_id: null,
  parent_item_id: null,
  rank: 'a1',
  version: 4,
};

const context = { actorId: 'me', mutation: {} } as EffectContext;

function view(): Tables {
  const tables: Tables = new Map();
  putRecord(tables, 'item', base);
  putRecord(tables, 'item', { ...base, id: 'i2', number: 8, rank: 'a5', parent_item_id: 'i1' });
  putRecord(tables, 'status', { id: 's2', project_id: 'p1', category: 'todo', position: 1 });
  putRecord(tables, 'status', { id: 's1', project_id: 'p1', category: 'backlog', position: 0 });
  putRecord(tables, 'comment', { id: 'c1', item_id: 'i1' });
  return tables;
}

function run(name: string, args: Record<string, unknown>): Tables {
  const tables = view();
  itemEffects[name]!(tables, args, context);
  return tables;
}

describe('itemEffects', () => {
  it.each([
    ['setStatus', { status_id: 's2' }, { status_id: 's2' }],
    ['assign', { assignee_actor_id: 'a1' }, { assignee_actor_id: 'a1' }],
    [
      'updateItemFields',
      { fields: { title: '  Ship it  ', priority: 2, cycle_id: null, status_id: 'ignored' } },
      { title: 'Ship it', priority: 2, cycle_id: null },
    ],
    [
      'updateItemFields',
      { fields: { release_id: 'r1', start_on: '2026-12-01', due_on: null, estimate: 3 } },
      { release_id: 'r1', start_on: '2026-12-01', due_on: null, estimate: 3 },
    ],
    ['addLabel', { label_id: 'l2' }, { label_ids: ['l1', 'l2'] }],
    ['addLabel', { label_id: 'l1' }, { label_ids: ['l1'] }],
    ['removeLabel', { label_id: 'l1' }, { label_ids: [] }],
    [
      'setConfidential',
      { confidential: true, embargo_until: null },
      { confidential: true, embargo_until: null },
    ],
  ])('%s %j changes only %j and never the version', (name, args, expected) => {
    expect(getRecord(run(name, { item_id: 'i1', ...args }), 'item', 'i1')).toEqual({
      ...base,
      ...expected,
    });
  });

  describe('recurrence', () => {
    const weekly = { frequency: 'weekly', interval: 1, anchor_on: '2026-12-07' };

    function withItem(fields: Partial<LocalRecord>): Tables {
      const tables = view();
      putRecord(tables, 'item', { ...base, ...fields });
      return tables;
    }

    it('setItemRecurrence anchors the rule on the due day, with interval 1 by default', () => {
      const tables = withItem({ due_on: '2026-12-07' });
      itemEffects.setItemRecurrence!(
        tables,
        { item_id: 'i1', recurrence: { frequency: 'weekly' } },
        context,
      );
      expect(getRecord(tables, 'item', 'i1')?.recurrence).toEqual(weekly);
    });

    it('setItemRecurrence leaves an item without a due day alone', () => {
      const tables = withItem({ due_on: null });
      itemEffects.setItemRecurrence!(
        tables,
        { item_id: 'i1', recurrence: { frequency: 'daily', interval: 2 } },
        context,
      );
      expect(getRecord(tables, 'item', 'i1')?.recurrence).toBeUndefined();
    });

    it('setItemRecurrence with null stops the schedule', () => {
      const tables = withItem({ due_on: '2026-12-07', recurrence: weekly });
      itemEffects.setItemRecurrence!(tables, { item_id: 'i1', recurrence: null }, context);
      expect(getRecord(tables, 'item', 'i1')?.recurrence).toBeNull();
    });

    it('a new due day moves the anchor, and clearing it stops the schedule', () => {
      const tables = withItem({ due_on: '2026-12-07', recurrence: weekly });
      itemEffects.updateItemFields!(
        tables,
        { item_id: 'i1', fields: { due_on: '2026-12-09' } },
        context,
      );
      expect(getRecord(tables, 'item', 'i1')?.recurrence).toEqual({
        ...weekly,
        anchor_on: '2026-12-09',
      });
      itemEffects.updateItemFields!(tables, { item_id: 'i1', fields: { due_on: null } }, context);
      expect(getRecord(tables, 'item', 'i1')?.recurrence).toBeNull();
    });
  });

  it('addLabel takes the item out of other labels of the same group', () => {
    const tables = view();
    putRecord(tables, 'label', { id: 'size', project_id: 'p1', parent_label_id: null });
    putRecord(tables, 'label', { id: 'small', project_id: 'p1', parent_label_id: 'size' });
    putRecord(tables, 'label', { id: 'large', project_id: 'p1', parent_label_id: 'size' });
    putRecord(tables, 'label', { id: 'l1', project_id: 'p1', parent_label_id: null });
    putRecord(tables, 'item', { ...base, label_ids: ['l1', 'small'] });
    itemEffects.addLabel!(tables, { item_id: 'i1', label_id: 'large' }, context);
    expect(getRecord(tables, 'item', 'i1')?.label_ids).toEqual(['l1', 'large']);
    // A label outside any group keeps the others.
    itemEffects.addLabel!(tables, { item_id: 'i1', label_id: 'l2' }, context);
    expect(getRecord(tables, 'item', 'i1')?.label_ids).toEqual(['l1', 'large', 'l2']);
  });

  it('setStatus, createItem and a move to another project set status_changed_at', () => {
    const issued = {
      actorId: 'me',
      mutation: { issued_at: '2026-12-26T00:30:00.000Z' },
    } as EffectContext;
    const tables = view();
    putRecord(tables, 'item', { ...base, status_changed_at: '2026-12-01T00:00:00Z' });
    // The status it already has: nothing changes.
    itemEffects.setStatus!(tables, { item_id: 'i1', status_id: base.status_id }, issued);
    expect(getRecord(tables, 'item', 'i1')?.status_changed_at).toBe('2026-12-01T00:00:00Z');
    itemEffects.setStatus!(tables, { item_id: 'i1', status_id: 's2' }, issued);
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({
      status_id: 's2',
      status_changed_at: '2026-12-26T00:30:00.000Z',
      version: base.version,
    });

    itemEffects.createItem!(tables, { item_id: 'n1', project_id: 'p1', title: 'New' }, issued);
    expect(getRecord(tables, 'item', 'n1')?.status_changed_at).toBe('2026-12-26T00:30:00.000Z');

    putRecord(tables, 'status', { id: 'o1', project_id: 'p2', category: 'todo', position: 0 });
    putRecord(tables, 'item', { ...base, id: 'i4', status_changed_at: '2026-12-01T00:00:00Z' });
    itemEffects.moveItem!(tables, { item_id: 'i4', project_id: 'p2' }, issued);
    expect(getRecord(tables, 'item', 'i4')?.status_changed_at).toBe('2026-12-26T00:30:00.000Z');
  });

  it('archiveItem sets archived_at to the time the mutation was issued, once', () => {
    const issued = { actorId: 'me', mutation: { issued_at: '2026-12-17T00:10:00.000Z' } };
    const tables = view();
    itemEffects.archiveItem!(tables, { item_id: 'i1' }, issued as EffectContext);
    expect(getRecord(tables, 'item', 'i1')).toEqual({
      ...base,
      archived_at: '2026-12-17T00:10:00.000Z',
    });
    putRecord(tables, 'item', { ...base, id: 'i3', archived_at: '2026-01-01T00:00:00Z' });
    itemEffects.archiveItem!(tables, { item_id: 'i3' }, issued as EffectContext);
    expect(getRecord(tables, 'item', 'i3')?.archived_at).toBe('2026-01-01T00:00:00Z');
    itemEffects.unarchiveItem!(tables, { item_id: 'i1' }, context);
    expect(getRecord(tables, 'item', 'i1')).toEqual({ ...base, archived_at: null });
  });

  it.each([
    [
      { app: 'com.example.files', key: 'folder', value: 'Specs' },
      undefined,
      { 'com.example.files': { folder: 'Specs' } },
    ],
    [
      { app: 'com.example.files', key: 'count', value: 3 },
      { 'com.example.files': { folder: 'Specs' } },
      { 'com.example.files': { folder: 'Specs', count: 3 } },
    ],
    [
      { app: 'com.example.files', key: 'folder', value: null },
      { 'com.example.files': { folder: 'Specs' }, 'org.other': { x: true } },
      { 'org.other': { x: true } },
    ],
  ])('setCustomFieldValue %j on %j gives %j', (args, before, after) => {
    const tables = view();
    putRecord(tables, 'item', { ...base, ...(before ? { custom_fields: before } : {}) });
    itemEffects.setCustomFieldValue!(tables, { item_id: 'i1', ...args }, context);
    expect(getRecord(tables, 'item', 'i1')).toEqual({ ...base, custom_fields: after });
  });

  it('moveItem places an item between its new neighbours', () => {
    const tables = view();
    putRecord(tables, 'item', { ...base, id: 'i3', number: 9, rank: 'a3' });
    itemEffects.moveItem!(tables, { item_id: 'i2', after_item_id: 'i1' }, context);
    const rank = String(getRecord(tables, 'item', 'i2')!.rank);
    expect(rank > 'a1' && rank < 'a3').toBe(true);
    itemEffects.moveItem!(tables, { item_id: 'i3', after_item_id: null }, context);
    expect(String(getRecord(tables, 'item', 'i3')!.rank) < 'a1').toBe(true);
    expect(getRecord(tables, 'item', 'i3')!.version).toBe(4);
  });

  it('moveItem to another project maps the status and clears project-bound fields', () => {
    const tables = view();
    putRecord(tables, 'status', { id: 's9', project_id: 'p2', category: 'backlog', position: 0 });
    putRecord(tables, 'item', { ...base, id: 'i9', project_id: 'p2', rank: 'm' });
    itemEffects.moveItem!(tables, { item_id: 'i1', project_id: 'p2' }, context);
    expect(getRecord(tables, 'item', 'i1')).toEqual({
      ...base,
      project_id: 'p2',
      number: null,
      status_id: 's9',
      label_ids: [],
      cycle_id: null,
      release_id: null,
      parent_item_id: null,
      rank: 'm~',
    });
    expect(getRecord(tables, 'item', 'i2')!.parent_item_id).toBeNull();
  });

  it('creates an item with defaults, the backlog status and a rank after the last item', () => {
    const tables = run('createItem', { item_id: 'i9', project_id: 'p1', title: ' New ' });
    const item = getRecord(tables, 'item', 'i9')!;
    expect(item).toMatchObject({
      title: 'New',
      number: null,
      status_id: 's1',
      priority: 0,
      label_ids: [],
      release_id: null,
      start_on: null,
      due_on: null,
      estimate: null,
      version: 1,
    });
    expect(String(item.rank) > 'a5').toBe(true);
  });

  it('deletes an item with its comments and clears the parent of its children', () => {
    const tables = run('deleteItem', { item_id: 'i1' });
    expect(getRecord(tables, 'item', 'i1')).toBeUndefined();
    expect(listRecords(tables, 'comment')).toEqual([]);
    expect(getRecord(tables, 'item', 'i2')?.parent_item_id).toBeNull();
  });

  it('adds a comment authored by the signed-in actor', () => {
    const tables = run('addComment', { comment_id: 'c2', item_id: 'i1', body_md: 'Hi' });
    expect(getRecord(tables, 'comment', 'c2')).toEqual({
      id: 'c2',
      item_id: 'i1',
      parent_comment_id: null,
      author_actor_id: 'me',
      body_md: 'Hi',
      edited_at: null,
      reactions: [],
      resolved_at: null,
      resolved_by_actor_id: null,
    });
  });

  it('adds a reply under its parent', () => {
    const tables = run('addComment', {
      comment_id: 'c2',
      item_id: 'i1',
      parent_comment_id: 'c1',
      body_md: 'Agreed',
    });
    expect(getRecord(tables, 'comment', 'c2')?.parent_comment_id).toBe('c1');
  });

  it.each(['setStatus', 'deleteItem', 'addComment'])(
    '%s does nothing for a missing item',
    (name) => {
      const tables = run(name, {
        item_id: 'gone',
        status_id: 's2',
        comment_id: 'c9',
        body_md: 'x',
      });
      expect(tables).toEqual(view());
    },
  );
});

describe('comment effects', () => {
  const issued = {
    actorId: 'me',
    mutation: { issued_at: '2026-12-02T21:00:00.000Z' },
  } as EffectContext;

  function comments(): Tables {
    const tables: Tables = new Map();
    putRecord(tables, 'comment', {
      id: 'c1',
      item_id: 'i1',
      author_actor_id: 'me',
      body_md: 'Hi',
      edited_at: null,
      created_at: '2026-12-02T20:00:00Z',
    });
    return tables;
  }

  it('editComment replaces the body and sets edited_at to the local time', () => {
    const tables = comments();
    itemEffects.editComment!(tables, { comment_id: 'c1', body_md: 'Hello' }, issued);
    expect(getRecord(tables, 'comment', 'c1')).toMatchObject({
      body_md: 'Hello',
      edited_at: '2026-12-02T21:00:00.000Z',
      created_at: '2026-12-02T20:00:00Z',
    });
  });

  it('deleteComment removes the comment and its replies', () => {
    const tables = comments();
    putRecord(tables, 'comment', { id: 'c2', item_id: 'i1', parent_comment_id: 'c1' });
    putRecord(tables, 'comment', { id: 'c3', item_id: 'i1', parent_comment_id: null });
    itemEffects.deleteComment!(tables, { comment_id: 'c1' }, issued);
    expect(listRecords(tables, 'comment').map((c) => c.id)).toEqual(['c3']);
  });

  it('addReaction and removeReaction change only the caller', () => {
    const tables = comments();
    putRecord(tables, 'comment', {
      ...getRecord(tables, 'comment', 'c1')!,
      reactions: [{ emoji: '👍', actor_ids: ['kai'] }],
    });
    itemEffects.addReaction!(tables, { comment_id: 'c1', emoji: '👍' }, issued);
    itemEffects.addReaction!(tables, { comment_id: 'c1', emoji: '👍' }, issued);
    itemEffects.addReaction!(tables, { comment_id: 'c1', emoji: '🎉' }, issued);
    expect(getRecord(tables, 'comment', 'c1')?.reactions).toEqual([
      { emoji: '👍', actor_ids: ['kai', 'me'] },
      { emoji: '🎉', actor_ids: ['me'] },
    ]);
    itemEffects.removeReaction!(tables, { comment_id: 'c1', emoji: '🎉' }, issued);
    itemEffects.removeReaction!(tables, { comment_id: 'c1', emoji: '👍' }, issued);
    expect(getRecord(tables, 'comment', 'c1')?.reactions).toEqual([
      { emoji: '👍', actor_ids: ['kai'] },
    ]);
  });

  it('resolveComment records the local time and caller once; unresolveComment clears them', () => {
    const tables = comments();
    itemEffects.resolveComment!(tables, { comment_id: 'c1' }, issued);
    expect(getRecord(tables, 'comment', 'c1')).toMatchObject({
      resolved_at: '2026-12-02T21:00:00.000Z',
      resolved_by_actor_id: 'me',
    });
    const later = { actorId: 'kai', mutation: { issued_at: '2026-12-03T08:00:00.000Z' } };
    itemEffects.resolveComment!(tables, { comment_id: 'c1' }, later as EffectContext);
    expect(getRecord(tables, 'comment', 'c1')?.resolved_by_actor_id).toBe('me');
    itemEffects.unresolveComment!(tables, { comment_id: 'c1' }, issued);
    expect(getRecord(tables, 'comment', 'c1')).toMatchObject({
      resolved_at: null,
      resolved_by_actor_id: null,
    });
  });

  it.each([
    'editComment',
    'deleteComment',
    'addReaction',
    'removeReaction',
    'resolveComment',
    'unresolveComment',
  ])('%s does nothing for a missing comment', (name) => {
    const tables = comments();
    itemEffects[name]!(tables, { comment_id: 'gone', body_md: 'x', emoji: '👍' }, issued);
    expect(tables).toEqual(comments());
  });
});

describe('item link effects', () => {
  const context = { actorId: 'me', mutation: {} } as EffectContext;
  const linkArgs = { from_item_id: 'i1', to_item_id: 'i2', kind: 'blocks' };

  it('linkItems adds the link without changing either version', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { ...base });
    putRecord(view, 'item', { ...base, id: 'i2', version: 2 });
    itemEffects.linkItems!(view, linkArgs, context);
    itemEffects.linkItems!(view, linkArgs, context);
    expect(listRecords(view, 'item_link')).toEqual([
      { id: 'i1|i2|blocks', from_item_id: 'i1', to_item_id: 'i2', kind: 'blocks' },
    ]);
    expect(getRecord(view, 'item', 'i1')?.version).toBe(4);
    expect(getRecord(view, 'item', 'i2')?.version).toBe(2);
  });

  it('linkItems ignores a link to itself and a missing from item', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { ...base });
    itemEffects.linkItems!(view, { ...linkArgs, to_item_id: 'i1' }, context);
    itemEffects.linkItems!(view, { ...linkArgs, from_item_id: 'nope' }, context);
    expect(listRecords(view, 'item_link')).toEqual([]);
  });

  it('unlinkItems removes only the matching link, and a missing one is a no-op', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { ...base });
    itemEffects.linkItems!(view, linkArgs, context);
    itemEffects.linkItems!(view, { ...linkArgs, kind: 'relates' }, context);
    itemEffects.unlinkItems!(view, linkArgs, context);
    itemEffects.unlinkItems!(view, linkArgs, context);
    expect(listRecords(view, 'item_link').map((l) => l.kind)).toEqual(['relates']);
  });
});

describe('attachment effects', () => {
  it('adds a link attachment created by the signed-in actor', () => {
    const tables = run('addAttachment', {
      attachment_id: 'f1',
      item_id: 'i1',
      url: 'https://files.example/spec.pdf',
      name: 'spec.pdf',
      mime_type: 'application/pdf',
    });
    expect(getRecord(tables, 'attachment', 'f1')).toEqual({
      id: 'f1',
      item_id: 'i1',
      url: 'https://files.example/spec.pdf',
      name: 'spec.pdf',
      mime_type: 'application/pdf',
      preview_url: null,
      source_app_actor_id: null,
      created_by_actor_id: 'me',
    });
  });

  it('adds nothing to a missing item', () => {
    const tables = run('addAttachment', {
      attachment_id: 'f1',
      item_id: 'gone',
      url: 'https://files.example/a',
      name: 'a',
    });
    expect(tables).toEqual(view());
  });

  it('removes an attachment, and removing it again changes nothing', () => {
    const tables = view();
    putRecord(tables, 'attachment', { id: 'f1', item_id: 'i1' });
    itemEffects.removeAttachment!(tables, { attachment_id: 'f1' }, context);
    expect(getRecord(tables, 'attachment', 'f1')).toBeUndefined();
    itemEffects.removeAttachment!(tables, { attachment_id: 'f1' }, context);
    expect(listRecords(tables, 'attachment')).toEqual([]);
  });
});

describe('criteria and claim effects', () => {
  const context = {
    actorId: 'me',
    mutation: { issued_at: '2027-01-04T10:00:00.000Z' },
  } as EffectContext;
  const withItem = (extra: Partial<LocalRecord> = {}) => {
    const tables: Tables = new Map();
    putRecord(tables, 'item', { id: 'i1', title: 'x', version: 3, ...extra });
    return tables;
  };

  it('adds, marks and removes criteria in order', () => {
    const tables = withItem();
    itemEffects.addCriterion!(
      tables,
      { item_id: 'i1', criterion_id: 'c1', text: ' Works ' },
      context,
    );
    itemEffects.addCriterion!(
      tables,
      { item_id: 'i1', criterion_id: 'c2', text: 'Documented' },
      context,
    );
    itemEffects.addCriterion!(
      tables,
      { item_id: 'i1', criterion_id: 'c2', text: 'again' },
      context,
    );
    itemEffects.updateCriterion!(
      tables,
      { item_id: 'i1', criterion_id: 'c1', fields: { met: true } },
      context,
    );
    itemEffects.updateCriterion!(
      tables,
      { item_id: 'i1', criterion_id: 'c2', fields: { text: 'Docs' } },
      context,
    );
    expect(getRecord(tables, 'item', 'i1')?.criteria).toEqual([
      { id: 'c1', text: 'Works', met: true },
      { id: 'c2', text: 'Docs', met: false },
    ]);
    itemEffects.removeCriterion!(tables, { item_id: 'i1', criterion_id: 'c1' }, context);
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({
      criteria: [{ id: 'c2', text: 'Docs', met: false }],
      version: 3,
    });
  });

  it('claims for the signed-in actor for the lease, and releases', () => {
    const tables = withItem();
    itemEffects.claimItem!(tables, { item_id: 'i1', lease_minutes: 60 }, context);
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({
      claimed_by_actor_id: 'me',
      claim_expires_at: '2027-01-04T11:00:00.000Z',
    });
    itemEffects.releaseClaim!(tables, { item_id: 'i1' }, context);
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({
      claimed_by_actor_id: null,
      claim_expires_at: null,
    });
  });
});
