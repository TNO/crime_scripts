import assert from 'node:assert/strict';
import test from 'node:test';
import { createManagedCatalogueRevision } from '@crime-script/core/managed-catalogue';
import type { CrimeScript } from '@crime-script/core/data-model';
import {
  CatalogueHttpError,
  beginManagedCatalogueLogin,
  clearManagedCatalogueConnection,
  completeManagedCatalogueLogin,
  configureManagedCatalogue,
  getManagedCatalogueConnection,
  listManagedWorkspaceDocuments,
  listManagedWorkspaces,
  publishManagedCatalogue,
  readManagedWorkspaceDocument,
  readManagedCatalogue,
  saveManagedWorkspaceDocument,
  validatePlatformBaseUrl,
} from '../src/services/managed-catalogue-session.ts';

const config = {
  configured: true,
  issuer: 'https://identity.example.test/',
  clientId: 'pax-client',
  audience: 'workspace-api',
};
const emptyTaxonomy = {
  cast: [],
  attributes: [],
  criminalThemes: [],
  products: [],
  transports: [],
  locations: [],
  geoLocations: [],
  partners: [],
};
const managedScript: CrimeScript = {
  id: 'managed-script',
  label: 'Managed script',
  scriptFamilyId: 'family-a',
  classification: 'public',
  owner: 'owner-a',
  updated: 1,
  reviewer: [],
  status: 1 as CrimeScript['status'],
  literature: [],
  stages: [],
  productIds: [],
  criminalThemeIds: [],
  language: 'en',
  aiGenerated: false,
};

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('managed catalogue session keeps the access token in memory and surfaces CAS conflicts once', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new MemoryStorage();
  const localStorage = new MemoryStorage();
  let href = 'https://pax.example/crime_scripts/#!/taxonomy';
  let authorizationUrl = '';
  let putCount = 0;
  let denyWorkspaceAccess = false;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/api/v1/config')) return Response.json(config);
    if (url.endsWith('/oauth/token')) {
      return Response.json({ access_token: 'in-memory-access-token', token_type: 'Bearer', expires_in: 3600 });
    }
    if (url.endsWith('/api/v1/instance/catalogue') && init?.method === 'GET') {
      return Response.json({
        catalogueVersion: 'catalogue-v1',
        content: { schemaVersion: 1, taxonomy: emptyTaxonomy },
        createdAt: '2026-12-05T10:00:00.000Z',
      }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.endsWith('/api/v1/instance/catalogue') && init?.method === 'PUT') {
      putCount++;
      return Response.json({ error: { code: 'conflict' } }, {
        status: 409,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    if (url.endsWith('/api/v1/me')) {
      if (!denyWorkspaceAccess) return Response.json({
        workspaces: [{ id: 'workspace-a', name: 'A', description: '', role: 'owner' }],
      }, { headers: { 'Cache-Control': 'no-store' } });
      return Response.json({ error: { code: 'forbidden' } }, {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    if (url.endsWith('/workspaces/workspace-a/documents')) {
      return Response.json([], { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.endsWith('/workspaces/workspace-a/sync')) {
      return Response.json({ documents: [], cursor: 'opaque' }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.endsWith('/workspaces/workspace-a/received')) {
      return Response.json([], { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.includes('/workspaces/workspace-a/documents/managed-script?visibility=draft')) {
      return Response.json({
        id: 'managed-script',
        workspaceId: 'workspace-a',
        revision: 1,
        content: { schemaVersion: 1, catalogueVersion: 'catalogue-v1', script: { id: 'managed-script' } },
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:00:00.000Z',
      }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.endsWith('/workspaces/workspace-a/documents/managed-script') && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as { content: unknown };
      return Response.json({
        id: 'managed-script',
        workspaceId: 'workspace-a',
        revision: 2,
        content: body.content,
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:01:00.000Z',
      }, { headers: { 'Cache-Control': 'no-store' } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fakeFetch });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      get location() {
        const url = new URL(href);
        return {
          href,
          origin: url.origin,
          pathname: url.pathname,
          hash: url.hash,
          assign: (value: string) => { authorizationUrl = value; },
        };
      },
      history: {
        state: null,
        replaceState: (_state: unknown, _title: string, value: string) => { href = `https://pax.example${value}`; },
      },
    },
  });
  t.after(() => {
    clearManagedCatalogueConnection();
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: originalFetch });
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
    if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  assert.throws(
    () => validatePlatformBaseUrl('https://other.example/', 'https://pax.example'),
    /same origin/,
  );
  await configureManagedCatalogue('https://pax.example/platform/', fakeFetch);
  await beginManagedCatalogueLogin();
  assert.match(authorizationUrl, /^https:\/\/identity\.example\.test\/authorize\?/);
  const state = new URL(authorizationUrl).searchParams.get('state');
  assert.ok(state);
  href = `https://pax.example/crime_scripts/?code=one-time-code&state=${encodeURIComponent(state)}`;

  assert.equal(await completeManagedCatalogueLogin(), undefined);
  assert.equal(href, 'https://pax.example/crime_scripts/#!/taxonomy');
  assert.equal(storage.values.has('oidc:state'), false);
  assert.equal([...storage.values.values()].includes('in-memory-access-token'), false);

  const read = await readManagedCatalogue();
  assert.equal(read.catalogue.catalogueVersion, 'catalogue-v1');
  const catalogueRequest = requests.find(({ url }) => url.endsWith('/api/v1/instance/catalogue') && !url.includes('?'));
  assert.ok(catalogueRequest);
  assert.equal(new Headers(catalogueRequest.init?.headers).get('authorization'), 'Bearer in-memory-access-token');
  assert.equal(catalogueRequest.init?.cache, 'no-store');
  assert.equal(catalogueRequest.init?.credentials, 'omit');
  assert.equal(catalogueRequest.init?.redirect, 'error');

  const next = createManagedCatalogueRevision('catalogue-v2', emptyTaxonomy);
  await assert.rejects(
    publishManagedCatalogue(next, 'catalogue-v1'),
    (error: unknown) => error instanceof CatalogueHttpError && error.status === 409,
  );
  assert.equal(putCount, 1);
  assert.deepEqual(await listManagedWorkspaces(), [
    { id: 'workspace-a', name: 'A', description: '', role: 'owner' },
  ]);
  assert.deepEqual(await listManagedWorkspaceDocuments('workspace-a'), []);
  const managedDocument = await readManagedWorkspaceDocument('workspace-a', 'managed-script', 'draft');
  assert.equal(managedDocument.revision, 1);
  const savedDocument = await saveManagedWorkspaceDocument('workspace-a', 'managed-script', 1, {
    schemaVersion: 1,
    catalogueVersion: 'catalogue-v1',
    script: managedScript,
  });
  assert.equal(savedDocument.revision, 2);
  assert.equal(localStorage.values.size, 0);
  denyWorkspaceAccess = true;
  await assert.rejects(listManagedWorkspaces(), /HTTP 403/u);
  assert.equal(getManagedCatalogueConnection(), undefined);
  assert.equal([...storage.values.values()].includes('in-memory-access-token'), false);
  assert.equal(localStorage.values.size, 0);
});
