import { call } from './http.ts';

/** The workspace's own language model providers (specs/model-providers.md). */

export const MODEL_ROLES = ['chat', 'embeddings'] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export const PROVIDER_KINDS = ['openai_compatible', 'anthropic'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

/** Which kinds offer a role. */
export const KINDS_FOR: Record<ModelRole, readonly ProviderKind[]> = {
  chat: PROVIDER_KINDS,
  embeddings: ['openai_compatible'],
};

export interface ModelProvider {
  role: ModelRole;
  kind: ProviderKind;
  base_url: string;
  model: string;
  dimensions?: number | null;
  has_api_key: boolean;
  updated_at: string;
  reembed?: { done: number; total: number } | null;
}

export type Slots = Record<ModelRole, ModelProvider | null>;

export interface ProviderInput {
  kind: ProviderKind;
  base_url: string;
  model: string;
  dimensions?: number;
  /** Omit to keep the stored key; `null` clears it. */
  api_key?: string | null;
}

export type { Answer } from './http.ts';

export const listProviders = (fetchFn: typeof fetch = fetch) =>
  call<Slots>('GET', '/model-providers', undefined, fetchFn);

/** Saves a slot. The server tests the provider first and saves nothing if the test fails. */
export const setProvider = (role: ModelRole, input: ProviderInput, fetchFn: typeof fetch = fetch) =>
  call<ModelProvider>('PUT', `/model-providers/${role}`, input, fetchFn);

export const removeProvider = (role: ModelRole, fetchFn: typeof fetch = fetch) =>
  call<undefined>('DELETE', `/model-providers/${role}`, undefined, fetchFn);
