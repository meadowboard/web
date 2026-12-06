import {
  MAX_MESSAGES,
  type AssistantAnswer,
  type AssistantFailure,
  type AssistantMessage,
  type AssistantRequest,
} from '../connection/assistant.ts';

/** A message as the conversation keeps it: what was said, when, and what the turn did. */
export interface ConversationMessage extends AssistantMessage {
  at: string;
  /** Assistant messages: tools used in the turn, and whether it ran out of steps. */
  toolCalls?: number;
  truncated?: boolean;
}

export interface Conversation {
  messages: ConversationMessage[];
  /** The draft the assistant works on, once it saved one. */
  changeSetId?: string;
}

export const EMPTY: Conversation = { messages: [] };

/** From this many messages on, the conversation says it is near its limit. */
export const NEAR_LIMIT = 36;

/**
 * Where the conversation stands: `near` its limit, or `full`, when another turn would send more
 * messages than a request may hold. A full conversation continues in a new one.
 */
export function limitOf(conversation: Conversation): 'ok' | 'near' | 'full' {
  const count = conversation.messages.length;
  if (count + 1 > MAX_MESSAGES) return 'full';
  return count >= NEAR_LIMIT ? 'near' : 'ok';
}

/** The request for the person's next message. */
export function requestFor(
  conversation: Conversation,
  text: string,
  locale: string,
): AssistantRequest {
  return {
    messages: [
      ...conversation.messages.map(({ role, content }) => ({ role, content })),
      { role: 'user', content: text },
    ],
    locale,
    ...(conversation.changeSetId ? { change_set_id: conversation.changeSetId } : {}),
  };
}

/**
 * The conversation after an answer: the person's message and the assistant's. A turn that saved
 * no draft keeps the one the conversation already had.
 */
export function withAnswer(
  conversation: Conversation,
  text: string,
  answer: AssistantAnswer,
  now: string,
): Conversation {
  const changeSetId = answer.change_set_id ?? conversation.changeSetId;
  return {
    messages: [
      ...conversation.messages,
      { role: 'user', content: text, at: now },
      {
        role: 'assistant',
        content: answer.message.content,
        at: now,
        toolCalls: answer.tool_calls,
        truncated: answer.truncated,
      },
    ],
    ...(changeSetId ? { changeSetId } : {}),
  };
}

/**
 * The conversation after a turn failed. The person's message is not added (it stays in the
 * composer), but a draft the failed turn saved is adopted.
 */
export function withFailure(conversation: Conversation, failure: AssistantFailure): Conversation {
  const changeSetId =
    'changeSetId' in failure && failure.changeSetId ? failure.changeSetId : undefined;
  return changeSetId ? { ...conversation, changeSetId } : conversation;
}

/** A new conversation; with `keepDraft`, the assistant goes on with the same draft. */
export const startOver = (conversation: Conversation, keepDraft: boolean): Conversation =>
  keepDraft && conversation.changeSetId
    ? { messages: [], changeSetId: conversation.changeSetId }
    : { messages: [] };

/** Reads a stored conversation, ignoring anything that isn't one. */
export function parseConversation(raw: string | null): Conversation {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<Conversation>;
    const messages = Array.isArray(value.messages)
      ? value.messages.filter(
          (m): m is ConversationMessage =>
            Boolean(m) &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            typeof m.at === 'string',
        )
      : [];
    return {
      messages,
      ...(typeof value.changeSetId === 'string' ? { changeSetId: value.changeSetId } : {}),
    };
  } catch {
    return EMPTY;
  }
}

/** The key a person's conversation is kept under in session storage. */
export const storageKey = (host: string, actorId: string) =>
  `meadowboard.assistant.${host}.${actorId}`;

/** Keeps the conversation for this tab, so a reload doesn't lose it. Storage may be unavailable. */
export function loadConversation(storage: Storage | undefined, key: string): Conversation {
  try {
    return parseConversation(storage?.getItem(key) ?? null);
  } catch {
    return EMPTY;
  }
}

export function saveConversation(
  storage: Storage | undefined,
  key: string,
  conversation: Conversation,
): void {
  try {
    if (conversation.messages.length === 0 && !conversation.changeSetId) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(conversation));
  } catch {
    // A full or blocked storage only means a reload starts over.
  }
}
