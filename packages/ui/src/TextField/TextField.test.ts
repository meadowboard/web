import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { defineComponent, h } from 'vue';
import MbTextField from './TextField.vue';

describe('MbTextField', () => {
  it('labels the input with a native label', () => {
    const wrapper = mount(MbTextField, { props: { label: 'Title' } });
    const input = wrapper.get('input');
    expect(wrapper.get('label').attributes('for')).toBe(input.attributes('id'));
    expect(wrapper.get('label').text()).toBe('Title');
    expect(input.attributes('type')).toBe('text');
  });

  it('supports v-model', async () => {
    const wrapper = mount(MbTextField, {
      props: {
        label: 'Title',
        modelValue: 'Draft',
        'onUpdate:modelValue': (v: string) => wrapper.setProps({ modelValue: v }),
      },
    });
    const input = wrapper.get('input');
    expect((input.element as HTMLInputElement).value).toBe('Draft');
    await input.setValue('Final');
    expect(wrapper.props('modelValue')).toBe('Final');
  });

  it('has no description or invalid state by default', () => {
    const input = mount(MbTextField, { props: { label: 'Title' } }).get('input');
    expect(input.attributes('aria-describedby')).toBeUndefined();
    expect(input.attributes('aria-invalid')).toBeUndefined();
  });

  it('references the description and then the error, and marks the input invalid', () => {
    const wrapper = mount(MbTextField, {
      props: {
        label: 'Email',
        description: 'We never share it.',
        error: 'Enter an email address.',
      },
    });
    const input = wrapper.get('input');
    const ids = (input.attributes('aria-describedby') ?? '').split(' ');

    expect(ids).toHaveLength(2);
    expect(wrapper.get(`[id="${ids[0]}"]`).text()).toBe('We never share it.');
    expect(wrapper.get(`[id="${ids[1]}"]`).text()).toBe('Enter an email address.');
    expect(input.attributes('aria-invalid')).toBe('true');
  });

  it('passes required, disabled, type, autocomplete and other attributes to the input', () => {
    const input = mount(MbTextField, {
      props: {
        label: 'Email',
        type: 'email',
        required: true,
        disabled: true,
        autocomplete: 'email',
      },
      attrs: { name: 'email', inputmode: 'email' },
    }).get('input');

    expect(input.attributes()).toMatchObject({
      type: 'email',
      autocomplete: 'email',
      name: 'email',
      inputmode: 'email',
    });
    expect(input.attributes('required')).toBeDefined();
    expect(input.attributes('disabled')).toBeDefined();
  });

  it('gives every field its own ids', () => {
    const Two = defineComponent(() => () => [
      h(MbTextField, { label: 'A', description: 'x' }),
      h(MbTextField, { label: 'B', description: 'y' }),
    ]);
    const [a, b] = mount(Two).findAll('input');
    expect(a?.attributes('id')).not.toBe(b?.attributes('id'));
    expect(a?.attributes('aria-describedby')).not.toBe(b?.attributes('aria-describedby'));
  });
});
