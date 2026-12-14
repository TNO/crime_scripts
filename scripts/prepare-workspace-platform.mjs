import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = join(root, 'artifacts/workspace-platform');
const source = join(artifacts, 'source');
const repository = join(artifacts, 'repository.git');
const pin = 'f19e4c50344ff5c5b9e94f8a95b65b0e5e320e1c';
const url = 'https://github.com/TNO/workspace-platform.git';
const packageNames = ['local', 'contracts', 'oidc-client'];
const outputs = packageNames.flatMap((name) =>
  ['src/index.js', 'src/index.d.ts', 'package.json'].map((file) => join(artifacts, 'packages', name, file))
);
const metadata = join(artifacts, 'source.json');
if (existsSync(metadata) && JSON.parse(readFileSync(metadata, 'utf8')).commit === pin && outputs.every(existsSync)) {
  process.exit(0);
}

mkdirSync(artifacts, { recursive: true });
if (!existsSync(repository)) execFileSync('git', ['init', '--bare', repository], { stdio: 'inherit' });
execFileSync('git', ['--git-dir', repository, 'fetch', '--depth=1', url, pin], { stdio: 'inherit' });
const actual = execFileSync('git', ['--git-dir', repository, 'rev-parse', 'FETCH_HEAD'], { encoding: 'utf8' }).trim();
if (actual !== pin) throw new Error('Workspace platform source does not match the pinned commit.');
for (const name of packageNames) {
  const file = `packages/${name}/src/index.ts`;
  const destination = join(source, file);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, execFileSync('git', ['--git-dir', repository, 'show', `${pin}:${file}`]));
}
const config = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    skipLibCheck: true,
    declaration: true,
    rootDir: './source/packages',
    outDir: './packages',
    paths: { '@workspace-platform/contracts': ['./source/packages/contracts/src/index.ts'] },
  },
  include: ['./source/packages/*/src/index.ts'],
};
const configPath = join(artifacts, 'tsconfig.json');
writeFileSync(configPath, JSON.stringify(config, null, 2));
execFileSync(process.execPath, [join(root, 'packages/gui/node_modules/typescript/bin/tsc'), '--project', configPath], {
  cwd: root,
  stdio: 'inherit',
});
for (const name of packageNames) {
  const manifest = {
    name: `@workspace-platform/${name}`,
    version: '0.1.0',
    private: true,
    type: 'module',
    exports: { '.': { types: './src/index.d.ts', import: './src/index.js' } },
    ...(name === 'local' ? { dependencies: { '@workspace-platform/contracts': 'file:../contracts' } } : {}),
  };
  writeFileSync(join(artifacts, 'packages', name, 'package.json'), JSON.stringify(manifest, null, 2));
}
writeFileSync(metadata, JSON.stringify({
  repository: url,
  commit: pin,
  packages: {
    '@workspace-platform/contracts': 'packages/contracts',
    '@workspace-platform/local': 'packages/local',
    '@workspace-platform/oidc-client': 'packages/oidc-client',
  },
}, null, 2));
