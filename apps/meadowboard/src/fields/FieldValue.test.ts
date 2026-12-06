import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import type { Field } from '../connection/config.ts';
import { createI18n, loadMessages } from '../i18n/index.ts';
import FieldValue from './FieldValue.vue';

const field = (type: Field['type'], extra: Partial<Field> = {}): Field =>
  ({
    id: `f-${type}`,
    project_id: null,
    key: 'area',
    name: 'Area',
    type,
    options: [
      { id: 'o1', name: 'Web', color: 'blue' },
      { id: 'o2', name: 'API', color: 'green' },
      { id: 'o3', name: 'Docs', color: 'gray' },
    ],
    position: 0,
    archived_at: null,
    version: 1,
    ...extra,
  }) as Field;

const actors = new Map([['a1', { kind: 'human' as const, display_name: 'Zoë' }]]);

async function render(f: Field, value: unknown, labelled = false) {
  const wrapper = mount(FieldValue, {
    props: { field: f, value: value as never, actorById: actors, labelled },
    global: { plugins: [createI18n({ locale: 'en', messages: await loadMessages('en') })] },
  });
  return {
    wrapper,
    shown: wrapper.find('.shown').exists() ? wrapper.get('.shown').text() : '',
    spoken: wrapper.find('.mb-visually-hidden').exists()
      ? wrapper.get('.mb-visually-hidden').text()
      : '',
  };
}

describe('FieldValue', () => {
  it.each([
    ['select', 'o2', 'API'],
    ['multi_select', ['o1', 'o2', 'o3'], 'WebAPI+1'],
    ['actor', 'a1', 'Zoë'],
    ['checkbox', true, 'Area'],
    ['number', 1234.5, '1,234.5'],
    ['date', '2026-03-01', 'Mar 1, 2026'],
    ['text', 'A note', 'A note'],
    ['url', 'https://example.com/a/b', 'example.com'],
  ] as const)('shows a %s value', async (type, value, text) => {
    const { shown } = await render(field(type), value);
    expect(shown.replace(/\s+/g, '')).toBe(text.replace(/\s+/g, ''));
  });

  it.each([
    ['checkbox', false],
    ['select', null],
    ['multi_select', []],
    ['text', ''],
    ['number', undefined],
  ] as const)('shows nothing for an empty %s', async (type, value) => {
    const { wrapper } = await render(field(type), value);
    expect(wrapper.find('.field-value').exists()).toBe(false);
  });

  it('names the field and every choice for screen readers when labelled', async () => {
    const { spoken, wrapper } = await render(field('multi_select'), ['o1', 'o2', 'o3'], true);
    expect(spoken).toBe('Area: Web, API, and Docs');
    expect(wrapper.get('.shown').attributes('aria-hidden')).toBe('true');
  });

  it('links a URL by its host, and only an https one', async () => {
    const { wrapper } = await render(field('url'), 'https://example.com/x');
    expect(wrapper.get('a').attributes()).toMatchObject({
      href: 'https://example.com/x',
      rel: 'noopener noreferrer',
    });
    const other = await render(field('url'), 'javascript:alert(1)');
    expect(other.wrapper.find('a').exists()).toBe(false);
  });
});
