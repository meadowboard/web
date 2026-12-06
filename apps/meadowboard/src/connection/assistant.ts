import { call, UNREACHABLE, type Problem } from './http.ts';

/** The setup assistant (`POST /v1/assistant/setup`, `specs/assistant.md`). */

export interface AssistantMessage {
  role: 'user' | 'assistant';
  /** Plain text; the assistant's may contain Markdown, which is user content, never HTML. */
  content: string;
}

export interface AssistantRequest {
  /** The whole conversation, oldest first, starting and ending with the person's message. */
  messages: AssistantMessage[];
  /** The language the assistant talks and names things in. */
  locale: string;
  /** The draft an earlier answer returned, so the assistant goes on with it. */
  change_set_id?: string;
}

export interface AssistantAnswer {
  message: AssistantMessage;
  /** The change set this turn last created or updated; absent when it saved none. */
  change_set_id?: string;
  /** How many tools the assistant used in this turn. */
  tool_calls: number;
  /** The assistant ran out of steps before it finished. */
  truncated: boolean;
}

/** At most this many messages go in one request. */
export const MAX_MESSAGES = 40;
/** A message is at most this long. */
export const MAX_MESSAGE_LENGTH = 8000;

/** One turn of the conversation. Never throws; a failure is a problem. */
export const askAssistant = (request: AssistantRequest, fetchFn: typeof fetch = fetch) =>
  call<AssistantAnswer>('POST', '/assistant/setup', request, fetchFn);

/** Why a turn got no answer, as the conversation shows it. */
export type AssistantFailure =
  /** No chat model is set up (409 `assistant.chat_unavailable`). */
  | { kind: 'unavailable' }
  /** The previous message is still being answered (429); Send works again after `retryAfter`. */
  | { kind: 'busy'; retryAfter?: number }
  /** The model provider failed (502); `detail` says how. */
  | { kind: 'provider'; detail?: string; changeSetId?: string }
  /** The turn took too long (504). */
  | { kind: 'timeout'; changeSetId?: string }
  /** The person's built-in assistant is turned off (403 `assistant.agent_disabled`). */
  | { kind: 'disabled' }
  /** The person may not use the assistant any more (403 `permission.denied`). */
  | { kind: 'denied' }
  /** No answer from the server. */
  | { kind: 'offline' }
  /** Anything else, with the server's translated title when it sent one. */
  | { kind: 'other'; title?: string; reasonKey: string };

const draftOf = (problem: Problem) =>
  typeof problem.extensions.change_set_id === 'string'
    ? { changeSetId: problem.extensions.change_set_id }
    : {};

/** Maps a problem from `askAssistant` to what the conversation says about it. */
export function assistantFailure(problem: Problem): AssistantFailure {
  switch (problem.reasonKey) {
    case 'assistant.chat_unavailable':
      return { kind: 'unavailable' };
    case 'problem.rate_limited':
      return problem.retryAfter === undefined
        ? { kind: 'busy' }
        : { kind: 'busy', retryAfter: problem.retryAfter };
    case 'assistant.provider_failed':
      return {
        kind: 'provider',
        ...(problem.detail ? { detail: problem.detail } : {}),
        ...draftOf(problem),
      };
    case 'assistant.timeout':
      return { kind: 'timeout', ...draftOf(problem) };
    case 'assistant.agent_disabled':
      return { kind: 'disabled' };
    case 'permission.denied':
      return { kind: 'denied' };
    case UNREACHABLE:
      return { kind: 'offline' };
    default:
      return {
        kind: 'other',
        reasonKey: problem.reasonKey,
        ...(problem.title ? { title: problem.title } : {}),
      };
  }
}
