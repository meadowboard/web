import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { labelEffects } from './labels.ts';

const context = { actorId: 'me', mutation: {} } as EffectContext;

function viewWithLabel(): Tables {
  const view: Tables = new Map();
  putRecord(view, 'label', { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red', version: 3 });
  return view;
}

describe('labelEffects', () => {
  it('createLabel inserts the label', () => {
    const view: Tables = new Map();
    labelEffects.createLabel!(
      view,
      { label_id: 'l1', project_id: 'p1', name: ' Bug ', color: 'red' },
      context,
    );
    expect(getRecord(view, 'label', 'l1')).toEqual({
      id: 'l1',
      project_id: 'p1',
      name: 'Bug',
      color: 'red',
      description: '',
      parent_label_id: null,
      version: 1,
    });
  });

  it('createLabel and updateLabel put a label in a group and take it out again', () => {
    const view: Tables = new Map();
    labelEffects.createLabel!(
      view,
      { label_id: 'l3', project_id: 'p1', name: 'Safari', color: 'blue', parent_label_id: 'g1' },
      context,
    );
    expect(getRecord(view, 'label', 'l3')).toMatchObject({ parent_label_id: 'g1' });
    labelEffects.updateLabel!(view, { label_id: 'l3', fields: { parent_label_id: null } }, context);
    expect(getRecord(view, 'label', 'l3')).toMatchObject({ parent_label_id: null });
  });

  it('createLabel and updateLabel trim the description, and an empty one clears it', () => {
    const view: Tables = new Map();
    labelEffects.createLabel!(
      view,
      { label_id: 'l2', project_id: 'p1', name: 'Bug', color: 'red', description: ' Broken ' },
      context,
    );
    expect(getRecord(view, 'label', 'l2')).toMatchObject({ description: 'Broken' });
    labelEffects.updateLabel!(
      view,
      { label_id: 'l2', fields: { description: ' Fails ' } },
      context,
    );
    expect(getRecord(view, 'label', 'l2')).toMatchObject({ description: 'Fails', name: 'Bug' });
    labelEffects.updateLabel!(view, { label_id: 'l2', fields: { description: '' } }, context);
    expect(getRecord(view, 'label', 'l2')).toMatchObject({ description: '' });
  });

  it('createLabel keeps an existing label', () => {
    const view = viewWithLabel();
    labelEffects.createLabel!(
      view,
      { label_id: 'l1', project_id: 'p1', name: 'Other', color: 'blue' },
      context,
    );
    expect(getRecord(view, 'label', 'l1')).toMatchObject({ name: 'Bug', version: 3 });
  });

  it('updateLabel sets only the given fields and keeps the version', () => {
    const view = viewWithLabel();
    labelEffects.updateLabel!(view, { label_id: 'l1', fields: { color: 'teal' } }, context);
    expect(getRecord(view, 'label', 'l1')).toEqual({
      id: 'l1',
      project_id: 'p1',
      name: 'Bug',
      color: 'teal',
      version: 3,
    });
    labelEffects.updateLabel!(view, { label_id: 'l1', fields: { name: ' Defect ' } }, context);
    expect(getRecord(view, 'label', 'l1')).toMatchObject({ name: 'Defect', color: 'teal' });
  });

  it('deleteLabel removes the label from every local item without changing versions', () => {
    const view = viewWithLabel();
    putRecord(view, 'item', { id: 'i1', label_ids: ['l1', 'l2'], version: 7 });
    putRecord(view, 'item', { id: 'i2', label_ids: ['l2'], version: 2 });
    labelEffects.deleteLabel!(view, { label_id: 'l1' }, context);
    expect(getRecord(view, 'label', 'l1')).toBeUndefined();
    expect(getRecord(view, 'item', 'i1')).toEqual({ id: 'i1', label_ids: ['l2'], version: 7 });
    expect(getRecord(view, 'item', 'i2')).toEqual({ id: 'i2', label_ids: ['l2'], version: 2 });
  });

  it('label effects do nothing for a missing label', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { id: 'i1', label_ids: ['l1'], version: 1 });
    labelEffects.updateLabel!(view, { label_id: 'l1', fields: { name: 'X' } }, context);
    labelEffects.deleteLabel!(view, { label_id: 'l1' }, context);
    expect(view.get('label')?.size ?? 0).toBe(0);
    expect(getRecord(view, 'item', 'i1')?.label_ids).toEqual(['l1']);
  });
});
