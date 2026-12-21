import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const status = (id: string, category: string, position: number) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key: `status.${category}`, name: null, category, position },
});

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
  status('s1', 'backlog', 0),
  status('s2', 'todo', 1),
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
  { kind: 'label', record: { id: 'l2', project_id: 'p1', name: 'UI', color: 'blue' } },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ben' } },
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

function fakeServer(templates: unknown[] | 'offline') {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(String(input), 'https://acme.test');
      if (url.pathname === '/v1/projects/p1/templates') {
        if (templates === 'offline') throw new TypeError('offline');
        return new Response(JSON.stringify({ templates }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.pathname === '/v1/me')
        return new Response(JSON.stringify({ actor_id: 'me', role: 'member' }), {
          headers: { 'content-type': 'application/json' },
        });
      return new Response(null, { status: 404 });
    }),
  );
}

let mounted: { unmount: () => void } | undefined;

async function openDialog(signedIn = true) {
  const result = await mountApp({
    path: '/projects/WEB',
    records: RECORDS as never[],
    ...(signedIn
      ? {
          account: {
            account: { host: 'acme.test', actorId: 'me' },
            signOut: async () => 'signed-out',
          } as never,
        }
      : {}),
  });
  mounted = result.wrapper;
  const button = result.wrapper
    .findAll('button')
    .find((b) => b.attributes('aria-keyshortcuts') === 'C');
  await button!.trigger('click');
  await flush();
  return result;
}

const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

const BUG = template('t1', 'Bug report', {
  title: 'Bug: ',
  body_md: '## Steps\n\n## Expected',
  priority: 2,
  estimate: 3,
  status_id: 's2',
  assignee_actor_id: 'a2',
  label_ids: ['l1', 'gone'],
});

describe('New item from a template', () => {
  it('offers the project’s templates and fills in the fields from one', async () => {
    fakeServer([BUG, template('t2', 'Chore')]);
    const { wrapper, engine } = await openDialog();
    const select = wrapper.get('[data-new-item-template]');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'No template',
      'Bug report',
      'Chore',
    ]);
    await select.setValue('t1');
    await flush();
    await vi.waitFor(() => expect(live()).toBe('Filled in from the template Bug report.'));
    const dialog = wrapper.get('dialog');
    expect((dialog.find('input.mb-text-field__input').element as HTMLInputElement).value).toBe(
      'Bug: ',
    );
    expect((dialog.get('[data-new-item-body]').element as HTMLTextAreaElement).value).toBe(
      '## Steps\n\n## Expected',
    );
    expect(dialog.find('[id$="-estimate"]').exists()).toBe(true);

    await dialog.find('input.mb-text-field__input').setValue('Bug: login fails');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'createItem',
      args: {
        title: 'Bug: login fails',
        body_md: '## Steps\n\n## Expected',
        status_id: 's2',
        priority: 2,
        estimate: 3,
        assignee_actor_id: 'a2',
        label_ids: ['l1'],
      },
    });
  });

  it('keeps a typed title when the template has none', async () => {
    fakeServer([template('t2', 'Chore', { priority: 4 })]);
    const { wrapper, engine } = await openDialog();
    await wrapper.find('dialog input.mb-text-field__input').setValue('Rotate the keys');
    await wrapper.get('[data-new-item-template]').setValue('t2');
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)?.args).toMatchObject({
      title: 'Rotate the keys',
      priority: 4,
    });
    expect(engine.pendingMutations.at(-1)?.args).not.toHaveProperty('estimate');
    expect(engine.pendingMutations.at(-1)?.args).not.toHaveProperty('body_md');
  });

  it('leaves out an estimate the project’s scale no longer allows', async () => {
    fakeServer([template('t3', 'Odd', { estimate: 4 })]);
    const { wrapper } = await openDialog();
    await wrapper.get('[data-new-item-template]').setValue('t3');
    await flush();
    expect(wrapper.find('dialog [id$="-estimate"]').exists()).toBe(false);
  });

  it('sends a description typed without a template', async () => {
    fakeServer([]);
    const { wrapper, engine } = await openDialog();
    expect(wrapper.find('[data-new-item-template]').exists()).toBe(false);
    await wrapper.find('dialog input.mb-text-field__input').setValue('Write the post');
    await wrapper.get('[data-new-item-body]').setValue('  Draft in the doc.  ');
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)?.args).toMatchObject({ body_md: 'Draft in the doc.' });
  });

  it('offers no templates offline or without a server', async () => {
    fakeServer('offline');
    const { wrapper } = await openDialog();
    expect(wrapper.find('[data-new-item-template]').exists()).toBe(false);
    mounted?.unmount();
    fakeServer([BUG]);
    const local = await openDialog(false);
    expect(local.wrapper.find('[data-new-item-template]').exists()).toBe(false);
  });
});
