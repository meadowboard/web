import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = {
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null },
};
const item = (extra: Record<string, unknown> = {}) => ({
  kind: 'item',
  record: {
    id: 'i1',
    project_id: 'p1',
    number: 7,
    title: 'Write copy',
    rank: 'a',
    version: 4,
    ...extra,
  },
});
const criteria = [
  { id: 'c1', text: 'Tests pass', met: true },
  { id: 'c2', text: 'Docs updated', met: false },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const section = (wrapper: Wrapper) => wrapper.get('section.criteria');

describe('Item acceptance criteria', () => {
  it('lists the criteria with how many are met, and ticks one', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project, item({ criteria })],
    });
    expect(section(wrapper).get('h2').text()).toBe('Acceptance criteria 1 of 2 met');
    const boxes = section(wrapper).findAll('input[type="checkbox"]');
    expect(boxes.map((b) => (b.element as HTMLInputElement).checked)).toEqual([true, false]);
    expect(
      section(wrapper)
        .findAll('label')
        .map((l) => l.text()),
    ).toEqual(['Tests pass', 'Docs updated']);
    await boxes[1]!.setValue(true);
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'updateCriterion',
      args: { item_id: 'i1', criterion_id: 'c2', fields: { met: true } },
    });
    expect(section(wrapper).get('h2').text()).toBe('Acceptance criteria 2 of 2 met');
    wrapper.unmount();
  });

  it('adds criteria one after another and refuses an empty one', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project, item()],
    });
    expect(section(wrapper).get('.empty').text()).toContain('No criteria yet');
    await section(wrapper).get('[data-criterion-start]').trigger('click');
    await flush();
    const field = section(wrapper).get('input[data-field="criterion"]');
    expect(document.activeElement).toBe(field.element);
    await section(wrapper).get('form').trigger('submit');
    await flush();
    expect(section(wrapper).text()).toContain('Enter what must be true.');
    await field.setValue('  Works offline ');
    await section(wrapper).get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'addCriterion',
      args: { item_id: 'i1', text: 'Works offline' },
    });
    expect(
      section(wrapper)
        .findAll('li label')
        .map((l) => l.text()),
    ).toEqual(['Works offline']);
    expect((field.element as HTMLInputElement).value).toBe('');
    wrapper.unmount();
  });

  it('removes a criterion and moves focus to the next one', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project, item({ criteria })],
    });
    const remove = section(wrapper).findAll('[data-criterion-remove]');
    expect(remove[0]!.attributes('aria-label') ?? remove[0]!.text()).toContain('Tests pass');
    await remove[0]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'removeCriterion',
      args: { item_id: 'i1', criterion_id: 'c1' },
    });
    expect(document.activeElement).toBe(section(wrapper).get('input[type="checkbox"]').element);
    wrapper.unmount();
  });
});

describe('Item claim', () => {
  const agent = { kind: 'actor', record: { id: 'ag1', kind: 'agent', display_name: 'Builder' } };

  it('shows who is working on the item and lets a person take it back', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        project,
        agent,
        item({ claimed_by_actor_id: 'ag1', claim_expires_at: '2999-01-01T12:00:00Z' }),
      ],
    });
    const claim = wrapper.get('[data-item-claim]');
    expect(claim.text()).toContain('Builder is working on this until');
    await claim.get('button').trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'releaseClaim',
      args: { item_id: 'i1' },
    });
    expect(wrapper.find('[data-item-claim]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows nothing once a claim has lapsed', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        project,
        agent,
        item({ claimed_by_actor_id: 'ag1', claim_expires_at: '2020-01-01T00:00:00Z' }),
      ],
    });
    expect(wrapper.find('[data-item-claim]').exists()).toBe(false);
    wrapper.unmount();
  });
});
