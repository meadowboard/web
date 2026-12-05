import { API_BASE } from './server.ts';

/** Items whose meaning is close to an item or a text (POST /v1/search/similar, specs/model-providers.md). */

export interface SimilarItem {
  item: { id: string; project_id: string; number?: number | null; title: string };
  score: number;
}

/** The results, or the problem's reason key (`problem.unreachable` without a server). */
export type SimilarAnswer =
  | { kind: 'ok'; results: SimilarItem[] }
  | { kind: 'problem'; reasonKey: string };

/** Similar to an existing item (`itemId`), or to a piece of text such as a new item's title. */
export type SimilarQuery = { itemId: string } | { text: string; project?: string };

export async function findSimilarItems(
  query: SimilarQuery,
  options: { limit?: number } = {},
  fetchFn: typeof fetch = fetch,
): Promise<SimilarAnswer> {
  const body =
    'itemId' in query
      ? { item_id: query.itemId }
      : { text: query.text, ...(query.project ? { project: query.project } : {}) };
  try {
    const response = await fetchFn(`${API_BASE}/search/similar`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, limit: options.limit ?? 5 }),
    });
    const answer = (await response.json().catch(() => ({}))) as {
      results?: SimilarItem[];
      reason_key?: string;
    };
    if (response.ok) return { kind: 'ok', results: answer.results ?? [] };
    return { kind: 'problem', reasonKey: answer.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'problem', reasonKey: 'problem.unreachable' };
  }
}
