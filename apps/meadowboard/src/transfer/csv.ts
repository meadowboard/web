/**
 * A small RFC 4180 CSV reader: quoted fields may hold commas, quotes ("") and line breaks.
 * A leading byte order mark is dropped, and both CRLF and LF end a record.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/**
 * The records of a CSV with a header row. A header that repeats (Jira repeats `Labels`,
 * `Comment`, `Sprint` and others once per value) keeps every non-empty value in order.
 */
export interface CsvTable {
  headers: string[];
  records: { get(name: string): string; all(name: string): string[] }[];
}

export function readTable(text: string): CsvTable {
  const [headers = [], ...rows] = parseCsv(text);
  const names = headers.map((h) => h.trim());
  const records = rows.map((cells) => ({
    get(name: string) {
      const index = names.indexOf(name);
      return index < 0 ? '' : (cells[index] ?? '').trim();
    },
    all(name: string) {
      const values: string[] = [];
      names.forEach((h, index) => {
        const value = (cells[index] ?? '').trim();
        if (h === name && value !== '') values.push(value);
      });
      return values;
    },
  }));
  return { headers: names, records };
}

/**
 * Writes rows as CSV (RFC 4180, CRLF line ends) with a byte order mark, so spreadsheet apps
 * read it as UTF-8. A cell that starts like a formula (`=`, `+`, `-`, `@`, tab or carriage
 * return) gets a leading apostrophe, so opening the file never runs anything someone typed
 * into an item.
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
