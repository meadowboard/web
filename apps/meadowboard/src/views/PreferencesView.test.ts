import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetPreferencesForTests } from '../preferences.ts';
import { flush, mountApp } from '../test-utils.ts';

const root = document.documentElement;

describe('PreferencesView', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    delete root.dataset.theme;
    delete root.dataset.density;
    delete root.dataset.motion;
    delete root.dataset.sidebar;
  });

  afterEach(() => {
    resetPreferencesForTests();
    delete root.dataset.theme;
    delete root.dataset.density;
    delete root.dataset.motion;
    delete root.dataset.sidebar;
  });

  it('is reached from the main navigation and names each group of choices', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    expect(wrapper.find('main h1').text()).toBe('Preferences');
    expect(document.title).toBe('Preferences · Meadowboard');
    expect(wrapper.findAll('main legend').map((legend) => legend.text())).toEqual([
      'Theme',
      'Contrast',
      'Density',
      'Motion',
      'Sidebar',
      'First day of the week',
      'Clock',
    ]);
    expect(wrapper.get('header nav a[href="/preferences"]').attributes('aria-current')).toBe(
      'page',
    );
    // Every choice starts by following the system.
    const checked = wrapper.findAll<HTMLInputElement>('main input[type="radio"]:checked');
    expect(checked.map((input) => input.element.value)).toEqual([
      'system',
      'system',
      'system',
      'system',
      'start',
      'system',
      'system',
    ]);
    wrapper.unmount();
  });

  it('sends each choice to the server, and applies one made on another device', async () => {
    const { wrapper, engine } = await mountApp({ path: '/preferences' });
    await wrapper.get('main input[type="radio"][value="dark"]').setValue(true);
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setPreferences', { preferences: { theme: 'dark' } }],
    ]);

    await engine.mutate('setPreferences', { preferences: { sidebar: 'end' } });
    await flush();
    expect(root.dataset.sidebar).toBe('end');
    expect(
      wrapper.get<HTMLInputElement>('main input[type="radio"][value="end"]').element.checked,
    ).toBe(true);
    wrapper.unmount();
  });

  it('applies and saves theme, contrast and density at once', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    await wrapper.get('main input[type="radio"][value="dark"]').setValue(true);
    await wrapper.get('main input[type="radio"][value="more"]').setValue(true);
    await wrapper.get('main input[type="radio"][value="comfortable"]').setValue(true);
    await flush();

    expect(root.dataset.theme).toBe('high-contrast-dark');
    expect(root.dataset.density).toBe('comfortable');
    expect(JSON.parse(localStorage.getItem('meadowboard.preferences') ?? '{}')).toEqual({
      theme: 'dark',
      contrast: 'more',
      density: 'comfortable',
      motion: 'system',
      sidebar: 'start',
      language: 'system',
      week_start: 'system',
      time_format: 'system',
    });
    wrapper.unmount();
  });

  it('sets the first day of the week and the clock, naming each default', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    const labels = (name: string) =>
      wrapper
        .findAll(`main input[name$="-${name}"]`)
        .map((input) => input.element.parentElement!.textContent!.trim());
    // English as written here (en, not en-GB) starts weeks on Sunday and uses a 12-hour clock.
    expect(labels('week-start')).toEqual([
      'Language default (Sunday)',
      'Monday',
      'Saturday',
      'Sunday',
    ]);
    expect(labels('time-format')).toEqual(['Language default (12-hour)', '12-hour', '24-hour']);
    const example = () => wrapper.get('main .example').text();
    expect(example()).toMatch(/2:30\sPM$/);
    await wrapper.get('main input[name$="-time-format"][value="24h"]').setValue(true);
    await wrapper.get('main input[name$="-week-start"][value="monday"]').setValue(true);
    await flush();
    expect(example()).toMatch(/14:30$/);
    expect(example()).toMatch(/^Dates and times look like this: \w+day, /);
    const saved = JSON.parse(localStorage.getItem('meadowboard.preferences') ?? '{}');
    expect([saved.week_start, saved.time_format]).toEqual(['monday', '24h']);
    const { chosenFirstDay, chosenHourCycle } = await import('../i18n/region.ts');
    expect([chosenFirstDay().value, chosenHourCycle().value]).toEqual([1, 'h23']);
    wrapper.unmount();
  });

  it('sets motion and the sidebar side, and names the sides left and right', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    const sides = wrapper.findAll('main input[name$="-sidebar"]');
    expect(sides.map((input) => input.element.parentElement?.textContent?.trim())).toEqual([
      'Left',
      'Right',
    ]);
    await wrapper.get('main input[type="radio"][value="off"]').setValue(true);
    await wrapper.get('main input[type="radio"][value="end"]').setValue(true);
    await flush();
    expect(root.dataset.motion).toBe('off');
    expect(root.dataset.sidebar).toBe('end');
    wrapper.unmount();
  });

  it('switches the interface language and names each language in itself', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    const select = wrapper.get<HTMLSelectElement>('main select');
    const names = select.findAll('option[lang]').map((option) => option.text());
    expect(names).toEqual(['English', 'čeština', 'Deutsch']);

    await select.setValue('de');
    await flush();
    expect(root.lang).toBe('de');
    expect(document.querySelector('[role="status"], [aria-live]')).not.toBeNull();

    await select.setValue('en');
    await flush();
    expect(root.lang).toBe('en');
    expect(wrapper.find('main h1').text()).toBe('Preferences');
    wrapper.unmount();
  });

  describe('account', () => {
    const account = { host: 'acme.test', actorId: 'a1' };
    // Sign-ins and connections load from the server; these tests don't look at them.
    beforeEach(() => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 503 })),
      );
    });
    afterEach(() => vi.unstubAllGlobals());
    const sectionTitles = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
      wrapper.findAll('main h2').map((h) => h.text());

    it('has no account section without a server', async () => {
      const { wrapper } = await mountApp({ path: '/preferences' });
      expect(sectionTitles(wrapper)).not.toContain('Account');
      wrapper.unmount();
    });

    it('signs out and goes to sign-in', async () => {
      const signOut = vi.fn(async () => 'signed-out' as const);
      const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);
      try {
        const { wrapper } = await mountApp({ path: '/preferences', account: { account, signOut } });
        expect(sectionTitles(wrapper)).toContain('Account');
        expect(wrapper.text()).toContain('Signed in to acme.test.');
        await wrapper
          .findAll('main button')
          .find((b) => b.text() === 'Sign out')!
          .trigger('click');
        await flush();
        expect(signOut).toHaveBeenCalledOnce();
        expect(assign).toHaveBeenCalledWith('/sign-in');
        wrapper.unmount();
      } finally {
        assign.mockRestore();
      }
    });

    it('says when signing out needs a connection', async () => {
      const signOut = vi.fn(async () => 'unreachable' as const);
      const { wrapper } = await mountApp({ path: '/preferences', account: { account, signOut } });
      await wrapper
        .findAll('main button')
        .find((b) => b.text() === 'Sign out')!
        .trigger('click');
      await flush();
      expect(wrapper.get('.sign-out-error').text()).toContain("Couldn't sign out");
      wrapper.unmount();
    });
  });
});
