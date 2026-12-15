import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DEMO_ACTOR_ID } from '../demo/data.ts';
import { openDemoEngine, openLocalEngine } from './local.ts';
import { setMemoryOnly, useMemoryOnly } from './storage-mode.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  setMemoryOnly(false);
});

describe('openDemoEngine', () => {
  it('starts with the sample workspace, signed in as the demo user', async () => {
    const engine = await openDemoEngine(new Date('2026-12-04T12:00:00Z'));
    expect(engine.actorId).toBe(DEMO_ACTOR_ID);
    expect(engine.lastSeq).toBe(1);
    expect(engine.list('project').map((p) => p.key)).toEqual(['APP', 'WEB', 'OPS']);
    expect(engine.list('item').length).toBeGreaterThan(20);
  });
});

describe('openLocalEngine', () => {
  it('works in memory, and says so, when the browser refuses to store data', async () => {
    vi.stubGlobal('indexedDB', {
      open() {
        throw new DOMException('The user denied permission', 'SecurityError');
      },
    });
    const engine = await openLocalEngine({ database: 'refused' });
    expect(engine.lastSeq).toBeNull();
    expect(useMemoryOnly().value).toBe(true);
  });
});
