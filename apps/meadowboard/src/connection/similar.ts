import { API_BASE } from './server.ts';

/** Items whose meaning is close to an item (POST /v1/search/similar, specs/model-providers.md). */

export interface SimilarItem {
  item: { id: string; project_id: string; number?: number | null; title: string };
  score: number;
}

/** The results, or the problem's reason key (`problem.unreachable` without a server). */
export type SimilarAnswer =
  | { kind: 'ok'; results: SimilarItem[] }
  | { kind: 'problem'; reasonKey: string };

export async function findSimilarItems(
  itemId: string,
  options: { limit?: number } = {},
  fetchFn: typeof fetch = fetch,
): Promise<SimilarAnswer> {
  try {
    const response = await fetchFn(`${API_BASE}/search/similar`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ item_id: itemId, limit: options.limit ?? 5 }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      results?: SimilarItem[];
      reason_key?: string;
    };
    if (response.ok) return { kind: 'ok', results: body.results ?? [] };
    return { kind: 'problem', reasonKey: body.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'problem', reasonKey: 'problem.unreachable' };
  }
}
