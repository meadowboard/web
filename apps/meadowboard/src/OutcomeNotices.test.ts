import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from './test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', name: null, category: 'todo', position: 0 },
  },
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', number: 1, title: 'Draft', status_id: 's1', rank: 'a', version: 2 },
  },
];

const notices = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('.notice').map((n) => [n.get('.title').text(), n.get('.detail').text()]);

describe('OutcomeNotices', () => {
  it('shows nothing until a change is not applied', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(wrapper.find('.notices').exists()).toBe(false);
    wrapper.unmount();
  });

  it.each([
    [
      'rejected',
      'project.archived',
      'Not saved: item changes',
      'The project is archived, so nothing in it can be changed.',
      'assertive',
    ],
    [
      'rejected',
      'item.not_found',
      'Not saved: item changes',
      'It no longer exists, or you can no longer see it.',
      'assertive',
    ],
    ['rejected', 'something.new', 'Not saved: item changes', 'The server refused the change.', 'assertive'],
    [
      'conflict',
      undefined,
      'Not saved: item changes',
      'Someone else changed this first. Your change was undone, and their version is shown.',
      'assertive',
    ],
    [
      'proposed',
      undefined,
      'Sent for review: item changes',
      'It will be applied once someone approves it.',
      'polite',
    ],
  ] as const)(
    'reports a %s change (%s), rolled back, and announces it',
    async (status, reason_key, title, detail, politeness) => {
      const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
      const mutation = await engine.mutate('updateItemFields', {
        item_id: 'i1',
        fields: { title: 'Final' },
      });
      await engine.settle(mutation.client_mutation_id, {
        status,
        ...(reason_key ? { reason_key } : {}),
      });
      await flush();
      expect(notices(wrapper)).toEqual([[title, detail]]);
      expect(wrapper.get('tbody th').text()).toBe('Draft');
      await vi.waitFor(() =>
        expect(document.querySelector(`[data-mb-live="${politeness}"]`)?.textContent).toBe(
          `${title}. ${detail}`,
        ),
      );
      wrapper.unmount();
    },
  );

  it('keeps the latest five and moves focus on when one is dismissed', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    for (let i = 0; i < 6; i++) {
      const mutation = await engine.mutate(i === 5 ? 'setStatus' : 'createItem', {
        item_id: `n${i}`,
        project_id: 'p1',
        title: `New ${i}`,
        status_id: 's1',
      });
      await engine.settle(mutation.client_mutation_id, { status: 'rejected' });
    }
    await flush();
    expect(notices(wrapper).map(([title]) => title)).toEqual([
      'Not saved: new item',
      'Not saved: new item',
      'Not saved: new item',
      'Not saved: new item',
      'Not saved: status change',
    ]);
    const buttons = () => wrapper.findAll('.notice button');
    (buttons()[1]!.element as HTMLElement).focus();
    await buttons()[1]!.trigger('click');
    await flush();
    expect(buttons()).toHaveLength(4);
    expect(document.activeElement).toBe(buttons()[1]!.element);
    for (const _ of [0, 1, 2, 3]) {
      (buttons()[0]!.element as HTMLElement).focus();
      await buttons()[0]!.trigger('click');
      await flush();
    }
    expect(wrapper.find('.notices').exists()).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('main').element);
    wrapper.unmount();
  });
});
