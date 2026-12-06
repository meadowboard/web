import { rich, richList, text, type Part } from './parts.ts';
import { actorChip, chip, fieldValue, show, type WordsContext } from './words-context.ts';

/** Fields a condition can name in words; others make the filter a custom condition. */
const SUBJECTS = ['status', 'status_category', 'priority', 'assignee', 'cycle', 'release'] as const;
type Subject = (typeof SUBJECTS)[number];

interface Condition {
  field: string;
  op: string;
  value?: unknown;
}

const isCondition = (node: unknown): node is Condition =>
  typeof node === 'object' &&
  node !== null &&
  typeof (node as Condition).field === 'string' &&
  typeof (node as Condition).op === 'string';

/** The conditions of a filter that is one condition or an `all` of conditions, else undefined. */
export function simpleConditions(filter: unknown): Condition[] | undefined {
  if (isCondition(filter)) return [filter];
  if (typeof filter !== 'object' || filter === null) return undefined;
  const keys = Object.keys(filter);
  const all = (filter as { all?: unknown }).all;
  if (keys.length !== 1 || !Array.isArray(all) || all.length === 0) return undefined;
  return all.every(isCondition) ? all : undefined;
}

const or = (ctx: WordsContext, items: Part[][]) =>
  richList((values) => ctx.list(values, { type: 'disjunction' }), items);
const and = (ctx: WordsContext, items: Part[][]) =>
  richList((values) => ctx.list(values, { type: 'conjunction' }), items);

function subjectValue(subject: Subject, value: unknown, ctx: WordsContext): Part {
  const id = typeof value === 'string' ? value : '';
  switch (subject) {
    case 'status':
      return chip('status', ctx.status(id), ctx);
    case 'status_category':
      return { kind: 'chip', chip: 'value', text: ctx.t(`statusCategory.${id}`), category: id };
    case 'priority':
      return {
        kind: 'chip',
        chip: 'value',
        text: ctx.t('items.priority', { priority: show(value) }),
      };
    case 'assignee':
      return actorChip(value, ctx);
    case 'cycle':
      return value === null
        ? text(ctx.t('automations.value.notSet'))
        : chip('value', ctx.cycle(id), ctx);
    case 'release':
      return value === null
        ? text(ctx.t('automations.value.notSet'))
        : chip('value', ctx.release(id), ctx);
  }
}

/** One condition in words, or undefined when it has no words. */
function condition(c: Condition, ctx: WordsContext): Part[] | undefined {
  const values = Array.isArray(c.value) ? c.value : [];
  const listed = (toPart: (value: unknown) => Part, join = or) =>
    join(
      ctx,
      values.map((value) => [toPart(value)]),
    );

  if (c.field === 'label') {
    const op = { has_any: 'hasAny', has_all: 'hasAll', has_none: 'hasNone' }[c.op];
    if (!op || values.length === 0) return undefined;
    const labels = listed(
      (id) => chip('label', ctx.label(show(id)), ctx),
      c.op === 'has_all' ? and : or,
    );
    return rich((v) => ctx.t(`automations.filter.label.${op}`, v), { labels });
  }

  if (c.field.startsWith('field:')) {
    const field = ctx.field(c.field.slice('field:'.length));
    const name = field?.name ?? ctx.t('automations.value.unknownField');
    const value = (v: unknown) => fieldValue(field, v, ctx);
    switch (c.op) {
      case 'is_set':
      case 'is_not_set':
        return [
          text(
            ctx.t(`automations.filter.${c.op === 'is_set' ? 'set' : 'notSet'}`, { field: name }),
          ),
        ];
      case 'eq':
        return rich((v) => ctx.t('automations.filter.is', { ...v, field: name }), {
          values: [value(c.value)],
        });
      case 'in':
      case 'not_in':
        if (values.length === 0) return undefined;
        return rich(
          (v) =>
            ctx.t(`automations.filter.${c.op === 'in' ? 'is' : 'isNot'}`, { ...v, field: name }),
          {
            values: listed(value),
          },
        );
      case 'has_any':
      case 'has_all':
      case 'has_none': {
        if (values.length === 0) return undefined;
        const op = { has_any: 'includesAny', has_all: 'includesAll', has_none: 'includesNone' }[
          c.op
        ];
        return rich((v) => ctx.t(`automations.filter.${op}`, { ...v, field: name }), {
          values: listed(value, c.op === 'has_all' ? and : or),
        });
      }
      default:
        return undefined;
    }
  }

  const subject = SUBJECTS.find((s) => s === c.field);
  if (!subject || (c.op !== 'in' && c.op !== 'not_in') || values.length === 0) return undefined;
  return rich(
    (v) =>
      ctx.t(`automations.filter.${c.op === 'in' ? 'is' : 'isNot'}`, {
        ...v,
        field: ctx.t(`automations.subject.${subject}`),
      }),
    { values: listed((value) => subjectValue(subject, value, ctx)) },
  );
}

/**
 * A trigger's filter in words ("status is Waiting and assignee is not the person who triggered
 * it"), or undefined when it is not a simple list of conditions the words can say.
 */
export function describeFilter(filter: unknown, ctx: WordsContext): Part[] | undefined {
  const conditions = simpleConditions(filter);
  if (!conditions) return undefined;
  const described = conditions.map((c) => condition(c, ctx));
  if (described.some((d) => d === undefined)) return undefined;
  return and(ctx, described as Part[][]);
}
