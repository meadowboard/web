import { API_BASE } from './server.ts';

/**
 * A problem the server answered with (RFC 9457, `specs/api-conventions.md`, Errors), or
 * `problem.unreachable` when there was no answer. `title` arrives translated and is shown as
 * the server wrote it; `reasonKey` picks a message of our own when there is no title.
 */
export interface Problem {
  reasonKey: string;
  title?: string;
  detail?: string;
  /** The HTTP status, absent when the server could not be reached. */
  status?: number;
  /** Seconds from `Retry-After`, when the server sent it. */
  retryAfter?: number;
  /** Members beyond the standard ones, such as a conflict's `config_version`. */
  extensions: Record<string, unknown>;
}

export type Answer<T> = { kind: 'ok'; value: T } | ({ kind: 'problem' } & Problem);

export const UNREACHABLE = 'problem.unreachable';

const STANDARD = new Set(['type', 'title', 'status', 'detail', 'instance', 'reason_key']);

/** Reads a problem from a failed response's JSON body. */
export function readProblem(response: Response, body: unknown): Problem {
  const json = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (key: string) => (typeof json[key] === 'string' ? (json[key] as string) : undefined);
  const extensions: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(json)) if (!STANDARD.has(key)) extensions[key] = value;
  const retry = Number(response.headers.get('retry-after'));
  return {
    reasonKey: text('reason_key') ?? UNREACHABLE,
    ...(text('title') ? { title: text('title') } : {}),
    ...(text('detail') ? { detail: text('detail') } : {}),
    status: response.status,
    ...(response.headers.has('retry-after') && Number.isFinite(retry) && retry >= 0
      ? { retryAfter: retry }
      : {}),
    extensions,
  };
}

/**
 * Calls the public API under `/v1` with the session cookie and JSON in both directions.
 * Never throws: a network failure is the problem `problem.unreachable`.
 */
export async function call<T>(
  method: string,
  path: string,
  body: unknown,
  fetchFn: typeof fetch = fetch,
  options: { locale?: string } = {},
): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetchFn(`${API_BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        ...(options.locale ? { 'accept-language': options.locale } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { kind: 'problem', reasonKey: UNREACHABLE, extensions: {} };
  }
  if (response.status === 204) return { kind: 'ok', value: undefined as T };
  const json: unknown = await response.json().catch(() => ({}));
  if (response.ok) return { kind: 'ok', value: json as T };
  return { kind: 'problem', ...readProblem(response, json) };
}
