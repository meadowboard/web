import { mount, RouterLinkStub } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import { createI18n } from '../i18n/index.ts';
import PageCrumbs from './PageCrumbs.vue';

const i18n = createI18n({ locale: 'en', messages: { 'nav.breadcrumb': 'Breadcrumb' } });
const crumbs = (props: Record<string, unknown>) =>
  mount(PageCrumbs, {
    props: props as never,
    global: { plugins: [i18n], stubs: { RouterLink: RouterLinkStub } },
  });

describe('PageCrumbs', () => {
  it('lists the links, then the current page, with a chevron between each', () => {
    const wrapper = crumbs({
      links: [
        { label: 'Projects', to: { name: 'projects' } },
        { label: 'Website', to: { name: 'project', params: { projectKey: 'WEB' } } },
      ],
      current: 'WEB-12',
    });
    expect(wrapper.get('nav').attributes('aria-label')).toBe('Breadcrumb');
    const items = wrapper.findAll('ol > li');
    expect(items.map((li) => li.text())).toEqual(['Projects', 'Website', 'WEB-12']);
    expect(items.map((li) => li.find('.separator').exists())).toEqual([false, true, true]);
    expect(items[2]!.attributes('aria-current')).toBe('page');
    expect(wrapper.findAllComponents(RouterLinkStub).map((l) => l.props('to'))).toEqual([
      { name: 'projects' },
      { name: 'project', params: { projectKey: 'WEB' } },
    ]);
  });

  it('leaves the current page out when the heading below names it', () => {
    const wrapper = crumbs({ links: [{ label: 'Teams', to: { name: 'teams' } }] });
    expect(wrapper.findAll('ol > li').map((li) => li.text())).toEqual(['Teams']);
    expect(wrapper.find('[aria-current]').exists()).toBe(false);
  });

  it('keeps names and keys from being machine-translated when asked', () => {
    const wrapper = crumbs({
      links: [{ label: 'Website', to: '/projects/WEB', translate: false }],
      current: 'WEB-12',
      currentTranslate: false,
    });
    expect(wrapper.findAll('[translate="no"]').map((e) => e.text())).toEqual(['Website', 'WEB-12']);
  });
});
