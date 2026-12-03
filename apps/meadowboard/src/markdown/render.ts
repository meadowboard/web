import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

/**
 * Renders an item description or comment (CommonMark plus GitHub tables, task lists,
 * strikethrough and autolinks) to HTML.
 *
 * Bodies are written by people, agents and apps, so they are hostile input. Raw HTML in the
 * source is escaped, never passed through, and links or images whose protocol is not http(s),
 * mailto or a relative path lose their URL. Those are micromark's defaults; they are spelled
 * out here so a later change can't turn them off by accident.
 */
export function renderMarkdown(source: string): string {
  return micromark(source, {
    allowDangerousHtml: false,
    allowDangerousProtocol: false,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()],
  });
}

/**
 * Moves every heading down by `offset` levels (capped at h6), so a `#` in a body does not
 * compete with the page's own headings. Works on a parsed fragment of trusted output.
 */
export function shiftHeadings(root: ParentNode, offset: number): void {
  for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const level = Math.min(6, Number(heading.tagName[1]) + offset);
    const replacement = heading.ownerDocument.createElement(`h${level}`);
    replacement.append(...heading.childNodes);
    heading.replaceWith(replacement);
  }
}
