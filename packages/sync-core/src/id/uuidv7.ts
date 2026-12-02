export interface UuidV7Options {
  /** Milliseconds since the Unix epoch. Defaults to `Date.now`. */
  now?: () => number;
  /** Fills the array with random bytes. Defaults to `crypto.getRandomValues`. */
  random?: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
}

const COUNTER_MAX = 0xfff;

/**
 * Creates a generator of UUIDv7 identifiers (RFC 9562).
 *
 * IDs from one generator are strictly increasing, even within one millisecond or when the
 * clock goes backwards: the 12-bit `rand_a` field is a counter seeded at random each
 * millisecond (method 1 of RFC 9562, section 6.2), and the timestamp moves forward when the
 * counter overflows.
 */
export function createUuidV7(options: UuidV7Options = {}): () => string {
  const now = options.now ?? (() => Date.now());
  const random =
    options.random ?? ((bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes));
  let lastMs = -1;
  let counter = 0;

  return () => {
    const bytes = random(new Uint8Array(16));
    let ms = Math.max(Math.floor(now()), 0);

    if (ms > lastMs) {
      // Seed with the top bit clear, leaving room for at least 2048 increments.
      counter = (((bytes[6] ?? 0) << 8) | (bytes[7] ?? 0)) & 0x7ff;
    } else {
      ms = lastMs;
      counter++;
      if (counter > COUNTER_MAX) {
        ms++;
        counter = 0;
      }
    }
    lastMs = ms;

    // 48-bit big-endian timestamp.
    for (let i = 5; i >= 0; i--) {
      bytes[i] = ms % 256;
      ms = Math.floor(ms / 256);
    }
    bytes[6] = 0x70 | (counter >> 8);
    bytes[7] = counter & 0xff;
    bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);

    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

/** The millisecond timestamp encoded in a UUIDv7. */
export function timestampOf(id: string): number {
  return parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}

/** A process-wide generator for code that does not need to inject a clock. */
export const uuidv7 = createUuidV7();
