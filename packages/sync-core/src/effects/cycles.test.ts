import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { cycleEffects } from './cycles.ts';

const context = { actorId: 'me', mutation: {} } as EffectContext;

const CYCLE = {
  id: 'c1',
  project_id: 'p1',
  name: 'Sprint 1',
  starts_on: '2026-12-01',
  ends_on: '2026-12-14',
  goal: '',
  version: 3,
};

function viewWithCycle(): Tables {
  const view: Tables = new Map();
  putRecord(view, 'cycle', { ...CYCLE });
  return view;
}

describe('cycleEffects', () => {
  it('createCycle inserts the cycle', () => {
    const view: Tables = new Map();
    cycleEffects.createCycle!(
      view,
      {
        cycle_id: 'c1',
        project_id: 'p1',
        name: ' Sprint 1 ',
        starts_on: '2026-12-01',
        ends_on: '2026-12-14',
      },
      context,
    );
    expect(getRecord(view, 'cycle', 'c1')).toEqual({ ...CYCLE, version: 1 });
  });

  it('createCycle keeps an existing cycle', () => {
    const view = viewWithCycle();
    cycleEffects.createCycle!(
      view,
      { cycle_id: 'c1', project_id: 'p1', name: 'Other', starts_on: 'x', ends_on: 'y' },
      context,
    );
    expect(getRecord(view, 'cycle', 'c1')).toEqual(CYCLE);
  });

  it('updateCycle sets only the given fields and keeps the version', () => {
    const view = viewWithCycle();
    cycleEffects.updateCycle!(view, { cycle_id: 'c1', fields: { ends_on: '2026-12-21' } }, context);
    expect(getRecord(view, 'cycle', 'c1')).toEqual({ ...CYCLE, ends_on: '2026-12-21' });
    cycleEffects.updateCycle!(view, { cycle_id: 'c1', fields: { name: ' Sprint A ' } }, context);
    expect(getRecord(view, 'cycle', 'c1')).toMatchObject({ name: 'Sprint A', version: 3 });
  });

  it('createCycle and updateCycle trim the goal, and an empty goal clears it', () => {
    const view: Tables = new Map();
    cycleEffects.createCycle!(
      view,
      {
        cycle_id: 'c2',
        project_id: 'p1',
        name: 'Sprint 2',
        starts_on: '2026-12-15',
        ends_on: '2026-12-28',
        goal: ' Ship passkeys ',
      },
      context,
    );
    expect(getRecord(view, 'cycle', 'c2')).toMatchObject({ goal: 'Ship passkeys' });
    cycleEffects.updateCycle!(
      view,
      { cycle_id: 'c2', fields: { goal: ' Ship sign-in ' } },
      context,
    );
    expect(getRecord(view, 'cycle', 'c2')).toMatchObject({ goal: 'Ship sign-in' });
    cycleEffects.updateCycle!(view, { cycle_id: 'c2', fields: { goal: '' } }, context);
    expect(getRecord(view, 'cycle', 'c2')).toMatchObject({ goal: '', name: 'Sprint 2' });
  });

  it('updateCycle does nothing for a missing cycle', () => {
    const view: Tables = new Map();
    cycleEffects.updateCycle!(view, { cycle_id: 'c9', fields: { name: 'X' } }, context);
    expect(getRecord(view, 'cycle', 'c9')).toBeUndefined();
  });

  it('deleteCycle clears the cycle on its items without changing versions', () => {
    const view = viewWithCycle();
    putRecord(view, 'item', { id: 'i1', cycle_id: 'c1', version: 7 });
    putRecord(view, 'item', { id: 'i2', cycle_id: 'c2', version: 2 });
    cycleEffects.deleteCycle!(view, { cycle_id: 'c1' }, context);
    expect(getRecord(view, 'cycle', 'c1')).toBeUndefined();
    expect(getRecord(view, 'item', 'i1')).toEqual({ id: 'i1', cycle_id: null, version: 7 });
    expect(getRecord(view, 'item', 'i2')).toEqual({ id: 'i2', cycle_id: 'c2', version: 2 });
  });

  it('deleteCycle does nothing for a missing cycle', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { id: 'i1', cycle_id: 'c1', version: 7 });
    cycleEffects.deleteCycle!(view, { cycle_id: 'c1' }, context);
    expect(getRecord(view, 'item', 'i1')).toMatchObject({ cycle_id: 'c1' });
  });
});
