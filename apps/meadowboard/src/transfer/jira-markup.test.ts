import { describe, expect, it } from 'vite-plus/test';
import { jiraToMarkdown } from './jira-markup.ts';

describe('jiraToMarkdown', () => {
  it.each([
    ['headings', 'h1. Title\nh3. Part', '# Title\n### Part'],
    [
      'bold, italic and strikethrough',
      'a *bold* and _soft_ and -gone- word',
      'a **bold** and *soft* and ~~gone~~ word',
    ],
    [
      'words that only look like markup',
      'file_name_here, 2 - 1 - 0, a*b*c',
      'file_name_here, 2 - 1 - 0, a*b*c',
    ],
    ['monospace', 'run {{npm test}} now', 'run `npm test` now'],
    [
      'links',
      'see [the docs|https://example.com/a] or [https://example.com]',
      'see [the docs](https://example.com/a) or <https://example.com>',
    ],
    ['lists', '* one\n** nested\n# first\n## inner', '- one\n   - nested\n1. first\n   1. inner'],
    ['quotes and rules', 'bq. Quoted\n----', '> Quoted\n---'],
    ['tables', '||a||b||\n|1|2|', '| a | b |\n| --- | --- |\n| 1 | 2 |'],
    [
      'code blocks with a language',
      '{code:java}\nint *x* = 1;\n{code}',
      '```java\nint *x* = 1;\n```',
    ],
    ['noformat blocks', '{noformat}\nh1. raw\n{noformat}', '```\nh1. raw\n```'],
    ['a code block on one line', '{code}x = 1{code}', '```\nx = 1\n```'],
    ['an unclosed block', '{code}\nx', '```\nx\n```'],
    ['plain text', 'Nothing special here.', 'Nothing special here.'],
  ])('converts %s', (_name, jira, markdown) => {
    expect(jiraToMarkdown(jira)).toBe(markdown);
  });
});
