/**
 * Meadowboard's own icon set, drawn for this product on a 16 × 16 grid with a 1.5px stroke,
 * round caps and joins, and 1.5px corners to match the blade logo. Outline only: the filled
 * families (status glyphs, the urgent badge, actor shapes) live in their own components, which
 * is what makes them stand out among these.
 *
 * Each icon is a list of strokes. `dashed` draws a stroke dashed (used only for "not yet", as in
 * review), and `dot` draws a filled dot instead of a stroke.
 */
export interface IconStroke {
  d: string;
  dashed?: boolean;
  dot?: boolean;
}

const DOT = (x: number, y: number): IconStroke => ({
  d: `M${x - 1.1} ${y}a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0`,
  dot: true,
});

const BARS = 'M2.5 4h6M5.5 8h8M3.5 12h5';

export const ICONS = {
  inbox: [
    { d: 'M2.5 9.5 4 3.5h8l1.5 6v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
    { d: 'M2.5 9.5h3l1 1.5h3l1-1.5h3' },
  ],
  'my-work': [
    { d: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
    { d: 'M1.5 13.5c.5-2.5 2.3-4 4.5-4 1.6 0 2.9.7 3.7 1.8' },
    { d: 'm10.5 12 1.5 1.5 3-3' },
  ],
  review: [{ d: 'M2.5 2.5h11v11h-11Z', dashed: true }, { d: 'm5.5 8 2 2 3-3.5' }],
  star: [{ d: 'm8 2 1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2l-3.6 1.9.7-4-2.9-2.8 4-.6Z' }],
  team: [
    { d: 'M5.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z' },
    { d: 'M1.5 13c.4-2.3 2-3.5 4-3.5s3.6 1.2 4 3.5' },
    { d: 'M11 7a2 2 0 1 0 0-4' },
    { d: 'M12 9.6c1.4.4 2.3 1.6 2.5 3.4' },
  ],
  project: [
    { d: 'M2.5 4.5a1 1 0 0 1 1-1h3L8 5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
  ],
  roadmap: [{ d: BARS }],
  initiative: [
    { d: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z' },
    { d: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z' },
    DOT(8, 8),
  ],
  views: [{ d: 'M8 2 14 5 8 8 2 5Z' }, { d: 'm2 8.5 6 3 6-3' }, { d: 'm2 11.5 6 3 6-3' }],
  people: [
    { d: 'M5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z' },
    { d: 'M1.5 13c.4-2.3 1.8-3.5 3.5-3.5' },
    { d: 'M9.5 8.5h4a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z' },
  ],
  apps: [{ d: 'M8 1.5 13.5 4.6v6.8L8 14.5l-5.5-3.1V4.6Z' }],
  settings: [
    { d: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z' },
    {
      d: 'M6.9 2h2.2l.4 1.7 1.2.5 1.5-.9 1.5 1.5-.9 1.5.5 1.2 1.7.4v2.2l-1.7.4-.5 1.2.9 1.5-1.5 1.5-1.5-.9-1.2.5-.4 1.7H6.9l-.4-1.7-1.2-.5-1.5.9-1.5-1.5.9-1.5-.5-1.2L1 9.1V6.9l1.7-.4.5-1.2-.9-1.5 1.5-1.5 1.5.9 1.2-.5Z',
    },
  ],
  search: [{ d: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z' }, { d: 'm14 14-3.5-3.5' }],
  plus: [{ d: 'M8 3v10M3 8h10' }],
  filter: [{ d: 'M2.5 3.5h11M4.5 8h7M6.5 12.5h3' }],
  group: [{ d: 'M2.5 2.5h4v4h-4ZM2.5 9.5h4v4h-4Z' }, { d: 'M9.5 4.5h4M9.5 11.5h4' }],
  display: [{ d: 'M2.5 4.5h7M12.5 4.5h1M2.5 11.5h1M6.5 11.5h7M11 3v3M5 10v3' }],
  sort: [{ d: 'M5 2.5v11M2.5 11 5 13.5 7.5 11M11 13.5v-11M8.5 5 11 2.5 13.5 5' }],
  'layout-list': [{ d: 'M2.5 4h11M2.5 8h11M2.5 12h11' }],
  'layout-board': [
    { d: 'M2.5 3.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1Z' },
    { d: 'M9.5 3.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1Z' },
  ],
  'layout-table': [
    { d: 'M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
    { d: 'M2.5 6h11M6.5 6v7.5' },
  ],
  'layout-timeline': [{ d: BARS }],
  'chevron-down': [{ d: 'm4 6 4 4 4-4' }],
  'chevron-end': [{ d: 'm6 4 4 4-4 4' }],
  'arrow-up': [{ d: 'M8 13V3M4 7l4-4 4 4' }],
  'arrow-down': [{ d: 'M8 3v10M4 9l4 4 4-4' }],
  more: [DOT(3.5, 8), DOT(8, 8), DOT(12.5, 8)],
  close: [{ d: 'm4 4 8 8M12 4l-8 8' }],
  check: [{ d: 'm3 8.5 3 3 7-7' }],
  link: [
    { d: 'M7 9a3 3 0 0 0 4.2 0l2-2A3 3 0 0 0 9 2.8l-.8.8' },
    { d: 'M9 7a3 3 0 0 0-4.2 0l-2 2A3 3 0 0 0 7 13.2l.8-.8' },
  ],
  attachment: [
    { d: 'm13 7.5-5.2 5.2a3 3 0 0 1-4.3-4.3L9 3a2 2 0 0 1 2.8 2.8l-5.4 5.4A1 1 0 0 1 5 9.8l5-5' },
  ],
  comment: [
    {
      d: 'M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7L4 14v-2.5A1.5 1.5 0 0 1 2.5 10Z',
    },
  ],
  calendar: [
    { d: 'M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
    { d: 'M2.5 7h11M5.5 2v3M10.5 2v3' },
  ],
  cycle: [{ d: 'M13 8a5 5 0 1 1-1.5-3.5' }, { d: 'M13 2.5v3h-3' }],
  // Two arrows chasing each other: something that comes back on a schedule.
  repeat: [
    { d: 'M2.5 7.5v-1a2 2 0 0 1 2-2h9M13.5 8.5v1a2 2 0 0 1-2 2h-9' },
    { d: 'm11 2 2.5 2.5L11 7M5 9l-2.5 2.5L5 14' },
  ],
  insights: [{ d: 'M2.5 2.5v11h11' }, { d: 'M5 10.5 8 7l2 2 3.5-4.5' }],
  release: [{ d: 'M3.5 14V2.5' }, { d: 'M3.5 3H12l-2 3 2 3H3.5' }],
  document: [{ d: 'M4 1.5h5.5l3 3v10H4Z' }, { d: 'M9.5 1.5v3h3M6 8h4.5M6 10.5h4.5' }],
  label: [{ d: 'M2.5 2.5h5.3l5.7 5.7-5.3 5.3-5.7-5.7Z' }, DOT(5.5, 5.5)],
  blocked: [{ d: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z' }, { d: 'm3.8 12.2 8.4-8.4' }],
  'sub-item': [{ d: 'M4 2.5v6a2 2 0 0 0 2 2h7' }, { d: 'm10.5 8 2.5 2.5-2.5 2.5' }],
  peek: [
    { d: 'M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
    { d: 'M9.5 2.5v11' },
  ],
  expand: [{ d: 'M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9' }],
  sidebar: [
    { d: 'M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z' },
    { d: 'M6.5 2.5v11' },
  ],
  undo: [{ d: 'M5.5 3.5 2.5 6.5l3 3' }, { d: 'M2.5 6.5h7a3.5 3.5 0 0 1 0 7h-2' }],
  offline: [
    { d: 'M2 6.2a9 9 0 0 1 12 0M4.3 8.6a5.7 5.7 0 0 1 7.4 0' },
    DOT(8, 11.5),
    { d: 'm2.5 2.5 11 11' },
  ],
  // An open ring: a change on this device that the server has not confirmed yet.
  pending: [{ d: 'M8 2.5a5.5 5.5 0 1 1-4.76 2.75' }],
  sync: [
    { d: 'M13 6.5A5 5 0 0 0 3.5 5M3 9.5A5 5 0 0 0 12.5 11' },
    { d: 'M13 2.5v4H9M3 13.5v-4h4' },
  ],
  alert: [{ d: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z' }, { d: 'M8 5v3.5' }, DOT(8, 11)],
  help: [
    { d: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z' },
    { d: 'M6.25 6.5a1.75 1.75 0 1 1 2.6 1.53c-.5.28-.85.62-.85 1.22' },
    DOT(8, 11.25),
  ],
  copy: [
    { d: 'M5.5 6.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1Z' },
    { d: 'M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2' },
  ],
  archive: [{ d: 'M2 3.5h12v3H2Z' }, { d: 'M3 6.5v6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-6M6.5 9h3' }],
  trash: [
    { d: 'M2.5 4.5h11M6 4.5V3a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v1.5' },
    { d: 'm4 4.5.6 8.1a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.1' },
  ],
  external: [
    { d: 'M9.5 2.5h4v4M13.5 2.5l-6 6' },
    { d: 'M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3' },
  ],
  lock: [
    { d: 'M3.5 8a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1Z' },
    { d: 'M5.5 7V5a2.5 2.5 0 0 1 5 0v2' },
  ],
  history: [{ d: 'M2.5 8a5.5 5.5 0 1 0 1.6-3.9' }, { d: 'M2.5 2.5v3h3M8 5v3l2 1.5' }],
  // Start and stop something that runs, such as a timer.
  play: [{ d: 'M5 3v10l8-5Z' }],
  stop: [{ d: 'M4.5 3.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z' }],
  clock: [{ d: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z' }, { d: 'M8 4.5V8l2.5 1.5' }],
} satisfies Record<string, IconStroke[]>;

export type IconName = keyof typeof ICONS;

/** Icons that point in the reading direction, mirrored in right-to-left layouts. */
export const MIRRORED: ReadonlySet<IconName> = new Set([
  'chevron-end',
  'sub-item',
  'peek',
  'sidebar',
  'undo',
  'external',
]);
