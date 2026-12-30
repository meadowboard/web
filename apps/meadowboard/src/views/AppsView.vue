<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import type { Scope } from '../connection/agents.ts';
import {
  enableWebhook,
  installApp,
  appName,
  listApps,
  listAppTools,
  previewManifest,
  rotateWebhookSecret,
  uninstallApp,
  updateApp,
  type AppInstallation,
  type AppTool,
  type InstalledApp,
  type ManifestPreview,
  type WebhookSecret,
} from '../connection/apps.ts';
import { listMembers } from '../connection/members.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';
import PageHeading from './PageHeading.vue';

const { t, d, list, locale } = useI18n();
const id = useId();
const account = useAccount();
usePageTitle(() => t('apps.heading'));

const apps = ref<InstalledApp[] | undefined>();
const isAdmin = ref(false);
const loadFailed = ref(false);
const problem = ref<string>();
const busy = ref<string>();
const appsHeading = ref<HTMLElement>();

const sortedApps = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return (apps.value ?? []).toSorted((a, b) => collator.compare(appName(a), appName(b)));
});

// The tools each app gives agents, by app id. Shown so people can see what agents may call.
const toolsByApp = ref<ReadonlyMap<string, AppTool[]>>(new Map());

async function loadTools() {
  const tools = await listAppTools(fetch, formattingLocale(locale.value));
  const byApp = new Map<string, AppTool[]>();
  for (const tool of tools ?? []) byApp.set(tool.app_id, [...(byApp.get(tool.app_id) ?? []), tool]);
  toolsByApp.value = byApp;
}

async function load() {
  const [a, m] = await Promise.all([
    listApps(fetch, formattingLocale(locale.value)),
    listMembers(),
    loadTools(),
  ]);
  loadFailed.value = a === undefined;
  apps.value = a ?? [];
  const me = Array.isArray(m) ? m.find((x) => x.actor.id === account?.account.actorId) : undefined;
  isAdmin.value = me?.role === 'owner' || me?.role === 'admin';
}
onMounted(() => {
  if (account) void load();
});

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });
const scopeLabel = (scope: string) => t(`authorize.scope.${scope.replace(':', '.')}`);
const scopesText = (scopes: readonly string[]) =>
  scopes.length === 0 ? t('apps.scopes.none') : list(scopes.map(scopeLabel));
const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'app.manifest_unreachable': 'apps.error.unreachableManifest',
  'app.manifest_invalid': 'apps.error.invalidManifest',
  'app.already_installed': 'apps.error.alreadyInstalled',
  'app.scope_not_requested': 'apps.error.scopeNotRequested',
  'app.tool_prefix_taken': 'apps.error.toolPrefixTaken',
  'app.secret_key_missing': 'apps.error.secretKeyMissing',
  'app.not_found': 'apps.error.gone',
  'permission.denied': 'apps.error.permission',
  'problem.bad_request': 'apps.error.urlInvalid',
  'problem.unreachable': 'apps.error.unreachable',
};
const reason = (reasonKey: string) => t(REASONS[reasonKey] ?? 'apps.error.failed');

/** Why the newest manifest of an installed app wasn't applied (`App.manifest_problem`). */
const MANIFEST_PROBLEMS: Record<string, string> = {
  'app.manifest_unreachable': 'apps.manifestProblem.unreachable',
  'app.manifest_invalid': 'apps.manifestProblem.invalid',
  'app.tool_prefix_changed': 'apps.manifestProblem.toolPrefixChanged',
  'app.tool_prefix_taken': 'apps.manifestProblem.toolPrefixTaken',
};
const manifestProblem = (reasonKey: string) =>
  t(MANIFEST_PROBLEMS[reasonKey] ?? 'apps.manifestProblem.other');

// Installing: check the manifest first, then grant scopes.
const manifestUrl = ref('');
const urlError = ref<string>();
const checking = ref(false);
const preview = ref<ManifestPreview>();
const checkedUrl = ref('');
const grant = ref<Scope[]>([]);
const installing = ref(false);
const previewHeading = ref<HTMLElement>();

