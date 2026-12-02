import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { defineComponent, ref } from 'vue';
import MbTabs from './Tabs.vue';

const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];

function mountTabs(initial = 'overview') {
  const Host = defineComponent({
    components: { MbTabs },
    setup: () => ({ selected: ref(initial), tabs }),
    template: `<MbTabs v-model="selected" :tabs="tabs" label="Project">
      <template #overview><p>Overview body</p></template>
      <template #activity><p>Activity body</p></template>
      <template #settings><p>Settings body</p></template>
    </MbTabs>`,
  });
  return mount(Host, { attachTo: document.body });
}

describe('MbTabs', () => {
  it('links each tab to its panel', () => {
    const wrapper = mountTabs();
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('Project');
    for (const tab of wrapper.findAll('[role="tab"]')) {
      const panel = wrapper.get(`[id="${tab.attributes('aria-controls')}"]`);
      expect(panel.attributes('role')).toBe('tabpanel');
      expect(panel.attributes('aria-labelledby')).toBe(tab.attributes('id'));
    }
    wrapper.unmount();
  });

  it('marks only the selected tab, keeps only it in the tab order and shows only its panel', () => {
    const wrapper = mountTabs('activity');
    const state = wrapper
      .findAll('[role="tab"]')
      .map((tab) => [tab.text(), tab.attributes('aria-selected'), tab.attributes('tabindex')]);
    expect(state).toEqual([
      ['Overview', 'false', '-1'],
      ['Activity', 'true', '0'],
      ['Settings', 'false', '-1'],
    ]);
    const visible = wrapper
      .findAll('[role="tabpanel"]')
      .filter((p) => p.attributes('hidden') === undefined);
    expect(visible.map((p) => p.text())).toEqual(['Activity body']);
    wrapper.unmount();
  });

  it.each([
    ['ArrowRight', 'overview', 'activity'],
    ['ArrowRight', 'settings', 'overview'],
    ['ArrowLeft', 'overview', 'settings'],
    ['ArrowLeft', 'activity', 'overview'],
    ['Home', 'settings', 'overview'],
    ['End', 'overview', 'settings'],
  ])('%s from %s selects and focuses %s', async (key, from, to) => {
    const wrapper = mountTabs(from);
    await wrapper.get('[aria-selected="true"]').trigger('keydown', { key });
    await new Promise((resolve) => setTimeout(resolve));
    const selected = wrapper.get('[aria-selected="true"]');
    expect(selected.attributes('aria-controls')).toContain(to);
    expect(document.activeElement).toBe(selected.element);
    wrapper.unmount();
  });

  it('selects a tab on click', async () => {
    const wrapper = mountTabs();
    await wrapper.findAll('[role="tab"]')[2]!.trigger('click');
    expect(wrapper.get('[aria-selected="true"]').text()).toBe('Settings');
    wrapper.unmount();
  });
});
