import { build } from 'esbuild';
import { readdir } from 'node:fs/promises';
const sources = await readdir('src/native');
await build({
  entryPoints: sources
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
    .map((name) => 'src/native/' + name),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outdir: 'dist/native',
});
