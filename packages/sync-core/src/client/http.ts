import type { Mutation, MutationResult, Snapshot } from '../protocol.ts';
import { CursorTooOldError, type EventPage, type SyncTransport } from './transport.ts';

/** RFC 9457 problem details, with Meadowboard's localisable `reason_key`. */
export interface Problem {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  reason_key?: string;
}

/** A response the client cannot use. `problem` holds the body when the server sent one. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem | undefined,
    /** From a `Retry-After` header: how long to wait before trying again. */
    readonly retryAfterMs?: number,
  ) {
    super(problem?.title ?? `HTTP ${status}`);
    this.name = 'HttpError';
  }
}

/** Parses `Retry-After` (delay seconds or an HTTP date) into milliseconds from `now`. */
export function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

export interface HttpTransportOptions {
  /** The API base, for example `/v1` or `https://example.meadowboard.com/v1`. */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Extra headers per request, for example an `Authorization` bearer token. */
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
  /** Defaults to `same-origin`, so the web client's session cookie is sent. */
  credentials?: RequestCredentials;
  /** Current time in milliseconds, for `Retry-After` dates. */
  now?: () => number;
}

/** Status codes that mean "try again later", not "the server refused this mutation". */
const RETRYABLE = new Set([401, 408, 425, 429]);

/**
 * The HTTP transport from `specs/openapi/v1.yaml`: `GET /sync/snapshot`,
 * `GET /sync/events` (410 when the cursor is too old) and `POST /mutations`.
 *
 * A mutation the server refuses with a 4xx problem (other than authentication and rate
 * limits) or with `501` comes back as a `rejected` result with the problem's `reason_key`, so
 * it leaves the queue instead of being retried forever. Network failures, `429`, `401` and
 * other 5xx responses are transient (`specs/mutations/README.md`): they reject with an
 * {@link HttpError}, carrying any `Retry-After`, and the client keeps the queue and retries.
 */
export class HttpTransport implements SyncTransport {
  private readonly base: string;

  constructor(private readonly options: HttpTransportOptions) {
    this.base = options.baseUrl.replace(/\/+$/, '');
  }

  snapshot(scopes: readonly string[]): Promise<Snapshot> {
    const query = new URLSearchParams({ scope: scopes.join(',') });
    return this.json<Snapshot>(`/sync/snapshot?${query}`);
  }

  async events(after: number, limit: number): Promise<EventPage> {
    const query = new URLSearchParams({ after: String(after), limit: String(limit) });
    try {
      return await this.json<EventPage>(`/sync/events?${query}`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 410) throw new CursorTooOldError();
      throw error;
    }
  }

  async submit(mutation: Mutation): Promise<MutationResult> {
    try {
      return await this.json<MutationResult>('/mutations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mutation),
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 501) {
        return {
          status: 'rejected',
          reason_key: error.problem?.reason_key ?? 'mutation.not_implemented',
        };
      }
      if (
        error instanceof HttpError &&
        error.status >= 400 &&
        error.status < 500 &&
        !RETRYABLE.has(error.status)
      ) {
        return {
          status: 'rejected',
          reason_key: error.problem?.reason_key ?? 'mutation.rejected',
        };
      }
      throw error;
    }
  }

  private async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const extra = (await this.options.headers?.()) ?? {};
    const response = await (this.options.fetch ?? globalThis.fetch)(`${this.base}${path}`, {
      ...init,
      credentials: this.options.credentials ?? 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(init.headers as Record<string, string>),
        ...extra,
      },
    });
    if (!response.ok) {
      let problem: Problem | undefined;
      try {
        problem = (await response.json()) as Problem;
      } catch {
        problem = undefined;
      }
      throw new HttpError(
        response.status,
        problem,
        parseRetryAfter(response.headers.get('Retry-After'), (this.options.now ?? Date.now)()),
      );
    }
    return (await response.json()) as T;
  }
}
