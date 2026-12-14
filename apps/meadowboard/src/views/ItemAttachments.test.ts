import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const item = {
  kind: 'item',
  record: { id: 'i1', project_id: 'p1', number: 7, title: 'Write copy', rank: 'a', version: 4 },
};
const attachment = (id: string, url: string, name: string, created_at: string) => ({
  kind: 'attachment',
  record: { id, item_id: 'i1', url, name, created_by_actor_id: 'a1', created_at },
});
const records = [
  project(null),
  item,
  attachment('f2', 'https://files.example/later.pdf', 'Later', '2026-11-30T10:00:00Z'),
  attachment('f1', 'https://files.example/brief.pdf', 'Brief', '2026-11-30T09:00:00Z'),
  attachment('f3', 'javascript:alert(1)', 'Sneaky', '2026-11-30T11:00:00Z'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const section = (wrapper: Wrapper) => wrapper.get('section.attachments');
async function openForm(wrapper: Wrapper) {
  await section(wrapper).get('[data-attachment-start]').trigger('click');
  await flush();
}

describe('Item attachments', () => {
  it('lists attachments oldest first, and links only https addresses', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    const rows = section(wrapper).findAll('li');
    expect(rows.map((row) => row.get('.target').text().replace(/\s+/g, ' '))).toEqual([
      'Brief files.example',
      'Later files.example',
      'Sneaky',
    ]);
    expect(rows[0]!.get('a').attributes()).toMatchObject({
      href: 'https://files.example/brief.pdf',
      rel: 'noopener noreferrer',
    });
    expect(rows[2]!.find('a').exists()).toBe(false);
    wrapper.unmount();
  });

  it('adds an attachment named after the file when no name is given', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project(null), item],
    });
    await openForm(wrapper);
    await section(wrapper)
      .get('[data-field="url"]')
      .setValue('https://files.example/a/Q3%20plan.pdf');
    await section(wrapper).get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      [
        'addAttachment',
        expect.objectContaining({
          item_id: 'i1',
          url: 'https://files.example/a/Q3%20plan.pdf',
          name: 'Q3 plan.pdf',
        }),
      ],
    ]);
    expect(section(wrapper).get('li').text()).toContain('Q3 plan.pdf');
    expect((section(wrapper).get('[data-field="url"]').element as HTMLInputElement).value).toBe('');
    wrapper.unmount();
  });

  it.each([
    ['', 'Enter the link to the file.'],
    ['http://files.example/a.pdf', 'Enter a full address that starts with https://.'],
  ])('refuses %j', async (url, message) => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project(null), item],
    });
    await openForm(wrapper);
    await section(wrapper).get('[data-field="url"]').setValue(url);
    await section(wrapper).get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(section(wrapper).text()).toContain(message);
    expect(document.activeElement).toBe(section(wrapper).get('[data-field="url"]').element);
    wrapper.unmount();
  });

  it('removes an attachment and focuses the next Remove button', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/items/i1', records });
    await section(wrapper).findAll('[data-attachment-remove]')[0]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['removeAttachment', { attachment_id: 'f1' }],
    ]);
    const remaining = section(wrapper).findAll('[data-attachment-remove]');
    expect(remaining).toHaveLength(2);
    expect(document.activeElement).toBe(remaining[0]!.element);
    wrapper.unmount();
  });

  it('keeps the add form folded behind Add attachment, and Cancel folds it again', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    expect(section(wrapper).find('form').exists()).toBe(false);
    const start = section(wrapper).get('[data-attachment-start]');
    expect(start.text()).toBe('Add attachment');
    await openForm(wrapper);
    expect(document.activeElement).toBe(section(wrapper).get('[data-field="url"]').element);
    await section(wrapper).get('[data-field="url"]').setValue('https://files.example/x.pdf');
    const cancel = section(wrapper)
      .findAll('form button')
      .find((b) => b.text() === 'Cancel')!;
    await cancel.trigger('click');
    await flush();
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(document.activeElement).toBe(section(wrapper).get('[data-attachment-start]').element);
    await openForm(wrapper);
    expect((section(wrapper).get('[data-field="url"]').element as HTMLInputElement).value).toBe('');
    wrapper.unmount();
  });

  it('moves focus to Add attachment when the last attachment is removed', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project(null), item, records[2]!],
    });
    await section(wrapper).get('[data-attachment-remove]').trigger('click');
    await flush();
    // With no attachments left the section folds to its Add attachment button.
    expect(section(wrapper).classes()).toContain('compact');
    expect(section(wrapper).text()).toBe('Add attachment');
    expect(document.activeElement).toBe(section(wrapper).get('[data-attachment-start]').element);
    wrapper.unmount();
  });

  it('offers no changes in an archived project', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [project('2026-11-01T00:00:00Z'), item, records[2]!],
    });
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(section(wrapper).findAll('button')).toEqual([]);
    wrapper.unmount();
  });
});
