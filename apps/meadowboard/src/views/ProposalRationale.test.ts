import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { createI18n } from '../i18n/index.ts';
import ProposalRationale from './ProposalRationale.vue';

const i18n = createI18n({
  locale: 'en',
  messages: {
    'proposal.why': 'Why',
    'proposal.showMore': 'Show more',
    'proposal.showLess': 'Show less',
  },
});
const render = (source: string) =>
  mount(ProposalRationale, {
    props: { source },
    global: { plugins: [i18n] },
    attachTo: document.body,
  });

/** Makes every element report a scroll height taller than its box, as a long reason does. */
function overflowing() {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(120);
}

afterEach(() => vi.restoreAllMocks());

describe('ProposalRationale', () => {
  it('shows the reason as sanitised Markdown under a "Why" label', () => {
    const wrapper = render('The fix is **merged**. <img src="https://evil.test/x.png">');
    expect(wrapper.get('.label').text()).toBe('Why');
    expect(wrapper.get('.rationale strong').text()).toBe('merged');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.get('.body').attributes('translate')).toBe('no');
    // A short reason fits, so there is nothing more to show.
    expect(wrapper.find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('clamps a long reason, and Show more and Show less toggle the rest', async () => {
    overflowing();
    const wrapper = render('A long reason.');
    await nextTick();
    const body = wrapper.get('.body');
    const button = wrapper.get('button');
    expect(body.classes()).toContain('clamped');
    expect(button.text()).toBe('Show more');
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(button.attributes('aria-controls')).toBe(body.attributes('id'));
    await button.trigger('click');
    expect(body.classes()).not.toContain('clamped');
    expect(button.text()).toBe('Show less');
    expect(button.attributes('aria-expanded')).toBe('true');
    await button.trigger('click');
    expect(body.classes()).toContain('clamped');
    wrapper.unmount();
  });

  it('shows all of a clamped reason when focus moves into it', async () => {
    overflowing();
    const wrapper = render('See [the pull request](https://example.test/pr/1).');
    await nextTick();
    (wrapper.get('a').element as HTMLElement).focus();
    await nextTick();
    expect(wrapper.get('.body').classes()).not.toContain('clamped');
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('true');
    wrapper.unmount();
  });
});
