const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

/**
 * Whether the text is exactly one emoji, as a project's or team's icon must be. A flag or a
 * skin-tone variant is several code points but one emoji. The server checks again.
 */
export function isOneEmoji(text: string): boolean {
  return [...segmenter.segment(text)].length === 1 && EMOJI.test(text);
}
