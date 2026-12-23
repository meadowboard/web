/**
 * Turns Jira's wiki markup (what Jira's CSV export holds in Description and comments) into
 * Markdown. It covers what issues use most: headings, bold, italic, strikethrough, monospace,
 * links, bullet and numbered lists, quotes, code and noformat blocks, and tables. Anything
 * else is left as written, so no text is lost.
 */
export function jiraToMarkdown(text: string): string {
  const out: string[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let block: { end: RegExp } | undefined;
  for (const line of lines) {
    if (block) {
      const end = block.end.exec(line);
      if (end) {
        const before = line.slice(0, end.index);
        if (before) out.push(before);
        out.push('```');
        block = undefined;
      } else out.push(line);
      continue;
    }
    const code = /^\s*\{(code|noformat)(?::([^}]*))?\}(.*)$/.exec(line);
    if (code) {
      const language =
        code[1] === 'code'
          ? (code[2] ?? '')
              .split('|')[0]!
              .replace(/^language=/, '')
              .trim()
          : '';
      const end = new RegExp(`\\{${code[1]}\\}`);
      const rest = code[3] ?? '';
      const closed = end.exec(rest);
      out.push('```' + (/^[\w+#-]+$/.test(language) ? language : ''));
      if (closed) {
        if (rest.slice(0, closed.index)) out.push(rest.slice(0, closed.index));
        out.push('```');
      } else {
        if (rest) out.push(rest);
        block = { end };
      }
      continue;
    }
    out.push(blockLine(line));
  }
  if (block) out.push('```');
  return out.join('\n');
}

function blockLine(line: string): string {
  const heading = /^h([1-6])\.\s+(.*)$/.exec(line);
  if (heading) return `${'#'.repeat(Number(heading[1]))} ${inline(heading[2]!)}`;
  if (/^bq\.\s+/.test(line)) return `> ${inline(line.replace(/^bq\.\s+/, ''))}`;
  const list = /^([*#-]+)\s+(.*)$/.exec(line);
  if (list && !/^-{2,}$/.test(list[1]!)) {
    const marks = list[1]!;
    const depth = marks.length - 1;
    const numbered = marks.endsWith('#');
    return `${'   '.repeat(depth)}${numbered ? '1.' : '-'} ${inline(list[2]!)}`;
  }
  const header = /^\s*\|\|(.*)\|\|\s*$/.exec(line);
  if (header) {
    const cells = header[1]!.split('||').map((c) => inline(c.trim()));
    return `| ${cells.join(' | ')} |\n|${cells.map(() => ' --- ').join('|')}|`;
  }
  const row = /^\s*\|(.*)\|\s*$/.exec(line);
  if (row)
    return `| ${row[1]!
      .split('|')
      .map((c) => inline(c.trim()))
      .join(' | ')} |`;
  if (/^----\s*$/.test(line)) return '---';
  return inline(line);
}

function inline(text: string): string {
  return (
    text
      // {{monospace}}
      .replace(/\{\{([^}]+)\}\}/g, '`$1`')
      // [text|url] and [url]
      .replace(/\[([^\]|]+)\|((?:https?|mailto):[^\]\s]+)\]/g, '[$1]($2)')
      .replace(/\[((?:https?|mailto):[^\]\s|]+)\]/g, '<$1>')
      // *bold*, _italic_, -strike-: only around words, so file_names and a - b stay as they are
      .replace(/(^|[\s(])\*(\S(?:[^*]*\S)?)\*(?=$|[\s).,:;!?])/g, '$1**$2**')
      .replace(/(^|[\s(])_(\S(?:[^_]*\S)?)_(?=$|[\s).,:;!?])/g, '$1*$2*')
      .replace(/(^|[\s(])-(\S(?:[^-]*\S)?)-(?=$|[\s).,:;!?])/g, '$1~~$2~~')
  );
}
