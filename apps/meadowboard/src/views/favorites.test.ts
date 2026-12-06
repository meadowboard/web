import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API gateway', archived_at: null } },
  {
    kind: 'team',
    record: { id: 't1', key: 'DES', name: 'Design', color_token: 'green', member_actor_ids: [] },
  },
];

const FAVORITES = [
  { kind: 'project', id: 'p1' },
  // A favourite out of sight keeps its place but is not shown.
  { kind: 'view', id: 'gone' },
  { kind: 'team', id: 't1' },
  { kind: 'project', id: 'p2' },
];

async function open() {
  const mounted = await mountApp({ path: '/', records });
  await mounted.engine.mutate('setFavorites', { favorites: FAVORITES });
  await flush();
  return mounted;
}

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const section = 'section[aria-labelledby$="-favorites"]';
const names = (wrapper: Wrapper) =>
  wrapper.findAll(`${section} li > a`).map((a) => a.text().replace(/\s+/g, ' '));

async function choose(wrapper: Wrapper, index: number, label: string) {
  await wrapper.findAll(`${section} .favorite-menu button`)[index]!.trigger('click');
  await flush();
  await wrapper
    .findAll(`${section} [role="menuitem"]`)
    .find((item) => item.text() === label)!
    .trigger('click');
  await flush();
}

describe('favourites in the sidebar', () => {
  it('moves a favourite up and down, and removes one, from its menu', async () => {
    const { wrapper, engine } = await open();
    expect(names(wrapper)).toEqual(['WEB Website', 'Design', 'API API gateway']);
    expect(wrapper.findAll(`${section} .favorite-menu button`)[0]!.text()).toBe(
      'Options for Website',
    );

    await choose(wrapper, 2, 'Move up');
    expect(names(wrapper)).toEqual(['WEB Website', 'API API gateway', 'Design']);
    // The hidden favourite stays where it was.
    expect(
      (engine.list('favorites')[0] as unknown as { list: { id: string }[] }).list.map((f) => f.id),
    ).toEqual(['p1', 'gone', 'p2', 't1']);

    await choose(wrapper, 0, 'Move down');
    expect(names(wrapper)).toEqual(['API API gateway', 'WEB Website', 'Design']);

    await choose(wrapper, 2, 'Remove from favourites');
    expect(names(wrapper)).toEqual(['API API gateway', 'WEB Website']);
    wrapper.unmount();
  });

  it('offers no move past either end', async () => {
    const { wrapper } = await open();
    await wrapper.findAll(`${section} .favorite-menu button`)[0]!.trigger('click');
    await flush();
    const up = wrapper
      .findAll(`${section} [role="menuitem"]`)
      .find((item) => item.text() === 'Move up')!;
    expect(up.attributes('aria-disabled')).toBe('true');
    wrapper.unmount();
  });
});
