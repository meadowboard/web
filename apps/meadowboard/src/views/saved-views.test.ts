import { describe, expect, it } from 'vite-plus/test';
import type { Project, SavedView } from '../workspace/records.ts';
import { groupFromQuery, groupingFromQuery, lanesFromQuery, viewLocation } from './saved-views.ts';

const project = { id: 'p1', key: 'WEB', name: 'Website', version: 1 } as Project;
const view = (fields: Partial<SavedView>) =>
  ({
    id: 'v1',
    name: 'Open work',
    scope: { kind: 'project', id: 'p1' },
    owner_actor_id: null,
    shared: true,
    layout: 'board',
    filter: { all: [] },
    group_by: 'status',
    sub_group_by: null,
    order_by: { field: 'rank', direction: 'asc' },
    properties: [],
    version: 1,
    ...fields,
  }) as SavedView;

describe('swimlanes in saved views', () => {
  it('reads only known swimlanes from the URL', () => {
    expect(lanesFromQuery({ lanes: 'assignee' })).toBe('assignee');
    expect(lanesFromQuery({ lanes: 'label' })).toBeUndefined();
    expect(lanesFromQuery({})).toBeUndefined();
  });

  it('saves status columns and swimlanes for a board, and no grouping otherwise', () => {
    expect(groupingFromQuery('board', { lanes: 'priority' })).toEqual({
      group_by: 'status',
      sub_group_by: 'priority',
    });
    expect(groupingFromQuery('board', {})).toEqual({ group_by: 'status', sub_group_by: null });
    expect(groupingFromQuery('list', { lanes: 'priority' })).toEqual({
      group_by: null,
      sub_group_by: null,
    });
    expect(groupingFromQuery('table', { group: 'priority' })).toEqual({
      group_by: null,
      sub_group_by: null,
    });
  });

  it('opens a board view with its swimlanes', () => {
    expect(viewLocation(view({ sub_group_by: 'assignee' }), project).query).toEqual({
      lanes: 'assignee',
      view: 'v1',
    });
    expect(viewLocation(view({ sub_group_by: 'label' }), project).query).toEqual({ view: 'v1' });
    expect(viewLocation(view({ layout: 'list', sub_group_by: 'assignee' }), project).query).toEqual(
      { view: 'v1' },
    );
  });
});

describe('list grouping in saved views', () => {
  it('reads only known groupings from the URL', () => {
    expect(groupFromQuery({ group: 'priority' })).toBe('priority');
    expect(groupFromQuery({ group: 'status' })).toBeUndefined();
    expect(groupFromQuery({})).toBeUndefined();
  });

  it('saves a list grouping that is not by status', () => {
    expect(groupingFromQuery('list', { group: 'assignee' })).toEqual({
      group_by: 'assignee',
      sub_group_by: null,
    });
  });

  it('opens a list view with its grouping', () => {
    expect(viewLocation(view({ layout: 'list', group_by: 'priority' }), project).query).toEqual({
      group: 'priority',
      view: 'v1',
    });
    expect(viewLocation(view({ layout: 'list', group_by: 'status' }), project).query).toEqual({
      view: 'v1',
    });
    expect(viewLocation(view({ layout: 'board', group_by: 'priority' }), project).query).toEqual({
      view: 'v1',
    });
  });
});
