import { API_BASE } from './server.ts';

/** Charts of how a set of items moved over time (specs/insights.md). */

export type InsightChart = 'burn_up' | 'cumulative_flow' | 'cycle_time' | 'flow';

export interface InsightQuery {
  chart: InsightChart;
  filter?: unknown;
  from: string;
  to: string;
  interval?: 'day' | 'week';
  time_zone?: string;
  today?: string;
  measure?: 'count' | 'estimate';
}

export interface InsightPoint {
  date: string;
  values: Record<string, number | null>;
}

export interface InsightSeries {
  chart: InsightChart;
  interval: 'day' | 'week';
  measure?: 'count' | 'estimate';
  items: number;
  points: InsightPoint[];
  /** The values over the whole range, as if it were one bucket; servers before it leave it out. */
  summary?: Record<string, number | null>;
}

/** The series, or the problem's reason key (`problem.unreachable` without a server). */
export type InsightAnswer =
  | { kind: 'ok'; series: InsightSeries }
  | { kind: 'problem'; reasonKey: string };

export async function getInsightSeries(
  query: InsightQuery,
  fetchFn: typeof fetch = fetch,
): Promise<InsightAnswer> {
  try {
    const response = await fetchFn(`${API_BASE}/insights/series`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(query),
    });
    const body = (await response.json().catch(() => ({}))) as InsightSeries & {
      reason_key?: string;
    };
    if (response.ok) return { kind: 'ok', series: body };
    return { kind: 'problem', reasonKey: body.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'problem', reasonKey: 'problem.unreachable' };
  }
}

/** The viewer's IANA time zone, which decides where the chart's days begin. */
export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** `day` moved by `days` calendar days (dates are YYYY-MM-DD, read as UTC). */
export function addDays(day: string, days: number): string {
  const time = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

/** Round, evenly spaced axis ticks from 0 up to at least `max`, in whole steps of 1, 2 or 5. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? 10 * magnitude,
  );
  const ticks: number[] = [];
  for (let value = 0; value < max + step; value += step) {
    ticks.push(value);
    if (value >= max) break;
  }
  return ticks;
}
