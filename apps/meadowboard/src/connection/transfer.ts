import { API_BASE } from './server.ts';

/** Exporting and importing a workspace's data (specs/export.md). */

export interface ExportJob {
  id: string;
  status: 'running' | 'ready' | 'failed' | 'expired';
  created_at: string;
  counts?: Record<string, number>;
  download_url?: string | null;
  expires_at?: string | null;
}

export interface ImportProblem {
  reason_key: string;
  pointer: string;
  detail?: string;
}

export interface ImportJob {
  id: string;
  status: 'validating' | 'applying' | 'done' | 'failed';
  dry_run: boolean;
  created_at: string;
  finished_at?: string | null;
  counts: Record<string, number>;
  problems: ImportProblem[];
}

/** A job, or the problem's reason key (`problem.unreachable` without a server). */
export type JobAnswer<T> = { kind: 'ok'; job: T } | { kind: 'problem'; reasonKey: string };

async function send<T>(
  path: string,
  init: { method: string; contentType?: string; body?: BodyInit },
  fetchFn: typeof fetch,
): Promise<JobAnswer<T>> {
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (init.contentType) headers['content-type'] = init.contentType;
    const response = await fetchFn(`${API_BASE}${path}`, {
      method: init.method,
      credentials: 'same-origin',
      headers,
      body: init.body,
    });
    const body = (await response.json().catch(() => ({}))) as T & { reason_key?: string };
    if (response.ok) return { kind: 'ok', job: body };
    return { kind: 'problem', reasonKey: body.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'problem', reasonKey: 'problem.unreachable' };
  }
}

/** Starts an export of `projects`, or of every project the caller can see. */
export const startExport = (
  options: { projects?: string[]; includeEvents: boolean },
  fetchFn: typeof fetch = fetch,
) =>
  send<ExportJob>(
    '/exports',
    {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({
        ...(options.projects ? { projects: options.projects } : {}),
        include_events: options.includeEvents,
      }),
    },
    fetchFn,
  );

export const getExport = (id: string, fetchFn: typeof fetch = fetch) =>
  send<ExportJob>(`/exports/${encodeURIComponent(id)}`, { method: 'GET' }, fetchFn);

/** Uploads an export document. A dry run only checks it and reports what would happen. */
export const startImport = (
  document: Blob,
  options: { dryRun: boolean; remapIds: boolean },
  fetchFn: typeof fetch = fetch,
) => {
  const query = new URLSearchParams({
    dry_run: String(options.dryRun),
    id_conflict: options.remapIds ? 'remap' : 'reject',
  });
  return send<ImportJob>(
    `/imports?${query}`,
    { method: 'POST', contentType: 'application/json', body: document },
    fetchFn,
  );
};

export const getImport = (id: string, fetchFn: typeof fetch = fetch) =>
  send<ImportJob>(`/imports/${encodeURIComponent(id)}`, { method: 'GET' }, fetchFn);

/** How long to wait before asking about a job again: quickly at first, then less often. */
export const pollDelay = (attempt: number): number => Math.min(500 * 2 ** attempt, 5000);
