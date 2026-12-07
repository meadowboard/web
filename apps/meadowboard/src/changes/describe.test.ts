import { describe as group, expect, it } from 'vite-plus/test';
import {
  appliedPreview,
  type ChangeSet,
  type ChangeSetPreview,
  type ChangeSetStep,
} from '../connection/change-sets.ts';
import type { ConfigSchema, WorkspaceConfig } from '../connection/config.ts';
import { catalogues } from '../i18n/catalog.ts';
import { createI18n } from '../i18n/index.ts';
import schemaFixture from './config-schema.fixture.json';
import { describeChangeSet, type DescribeContext } from './describe.ts';

const i18n = createI18n({ locale: 'en', messages: catalogues.en! });
const ctx: DescribeContext = {
  t: (key, values) => i18n.t(key, values),
  has: (key) => i18n.has(key),
  n: (v) => i18n.n(v),
  list: (items) => i18n.list(items),
  actorName: (id) => (id === 'a-ada' ? 'Ada' : undefined),
  canApply: true,
};
const schema = schemaFixture as unknown as ConfigSchema;

const P1 = '0193c9e2-0000-7000-8000-000000000201';
const TODO = '0193c9e2-0000-7000-8000-000000000301';
const BLOCKED = '0193c9e2-0000-7000-8000-000000000302';
const NEW_PROJECT = '0193c9e2-0000-7000-8000-000000000209';

const config: WorkspaceConfig = {
  config_version: 4,
  settings: {
    name: null,
    default_locale: 'en',
    timezone: 'UTC',
    week_starts_on: 'monday',
    version: 1,
    updated_at: '2026-12-06T10:00:00Z',
  },
  projects: [
    {
      project: { id: P1, key: 'WEB', name: 'Website' },
      statuses: [
        { id: TODO, project_id: P1, name_key: 'status.todo', name: null, category: 'todo' },
        { id: BLOCKED, project_id: P1, name: 'Blocked', category: 'todo' },
      ],
      labels: [],
      cycles: [],
      releases: [],
      member_actor_ids: [],
    },
  ],
  teams: [],
  views: [],
  fields: [],
  automations: [],
  apps: [],
};

const step = (name: string, args: Record<string, unknown>): ChangeSetStep => ({
  name,
  version: 1,
  args,
});

function preview(steps: Partial<ChangeSetPreview['steps'][number]>[]): ChangeSetPreview {
  return {
    change_set_id: 'cs1',
    config_version: 4,
    ok: steps.every((s) => s.status !== 'rejected'),
    steps: steps.map((s, index) => ({
      index,
      name: '',
      status: 'ok',
      reason_key: null,
      detail: null,
      irreversible: false,
      items_affected: 0,
      effects: [],
      ...s,
    })),
  };
}

group('describeChangeSet with a preview', () => {
  const steps = [
    step('createProject', { project_id: NEW_PROJECT, key: 'SUP', name: 'Support desk' }),
    step('createLabel', { label_id: 'x', project_id: NEW_PROJECT, name: 'Billing' }),
    step('updateStatus', { status_id: BLOCKED, fields: { name: 'On hold' } }),
    step('deleteStatus', { status_id: BLOCKED, replacement_status_id: TODO }),
    step('updateWorkspaceSettings', { fields: { timezone: 'Europe/Prague' } }),
  ];
  const described = describeChangeSet(
    steps,
    preview([
      {
        effects: [
          {
            type: 'project.created',
            subject: { kind: 'project', id: NEW_PROJECT, project_id: NEW_PROJECT },
            payload: {
              project: { id: NEW_PROJECT, key: 'SUP', name: 'Support desk' },
              statuses: [{ id: 's-new', project_id: NEW_PROJECT, name: 'Waiting on us' }],
            },
          },
        ],
      },
      {
        effects: [
          {
            type: 'label.created',
            subject: { kind: 'label', id: 'l-new', project_id: NEW_PROJECT },
            payload: { label: { id: 'l-new', project_id: NEW_PROJECT, name: 'Billing' } },
          },
        ],
      },
      {
        effects: [
          {
            type: 'status.updated',
            subject: { kind: 'status', id: BLOCKED, project_id: P1 },
            payload: { changes: { name: { from: 'Blocked', to: 'On hold' } }, version: 2 },
          },
        ],
      },
      {
        items_affected: 12,
        irreversible: true,
        effects: [
          {
            type: 'status.deleted',
            subject: { kind: 'status', id: BLOCKED, project_id: P1 },
            payload: { replacement_status_id: TODO },
          },
        ],
      },
      {
        effects: [
          {
            type: 'settings.updated',
            subject: { kind: 'settings', id: 'w' },
            payload: {
              settings: {},
              changes: { timezone: { from: 'UTC', to: 'Europe/Prague' } },
            },
          },
        ],
      },
    ]),
    config,
    schema,
    ctx,
  );

  it('puts the workspace first, then new projects, then the others', () => {
    expect(described.sections.map((s) => s.label)).toEqual([
      'Workspace',
      'Support desk · new project',
      'Project Website',
    ]);
  });

  it('groups by kind in build order and names entries from payloads and the configuration', () => {
    const [, created, website] = described.sections;
    expect(created!.groups.map((g) => [g.label, g.accessibleLabel])).toEqual([
      ['Projects', 'Projects, 1 change'],
      ['Labels', 'Labels, 1 change'],
    ]);
    expect(created!.groups[1]!.entries[0]).toMatchObject({
      op: 'add',
      opLabel: 'Added',
      title: 'Billing',
    });
    expect(website!.groups).toHaveLength(1);
    const [renamed, removed] = website!.groups[0]!.entries;
    expect(renamed).toMatchObject({
      op: 'change',
      opLabel: 'Changed',
      title: 'Blocked',
      changes: [{ label: 'Name', before: 'Blocked', after: 'On hold' }],
    });
    expect(removed).toMatchObject({
      op: 'remove',
      opLabel: 'Removed',
      changes: [{ label: 'Items move to', after: 'To do' }],
      notes: [{ text: 'Moves 12 items' }, { text: "Can't be undone", tone: 'danger' }],
    });
  });

  it('describes settings', () => {
    expect(described.sections[0]!.groups[0]!.entries[0]).toMatchObject({
      title: 'Workspace settings',
      changes: [{ label: 'Time zone', before: 'UTC', after: 'Europe/Prague' }],
    });
  });

  it('sums the changes up in words', () => {
    expect(described.summary).toBe(
      'Adds 1 project and 1 label. Changes 1 status and 1 workspace setting. Removes 1 status.',
    );
    expect(described.count).toBe(5);
  });
});

