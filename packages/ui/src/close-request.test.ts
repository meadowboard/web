import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { defineComponent, h, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useCloseRequest } from './close-request.ts';

class FakeWatcher {
  static all: FakeWatcher[] = [];
  onclose: (() => void) | null = null;
  destroyed = false;
  constructor() {
    FakeWatcher.all.push(this);
  }
  destroy() {
    this.destroyed = true;
  }
  /** What the browser does on back or Escape. */
  requestClose() {
    if (!this.destroyed) this.onclose?.();
    this.destroyed = true;
  }
}

function harness() {
  const open = ref(false);
  const close = vi.fn(() => {
    open.value = false;
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        useCloseRequest(open, close);
        return () => h('div');
      },
    }),
  );
  return { open, close, wrapper };
}

afterEach(() => {
  FakeWatcher.all = [];
  vi.unstubAllGlobals();
});

describe('useCloseRequest', () => {
  it('closes on a close request while open, and lets go of the watcher when closed', async () => {
    vi.stubGlobal('CloseWatcher', FakeWatcher);
    const { open, close } = harness();
    expect(FakeWatcher.all).toHaveLength(0);
    open.value = true;
    await nextTick();
    expect(FakeWatcher.all).toHaveLength(1);
    FakeWatcher.all[0]!.requestClose();
    expect(close).toHaveBeenCalledOnce();
    expect(open.value).toBe(false);
    await nextTick();

    open.value = true;
    await nextTick();
    open.value = false;
    await nextTick();
    expect(FakeWatcher.all[1]!.destroyed).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it('lets go of the watcher when unmounted', async () => {
    vi.stubGlobal('CloseWatcher', FakeWatcher);
    const { open, wrapper } = harness();
    open.value = true;
    await nextTick();
    wrapper.unmount();
    expect(FakeWatcher.all[0]!.destroyed).toBe(true);
  });

  it('does nothing where the browser has no CloseWatcher', async () => {
    vi.stubGlobal('CloseWatcher', undefined);
    const { open, close } = harness();
    open.value = true;
    await nextTick();
    expect(close).not.toHaveBeenCalled();
  });
});
