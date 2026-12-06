import { watchEffect } from 'vue';
import { useI18n } from './i18n/index.ts';
import { workspaceNameState } from './workspace-name.ts';

/**
 * Sets the document title to the page's title followed by the workspace's name, or by the product
 * name while the workspace has none.
 */
export function usePageTitle(page: () => string): void {
  const i18n = useI18n();
  const { saved } = workspaceNameState();
  watchEffect(() => {
    document.title = saved.value
      ? i18n.t('app.documentTitle.workspace', { page: page(), workspace: saved.value })
      : i18n.t('app.documentTitle', { page: page() });
  });
}
