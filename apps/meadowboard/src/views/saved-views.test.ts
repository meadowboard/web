import { describe, expect, it } from 'vite-plus/test';
import type { Project, SavedView } from '../workspace/records.ts';
import {
  orderFromQuery,
  sortFromOrder,
  filterFromQuery,
  groupFromQuery,
  groupingFromQuery,
  hideFromColumns,
  listPropertiesFromQuery,
  showFromProperties,
  lanesFromQuery,
  propertiesFromQuery,
  queryFromFilter,
  tableColumnsFromQuery,
  tableFieldColumnsFromQuery,
  viewLocation,
} from './saved-views.ts';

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
    expect(groupFromQuery({ group: 'field:severity' })).toBe('field:severity');
    expect(groupFromQuery({ group: 'field:Bad Key' })).toBeUndefined();
    expect(lanesFromQuery({ lanes: 'field:area' })).toBe('field:area');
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

describe('time in status in saved views', () => {
  it("saves the bar's time in status as a relative filter and reads it back", () => {
    expect(filterFromQuery({ waiting: '7' })).toEqual({
      all: [{ field: 'status_changed_at', op: 'before', value: '@now-7d' }],
    });
    expect(filterFromQuery({ waiting: 'soon' })).toEqual({ all: [] });
    expect(
      queryFromFilter({ all: [{ field: 'status_changed_at', op: 'before', value: '@now-14d' }] }),
    ).toEqual({ waiting: '14' });
    // Other conditions on the field are for apps and agents; the bar can't show them.
    expect(
      queryFromFilter({ all: [{ field: 'status_changed_at', op: 'after', value: '@now-14d' }] }),
    ).toBeUndefined();
    expect(
      queryFromFilter({
        all: [{ field: 'status_changed_at', op: 'before', value: '2026-12-01T00:00:00Z' }],
      }),
    ).toBeUndefined();
  });
});

describe('table columns in saved views', () => {
  it('shows every column but the hidden ones, and never none', () => {
    expect(tableColumnsFromQuery({})).toHaveLength(12);
    expect(tableColumnsFromQuery({ hide: 'labels,nope' })).not.toContain('labels');
    expect(
      tableColumnsFromQuery({
        hide: 'key,status,priority,assignee,labels,cycle,release,start_on,due_on,estimate,updated_at,status_changed_at',
      }),
    ).toHaveLength(12);
  });

  it('saves the shown columns of a table, and no properties for a timeline', () => {
    expect(propertiesFromQuery('table', { hide: 'labels' }).properties).not.toContain('labels');
    expect(propertiesFromQuery('timeline', { hide: 'labels' })).toEqual({});
  });

  it('opens a table view with its columns', () => {
    expect(
      hideFromColumns([
        'key',
        'status',
        'priority',
        'assignee',
        'labels',
        'cycle',
        'release',
        'start_on',
        'due_on',
        'estimate',
      ]),
    ).toBe('updated_at,status_changed_at');
    expect(hideFromColumns([])).toBe('');
    // A view created without properties gets the server's default ones: every column shows.
    expect(hideFromColumns(['key', 'status', 'priority', 'assignee'])).toBe('');
    expect(
      viewLocation(view({ layout: 'table', properties: ['status', 'priority'] }), project).query
        .hide,
    ).toBe(
      'key,assignee,labels,cycle,release,start_on,due_on,estimate,updated_at,status_changed_at',
    );
    expect(
      viewLocation(view({ layout: 'table', properties: [] }), project).query.hide,
    ).toBeUndefined();
    expect(
      viewLocation(view({ layout: 'list', properties: ['status'] }), project).query.hide,
    ).toBeUndefined();
  });
});

describe('list row properties in saved views', () => {
  it('shows the default properties unless the URL names others', () => {
    expect(listPropertiesFromQuery({})).toEqual([
      'priority',
      'key',
      'status',
      'labels',
      'assignee',
    ]);
    expect(listPropertiesFromQuery({ show: 'due_on,title,key' })).toEqual(['key', 'due_on']);
    expect(listPropertiesFromQuery({ show: 'nope' })).toHaveLength(5);
  });

  it('writes the default and the server default as no parameter', () => {
    expect(showFromProperties(['assignee', 'labels', 'status', 'key', 'priority'])).toBe('');
    expect(showFromProperties(['key', 'status', 'priority', 'assignee'])).toBe('');
    expect(showFromProperties([])).toBe('');
    expect(showFromProperties(['estimate', 'key'])).toBe('key,estimate');
  });

  it('saves and opens a list view with its row properties', () => {
    expect(propertiesFromQuery('list', { show: 'key,due_on' })).toEqual({
      properties: ['key', 'due_on'],
    });
    expect(
      viewLocation(view({ layout: 'list', properties: ['key', 'due_on'] }), project).query,
    ).toEqual({ show: 'key,due_on', view: 'v1' });
  });
});