group('describeChangeSet', () => {
  it('names entities created earlier in the same change set', () => {
    const described = describeChangeSet(
      [step('deleteLabel', { label_id: 'l-new' })],
      preview([
        {
          effects: [
            {
              type: 'label.created',
              subject: { kind: 'label', id: 'l-new', project_id: P1 },
              payload: { label: { id: 'l-new', project_id: P1, name: 'Billing' } },
            },
            {
              type: 'label.deleted',
              subject: { kind: 'label', id: 'l-new', project_id: P1 },
              payload: {},
            },
          ],
        },
      ]),
      config,
      schema,
      ctx,
    );
    expect(described.sections[0]!.groups[0]!.entries.map((e) => [e.opLabel, e.title])).toEqual([
      ['Added', 'Billing'],
      ['Removed', 'Billing'],
    ]);
  });

  it('describes steps without a preview, with new values only', () => {
    const described = describeChangeSet(
      [
        step('createField', {
          field_id: 'f1',
          project_id: null,
          key: 'customer',
          name: 'Customer',
          type: 'text',
        }),
        step('updateStatus', { status_id: BLOCKED, fields: { name: 'On hold' } }),
        step('addProjectMember', { project_id: P1, actor_id: 'a-ada' }),
      ],
      undefined,
      config,
      schema,
      ctx,
    );
    expect(described.sections.map((s) => s.label)).toEqual(['Workspace', 'Project Website']);
    expect(described.sections[0]!.groups[0]!.entries[0]).toMatchObject({
      op: 'add',
      title: 'Customer',
    });
    const website = described.sections[1]!.groups;
    expect(website.map((g) => g.label)).toEqual(['Projects', 'Statuses']);
    expect(website[0]!.entries[0]).toMatchObject({
      op: 'member_add',
      opLabel: 'Member added',
      title: 'Ada in Website',
    });
    expect(website[1]!.entries[0]).toMatchObject({
      changes: [{ label: 'Name', after: 'On hold' }],
    });
  });

  it('describes an applied set from what it did, naming what it deleted', () => {
    const GONE = '0193c9e2-0000-7000-8000-000000000399';
    const set: ChangeSet = {
      id: 'cs1',
      title: 'Tidy statuses',
      rationale_md: null,
      author_actor_id: 'a-ada',
      on_behalf_of_actor_id: null,
      status: 'applied',
      steps: [
        step('updateStatus', { status_id: BLOCKED, fields: { name: 'On hold' } }),
        step('deleteStatus', { status_id: GONE, replacement_status_id: TODO }),
      ],
      aliases: {},
      applied_by_actor_id: 'a-ada',
      applied_at: '2026-12-06T10:00:00Z',
      applied_config_version: 5,
      reverts_change_set_id: null,
      inverse_steps: [
        step('createStatus', {
          status_id: GONE,
          project_id: P1,
          name: 'Waiting',
          category: 'todo',
        }),
        step('updateStatus', { status_id: BLOCKED, fields: { name: 'Blocked' } }),
      ],
      applied_steps: [
        {
          index: 0,
          name: 'updateStatus',
          irreversible: false,
          items_affected: 0,
          effects: [
            {
              type: 'status.updated',
              subject: { kind: 'status', id: BLOCKED, project_id: P1 },
              payload: { changes: { name: { from: 'Blocked', to: 'On hold' } }, version: 2 },
            },
          ],
        },
        {
          index: 1,
          name: 'deleteStatus',
          irreversible: true,
          items_affected: 3,
          effects: [
            {
              type: 'status.deleted',
              subject: { kind: 'status', id: GONE, project_id: P1 },
              payload: { replacement_status_id: TODO },
            },
          ],
        },
      ],
      created_at: '2026-12-06T09:00:00Z',
      updated_at: '2026-12-06T10:00:00Z',
      version: 2,
    };
    const applied = appliedPreview(set);
    expect(applied).toMatchObject({ ok: true, config_version: 5 });
    const described = describeChangeSet(set.steps, applied, config, schema, {
      ...ctx,
      applied: true,
      inverseSteps: set.inverse_steps,
    });
    const entries = described.sections[0]!.groups[0]!.entries;
    expect(entries[0]).toMatchObject({
      op: 'change',
      changes: [{ label: 'Name', before: 'Blocked', after: 'On hold' }],
    });
    expect(entries[1]).toMatchObject({
      op: 'remove',
      title: 'Waiting',
      notes: [{ text: 'Moved 3 items' }, { text: "Can't be undone", tone: 'danger' }],
    });
    expect(described.problems).toEqual([]);
  });

  it('has no record of what an open set, or one applied by an older server, did', () => {
    const base = { id: 'cs1', applied_config_version: null } as const;
    expect(appliedPreview({ ...base, status: 'open', applied_steps: null } as ChangeSet)).toBe(
      undefined,
    );
    expect(appliedPreview({ ...base, status: 'applied' } as ChangeSet)).toBe(undefined);
  });

  it('shows rejected steps as problems, and permission.denied as a note for members', () => {
    const steps = [step('createLabel', { label_id: 'l1', project_id: P1, name: 'Bug' })];
    const rejected = preview([{ status: 'rejected', reason_key: 'label.name_taken' }]);
    const described = describeChangeSet(steps, rejected, config, schema, ctx);
    expect(described.problems).toEqual([
      {
        entryId: '0',
        title: 'Bug',
        text: 'The project already has a label with this name.',
      },
    ]);
    const denied = preview([{ status: 'rejected', reason_key: 'permission.denied' }]);
    const member = describeChangeSet(steps, denied, config, schema, { ...ctx, canApply: false });
    expect(member.problems).toEqual([]);
    expect(member.sections[0]!.groups[0]!.entries[0]!.notes).toEqual([
      { text: 'Needs an owner or admin' },
    ]);
    const unknownReason = preview([{ status: 'rejected', reason_key: 'thing.new_reason' }]);
    expect(describeChangeSet(steps, unknownReason, config, schema, ctx).problems[0]!.text).toBe(
      "This step can't be applied (thing.new_reason).",
    );
    // A reason this client has no message for uses the server's words.
    const explained = preview([
      { status: 'rejected', reason_key: 'thing.new_reason', title: 'The thing is new.' },
    ]);
    expect(describeChangeSet(steps, explained, config, schema, ctx).problems[0]!.text).toBe(
      'The thing is new.',
    );
    // Our own message still wins for reasons it knows.
    const known = preview([
      { status: 'rejected', reason_key: 'label.name_taken', title: 'Server words' },
    ]);
    expect(describeChangeSet(steps, known, config, schema, ctx).problems[0]!.text).not.toBe(
      'Server words',
    );
  });

  it('still renders kinds and properties a newer server adds', () => {
    const described = describeChangeSet(
      [step('createGadget', { gadget_id: 'g1', name: 'Widget' })],
      preview([
        {
          effects: [
            {
              type: 'gadget.updated',
              subject: { kind: 'gadget', id: 'g1' },
              payload: { changes: { spin_rate: { from: 1, to: 2 } } },
            },
          ],
        },
      ]),
      config,
      schema,
      ctx,
    );
    expect(described.sections[0]!.groups[0]).toMatchObject({
      label: 'Gadget',
      entries: [
        {
          title: 'Unknown gadget g1',
          changes: [{ label: 'Spin rate', before: '1', after: '2' }],
        },
      ],
    });
    expect(described.summary).toBe('Changes 1 gadget.');
  });
});

group('the reason catalogue', () => {
  it('has a message for every reason a configuration mutation lists', () => {
    const reasons = schema.kinds.flatMap((k) => k.mutations.flatMap((m) => m.reasons));
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.filter((r) => !i18n.has(`reason.${r}`))).toEqual([]);
  });

  it('names every kind the schema lists', () => {
    const missing = schema.kinds
      .map((k) => k.kind)
      .filter((k) => !i18n.has(`diff.kind.${k}`) || !i18n.has(`diff.summary.${k}`));
    expect(missing).toEqual([]);
  });
});
