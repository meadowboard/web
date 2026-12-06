<script setup lang="ts">
import { computed } from 'vue';
import MbIcon from '../Icon/Icon.vue';
import {
  DIFF_DETAILS_THRESHOLD,
  type DiffEntry,
  type DiffListLabels,
  type DiffOp,
  type DiffSection,
} from './types.ts';

/**
 * A read-only, structured list of changes, such as what a configuration change set would
 * do. It is a document, not a widget: sections and groups are headings, entries are list
 * items, and old and new values are `del` and `ins`. Every word arrives through props.
 */
const props = withDefaults(
  defineProps<{
    sections: DiffSection[];
    labels: DiffListLabels;
    /** The level of the section headings; group headings are one level down. */
    headingLevel?: 2 | 3 | 4 | 5;
    /** The changes are not applied yet: subjects get a dashed outline. */
    proposed?: boolean;
  }>(),
  { headingLevel: 3, proposed: false },
);

defineSlots<{
  /** Draws an entry's subject; defaults to its `title`. */
  subject?(props: { entry: DiffEntry }): unknown;
  /** Controls for an entry, at its inline end (for example a menu button). */
  actions?(props: { entry: DiffEntry }): unknown;
}>();

const sectionTag = computed(() => `h${props.headingLevel}`);
const groupTag = computed(() => `h${props.headingLevel + 1}`);

const SHAPE: Record<DiffOp, 'plus' | 'dot' | 'minus'> = {
  add: 'plus',
  restore: 'plus',
  member_add: 'plus',
  change: 'dot',
  remove: 'minus',
  archive: 'minus',
  member_remove: 'minus',
};

const removed = (entry: DiffEntry) => entry.op === 'remove';
const long = (entry: DiffEntry) => (entry.changes?.length ?? 0) > DIFF_DETAILS_THRESHOLD;
const headingId = (...parts: string[]) => `mb-diff-${parts.join('-')}`;
</script>

<template>
  <div class="mb-diff" :class="{ 'is-proposed': proposed }">
    <section
      v-for="section in sections"
      :key="section.id"
      class="mb-diff__section"
      :aria-labelledby="headingId(section.id)"
    >
      <component :is="sectionTag" :id="headingId(section.id)" class="mb-diff__section-heading">
        {{ section.label }}
      </component>
      <div v-for="group in section.groups" :key="group.id" class="mb-diff__group">
        <component
          :is="groupTag"
          :id="headingId(section.id, group.id)"
          class="mb-diff__group-heading"
          :aria-label="group.accessibleLabel"
        >
          {{ group.label }}
        </component>
        <ul class="mb-diff__entries" :aria-labelledby="headingId(section.id, group.id)">
          <li
            v-for="entry in group.entries"
            :key="entry.id"
            class="mb-diff__entry"
            :class="[`is-${SHAPE[entry.op]}`, { 'has-problem': entry.problem }]"
            :data-op="entry.op"
          >
            <div class="mb-diff__line">
              <span class="mb-diff__op">
                <MbIcon v-if="SHAPE[entry.op] === 'plus'" name="plus" class="mb-diff__shape" />
                <span
                  v-else
                  :class="['mb-diff__shape', `mb-diff__${SHAPE[entry.op]}`]"
                  aria-hidden="true"
                />
                {{ entry.opLabel }}
              </span>
              <del v-if="removed(entry)" class="mb-diff__subject">
                <slot name="subject" :entry="entry">{{ entry.title }}</slot>
              </del>
              <span v-else class="mb-diff__subject">
                <slot name="subject" :entry="entry">{{ entry.title }}</slot>
              </span>
              <span v-if="$slots.actions" class="mb-diff__actions">
                <slot name="actions" :entry="entry" />
              </span>
            </div>
            <template v-if="entry.changes?.length">
              <details v-if="long(entry)" class="mb-diff__more">
                <summary>{{ labels.showDetails(entry.changes.length) }}</summary>
                <dl class="mb-diff__changes">
                  <div v-for="change in entry.changes" :key="change.label" class="mb-diff__change">
                    <dt>{{ change.label }}</dt>
                    <dd>
                      <del v-if="change.before !== undefined"
                        ><span class="mb-visually-hidden">{{ `${labels.was} ` }}</span
                        >{{ change.before }}</del
                      >
                      <MbIcon
                        v-if="change.before !== undefined && change.after !== undefined"
                        name="chevron-end"
                        class="mb-diff__arrow"
                      />
                      <ins v-if="change.after !== undefined"
                        ><span class="mb-visually-hidden">{{ `${labels.now} ` }}</span
                        >{{ change.after }}</ins
                      >
                    </dd>
                  </div>
                </dl>
              </details>
              <dl v-else class="mb-diff__changes">
                <div v-for="change in entry.changes" :key="change.label" class="mb-diff__change">
                  <dt>{{ change.label }}</dt>
                  <dd>
                    <del v-if="change.before !== undefined"
                      ><span class="mb-visually-hidden">{{ `${labels.was} ` }}</span
                      >{{ change.before }}</del
                    >
                    <MbIcon
                      v-if="change.before !== undefined && change.after !== undefined"
                      name="chevron-end"
                      class="mb-diff__arrow"
                    />
                    <ins v-if="change.after !== undefined"
                      ><span class="mb-visually-hidden">{{ `${labels.now} ` }}</span
                      >{{ change.after }}</ins
                    >
                  </dd>
                </div>
              </dl>
            </template>
            <ul v-if="entry.notes?.length" class="mb-diff__notes">
              <li
                v-for="note in entry.notes"
                :key="note.text"
                :class="{ 'is-danger': note.tone === 'danger' }"
              >
                <MbIcon v-if="note.tone === 'danger'" name="alert" class="mb-diff__note-icon" />
                {{ note.text }}
              </li>
            </ul>
            <p v-if="entry.problem" class="mb-diff__problem">{{ entry.problem }}</p>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style>
