import type { BridgeTheme, MutationPolicy, ReadMethod, ThemeName } from '@meadowboard/app-bridge';
import { call } from '../connection/http.ts';

/**
 * The web client's side of the app bridge (specs/app-bridge.md): what an app's frame may read
 * and change, always through the public API with the person's session.
 */

/** The design tokens an app gets, so it can match the page (`AppBridgeTheme.tokens`). */
export const THEME_TOKENS = [
  '--mb-color-bg',
  '--mb-color-surface',
  '--mb-color-text',
  '--mb-color-text-muted',
  '--mb-color-border',
  '--mb-color-accent',
  '--mb-color-on-accent',
  '--mb-color-focus',
  '--mb-color-link',
  '--mb-color-danger',
] as const;

/** The theme the page shows now: the chosen one, else what the system asks for. */
export function currentThemeName(
  root: Pick<HTMLElement, 'dataset'> = document.documentElement,
  matches: (query: string) => boolean = (q) => globalThis.matchMedia?.(q).matches ?? false,
): ThemeName {
  const chosen = root.dataset.theme;
  if (
    chosen === 'light' ||
    chosen === 'dark' ||
    chosen === 'high-contrast-light' ||
    chosen === 'high-contrast-dark'
  )
    return chosen;
  const scheme = matches('(prefers-color-scheme: dark)') ? 'dark' : 'light';
  return matches('(prefers-contrast: more)') ? `high-contrast-${scheme}` : scheme;
}

/** The page's theme with the token values it computes to. */
export function currentTheme(root: HTMLElement = document.documentElement): BridgeTheme {
  const style = getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const value = style.getPropertyValue(token).trim();
    if (value) tokens[token] = value;
  }
  return { name: currentThemeName(root), tokens };
}

/**
 * The app's locale for the page's: the same language if the app has it, else English
 * (specs/app-bridge.md, Loading the iframe).
 */
export function appLocale(pageLocale: string, appLocales: readonly string[] | undefined): string {
  const locales = appLocales?.length ? appLocales : ['en'];
  if (locales.includes(pageLocale)) return pageLocale;
  const language = pageLocale.split('-')[0]!;
  return locales.find((l) => l === language || l.split('-')[0] === language) ?? 'en';
}

/** A failed API call, as the bridge passes it to the app: its reason key only. */
class ApiFailure extends Error {
  constructor(readonly reason_key: string) {
    super(reason_key);
  }
}

async function get(path: string, fetchFn: typeof fetch): Promise<unknown> {
  const answer = await call<unknown>('GET', path, undefined, fetchFn);
  if (answer.kind === 'problem') throw new ApiFailure(answer.reasonKey);
  return answer.value;
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Answers an app's read through the public API (the bridge has checked its scopes). */
export function bridgeRead(
  method: ReadMethod,
  params: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
  const id = (key: string) => encodeURIComponent(text(params[key]) ?? '');
  switch (method) {
    case 'item.get':
      return get(`/items/${id('item_id')}`, fetchFn);
    case 'project.get':
      return get(`/projects/${id('project_id')}`, fetchFn);
    case 'comments.list': {
      const query = new URLSearchParams();
      if (text(params.cursor)) query.set('cursor', text(params.cursor)!);
      if (typeof params.limit === 'number') query.set('limit', String(params.limit));
      return get(`/items/${id('item_id')}/comments?${query}`, fetchFn);
    }
    case 'items.list': {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params))
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
          query.set(key, String(value));
      return get(`/items?${query}`, fetchFn);
    }
  }
}

/** Every mutation's policy from the server (`GET /v1/mutations`), once loaded. */
let policies: Map<string, MutationPolicy> | undefined;
let loading: Promise<void> | undefined;

interface PolicyJSON extends MutationPolicy {
  name: string;
}

/**
 * Loads the mutation catalogue once. A server without it leaves the policy unknown, and every
 * change an app asks for is then treated as high risk.
 */
export function loadMutationPolicies(fetchFn: typeof fetch = fetch): Promise<void> {
  loading ??= call<{ mutations: PolicyJSON[] }>('GET', '/mutations', undefined, fetchFn).then(
    (answer) => {
      // Anything but a catalogue leaves the policy unknown, to be asked for again next time.
      if (answer.kind === 'ok' && Array.isArray(answer.value?.mutations))
        policies = new Map(
          answer.value.mutations.map((m) => [
            m.name,
            { scopes: m.scopes, actors: m.actors, risk: m.risk },
          ]),
        );
      else loading = undefined;
    },
  );
  return loading;
}

/** Forgets the loaded catalogue; for tests. */
export function resetMutationPoliciesForTests(): void {
  policies = undefined;
  loading = undefined;
}

/**
 * What the bridge needs to know about a mutation an app asks for: its scopes, which actors may
 * make it and its risk, from the server's catalogue. Without the catalogue every mutation is
 * high risk, so the person confirms each one, and the server still checks the app's scopes.
 */
export function appMutationPolicy(name: string): MutationPolicy | undefined {
  if (policies) return policies.get(name);
  return /^[a-z][A-Za-z]{1,63}$/.test(name)
    ? { scopes: [], actors: ['app'], risk: 'high' }
    : undefined;
}

/** Submits a mutation for an app, which the server records as the app acting for the person. */
export async function submitForApp(
  appId: string,
  mutation: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
  const answer = await call<unknown>(
    'POST',
    '/mutations',
    { ...mutation, via_app: appId },
    fetchFn,
  );
  if (answer.kind === 'problem') throw new ApiFailure(answer.reasonKey);
  return answer.value;
}
