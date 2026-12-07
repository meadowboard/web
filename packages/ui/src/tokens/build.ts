/**
 * Generates `tokens.css` from the platform-neutral token files in `packages/ui/tokens/`
 * (W3C Design Tokens format 2025.10, with a resolver document). Run `pnpm -C packages/ui tokens`
 * after changing a token file; `tokens.test.ts` fails when `tokens.css` is out of date.
 *
 * This module only turns parsed documents into CSS text, so the same code runs in the build
 * script and in tests. Each modifier context becomes one or more CSS blocks: the system media
 * query that picks it when the person chose nothing, and the `data-*` attribute on <html> that
 * a preference sets.
 */

/** A token or group as it appears in a `.tokens.json` file. */
export interface TokenNode {
  $type?: string;
  $value?: unknown;
  $description?: string;
  $extensions?: Record<string, unknown>;
  [name: string]: unknown;
}

interface Source {
  $ref: string;
}

/** The parts of a resolver document (Design Tokens Resolver Module 2025.10) this build reads. */
export interface Resolver {
  sets: Record<string, { sources: Source[] }>;
  modifiers: Record<string, { contexts: Record<string, Source[]>; default?: string }>;
}

interface Color {
  colorSpace: string;
  components: number[];
  alpha?: number;
  hex?: string;
}

interface Dimension {
  value: number;
  unit: string;
}

interface Shadow {
  color: Color | string;
  offsetX: Dimension | string;
  offsetY: Dimension | string;
  blur: Dimension | string;
  spread: Dimension | string;
  inset?: boolean;
}

/** The extension that writes a group as one CSS shorthand of its tokens, in the given order. */
const CSS_EXTENSION = 'com.meadowboard.css';

const PREFIX = '--mb-';

function variable(path: string[]): string {
  return PREFIX + path.filter((segment) => segment !== '$root').join('-');
}

function isAlias(value: unknown): value is string {
  return typeof value === 'string' && /^\{[^{}]+\}$/.test(value);
}

function alias(value: string): string {
  return `var(${variable(value.slice(1, -1).split('.'))})`;
}

function channel(component: number): number {
  return Math.round(Math.min(Math.max(component, 0), 1) * 255);
}

