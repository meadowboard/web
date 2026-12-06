import { describe, expect, it } from 'vite-plus/test';
import { stepOfEntry, stepsWithout } from './remove-step.ts';

describe('removing a step', () => {
  it('finds the step of an entry', () => {
    expect(stepOfEntry('3')).toBe(3);
    expect(stepOfEntry('2.1')).toBe(2);
  });

  it('drops the step and names new entities by their aliases again', () => {
    const steps = [
      { name: 'createProject', version: 1, args: { project_id: 'P', name: 'Support' } },
      { name: 'createLabel', version: 1, args: { label_id: 'L', project_id: 'P', name: 'Bug' } },
      {
        name: 'createView',
        version: 1,
        args: { view_id: 'V', scope: { kind: 'project', id: 'P' }, ids: ['P', 'other'] },
      },
    ];
    expect(stepsWithout({ steps, aliases: { project: 'P', label: 'L', view: 'V' } }, 1)).toEqual([
      {
        name: 'createProject',
        version: 1,
        args: { project_id: { $new: 'project' }, name: 'Support' },
      },
      {
        name: 'createView',
        version: 1,
        args: {
          view_id: { $new: 'view' },
          scope: { kind: 'project', id: { $new: 'project' } },
          ids: [{ $new: 'project' }, 'other'],
        },
      },
    ]);
  });
});
