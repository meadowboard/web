import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { createI18n } from '../i18n/index.ts';
import ActorAvatar from './ActorAvatar.vue';

const i18n = createI18n({ locale: 'en', messages: {} });
const avatar = (props: Record<string, unknown>) =>
  mount(ActorAvatar, { props: props as never, global: { plugins: [i18n] } });

describe('ActorAvatar', () => {
  it.each([
    ['human', 'circle'],
    ['agent', 'rect'],
    ['app', 'path'],
    ['future_kind', 'circle'],
  ])('draws a %s as a %s', (kind, shape) => {
    const wrapper = avatar({ actor: { kind, display_name: 'Mara Lindqvist' } });
    expect(wrapper.find(`svg.shape > ${shape}`).exists()).toBe(true);
    expect(wrapper.attributes('aria-hidden')).toBe('true');
  });

  it('marks a kind it does not know as none of the others', () => {
    const wrapper = avatar({ actor: { kind: 'future_kind', display_name: 'Robin' } });
    expect(wrapper.classes()).toContain('avatar--unknown');
    expect(wrapper.attributes('data-initials')).toBe('R');
  });

  it('shows up to two initials, from an attribute so they never join surrounding text', () => {
    const wrapper = avatar({ actor: { kind: 'human', display_name: ' émile  van der Berg ' } });
    expect(wrapper.attributes('data-initials')).toBe('ÉV');
    expect(wrapper.text()).toBe('');
  });

  it('draws the shape alone at the smallest size', () => {
    const wrapper = avatar({ actor: { kind: 'agent', display_name: 'Triage agent' }, size: 'xs' });
    expect(wrapper.attributes('data-initials')).toBe('');
  });

  it('adds the principal as a small circle when an agent acts for someone', () => {
    const wrapper = avatar({
      actor: { kind: 'agent', display_name: 'Triage agent' },
      principal: { kind: 'human', display_name: 'Mara Lindqvist' },
    });
    expect(wrapper.find('.principal').attributes('data-initials')).toBe('ML');
    expect(
      avatar({ actor: { kind: 'agent', display_name: 'X' } })
        .find('.principal')
        .exists(),
    ).toBe(false);
  });
});
