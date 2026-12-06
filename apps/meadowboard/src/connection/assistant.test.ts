import { describe, expect, it, vi } from 'vite-plus/test';
import { askAssistant, assistantFailure } from './assistant.ts';
import { UNREACHABLE, type Problem } from './http.ts';

const problem = (reasonKey: string, more: Partial<Problem> = {}): Problem => ({
  reasonKey,
  extensions: {},
  ...more,
});

describe('askAssistant', () => {
  it('posts the conversation and returns the answer', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            message: { role: 'assistant', content: 'Done.' },
            change_set_id: 'cs1',
            tool_calls: 3,
            truncated: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const answer = await askAssistant(
      { messages: [{ role: 'user', content: 'Hi' }], locale: 'cs' },
      fetchFn as unknown as typeof fetch,
    );
    expect(answer).toMatchObject({ kind: 'ok', value: { change_set_id: 'cs1', tool_calls: 3 } });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/v1/assistant/setup');
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [{ role: 'user', content: 'Hi' }],
      locale: 'cs',
    });
  });
});

describe('assistantFailure', () => {
  it.each([
    ['assistant.chat_unavailable', {}, { kind: 'unavailable' }],
    ['problem.rate_limited', { retryAfter: 30 }, { kind: 'busy', retryAfter: 30 }],
    ['problem.rate_limited', {}, { kind: 'busy' }],
    [
      'assistant.provider_failed',
      { detail: 'upstream 500', extensions: { change_set_id: 'cs1' } },
      { kind: 'provider', detail: 'upstream 500', changeSetId: 'cs1' },
    ],
    ['assistant.timeout', {}, { kind: 'timeout' }],
    [
      'assistant.timeout',
      { extensions: { change_set_id: 'cs2' } },
      { kind: 'timeout', changeSetId: 'cs2' },
    ],
    ['assistant.agent_disabled', {}, { kind: 'disabled' }],
    ['permission.denied', {}, { kind: 'denied' }],
    [UNREACHABLE, {}, { kind: 'offline' }],
    [
      'problem.payload_too_large',
      { title: 'Too long' },
      { kind: 'other', reasonKey: 'problem.payload_too_large', title: 'Too long' },
    ],
  ] as const)('maps %s', (reasonKey, more, failure) => {
    expect(assistantFailure(problem(reasonKey, more as Partial<Problem>))).toEqual(failure);
  });
});
