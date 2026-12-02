import { describe, expect, it } from 'vite-plus/test';
import { createUuidV7, timestampOf } from './uuidv7.ts';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function fixedRandom(byte: number) {
  return (bytes: Uint8Array<ArrayBuffer>) => bytes.fill(byte);
}

describe('createUuidV7', () => {
  it('produces RFC 9562 version 7 UUIDs', () => {
    const next = createUuidV7();
    for (let i = 0; i < 100; i++) expect(next()).toMatch(UUID_V7);
  });

  it('encodes the injected clock as the 48-bit timestamp', () => {
    const now = Date.UTC(2026, 11, 2, 20, 0, 0, 123);
    const next = createUuidV7({ now: () => now, random: fixedRandom(0) });
    const id = next();

    expect(id.slice(0, 13)).toBe(
      now
        .toString(16)
        .padStart(12, '0')
        .replace(/^(.{8})/, '$1-'),
    );
    expect(timestampOf(id)).toBe(now);
  });

  it('is deterministic for an injected clock and random source', () => {
    const make = () => createUuidV7({ now: () => 1_700_000_000_000, random: fixedRandom(0xab) });
    expect(make()()).toBe(make()());
  });

  it('stays strictly increasing within one millisecond', () => {
    const next = createUuidV7({ now: () => 1_700_000_000_000 });
    const ids = Array.from({ length: 10_000 }, () => next());
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('stays strictly increasing when the clock goes backwards', () => {
    let now = 1_700_000_000_500;
    const next = createUuidV7({ now: () => now });
    const first = next();
    now -= 400;
    const second = next();
    expect(second > first).toBe(true);
  });

  it('carries into the timestamp when the per-millisecond counter overflows', () => {
    const next = createUuidV7({ now: () => 1_700_000_000_000, random: fixedRandom(0xff) });
    const ids = Array.from({ length: 5_000 }, () => next());
    expect([...ids].sort()).toEqual(ids);
    expect(timestampOf(ids.at(-1) ?? '')).toBeGreaterThan(1_700_000_000_000);
  });
});
