import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { teamEffects } from './teams.ts';

const context = {
  actorId: 'b-me',
  mutation: { issued_at: '2026-12-04T10:00:00.000Z' },
} as EffectContext;

function viewWithTeam(): Tables {
  const view: Tables = new Map();
  putRecord(view, 'team', {
    id: 't1',
    key: 'WEB',
    name: 'Web',
    description_md: '',
    color_token: 'blue',
    member_actor_ids: ['a', 'c'],
    version: 5,
  });
  return view;
}

describe('teamEffects', () => {
  it('createTeam inserts the team with the caller as its member', () => {
    const view: Tables = new Map();
    teamEffects.createTeam!(view, { team_id: 't1', key: 'WEB', name: ' Web ' }, context);
    expect(getRecord(view, 'team', 't1')).toEqual({
      id: 't1',
      key: 'WEB',
      name: 'Web',
      description_md: '',
      color_token: 'gray',
      icon: null,
      member_actor_ids: ['b-me'],
      version: 1,
      created_at: '2026-12-04T10:00:00.000Z',
      updated_at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('createTeam and updateTeam set and clear the icon', () => {
    const view: Tables = new Map();
    teamEffects.createTeam!(view, { team_id: 't1', key: 'WEB', name: 'Web', icon: '🌱' }, context);
    expect(getRecord(view, 'team', 't1')).toMatchObject({ icon: '🌱' });
    teamEffects.updateTeam!(view, { team_id: 't1', fields: { icon: '🚀' } }, context);
    expect(getRecord(view, 'team', 't1')).toMatchObject({ icon: '🚀', name: 'Web' });
    teamEffects.updateTeam!(view, { team_id: 't1', fields: { icon: null } }, context);
    expect(getRecord(view, 'team', 't1')).toMatchObject({ icon: null });
  });

  it('updateTeam sets only the given fields', () => {
    const view = viewWithTeam();
    teamEffects.updateTeam!(
      view,
      { team_id: 't1', fields: { color_token: 'green', key: 'NOPE' } },
      context,
    );
    expect(getRecord(view, 'team', 't1')).toMatchObject({
      key: 'WEB',
      color_token: 'green',
      version: 5,
    });
  });

  it('addTeamMember keeps members sorted and ignores repeats', () => {
    const view = viewWithTeam();
    teamEffects.addTeamMember!(view, { team_id: 't1', actor_id: 'b' }, context);
    teamEffects.addTeamMember!(view, { team_id: 't1', actor_id: 'a' }, context);
    expect(getRecord(view, 'team', 't1')?.member_actor_ids).toEqual(['a', 'b', 'c']);
  });

  it('removeTeamMember removes the member', () => {
    const view = viewWithTeam();
    teamEffects.removeTeamMember!(view, { team_id: 't1', actor_id: 'a' }, context);
    expect(getRecord(view, 'team', 't1')?.member_actor_ids).toEqual(['c']);
  });

  it('deleteTeam removes the team and missing teams are left alone', () => {
    const view = viewWithTeam();
    teamEffects.deleteTeam!(view, { team_id: 't1' }, context);
    expect(getRecord(view, 'team', 't1')).toBeUndefined();
    teamEffects.updateTeam!(view, { team_id: 't1', fields: { name: 'X' } }, context);
    teamEffects.addTeamMember!(view, { team_id: 't1', actor_id: 'a' }, context);
    expect(view.get('team')?.size ?? 0).toBe(0);
  });
});
