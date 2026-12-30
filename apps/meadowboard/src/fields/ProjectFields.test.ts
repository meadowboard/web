import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { resetOpenChangesForTests } from '../changes/open-changes.ts';
import { flush, mountApp } from '../test-utils.ts';

const field = (id: string, project_id: string | null, key: string, name: string, extra = {}) => ({
  kind: 'field',
  record: {
    id,
    project_id,
    key,
    name,
    type: 'text',
    options: [],
    position: 0,
    archived_at: null,
    version: 1,
    ...extra,
  },
});
const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  field('f1', null, 'severity', 'Severity', {
    type: 'select',
    options: [{ id: 'o1', name: 'High', color: 'red' }],
  }),
  field('f2', null, 'old', 'Old', { archived_at: '2026-12-01T00:00:00Z' }),
  field('f3', 'p1', 'customer', 'Customer'),
  field('f4', 'p2', 'contract', 'Contract'),
];

function server(role: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) =>
      String(input) === '/v1/me'
        ? new Response(JSON.stringify({ actor: { id: 'a1', kind: 'human' }, scopes: [], role }), {
            headers: { 'content-type': 'application/json' },
          })
        : new Response(null, { status: 404 }),
    ),
  );
}

async function open(role: string, archived = false) {
  server(role);
  const all = archived
    ? [
        { ...records[0]!, record: { ...records[0]!.record, archived_at: '2026-12-01T00:00:00Z' } },
        ...records.slice(1),
      ]
    : records;
  const { wrapper } = await mountApp({
    path: '/projects/WEB/settings',
    records: all,
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  for (let i = 0; i < 3; i++) await flush();
  return wrapper.get('section[aria-labelledby="settings-fields"]');
}

const text = (el: { text(): string }) => el.text().replace(/\s+/g, ' ').trim();

afterEach(() => {
  vi.unstubAllGlobals();
  resetMeForTests();
  resetOpenChangesForTests();
});

describe('ProjectFields', () => {
  it("lists the workspace's active fields read-only above the project's own", async () => {
    const section = await open('member');
    expect(text(section.get('h2'))).toBe('Fields');
    expect(section.findAll('h3').map(text)).toEqual(['From the workspace', 'Only in Website']);
    expect(
      section.findAll('.inherited li').map((li) => li.findAll(':scope > span').map(text)),
    ).toEqual([['Severity', 'severity', 'Single choice 1 option']]);
    expect(section.get('a').attributes('href')).toBe('/fields');
    const own = section.get('ul[aria-label="Project fields"]');
    expect(own.findAll('li').map((li) => text(li.get('.name')))).toEqual(['Customer']);
  });

  it('lets members change the project fields', async () => {
    const section = await open('member');
    expect(section.findAll('button').some((b) => text(b) === 'New field')).toBe(true);
    expect(section.find('[aria-haspopup="menu"]').exists()).toBe(true);
  });

  it('shows guests and archived projects the fields without changing them', async () => {
    for (const [role, archived] of [
      ['guest', false],
      ['owner', true],
    ] as const) {
      const section = await open(role, archived);
      expect(section.text()).toContain(
        'Only people who manage this project can change its fields.',
      );
      expect(section.findAll('button').some((b) => text(b) === 'New field')).toBe(false);
      expect(section.find('[aria-haspopup="menu"]').exists()).toBe(false);
      resetMeForTests();
    }
  });
});
