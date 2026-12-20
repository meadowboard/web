import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});

const link = (id: string, title: string, url: string) => ({
  id,
  project_id: 'p1',
  url,
  title,
  created_by_actor_id: 'me',
  created_at: '2026-12-01T10:00:00Z',
});

type Call = {
  path: string;
  method: string;
  body?: { name: string; args: Record<string, unknown> };
};

function fakeServer(options: { links?: unknown[]; reject?: string; unreachable?: boolean } = {}) {
  const calls: Call[] = [];
  let links = options.links ?? [
    link('l1', 'Design file', 'https://design.example.com/file/42'),
    link('l2', 'Team chat', 'https://chat.example.com/c/web'),
  ];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method: init?.method ?? 'GET', body });
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/projects/p1/links')
        return options.unreachable ? new Response(null, { status: 503 }) : json({ links });
      if (url.pathname === '/v1/projects/p1/updates')
        return json({ updates: [], next_cursor: null });
      if (url.pathname === '/v1/me') return json({ actor_id: 'me', role: 'member' });
      if (url.pathname === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        if (body.name === 'addProjectLink')
          links = [...links, link(body.args.link_id, body.args.title, body.args.url)];
        if (body.name === 'removeProjectLink')
          links = links.filter((l) => (l as { id: string }).id !== body.args.link_id);
        return json({ status: 'applied', seq: 3 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

let mounted: { unmount: () => void } | undefined;

async function open(archived = false) {
  const result = await mountApp({
    path: '/projects/WEB/updates',
    records: [project(archived ? '2026-12-01T00:00:00Z' : null)] as never[],
    actorId: 'me',
    account: {
      account: { host: 'acme.test', actorId: 'me' },
      signOut: async () => 'signed-out',
    } as never,
  });
  await flush();
  await flush();
  mounted = result.wrapper;
  return result;
}

const section = () => document.querySelector('section[data-project-links]') ?? undefined;
const anchors = () => [...(section()?.querySelectorAll('a') ?? [])];
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const linkMutations = (calls: Call[]) =>
  calls
    .filter((c) => c.path === '/v1/mutations' && /ProjectLink$/.test(c.body?.name ?? ''))
    .map((c) => [c.body?.name, c.body?.args]);

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

describe('project links', () => {
  it('lists the links with their host, opening in a new tab', async () => {
    fakeServer();
    await open();
    expect(section()?.querySelector('h2')?.textContent).toBe('Links');
    const [design, chat] = anchors();
    expect(design?.getAttribute('href')).toBe('https://design.example.com/file/42');
    expect(design?.getAttribute('target')).toBe('_blank');
    expect(design?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(design?.textContent).toContain('Design file');
    expect(design?.textContent).toContain('design.example.com');
    expect(design?.textContent).toContain('(opens in a new tab)');
    expect(chat?.textContent).toContain('Team chat');
  });

  it('never links to anything but https', async () => {
    fakeServer({
      links: [
        link('l1', 'Script', 'javascript:alert(1)'),
        link('l2', 'Plain', 'http://example.com'),
        link('l3', 'Fine', 'https://example.com'),
      ],
    });
    await open();
    expect(anchors().map((a) => a.getAttribute('href'))).toEqual(['https://example.com']);
  });

  it('adds a link', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-project-link-start]').trigger('click');
    await flush();
    expect(document.activeElement?.hasAttribute('data-project-link-url')).toBe(true);
    await wrapper.find('[data-project-link-url]').setValue(' https://dash.example.com/web ');
    await wrapper.find('[data-project-link-title]').setValue('  Dashboard ');
    await wrapper.find('[data-project-links] form').trigger('submit');
    await flush();
    await flush();
    const [[name, args]] = linkMutations(calls) as [[string, Record<string, unknown>]];
    expect(name).toBe('addProjectLink');
    expect(args).toMatchObject({
      project_id: 'p1',
      url: 'https://dash.example.com/web',
      title: 'Dashboard',
    });
    expect(anchors()).toHaveLength(3);
    await vi.waitFor(() => expect(live()).toBe('Added the link Dashboard.'));
    expect(document.activeElement?.hasAttribute('data-project-link-start')).toBe(true);
  });

  it.each([
    ['example.com', 'Site', 'url', 'Enter a full web address starting with https://'],
    ['http://example.com', 'Site', 'url', 'Enter a full web address starting with https://'],
    [
      'https://user:pw@example.com',
      'Site',
      'url',
      'Enter a full web address starting with https://',
    ],
    ['https://example.com', '   ', 'title', 'Enter a title.'],
  ])('refuses %s titled %j', async (url, title, field, message) => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-project-link-start]').trigger('click');
    await wrapper.find('[data-project-link-url]').setValue(url);
    await wrapper.find('[data-project-link-title]').setValue(title);
    await wrapper.find('[data-project-links] form').trigger('submit');
    await flush();
    expect(linkMutations(calls)).toEqual([]);
    const input = wrapper.find(`[data-project-link-${field}]`);
    expect(input.attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input.element);
    const describedBy = input.attributes('aria-describedby')!.split(' ');
    expect(describedBy.map((id) => document.getElementById(id)?.textContent?.trim())).toContain(
      message,
    );
  });

  it('says so when the project is full', async () => {
    fakeServer({ reject: 'project.links_full' });
    const { wrapper } = await open();
    await wrapper.find('[data-project-link-start]').trigger('click');
    await wrapper.find('[data-project-link-url]').setValue('https://example.com');
    await wrapper.find('[data-project-link-title]').setValue('Site');
    await wrapper.find('[data-project-links] form').trigger('submit');
    await flush();
    expect(wrapper.find('[data-project-links] form [role="alert"]').text()).toBe(
      'A project can have at most 50 links. Remove one to add another.',
    );
  });

  it('removes a link and focuses the next one', async () => {
    const calls = fakeServer();
    await open();
    const buttons = () => [
      ...(section()?.querySelectorAll<HTMLButtonElement>('[data-project-link-remove]') ?? []),
    ];
    expect(buttons()[0]?.getAttribute('aria-label')).toBe('Remove the link Design file');
    buttons()[0]!.click();
    await flush();
    await flush();
    expect(linkMutations(calls)).toEqual([['removeProjectLink', { link_id: 'l1' }]]);
    expect(anchors()).toHaveLength(1);
    expect(document.activeElement).toBe(buttons()[0]);
    await vi.waitFor(() => expect(live()).toBe('Removed the link Design file.'));
  });

  it('shows how to start when there are none', async () => {
    fakeServer({ links: [] });
    await open();
    expect(section()?.textContent).toContain('No links yet.');
  });

  it('shows nothing when the server can’t be reached', async () => {
    fakeServer({ unreachable: true });
    await open();
    expect(section()).toBeUndefined();
  });

  it('offers no adding or removing in an archived project', async () => {
    fakeServer();
    const { wrapper } = await open(true);
    expect(anchors()).toHaveLength(2);
    expect(wrapper.find('[data-project-link-start]').exists()).toBe(false);
    expect(wrapper.find('[data-project-link-remove]').exists()).toBe(false);
  });
});
