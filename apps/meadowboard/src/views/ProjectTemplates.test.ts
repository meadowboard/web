import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const RECORDS = [
  {
    kind: 'project',
    record: {
      id: 'p1',
      key: 'WEB',
      name: 'Website',
      archived_at: null,
      estimate_scale: 'fibonacci',
    },
  },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ana' } },
];

const template = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  project_id: 'p1',
  name,
  title: '',
  body_md: '',
  priority: 0,
  estimate: null,
  status_id: null,
  assignee_actor_id: null,
  label_ids: [],
  version: 1,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  ...extra,
});

type Call = { path: string; body?: { name: string; args: Record<string, unknown> } };

function fakeServer(options: { reject?: string; offline?: boolean } = {}) {
  const calls: Call[] = [];
  const templates = [
    template('t1', 'Bug report', { title: 'Bug:', label_ids: ['l1'], priority: 2 }),
    template('t2', 'Chore'),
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
      calls.push({ path, body });
      if (options.offline) throw new TypeError('offline');
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/projects/p1/templates') return json({ templates });
      if (url.pathname === '/v1/me') return json({ actor_id: 'me', role: 'member' });
      if (url.pathname === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        const args = body.args;
        if (body.name === 'createItemTemplate')
          templates.push(template(args.item_template_id, args.name, args));
        if (body.name === 'updateItemTemplate')
          Object.assign(
            templates.find((x) => x.id === args.item_template_id)!,
            args.fields,
          );
        if (body.name === 'deleteItemTemplate')
          templates.splice(
            templates.findIndex((x) => x.id === args.item_template_id),
            1,
          );
        return json({ status: 'applied', seq: 3 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

let mounted: { unmount: () => void } | undefined;

async function open() {
  const result = await mountApp({
    path: '/projects/WEB/settings',
    records: RECORDS as never[],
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

const section = () =>
  [...document.querySelectorAll('section')].find(
    (s) => s.querySelector('h2')?.textContent === 'Templates',
  )!;
const names = () => [...section().querySelectorAll('.template .name')].map((n) => n.textContent);
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const sent = (calls: Call[], name: string) =>
  calls.filter((c) => c.body?.name === name).map((c) => c.body!.args);
const templateForm = () =>
  document.querySelector('[data-template-name]')!.closest('form') as HTMLFormElement;
const dialog = () => [...document.querySelectorAll('dialog')].find((d) => d.open)!;

async function choose(name: string, action: string) {
  const button = [...section().querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === `Actions for the template ${name}`,
  )!;
  button.click();
  await flush();
  const item = [...document.querySelectorAll('[role="menuitem"]')].find(
    (i) => i.textContent?.trim() === action,
  ) as HTMLElement;
  item.click();
  await flush();
}

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

describe('project templates', () => {
  it('lists the templates with what they set', async () => {
    fakeServer();
    await open();
    expect(names()).toEqual(['Bug report', 'Chore']);
    expect(section().querySelector('.template .details')?.textContent).toBe(
      'Title starts as “Bug:” · 1 label',
    );
  });

  it('creates a template', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('[data-template-new]').trigger('click');
    await flush();
    await wrapper.get('[data-template-name]').setValue(' Release checklist ');
    await wrapper.get('[data-template-title]').setValue('Release ');
    await wrapper.get('[data-template-body]').setValue('- [ ] Notes\n- [ ] Tag');
    await wrapper.get('[data-template-priority]').setValue('3');
    await wrapper.get('[data-template-estimate]').setValue('5');
    await wrapper.get('[data-template-status]').setValue('s1');
    await wrapper.get('[data-template-assignee]').setValue('me');
    await wrapper.get(`dialog input[type="checkbox"]`).setValue(true);
    templateForm().requestSubmit();
    await flush();
    await flush();
    expect(sent(calls, 'createItemTemplate')).toEqual([
      {
        item_template_id: expect.any(String),
        project_id: 'p1',
        name: 'Release checklist',
        title: 'Release',
        body_md: '- [ ] Notes\n- [ ] Tag',
        priority: 3,
        estimate: 5,
        status_id: 's1',
        assignee_actor_id: 'me',
        label_ids: ['l1'],
      },
    ]);
    await vi.waitFor(() => expect(live()).toBe('Created the template Release checklist.'));
    expect(names()).toEqual(['Bug report', 'Chore', 'Release checklist']);
  });

  it('edits a template, sending only what changed', async () => {
    const calls = fakeServer();
    await open();
    await choose('Bug report', 'Edit');
    expect((dialog().querySelector('[data-template-title]') as HTMLInputElement).value).toBe(
      'Bug:',
    );
    const priority = dialog().querySelector('[data-template-priority]') as HTMLSelectElement;
    expect(priority.value).toBe('2');
    priority.value = '1';
    priority.dispatchEvent(new Event('change'));
    dialog().querySelector('form')!.requestSubmit();
    await flush();
    await flush();
    expect(sent(calls, 'updateItemTemplate')).toEqual([
      { item_template_id: 't1', fields: { priority: 1 } },
    ]);
    await vi.waitFor(() => expect(live()).toBe('Saved the template Bug report.'));
  });

  it('refuses a name another template has', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('[data-template-new]').trigger('click');
    await wrapper.get('[data-template-name]').setValue('chore');
    templateForm().requestSubmit();
    await flush();
    expect(sent(calls, 'createItemTemplate')).toEqual([]);
    const field = wrapper.get('[data-template-name]');
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field.element);
  });

  it('says why the server refused', async () => {
    fakeServer({ reject: 'item_template.limit_reached' });
    const { wrapper } = await open();
    await wrapper.get('[data-template-new]').trigger('click');
    await wrapper.get('[data-template-name]').setValue('New one');
    templateForm().requestSubmit();
    await flush();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      'A project can have at most 100 templates. Delete one to add another.',
    );
  });

  it('deletes a template after asking', async () => {
    const calls = fakeServer();
    await open();
    await choose('Bug report', 'Delete');
    expect(dialog().textContent).toContain('Items created from it stay as they are.');
    [...dialog().querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Delete template')!
      .click();
    await flush();
    await flush();
    expect(sent(calls, 'deleteItemTemplate')).toEqual([{ item_template_id: 't1' }]);
    expect(names()).toEqual(['Chore']);
    await vi.waitFor(() => expect(live()).toBe('Deleted the template Bug report.'));
  });

  it('says so when the server can’t be reached', async () => {
    fakeServer({ offline: true });
    const { wrapper } = await open();
    expect(section().textContent).toContain("Templates can't be loaded");
    expect(wrapper.find('[data-template-new]').exists()).toBe(false);
  });
});
