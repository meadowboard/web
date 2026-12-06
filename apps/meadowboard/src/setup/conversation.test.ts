import { describe, expect, it } from 'vite-plus/test';
import {
  EMPTY,
  limitOf,
  loadConversation,
  parseConversation,
  requestFor,
  saveConversation,
  startOver,
  withAnswer,
  withFailure,
  type Conversation,
} from './conversation.ts';

const NOW = '2026-12-06T10:00:00Z';
const answer = (content: string, change_set_id?: string) => ({
  message: { role: 'assistant' as const, content },
  ...(change_set_id ? { change_set_id } : {}),
  tool_calls: 2,
  truncated: false,
});
const turns = (n: number): Conversation => ({
  messages: Array.from({ length: n }, (_, i) => ({
    role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
    content: `m${i}`,
    at: NOW,
  })),
});

describe('the setup conversation', () => {
  it('sends the whole conversation, the new message and the draft', () => {
    const first = withAnswer(EMPTY, 'We are a support team', answer('Drafted.', 'cs1'), NOW);
    expect(requestFor(first, 'Add a Billing label', 'de')).toEqual({
      messages: [
        { role: 'user', content: 'We are a support team' },
        { role: 'assistant', content: 'Drafted.' },
        { role: 'user', content: 'Add a Billing label' },
      ],
      locale: 'de',
      change_set_id: 'cs1',
    });
    expect(requestFor(EMPTY, 'Hi', 'en')).toEqual({
      messages: [{ role: 'user', content: 'Hi' }],
      locale: 'en',
    });
  });

  it('keeps the draft when a turn saves none, and takes a new one', () => {
    const first = withAnswer(EMPTY, 'a', answer('b', 'cs1'), NOW);
    expect(withAnswer(first, 'c', answer('d'), NOW).changeSetId).toBe('cs1');
    expect(withAnswer(first, 'c', answer('d', 'cs2'), NOW).changeSetId).toBe('cs2');
    expect(withAnswer(EMPTY, 'a', answer('b'), NOW).changeSetId).toBeUndefined();
  });

  it('records what an answer did', () => {
    const next = withAnswer(EMPTY, 'a', { ...answer('b'), truncated: true }, NOW);
    expect(next.messages[1]).toEqual({
      role: 'assistant',
      content: 'b',
      at: NOW,
      toolCalls: 2,
      truncated: true,
    });
  });

  it('adopts the draft a failed turn saved, without adding the message', () => {
    expect(withFailure(EMPTY, { kind: 'timeout', changeSetId: 'cs3' })).toEqual({
      messages: [],
      changeSetId: 'cs3',
    });
    const first = withAnswer(EMPTY, 'a', answer('b', 'cs1'), NOW);
    expect(withFailure(first, { kind: 'provider' })).toBe(first);
  });

  it('is near its limit from 36 messages and full at 40', () => {
    expect(limitOf(turns(34))).toBe('ok');
    expect(limitOf(turns(36))).toBe('near');
    expect(limitOf(turns(38))).toBe('near');
    expect(limitOf(turns(40))).toBe('full');
  });

  it('starts over with or without the draft', () => {
    const conversation = { ...turns(4), changeSetId: 'cs1' };
    expect(startOver(conversation, true)).toEqual({ messages: [], changeSetId: 'cs1' });
    expect(startOver(conversation, false)).toEqual({ messages: [] });
  });

  it('restores a stored conversation and ignores anything else', () => {
    const stored = { ...turns(2), changeSetId: 'cs1' };
    expect(parseConversation(JSON.stringify(stored))).toEqual(stored);
    expect(parseConversation('not json')).toEqual(EMPTY);
    expect(
      parseConversation(JSON.stringify({ messages: [{ role: 'system', content: 'x' }] })),
    ).toEqual(EMPTY);
  });

  it('keeps the conversation in storage and forgets an empty one', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    } as unknown as Storage;
    saveConversation(storage, 'k', turns(2));
    expect(loadConversation(storage, 'k')).toEqual(turns(2));
    saveConversation(storage, 'k', EMPTY);
    expect(data.has('k')).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(loadConversation(broken, 'k')).toEqual(EMPTY);
  });
});
