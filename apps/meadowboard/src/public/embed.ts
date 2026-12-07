import { inject, provide, type InjectionKey } from 'vue';

const EMBEDDED: InjectionKey<boolean> = Symbol('public-embedded');

/** Marks the pages below as shown inside another site's frame. */
export function provideEmbedded(): void {
  provide(EMBEDDED, true);
}

/** Whether the page is inside an embed: its links then open the full page in a new tab. */
export function useEmbedded(): boolean {
  return inject(EMBEDDED, false);
}

export type EmbedView = 'roadmap' | 'board';

/** The address of an embed, on this server. */
export function embedUrl(origin: string, projectKey: string, view: EmbedView): string {
  return `${origin}/embed/${encodeURIComponent(projectKey)}/${view}`;
}

/** The HTML that puts an embed on another site. Attribute values are escaped. */
export function embedCode(src: string, title: string, height = 640): string {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<iframe src="${escape(src)}" title="${escape(title)}" width="100%" height="${height}" style="border: 0" loading="lazy"></iframe>`;
}

/**
 * `?theme=light` or `?theme=dark` on an embed matches the host site, without changing the
 * visitor's own preferences. Anything else follows the visitor's system.
 */
export function embedTheme(search: string): 'light' | 'dark' | undefined {
  const theme = new URLSearchParams(search).get('theme');
  return theme === 'light' || theme === 'dark' ? theme : undefined;
}
