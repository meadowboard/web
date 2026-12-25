import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const release = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  kind: 'release',
  record: {
    id,
    project_id: 'p1',
    name,
    description_md: '',
    starts_on: null,
    target_on: null,
    released_at: null,
    version: 1,
    ...extra,
  },
});
const statuses = (
  [
    ['s1', 'todo'],
    ['s2', 'done'],
    ['s3', 'cancelled'],
  ] as const
).map(([id, category], position) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key: `status.${category}`, name: null, category, position },
}));
const item = (id: string, release_id: string, status_id: string) => ({
  kind: 'item',
  record: { id, project_id: 'p1', title: id, release_id, status_id, version: 1 },
});

const RELEASES = [
  release('r2', '1.1', { target_on: '2027-02-01' }),
  release('r1', '1.0', { target_on: '2026-12-20' }),
  release('r3', 'Someday'),
  release('r0', '0.9', { released_at: '2026-11-02T10:00:00Z' }),
  {
    ...release('rx', 'Elsewhere'),
    record: { ...release('rx', 'Elsewhere').record, project_id: 'p2' },
  },
];
const ITEMS = [item('i1', 'r1', 's1'), item('i2', 'r1', 's2'), item('i3', 'r1', 's3')];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = (records: unknown[] = [...RELEASES, ...ITEMS], archived_at: string | null = null) =>
  mountApp({
    path: '/projects/WEB/releases',
    records: [project(archived_at), ...statuses, ...(records as never[])],
  });

const names = (wrapper: Wrapper, group: string) =>
  wrapper
    .findAll('section.group')
    .find((s) => s.get('h2').text().startsWith(group))
    ?.findAll('h3')
    .map((h) => h.text());

