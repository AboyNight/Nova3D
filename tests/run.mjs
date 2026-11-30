import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '.entry.cjs');

await build({
  entryPoints: [join(here, 'entry.mjs')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: ['node20'],
  logLevel: 'error',
  external: ['electron'],
});

const r = spawnSync(process.execPath, [out], { stdio: 'inherit' });
process.exit(r.status ?? 1);
