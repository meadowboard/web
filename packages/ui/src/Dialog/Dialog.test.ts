import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import MbDialog from './Dialog.vue';

const props = { title: 'Delete project', closeLabel: 'Close' };

describe('MbDialog', () => {
  it('is labelled by its title and described by its description', () => {
    const wrapper = mount(MbDialog, { props: { ...props, description: 'This cannot be undone.' } });
    const dialog = wrapper.get('dialog');
    expect(wrapper.get(`[id="${dialog.attributes('aria-labelledby')}"]`).text()).toBe(
      'Delete project',
    );
    expect(wrapper.get(`[id="${dialog.attributes('aria-describedby')}"]`).text()).toBe(
      'This cannot be undone.',
    );
  });

  it('has no description reference without a description', () => {
    expect(mount(MbDialog, { props }).get('dialog').attributes('aria-describedby')).toBeUndefined();
  });

  it('names the close button and hides its icon', () => {
    const button = mount(MbDialog, { props }).get('button');
    expect(button.attributes('aria-label')).toBe('Close');
    expect(button.get('svg').attributes('aria-hidden')).toBe('true');
  });

  it.each([
    ['the close button', 'button', 'click'],
    ['Escape (cancel)', 'dialog', 'cancel'],
  ])('asks to close from %s while open', async (_name, selector, event) => {
    const wrapper = mount(MbDialog, { props: { ...props, open: true } });
    await wrapper.get(selector).trigger(event);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
  });

  it('renders the body and actions slots', () => {
    const wrapper = mount(MbDialog, {
      props,
      slots: { default: '<p>Body</p>', actions: '<button>OK</button>' },
    });
    expect(wrapper.get('.mb-dialog__body').text()).toBe('Body');
    expect(wrapper.get('.mb-dialog__actions').text()).toBe('OK');
  });
});
