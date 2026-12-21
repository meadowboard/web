import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const labels = [
  { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red', version: 2 },
  { id: 'l2', project_id: 'p1', name: 'Accessibility', color: 'purple', version: 1 },
  { id: 'l3', project_id: 'p2', name: 'Elsewhere', color: 'blue', version: 1 },
].map((record) => ({ kind: 'label', record }));
const items = [
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', title: 'Fix', label_ids: ['l1'], version: 4 },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = (archived_at: string | null = null) =>
  mountApp({
    path: '/projects/WEB/settings',
    records: [project(archived_at), ...labels, ...items],
  });

const rows = (wrapper: Wrapper) =>
  wrapper.findAll('.list li').map((li) => li.get('.name').text().replace(/\s+/g, ' '));

async function clickButton(wrapper: Wrapper, name: string) {
  const button = wrapper.findAll('button').find((b) => b.text().replace(/\s+/g, ' ') === name);
  if (!button) throw new Error(`No button ${name}`);
  await button.trigger('click');
  await flush();
}

/** Opens the More menu of a row by its accessible name and picks an action. */
async function choose(wrapper: Wrapper, name: string, action: string) {
  await clickButton(wrapper, `Actions for ${name}`);
  const item = wrapper.findAll('[role="menuitem"]').find((i) => i.text() === action);
  if (!item) throw new Error(`No menu item ${action}`);
  await item.trigger('click');
  await flush();
}

describe('ProjectSettingsView', () => {
  it("lists the project's labels by name with their colour, under a Settings crumb", async () => {
    const { wrapper } = await open();
    expect(rows(wrapper)).toEqual(['Accessibility Purple', 'Bug Red']);
    const crumbs = wrapper.get('nav[aria-label="Breadcrumb"]');
    expect(crumbs.findAll('li').map((li) => li.text())).toEqual([
      'Projects',
      'Website',
      'Settings',
    ]);
    expect(crumbs.get('h1').text()).toBe('Settings');
    expect(wrapper.find('nav[aria-label="Views"]').exists()).toBe(false);
    expect(document.title).toBe('Settings · Website · Meadowboard');
    wrapper.unmount();
  });

  it('creates a label with the chosen colour', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'New label');
    await wrapper.get('dialog[open] input:not([type="radio"])').setValue(' Design ');
    await wrapper.get('dialog[open] input[value="teal"]').setValue(true);
    await wrapper.get('dialog[open] textarea').setValue('Looks and layout');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createLabel',
      args: { project_id: 'p1', name: 'Design', color: 'teal', description: 'Looks and layout' },
    });
    expect(rows(wrapper)).toEqual(['Accessibility Purple', 'Bug Red', 'Design Teal']);
    wrapper.unmount();
  });

  it('rejects an empty name and a name the project already uses, ignoring case', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'New label');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain('Enter a name.');
    await wrapper.get('dialog[open] input:not([type="radio"])').setValue('bug');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      'This project already has a label called bug.',
    );
    expect(document.activeElement).toBe(
      wrapper.get('dialog[open] input:not([type="radio"])').element,
    );
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('edits a label, sending only the changed fields', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Bug', 'Edit');
    const name = wrapper.get('dialog[open] input:not([type="radio"])');
    expect((name.element as HTMLInputElement).value).toBe('Bug');
    expect(
      (wrapper.get('dialog[open] input[value="red"]').element as HTMLInputElement).checked,
    ).toBe(true);
    await wrapper.get('dialog[open] input[value="orange"]').setValue(true);
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateLabel',
      args: { label_id: 'l1', fields: { color: 'orange' } },
    });
    expect(engine.pendingMutations[0]?.args.fields).not.toHaveProperty('name');
    expect(rows(wrapper)).toEqual(['Accessibility Purple', 'Bug Orange']);
    wrapper.unmount();
  });

  it('describes a label, shows the description, and clears it', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Bug', 'Edit');
    const field = () => wrapper.get('dialog[open] textarea');
    expect(wrapper.get(`label[for="${field().attributes('id')}"]`).text()).toBe('Description');
    await field().setValue('x'.repeat(501));
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(field().attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field().element);
    expect(engine.pendingMutations).toEqual([]);
    await field().setValue(' Something is broken ');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]!.args).toEqual({
      label_id: 'l1',
      fields: { description: 'Something is broken' },
    });
    expect(wrapper.get('.list .label-description').text()).toBe('Something is broken');
    await choose(wrapper, 'Bug', 'Edit');
    expect((field().element as HTMLTextAreaElement).value).toBe('Something is broken');
    await field().setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[1]!.args).toEqual({
      label_id: 'l1',
      fields: { description: '' },
    });
    expect(wrapper.find('.list .label-description').exists()).toBe(false);
    wrapper.unmount();
  });

  it('deletes a label after confirming, removes it from items and moves focus on', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Accessibility', 'Delete');
    const dialog = wrapper.findAll('dialog').find((d) => d.text().includes('Delete the label'))!;
    expect(document.activeElement?.textContent?.trim()).toBe('Keep label');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Delete label')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'deleteLabel',
      args: { label_id: 'l2' },
    });
    expect(rows(wrapper)).toEqual(['Bug Red']);
    expect(document.activeElement?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Actions for Bug',
    );

    await choose(wrapper, 'Bug', 'Delete');
    const again = wrapper.findAll('dialog').find((d) => d.text().includes('Delete the label'))!;
    await again
      .findAll('button')
      .find((b) => b.text() === 'Delete label')!
      .trigger('click');
    await flush();
    expect(engine.get('item', 'i1')).toMatchObject({ label_ids: [], version: 4 });
    expect(wrapper.text()).toContain('This project has no labels yet.');
    expect(document.activeElement?.textContent?.trim()).toBe('New label');
    wrapper.unmount();
  });

  it('shows labels read-only for an archived project', async () => {
    const { wrapper } = await open('2026-01-01T00:00:00Z');
    expect(rows(wrapper)).toEqual(['Accessibility Purple', 'Bug Red']);
    expect(wrapper.text()).toContain("This project is archived, so its labels can't be changed.");
    expect(wrapper.findAll('button').map((b) => b.text())).not.toContain('New label');
    expect(wrapper.find('.list [aria-haspopup="menu"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("links to the project's automations", async () => {
    const { wrapper } = await open();
    const section = wrapper.get('section[aria-labelledby="settings-automations"]');
    expect(section.get('h2').text()).toBe('Automations');
    expect(section.get('a').text()).toBe('Automations for Website');
    expect(section.get('a').attributes('href')).toBe('/automations?project=WEB');
    wrapper.unmount();
  });

  it('shows not found for an unknown project', async () => {
    const { wrapper } = await mountApp({ path: '/projects/NOPE/settings', records: [project()] });
    expect(wrapper.get('h1').text()).toBe('Page not found');
    wrapper.unmount();
  });

  it('renames the project, trimming the name, and shows the key as fixed', async () => {
    const { wrapper, engine } = await open();
    const details = wrapper.get('section[aria-labelledby="settings-details"]');
    expect(details.text()).toContain('The key WEB prefixes item numbers');
    const input = details.get('input');
    expect((input.element as HTMLInputElement).value).toBe('Website');
    await input.setValue('  Marketing site ');
    await details.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateProject',
      args: { project_id: 'p1', fields: { name: 'Marketing site' } },
    });
    expect(wrapper.get('nav[aria-label="Breadcrumb"] li:nth-child(2) a').text()).toBe(
      'Marketing site',
    );
    wrapper.unmount();
  });

  it('rejects an empty project name and queues nothing for an unchanged one', async () => {
    const { wrapper, engine } = await open();
    const details = wrapper.get('section[aria-labelledby="settings-details"]');
    await details.get('input').setValue('   ');
    await details.get('form').trigger('submit');
    await flush();
    expect(details.text()).toContain('Enter a name.');
    expect(document.activeElement).toBe(details.get('input').element);
    await details.get('input').setValue('Website');
    await details.get('form').trigger('submit');
    await flush();
    expect(details.text()).not.toContain('Enter a name.');
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('archives after confirming, then restores, keeping focus in the section', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'Archive project');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Archive Website?');
    expect(document.activeElement?.textContent?.trim()).toBe('Keep active');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Archive project')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'archiveProject',
      args: { project_id: 'p1' },
    });
    expect(engine.get('project', 'p1')?.archived_at).toEqual(expect.any(String));
    expect(wrapper.get('.top-bar').text()).toContain('Archived');
    expect(wrapper.find('.list [aria-haspopup="menu"]').exists()).toBe(false);
    expect(
      wrapper.get('section[aria-labelledby="settings-details"] input').attributes(),
    ).toHaveProperty('readonly');
    expect(document.activeElement?.textContent?.trim()).toBe('Restore project');

    await clickButton(wrapper, 'Restore project');
    expect(engine.pendingMutations[1]).toMatchObject({
      name: 'unarchiveProject',
      args: { project_id: 'p1' },
    });
    expect(engine.get('project', 'p1')?.archived_at).toBeNull();
    expect(wrapper.get('.top-bar').text()).not.toContain('Archived');
    expect(document.activeElement?.textContent?.trim()).toBe('Archive project');
    wrapper.unmount();
  });

  describe('team', () => {
    const teams = [
      { kind: 'team', record: { id: 't2', name: 'Web', member_actor_ids: [] } },
      { kind: 'team', record: { id: 't1', name: 'Platform', member_actor_ids: [] } },
    ];
    const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    it('moves the project into a team and out again', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project(), ...teams] as never[],
      });
      const select = wrapper.get('[data-project-team]');
      expect(select.findAll('option').map((o) => o.text())).toEqual(['No team', 'Platform', 'Web']);
      expect((select.element as HTMLSelectElement).value).toBe('');
      await select.setValue('t1');
      await flush();
      expect(engine.pendingMutations[0]).toMatchObject({
        name: 'updateProject',
        args: { project_id: 'p1', fields: { team_id: 't1' } },
      });
      await vi.waitFor(() => expect(liveText()).toBe('Moved Website to the team Platform.'));
      await select.setValue('');
      await flush();
      expect(engine.pendingMutations[1]).toMatchObject({
        args: { project_id: 'p1', fields: { team_id: null } },
      });
      await vi.waitFor(() => expect(liveText()).toBe('Took Website out of its team.'));
      wrapper.unmount();
    });

    it('is read-only in an archived project', async () => {
      const { wrapper } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project('2026-01-01T00:00:00Z'), ...teams] as never[],
      });
      expect(wrapper.get('[data-project-team]').attributes('disabled')).toBeDefined();
      wrapper.unmount();
    });
  });

  describe('icon', () => {
    const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    it('sets one emoji as the icon, refuses text and clears it', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project()],
      });
      const input = wrapper.get('[data-project-icon]');
      expect(wrapper.get(`label[for="${input.attributes('id')}"]`).text()).toBe('Icon');
      await input.setValue('rocket');
      await flush();
      expect(input.attributes('aria-invalid')).toBe('true');
      const errorId = input.attributes('aria-describedby')!.split(' ')[0]!;
      expect(document.getElementById(errorId)?.textContent).toBe(
        'Enter a single emoji, or leave it empty.',
      );
      expect(engine.pendingMutations).toEqual([]);

      await input.setValue('🚀');
      await flush();
      expect(input.attributes('aria-invalid')).toBeUndefined();
      await vi.waitFor(() => expect(liveText()).toBe("The project's icon is now 🚀."));
      // A flag is one emoji made of two characters.
      await input.setValue('🇨🇿');
      await flush();
      await input.setValue('');
      await flush();
      expect(engine.pendingMutations.map((m) => m.args)).toEqual([
        { project_id: 'p1', fields: { icon: '🚀' } },
        { project_id: 'p1', fields: { icon: '🇨🇿' } },
        { project_id: 'p1', fields: { icon: null } },
      ]);
      await vi.waitFor(() => expect(liveText()).toBe("Removed the project's icon."));
      wrapper.unmount();
    });

    it('refuses two emoji', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project()],
      });
      await wrapper.get('[data-project-icon]').setValue('🚀🚀');
      await flush();
      expect(wrapper.get('[data-project-icon]').attributes('aria-invalid')).toBe('true');
      expect(engine.pendingMutations).toEqual([]);
      wrapper.unmount();
    });
  });

  describe('plan', () => {
    const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    it('switches the method, showing older projects as Scrum when they use cycles', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [{ kind: 'project', record: { ...project().record, features: ['cycles'] } }],
      });
      const checked = () =>
        wrapper.findAll('input[data-method]').find((r) => (r.element as HTMLInputElement).checked);
      expect(checked()?.attributes('data-method')).toBe('scrum');
      expect(wrapper.get('fieldset.methods legend').text()).toBe('How the project works');
      await wrapper.get('input[data-method="relay"]').setValue(true);
      await flush();
      expect(engine.pendingMutations.map((m) => m.args)).toEqual([
        { project_id: 'p1', fields: { method: 'relay' } },
      ]);
      await vi.waitFor(() => expect(liveText()).toBe('The project now works as Relay.'));
      expect(checked()?.attributes('data-method')).toBe('relay');
      wrapper.unmount();
    });

    it('sets the state and the estimate scale', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project()],
      });
      const state = wrapper.get('[data-project-state]');
      expect(wrapper.get(`label[for="${state.attributes('id')}"]`).text()).toBe('State');
      expect(state.findAll('option').map((o) => o.text())).toEqual([
        'Planned',
        'Active',
        'Paused',
        'Completed',
        'Cancelled',
      ]);
      expect((state.element as HTMLSelectElement).value).toBe('active');
      await state.setValue('paused');
      await flush();
      await vi.waitFor(() => expect(liveText()).toBe('State set to Paused.'));
      const scale = wrapper.get('[data-project-scale]');
      expect((scale.element as HTMLSelectElement).value).toBe('points');
      await scale.setValue('tshirt');
      await flush();
      expect(engine.pendingMutations.map((m) => m.args)).toEqual([
        { project_id: 'p1', fields: { state: 'paused' } },
        { project_id: 'p1', fields: { estimate_scale: 'tshirt' } },
      ]);
      await vi.waitFor(() =>
        expect(liveText()).toBe('Estimate scale set to T-shirt sizes (XS to XXL).'),
      );
      wrapper.unmount();
    });

    it('sets and clears the planned dates, refusing a target before the start', async () => {
      const { wrapper, engine } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project()],
      });
      const start = wrapper.get('input[id$="-starts_on"]');
      const target = wrapper.get('input[id$="-target_on"]');
      expect(wrapper.get('fieldset.dates legend').text()).toBe('Planned dates');
      await start.setValue('2027-01-10');
      await flush();
      expect(target.attributes('min')).toBe('2027-01-10');
      await target.setValue('2027-01-05');
      await flush();
      expect(target.attributes('aria-invalid')).toBe('true');
      expect(wrapper.get(`#${target.attributes('aria-describedby')}`).text()).toBe(
        "The target date can't be before the start date.",
      );
      await target.setValue('2027-03-31');
      await flush();
      expect(target.attributes('aria-invalid')).toBeUndefined();
      await start.setValue('');
      await flush();
      expect(engine.pendingMutations.map((m) => m.args)).toEqual([
        { project_id: 'p1', fields: { starts_on: '2027-01-10' } },
        { project_id: 'p1', fields: { target_on: '2027-03-31' } },
        { project_id: 'p1', fields: { starts_on: null } },
      ]);
      await vi.waitFor(() => expect(liveText()).toBe('Planned start removed.'));
      wrapper.unmount();
    });

    it('is read-only in an archived project', async () => {
      const { wrapper } = await mountApp({
        path: '/projects/WEB/settings',
        records: [project('2026-01-01T00:00:00Z')],
      });
      expect(wrapper.get('[data-project-state]').attributes('disabled')).toBeDefined();
      expect(wrapper.get('[data-project-scale]').attributes('disabled')).toBeDefined();
      expect(wrapper.get('input[id$="-target_on"]').attributes('disabled')).toBeDefined();
      wrapper.unmount();
    });
  });
});

