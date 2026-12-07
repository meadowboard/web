import { uuidv7 } from '@meadowboard/sync-core';
import { call, type Answer } from './http.ts';
import { submitMutation, type MutationAnswer } from './mutation.ts';

/** Change sets: configuration changes drafted together and applied together (`specs/change-sets.md`). */

/** One configuration mutation of a change set. Ids may be `{"$new": alias}` until stored. */
export interface ChangeSetStep {
  name: string;
  version: number;
  args: Record<string, unknown>;
}

export type ChangeSetStatus = 'open' | 'applied' | 'discarded';

/** The playbook and answers a change set was rendered from, as its author recorded them. */
export interface ChangeSetSource {
  playbook_id: string;
  playbook_version: string;
  /** By question id, as renderPlaybook took them. */
  answers: Record<string, unknown>;
}

export interface ChangeSet {
  id: string;
  title: string;
  rationale_md: string | null;
  author_actor_id: string;
  on_behalf_of_actor_id: string | null;
  status: ChangeSetStatus;
  /** With every `{"$new": alias}` replaced by its id. */
  steps: ChangeSetStep[];
  /** The id the server chose for each alias. */
  aliases: Record<string, string>;
  evidence?: Record<string, unknown>;
  /** Null when the author recorded none. */
  source?: ChangeSetSource | null;
  applied_by_actor_id: string | null;
  applied_at: string | null;
  applied_config_version: number | null;
  reverts_change_set_id: string | null;
  /** Once applied, the steps that undo it, last step first. */
  inverse_steps: ChangeSetStep[] | null;
  /**
   * Once applied, what each step did, as its preview showed it. Null until applied, and for change
   * sets applied before servers kept it; missing from older servers.
   */
  applied_steps?: ChangeSetAppliedStep[] | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface ChangeSetEffect {
  type: string;
  subject: { kind: string; id: string; project_id?: string | null };
  payload: Record<string, unknown>;
}

export interface ChangeSetStepPreview {
  index: number;
  name: string;
  status: 'ok' | 'rejected';
  reason_key: string | null;
  /** The rejection in words, in the language asked for; null when the step would succeed. */
  title?: string | null;
  /** The JSON pointer into the step's args a rejection is about, if any. */
  detail: string | null;
  irreversible: boolean;
  items_affected: number;
  effects: ChangeSetEffect[];
}

/** What one step did when its change set was applied. */
export type ChangeSetAppliedStep = Pick<
  ChangeSetStepPreview,
  'index' | 'name' | 'irreversible' | 'items_affected' | 'effects'
>;

/**
 * An applied change set's record of what it did, in the shape of a preview, so it can be described
 * the way its preview was. Undefined when the set is not applied or the server kept no record.
 */
export function appliedPreview(set: ChangeSet): ChangeSetPreview | undefined {
  if (set.status !== 'applied' || !set.applied_steps) return undefined;
  return {
    change_set_id: set.id,
    config_version: set.applied_config_version ?? 0,
    ok: true,
    steps: set.applied_steps.map((step) => ({
      ...step,
      status: 'ok',
      reason_key: null,
      title: null,
      detail: null,
    })),
  };
}

/** What applying a change set would do now. */
export interface ChangeSetPreview {
  change_set_id: string;
  /** Apply with this version; any other is a conflict. */
  config_version: number;
  ok: boolean;
  steps: ChangeSetStepPreview[];
}

export interface ChangeSetPage {
  change_sets: ChangeSet[];
  next_cursor: string | null;
}

const path = (id: string) => `/change-sets/${encodeURIComponent(id)}`;

export function listChangeSets(
  options: { status?: ChangeSetStatus; cursor?: string; limit?: number } = {},
  fetchFn: typeof fetch = fetch,
): Promise<Answer<ChangeSetPage>> {
  const query = new URLSearchParams();
  if (options.status) query.set('status', options.status);
  if (options.cursor) query.set('cursor', options.cursor);
  if (options.limit) query.set('limit', String(options.limit));
  const search = query.size > 0 ? `?${query}` : '';
  return call<ChangeSetPage>('GET', `/change-sets${search}`, undefined, fetchFn);
}

export const getChangeSet = (id: string, fetchFn: typeof fetch = fetch) =>
  call<ChangeSet>('GET', path(id), undefined, fetchFn);

export const previewChangeSet = (id: string, fetchFn: typeof fetch = fetch, locale?: string) =>
  call<ChangeSetPreview>(
    'POST',
    `${path(id)}/preview`,
    undefined,
    fetchFn,
    locale ? { locale } : {},
  );

/** Drafts a change set with a new id. Answers the id with `applied`. */
export async function createChangeSet(
  draft: { title: string; rationale_md?: string; steps: ChangeSetStep[]; source?: ChangeSetSource },
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; answer: MutationAnswer }> {
  const id = uuidv7();
  const answer = await submitMutation(
    'createChangeSet',
    { change_set_id: id, ...draft },
    { fetchFn },
  );
  return { id, answer };
}

export const updateChangeSet = (
  id: string,
  fields: {
    title?: string;
    rationale_md?: string | null;
    steps?: ChangeSetStep[];
    source?: ChangeSetSource | null;
  },
  fetchFn: typeof fetch = fetch,
) => submitMutation('updateChangeSet', { change_set_id: id, fields }, { fetchFn });

export const discardChangeSet = (id: string, fetchFn: typeof fetch = fetch) =>
  submitMutation('discardChangeSet', { change_set_id: id }, { fetchFn });

/**
 * Applies every step at once. `expectedConfigVersion` is the `config_version` of the preview
 * the person reviewed; if the workspace changed since, the answer is a conflict whose
 * `current` holds the new `config_version`.
 */
export const applyChangeSet = (
  id: string,
  expectedConfigVersion: number,
  fetchFn: typeof fetch = fetch,
) =>
  submitMutation(
    'applyChangeSet',
    { change_set_id: id, expected_config_version: expectedConfigVersion },
    { fetchFn },
  );

/** Pages read at most when looking for the change set that reverts another. */
const REVERT_SEARCH_PAGES = 5;

/**
 * The newest change set, not discarded, that reverts the applied `set`, if the caller may see
 * one. The list is newest first and a revert is drafted after the set was applied, so the
 * search stops at the first change set older than that.
 */
export async function findRevertOf(
  set: Pick<ChangeSet, 'id' | 'applied_at'>,
  fetchFn: typeof fetch = fetch,
): Promise<ChangeSet | undefined> {
  if (!set.applied_at) return undefined;
  const appliedAt = Date.parse(set.applied_at);
  let cursor: string | undefined;
  for (let page = 0; page < REVERT_SEARCH_PAGES; page++) {
    const answer = await listChangeSets({ cursor, limit: 100 }, fetchFn);
    if (answer.kind !== 'ok') return undefined;
    for (const candidate of answer.value.change_sets) {
      if (Date.parse(candidate.created_at) < appliedAt) return undefined;
      if (candidate.reverts_change_set_id === set.id && candidate.status !== 'discarded')
        return candidate;
    }
    if (!answer.value.next_cursor) return undefined;
    cursor = answer.value.next_cursor;
  }
  return undefined;
}

/** Drafts a change set that undoes an applied one. Answers the new change set's id. */
export async function revertChangeSet(
  id: string,
  title: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; answer: MutationAnswer }> {
  const revertId = uuidv7();
  const answer = await submitMutation(
    'revertChangeSet',
    { change_set_id: id, revert_change_set_id: revertId, title },
    { fetchFn },
  );
  return { id: revertId, answer };
}
