import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = (custom_fields: Record<string, Record<string, unknown>> = {}) => [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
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
      custom_fields,
      version: 3,
    },
  },
];

const files = {
  id: 'app1',
  manifest_id: 'com.example.files',
  custom_fields: [
    { key: 'storage_path', type: 'string', label_key: 'fields.path' },
    { key: 'size', type: 'number', label_key: 'fields.size' },
    { key: 'synced', type: 'boolean', label_key: 'fields.synced' },
    { key: 'link', type: 'url', label_key: 'fields.link' },
    {
      key: 'tier',
      type: 'enum',
      label_key: 'fields.tier',
      options: [
        { value: 'hot', label_key: 'fields.tier.hot' },
        { value: 'cold', label_key: 'fields.tier.cold' },
      ],
    },
  ],
};

function fakeServer(apps: unknown[] = [files]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) =>
      String(input) === '/v1/apps'
        ? new Response(JSON.stringify({ apps }), {
            headers: { 'content-type': 'application/json' },
          })
        : new Response(null, { status: 404 }),
    ),
  );
}

const account = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out',
};

async function open(fields?: Record<string, Record<string, unknown>>, apps?: unknown[]) {
  fakeServer(apps);
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records(fields) as never[],
    account: account as never,
  });
  await flush();
  return mounted;
}

const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

afterEach(() => vi.unstubAllGlobals());

describe('app fields on the item page', () => {
  it('shows each app field with its stored value', async () => {
    const { wrapper } = await open({
      'com.example.files': {
        storage_path: '/docs/leak.pdf',
        size: 12.5,
        synced: true,
        tier: 'cold',
      },
    });
    const group = wrapper.get('fieldset.custom-fields');
    expect(group.get('legend').text()).toBe('Fields from com.example.files');
    expect(group.findAll('label').map((l) => l.text())).toEqual([
      'Storage path',
      'Size',
      'Synced',
      'Link',
      'Tier',
    ]);
    const inputs = group.findAll('input');
    expect((inputs[0]!.element as HTMLInputElement).value).toBe('/docs/leak.pdf');
    expect((inputs[1]!.element as HTMLInputElement).value).toBe('12.5');
    expect((inputs[2]!.element as HTMLInputElement).checked).toBe(true);
    expect((inputs[3]!.element as HTMLInputElement).type).toBe('url');
    expect((group.get('select').element as HTMLSelectElement).value).toBe('cold');
    wrapper.unmount();
  });

  it('sets and clears values with setCustomFieldValue', async () => {
    const { wrapper, engine } = await open();
    const group = wrapper.get('fieldset.custom-fields');
    await group.findAll('input')[0]!.setValue('/docs/new.pdf');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setCustomFieldValue',
      args: {
        item_id: 'i1',
        app: 'com.example.files',
        key: 'storage_path',
        value: '/docs/new.pdf',
      },
      base: { item_version: 3 },
    });
    await vi.waitFor(() => expect(live()).toBe('Storage path saved.'));

    await group.findAll('input')[2]!.setValue(true);
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ args: { key: 'synced', value: true } });

    await group.get('select').setValue('hot');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ args: { key: 'tier', value: 'hot' } });
    await group.get('select').setValue('');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ args: { key: 'tier', value: null } });
    await vi.waitFor(() => expect(live()).toBe('Tier cleared.'));
    wrapper.unmount();
  });

  it('refuses a link that is not https, and says why', async () => {
    const { wrapper, engine } = await open();
    const link = wrapper.get('fieldset.custom-fields').findAll('input')[3]!;
    await link.setValue('http://example.com');
    await flush();
    expect(engine.pendingMutations).toHaveLength(0);
    expect(link.attributes('aria-invalid')).toBe('true');
    const error = wrapper.get(`[id="${link.attributes('aria-describedby')}"]`);
    expect(error.text()).toBe('Enter a link that starts with https://.');
    wrapper.unmount();
  });

  it('shows values no installed app declares as read-only', async () => {
    const { wrapper } = await open(
      { 'org.example.gone': { ticket: 'T-9', urgent: false }, 'com.example.files': { old: 'x' } },
      [files],
    );
    const leftovers = wrapper.get('.custom-leftovers');
    expect(leftovers.get('h3').text()).toBe('Other app fields');
    expect(leftovers.findAll('dt').map((d) => d.text())).toEqual([
      'Ticket (org.example.gone)',
      'Urgent (org.example.gone)',
      'Old (com.example.files)',
    ]);
    expect(leftovers.findAll('dd').map((d) => d.text())).toEqual(['T-9', 'No', 'x']);
    expect(leftovers.find('input').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows nothing when no app declares fields', async () => {
    const { wrapper } = await open({}, [
      { id: 'app2', manifest_id: 'org.example.notes', custom_fields: [] },
    ]);
    expect(wrapper.find('fieldset.custom-fields').exists()).toBe(false);
    expect(wrapper.find('.custom-leftovers').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('app field labels', () => {
  it('uses the names and labels the apps give, in the chosen language', async () => {
    const named = {
      ...files,
      name: 'Files',
      custom_fields: [
        {
          key: 'storage_path',
          type: 'string',
          label_key: 'fields.path',
          label: 'Where it is stored',
        },
        { key: 'size', type: 'number', label_key: 'fields.size', label: 'size' },
        {
          key: 'tier',
          type: 'enum',
          label_key: 'fields.tier',
          label: 'Storage tier',
          options: [
            { value: 'hot', label_key: 'fields.tier.hot', label: 'Hot' },
            { value: 'cold', label_key: 'fields.tier.cold', label: 'cold' },
          ],
        },
      ],
    };
    const { wrapper } = await open({ 'com.example.files': { gone: 'x' } }, [named]);
    const group = wrapper.get('fieldset.custom-fields');
    expect(group.get('legend').text()).toBe('Fields from Files');
    // A label that is only the key again reads like one the app didn't give.
    expect(group.findAll('label').map((l) => l.text())).toEqual([
      'Where it is stored',
      'Size',
      'Storage tier',
    ]);
    expect(group.findAll('option').map((o) => o.text())).toEqual(['Not set', 'Hot', 'cold']);
    expect(wrapper.get('.custom-leftovers dt').text()).toBe('Gone (Files)');
    const fetchMock = fetch as unknown as { mock: { calls: [string, RequestInit][] } };
    const headers = fetchMock.mock.calls.find(([path]) => path === '/v1/apps')![1].headers;
    expect(headers).toMatchObject({ 'accept-language': 'en' });
    wrapper.unmount();
  });
});
