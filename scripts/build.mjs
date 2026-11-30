import { build } from 'esbuild';
import { cpSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');

for (const d of [dist, join(dist, 'main'), join(dist, 'preload'), join(dist, 'renderer')]) {
  mkdirSync(d, { recursive: true });
}

const common = {
  bundle: true,
  sourcemap: false,
  logLevel: 'info',
  target: ['chrome126'],
  legalComments: 'none',
};

await build({
  ...common,
  entryPoints: [join(src, 'main', 'main.ts')],
  outfile: join(dist, 'main', 'main.js'),
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
});

await build({
  ...common,
  entryPoints: [join(src, 'preload', 'preload.ts')],
  outfile: join(dist, 'preload', 'preload.js'),
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
});

await build({
  ...common,
  entryPoints: [join(src, 'renderer', 'main.ts')],
  outfile: join(dist, 'renderer', 'bundle.js'),
  platform: 'browser',
  format: 'iife',
  minify: false,
  define: { 'process.env.NODE_ENV': '"production"' },
});

copyFileSync(join(src, 'renderer', 'index.html'), join(dist, 'renderer', 'index.html'));
copyFileSync(join(src, 'renderer', 'styles.css'), join(dist, 'renderer', 'styles.css'));
if (existsSync(join(root, 'assets'))) cpSync(join(root, 'assets'), join(dist, 'assets'), { recursive: true });

console.log('Build NOVA 3D terminé → dist/');
