import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { h } from 'vue';
import MbDiffList from './DiffList.vue';
import type { DiffListLabels, DiffSection } from './types.ts';

const labels: DiffListLabels = {
  was: 'was',
  now: 'now',
  showDetails: (count) => `Show ${count} details`,
};

const sections: DiffSection[] = [
  {
    id: 'p1',
    label: 'Project Support desk',
    groups: [
      {
        id: 'statuses',
        label: 'Statuses',
        accessibleLabel: 'Statuses, 3 changes',
        entries: [
          { id: 's1', op: 'add', opLabel: 'Added', title: 'Waiting on us' },
          {
            id: 's2',
            op: 'change',
            opLabel: 'Changed',
            title: 'In progress',
            changes: [{ label: 'Name', before: 'Doing', after: 'In progress' }],
          },
          {
            id: 's3',
            op: 'remove',
            opLabel: 'Removed',
            title: 'Blocked',
            notes: [{ text: 'Moves 12 items' }, { text: "Can't be undone", tone: 'danger' }],
            problem: 'Another status needs this one.',
          },
        ],
      },
    ],
  },
];

function render(props: Record<string, unknown> = {}, slots = {}) {
  return mount(MbDiffList, { props: { sections, labels, ...props }, slots });
}

describe('MbDiffList', () => {
  it('outlines sections and groups with headings at the given level', () => {
    const wrapper = render({ headingLevel: 2 });
    const section = wrapper.get('section');
    expect(section.get('h2').text()).toBe('Project Support desk');
    expect(section.attributes('aria-labelledby')).toBe(section.get('h2').attributes('id'));
    const group = wrapper.get('h3');
    expect(group.text()).toBe('Statuses');
    expect(group.attributes('aria-label')).toBe('Statuses, 3 changes');
    expect(wrapper.get('ul').attributes('aria-labelledby')).toBe(group.attributes('id'));
  });

  it('shows each operation as a word with a shape, never by colour alone', () => {
    const entries = render().findAll('.mb-diff__entry');
    expect(entries.map((e) => e.get('.mb-diff__op').text())).toEqual([
      'Added',
      'Changed',
      'Removed',
    ]);
    expect(entries.map((e) => e.classes().find((c) => c.startsWith('is-')))).toEqual([
      'is-plus',
      'is-dot',
      'is-minus',
    ]);
    expect(entries[2]!.get('.mb-diff__minus').attributes('aria-hidden')).toBe('true');
  });

  it('puts a removed subject in del', () => {
    const entries = render().findAll('.mb-diff__entry');
    expect(entries[2]!.get('del.mb-diff__subject').text()).toBe('Blocked');
    expect(entries[0]!.find('del').exists()).toBe(false);
  });

  it('shows property changes as del and ins with hidden was and now', () => {
    const change = render().findAll('.mb-diff__entry')[1]!;
    expect(change.get('dt').text()).toBe('Name');
    expect(change.get('dd del').text()).toBe('was Doing');
    expect(change.get('dd ins').text()).toBe('now In progress');
    expect(change.get('dd del .mb-visually-hidden').text()).toBe('was');
  });

  it('collapses more than three property changes into a disclosure', () => {
    const changes = ['A', 'B', 'C', 'D'].map((label) => ({ label, after: 'x' }));
    const wrapper = render({
      sections: [
        {
          id: 'w',
          label: 'Workspace',
          groups: [
            {
              id: 'f',
              label: 'Fields',
              entries: [
                { id: 'f1', op: 'change', opLabel: 'Changed', title: 'Severity', changes },
                {
                  id: 'f2',
                  op: 'change',
                  opLabel: 'Changed',
                  title: 'Area',
                  changes: changes.slice(0, 3),
                },
              ],
            },
          ],
        },
      ],
    });
    const [long, short] = wrapper.findAll('.mb-diff__entry');
    expect(long!.get('details summary').text()).toBe('Show 4 details');
    expect(long!.findAll('dt')).toHaveLength(4);
    expect(short!.find('details').exists()).toBe(false);
    expect(short!.findAll('dt')).toHaveLength(3);
  });

  it('lists notes and a problem', () => {
    const removed = render().findAll('.mb-diff__entry')[2]!;
    expect(removed.findAll('.mb-diff__notes li').map((n) => n.text())).toEqual([
      'Moves 12 items',
      "Can't be undone",
    ]);
    expect(removed.get('.is-danger').text()).toBe("Can't be undone");
    expect(removed.classes()).toContain('has-problem');
    expect(removed.get('.mb-diff__problem').text()).toBe('Another status needs this one.');
  });

  it('marks proposed changes and draws subjects and actions from slots', () => {
    const wrapper = render(
      { proposed: true },
      {
        subject: ({ entry }: { entry: { title: string } }) => h('strong', entry.title),
        actions: ({ entry }: { entry: { id: string } }) =>
          h('button', { type: 'button' }, `Options for ${entry.id}`),
      },
    );
    expect(wrapper.classes()).toContain('is-proposed');
    expect(wrapper.findAll('.mb-diff__subject strong').map((s) => s.text())).toEqual([
      'Waiting on us',
      'In progress',
      'Blocked',
    ]);
    expect(wrapper.findAll('.mb-diff__actions button')).toHaveLength(3);
  });

  it('has no words of its own', () => {
    const text = render({ sections: [] }).text();
    expect(text).toBe('');
  });
});
