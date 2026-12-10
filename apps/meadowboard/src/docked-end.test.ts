import { describe, expect, it } from 'vite-plus/test';
import { defineComponent, h, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useDockedEnd } from './docked-end.ts';

const Bar = defineComponent({
  props: { shown: Boolean },
  setup(props) {
    const bar = ref<HTMLElement>();
    useDockedEnd(bar);
    return () => (props.shown ? h('div', { ref: bar }, 'Actions') : h('p', 'Nothing'));
  },
});

describe('useDockedEnd', () => {
  it('removes the property when the bar goes away and when unmounted', async () => {
    const root = document.documentElement;
    root.style.setProperty('--mb-docked-end', '40px');
    const wrapper = mount(Bar, { props: { shown: true } });
    await nextTick();
    await wrapper.setProps({ shown: false });
    await nextTick();
    expect(root.style.getPropertyValue('--mb-docked-end')).toBe('');
    root.style.setProperty('--mb-docked-end', '40px');
    await wrapper.setProps({ shown: true });
    await nextTick();
    wrapper.unmount();
    expect(root.style.getPropertyValue('--mb-docked-end')).toBe('');
  });
});
