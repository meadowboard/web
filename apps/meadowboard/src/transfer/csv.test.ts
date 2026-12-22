import { describe, expect, it } from 'vite-plus/test';
import { parseCsv, readTable, toCsv } from './csv.ts';

describe('parseCsv', () => {
  it.each([
    [
      'plain fields',
      'a,b\n1,2',
      [
        ['a', 'b'],
        ['1', '2'],
      ],
    ],
    [
      'CRLF and a final line break',
      'a,b\r\n1,2\r\n',
      [
        ['a', 'b'],
        ['1', '2'],
      ],
    ],
    ['quoted commas, quotes and line breaks', 'a\n"x, ""y""\nz"', [['a'], ['x, "y"\nz']]],
    [
      'empty fields',
      'a,,c\n,,',
      [
        ['a', '', 'c'],
        ['', '', ''],
      ],
    ],
    ['a byte order mark', '\uFEFFa,b', [['a', 'b']]],
    ['blank lines', 'a\n\nb\n', [['a'], ['b']]],
  ])('reads %s', (_name, text, rows) => {
    expect(parseCsv(text)).toEqual(rows);
  });
});

describe('readTable', () => {
  it('reads fields by header and keeps every value of a repeated header', () => {
    const table = readTable('Key, Labels,Labels,Labels\nA-1, x ,,y');
    expect(table.headers).toEqual(['Key', 'Labels', 'Labels', 'Labels']);
    const [record] = table.records;
    expect(record!.get('Key')).toBe('A-1');
    expect(record!.get('Missing')).toBe('');
    expect(record!.all('Labels')).toEqual(['x', 'y']);
  });
});

describe('toCsv', () => {
  it('quotes what needs it and starts with a byte order mark', () => {
    expect(
      toCsv([
        ['a', 'b, c'],
        ['say "hi"', 'two\nlines'],
      ]),
    ).toBe('\uFEFFa,"b, c"\r\n"say ""hi""","two\nlines"\r\n');
  });

  it('defuses cells that look like formulas', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', 'plain']])).toBe(
      '\uFEFF"\'=HYPERLINK(""x"")",\'+1,\'-2,\'@SUM(A1),plain\r\n',
    );
  });

  it('reads back what it writes', () => {
    const rows = [
      ['id', 'title'],
      ['A-1', 'Comma, "quote"\nand line'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});
