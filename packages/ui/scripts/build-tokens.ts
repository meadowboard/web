// Writes src/tokens/tokens.css from the token files in tokens/. Run with `pnpm tokens`.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCss, type Resolver, type TokenNode } from '../src/tokens/build.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = join(root, 'tokens');
const read = (path: string): unknown => JSON.parse(readFileSync(join(tokens, path), 'utf8'));

const resolver = read('meadowboard.resolver.json') as Resolver;
const refs = [
  ...Object.values(resolver.sets).flatMap((set) => set.sources),
  ...Object.values(resolver.modifiers).flatMap((m) => Object.values(m.contexts).flat()),
].map((source) => source.$ref);
const files = Object.fromEntries(refs.map((ref) => [ref, read(ref) as TokenNode]));

writeFileSync(join(root, 'src/tokens/tokens.css'), buildCss(resolver, files));
