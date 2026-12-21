import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const actor = (id: string, display_name: string) => ({
  kind: 'actor',
  record: { id, kind: 'human', display_name },
});
const RECORDS = [project(), actor('me', 'Ana'), actor('a2', 'Ben')];

const doc = (
  id: string,
  title: string,
  body_md = '',
  extra: Partial<Record<string, unknown>> = {},
) => ({
  id,
  project_id: 'p1',
  title,
  body_md,
  created_by_actor_id: 'a2',
  updated_by_actor_id: 'a2',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-10T10:00:00Z',
  version: 3,
  ...extra,
});

type Call = {
  path: string;
  method: string;
  body?: { name: string; args: Record<string, unknown> };
};

type MutationReply = { status: number; body: unknown };

function fakeServer(
  options: {
    pages?: Record<string, { documents: unknown[]; next_cursor: string | null }>;
    documents?: Record<string, unknown>;
    role?: string;
    replies?: MutationReply[];
    offline?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const pages = options.pages ?? { first: { documents: [], next_cursor: null } };
  const replies = [...(options.replies ?? [])];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (options.offline) throw new TypeError('offline');
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/projects/p1/documents')
        return json(pages[url.searchParams.get('cursor') ?? 'first']);
      const one = /^\/v1\/documents\/([^/]+)$/.exec(url.pathname);
      if (one) {
        const found = options.documents?.[one[1]!];
        return found ? json(found) : json({ reason_key: 'document.not_found' }, 404);
      }
      if (url.pathname === '/v1/me')
        return json({ actor_id: 'me', role: options.role ?? 'member' });
      if (url.pathname === '/v1/mutations') {
        const reply = replies.shift() ?? { status: 200, body: { status: 'applied', seq: 3 } };
        return json(reply.body, reply.status);
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'me' },
  signOut: async () => 'signed-out',
};

let mounted: Awaited<ReturnType<typeof mountApp>> | undefined;

async function open(path: string, options: { signedIn?: boolean; records?: unknown[] } = {}) {
  mounted = await mountApp({
    path,
    records: (options.records ?? RECORDS) as never[],
    actorId: 'me',
    ...(options.signedIn === false ? {} : { account: account as never }),
  });
  await flush();
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const mutations = (calls: Call[]) =>
  calls.filter((c) => c.path === '/v1/mutations').map((c) => c.body!);

afterEach(() => {
  mounted?.wrapper.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

describe('DocumentsView', () => {
  it('lists the documents with who changed them, linking to each', async () => {
    fakeServer({
      pages: {
        first: {
          documents: [
            doc('d2', 'Launch plan'),
            doc('d1', 'Spec', '', { updated_by_actor_id: 'me' }),
          ],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open('/projects/WEB/docs');
    expect(wrapper.get('h1').text()).toBe('Documents');
    expect(document.title).toBe('Documents · Website · Meadowboard');
    const rows = wrapper.findAll('[data-document]');
    expect(rows.map((row) => row.get('a').text())).toEqual(['Launch plan', 'Spec']);
    expect(rows[0]!.get('a').attributes('href')).toBe('/projects/WEB/docs/d2');
    expect(rows[1]!.get('.meta').text()).toMatch(/^Edited by Ana/);
  });

  it('pages through more documents and focuses the first new one', async () => {
    fakeServer({
      pages: {
        first: { documents: [doc('d2', 'Launch plan')], next_cursor: 'c1' },
        c1: { documents: [doc('d1', 'Spec')], next_cursor: null },
      },
    });
    const { wrapper } = await open('/projects/WEB/docs');
    await wrapper.get('[data-documents-more]').trigger('click');
    await flush();
    await flush();
    expect(wrapper.findAll('[data-document] a').map((a) => a.text())).toEqual([
      'Launch plan',
      'Spec',
    ]);
    expect(document.activeElement?.textContent).toBe('Spec');
    expect(wrapper.find('[data-documents-more]').exists()).toBe(false);
  });

  it('shows an empty state, and says why when signed out', async () => {
    fakeServer();
    const { wrapper } = await open('/projects/WEB/docs');
    expect(wrapper.text()).toContain('No documents yet');
    mounted!.wrapper.unmount();
    const signedOut = await open('/projects/WEB/docs', { signedIn: false });
    expect(signedOut.wrapper.text()).toContain('Sign in to see them.');
    expect(signedOut.wrapper.find('[data-new-document]').exists()).toBe(false);
  });

  it('creates a document from a title and opens it for writing', async () => {
    const calls = fakeServer({ documents: {} });
    const { wrapper, router } = await open('/projects/WEB/docs');
    await wrapper.get('[data-new-document]').trigger('click');
    await flush();
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain('Enter a title.');
    await wrapper.get('dialog[open] [data-document-title]').setValue('  Launch plan ');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    await flush();
    const [create] = mutations(calls);
    expect(create).toMatchObject({
      name: 'createDocument',
      args: { project_id: 'p1', title: 'Launch plan' },
    });
    expect(create!.args).not.toHaveProperty('body_md');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('document'));
    expect(router.currentRoute.value.params.documentId).toBe(create!.args.document_id);
    await vi.waitFor(() => expect(liveText()).toBe('Created the document Launch plan.'));
  });

  it('keeps the dialog open with a message when creating fails', async () => {
    fakeServer({ replies: [{ status: 422, body: { reason_key: 'project.archived' } }] });
    const { wrapper } = await open('/projects/WEB/docs');
    await wrapper.get('[data-new-document]').trigger('click');
    await flush();
    await wrapper.get('dialog[open] [data-document-title]').setValue('Spec');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    await flush();
    expect(wrapper.get('dialog[open] [role="alert"]').text()).toBe(
      "The document wasn't created. Try again.",
    );
  });

  it('offers no changes in an archived project or to guests', async () => {
    fakeServer();
    const archived = await open('/projects/WEB/docs', {
      records: [project('2026-12-01T00:00:00Z'), ...RECORDS.slice(1)],
    });
    expect(archived.wrapper.find('[data-new-document]').exists()).toBe(false);
    expect(archived.wrapper.text()).toContain('This project is archived');
    archived.wrapper.unmount();
    resetMeForTests();
    fakeServer({ role: 'guest' });
    const guest = await open('/projects/WEB/docs');
    expect(guest.wrapper.find('[data-new-document]').exists()).toBe(false);
  });
});

describe('DocumentView', () => {
  const launch = doc('d1', 'Launch plan', '## Goals\n\nShip **v0**.');

  it('shows the document under a Documents crumb, with its body rendered', async () => {
    fakeServer({ documents: { d1: launch } });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    const crumbs = wrapper.get('nav[aria-label="Breadcrumb"]');
    expect(crumbs.findAll('li').map((li) => li.text())).toEqual([
      'Projects',
      'Website',
      'Documents',
      'Launch plan',
    ]);
    expect(crumbs.findAll('a')[2]!.attributes('href')).toBe('/projects/WEB/docs');
    expect(wrapper.get('.body h3').text()).toBe('Goals');
    expect(wrapper.get('.body strong').text()).toBe('v0');
    expect(document.title).toBe('Launch plan · Website · Meadowboard');
  });

  it('is not found for an unknown document or one of another project', async () => {
    fakeServer({ documents: { d9: doc('d9', 'Elsewhere', '', { project_id: 'p2' }) } });
    const unknown = await open('/projects/WEB/docs/d0');
    expect(unknown.wrapper.text()).toContain('Page not found');
    unknown.wrapper.unmount();
    const other = await open('/projects/WEB/docs/d9');
    expect(other.wrapper.text()).toContain('Page not found');
  });

  it('edits the title and body, sending both with the version it read', async () => {
    const calls = fakeServer({ documents: { d1: launch } });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    await wrapper.get('[data-document-edit]').trigger('click');
    await flush();
    const title = wrapper.get('[data-document-title]');
    expect(document.activeElement).toBe(title.element);
    expect((title.element as HTMLInputElement).value).toBe('Launch plan');
    await title.setValue('Launch plan v2 ');
    await wrapper.get('[data-document-body]').setValue('Ship it.');
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    await flush();
    expect(mutations(calls)).toEqual([
      expect.objectContaining({
        name: 'updateDocument',
        args: {
          document_id: 'd1',
          expected_version: 3,
          fields: { title: 'Launch plan v2', body_md: 'Ship it.' },
        },
      }),
    ]);
    await vi.waitFor(() => expect(liveText()).toBe('Saved the document.'));
    expect(wrapper.find('form.editor').exists()).toBe(false);
  });

  it('sends only what changed, and nothing when nothing did', async () => {
    const calls = fakeServer({ documents: { d1: launch } });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    await wrapper.get('[data-document-edit]').trigger('click');
    await flush();
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    expect(mutations(calls)).toEqual([]);
    expect(wrapper.find('form.editor').exists()).toBe(false);
    await wrapper.get('[data-document-edit]').trigger('click');
    await flush();
    await wrapper.get('[data-document-body]').setValue('Ship it.');
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    await flush();
    expect(mutations(calls)[0]!.args.fields).toEqual({ body_md: 'Ship it.' });
  });

  it('refuses an empty title', async () => {
    const calls = fakeServer({ documents: { d1: launch } });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    await wrapper.get('[data-document-edit]').trigger('click');
    await flush();
    await wrapper.get('[data-document-title]').setValue('  ');
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    expect(wrapper.get('form.editor').text()).toContain('Enter a title.');
    expect(document.activeElement).toBe(wrapper.get('[data-document-title]').element);
    expect(mutations(calls)).toEqual([]);
  });

  it('shows their version after a conflict and keeps the text, then saves on top of it', async () => {
    const calls = fakeServer({
      documents: { d1: launch },
      replies: [
        {
          status: 200,
          body: {
            status: 'conflict',
            reason_key: 'mutation.conflict',
            current: { title: 'Launch plan', body_md: 'Their **words**.', version: 4 },
          },
        },
      ],
    });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    await wrapper.get('[data-document-edit]').trigger('click');
    await flush();
    await wrapper.get('[data-document-body]').setValue('My words.');
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    await flush();
    expect(wrapper.get('form.editor [role="alert"]').text()).toContain(
      'Someone else saved this document',
    );
    expect(wrapper.get('.theirs h2').text()).toBe('Their version: Launch plan');
    expect(wrapper.get('.theirs strong').text()).toBe('words');
    expect((wrapper.get('[data-document-body]').element as HTMLTextAreaElement).value).toBe(
      'My words.',
    );
    await wrapper.get('form.editor').trigger('submit');
    await flush();
    await flush();
    expect(mutations(calls)[1]!.args).toEqual({
      document_id: 'd1',
      expected_version: 4,
      fields: { title: 'Launch plan', body_md: 'My words.' },
    });
  });

  it('opens a new document straight in the editor', async () => {
    fakeServer({ documents: { d1: doc('d1', 'Launch plan', '', { version: 1 }) } });
    const { wrapper, router } = await open('/projects/WEB/docs/d1?edit=1');
    expect(wrapper.find('form.editor').exists()).toBe(true);
    expect(document.activeElement).toBe(wrapper.get('[data-document-title]').element);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it('deletes after confirming and goes back to the documents', async () => {
    const calls = fakeServer({ documents: { d1: launch } });
    const { wrapper, router } = await open('/projects/WEB/docs/d1');
    await wrapper.get('[data-document-delete]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Delete the document Launch plan?');
    const confirm = dialog.findAll('button').find((b) => b.text() === 'Delete document')!;
    await confirm.trigger('click');
    await flush();
    await flush();
    expect(mutations(calls)).toEqual([
      expect.objectContaining({ name: 'deleteDocument', args: { document_id: 'd1' } }),
    ]);
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('documents'));
    await vi.waitFor(() => expect(liveText()).toBe('Deleted the document Launch plan.'));
  });

  it('offers no edit to guests', async () => {
    fakeServer({ documents: { d1: launch }, role: 'guest' });
    const { wrapper } = await open('/projects/WEB/docs/d1');
    expect(wrapper.find('[data-document-edit]').exists()).toBe(false);
    expect(wrapper.find('[data-document-delete]').exists()).toBe(false);
  });
});
