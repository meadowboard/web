import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import MbKbd from './Kbd.vue';

describe('MbKbd', () => {
  it('draws one kbd per key and is hidden from assistive technology', () => {
    const wrapper = mount(MbKbd, { props: { keys: [['Ctrl', 'K']] } });
    expect(wrapper.attributes('aria-hidden')).toBe('true');
    expect(wrapper.findAll('kbd').map((k) => k.text())).toEqual(['Ctrl', 'K']);
  });

  it('joins the steps of a sequence with the given word', () => {
    const wrapper = mount(MbKbd, { props: { keys: [['G'], ['I']], then: 'then' } });
    expect(wrapper.findAll('kbd').map((k) => k.text())).toEqual(['G', 'I']);
    expect(wrapper.findAll('.mb-kbd__then').map((t) => t.text())).toEqual(['then']);
  });

  it('marks single letters as not to be translated', () => {
    const wrapper = mount(MbKbd, { props: { keys: [['Shift', 'C']] } });
    const [shift, letter] = wrapper.findAll('kbd');
    expect(shift?.attributes('translate')).toBeUndefined();
    expect(letter?.attributes('translate')).toBe('no');
  });
});
