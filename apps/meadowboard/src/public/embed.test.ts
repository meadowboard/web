import { describe, expect, it } from 'vite-plus/test';
import { embedCode, embedTheme, embedUrl } from './embed.ts';

describe('embed', () => {
  it('builds the address and the iframe code, escaping attribute values', () => {
    const src = embedUrl('https://board.example', 'FIELD', 'board');
    expect(src).toBe('https://board.example/embed/FIELD/board');
    expect(embedCode(src, 'Board · "Field" <notes> & more')).toBe(
      '<iframe src="https://board.example/embed/FIELD/board" title="Board · &quot;Field&quot; &lt;notes> &amp; more" width="100%" height="640" style="border: 0" loading="lazy"></iframe>',
    );
  });

  it('takes only light or dark from ?theme', () => {
    expect(embedTheme('?theme=dark')).toBe('dark');
    expect(embedTheme('?theme=light&x=1')).toBe('light');
    expect(embedTheme('?theme=high-contrast-dark')).toBeUndefined();
    expect(embedTheme('')).toBeUndefined();
  });
});
