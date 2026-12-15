import { afterEach, describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
];

afterEach(() => {
  localStorage.clear();
});

describe('IntroPanel', () => {
  it('says what sets Meadowboard apart on the Projects page', async () => {
    const { wrapper } = await mountApp({ path: '/projects', records });
    const panel = wrapper.get('section.intro');
    expect(panel.get('h2').text()).toBe('How Meadowboard is different');
    expect(panel.findAll('li').map((li) => li.text())).toEqual([
      'Every change records who made it: a person, an agent or an app.',
      'Agents can propose a change for a person to review instead of making it.',
      "Everything works offline and syncs when you're back.",
    ]);
    wrapper.unmount();
  });

  it('goes for good once dismissed, and gives focus back to the page heading', async () => {
    const { wrapper } = await mountApp({ path: '/projects', records });
    await wrapper.get('section.intro button[aria-label="Dismiss"]').trigger('click');
    await flush();
    expect(wrapper.find('section.intro').exists()).toBe(false);
    expect(document.activeElement?.textContent).toBe('Projects');
    wrapper.unmount();
    const again = await mountApp({ path: '/projects', records });
    expect(again.wrapper.find('section.intro').exists()).toBe(false);
    again.wrapper.unmount();
  });
});