async function check() {
  if (checking.value) return;
  problem.value = undefined;
  preview.value = undefined;
  const url = manifestUrl.value.trim();
  urlError.value = /^https:\/\/\S+$/.test(url) ? undefined : t('apps.install.urlInvalid');
  if (urlError.value) return;
  checking.value = true;
  const answer = await previewManifest(url);
  checking.value = false;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  preview.value = answer.value;
  checkedUrl.value = url;
  // Everything it asks for, except confidential access, which is granted only on purpose.
  grant.value = answer.value.manifest.scopes.filter((s) => s !== 'confidential:read');
  await nextTick();
  previewHeading.value?.focus();
}

/** The names agents would call the previewed app's tools by. */
const previewTools = computed(() => {
  const manifest = preview.value?.manifest;
  return (manifest?.mcp_tools ?? []).map((tool) => `${manifest?.mcp_tool_prefix}__${tool.name}`);
});

/** Whether the app keeps its own origin in a frame, so it can keep people signed in to itself. */
const previewKeepsSignIn = computed(() => {
  const ui = preview.value?.manifest.ui;
  return [
    ui?.item_side_panel,
    ...(ui?.item_actions ?? []),
    ui?.settings_page,
    ui?.attachment_source,
  ].some((slot) => slot?.allow_same_origin);
});

function setGrant(scope: Scope, on: boolean) {
  grant.value = on ? [...grant.value, scope] : grant.value.filter((s) => s !== scope);
}

function cancelInstall() {
  preview.value = undefined;
}

async function install() {
  const current = preview.value;
  if (!current || installing.value) return;
  problem.value = undefined;
  installing.value = true;
  const answer = await installApp(
    checkedUrl.value,
    current.manifest.scopes.filter((s) => grant.value.includes(s)),
  );
  installing.value = false;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  preview.value = undefined;
  manifestUrl.value = '';
  announce(t('apps.install.done', { name: current.manifest.id }));
  shown.value = { name: current.manifest.id, installation: answer.value };
  await load();
}

// The new app's secrets, shown once.
const shown = ref<{ name: string; installation: AppInstallation }>();
const showing = computed({
  get: () => shown.value !== undefined,
  set: (open) => {
    if (!open) closeSecrets();
  },
});
async function closeSecrets() {
  shown.value = undefined;
  // The Install button that opened this is gone, so focus goes to the list.
  await nextTick();
  appsHeading.value?.focus();
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    announce(t('apps.secrets.copied', { what }));
  } catch {
    announce(t('apps.secrets.notCopied'));
  }
}

// Updates.
function replace(app: InstalledApp) {
  apps.value = apps.value?.map((a) => (a.id === app.id ? app : a));
  void loadTools();
}

async function checkUpdate(app: InstalledApp) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = app.id;
  const answer = await updateApp(app.id);
  busy.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  replace(answer.value);
  announce(
    answer.value.version === app.version
      ? t('apps.update.current', { name: appName(app) })
      : t('apps.update.done', { name: appName(app), version: answer.value.version }),
  );
}

async function applyUpdate(app: InstalledApp) {
  const update = app.available_update;
  if (!update || busy.value) return;
  problem.value = undefined;
  busy.value = app.id;
  const answer = await updateApp(app.id, [
    ...new Set([...app.granted_scopes, ...update.added_scopes]),
  ]);
  busy.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  replace(answer.value);
  announce(t('apps.update.done', { name: appName(app), version: answer.value.version }));
}

// Changing what an app may do, within what its newest manifest asks for.
const changing = ref<{ app: InstalledApp; requested: Scope[] }>();
const access = ref<Scope[]>([]);
const confirmingAccess = computed({
  get: () => changing.value !== undefined,
  set: (open) => {
    if (!open) changing.value = undefined;
  },
});

async function startAccess(app: InstalledApp) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = app.id;
  const answer = await previewManifest(app.manifest_url);
  busy.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  access.value = [...app.granted_scopes];
  changing.value = { app, requested: answer.value.manifest.scopes };
}

function setAccess(scope: Scope, on: boolean) {
  access.value = on ? [...access.value, scope] : access.value.filter((s) => s !== scope);
}

async function saveAccess() {
  const current = changing.value;
  if (!current || busy.value) return;
  problem.value = undefined;
  busy.value = current.app.id;
  const answer = await updateApp(
    current.app.id,
    current.requested.filter((s) => access.value.includes(s)),
  );
  busy.value = undefined;
  changing.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  replace(answer.value);
  announce(t('apps.access.done', { name: appName(current.app) }));
}

