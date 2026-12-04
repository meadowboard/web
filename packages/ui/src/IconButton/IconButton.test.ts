import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import MbIconButton from './IconButton.vue';

describe('MbIconButton', () => {
  it('is a native button named by its label, with a decorative icon', () => {
    const wrapper = mount(MbIconButton, { props: { icon: 'more', label: 'More actions' } });
    const button = wrapper.get('button');
    expect(button.attributes('type')).toBe('button');
    expect(button.attributes('aria-label')).toBe('More actions');
    expect(button.classes()).toEqual(
      expect.arrayContaining(['mb-button--icon', 'mb-button--quiet', 'mb-button--md']),
    );
    expect(wrapper.get('svg').attributes('aria-hidden')).toBe('true');
  });

  it('emits click, and toggles when it is a toggle button', async () => {
    const wrapper = mount(MbIconButton, {
      props: { icon: 'star', label: 'Add to favourites', pressed: false },
    });
    await wrapper.get('button').trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);
    expect(wrapper.emitted('update:pressed')).toEqual([[true]]);
    expect(wrapper.get('button').attributes('aria-pressed')).toBe('false');
  });

  it('passes variant, size and unavailable through', async () => {
    const wrapper = mount(MbIconButton, {
      props: {
        icon: 'plus',
        label: 'New item',
        variant: 'secondary',
        size: 'sm',
        unavailable: true,
      },
    });
    const button = wrapper.get('button');
    expect(button.classes()).toEqual(
      expect.arrayContaining(['mb-button--secondary', 'mb-button--sm']),
    );
    expect(button.attributes('aria-disabled')).toBe('true');
    await button.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
  });
});
