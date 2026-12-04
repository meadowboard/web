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

  it.each(['highlight', 'primary', 'secondary', 'quiet', 'danger'] as const)(
    'applies the %s variant',
    (variant) => {
      const wrapper = mount(MbButton, { props: { variant } });
      expect(wrapper.get('button').classes()).toContain(`mb-button--${variant}`);
    },
  );

  it.each(['sm', 'md', 'lg'] as const)('applies the %s size', (size) => {
    const wrapper = mount(MbButton, { props: { size } });
    expect(wrapper.get('button').classes()).toContain(`mb-button--${size}`);
  });

  it('is medium unless asked otherwise', () => {
    expect(mount(MbButton).get('button').classes()).toContain('mb-button--md');
  });

  it('shows a leading icon that is hidden from assistive technology', () => {
    const wrapper = mount(MbButton, { props: { icon: 'plus' }, slots: { default: 'New item' } });
    const icon = wrapper.get('svg.mb-icon');
    expect(icon.attributes('aria-hidden')).toBe('true');
    expect(wrapper.get('button').text()).toBe('New item');
  });

  it('stays focusable but ignores activation while unavailable', async () => {
    const wrapper = mount(MbButton, {
      props: { unavailable: true, pressed: false },
      slots: { default: 'Merge' },
    });
    const button = wrapper.get('button');
    expect(button.attributes('aria-disabled')).toBe('true');
    expect(button.attributes('disabled')).toBeUndefined();
    await button.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
    expect(wrapper.emitted('update:pressed')).toBeUndefined();
  });

  it('does not submit its form while unavailable', async () => {
    const wrapper = mount(
      {
        components: { MbButton },
        template:
          '<form @submit.prevent="sent++"><MbButton type="submit" unavailable>Send</MbButton></form>',
        data: () => ({ sent: 0 }),
      },
      { attachTo: document.body },
    );
    (wrapper.get('button').element as HTMLButtonElement).click();
    expect(wrapper.vm.sent).toBe(0);
    wrapper.unmount();
  });

  it('marks itself busy, keeps its label and swaps the icon for a spinner', async () => {
    const wrapper = mount(MbButton, {
      props: { busy: true, icon: 'plus' },
      slots: { default: 'Invite' },
    });
    const button = wrapper.get('button');
    expect(button.attributes('aria-busy')).toBe('true');
    expect(button.text()).toBe('Invite');
    expect(wrapper.find('svg.mb-icon').exists()).toBe(false);
    expect(wrapper.find('.mb-button__spinner').attributes('aria-hidden')).toBe('true');
    await button.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
  });

  it('sets no aria-disabled or aria-busy at rest', () => {
    const button = mount(MbButton).get('button');
    expect(button.attributes('aria-disabled')).toBeUndefined();
    expect(button.attributes('aria-busy')).toBeUndefined();
  });
});
