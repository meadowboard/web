import type { I18n } from '../i18n/index.ts';
import type { Status } from '../workspace/index.ts';

/** Default statuses carry a message key; statuses a project renamed carry their own name. */
export function statusName(i18n: I18n, status: Status | undefined): string {
  if (!status) return i18n.t('status.unknown');
  return i18n.has(status.name_key) ? i18n.t(status.name_key) : status.name_key;
}
