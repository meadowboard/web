/** The longest name addAttachment accepts. */
export const MAX_NAME = 255;

/**
 * Parses an attachment URL. Only `https` is accepted, as the spec requires, and anything else
 * (including `javascript:` URLs an agent or app might send) is never turned into a link.
 */
export function httpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname !== '' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** A name for a link that was given none: its last path segment, or else its host. */
export function nameFromUrl(url: URL): string {
  const segment = url.pathname.split('/').filter(Boolean).at(-1);
  let name = url.hostname;
  if (segment) {
    try {
      name = decodeURIComponent(segment);
    } catch {
      name = segment;
    }
  }
  return name.slice(0, MAX_NAME);
}
