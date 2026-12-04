import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import wasm from 'vite-plugin-wasm';

function offlineShell(): Plugin {
  let output: string;
  return {
    name: 'pax-offline-shell',
    apply: 'build',
    configResolved(config) {
      output = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { type: 'module', src: './offline-register.js' }, injectTo: 'body' }];
    },
    writeBundle() {
      writeFileSync(resolve(output, 'offline-register.js'), readFileSync(resolve(import.meta.dirname, 'src/offline-register.js')));
      const assets = readdirSync(resolve(output, 'assets'))
        .filter((name) => /\.(js|css|wasm|woff2?)$/.test(name))
        .map((name) => `assets/${name}`);
      const icons = readdirSync(resolve(output, 'icons'))
        .filter((name) => name.endsWith('.svg'))
        .map((name) => `icons/${name}`);
      const paths = [
        'index.html', 'offline-register.js', 'icons/catalogue.json',
        'starter-bundles/en.json', 'starter-bundles/nl.json',
        ...assets, ...icons,
      ].sort();
      const template = readFileSync(resolve(import.meta.dirname, 'src/offline-worker.js'), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const path of paths) hash.update(path).update(readFileSync(resolve(output, path)));
      const script = template
        .replace('__PAX_CACHE_VERSION__', JSON.stringify(hash.digest('hex')))
        .replace('__PAX_PRECACHE__', JSON.stringify(paths));
      writeFileSync(resolve(output, 'service-worker.js'), script);
    },
  };
}

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/crime_scripts/' : '/',
  plugins: [wasm(), offlineShell()],
  server: {
    port: 3498,
  },
  build: {
    // Preserve the browser floor used before Vite 8 raised its default target.
    target: ['chrome107', 'edge107', 'firefox104', 'safari16'],
    outDir: '../../docs',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    sourcemap: true,
  },
}));
