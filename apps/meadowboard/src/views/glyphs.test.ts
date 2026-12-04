import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';

describe('StatusGlyph', () => {
  it.each([
    ['backlog', 0, 3, false],
    ['todo', 1, 2, false],
    ['in_progress', 2, 1, false],
    ['done', 3, 0, false],
    ['cancelled', 0, 3, true],
    ['unknown', 0, 3, false],
  ])('%s grows %i blades from %i seeds, struck through: %s', (category, blades, seeds, strike) => {
    const glyph = mount(StatusGlyph, { props: { category } });
    expect(glyph.findAll('.blade')).toHaveLength(blades);
    expect(glyph.findAll('.seed')).toHaveLength(seeds);
    expect(glyph.find('.strike').exists()).toBe(strike);
    expect(glyph.attributes('aria-hidden')).toBe('true');
  });

  it('gives every category its own silhouette', () => {
    const shapes = ['backlog', 'todo', 'in_progress', 'done', 'cancelled'].map((category) =>
      mount(StatusGlyph, { props: { category } })
        .html()
        .replace(/class="[^"]*"/g, ''),
    );
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});

describe('PriorityMark', () => {
  it.each([
    [0, 0, false, true],
    [4, 1, false, false],
    [3, 2, false, false],
    [2, 3, false, false],
    [1, 0, true, false],
  ])(
    'priority %i draws %i chevrons, urgent badge: %s, none dash: %s',
    (priority, chevrons, urgent, none) => {
      const mark = mount(PriorityMark, { props: { priority } });
      expect(mark.findAll('.chevron')).toHaveLength(chevrons);
      expect(mark.find('.badge').exists()).toBe(urgent);
      expect(mark.find('.none').exists()).toBe(none);
      expect(mark.attributes('aria-hidden')).toBe('true');
    },
  );
});