async function clickButton(wrapper: Wrapper, name: string) {
  const button = wrapper
    .findAll('button')
    .filter((b) => !b.element.closest('dialog:not([open])'))
    .find((b) => b.text().replace(/\s+/g, ' ') === name);
  if (!button) throw new Error(`No button ${name}`);
  await button.trigger('click');
  await flush();
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('ReleasesView', () => {
  it('adds a release to favourites, and the sidebar link brings focus back to it', async () => {
    const { wrapper, engine } = await open();
    const star = wrapper.get('[data-release="r0"]').get('button[aria-pressed]');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setFavorites',
      args: { favorites: [{ kind: 'release', id: 'r0' }] },
    });
    const link = wrapper
      .get('header nav[aria-label="Main"]')
      .findAll('section')
      .find((s) => s.get('h2').text() === 'Favourites')!
      .get('a');
    expect(link.text().replace(/\s+/g, ' ')).toBe('WEB 0.9');
    expect(link.attributes('href')).toBe('/projects/WEB/releases?release=r0');
    const chart = wrapper.get('[data-release="r0"] a.chart-link');
    expect(chart.attributes('aria-label')).toBe('Burn-up chart for 0.9');
    expect(chart.attributes('href')).toBe('/projects/WEB/insights?release=r0');
    wrapper.unmount();
  });

  it('puts focus on the release a link names', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/releases?release=r0',
      records: [project(), ...statuses, ...RELEASES, ...ITEMS],
    });
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(wrapper.get('[data-release="r0"] h3').element),
    );
    wrapper.unmount();
  });

  it('lists unreleased releases by target date and released ones newest first', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('h1').text()).toBe('Releases');
    expect(document.title).toBe('Releases · Website · Meadowboard');
    expect(names(wrapper, 'Unreleased')).toEqual(['1.0', '1.1', 'Someday']);
    expect(names(wrapper, 'Released')).toEqual(['0.9']);
    const meta = wrapper.findAll('.release .meta').map((m) => m.text().replace(/\s+/g, ' '));
    expect(meta).toContain('Released Nov 2, 2026');
    expect(meta).toContain('No target date');
    wrapper.unmount();
  });

  it("shows each release's progress as text and as a progress bar", async () => {
    const { wrapper } = await open();
    const row = wrapper.get('[data-release="r1"]');
    expect(row.get('.progress-text').text()).toBe('1 open item, 1 done');
    const bar = row.get('progress');
    expect(bar.attributes('value')).toBe('1');
    expect(bar.attributes('max')).toBe('2');
    expect(bar.attributes('aria-label')).toBe('Progress of 1.0');
    expect(wrapper.get('[data-release="r3"] .progress-text').text()).toBe(
      'No items in this release',
    );
    wrapper.unmount();
  });

  it('marks an unreleased release past its target date as overdue, in words', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 21, 10));
    try {
      const { wrapper } = await open();
      expect(wrapper.get('[data-release="r1"] .overdue').text()).toBe('Overdue');
      expect(wrapper.find('[data-release="r2"] .overdue').exists()).toBe(false);
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows New release as the main action of the page', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('[data-release-new]').classes()).toContain('mb-button--highlight');
    wrapper.unmount();
  });

  it('says when there are no releases', async () => {
    const { wrapper } = await open([]);
    expect(wrapper.get('.empty-state h2').text()).toBe('No releases yet');
    wrapper.unmount();
  });

  it('creates a release with optional dates', async () => {
    const { wrapper, engine } = await open([]);
    await clickButton(wrapper, 'New release');
    await wrapper.get('dialog[open] input:not([type="date"])').setValue(' 2.0 ');
    await wrapper.findAll('dialog[open] input[type="date"]')[1]!.setValue('2027-03-01');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createRelease',
      args: { project_id: 'p1', name: '2.0', starts_on: null, target_on: '2027-03-01' },
    });
    expect(names(wrapper, 'Unreleased')).toEqual(['2.0']);
    await vi.waitFor(() => expect(liveText()).toBe('Created release 2.0.'));
    wrapper.unmount();
  });

  it('rejects a missing name and a target before the start', async () => {
    const { wrapper, engine } = await open([]);
    await clickButton(wrapper, 'New release');
    const [start, target] = wrapper.findAll('dialog[open] input[type="date"]');
    await start!.setValue('2027-03-02');
    await target!.setValue('2027-03-01');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Enter a name.');
    expect(dialog.text()).toContain("The target date can't be before the start date.");
    expect(document.activeElement).toBe(
      wrapper.get('dialog[open] input:not([type="date"])').element,
    );
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('releases and moves unfinished items to the next unreleased release by default', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'Release 1.0');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Release “1.0”?');
    expect(dialog.text()).toContain("1 item in it isn't finished yet.");
    const checked = dialog.get('input[type="radio"]:checked').element.closest('label');
    expect(checked?.textContent?.trim()).toBe('Move to 1.1');
    await clickButton(wrapper, 'Mark as released');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'shipRelease',
      args: { release_id: 'r1', move_unfinished_to: 'r2' },
    });
    expect(names(wrapper, 'Released')).toEqual(['1.0', '0.9']);
    expect(document.activeElement?.textContent).toBe('1.0');
    wrapper.unmount();
  });

  it('can keep unfinished items in the release or take them out of any release', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'Release 1.0');
    const radio = (label: string) =>
      wrapper
        .findAll('dialog[open] label')
        .find((l) => l.text().trim() === label)!
        .get('input');
    await radio('Keep in this release').setValue(true);
    await clickButton(wrapper, 'Mark as released');
    expect(engine.pendingMutations[0]!.args).toEqual({ release_id: 'r1' });
    wrapper.unmount();

    const second = await open();
    await clickButton(second.wrapper, 'Release 1.0');
    await second.wrapper
      .findAll('dialog[open] label')
      .find((l) => l.text().trim() === 'Take out of any release')!
      .get('input')
      .setValue(true);
    await clickButton(second.wrapper, 'Mark as released');
    expect(second.engine.pendingMutations[0]!.args).toEqual({
      release_id: 'r1',
      move_unfinished_to: null,
    });
    second.wrapper.unmount();
  });

  it('does not ask where items go when everything is finished', async () => {
    const { wrapper, engine } = await open([...RELEASES, item('i2', 'r2', 's2')]);
    await clickButton(wrapper, 'Release 1.1');
    expect(wrapper.get('dialog[open]').text()).toContain('Every item in it is done or cancelled.');
    expect(wrapper.find('dialog[open] fieldset').exists()).toBe(false);
    await clickButton(wrapper, 'Mark as released');
    expect(engine.pendingMutations[0]!.args).toEqual({ release_id: 'r2' });
    wrapper.unmount();
  });

  it('hides changes in an archived project', async () => {
    const { wrapper } = await open(undefined, '2026-12-01T00:00:00Z');
    expect(wrapper.findAll('.release').length).toBe(4);
    expect(wrapper.find('[data-release-new]').exists()).toBe(false);
    // Only the link to each release's chart is left.
    expect(wrapper.find('.release .actions button').exists()).toBe(false);
    expect(wrapper.findAll('.release .actions a').length).toBe(4);
    wrapper.unmount();
  });
});
