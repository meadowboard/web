import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const status = (id: string, category: string) => ({
  kind: 'status',
  record: {
    id,
    project_id: 'p1',
    name_key: `status.${category}`,
    name: null,
    category,
    position: 0,
  },
});
const item = (id: string, number: number, title: string, status_id: string, assignee: string) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id,
    rank: id,
    version: 1,
    assignee_actor_id: assignee,
  },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  status('s1', 'todo'),
  status('s2', 'done'),
  status('s3', 'cancelled'),
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Zoe' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Adam' } },
  { kind: 'actor', record: { id: 'a3', kind: 'agent', display_name: 'Triage bot' } },
  item('i1', 1, 'Write copy', 's1', 'a1'),
  item('i2', 2, 'Ship it', 's2', 'a1'),
  item('i3', 3, 'Old idea', 's3', 'a1'),
  item('i4', 4, 'Sort the inbox', 's1', 'a3'),
];

describe('Team', () => {
  it('lists people and agents by name with their open and done work', async () => {
    const { wrapper } = await mountApp({ path: '/team', records });
    await flush();
    expect(wrapper.get('h1').text()).toBe('People and agents');
    expect(wrapper.findAll('main h2').map((h) => h.text())).toEqual(['People', 'Agents']);
    const links = wrapper.findAll('main li a');
    expect(links.map((a) => a.text().replace(/\s+/g, ' '))).toEqual([
      'Adam Nothing open, none done',
      'Zoe 1 open item, 1 done',
      'Triage bot 1 open item, none done',
    ]);
    const description = links[1]!.attributes('aria-describedby')!;
    expect(document.getElementById(description)?.textContent).toBe('1 open item, 1 done');
    wrapper.unmount();
  });

  it("shows an actor's open items by project, and finished ones apart", async () => {
    const { wrapper, router } = await mountApp({ path: '/team', records });
    await flush();
    await wrapper
      .findAll('main li a')
      .find((a) => a.text().startsWith('Zoe'))!
      .trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'actor');
    await flush();
    expect(router.currentRoute.value.fullPath).toBe('/team/a1');
    expect(wrapper.get('h1').text()).toBe('Zoe');
    expect(document.title).toBe('Zoe · Meadowboard');
    expect(wrapper.get('.summary').text().replace(/\s+/g, ' ')).toBe('Person 1 open item, 2 done');
    expect(wrapper.get('main section h2').text()).toBe('Website');
    expect(wrapper.get('main section li').text().replace(/\s+/g, ' ')).toBe(
      'WEB-1 Write copy To do',
    );
    expect(wrapper.get('details summary').text()).toBe('2 finished items');
    expect(wrapper.findAll('details li').map((li) => li.text().replace(/\s+/g, ' '))).toEqual([
      'WEB-2 Ship it Website · Done',
      'WEB-3 Old idea Website · Cancelled',
    ]);
    wrapper.unmount();
  });

  it('says when nothing is open, and shows Not found for an unknown actor', async () => {
    const quiet = await mountApp({ path: '/team/a2', records });
    await flush();
    expect(quiet.wrapper.get('main').text()).toContain('No open items are assigned here.');
    quiet.wrapper.unmount();
    const missing = await mountApp({ path: '/team/nobody', records });
    await flush();
    expect(missing.wrapper.get('h1').text()).toBe('Page not found');
    missing.wrapper.unmount();
  });
});
