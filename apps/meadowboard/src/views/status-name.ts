import type { I18n } from '../i18n/index.ts';
import type { Status } from '../workspace/index.ts';

/** Default statuses carry a message key; statuses with a custom name carry the name instead. */
export function statusName(i18n: I18n, status: Status | undefined): string {
  if (!status) return i18n.t('status.unknown');
  if (status.name) return status.name;
  return status.name_key ? i18n.t(status.name_key) : i18n.t('status.unknown');
}