describe('board card properties in saved views', () => {
  it('shows the board defaults, never the status, which is the column', () => {
    expect(listPropertiesFromQuery({}, 'board')).toEqual(['priority', 'key', 'labels', 'assignee']);
    expect(listPropertiesFromQuery({ show: 'status,due_on' }, 'board')).toEqual(['due_on']);
    expect(showFromProperties(['assignee', 'labels', 'key', 'priority'], 'board')).toBe('');
  });

  it('saves and opens a board view with its card properties', () => {
    expect(propertiesFromQuery('board', { show: 'key,estimate' })).toEqual({
      properties: ['key', 'estimate'],
    });
    expect(viewLocation(view({ properties: ['key', 'estimate'] }), project).query).toEqual({
      show: 'key,estimate',
      view: 'v1',
    });
  });
});

describe('custom field properties in saved views', () => {
  it('shows fields on rows and cards after the built-in properties', () => {
    expect(listPropertiesFromQuery({ show: 'field:tags,key,field:Bad,field:tags' })).toEqual([
      'key',
      'field:tags',
    ]);
    expect(listPropertiesFromQuery({ show: 'field:area' }, 'board')).toEqual(['field:area']);
    expect(showFromProperties(['priority', 'key', 'status', 'labels', 'assignee', 'field:a'])).toBe(
      'priority,key,status,labels,assignee,field:a',
    );
  });

  it('saves and opens the table with field columns', () => {
    expect(tableFieldColumnsFromQuery({ show: 'field:a,status,field:b' })).toEqual([
      'field:a',
      'field:b',
    ]);
    expect(propertiesFromQuery('table', { hide: 'labels', show: 'field:a' }).properties).toEqual([
      'key',
      'status',
      'priority',
      'assignee',
      'cycle',
      'release',
      'start_on',
      'due_on',
      'estimate',
      'updated_at',
      'status_changed_at',
      'field:a',
    ]);
    expect(
      viewLocation(view({ layout: 'table', properties: ['key', 'status', 'field:a'] }), project)
        .query.show,
    ).toBe('field:a');
  });
});

describe('custom field filters in saved views', () => {
  const types = new Map([
    ['severity', 'select'],
    ['tags', 'multi_select'],
    ['owner', 'actor'],
    ['urgent', 'checkbox'],
  ]);

  it('saves each field filter with the operator its type needs', () => {
    expect(
      filterFromQuery(
        {
          'f.severity': 'o1,none',
          'f.tags': 'o2,o3',
          'f.owner': 'a1',
          'f.urgent': 'true',
          'f.unknown': 'x',
        },
        types,
      ).all,
    ).toEqual([
      { field: 'field:owner', op: 'in', value: ['a1'] },
      { field: 'field:severity', op: 'in', value: ['o1', null] },
      { field: 'field:tags', op: 'has_any', value: ['o2', 'o3'] },
      { field: 'field:unknown', op: 'in', value: ['x'] },
      { field: 'field:urgent', op: 'eq', value: [true] },
    ]);
  });

  it('leaves out a checkbox filter that allows both values', () => {
    expect(filterFromQuery({ 'f.urgent': 'true,false' }, types).all).toEqual([]);
  });

  it('opens a saved field filter in the bar, and refuses ones the bar cannot show', () => {
    expect(
      queryFromFilter({
        all: [
          { field: 'field:severity', op: 'in', value: ['o1', null] },
          { field: 'field:tags', op: 'has_any', value: ['o2'] },
          { field: 'field:urgent', op: 'eq', value: [false] },
        ],
      }),
    ).toEqual({ 'f.severity': 'o1,none', 'f.tags': 'o2', 'f.urgent': 'false' });
    expect(queryFromFilter({ all: [{ field: 'field:budget', op: 'gt', value: [5] }] })).toBe(
      undefined,
    );
    expect(queryFromFilter({ all: [{ field: 'field:owner', op: 'in', value: ['@me'] }] })).toBe(
      undefined,
    );
  });
});

describe('ordering saved views by a custom field', () => {
  it('turns a field column sort into a field order and back', () => {
    expect(orderFromQuery({ sort: '-field:points' })).toEqual({
      field: 'field:points',
      direction: 'desc',
    });
    expect(orderFromQuery({ sort: 'field:Bad' })).toEqual({ field: 'rank', direction: 'asc' });
    expect(sortFromOrder({ field: 'field:points', direction: 'asc' })).toBe('field:points');
    expect(sortFromOrder({ field: 'due_on', direction: 'desc' })).toBe('-due');
  });
});
