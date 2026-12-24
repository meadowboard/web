import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (id: string, rank: string, title: string, extra: Record<string, unknown> = {}) => ({
  kind: 'item',
  record: { id, project_id: 'p1', number: 1, title, status_id: 's1', rank, version: 1, ...extra },
});
const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  item('i1', 'b', 'Write copy', { due_on: '2026-12-04' }),
  item('i2', 'a', 'Send invoices', {
    due_on: '2026-12-04',
    recurrence: { frequency: 'monthly', interval: 1, anchor_on: '2026-12-04' },
  }),
  item('i3', 'c', 'Ship', { due_on: '2027-01-15' }),
  // In the grid's last week, which belongs to January.
  item('i4', 'd', 'Plan the year', { due_on: '2027-01-02' }),
  item('i5', 'e', 'Someday'),
];

describe('CalendarView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('lays out this month in weeks, with items on their due day in rank order', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/calendar', records });
    expect(wrapper.get('h2.month').text()).toBe('December 2026');
    const table = wrapper.get('table.calendar');
    expect(table.attributes('aria-labelledby')).toBe(wrapper.get('h2.month').attributes('id'));
    // en: weeks start on Sunday.
    expect(table.findAll('th abbr').map((a) => a.attributes('title'))).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ]);
    expect(table.findAll('tbody tr')).toHaveLength(5);
    const today = table.get('td[aria-current="date"]');
    expect(today.get('.full').text()).toBe('Thursday, December 3');
    const friday = table
      .findAll('td')
      .find((td) => td.get('.full').text() === 'Friday, December 4')!;
    expect(friday.findAll('a').map((a) => a.text())).toEqual(['Send invoices', 'Write copy']);
    expect(friday.get('a').attributes('href')).toBe('/projects/WEB/items/i2');
    expect(friday.find('[data-item-id="i2"] .repeats').exists()).toBe(true);
    expect(friday.get('[data-item-id="i2"]').text()).toContain('To do');
    expect(friday.get('[data-item-id="i2"]').text()).toContain('repeats');
    // A day of the next month in the last week still shows its items, marked as outside.
    const january = table.findAll('td').find((td) => td.text().includes('Plan the year'))!;
    expect(january.classes()).toContain('outside');
    expect(wrapper.find('[data-item-id="i3"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('1 matching item has no due date.');
    wrapper.unmount();
  });

  it('downloads the matching items with a due day as a calendar file', async () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:calendar';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const { wrapper } = await mountApp({
      path: '/projects/WEB/calendar',
      records: records.map((r) =>
        r.record.id === 'i3' ? { ...r, record: { ...r.record, start_on: '2027-01-12' } } : r,
      ),
    });
    const button = wrapper
      .findAll('button')
      .find((b) => b.text() === 'Download for a calendar app')!;
    await button.trigger('click');
    await flush();
    expect(downloaded).toBe('WEB.ics');
    const ics = await blob!.text();
    // Every month, not only the one shown; the item without a due day is left out.
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics).toContain('UID:i3@meadowboard\r\nDTSTAMP:20261203T');
    expect(ics).toContain(
      'DTSTART;VALUE=DATE:20270112\r\nDTEND;VALUE=DATE:20270116\r\nSUMMARY:WEB-1 Ship\r\n',
    );
    expect(ics).toContain('URL:http://localhost:3000/projects/WEB/items/i3\r\n');
    expect(ics).not.toContain('Someday');
    wrapper.unmount();
  });

  it('turns off the calendar download when no matching item has a due day', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/calendar?q=Someday',
      records,
    });
    await flush();
    const button = wrapper
      .findAll('button')
      .find((b) => b.text() === 'Download for a calendar app')!;
    expect(button.attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('moves by month, keeping the month in the URL, and comes back with Today', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/calendar', records });
    const button = (name: string) =>
      wrapper.findAll('button').find((b) => (b.attributes('aria-label') ?? b.text()) === name)!;
    await button('Next month').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.month).toBe('2027-01');
    expect(wrapper.get('h2.month').text()).toBe('January 2027');
    expect(wrapper.findAll('[data-item-id]').map((li) => li.attributes('data-item-id'))).toEqual([
      'i4',
      'i3',
    ]);
    await button('Previous month').trigger('click');
    await flush();
    await button('Previous month').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.month).toBe('2026-11');
    await button('Today').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.month).toBeUndefined();
    wrapper.unmount();
  });

  it('offers a button on each item that opens its due date, and none in an archived project', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/calendar', records });
    const change = wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'Change due date of Write copy')!;
    expect(change.element.closest('[data-item-id]')?.getAttribute('data-item-id')).toBe('i1');
    await change.trigger('click');
    await flush();
    const field = document.querySelector<HTMLInputElement>('dialog input[type="date"]');
    expect(field?.value).toBe('2026-12-04');
    wrapper.unmount();

    const archived = records.map((r) =>
      r.kind === 'project'
        ? { ...r, record: { ...r.record, archived_at: '2026-11-01T00:00:00Z' } }
        : r,
    );
    const second = await mountApp({ path: '/projects/WEB/calendar', records: archived });
    expect(second.wrapper.find('[data-item-id] button').exists()).toBe(false);
    second.wrapper.unmount();
  });

  it('says when nothing is due in the weeks shown', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/calendar?month=2026-06', records });
    expect(wrapper.findAll('[data-item-id]')).toHaveLength(0);
    expect(wrapper.text()).toContain('Nothing is due in these weeks.');
    wrapper.unmount();
  });
});