describe('label groups', () => {
  const grouped = [
    { id: 'g1', project_id: 'p1', name: 'Platform', color: 'blue', version: 1 },
    { id: 'l4', project_id: 'p1', name: 'iOS', color: 'gray', parent_label_id: 'g1', version: 1 },
  ].map((record) => ({ kind: 'label', record }));
  const openGrouped = () =>
    mountApp({
      path: '/projects/WEB/settings',
      records: [project(), ...labels, ...grouped, ...items],
    });
  const groupSelect = (wrapper: Wrapper) =>
    wrapper.get<HTMLSelectElement>('dialog[open] select[data-label-group]');

  it('nests the labels of a group under it', async () => {
    const { wrapper } = await openGrouped();
    expect(rows(wrapper)).toEqual(['Accessibility Purple', 'Bug Red', 'Platform Blue', 'iOS Grey']);
    const children = wrapper.get('ul.children');
    expect(children.attributes('aria-label')).toBe('Labels in Platform');
    expect(children.findAll('li').map((li) => li.get('.name').text())).toEqual(['iOS Grey']);
    wrapper.unmount();
  });

  it('creates a label in a group, offering only top-level labels no item carries', async () => {
    const { wrapper, engine } = await openGrouped();
    await clickButton(wrapper, 'New label');
    expect(
      groupSelect(wrapper)
        .findAll('option')
        .map((o) => o.text()),
    ).toEqual(['No group', 'Accessibility', 'Platform']);
    await wrapper.get('dialog[open] input:not([type="radio"])').setValue('Android');
    await groupSelect(wrapper).setValue('g1');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createLabel',
      args: { project_id: 'p1', name: 'Android', parent_label_id: 'g1' },
    });
    expect(rows(wrapper)).toEqual([
      'Accessibility Purple',
      'Bug Red',
      'Platform Blue',
      'Android Grey',
      'iOS Grey',
    ]);
    wrapper.unmount();
  });

  it('moves a label out of its group', async () => {
    const { wrapper, engine } = await openGrouped();
    await choose(wrapper, 'iOS', 'Edit');
    expect(groupSelect(wrapper).element.value).toBe('g1');
    await groupSelect(wrapper).setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateLabel',
      args: { label_id: 'l4', fields: { parent_label_id: null } },
    });
    wrapper.unmount();
  });

  it('keeps a group with labels in it top-level', async () => {
    const { wrapper } = await openGrouped();
    await choose(wrapper, 'Platform', 'Edit');
    expect(groupSelect(wrapper).element.disabled).toBe(true);
    const hint = wrapper.get(`#${groupSelect(wrapper).attributes('aria-describedby')}`);
    expect(hint.text()).toBe(
      'This label is a group with labels in it, so it stays at the top level.',
    );
    wrapper.unmount();
  });
});
