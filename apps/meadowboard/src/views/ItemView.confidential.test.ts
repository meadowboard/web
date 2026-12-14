import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (fields: Record<string, unknown> = {}) => ({
  kind: 'item',
  record: {
    id: 'i1',
    project_id: 'p1',
    number: 7,
    title: 'Fix the login leak',
    status_id: 's1',
    rank: 'a',
    priority: 0,
    confidential: false,
    embargo_until: null,
    version: 4,
    ...fields,
  },
});

const records = (fields?: Record<string, unknown>) => [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  item(fields),
];

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const visibility = (wrapper: Wrapper) => wrapper.get('.item-visibility .mb-picker');
async function chooseVisibility(wrapper: Wrapper, label: string) {
  await visibility(wrapper).get('.mb-picker__trigger').trigger('click');
  await flush();
  const option = visibility(wrapper)
    .findAll('[role="option"]')
    .find((o) => o.get('.mb-picker__label').text() === label);
  if (!option) throw new Error(`No option ${label}`);
  await option.trigger('click');
  await flush();
}
const embargoButton = (wrapper: Wrapper) => wrapper.get('[data-embargo-open]');
const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

describe('item visibility', () => {
  it('makes an item confidential from the Visibility row and says so on the page', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records() as never[],
    });
    expect(wrapper.find('.restricted-note').exists()).toBe(false);
    expect(visibility(wrapper).get('.mb-picker__trigger').text()).toContain(
      'Everyone in the project',
    );
    await chooseVisibility(wrapper, 'Confidential');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'setConfidential',
      args: { item_id: 'i1', confidential: true, embargo_until: null },
      base: { item_version: 4 },
    });
    expect(wrapper.get('.restricted-note').text()).toContain('This item is confidential.');
    expect(wrapper.get('.item-visibility').text()).toContain('Only owners, admins');
    await vi.waitFor(() => expect(liveText()).toBe('The item is now confidential.'));

    await chooseVisibility(wrapper, 'Everyone in the project');
    expect(engine.pendingMutations[1]!.args).toEqual({
      item_id: 'i1',
      confidential: false,
      embargo_until: null,
    });
    expect(wrapper.find('.restricted-note').exists()).toBe(false);
    wrapper.unmount();
  });

  it('sets an embargo in local time from the Embargo row, shows it, and removes it', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records() as never[],
    });
    expect(embargoButton(wrapper).text()).toContain('No embargo');
    expect(embargoButton(wrapper).attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('.item-visibility input[type="datetime-local"]').exists()).toBe(false);
    await embargoButton(wrapper).trigger('click');
    await flush();
    const input = wrapper.get('.item-visibility input[type="datetime-local"]');
    expect(document.activeElement).toBe(input.element);
    expect(embargoButton(wrapper).attributes('aria-expanded')).toBe('true');

    const when = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    when.setSeconds(0, 0);
    await input.setValue(localInput(when));
    await input.trigger('change');
    await flush();
    expect(engine.pendingMutations[0]!.args).toEqual({
      item_id: 'i1',
      confidential: false,
      embargo_until: when.toISOString(),
    });
    expect(wrapper.get('.restricted-note').text()).toContain('under embargo until');
    expect((input.element as HTMLInputElement).value).toBe(localInput(when));
    expect(embargoButton(wrapper).text()).not.toContain('No embargo');

    const remove = wrapper
      .findAll('.item-visibility button')
      .find((b) => b.text() === 'Remove embargo')!;
    await remove.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({
      item_id: 'i1',
      confidential: false,
      embargo_until: null,
    });
    expect(wrapper.find('.restricted-note').exists()).toBe(false);
    expect(wrapper.find('.item-visibility input[type="datetime-local"]').exists()).toBe(false);
    expect(document.activeElement).toBe(embargoButton(wrapper).element);
    await vi.waitFor(() => expect(liveText()).toBe('The embargo is lifted.'));
    wrapper.unmount();
  });

  it('shows no note for an embargo that has passed, and keeps the embargo when changing visibility', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records({ embargo_until: '2020-01-01T10:00:00Z' }) as never[],
    });
    expect(wrapper.find('.restricted-note').exists()).toBe(false);
    await chooseVisibility(wrapper, 'Confidential');
    expect(engine.pendingMutations[0]!.args).toEqual({
      item_id: 'i1',
      confidential: true,
      embargo_until: '2020-01-01T10:00:00Z',
    });
    wrapper.unmount();
  });

  it('offers no changes in an archived project', async () => {
    const archived = records();
    (archived[0]!.record as Record<string, unknown>).archived_at = '2026-01-01T00:00:00Z';
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: archived as never[],
    });
    expect(visibility(wrapper).get('.mb-picker__trigger').attributes('disabled')).toBeDefined();
    expect(embargoButton(wrapper).attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });
});
