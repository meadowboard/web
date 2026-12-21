<script setup lang="ts">
import { announce, MbButton, MbIconButton, MbTextField } from '@meadowboard/ui';
import { nextTick, ref, useId, watch } from 'vue';
import {
  addProjectLink,
  MAX_LINK_TITLE,
  MAX_PROJECT_LINKS,
  readProjectLinks,
  removeProjectLink,
  safeUrl,
  type ProjectLink,
} from '../connection/project-links.ts';
import { useI18n } from '../i18n/index.ts';

/**
 * The web pages a project points to: a design file, a dashboard, a chat channel. Links are not
 * synced, so they are read from the server; without one, nothing shows. Anyone who can change the
 * project adds and removes them, and the server checks that again.
 */
const props = defineProps<{ projectId: string; readOnly?: boolean }>();
const { t } = useI18n();
const id = useId();

const loaded = ref(false);
const links = ref<ProjectLink[]>([]);
const section = ref<HTMLElement>();

async function load(projectId: string) {
  const answer = await readProjectLinks(projectId);
  if (projectId !== props.projectId) return;
  loaded.value = Boolean(answer);
  links.value = answer ?? [];
}

// Adding a link.
const adding = ref(false);
const url = ref('');
const title = ref('');
const urlError = ref<string>();
const titleError = ref<string>();
const problem = ref<string>();
const saving = ref(false);

watch(
  () => props.projectId,
  (projectId) => {
    loaded.value = false;
    adding.value = false;
    void load(projectId);
  },
  { immediate: true },
);

const field = (name: 'url' | 'title') =>
  section.value?.querySelector<HTMLElement>(`[data-project-link-${name}]`);

async function startAdding() {
  adding.value = true;
  url.value = title.value = '';
  urlError.value = titleError.value = problem.value = undefined;
  await nextTick();
  field('url')?.focus();
}

async function stopAdding() {
  adding.value = false;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-project-link-start]')?.focus();
}

/** The page's host, shown after the title so people see where a link leads. */
const host = (link: ProjectLink) => new URL(link.url).hostname;

async function add() {
  if (saving.value) return;
  const href = safeUrl(url.value);
  const name = title.value.trim();
  urlError.value = href ? undefined : t('projectLinks.error.url');
  titleError.value = !name
    ? t('projectLinks.error.title')
    : name.length > MAX_LINK_TITLE
      ? t('projectLinks.error.titleLong', { max: MAX_LINK_TITLE })
      : undefined;
  if (urlError.value || titleError.value) {
    field(urlError.value ? 'url' : 'title')?.focus();
    return;
  }
  saving.value = true;
  problem.value = undefined;
  const result = await addProjectLink(props.projectId, { url: href!, title: name });
  saving.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'project.links_full'
        ? 'projectLinks.full'
        : result.reasonKey === 'problem.unreachable'
          ? 'projectLinks.unreachable'
          : 'projectLinks.addFailed',
      { max: MAX_PROJECT_LINKS },
    );
    return;
  }
  announce(t('projectLinks.added', { title: name }));
  await load(props.projectId);
  await stopAdding();
}

async function remove(link: ProjectLink) {
  const index = links.value.indexOf(link);
  const result = await removeProjectLink(link.id);
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'projectLinks.unreachable'
        : 'projectLinks.removeFailed',
    );
    return;
  }
  problem.value = undefined;
  announce(t('projectLinks.removed', { title: link.title }));
  await load(props.projectId);
  // Focus the next link's Remove button, or Add link when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>('[data-project-link-remove]');
  (
    buttons?.[Math.min(index, buttons.length - 1)] ??
    section.value?.querySelector<HTMLElement>('[data-project-link-start]')
  )?.focus();
}
</script>

<template>
  <section
    v-if="loaded"
    ref="section"
    class="project-links"
    :aria-labelledby="`${id}-heading`"
    data-project-links
  >
    <h2 :id="`${id}-heading`">{{ t('projectLinks.heading') }}</h2>
    <ul v-if="links.length > 0" class="list">
      <li v-for="link in links" :key="link.id">
        <a :href="link.url" target="_blank" rel="noopener noreferrer" class="link">
          <span class="title">{{ link.title }}</span>{{ ' ' }}
          <span class="host" translate="no">{{ host(link) }}</span>{{ ' ' }}
          <span class="mb-visually-hidden">{{ t('projectLinks.newTab') }}</span>
        </a>
        <MbIconButton
          v-if="!readOnly"
          icon="close"
          size="sm"
          :label="t('projectLinks.removeLabel', { title: link.title })"
          data-project-link-remove
          @click="remove(link)"
        />
      </li>
    </ul>
    <p v-else class="empty">{{ t('projectLinks.empty') }}</p>
    <p v-if="problem && !adding" class="problem" role="alert">{{ problem }}</p>
    <template v-if="!readOnly">
      <MbButton
        v-if="!adding && links.length < MAX_PROJECT_LINKS"
        variant="quiet"
        size="sm"
        data-project-link-start
        @click="startAdding"
        >{{ t('projectLinks.add') }}</MbButton
      >
      <form v-if="adding" class="add" novalidate @submit.prevent="add">
        <MbTextField
          v-model="url"
          type="url"
          :label="t('projectLinks.url')"
          :description="t('projectLinks.urlHelp')"
          :error="urlError"
          autocomplete="url"
          autocapitalize="off"
          enterkeyhint="next"
          spellcheck="false"
          data-project-link-url
        />
        <MbTextField
          v-model="title"
          :label="t('projectLinks.title')"
          :error="titleError"
          :maxlength="MAX_LINK_TITLE"
          autocapitalize="sentences"
          enterkeyhint="done"
          data-project-link-title
        />
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div class="actions">
          <MbButton type="submit" size="sm" :disabled="saving">{{
            t('projectLinks.save')
          }}</MbButton>
          <MbButton variant="quiet" size="sm" @click="stopAdding">{{
            t('projectLinks.cancel')
          }}</MbButton>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.project-links {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-2);
}

h2 {
  margin: 0;
  font-size: var(--mb-font-size-md);
}

.list {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  align-self: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
}

.link {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--mb-space-2);
  min-block-size: 24px;
  min-inline-size: 0;
  color: var(--mb-color-link);
  overflow-wrap: anywhere;
}

.link:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.host {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.empty {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.add {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  align-self: stretch;
}

.actions {
  display: flex;
  gap: var(--mb-space-2);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}
</style>