function color(value: Color | string): string {
  if (isAlias(value)) return alias(value);
  if (value.colorSpace !== 'srgb') {
    throw new Error(`tokens: colour space ${value.colorSpace} is not supported`);
  }
  const hex =
    value.hex ??
    `#${value.components.map((c) => channel(c).toString(16).padStart(2, '0')).join('')}`;
  if (value.alpha === undefined || value.alpha === 1) return hex.toLowerCase();
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r} ${g} ${b} / ${value.alpha})`;
}

// A zero length is written without its unit, as CSS allows; a zero duration keeps it, because
// CSS needs the unit there (`0ms`).
function dimension(value: Dimension | string): string {
  if (isAlias(value)) return alias(value);
  return value.value === 0 ? '0' : `${value.value}${value.unit}`;
}

function duration(value: Dimension | string): string {
  if (isAlias(value)) return alias(value);
  return `${value.value}${value.unit}`;
}

function fontFamily(value: string | string[]): string {
  const names = Array.isArray(value) ? value : [value];
  return names.map((name) => (/\s/.test(name) ? `'${name}'` : name)).join(', ');
}

function shadow(value: Shadow | (Shadow | string)[]): string {
  const layers = Array.isArray(value) ? value : [value];
  if (layers.length === 0) return 'none';
  return layers
    .map((layer) => {
      if (isAlias(layer)) return alias(layer);
      const parts = [layer.offsetX, layer.offsetY, layer.blur, layer.spread].map(dimension);
      return `${layer.inset ? 'inset ' : ''}${parts.join(' ')} ${color(layer.color)}`;
    })
    .join(', ');
}

/** The CSS value of a token of the given type. */
export function cssValue(type: string | undefined, value: unknown, name: string): string {
  if (isAlias(value)) return alias(value);
  switch (type) {
    case 'color':
      return color(value as Color);
    case 'dimension':
      return dimension(value as Dimension);
    case 'duration':
      return duration(value as Dimension);
    case 'number':
      return String(value);
    case 'fontFamily':
      return fontFamily(value as string | string[]);
    case 'cubicBezier':
      return `cubic-bezier(${(value as number[]).join(', ')})`;
    case 'shadow':
      return shadow(value as Shadow | Shadow[]);
    default:
      throw new Error(`tokens: ${name} has no supported $type (${type ?? 'none'})`);
  }
}

/** A custom property, or only a comment when `name` is empty (a group's description). */
interface Declaration {
  name: string;
  value: string;
  description?: string;
}

function shorthandOf(group: TokenNode): string[] | undefined {
  const ext = group.$extensions?.[CSS_EXTENSION] as { shorthand?: string[] } | undefined;
  return ext?.shorthand;
}

function children(group: TokenNode): [string, TokenNode][] {
  return Object.entries(group).filter(
    (entry): entry is [string, TokenNode] => !entry[0].startsWith('$') || entry[0] === '$root',
  );
}

/** The custom properties a token document declares, in document order. */
export function declarations(doc: TokenNode): Declaration[] {
  const out: Declaration[] = [];
  const walk = (node: TokenNode, path: string[], type: string | undefined) => {
    const nodeType = node.$type ?? type;
    if ('$value' in node) {
      out.push({
        name: variable(path),
        value: cssValue(nodeType, node.$value, path.join('.')),
        description: node.$description,
      });
      return;
    }
    const shorthand = shorthandOf(node);
    if (shorthand) {
      const parts = shorthand.map((key) => {
        const child = node[key] as TokenNode | undefined;
        if (!child || !('$value' in child)) {
          throw new Error(`tokens: ${path.join('.')} has no token ${key}`);
        }
        return cssValue(child.$type ?? nodeType, child.$value, [...path, key].join('.'));
      });
      out.push({ name: variable(path), value: parts.join(' '), description: node.$description });
      return;
    }
    if (node.$description && path.length > 0) {
      out.push({ name: '', value: '', description: node.$description });
    }
    for (const [key, child] of children(node)) walk(child, [...path, key], nodeType);
  };
  walk(doc, [], undefined);
  return out;
}

function body(decls: Declaration[], indent: string, colorScheme?: string): string {
  const lines: string[] = [];
  if (colorScheme) lines.push(`${indent}color-scheme: ${colorScheme};`);
  for (const d of decls) {
    if (d.description) lines.push(`${indent}/* ${d.description} */`);
    if (d.name) lines.push(`${indent}${d.name}: ${d.value};`);
  }
  return lines.join('\n');
}

function rule(selector: string, decls: Declaration[], colorScheme?: string): string {
  return `${selector} {\n${body(decls, '  ', colorScheme)}\n}`;
}

function media(query: string, selector: string, decls: Declaration[], colorScheme?: string) {
  return `@media ${query} {\n  ${selector} {\n${body(decls, '    ', colorScheme)}\n  }\n}`;
}

const HEADER = `/*
 * Meadowboard design tokens.
 *
 * GENERATED from packages/ui/tokens/ (W3C Design Tokens format, resolved by
 * meadowboard.resolver.json) by \`pnpm -C packages/ui tokens\`. Do not edit this file: change
 * the token files and run that command. Native clients read the same token files.
 *
 * Components use these custom properties only, never raw colours. Themes:
 *   - light and dark follow \`prefers-color-scheme\`;
 *   - high contrast follows \`prefers-contrast: more\` (text at 7:1 or more);
 *   - \`data-theme\` on <html> overrides the media queries (light, dark, high-contrast-light,
 *     high-contrast-dark).
 * Forced colours (Windows High Contrast) are handled in components with system colours.
 *
 * Surfaces stack from \`ground\` (the sidebar and the page behind panels) to \`bg\` (the main
 * canvas) to \`raised\` (cards, fields) to \`overlay\` (menus, dialogs); \`sunken\` is for wells such
 * as board columns. \`hover\`, \`pressed\` and \`selected\` are state fills. \`hairline\` separates
 * areas that are already told apart some other way; anything a person has to find, such as a
 * field's edge, uses \`border\` (3:1).
 *
 * \`highlight\` (lime) marks the one main action on a screen. \`person\`, \`agent\` and \`app\` tell the
 * three kinds of actor apart, always together with shape and words. There is deliberately no
 * amber warning colour: marigold belongs to agents, and only things that are wrong use \`danger\`.
 * Label swatches are tuned per theme and always sit next to the label's name.
 */`;

const TYPE_COMMENT = `/*
 * Type: Geist for interface and body text, Bricolage Grotesque for the titles of top-level pages,
 * empty states and large numbers only, Geist Mono for references such as APP-12, keyboard hints
 * and counts. The app loads the font files; the fallbacks keep the same roles.
 *
 * Density: compact is the default, for dense lists and boards with a mouse and keyboard.
 * Comfortable has larger text, 44px controls and 48px rows; it is the default on touch screens
 * (\`pointer: coarse\`), and \`data-density\` on <html> overrides both. Density changes type and
 * component sizes only: the spacing scale and radii stay the same, so the layout keeps its
 * shape. Every control is at least 24px (WCAG 2.5.8).
 */`;

/**
 * Builds tokens.css. `files` maps each path the resolver refers to (relative to the resolver)
 * to its parsed document.
 */
export function buildCss(resolver: Resolver, files: Record<string, TokenNode>): string {
  const load = (sources: Source[]): Declaration[] =>
    sources.flatMap((source) => {
      const doc = files[source.$ref];
      if (!doc) throw new Error(`tokens: ${source.$ref} is missing`);
      return declarations(doc);
    });
  const context = (modifier: string, name: string): Declaration[] => {
    const sources = resolver.modifiers[modifier]?.contexts[name];
    if (!sources) throw new Error(`tokens: the resolver has no ${modifier} context ${name}`);
    return load(sources);
  };
  const base = load(resolver.sets['base']?.sources ?? []);
  const light = context('theme', 'light');
  const dark = context('theme', 'dark');
  const hcLight = context('theme', 'high-contrast-light');
  const hcDark = context('theme', 'high-contrast-dark');
  const comfortable = context('density', 'comfortable');
  const reduced = context('motion', 'reduced');
  const off = context('motion', 'off');
  const auto = ':root:not([data-theme])';

  return `${[
    HEADER,
    rule(":root,\n:root[data-theme='light']", light, 'light'),
    media('(prefers-color-scheme: dark)', auto, dark, 'dark'),
    rule(":root[data-theme='dark']", dark, 'dark'),
    media('(prefers-contrast: more)', auto, hcLight),
    media('(prefers-contrast: more) and (prefers-color-scheme: dark)', auto, hcDark),
    rule(":root[data-theme='high-contrast-light']", hcLight, 'light'),
    rule(":root[data-theme='high-contrast-dark']", hcDark, 'dark'),
    `${TYPE_COMMENT}\n${rule(':root', base)}`,
    `/* Comfortable density. */\n${media('(pointer: coarse)', ':root:not([data-density])', comfortable)}`,
    rule(":root[data-density='comfortable']", comfortable),
    `/* Reduced motion: no movement; fades only, kept short. */\n${media('(prefers-reduced-motion: reduce)', ':root', reduced)}`,
    `/* The Motion preference: "reduced" matches the system setting above; "off" removes motion. */\n${rule(":root[data-motion='reduced']", reduced)}`,
    rule(":root[data-motion='off']", off),
  ].join('\n\n')}\n`;
}
