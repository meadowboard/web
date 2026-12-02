import { watchEffect } from 'vue';
import { useI18n } from './i18n/index.ts';

/** Sets the document title to the page's title followed by the product name. */
export function usePageTitle(page: () => string): void {
  const i18n = useI18n();
  watchEffect(() => {
    document.title = i18n.t('app.documentTitle', { page: page() });
  });
}
