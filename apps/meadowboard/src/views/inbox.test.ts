import { describe, expect, it, vi } from 'vite-plus/test';
import { markRead } from './inbox.ts';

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