// Webhooks: resume paused deliveries, and replace the signing secret.
async function resumeWebhook(app: InstalledApp) {
  if (busy.value || !app.webhook) return;
  problem.value = undefined;
  busy.value = `${app.id}-webhook`;
  const answer = await enableWebhook(app.id);
  busy.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  replace({ ...app, webhook: { ...app.webhook, enabled: true } });
  announce(t('apps.webhook.resumed', { name: appName(app) }));
  // The Resume button is gone, so focus moves to the row's next webhook control.
  await nextTick();
  document.querySelector<HTMLElement>(`[data-rotate="${app.id}"]`)?.focus();
}

const rotating = ref<InstalledApp>();
const revokeOld = ref(false);
const rotated = ref<{ app: InstalledApp; secret: WebhookSecret }>();
const confirmingRotate = computed({
  get: () => rotating.value !== undefined,
  set: (open) => {
    if (!open) rotating.value = undefined;
  },
});
const showingRotated = computed({
  get: () => rotated.value !== undefined,
  set: (open) => {
    if (!open) void closeRotated();
  },
});

function startRotate(app: InstalledApp) {
  revokeOld.value = false;
  rotating.value = app;
}

/** How long the previous secret stays valid by default: a day, for the app to switch. */
const GRACE_SECONDS = 86_400;

async function rotate() {
  const app = rotating.value;
  if (!app || busy.value) return;
  problem.value = undefined;
  busy.value = `${app.id}-webhook`;
  const answer = await rotateWebhookSecret(app.id, revokeOld.value ? 0 : GRACE_SECONDS);
  busy.value = undefined;
  rotating.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  rotated.value = { app, secret: answer.value };
}

const rotatedNote = computed(() => {
  const until = rotated.value?.secret.previous_secret_expires_at;
  return until
    ? t('apps.webhook.oldValidUntil', {
        date: d(new Date(until), { dateStyle: 'medium', timeStyle: 'short' }),
      })
    : t('apps.webhook.oldRevoked');
});

async function closeRotated() {
  const app = rotated.value?.app;
  rotated.value = undefined;
  await nextTick();
  if (app) document.querySelector<HTMLElement>(`[data-rotate="${app.id}"]`)?.focus();
}

// Uninstalling, after a confirmation.
const removing = ref<InstalledApp>();
const confirmingRemove = computed({
  get: () => removing.value !== undefined,
  set: (open) => {
    if (!open) removing.value = undefined;
  },
});

