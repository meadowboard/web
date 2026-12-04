import { describe, expect, it } from 'vite-plus/test';
import { DEMO_ACTOR_ID } from '../demo/data.ts';
import { openDemoEngine } from './local.ts';

describe('openDemoEngine', () => {
  it('starts with the sample workspace, signed in as the demo user', async () => {
    const engine = await openDemoEngine(new Date('2026-12-04T12:00:00Z'));
    expect(engine.actorId).toBe(DEMO_ACTOR_ID);
    expect(engine.lastSeq).toBe(1);
    expect(engine.list('project').map((p) => p.key)).toEqual(['APP', 'WEB', 'OPS']);
    expect(engine.list('item').length).toBeGreaterThan(20);
  });
});
