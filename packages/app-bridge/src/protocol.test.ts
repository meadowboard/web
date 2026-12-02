import { describe, expect, it } from 'vite-plus/test';
import {
  agreeVersion,
  envelope,
  MAX_MESSAGE_BYTES,
  parseAttachmentPick,
  parseMessage,
  sanitizeTokens,
} from './protocol.ts';

describe('parseMessage', () => {
  it.each([
    ['hello', envelope({ type: 'hello', versions: [1, 2] })],
    ['connect', envelope({ type: 'connect', version: null })],
    ['ready', envelope({ type: 'ready' })],
    ['request', envelope({ type: 'request', id: 'r1', method: 'context.get' })],
    [
      'response',
      envelope({ type: 'response', reply_to: 'r1', ok: false, error: { reason_key: 'x' } }),
    ],
    ['event', envelope({ type: 'event', event: 'theme.changed', data: {} })],
  ])('accepts a valid %s', (_type, message) => {
    expect(parseMessage(message)).toEqual(message);
  });

  it.each([
    ['unrelated traffic', { type: 'hello', versions: [1] }],
    ['another version', { mb: 'app-bridge', v: 2, type: 'ready' }],
    ['an unknown type', { mb: 'app-bridge', v: 1, type: 'eval' }],
    ['hello without versions', { mb: 'app-bridge', v: 1, type: 'hello', versions: [] }],
    ['a request without id', { mb: 'app-bridge', v: 1, type: 'request', method: 'x' }],
    [
      'an over-long id',
      { mb: 'app-bridge', v: 1, type: 'request', id: 'x'.repeat(65), method: 'x' },
    ],
    ['array params', { mb: 'app-bridge', v: 1, type: 'request', id: 'r', method: 'x', params: [] }],
    [
      'an error response without reason',
      { mb: 'app-bridge', v: 1, type: 'response', reply_to: 'r', ok: false },
    ],
    ['an event without data', { mb: 'app-bridge', v: 1, type: 'event', event: 'x' }],
    [
      'an oversized message',
      {
        mb: 'app-bridge',
        v: 1,
        type: 'event',
        event: 'x',
        data: { s: 'x'.repeat(MAX_MESSAGE_BYTES) },
      },
    ],
    ['a string', 'app-bridge'],
    ['null', null],
  ])('rejects %s', (_name, data) => {
    expect(parseMessage(data)).toBeUndefined();
  });
});

describe('helpers', () => {
  it('agrees on the highest shared version', () => {
    expect(agreeVersion([1, 3])).toBe(1);
    expect(agreeVersion([2])).toBeNull();
  });

  it('keeps only --mb- tokens with string values', () => {
    expect(
      sanitizeTokens({ '--mb-color-text': '#111', color: 'red', '--MB-x': '1', '--mb-n': 3 }),
    ).toEqual({ '--mb-color-text': '#111' });
  });

  it('accepts only https attachment picks and drops unknown fields', () => {
    const pick = { url: 'https://f.example/a', name: 'a', mime_type: 'text/plain' };
    expect(parseAttachmentPick({ ...pick, x: 1 })).toEqual(pick);
    expect(parseAttachmentPick({ ...pick, url: 'http://f.example/a' })).toBeUndefined();
    expect(parseAttachmentPick({ ...pick, preview_url: 'data:image/png;base64,' })).toBeUndefined();
    expect(parseAttachmentPick({ ...pick, name: '' })).toBeUndefined();
  });
});