async function uninstall() {
  const app = removing.value;
  if (!app || busy.value) return;
  problem.value = undefined;
  busy.value = app.id;
  const answer = await uninstallApp(app.id);
  busy.value = undefined;
  removing.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = reason(answer.reasonKey);
    return;
  }
  apps.value = apps.value?.filter((a) => a.id !== app.id);
  announce(t('apps.uninstall.done', { name: appName(app) }));
  await nextTick();
  appsHeading.value?.focus();
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <PageHeading :heading="t('apps.heading')" />

    <p v-if="!account" class="hint">{{ t('apps.noServer') }}</p>
    <template v-else>
      <p v-if="loadFailed" class="problem">{{ t('apps.loadFailed') }}</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <section v-if="isAdmin" :aria-labelledby="`${id}-install`">
        <h2 :id="`${id}-install`">{{ t('apps.install') }}</h2>
        <form class="check" novalidate @submit.prevent="check">
          <MbTextField
            v-model="manifestUrl"
            type="url"
            :label="t('apps.install.url')"
            :description="t('apps.install.urlHint')"
            :error="urlError"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <MbButton type="submit" variant="secondary" :busy="checking">{{
            t('apps.install.check')
          }}</MbButton>
        </form>

        <div v-if="preview" class="preview">
          <h3 ref="previewHeading" tabindex="-1">
            <span translate="no">{{ preview.manifest.id }}</span>
          </h3>
          <p class="hint">
            {{
              t('apps.install.publisher', {
                publisher: preview.manifest.publisher.name,
                version: preview.manifest.version,
                license: preview.manifest.license,
              })
            }}
          </p>
          <p v-if="preview.manifest.webhook" class="hint">
            {{ t('apps.install.webhook', { host: host(preview.manifest.webhook.url) }) }}
          </p>
          <p v-if="previewKeepsSignIn" class="hint">
            {{ t('apps.install.signIn', { host: host(preview.manifest.base_url) }) }}
          </p>
          <p v-if="previewTools.length > 0" class="hint">
            {{ t('apps.install.tools', { count: previewTools.length, tools: list(previewTools) }) }}
          </p>
          <p v-if="preview.installed_app_id" class="hint">{{ t('apps.install.already') }}</p>
          <form v-else class="grant" novalidate @submit.prevent="install">
            <fieldset>
              <legend>{{ t('apps.install.grant') }}</legend>
              <p :id="`${id}-grant-hint`" class="hint">{{ t('apps.install.grantHint') }}</p>
              <p v-if="preview.manifest.scopes.length === 0" class="hint">
                {{ t('apps.install.noScopes') }}
              </p>
              <label v-for="scope in preview.manifest.scopes" :key="scope" class="choice">
                <input
                  type="checkbox"
                  :value="scope"
                  :checked="grant.includes(scope)"
                  :aria-describedby="`${id}-grant-hint`"
                  @change="setGrant(scope, ($event.target as HTMLInputElement).checked)"
                />
                <span>{{ scopeLabel(scope) }}</span>
              </label>
            </fieldset>
            <div class="buttons">
              <MbButton type="submit" :busy="installing">{{ t('apps.install.submit') }}</MbButton>
              <MbButton variant="secondary" @click="cancelInstall">{{ t('apps.cancel') }}</MbButton>
            </div>
          </form>
        </div>
      </section>

      <section v-if="apps" :aria-labelledby="`${id}-apps`">
        <h2 :id="`${id}-apps`" ref="appsHeading" tabindex="-1">
          {{ t('apps.list', { count: apps.length }) }}
        </h2>
        <p v-if="apps.length === 0" class="hint">{{ t('apps.none') }}</p>
        <ul v-else class="rows" :aria-labelledby="`${id}-apps`">
          <li v-for="app in sortedApps" :key="app.id" class="row">
            <div class="row-text">
              <p class="row-title" translate="no">{{ appName(app) }}</p>
              <p v-if="appName(app) !== app.manifest_id" class="hint" translate="no">
                {{ app.manifest_id }}
              </p>
              <p class="hint">
                {{ t('apps.detail', { version: app.version, date: date(app.installed_at) }) }}
              </p>
              <p class="hint">
                {{ t('apps.scopes.granted', { scopes: scopesText(app.granted_scopes) }) }}
              </p>
              <template v-if="app.webhook">
                <p class="hint">
                  {{
                    t(app.webhook.enabled ? 'apps.webhook.sends' : 'apps.webhook.paused', {
                      host: host(app.webhook.url),
                    })
                  }}
                </p>
                <p v-if="isAdmin" class="webhook-actions">
                  <MbButton
                    v-if="!app.webhook.enabled"
                    variant="secondary"
                    size="sm"
                    :busy="busy === `${app.id}-webhook`"
                    :aria-label="t('apps.webhook.resumeLabel', { name: appName(app) })"
                    @click="resumeWebhook(app)"
                    >{{ t('apps.webhook.resume') }}</MbButton
                  >
                  <MbButton
                    variant="quiet"
                    size="sm"
                    :data-rotate="app.id"
                    :aria-label="t('apps.webhook.rotateLabel', { name: appName(app) })"
                    @click="startRotate(app)"
                    >{{ t('apps.webhook.rotate') }}</MbButton
                  >
                </p>
              </template>
              <p v-if="app.available_update" class="notice">
                {{
                  t('apps.update.available', {
                    version: app.available_update.version,
                    scopes: scopesText(app.available_update.added_scopes),
                  })
                }}
              </p>
              <p v-if="app.manifest_problem" class="notice">
                {{ manifestProblem(app.manifest_problem) }}
              </p>
              <details v-if="toolsByApp.get(app.id)?.length" class="hint tools-details">
                <summary :id="`${id}-tools-${app.id}`">
                  {{ t('apps.tools.heading', { count: toolsByApp.get(app.id)!.length }) }}
                </summary>
                <ul class="tools" :aria-labelledby="`${id}-tools-${app.id}`">
                  <li v-for="tool in toolsByApp.get(app.id)" :key="tool.name">
                    <code translate="no">{{ tool.name }}</code>
                    <!-- A space, so the name and description are read as two words. -->
                    {{ ' ' }}
                    <span translate="no">{{ tool.description }}</span>
                  </li>
                </ul>
              </details>
              <p v-if="app.ui?.settings_page" class="settings-link">
                <RouterLink
                  :to="{ name: 'app-settings', params: { appId: app.id } }"
                  :aria-label="t('apps.settings.openLabel', { name: appName(app) })"
                  >{{ t('apps.settings.open') }}</RouterLink
                >
              </p>
            </div>
            <div v-if="isAdmin" class="row-actions">
              <MbButton
                v-if="app.available_update"
                variant="primary"
                size="sm"
                :busy="busy === app.id"
                :aria-label="
                  t('apps.update.applyLabel', {
                    name: appName(app),
                    version: app.available_update.version,
                  })
                "
                @click="applyUpdate(app)"
                >{{ t('apps.update.apply') }}</MbButton
              >
              <MbButton
                v-else
                variant="secondary"
                size="sm"
                :busy="busy === app.id"
                :aria-label="t('apps.update.checkLabel', { name: appName(app) })"
                @click="checkUpdate(app)"
                >{{ t('apps.update.check') }}</MbButton
              >
              <MbButton
                variant="secondary"
                size="sm"
                :busy="busy === app.id && !changing"
                :aria-label="t('apps.access.changeLabel', { name: appName(app) })"
                @click="startAccess(app)"
                >{{ t('apps.access.change') }}</MbButton
              >
              <MbButton
                variant="secondary"
                size="sm"
                :aria-label="t('apps.uninstallLabel', { name: appName(app) })"
                @click="removing = app"
                >{{ t('apps.uninstall') }}</MbButton
              >
            </div>
          </li>
        </ul>
      </section>

      <MbDialog
        v-model:open="showing"
        :title="t('apps.secrets.title', { name: shown?.name ?? '' })"
        :description="t('apps.secrets.body')"
        :close-label="t('apps.dialogClose')"
      >
        <dl v-if="shown" class="secrets">
          <div>
            <dt>{{ t('apps.secrets.clientId') }}</dt>
            <dd>
              <code translate="no">{{ shown.installation.oauth_client.client_id }}</code>
            </dd>
          </div>
          <div>
            <dt>{{ t('apps.secrets.clientSecret') }}</dt>
            <dd>
              <code translate="no">{{ shown.installation.oauth_client.client_secret }}</code>
              <MbButton
                variant="quiet"
                size="sm"
                :aria-label="t('apps.secrets.copyClientSecret')"
                @click="
                  copy(
                    shown.installation.oauth_client.client_secret,
                    t('apps.secrets.clientSecret'),
                  )
                "
                >{{ t('apps.secrets.copy') }}</MbButton
              >
            </dd>
          </div>
          <div>
            <dt>{{ t('apps.secrets.signing') }}</dt>
            <dd>
              <code translate="no">{{ shown.installation.webhook_secret.secret }}</code>
              <MbButton
                variant="quiet"
                size="sm"
                :aria-label="t('apps.secrets.copySigning')"
                @click="copy(shown.installation.webhook_secret.secret, t('apps.secrets.signing'))"
                >{{ t('apps.secrets.copy') }}</MbButton
              >
            </dd>
          </div>
        </dl>
        <template #actions>
          <MbButton variant="primary" autofocus @click="closeSecrets">{{
            t('apps.secrets.done')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="confirmingAccess"
        :title="t('apps.access.title', { name: changing ? appName(changing.app) : '' })"
        :description="t('apps.access.body')"
        :close-label="t('apps.dialogClose')"
      >
        <fieldset v-if="changing">
          <legend>{{ t('apps.install.grant') }}</legend>
          <p v-if="changing.requested.length === 0" class="hint">
            {{ t('apps.install.noScopes') }}
          </p>
          <label v-for="scope in changing.requested" :key="scope" class="choice">
            <input
              type="checkbox"
              :value="scope"
              :checked="access.includes(scope)"
              @change="setAccess(scope, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ scopeLabel(scope) }}</span>
          </label>
        </fieldset>
        <template #actions>
          <MbButton variant="secondary" @click="changing = undefined">{{
            t('apps.cancel')
          }}</MbButton>
          <MbButton variant="primary" :busy="busy !== undefined" @click="saveAccess">{{
            t('apps.access.save')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="confirmingRotate"
        :title="t('apps.webhook.rotateTitle', { name: rotating ? appName(rotating) : '' })"
        :description="t('apps.webhook.rotateBody')"
        :close-label="t('apps.dialogClose')"
      >
        <label class="choice">
          <input v-model="revokeOld" type="checkbox" />
          <span>{{ t('apps.webhook.revokeOld') }}</span>
        </label>
        <template #actions>
          <MbButton variant="secondary" autofocus @click="rotating = undefined">{{
            t('apps.cancel')
          }}</MbButton>
          <MbButton variant="primary" :busy="busy !== undefined" @click="rotate">{{
            t('apps.webhook.rotateConfirm')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="showingRotated"
        :title="t('apps.webhook.newTitle', { name: rotated ? appName(rotated.app) : '' })"
        :description="t('apps.secrets.body')"
        :close-label="t('apps.dialogClose')"
      >
        <dl v-if="rotated" class="secrets">
          <div>
            <dt>{{ t('apps.secrets.signing') }}</dt>
            <dd>
              <code translate="no">{{ rotated.secret.secret }}</code>
              <MbButton
                variant="quiet"
                size="sm"
                :aria-label="t('apps.secrets.copySigning')"
                @click="copy(rotated.secret.secret, t('apps.secrets.signing'))"
                >{{ t('apps.secrets.copy') }}</MbButton
              >
            </dd>
          </div>
        </dl>
        <p class="hint">{{ rotatedNote }}</p>
        <template #actions>
          <MbButton variant="primary" autofocus @click="closeRotated">{{
            t('apps.secrets.done')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="confirmingRemove"
        :title="t('apps.uninstallTitle', { name: removing ? appName(removing) : '' })"
        :description="t('apps.uninstallBody')"
        :close-label="t('apps.dialogClose')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="removing = undefined">{{
            t('apps.cancel')
          }}</MbButton>
          <MbButton variant="danger" :busy="busy !== undefined" @click="uninstall">{{
            t('apps.uninstallConfirm')
          }}</MbButton>
        </template>
      </MbDialog>
    </template>
  </SettingsLayout>
</template>

<style scoped>
section {
  max-inline-size: 48rem;
}

section + section {
  margin-block-start: var(--mb-space-8);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  padding-block-end: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

h3 {
  margin: 0;
  font-size: var(--mb-font-size-md);
  overflow-wrap: anywhere;
}

.hint {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.notice {
  margin-block: var(--mb-space-1) 0;
  font-size: var(--mb-font-size-sm);
}

.check {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-3);
}

.check > :first-child {
  flex: 1 1 20rem;
}

.check > :last-child {
  margin-block-start: 1.6rem;
}

.preview {
  margin-block-start: var(--mb-space-4);
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
}

.grant {
  display: grid;
  gap: var(--mb-space-4);
  margin-block-start: var(--mb-space-4);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  margin-block-start: var(--mb-space-2);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row-text {
  flex: 1 1 16rem;
  min-inline-size: 0;
}

.row-text p {
  margin-block: 0;
}

.row-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

.secrets {
  display: grid;
  gap: var(--mb-space-3);
  margin: 0;
}

.secrets dt {
  font-weight: 600;
}

.secrets dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

.secrets code {
  padding: var(--mb-space-1) var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
  user-select: all;
}

.tools-details summary {
  inline-size: fit-content;
  min-block-size: 24px;
  cursor: pointer;
}

.tools {
  display: grid;
  gap: var(--mb-space-1);
  margin-block: var(--mb-space-1) 0;
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.tools li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-2);
}

.tools code {
  font-size: var(--mb-font-size-xs);
  overflow-wrap: anywhere;
}

.settings-link {
  margin-block: var(--mb-space-1) 0;
  font-size: var(--mb-font-size-sm);
}

.problem {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-danger);
}

@media (forced-colors: active) {
  .notice {
    border-color: CanvasText;
  }
}
.webhook-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: 0;
}
</style>
