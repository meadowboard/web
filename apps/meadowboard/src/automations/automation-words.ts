import type { Automation, AutomationAction } from '../connection/config.ts';
import { describeFilter } from './filter-words.ts';
import { rich, richList, text, type Part } from './parts.ts';
import { actorChip, chip, fieldValue, show, type WordsContext } from './words-context.ts';

/** Item fields `changed` can name, in the trigger's words. */
export const CHANGED_FIELDS = [
  'status',
  'assignee',
  'priority',
  'label',
  'cycle',
  'release',
  'parent',
  'start_on',
  'due_on',
  'estimate',
  'project',
] as const;

/** `updateItemFields` keys, in the order they are described. */
const ITEM_FIELDS = [
  'priority',
  'cycle_id',
  'release_id',
  'start_on',
  'due_on',
  'estimate',
] as const;

function when(automation: Automation, ctx: WordsContext): string {
  const { event, changed } = automation.trigger;
  if (event === 'item.created') return ctx.t('automations.when.created');
  if (event === 'comment.created') return ctx.t('automations.when.comment');
  if (!changed) return ctx.t('automations.when.updated');
  const field = changed.startsWith('field:')
    ? (ctx.field(changed.slice('field:'.length))?.name ?? ctx.t('automations.value.unknownField'))
    : (CHANGED_FIELDS as readonly string[]).includes(changed)
      ? ctx.t(`automations.changed.${changed}`)
      : ctx.t('automations.value.unknownField');
  return ctx.t('automations.when.changed', { field });
}

function itemFields(fields: Record<string, unknown>, ctx: WordsContext): Part[][] {
  const out: Part[][] = [];
  for (const key of ITEM_FIELDS) {
    if (!(key in fields)) continue;
    const value = fields[key];
    const id = typeof value === 'string' ? value : '';
    const set = (message: string, slot: Part) => rich((v) => ctx.t(message, v), { value: [slot] });
    if (key === 'priority')
      out.push(
        set('automations.action.setPriority', {
          kind: 'chip',
          chip: 'value',
          text: ctx.t('items.priority', { priority: show(value) }),
        }),
      );
    else if (value === null) out.push([text(ctx.t(`automations.action.clear.${key}`))]);
    else if (key === 'cycle_id')
      out.push(set('automations.action.set.cycle_id', chip('value', ctx.cycle(id), ctx)));
    else if (key === 'release_id')
      out.push(set('automations.action.set.release_id', chip('value', ctx.release(id), ctx)));
    else if (key === 'estimate')
      out.push(
        set('automations.action.set.estimate', {
          kind: 'chip',
          chip: 'value',
          text: show(value),
        }),
      );
    else
      out.push(
        set(`automations.action.set.${key}`, { kind: 'chip', chip: 'value', text: ctx.date(id) }),
      );
  }
  return out;
}

/** One action in words; `updateItemFields` may say several things. */
export function describeAction(action: AutomationAction, ctx: WordsContext): Part[][] {
  const args = action.args;
  const id = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : '');
  const say = (message: string, slots: Record<string, Part[] | string> = {}) => [
    rich((v) => ctx.t(message, v), slots),
  ];
  switch (action.name) {
    case 'setStatus':
      return say('automations.action.setStatus', {
        status: [chip('status', ctx.status(id('status_id')), ctx)],
      });
    case 'assign':
      return args.assignee_actor_id === null
        ? say('automations.action.unassign')
        : say('automations.action.assign', { actor: [actorChip(args.assignee_actor_id, ctx)] });
    case 'addLabel':
    case 'removeLabel':
      return say(`automations.action.${action.name}`, {
        label: [chip('label', ctx.label(id('label_id')), ctx)],
      });
    case 'setCustomFieldValue': {
      const field = ctx.field(id('key'));
      const name = field?.name ?? ctx.t('automations.value.unknownField');
      return args.value === null || args.value === undefined
        ? say('automations.action.clearField', { field: name })
        : say('automations.action.setField', {
            field: name,
            value: [fieldValue(field, args.value, ctx)],
          });
    }
    case 'updateItemFields': {
      const fields = args.fields;
      const described =
        typeof fields === 'object' && fields !== null
          ? itemFields(fields as Record<string, unknown>, ctx)
          : [];
      return described.length > 0
        ? described
        : say('automations.action.unknown', { name: action.name });
    }
    case 'addComment':
      return say('automations.action.addComment');
    default:
      return say('automations.action.unknown', { name: action.name });
  }
}

export interface DescribedAutomation {
  /** "When an item changes, if status is Done: assign to no one." */
  sentence: Part[];
  /** The filter could not be put in words; it is shown as JSON. */
  customFilter: boolean;
}

/** An automation as one sentence, with the values as chips. */
export function describeAutomation(automation: Automation, ctx: WordsContext): DescribedAutomation {
  const actions = richList(
    (items) => ctx.list(items, { type: 'conjunction' }),
    automation.actions.flatMap((action) => describeAction(action, ctx)),
  );
  const filter = automation.trigger.filter;
  const hasFilter = filter !== undefined && filter !== null;
  const condition = hasFilter
    ? (describeFilter(filter, ctx) ?? [text(ctx.t('automations.filter.custom'))])
    : undefined;
  const sentence = condition
    ? rich((v) => ctx.t('automations.sentence.filtered', v), {
        when: when(automation, ctx),
        condition,
        actions,
      })
    : rich((v) => ctx.t('automations.sentence', v), { when: when(automation, ctx), actions });
  return { sentence, customFilter: hasFilter && !describeFilter(filter, ctx) };
}

/** The action a failure happened in ("set status"), from its 0-based index. */
export function failedActionName(automation: Automation, index: number | null, ctx: WordsContext) {
  if (index === null) return undefined;
  const action = automation.actions[index];
  return action ? ctx.t(`automations.actionName.${action.name}`) : undefined;
}
