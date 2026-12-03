import { describe, expect, it } from 'vite-plus/test';
import { renderMarkdown, shiftHeadings } from './render.ts';

describe('renderMarkdown', () => {
  it('renders CommonMark and GitHub tables, task lists and strikethrough', () => {
    const html = renderMarkdown(
      '**Bold** and ~~gone~~\n\n- [x] done\n- [ ] open\n\n| A | B |\n| - | - |\n| 1 | 2 |',
    );
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<del>gone</del>');
    expect(html).toContain('<input type="checkbox" disabled="" checked="" />');
    expect(html).toContain('<table>');
    expect(html).toContain('<td>2</td>');
  });

  it('links bare URLs', () => {
    expect(renderMarkdown('See https://meadowboard.example/docs')).toContain(
      '<a href="https://meadowboard.example/docs">',
    );
  });

  it.each([
    ['<script>alert(1)</script>', '<script'],
    ['<img src=x onerror=alert(1)>', '<img'],
    ['<a href="https://x.example" onclick="alert(1)">x</a>', 'onclick="'],
    ['[x](javascript:alert(1))', 'javascript:'],
    ['[x](JaVaScRiPt:alert(1))', 'avascript:'],
    ['[x](data:text/html,<b>hi</b>)', 'data:'],
    ['![x](javascript:alert(1))', 'javascript:'],
    ['<javascript:alert(1)>', 'href="javascript'],
  ])('neutralises %j', (source, forbidden) => {
    expect(renderMarkdown(source).toLowerCase()).not.toContain(forbidden.toLowerCase());
  });
});

describe('shiftHeadings', () => {
  it('moves headings down, capped at h6, keeping their content', () => {
    const template = document.createElement('template');
    template.innerHTML = renderMarkdown('# One *a*\n\n## Two\n\n##### Five');
    shiftHeadings(template.content, 2);
    expect(template.innerHTML).toBe('<h3>One <em>a</em></h3>\n<h4>Two</h4>\n<h6>Five</h6>');
  });
});
