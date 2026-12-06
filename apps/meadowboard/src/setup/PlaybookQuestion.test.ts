import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { defineComponent, h, ref } from 'vue';
import type { PlaybookQuestion as Question } from '../connection/playbooks.ts';
import { catalogues } from '../i18n/catalog.ts';
import { createI18n } from '../i18n/index.ts';
import type { FormAnswers } from './answers.ts';
import PlaybookQuestion from './PlaybookQuestion.vue';

const i18n = createI18n({ locale: 'en', messages: catalogues.en! });

/** Mounts a question bound to a ref, and returns both. */
function question(q: Question, initial: FormAnswers[string], error?: string) {
  const value = ref<FormAnswers[string]>(initial);
  const Host = defineComponent(
    () => () =>
      h(PlaybookQuestion, {
        question: q,
        error,
        modelValue: value.value,
        'onUpdate:modelValue': (v: FormAnswers[string]) => (value.value = v),
      }),
  );
  const wrapper = mount(Host, { attachTo: document.body, global: { plugins: [i18n] } });
  return { wrapper, value };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('PlaybookQuestion', () => {
  it('asks a text question with its help, marks it required in words and limits its length', async () => {
    const { wrapper, value } = question(
      { id: 'key', type: 'text', label: 'Project key', help: 'Two to ten letters', required: true },
      '',
      'Answer this question.',
    );
    expect(wrapper.get('label').text()).toBe('Project key (required)');
    const input = wrapper.get('input');
    expect(input.attributes('maxlength')).toBe('100');
    expect(input.attributes('aria-invalid')).toBe('true');
    await input.setValue('WEB');
    expect(value.value).toBe('WEB');
  });

  it('asks a yes or no question with two radios in a fieldset', async () => {
    const { wrapper, value } = question(
      { id: 'sla', type: 'boolean', label: 'Track response times?', required: false },
      false,
    );
    expect(wrapper.get('legend').text()).toBe('Track response times?');
    const radios = wrapper.findAll('input[type="radio"]');
    expect(radios.map((r) => r.element.parentElement!.textContent!.trim())).toEqual(['Yes', 'No']);
    expect((radios[1]!.element as HTMLInputElement).checked).toBe(true);
    await radios[0]!.setValue(true);
    expect(value.value).toBe(true);
  });

  it('uses radios for a few options and a select for many', async () => {
    const options = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }));
    const few = question(
      { id: 'c', type: 'choice', label: 'Size', required: true, options: options(3) },
      null,
    );
    expect(few.wrapper.findAll('input[type="radio"]')).toHaveLength(3);
    await few.wrapper.findAll('input[type="radio"]')[2]!.setValue(true);
    expect(few.value.value).toBe('o2');
    const many = question(
      { id: 'c', type: 'choice', label: 'Size', required: true, options: options(8) },
      null,
    );
    await many.wrapper.get('select').setValue('o5');
    expect(many.value.value).toBe('o5');
  });
});

describe('TextListField', () => {
  const AREAS: Question = { id: 'areas', type: 'text_list', label: 'Areas', required: false };

  it('adds an entry with Enter and splits a paste', async () => {
    const { wrapper, value } = question(AREAS, []);
    const input = wrapper.get('input');
    await input.setValue('Web');
    await input.trigger('keydown', { key: 'Enter' });
    expect(value.value).toEqual(['Web']);
    expect((input.element as HTMLInputElement).value).toBe('');
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => 'Mobile, API\nDesktop' },
    });
    input.element.dispatchEvent(paste);
    await wrapper.vm.$nextTick();
    expect(paste.defaultPrevented).toBe(true);
    expect(value.value).toEqual(['Web', 'Mobile', 'API', 'Desktop']);
  });

  it('refuses a repeat, ignoring case, and says why', async () => {
    const { wrapper, value } = question(AREAS, ['Web']);
    await wrapper.get('input').setValue('WEB');
    await wrapper.get('input').trigger('keydown', { key: 'Enter' });
    expect(value.value).toEqual(['Web']);
    expect(wrapper.get('.error').text()).toBe('“WEB” is already in the list.');
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true');
  });

  it('moves focus to the next entry after a removal, then back to the field', async () => {
    const { wrapper, value } = question(AREAS, ['Web', 'Mobile']);
    const remove = () => wrapper.findAll('.entries button');
    expect(remove().map((b) => b.attributes('aria-label'))).toEqual([
      'Remove Web',
      'Remove Mobile',
    ]);
    await remove()[0]!.trigger('click');
    await wrapper.vm.$nextTick();
    expect(value.value).toEqual(['Mobile']);
    expect(document.activeElement).toBe(remove()[0]!.element);
    await remove()[0]!.trigger('click');
    await wrapper.vm.$nextTick();
    expect(value.value).toEqual([]);
    expect(document.activeElement).toBe(wrapper.get('input').element);
  });
});
