import type { OptimisticEffect } from '../engine.ts';
import { deleteRecord, getRecord, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the team mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */

const TEAM_FIELDS = ['name', 'description_md', 'color_token', 'icon'] as const;

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function members(team: Record<string, unknown>): string[] {
  return Array.isArray(team.member_actor_ids) ? team.member_actor_ids.map(String) : [];
}

export const teamEffects: Record<string, OptimisticEffect> = {
  // Inserts the team with the caller as its member.
  createTeam(view, args, { actorId, mutation }) {
    const id = String(args.team_id);
    if (getRecord(view, 'team', id)) return;
    putRecord(view, 'team', {
      id,
      key: args.key,
      name: trimmed(args.name),
      description_md: args.description_md ?? '',
      color_token: args.color_token ?? 'gray',
      icon: args.icon ?? null,
      member_actor_ids: actorId ? [actorId] : [],
      version: 1,
      created_at: mutation.issued_at,
      updated_at: mutation.issued_at,
    });
  },

  updateTeam(view, args) {
    const team = getRecord(view, 'team', String(args.team_id));
    if (!team) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    for (const name of TEAM_FIELDS) {
      if (name in fields) change[name] = name === 'name' ? trimmed(fields[name]) : fields[name];
    }
    putRecord(view, 'team', { ...team, ...change });
  },

  deleteTeam(view, args) {
    deleteRecord(view, 'team', String(args.team_id));
  },

  // Members stay sorted by id, as the server sends them.
  addTeamMember(view, args) {
    const team = getRecord(view, 'team', String(args.team_id));
    if (!team) return;
    const actor = String(args.actor_id);
    const list = members(team);
    if (list.includes(actor)) return;
    putRecord(view, 'team', { ...team, member_actor_ids: [...list, actor].sort(byId) });
  },

  removeTeamMember(view, args) {
    const team = getRecord(view, 'team', String(args.team_id));
    if (!team) return;
    const actor = String(args.actor_id);
    const list = members(team);
    if (!list.includes(actor)) return;
    putRecord(view, 'team', { ...team, member_actor_ids: list.filter((a) => a !== actor) });
  },
};
