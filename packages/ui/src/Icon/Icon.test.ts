import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { ICONS, MbIcon, MIRRORED, type IconName } from './index.ts';

describe('MbIcon', () => {
  it.each(Object.keys(ICONS) as IconName[])('%s is hidden and drawn', (name) => {
    const icon = mount(MbIcon, { props: { name } });
    expect(icon.attributes('aria-hidden')).toBe('true');
    expect(icon.attributes('focusable')).toBe('false');
    expect(icon.findAll('path').length).toBeGreaterThan(0);
    expect(icon.classes('mb-icon--mirror')).toBe(MIRRORED.has(name));
  });

  it('covers the navigation, view and item actions the app needs', () => {
    for (const name of ['inbox', 'my-work', 'review', 'search', 'filter', 'layout-board', 'undo']) {
      expect(ICONS).toHaveProperty(name);
    }
  });
});
