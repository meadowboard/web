import { describe, expect, it, vi } from 'vite-plus/test';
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

  it('sets the height as soon as the bar appears, before any resize is observed', async () => {
    const root = document.documentElement;
    root.style.removeProperty('--mb-docked-end');
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ height: 64 } as DOMRect);
    const wrapper = mount(Bar, { props: { shown: true } });
    await nextTick();
    expect(root.style.getPropertyValue('--mb-docked-end')).toBe('64px');
    wrapper.unmount();
    rect.mockRestore();
  });
});
