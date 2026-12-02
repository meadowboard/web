import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import App from './App.vue';

describe('App shell', () => {
  it('renders the banner and main landmarks', () => {
    const wrapper = mount(App, { attachTo: document.body });

    expect(wrapper.find('header').exists()).toBe(true);
    expect(wrapper.find('main#main').exists()).toBe(true);

    wrapper.unmount();
  });
});