.mb-diff__section + .mb-diff__section {
  margin-block-start: var(--mb-space-6);
}

.mb-diff__section-heading {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md, 1rem);
  font-weight: 600;
}

.mb-diff__group + .mb-diff__group {
  margin-block-start: var(--mb-space-4);
}

.mb-diff__group-heading {
  margin: 0 0 var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.mb-diff__entries,
.mb-diff__notes {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mb-diff__entry {
  position: relative;
  min-block-size: var(--mb-row-height);
  padding-block: var(--mb-space-1-5, 0.375rem);
  padding-inline: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.mb-diff__entry.has-problem {
  border-inline-start: 0.1875rem solid var(--mb-color-danger);
}

.mb-diff__line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
}

.mb-diff__op {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 5.5rem;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.mb-diff__shape {
  flex: none;
  inline-size: 0.875rem;
  block-size: 0.875rem;
}

.mb-diff__minus,
.mb-diff__dot {
  display: inline-block;
  background: linear-gradient(currentcolor, currentcolor) center / 0.625rem 0.125rem no-repeat;
}

.mb-diff__dot {
  background: radial-gradient(circle, currentcolor 0 0.1875rem, transparent 0.1875rem);
}

@media (forced-colors: active) {
  .mb-diff__minus,
  .mb-diff__dot {
    forced-color-adjust: none;
    color: CanvasText;
  }
}

.mb-diff__subject {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
  padding: var(--mb-space-0-5) var(--mb-space-1-5, 0.375rem);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-xs);
  overflow-wrap: anywhere;
  transition: border-color var(--mb-duration-fast) ease-out;
}

.is-proposed .mb-diff__subject {
  border-style: dashed;
  border-color: var(--mb-color-text-muted);
}

del.mb-diff__subject {
  color: var(--mb-color-text-muted);
}

.mb-diff__actions {
  margin-inline-start: auto;
}

@media (hover: hover) and (pointer: fine) {
  .mb-diff__actions {
    opacity: 0;
  }

  .mb-diff__entry:hover .mb-diff__actions,
  .mb-diff__entry:focus-within .mb-diff__actions {
    opacity: 1;
  }
}

.mb-diff__changes {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: var(--mb-space-1) 0 0;
  padding-inline-start: calc(5.5rem + var(--mb-space-3));
  font-size: var(--mb-font-size-sm);
}

.mb-diff__change {
  display: contents;
}

.mb-diff__changes dt {
  color: var(--mb-color-text-muted);
}

.mb-diff__changes dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  margin: 0;
  overflow-wrap: anywhere;
}

.mb-diff__changes del {
  color: var(--mb-color-text-muted);
}

.mb-diff__changes ins {
  text-decoration: none;
  font-weight: 550;
}

.mb-diff__arrow {
  flex: none;
  inline-size: 0.875rem;
  block-size: 0.875rem;
  color: var(--mb-color-text-muted);
}

.mb-diff__more {
  margin-block-start: var(--mb-space-1);
  padding-inline-start: calc(5.5rem + var(--mb-space-3));
}

.mb-diff__more > .mb-diff__changes {
  padding-inline-start: 0;
}

.mb-diff__more summary {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
}

.mb-diff__notes {
  margin-block-start: var(--mb-space-1);
  padding-inline-start: calc(5.5rem + var(--mb-space-3));
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-diff__notes .is-danger {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-danger);
}

.mb-diff__note-icon {
  flex: none;
  inline-size: 0.875rem;
  block-size: 0.875rem;
}

.mb-diff__problem {
  margin: var(--mb-space-1) 0 0;
  padding-inline-start: calc(5.5rem + var(--mb-space-3));
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

@media (width < 40rem) {
  .mb-diff__changes,
  .mb-diff__more,
  .mb-diff__notes,
  .mb-diff__problem {
    padding-inline-start: 0;
  }

  .mb-diff__changes {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .mb-diff__subject {
    transition: none;
  }
}

@media (forced-colors: active) {
  .mb-diff__entry.has-problem {
    border-inline-start-color: CanvasText;
  }

  .is-proposed .mb-diff__subject {
    border-color: CanvasText;
  }
}
</style>
