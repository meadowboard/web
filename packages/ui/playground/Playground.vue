<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ICONS,
  MbButton,
  MbCombobox,
  MbDialog,
  MbDiffList,
  type DiffListLabels,
  type DiffSection,
  MbHelpTip,
  MbIcon,
  MbIconButton,
  MbKbd,
  MbMenuButton,
  MbPicker,
  type MenuItem,
  type PickerOption,
  MbSwitch,
  MbTabs,
  MbLiveRegion,
  MbTextField,
  MbToastRegion,
  MbTooltip,
  toast,
  type IconName,
} from '../src/index.ts';

const iconNames = Object.keys(ICONS) as IconName[];

const diffProposed = ref(true);
const diffLabels: DiffListLabels = {
  was: 'was',
  now: 'now',
  showDetails: (count) => `Show ${count} details`,
};
const diffSections: DiffSection[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    groups: [
      {
        id: 'fields',
        label: 'Fields',
        accessibleLabel: 'Fields, 2 changes',
        entries: [
          { id: 'f1', op: 'add', opLabel: 'Added', title: 'Customer · Text' },
          {
            id: 'f2',
            op: 'change',
            opLabel: 'Changed',
            title: 'Severity · Single choice',
            changes: [
              { label: 'Name', before: 'Impact', after: 'Severity' },
              { label: 'Position', before: '3', after: '1' },
              { label: 'Option Low', before: 'Gray', after: 'Green' },
              { label: 'Option Critical', after: 'Red' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'support',
    label: 'Project Support desk',
    groups: [
      {
        id: 'statuses',
        label: 'Statuses',
        accessibleLabel: 'Statuses, 2 changes',
        entries: [
          {
            id: 's1',
            op: 'change',
            opLabel: 'Changed',
            title: 'In progress',
            changes: [{ label: 'Name', before: 'Doing', after: 'In progress' }],
          },
          {
            id: 's2',
            op: 'remove',
            opLabel: 'Removed',
            title: 'Blocked',
            notes: [
              { text: 'Moves 12 items to Todo' },
              { text: "Can't be undone", tone: 'danger' },
            ],
            problem: 'Another status needs this one.',
          },
        ],
      },
    ],
  },
];

const restored = ref(0);
function showUndoToast() {
  toast('Moved 2 items to Done.', {
    action: {
      label: 'Undo',
      run: () => {
        restored.value += 1;
      },
      keys: [['Ctrl', 'Z']],
      ariaKeys: 'Control+Z',
    },
  });
}

const clicks = ref(0);
const bold = ref(false);
const starred = ref(false);
const inviting = ref(false);
const title = ref('');
const email = ref('');
const emailError = computed(() =>
  email.value.includes('@') ? undefined : 'Enter an email address.',
);
const menuItems = [
  { id: 'rename', label: 'Rename' },
  { id: 'archive', label: 'Archive', disabled: true },
  { id: 'duplicate', label: 'Duplicate' },
  { id: 'delete', label: 'Delete' },
];
const lastAction = ref('');
const pickStatuses: PickerOption[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'done', label: 'Done' },
];
const pickedStatus = ref<string | null>('todo');
const statusName = computed(() => pickStatuses.find((s) => s.id === pickedStatus.value)?.label);
const pickPeople: PickerOption[] = [
  { id: 'ana', label: 'Ana Novák', group: 'People' },
  { id: 'jiri', label: 'Jiří Dvořák', group: 'People' },
  { id: 'triage', label: 'Triage bot', description: 'Agent', group: 'Agents' },
  { id: 'forge', label: 'Forge sync', description: 'App', group: 'Apps' },
];
const pickedPerson = ref<string | null>(null);
const personName = computed(() => pickPeople.find((p) => p.id === pickedPerson.value)?.label);
const pickLabels = ref<PickerOption[]>([
  { id: 'bug', label: 'Bug' },
  { id: 'design', label: 'Design' },
  { id: 'docs', label: 'Docs' },
]);
const pickedLabels = ref<string[] | null | string>(['bug']);
const labelCount = computed(() =>
  Array.isArray(pickedLabels.value) ? pickedLabels.value.length : 0,
);
function createLabel(text: string) {
  const id = text.toLowerCase();
  pickLabels.value = [...pickLabels.value, { id, label: text }];
  pickedLabels.value = [...(pickedLabels.value as string[]), id];
}
const orderBy = ref('manual');
const showDone = ref(false);
const viewItems = computed<MenuItem[]>(() => [
  ...['manual', 'priority', 'title'].map((id) => ({
    id,
    label: { manual: 'Manual', priority: 'Priority', title: 'Title' }[id]!,
    group: 'Order by',
    type: 'radio' as const,
    checked: orderBy.value === id,
  })),
  { id: 'done', label: 'Show done items', type: 'checkbox', checked: showDone.value },
  { id: 'copy', label: 'Copy link', icon: 'copy', keys: [['Ctrl', 'L']], ariaKeys: 'Control+L' },
  { id: 'delete-view', label: 'Delete view', icon: 'trash', danger: true },
]);
function onView(id: string) {
  if (id === 'done') showDone.value = !showDone.value;
  else if (['manual', 'priority', 'title'].includes(id)) orderBy.value = id;
  else lastAction.value = id;
}
const fruits = [
  { id: 'apple', label: 'Apple' },
  { id: 'apricot', label: 'Apricot', description: 'Stone fruit' },
  { id: 'banana', label: 'Banana' },
  { id: 'blackberry', label: 'Blackberry' },
  { id: 'cherry', label: 'Cherry', description: 'Stone fruit' },
];
const fruitQuery = ref('');
const fruitOptions = computed(() =>
  fruits.filter((fruit) => fruit.label.toLowerCase().includes(fruitQuery.value.toLowerCase())),
);
const fruitStatus = computed(() =>
  fruitQuery.value ? `${fruitOptions.value.length} results` : undefined,
);
const chosenFruit = ref('');
const commandQuery = ref('');
const commandOptions = computed(() =>
  fruits.filter((fruit) => fruit.label.toLowerCase().includes(commandQuery.value.toLowerCase())),
);
const chosenCommand = ref('');
const tab = ref('overview');
const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];
const rtlTab = ref('overview');
const automationOn = ref(true);
const digestOn = ref(false);
const rtlSwitch = ref(false);
const renameOpen = ref(false);
const notesOpen = ref(false);
const projectName = ref('Meadow');
const renamed = ref('Meadow');
function saveRename() {
  renamed.value = projectName.value;
  renameOpen.value = false;
}
</script>

<template>
  <main class="playground">
    <h1>Components</h1>

    <section id="icons" aria-labelledby="icons-heading">
      <h2 id="icons-heading">Icons</h2>
      <ul class="icon-gallery">
        <li v-for="name in iconNames" :key="name" :data-icon="name">
          <MbIcon :name="name" />
          <span>{{ name }}</span>
        </li>
      </ul>
    </section>

    <section aria-labelledby="button-heading">
      <h2 id="button-heading">Button</h2>
      <div class="row">
        <MbButton @click="clicks++">Save</MbButton>
        <MbButton variant="secondary" @click="clicks++">Cancel</MbButton>
        <MbButton disabled @click="clicks++">Archive</MbButton>
        <MbButton v-model:pressed="bold" variant="secondary">Bold</MbButton>
        <MbButton v-model:pressed="bold">Bold (primary)</MbButton>
      </div>
      <p>Clicks: <output data-testid="clicks">{{ clicks }}</output></p>
    </section>

    <section id="text-field" aria-labelledby="text-field-heading">
      <h2 id="text-field-heading">Text field</h2>
      <div class="stack">
        <MbTextField v-model="title" label="Title" autocomplete="off" />
        <p>Value: <output data-testid="title-value">{{ title }}</output></p>
        <MbTextField
          v-model="email"
          type="email"
          label="Email"
          autocomplete="email"
          required
          description="We only use it to sign you in."
          :error="emailError"
        />
        <MbTextField label="Project key" model-value="MDW" disabled />
      </div>
    </section>

    <section id="dialog" aria-labelledby="dialog-heading">
      <h2 id="dialog-heading">Dialog</h2>
      <div class="row">
        <MbButton variant="secondary" @click="renameOpen = true">Rename project</MbButton>
        <MbButton variant="secondary" @click="notesOpen = true">Release notes</MbButton>
      </div>
      <p>Name: <output data-testid="project-name">{{ renamed }}</output></p>
      <MbDialog
        v-model:open="renameOpen"
        title="Rename project"
        description="The new name is shown to everyone in the workspace."
        close-label="Close"
      >
        <MbTextField v-model="projectName" label="Project name" autocomplete="off" />
        <template #actions>
          <MbButton variant="secondary" @click="renameOpen = false">Cancel</MbButton>
          <MbButton @click="saveRename">Save</MbButton>
        </template>
      </MbDialog>
      <MbDialog v-model:open="notesOpen" title="Release notes" close-label="Close">
        <p v-for="n in 30" :key="n">Change {{ n }}: a line of notes with nothing to press in it.</p>
      </MbDialog>
    </section>

    <section id="tabs" aria-labelledby="tabs-heading">
      <h2 id="tabs-heading">Tabs</h2>
      <MbTabs v-model="tab" :tabs="tabs" label="Project">
        <template #overview><p>Three open items, one due this week.</p></template>
        <template #activity><p>No activity yet.</p></template>
        <template #settings>
          <MbTextField label="Project key" model-value="MDW" autocomplete="off" />
        </template>
      </MbTabs>
      <div dir="rtl" data-testid="rtl-tabs">
        <MbTabs v-model="rtlTab" :tabs="tabs" label="Project (right to left)">
          <template #overview><p>Overview</p></template>
          <template #activity><p>Activity</p></template>
          <template #settings><p>Settings</p></template>
        </MbTabs>
      </div>
    </section>

    <section id="switch" aria-labelledby="switch-heading">
      <h2 id="switch-heading">Switch</h2>
      <MbSwitch
        v-model="automationOn"
        label="Reopen on reply"
        description="Moves a request back to Waiting on us when the customer answers."
        :state-labels="{ on: 'On', off: 'Off' }"
      />
      <MbSwitch v-model="digestOn" label="Daily digest" />
      <MbSwitch :model-value="true" label="Locked setting" disabled />
      <div dir="rtl">
        <MbSwitch v-model="rtlSwitch" label="Right to left" />
      </div>
    </section>

    <section id="menu-button" aria-labelledby="menu-button-heading">
      <h2 id="menu-button-heading">Menu button</h2>
      <div class="row">
        <MbMenuButton :items="menuItems" @select="lastAction = $event">Actions</MbMenuButton>
        <MbMenuButton :items="viewItems" @select="onView">View options</MbMenuButton>
      </div>
      <p>Last action: <output data-testid="last-action">{{ lastAction }}</output></p>
    </section>

    <section id="button-variants" aria-labelledby="button-variants-heading">
      <h2 id="button-variants-heading">Button variants</h2>
      <div class="row">
        <MbButton variant="highlight" icon="plus">New item</MbButton>
        <MbButton variant="quiet" icon="external">Share</MbButton>
        <MbButton variant="danger">Delete project</MbButton>
        <MbButton size="lg">Create project</MbButton>
        <MbButton variant="secondary" unavailable aria-describedby="merge-reason" @click="clicks++"
          >Merge</MbButton
        >
        <MbButton variant="secondary" icon="plus" :busy="inviting" @click="inviting = true"
          >Invite</MbButton
        >
        <MbIconButton icon="more" label="Project menu" @click="clicks++" />
        <MbIconButton
          v-model:pressed="starred"
          icon="star"
          label="Add to favourites"
          variant="secondary"
        />
      </div>
      <p id="merge-reason">Merging needs a passing check first.</p>
    </section>

    <section id="tooltip" aria-labelledby="tooltip-heading">
      <h2 id="tooltip-heading">Tooltip</h2>
      <div class="row">
        <MbTooltip text="Moves the project out of the sidebar. You can restore it.">
          <MbButton variant="secondary">Retire project</MbButton>
        </MbTooltip>
        <MbIconButton
          icon="search"
          label="Search"
          :keys="[['Ctrl', 'K']]"
          aria-keyshortcuts="Control+K"
        />
      </div>
      <p>Go to inbox <MbKbd :keys="[['G'], ['I']]" then="then" /></p>
    </section>

    <section id="diff-list" aria-labelledby="diff-list-heading">
      <h2 id="diff-list-heading">Diff list</h2>
      <label class="row">
        <input v-model="diffProposed" type="checkbox" />
        Not applied yet
      </label>
      <MbDiffList :sections="diffSections" :labels="diffLabels" :proposed="diffProposed">
        <template #actions="{ entry }">
          <MbIconButton icon="more" :label="`Options for ${entry.title}`" />
        </template>
      </MbDiffList>
    </section>

    <section id="toast" aria-labelledby="toast-heading">
      <h2 id="toast-heading">Toast</h2>
      <div class="row">
        <MbButton variant="secondary" @click="showUndoToast">Show undo toast</MbButton>
        <MbButton variant="secondary" @click="toast('Saved the view.')">Show plain toast</MbButton>
        <MbButton
          variant="secondary"
          @click="toast('Could not move WEB-2. It was deleted.', { kind: 'error' })"
          >Show error toast</MbButton
        >
      </div>
      <p>Restored {{ restored }} times.</p>
    </section>

    <section id="compact" aria-labelledby="compact-heading">
      <h2 id="compact-heading">Compact controls</h2>
      <div class="row">
        <MbButton variant="highlight" size="sm">New item</MbButton>
        <MbButton variant="secondary" size="sm">Filter</MbButton>
        <MbButton variant="quiet" size="sm">Clear</MbButton>
        <MbIconButton icon="link" label="Copy link" size="sm" />
        <MbMenuButton :items="menuItems" variant="quiet" align="end" @select="lastAction = $event">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
          <span class="mb-visually-hidden">Card options</span>
        </MbMenuButton>
      </div>
      <div id="help-tip" class="row">
        <h3>Help tip</h3>
        <MbHelpTip
          label="About teams"
          text="Members of a team see all of its projects, private ones included."
        />
        <MbButton variant="secondary">Next control</MbButton>
      </div>
    </section>

    <section id="picker" aria-labelledby="picker-heading">
      <h2 id="picker-heading">Picker</h2>
      <div class="row">
        <MbPicker
          v-model="pickedStatus"
          label="Status"
          :options="pickStatuses"
          filter-placeholder="Change status…"
          empty-text="No matches"
        >
          <span class="dot" aria-hidden="true"></span>{{ statusName }}
          <template #option="{ option }">
            <span class="dot" :data-status="option.id" aria-hidden="true"></span>
          </template>
        </MbPicker>
        <MbPicker
          v-model="pickedPerson"
          label="Assignee"
          :options="pickPeople"
          filter-placeholder="Assign to…"
          empty-text="No matches"
        >
          {{ personName ?? 'No assignee' }}
          <template #option="{ option }">
            <span class="avatar" aria-hidden="true">{{ option.label[0] }}</span>
          </template>
        </MbPicker>
        <MbPicker
          v-model="pickedLabels"
          label="Labels"
          multiple
          :options="pickLabels"
          filter-placeholder="Add labels…"
          empty-text="No matches"
          :create-label="(text: string) => `Create label “${text}”`"
          :selected-text="(n: number) => `${n} selected`"
          clear-label="Clear"
          @create="createLabel"
        >
          {{ labelCount }} labels
        </MbPicker>
      </div>
      <p>Status: <output data-testid="picked-status">{{ pickedStatus }}</output></p>
      <p>Labels: <output data-testid="picked-labels">{{ pickedLabels }}</output></p>
    </section>

    <section id="combobox" aria-labelledby="combobox-heading">
      <h2 id="combobox-heading">Combobox</h2>
      <div class="stack">
        <MbCombobox
          v-model="fruitQuery"
          label="Fruit"
          description="Type to filter."
          :options="fruitOptions"
          :status="fruitStatus"
          empty-text="No fruit matches."
          @select="chosenFruit = $event"
        />
        <p>Chosen: <output data-testid="chosen-fruit">{{ chosenFruit }}</output></p>
        <MbCombobox
          v-model="commandQuery"
          label="Command"
          inline
          :options="commandOptions"
          empty-text="No command matches."
          @select="chosenCommand = $event"
        />
        <p>Ran: <output data-testid="chosen-command">{{ chosenCommand }}</output></p>
      </div>
    </section>
    <MbToastRegion label="Notifications" close-label="Close" />
  </main>
  <MbLiveRegion />
</template>

<style scoped>
.dot {
  display: inline-block;
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border: 1.5px solid currentcolor;
  border-radius: 50%;
}

.avatar {
  display: inline-grid;
  place-items: center;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  border-radius: 50%;
  background-color: var(--mb-color-person-soft);
  color: var(--mb-color-person-text);
  font-size: var(--mb-font-size-2xs);
  font-weight: 600;
}

.playground {
  padding: var(--mb-space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  max-inline-size: 30rem;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3);
}

.icon-gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  gap: var(--mb-space-2);
  padding: 0;
  list-style: none;
}

.icon-gallery li {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  font-size: var(--mb-font-size-xs);
}
</style>
