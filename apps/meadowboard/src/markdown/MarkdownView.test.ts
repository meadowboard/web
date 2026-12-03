import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import MarkdownView from './MarkdownView.vue';

describe('MarkdownView', () => {
  it('starts body headings one below the given level', () => {
    const wrapper = mount(MarkdownView, { props: { source: '# A\n\n## B', headingLevel: 3 } });
    expect(wrapper.findAll('h4, h5').map((h) => h.element.tagName)).toEqual(['H4', 'H5']);
  });

  it('names task checkboxes by their own text, not their sub-list', () => {
    const wrapper = mount(MarkdownView, {
      props: { source: '- [x] Ship it\n  - [ ] Write notes' },
    });
    expect(wrapper.findAll('input').map((box) => box.attributes('aria-label'))).toEqual([
      'Ship it',
      'Write notes',
    ]);
  });

  it('wraps tables in a focusable scroll container', () => {
    const wrapper = mount(MarkdownView, { props: { source: '| A |\n| - |\n| 1 |' } });
    const scroll = wrapper.get('.table-scroll');
    expect(scroll.attributes('tabindex')).toBe('0');
    expect(scroll.find('table').exists()).toBe(true);
  });

  it('shows raw HTML as text', () => {
    const wrapper = mount(MarkdownView, { props: { source: '<b onclick="x()">hi</b>' } });
    expect(wrapper.find('b').exists()).toBe(false);
    expect(wrapper.text()).toBe('<b onclick="x()">hi</b>');
  });
});
