import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const options = [
  { id: 'o-low', name: 'Low', color: 'gray' },
  { id: 'o-high', name: 'High', color: 'red' },
];
let position = 0;
const field = (key: string, type: string, extra: Record<string, unknown> = {}) => ({
  kind: 'field',
  record: {
    id: `f-${key}`,
    project_id: null,
    key,
    name: key.charAt(0).toUpperCase() + key.slice(1),
    type,
    options: [],
    position: (position += 10),
    archived_at: null,
    version: 1,
    ...extra,
  },
});

const FIELDS = [
  field('notes', 'text'),
  field('budget', 'number'),
  field('deadline', 'date'),
  field('urgent', 'checkbox'),
  field('spec', 'url'),
  field('severity', 'select', { options }),
  field('tags', 'multi_select', { options }),
  field('owner', 'actor'),
];

function records(values: Record<string, unknown> = {}, fields = FIELDS, archived = false) {
  return [
    {
      kind: 'project',
      record: {
        id: 'p1',
        key: 'WEB',
        name: 'Website',
        archived_at: archived ? '2026-12-01T00:00:00Z' : null,
      },
    },
    {
      kind: 'status',
      record: {
        id: 's1',
        project_id: 'p1',
        name_key: 'status.todo',
        category: 'todo',
        position: 0,
      },
    },
    { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana' } },
    ...fields,
    {
      kind: 'item',
      record: {
        id: 'i1',
        project_id: 'p1',
        number: 1,
        title: 'Fix the leak',
        status_id: 's1',
        rank: 'a',
        priority: 0,
        custom_fields: { workspace: values },
        version: 3,
      },
    },
  ];
}

async function open(...args: Parameters<typeof records>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records(...args) as never[],
  });
  await flush();
  return mounted;
}

type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];
const control = (wrapper: Wrapper, name: string) => {
  const label = wrapper.findAll('.item-fields label').find((l) => l.text().trim() === name);
  if (!label) throw new Error(`No field ${name}`);
  return wrapper.get(`#${CSS.escape(label.attributes('for')!)}`);
};

afterEach(() => vi.unstubAllGlobals());

describe('field values on the item page', () => {
  it('shows every applicable field with its value', async () => {
    const { wrapper } = await open({
      notes: 'Call back',
      budget: 1200,
      deadline: '2026-12-24',
      urgent: true,
      spec: 'https://example.com/spec',
      severity: 'o-high',
      tags: ['o-low'],
      owner: 'a1',
    });
    expect((control(wrapper, 'Notes').element as HTMLTextAreaElement).value).toBe('Call back');
    expect((control(wrapper, 'Budget').element as HTMLInputElement).value).toBe('1200');
    expect((control(wrapper, 'Deadline').element as HTMLInputElement).value).toBe('2026-12-24');
    expect((control(wrapper, 'Urgent').element as HTMLInputElement).checked).toBe(true);
    expect((control(wrapper, 'Severity').element as HTMLSelectElement).value).toBe('o-high');
    expect((control(wrapper, 'Owner').element as HTMLSelectElement).value).toBe('a1');
    expect((control(wrapper, 'Low').element as HTMLInputElement).checked).toBe(true);
    expect((control(wrapper, 'High').element as HTMLInputElement).checked).toBe(false);
    expect(wrapper.get('a.open-link').attributes('href')).toBe('https://example.com/spec');
  });

  it('puts empty fields past the sixth row behind a disclosure', async () => {
    const { wrapper } = await open({ owner: 'a1' });
    expect(wrapper.get('.item-fields details summary').text()).toBe('Show 2 more fields');
    const more = wrapper.get('.item-fields details');
    // Owner has a value, so it moves up; Severity and Tags are the empty ones left over.
    expect(more.findAll('label, legend').map((l) => l.text().trim())).toEqual([
      'Severity',
      'Tags',
      'Low',
      'High',
    ]);
  });

  it('sets and clears values with setCustomFieldValue in the workspace namespace', async () => {
    const { wrapper, engine } = await open();
    const last = () => engine.pendingMutations.at(-1);
    await control(wrapper, 'Budget').setValue('12,5');
    await control(wrapper, 'Budget').trigger('change');
    await flush();
    expect(last()).toMatchObject({
      name: 'setCustomFieldValue',
      args: { item_id: 'i1', app: 'workspace', key: 'budget', value: 12.5 },
    });
    await control(wrapper, 'Severity').setValue('o-low');
    await flush();
    expect(last()).toMatchObject({ args: { key: 'severity', value: 'o-low' } });
    await control(wrapper, 'High').setValue(true);
    await flush();
    expect(last()).toMatchObject({ args: { key: 'tags', value: ['o-high'] } });
    await control(wrapper, 'High').setValue(false);
    await flush();
    expect(last()).toMatchObject({ args: { key: 'tags', value: null } });
    await control(wrapper, 'Severity').setValue('');
    await flush();
    expect(last()).toMatchObject({ args: { key: 'severity', value: null } });
  });

  it('explains an invalid entry without saving it', async () => {
    const { wrapper, engine } = await open();
    const spec = control(wrapper, 'Spec');
    await spec.setValue('http://example.com');
    await spec.trigger('change');
    await flush();
    expect(engine.pendingMutations).toHaveLength(0);
    expect(spec.attributes('aria-invalid')).toBe('true');
    expect(wrapper.get(`#${spec.attributes('aria-describedby')}`).text()).toBe(
      'Enter a link that starts with https://.',
    );
    expect((spec.element as HTMLInputElement).value).toBe('http://example.com');
  });

  it("leaves out archived fields and other projects' fields", async () => {
    const { wrapper } = await open({}, [
      field('one', 'text'),
      field('old', 'text', { archived_at: '2026-12-01T00:00:00Z' }),
      field('theirs', 'text', { project_id: 'p2' }),
      field('ours', 'text', { project_id: 'p1' }),
    ]);
    expect(wrapper.findAll('.item-fields label').map((l) => l.text().trim())).toEqual([
      'One',
      'Ours',
    ]);
  });

  it('disables the controls in an archived project', async () => {
    const { wrapper } = await open({}, [field('one', 'text')], true);
    expect(control(wrapper, 'One').attributes('disabled')).toBeDefined();
  });
});
