import { describe, expect, it } from 'vite-plus/test';
import { isTrello, readTrello } from './trello.ts';

// Trello ids start with the creation time: 0x6956a800 is 2026-01-01T16:59:44Z.
const BOARD = {
  name: 'Website relaunch',
  lists: [
    { id: 'l3', name: 'Done', pos: 3 },
    { id: 'l1', name: 'Ideas', pos: 1 },
    { id: 'l2', name: 'Doing', pos: 2 },
    { id: 'l4', name: 'Old', pos: 4, closed: true },
  ],
  labels: [
    { id: 'g1', name: 'Copy' },
    { id: 'g2', name: '' },
  ],
  members: [{ id: 'm1', fullName: 'Petr Novák', username: 'petr' }],
  checklists: [
    {
      id: 'k1',
      name: 'Launch',
      checkItems: [
        { name: 'DNS', state: 'complete', pos: 2 },
        { name: 'Copy', state: 'incomplete', pos: 1 },
      ],
    },
  ],
  cards: [
    {
      id: '6956a800aaaaaaaaaaaaaaaa',
      idShort: 4,
      name: 'Write the about page',
      desc: 'Short and warm.',
      idList: 'l2',
      idLabels: ['g1', 'g2'],
      idMembers: ['m1'],
      start: '2026-01-02T00:00:00.000Z',
      due: '2026-01-10T16:00:00.000Z',
      idChecklists: ['k1'],
      dateLastActivity: '2026-01-05T08:00:00.000Z',
      pos: 1,
    },
    { id: '6956a801aaaaaaaaaaaaaaaa', idShort: 4, name: 'Same number', idList: 'l1', pos: 2 },
    { id: '6956a802aaaaaaaaaaaaaaaa', idShort: 7, name: 'Old card', idList: 'l4', pos: 3 },
    { id: '6956a803aaaaaaaaaaaaaaaa', idShort: 8, name: '', idList: 'l1', pos: 4 },
  ],
  actions: [
    {
      type: 'commentCard',
      date: '2026-01-04T09:00:00.000Z',
      idMemberCreator: 'm1',
      data: { text: 'Looks good', card: { id: '6956a800aaaaaaaaaaaaaaaa' } },
    },
    { type: 'updateCard', date: '2026-01-04T09:00:00.000Z', data: {} },
  ],
};

describe('readTrello', () => {
  it('recognises a board', () => {
    expect(isTrello(BOARD)).toBe(true);
    expect(isTrello({ format: 'meadowboard.export' })).toBe(false);
    expect(isTrello(null)).toBe(false);
  });

  it('reads cards with their list, labels, member, dates, checklists and comments', () => {
    const { items, skipped } = readTrello(BOARD, {
      now: '2026-12-23T00:00:00.000Z',
      boardName: 'export',
    });
    expect(skipped).toBe(1);
    expect(items[0]).toEqual({
      ref: '6956a800aaaaaaaaaaaaaaaa',
      projectKey: 'WEBSITEREL',
      projectName: 'Website relaunch',
      number: 4,
      title: 'Write the about page',
      body: 'Short and warm.\n\n**Launch**\n\n- [ ] Copy\n- [x] DNS',
      status: { name: 'Doing', category: 'in_progress' },
      priority: 0,
      assignee: 'Petr Novák',
      labels: ['Copy'],
      startOn: '2026-01-02',
      dueOn: '2026-01-10',
      createdAt: '2026-01-01T16:59:44.000Z',
      updatedAt: '2026-01-05T08:00:00.000Z',
      archivedAt: undefined,
      comments: [
        { author: 'Petr Novák', body: 'Looks good', createdAt: '2026-01-04T09:00:00.000Z' },
      ],
    });
    // A repeated number gets the next free one; cards on closed lists are archived.
    expect(items.map((i) => [i.title, i.number, i.status.category, Boolean(i.archivedAt)])).toEqual(
      [
        ['Write the about page', 4, 'in_progress', false],
        ['Same number', 9, 'backlog', false],
        ['Old card', 7, 'todo', true],
      ],
    );
  });

  it('names the project after the file when the board has no usable name', () => {
    const { items } = readTrello(
      { ...BOARD, name: '日本' },
      { now: '2026-12-23T00:00:00.000Z', boardName: 'Roadmap' },
    );
    expect(items[0]!.projectKey).toBe('ROADMAP');
  });
});
