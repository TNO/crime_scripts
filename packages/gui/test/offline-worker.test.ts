import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const worker = (options: { failInstall?: boolean; keys?: string[] } = {}) => {
  const listeners: Record<string, (event: unknown) => void> = {};
  const added: Request[] = [];
  const deleted: string[] = [];
  const cache = {
    match: async (url: string) => url === 'https://example.test/crime_scripts/index.html' ? 'shell' : undefined,
    addAll: async (requests: Request[]) => {
      if (options.failInstall) throw new Error('precache failed');
      added.push(...requests);
    },
  };
  const source = readFileSync('src/offline-worker.js', 'utf8')
    .replace('__PAX_CACHE_VERSION__', JSON.stringify('test'))
    .replace('__PAX_PRECACHE__', JSON.stringify(['index.html', 'assets/app.js']));
  runInNewContext(source, {
    URL,
    Request,
    self: {
      registration: { scope: 'https://example.test/crime_scripts/' },
      addEventListener: (type: string, handler: (event: unknown) => void) => { listeners[type] = handler; },
    },
    caches: {
      open: async () => cache,
      keys: async () => options.keys ?? [],
      delete: async (key: string) => { deleted.push(key); return true; },
    },
    fetch: async () => 'network',
  });
  return { listeners, added, deleted };
};

const request = (url: string, options: { method?: string; mode?: string; headers?: Headers } = {}) => ({
  method: options.method ?? 'GET',
  mode: options.mode ?? 'cors',
  url,
  headers: options.headers ?? new Headers(),
});

test('the offline worker serves only the precached standalone shell', async () => {
  const { listeners } = worker();
  let response: Promise<unknown> | undefined;
  listeners.fetch({
    request: request('https://example.test/crime_scripts/', { mode: 'navigate' }),
    respondWith: (value: Promise<unknown>) => { response = value; },
  });
  assert.ok(response);
  assert.equal(await response, 'shell');
});

test('the worker leaves user data, APIs, authenticated and third-party requests alone', () => {
  const { listeners } = worker();
  const requests = [
    request('https://example.test/crime_scripts/api/scripts'),
    request('https://example.test/crime_scripts/user-model.json'),
    request('https://other.test/crime_scripts/assets/app.js'),
    request('https://example.test/crime_scripts/?secret=private', { mode: 'navigate' }),
    request('https://example.test/crime_scripts/assets/app.js', { method: 'POST' }),
    request('https://example.test/crime_scripts/assets/app.js', { headers: new Headers({ authorization: 'Bearer private' }) }),
    request('https://example.test/crime_scripts/assets/app.js', { headers: new Headers({ range: 'bytes=0-10' }) }),
  ];
  for (const candidate of requests) {
    let intercepted = false;
    listeners.fetch({ request: candidate, respondWith: () => { intercepted = true; } });
    assert.equal(intercepted, false, candidate.url);
  }
});

test('installation precaches only fixed anonymous resources and propagates failures', async () => {
  const { listeners, added } = worker();
  let installation: Promise<unknown> | undefined;
  listeners.install({ waitUntil: (value: Promise<unknown>) => { installation = value; } });
  assert.ok(installation);
  await installation;
  assert.deepEqual(added.map((item) => item.url), [
    'https://example.test/crime_scripts/index.html',
    'https://example.test/crime_scripts/assets/app.js',
  ]);
  assert.ok(added.every((item) => item.credentials === 'omit' && item.redirect === 'error'));

  const failing = worker({ failInstall: true });
  let failed: Promise<unknown> | undefined;
  failing.listeners.install({ waitUntil: (value: Promise<unknown>) => { failed = value; } });
  assert.ok(failed);
  await assert.rejects(failed, /precache failed/);
});

test('activation removes only obsolete caches for this scope', async () => {
  const prefix = 'pax-standalone-shell-v1-%2Fcrime_scripts%2F-';
  const { listeners, deleted } = worker({ keys: [
    `${prefix}old`, `${prefix}test`,
    'pax-standalone-shell-v1-%2Fother%2F-old', 'another-app',
  ] });
  let activation: Promise<unknown> | undefined;
  listeners.activate({ waitUntil: (value: Promise<unknown>) => { activation = value; } });
  assert.ok(activation);
  await activation;
  assert.deepEqual(deleted, [`${prefix}old`]);
});
