import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { localToday } from './releases.ts';

enableAutoUnmount(afterEach);

/** The calendar day `offset` days from today, as the page reads it. */
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return localToday(date);
};
const cycle = (id: string, name: string, start: number, end: number, project_id = 'p1') => ({
  kind: 'cycle',
  record: { id, project_id, name, starts_on: day(start), ends_on: day(end), version: 1 },
});
const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const CYCLES = [
  cycle('c1', 'Sprint 1', -30, -17),
  cycle('c2', 'Sprint 2', -16, -3),
  cycle('c3', 'Sprint 3', -2, 11),
  cycle('c4', 'Sprint 4', 12, 25),
  cycle('cx', 'Elsewhere', -2, 11, 'p2'),
];

const open = (records: unknown[] = CYCLES, archived_at: string | null = null) =>
  mountApp({
    path: '/projects/WEB/cycles',
    records: [project(archived_at), ...(records as never[])],
  });

type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];
const groups = (wrapper: Wrapper) =>
  wrapper
    .findAll('section.group')
    .map((section) => [section.get('h2').text(), section.findAll('.name a').map((a) => a.text())]);

describe('CyclesView', () => {
  it('shows the current cycle first, then upcoming ones, then past ones newest first', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('h1').text()).toBe('Cycles');
    expect(document.title).toContain('Cycles · Website');
    expect(groups(wrapper)).toEqual([
      ['Current', ['Sprint 3']],
      ['Upcoming', ['Sprint 4']],
      ['Past', ['Sprint 2', 'Sprint 1']],
    ]);
    expect(wrapper.get('[data-cycle="c3"] .name a').attributes('href')).toBe(
      '/projects/WEB?cycle=c3',
    );
    const chart = wrapper.get('[data-cycle="c3"] a.chart-link');
    expect(chart.text()).toBe('Burn-up');
    expect(chart.attributes('aria-label')).toBe('Burn-up chart for Sprint 3');
    expect(chart.attributes('href')).toBe('/projects/WEB/insights?cycle=c3');
    const velocity = wrapper.get('a.velocity-link');
    expect(velocity.text()).toBe('Velocity');
    expect(velocity.attributes('href')).toBe('/projects/WEB/insights?chart=velocity');
  });

  it('links to velocity only once a cycle has started', async () => {
    const { wrapper } = await open([cycle('c4', 'Sprint 4', 12, 25)]);
    expect(wrapper.find('a.velocity-link').exists()).toBe(false);
  });

  it('creates a cycle from the page', async () => {
    const { wrapper, engine } = await open([]);
    expect(wrapper.text()).toContain('This project has no cycles yet.');
    await wrapper.get('[data-cycle-new]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    await dialog.get('input:not([type="date"])').setValue('Sprint 1');
    const dates = dialog.findAll('input[type="date"]');
    await dates[0]!.setValue(day(0));
    await dates[1]!.setValue(day(13));
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'createCycle',
      args: { project_id: 'p1', name: 'Sprint 1', starts_on: day(0), ends_on: day(13) },
    });
    await vi.waitFor(() => expect(groups(wrapper)).toEqual([['Current', ['Sprint 1']]]));
  });

  it('offers no changes in an archived project', async () => {
    const { wrapper } = await open(CYCLES, '2026-12-01T00:00:00Z');
    expect(wrapper.find('[data-cycle-new]').exists()).toBe(false);
    expect(wrapper.find('[data-cycle-actions]').exists()).toBe(false);
    expect(wrapper.find('.cycle button[aria-pressed]').exists()).toBe(false);
  });

  it('is reached from the project menu', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB',
      records: [project(), ...CYCLES],
    });
    await wrapper.get('.top-bar [aria-haspopup="menu"]').trigger('click');
    await flush();
    const entry = wrapper
      .findAll('[role="menuitem"]')
      .find((o) => o.find('.mb-menu-button__label').text() === 'Cycles')!;
    await entry.trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.fullPath === '/projects/WEB/cycles');
  });
});
