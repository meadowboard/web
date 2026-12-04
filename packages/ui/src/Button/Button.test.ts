import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import MbButton from './Button.vue';

describe('MbButton', () => {
  it('renders a native button that does not submit forms by default', () => {
    const wrapper = mount(MbButton, { slots: { default: 'Save' } });
    const button = wrapper.get('button');

    expect(button.attributes('type')).toBe('button');
    expect(button.text()).toBe('Save');
  });

  it('passes the type through', () => {
    const wrapper = mount(MbButton, { props: { type: 'submit' }, slots: { default: 'Send' } });
    expect(wrapper.get('button').attributes('type')).toBe('submit');
  });

  it('passes attributes such as aria-label through to the button', () => {
    const wrapper = mount(MbButton, { attrs: { 'aria-label': 'Close', 'data-x': '1' } });
    expect(wrapper.get('button').attributes('aria-label')).toBe('Close');
    expect(wrapper.get('button').attributes('data-x')).toBe('1');
  });

  it('emits click when activated', async () => {
    const wrapper = mount(MbButton, { slots: { default: 'Save' } });
    await wrapper.get('button').trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);
  });

  it('is natively disabled and ignores clicks', async () => {
    const wrapper = mount(MbButton, { props: { disabled: true }, slots: { default: 'Save' } });
    const button = wrapper.get('button');

    expect(button.attributes('disabled')).toBeDefined();
    await button.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
  });

  it('has no aria-pressed unless it is a toggle button', () => {
    const wrapper = mount(MbButton, { slots: { default: 'Save' } });
    expect(wrapper.get('button').attributes('aria-pressed')).toBeUndefined();
  });

  it.each([true, false])('reflects pressed=%s and emits the toggled value', async (pressed) => {
    const wrapper = mount(MbButton, { props: { pressed }, slots: { default: 'Bold' } });
    const button = wrapper.get('button');

    expect(button.attributes('aria-pressed')).toBe(String(pressed));
    await button.trigger('click');
    expect(wrapper.emitted('update:pressed')).toEqual([[!pressed]]);
  });

  it.each(['highlight', 'primary', 'secondary', 'quiet'] as const)(
    'applies the %s variant',
    (variant) => {
      const wrapper = mount(MbButton, { props: { variant } });
      expect(wrapper.get('button').classes()).toContain(`mb-button--${variant}`);
    },
  );

  it('marks a compact button only when asked', () => {
    expect(mount(MbButton).get('button').classes()).not.toContain('mb-button--compact');
    const compact = mount(MbButton, { props: { compact: true } });
    expect(compact.get('button').classes()).toContain('mb-button--compact');
  });
});
