import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { defineComponent, ref } from 'vue';
import MbSwitch from './Switch.vue';

function mountSwitch(props: Record<string, unknown> = {}, initial = false) {
  const on = ref(initial);
  const Host = defineComponent({
    components: { MbSwitch },
    setup: () => ({ on, props }),
    template: `<MbSwitch v-model="on" label="Automation" v-bind="props" />`,
  });
  return { wrapper: mount(Host, { attachTo: document.body }), on };
}

describe('MbSwitch', () => {
  it('is a native checkbox with the switch role, named by its label', () => {
    const { wrapper } = mountSwitch();
    const input = wrapper.get('input');
    expect(input.attributes('type')).toBe('checkbox');
    expect(input.attributes('role')).toBe('switch');
    expect(input.element.closest('label')?.textContent?.trim()).toBe('Automation');
    expect(wrapper.get('.mb-switch__track').attributes('aria-hidden')).toBe('true');
    wrapper.unmount();
  });

  it('reflects and updates v-model', async () => {
    const { wrapper, on } = mountSwitch({}, true);
    const input = wrapper.get<HTMLInputElement>('input');
    expect(input.element.checked).toBe(true);
    await input.setValue(false);
    expect(on.value).toBe(false);
    on.value = true;
    await wrapper.vm.$nextTick();
    expect(input.element.checked).toBe(true);
    wrapper.unmount();
  });

  it('describes itself with the description', () => {
    const { wrapper } = mountSwitch({ description: 'Runs when an item changes.' });
    const describedBy = wrapper.get('input').attributes('aria-describedby');
    expect(wrapper.get(`[id="${describedBy}"]`).text()).toBe('Runs when an item changes.');
    wrapper.unmount();
  });

  it('shows the state in words, hidden from assistive technology', async () => {
    const { wrapper } = mountSwitch({ stateLabels: { on: 'On', off: 'Off' } });
    const state = wrapper.get('.mb-switch__state');
    expect(state.text()).toBe('Off');
    expect(state.attributes('aria-hidden')).toBe('true');
    await wrapper.get('input').setValue(true);
    expect(state.text()).toBe('On');
    wrapper.unmount();
  });

  it('hides the label visually but keeps the name', () => {
    const { wrapper } = mountSwitch({ labelHidden: true });
    expect(wrapper.get('.mb-switch__label').classes()).toContain('mb-visually-hidden');
    wrapper.unmount();
  });

  it('cannot be changed when disabled', () => {
    const { wrapper } = mountSwitch({ disabled: true });
    expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });
});
