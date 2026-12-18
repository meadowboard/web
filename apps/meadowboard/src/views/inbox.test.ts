import { describe, expect, it, vi } from 'vite-plus/test';
import { markRead, snoozeUntil } from './inbox.ts';

describe('markRead', () => {
  it('sends each notification once, however many places mark it read', async () => {
    const mutate = vi.fn(() => Promise.resolve());
    const engine = { mutate } as unknown as Parameters<typeof markRead>[0];
    // Opening a notification from the inbox and the page it opens both mark it read, before the
    // first mark has reached the local records.
    await Promise.all([markRead(engine, ['n-once']), markRead(engine, ['n-once', 'n-other'])]);
    expect(mutate.mock.calls).toEqual([
      ['markNotificationsRead', { notification_ids: ['n-once'] }],
      ['markNotificationsRead', { notification_ids: ['n-other'] }],
    ]);
    await markRead(engine, ['n-once']);
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('can mark a notification again when sending failed', async () => {
    const mutate = vi.fn((): Promise<void> => Promise.reject(new Error('offline')));
    const engine = { mutate } as unknown as Parameters<typeof markRead>[0];
    await expect(markRead(engine, ['n-fail'])).rejects.toThrow('offline');
    mutate.mockImplementation(() => Promise.resolve());
    await markRead(engine, ['n-fail']);
    expect(mutate).toHaveBeenCalledTimes(2);
  });
});

describe('snoozeUntil', () => {
  // Wednesday 16 December 2026, 22:30 local time.
  const from = new Date(2026, 11, 16, 22, 30);

  it('is three hours later, tomorrow at 9:00, or next Monday at 9:00', () => {
    expect(snoozeUntil('later', from)).toEqual(new Date(2026, 11, 17, 1, 30));
    expect(snoozeUntil('tomorrow', from)).toEqual(new Date(2026, 11, 17, 9, 0));
    expect(snoozeUntil('nextWeek', from)).toEqual(new Date(2026, 11, 21, 9, 0));
  });

  it('goes to the following Monday when today is a Monday', () => {
    expect(snoozeUntil('nextWeek', new Date(2026, 11, 21, 8, 0))).toEqual(
      new Date(2026, 11, 28, 9, 0),
    );
  });

  it('goes to the first day of next week where weeks start on another day', () => {
    // Weeks starting on Sunday (7): from Wednesday, Sunday 20; from a Sunday, the next one.
    expect(snoozeUntil('nextWeek', from, 7)).toEqual(new Date(2026, 11, 20, 9, 0));
    expect(snoozeUntil('nextWeek', new Date(2026, 11, 20, 8, 0), 7)).toEqual(
      new Date(2026, 11, 27, 9, 0),
    );
    // Weeks starting on Saturday (6).
    expect(snoozeUntil('nextWeek', from, 6)).toEqual(new Date(2026, 11, 19, 9, 0));
  });
});
