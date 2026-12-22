<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { canApplyChanges, useMe } from '../connection/me.ts';
import {
  ADMIN_PUSH_REASONS,
  disablePush,
  enablePush,
  getPreferences,
  listDevices,
  PUSH_REASONS,
  pushSupported,
  removeDevice,
  setPreference,
  subscribedHere,
  thisDeviceId,
  type NotificationChannel,
  type NotificationPreferences,
  type PushDevice,
  type PushReason,
} from '../connection/push.ts';
import { useI18n } from '../i18n/index.ts';

const { t, d } = useI18n();
const id = useId();

const supported = pushSupported();
const me = useMe();
/** Owners and admins also choose whether change sets waiting for them push. */
const reasons = computed(() =>
  canApplyChanges(me.value)
    ? PUSH_REASONS
    : PUSH_REASONS.filter((reason) => !ADMIN_PUSH_REASONS.includes(reason)),
);
const preferences = ref<NotificationPreferences>();
const devices = ref<PushDevice[]>();
const here = ref(false);
const loadFailed = ref(false);
const message = ref<string>();
const busy = ref<string>();

onMounted(async () => {
  const [p, list, subscribed] = await Promise.all([
    getPreferences(),
    listDevices(),
    subscribedHere(),
  ]);
  loadFailed.value = p === undefined || list === undefined;
  preferences.value = p;
  devices.value = list;
  here.value = subscribed && list?.some((device) => device.id === thisDeviceId()) === true;
});

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });
const thisId = () => (here.value ? thisDeviceId() : undefined);

/** A plain label for the device list, from the browser and platform (data, not a sentence). */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : '';
  const platform = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return [browser, platform].filter(Boolean).join(' · ');
}

async function turnOn() {
  if (busy.value) return;
  message.value = undefined;
  busy.value = 'here';
  const result = await enablePush(deviceLabel());
  busy.value = undefined;
  if (result.kind !== 'enabled') {
    message.value = t(`push.enable.${result.kind}`);
    return;
  }
  here.value = true;
  devices.value = [
    ...(devices.value ?? []).filter((device) => device.id !== result.device.id),
    result.device,
  ];
  announce(t('push.enabled'));
}

async function turnOff() {
  if (busy.value) return;
  message.value = undefined;
  busy.value = 'here';
  const id_ = thisDeviceId();
  const ok = await disablePush();
  busy.value = undefined;
  if (!ok) {
    message.value = t('push.failed');
    return;
  }
  here.value = false;
  devices.value = devices.value?.filter((device) => device.id !== id_);
  announce(t('push.disabled'));
}

async function remove(device: PushDevice) {
  if (busy.value) return;
  message.value = undefined;
  busy.value = device.id;
  const ok = await removeDevice(device.id);
  busy.value = undefined;
  if (!ok) {
    message.value = t('push.failed');
    return;
  }
  if (device.id === thisId()) here.value = false;
  devices.value = devices.value?.filter((d_) => d_.id !== device.id);
  // The removed row's button is gone, so focus moves to the nearest heading that stays.
  await nextTick();
  (document.getElementById(`${id}-devices`) ?? document.getElementById(`${id}-here`))?.focus();
  announce(t('push.removed', { device: device.device_label || t('push.unnamed') }));
}

async function toggle(channel: NotificationChannel, reason: PushReason, event: Event) {
  const box = event.target as HTMLInputElement;
  const on = box.checked;
  message.value = undefined;
  const result = await setPreference(channel, reason, on);
  if (result.kind === 'rejected') {
    box.checked = !on;
    message.value = t('push.failed');
    return;
  }
  const current = preferences.value!;
  preferences.value = { ...current, [channel]: { ...current[channel]!, [reason]: on } };
}
</script>

<template>
  <div class="notifications">
    <p class="hint">{{ t('push.intro') }}</p>
    <p v-if="loadFailed" class="problem">{{ t('push.loadFailed') }}</p>
    <p v-if="message" class="problem" role="alert">{{ message }}</p>

    <h3 :id="`${id}-here`" tabindex="-1">{{ t('push.here') }}</h3>
    <p v-if="!supported" class="hint">{{ t('push.unsupported') }}</p>
    <template v-else>
      <p class="hint">{{ t(here ? 'push.here.on' : 'push.here.off') }}</p>
      <MbButton
        variant="secondary"
        :busy="busy === 'here'"
        :aria-describedby="`${id}-here`"
        @click="here ? turnOff() : turnOn()"
        >{{ t(here ? 'push.turnOff' : 'push.turnOn') }}</MbButton
      >
    </template>

    <template v-if="devices && devices.length > 0">
      <h3 :id="`${id}-devices`" tabindex="-1">{{ t('push.devices') }}</h3>
      <ul class="rows" :aria-labelledby="`${id}-devices`">
        <li v-for="device in devices" :key="device.id" class="row">
          <div class="row-text">
            <p class="row-title">
              <span translate="no">{{ device.device_label || t('push.unnamed') }}</span>{{ ' '
              }}<span v-if="device.id === thisId()" class="badge">{{ t('push.thisDevice') }}</span>
            </p>
            <p class="hint">{{ t('push.added', { date: date(device.created_at) }) }}</p>
          </div>
          <MbButton
            variant="secondary"
            size="sm"
            :busy="busy === device.id"
            :aria-label="
              t('push.removeLabel', { device: device.device_label || t('push.unnamed') })
            "
            @click="remove(device)"
            >{{ t('push.remove') }}</MbButton
          >
        </li>
      </ul>
    </template>

    <fieldset v-if="preferences" data-channel="push">
      <legend>{{ t('push.reasons') }}</legend>
      <p :id="`${id}-reasons-hint`" class="hint">{{ t('push.reasons.hint') }}</p>
      <label v-for="reason in reasons" :key="reason" class="choice">
        <input
          type="checkbox"
          :checked="preferences.push[reason]"
          :aria-describedby="`${id}-reasons-hint`"
          @change="toggle('push', reason, $event)"
        />
        <span>{{ t(`push.reason.${reason}`) }}</span>
      </label>
    </fieldset>

    <fieldset v-if="preferences?.email" data-channel="email">
      <legend>{{ t('email.reasons') }}</legend>
      <p :id="`${id}-email-hint`" class="hint">{{ t('email.reasons.hint') }}</p>
      <label v-for="reason in reasons" :key="reason" class="choice">
        <input
          type="checkbox"
          :checked="preferences.email[reason]"
          :aria-describedby="`${id}-email-hint`"
          @change="toggle('email', reason, $event)"
        />
        <span>{{ t(`push.reason.${reason}`) }}</span>
      </label>
    </fieldset>
  </div>
</template>

<style scoped>
.notifications {
  display: grid;
  gap: var(--mb-space-3);
  justify-items: start;
}

h3 {
  margin: var(--mb-space-3) 0 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.rows {
  justify-self: stretch;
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
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row-text p {
  margin: 0;
}

.row-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  font-weight: 600;
}

.badge {
  padding: 0 var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

fieldset {
  margin: var(--mb-space-3) 0 0;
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

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

@media (forced-colors: active) {
  .badge {
    border-color: CanvasText;
  }
}
</style>
