import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { defineComponent, h, nextTick } from 'vue';
import { ACCOUNT_KEY, type AccountContext } from './account.ts';
import { resetMeForTests, useMe } from './me.ts';

const ME = { actor_id: 'a1', role: 'owner' };

function mountWith(fetchFn: typeof fetch, account?: AccountContext) {
  let me: ReturnType<typeof useMe> | undefined;
  const Probe = defineComponent({
    setup() {
      me = useMe(fetchFn);
      return () => h('p');
    },
  });
  mount(Probe, {
    global: { provide: account ? { [ACCOUNT_KEY as symbol]: account } : {} },
  });
  return () => me?.value;
}

describe('useMe', () => {
  afterEach(() => resetMeForTests());

  it('asks the server once a person is signed in', async () => {
    const fetchFn = vi.fn(async () => Response.json(ME));
    const me = mountWith(fetchFn, {
      account: { host: 'acme.test', actorId: 'a1' },
      signOut: async () => 'signed-out',
    } as unknown as AccountContext);
    await vi.waitFor(() => expect(me()).toEqual(ME));
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("doesn't ask anyone without a signed-in account", async () => {
    const fetchFn = vi.fn(async () => Response.json(ME));
    const me = mountWith(fetchFn);
    await nextTick();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(me()).toBeUndefined();
  });
});
