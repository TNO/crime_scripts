import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createManagedWorkspaceClient,
  ManagedWorkspaceConflictError,
  ManagedWorkspaceHttpError,
} from '../src/managed-workspace-client.ts';
import type { CrimeScript } from '../src/data-model.ts';

const noStoreJson = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const noStoreEmpty = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const document = (id: string, revision: number, content: unknown) => ({
  id,
  workspaceId: 'workspace-a',
  revision,
  content,
  createdAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-05T10:00:00.000Z',
});

const script: CrimeScript = {
  id: 'script/a',
  label: 'Script',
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

test('workspace client lists per-workspace authorized documents and keeps published revision metadata', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = createManagedWorkspaceClient('https://platform.example/', async () => 'memory-token', async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/api/v1/me')) {
      return noStoreJson({ workspaces: [{
        id: 'workspace-a', name: 'A', description: '', role: 'editor',
      }] });
    }
    if (url.endsWith('/workspaces/workspace-a/sync')) {
      return noStoreJson({ documents: [document('script-a', 2, { published: true })], cursor: 'opaque' });
    }
    if (url.endsWith('/workspaces/workspace-a/documents')) {
      return noStoreJson([{
        ...document('script-a', 3, { draft: true }),
        permission: 'edit',
      }, {
        ...document('script-b', 1, { draft: true }),
        permission: 'read',
      }]);
    }
    if (url.endsWith('/workspaces/workspace-a/received')) return noStoreJson([]);
    throw new Error(`Unexpected request: ${url}`);
  }, () => 'mutation-a');

  assert.deepEqual(await client.listWorkspaces(), [{
    id: 'workspace-a', name: 'A', description: '', role: 'editor',
  }]);
  assert.deepEqual(await client.listWorkspaceDocuments('workspace-a'), [
    {
      ...document('script-a', 3, { draft: true }),
      permission: 'edit',
      visibility: 'draft',
      publishedRevision: 2,
    },
    {
      ...document('script-b', 1, { draft: true }),
      permission: 'read',
      visibility: 'draft',
      publishedRevision: null,
    },
  ]);
  assert.equal(requests.length, 4);
  for (const { init } of requests) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer memory-token');
    assert.equal(new Headers(init?.headers).get('cache-control'), 'no-store');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.redirect, 'error');
  }
});

test('document client reads, saves and publishes once, preserving revision conflicts', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  let conflict = false;
  const client = createManagedWorkspaceClient('https://platform.example/', async () => 'token', async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.includes('/documents/script%2Fa?visibility=draft')) {
      return noStoreJson(document('script/a', 4, { schemaVersion: 1 }));
    }
    if (url.endsWith('/documents/script%2Fa') && init?.method === 'PUT') {
      if (conflict) return noStoreJson({ error: { code: 'conflict' } }, 409);
      return noStoreJson(document('script/a', 5, JSON.parse(String(init.body)).content));
    }
    if (url.endsWith('/documents/script%2Fa/publication')) return noStoreJson({ status: 'published' });
    throw new Error(`Unexpected request: ${url}`);
  }, () => 'mutation-once');

  const read = await client.readDocument('workspace-a', 'script/a', 'draft');
  assert.equal(read.revision, 4);
  const saved = await client.saveDocument('workspace-a', 'script/a', 4, {
    schemaVersion: 1,
    catalogueVersion: 'catalogue-v1',
    script,
  });
  assert.equal(saved.revision, 5);
  const put = requests.find(({ init }) => init?.method === 'PUT');
  assert.ok(put);
  assert.deepEqual(JSON.parse(String(put.init?.body)), {
    mutationId: 'mutation-once',
    expectedRevision: 4,
    content: { schemaVersion: 1, catalogueVersion: 'catalogue-v1', script },
  });
  await client.publishDocument('workspace-a', 'script/a', 5);

  conflict = true;
  const attempts = requests.length;
  await assert.rejects(
    client.saveDocument('workspace-a', 'script/a', 5, {
      schemaVersion: 1, catalogueVersion: 'catalogue-v1', script,
    }),
    ManagedWorkspaceConflictError,
  );
  assert.equal(requests.length, attempts + 1);
});

test('document authorization failures preserve indistinguishable 404s and require no-store responses', async () => {
  const notFound = createManagedWorkspaceClient('https://platform.example/', async () => 'token', async () =>
    Response.json({ error: { code: 'not_found' } }, { status: 404, headers: { 'Cache-Control': 'no-store' } }));
  await assert.rejects(
    notFound.readDocument('workspace-a', 'hidden', 'published'),
    (error: unknown) => error instanceof ManagedWorkspaceHttpError && error.status === 404 && error.noStore,
  );

  const cacheable = createManagedWorkspaceClient('https://platform.example/', async () => 'token', async () =>
    Response.json({ workspaces: [] }));
  await assert.rejects(
    cacheable.listWorkspaces(),
    (error: unknown) => error instanceof ManagedWorkspaceHttpError && error.status === 200 && !error.noStore,
  );
});

test('collaboration client uses no-store APIs for grants, directory, and share lifecycle', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const share = {
    id: 'share-1',
    sourceWorkspaceId: 'workspace-a',
    targetWorkspaceId: 'workspace-b',
    documentId: 'script-1',
    status: 'requested',
    allowFork: false,
  };
  const client = createManagedWorkspaceClient('https://platform.example/', async () => 'token', async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/workspaces/workspace-a/directory')) {
      return noStoreJson([{ id: 'workspace-b', name: 'B', description: '' }]);
    }
    if (url.endsWith('/workspaces/workspace-a/shares')) {
      if (init?.method === 'POST') return noStoreJson({ id: 'share-created' }, 201);
      return noStoreJson([share]);
    }
    if (url.endsWith('/workspaces/workspace-b/share-requests') && init?.method === 'POST') {
      return noStoreJson({ id: 'request-created' }, 201);
    }
    if (url.endsWith('/shares/share-1/approve') || url.endsWith('/shares/share-1/accept')
      || url.endsWith('/shares/share-1/deny') || url.endsWith('/shares/share-1/revoke')
      || url.endsWith('/shares/share-1/fork')) return noStoreEmpty();
    if (url.endsWith('/documents/script-1/grants') && init?.method === 'PUT') {
      return noStoreEmpty();
    }
    throw new Error(`Unexpected request: ${url}`);
  });

  assert.deepEqual(await client.listWorkspaceDirectory('workspace-a'), [
    { id: 'workspace-b', name: 'B', description: '' },
  ]);
  assert.deepEqual(await client.listWorkspaceShares('workspace-a'), [share]);
  assert.equal(await client.createWorkspaceShare('workspace-a', 'workspace-b', 'script-1', true), 'share-created');
  assert.equal(await client.requestWorkspaceShare('workspace-b', 'workspace-a', 'script-1'), 'request-created');
  for (const action of ['approve', 'accept', 'deny', 'revoke', 'fork'] as const) {
    await client.actOnWorkspaceShare('workspace-a', 'share-1', action, true);
  }
  await client.setDocumentGrant(
    'workspace-a',
    'script-1',
    { issuer: 'https://identity.example/', subject: 'analyst-1' },
    'edit',
    true,
  );
  await client.setDocumentGrant(
    'workspace-a',
    'script-1',
    { issuer: 'https://identity.example/', subject: 'analyst-1' },
    'edit',
    false,
  );

  assert.equal(requests.length, 11);
  for (const { init } of requests) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer token');
    assert.equal(new Headers(init?.headers).get('cache-control'), 'no-store');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.redirect, 'error');
  }
  const approval = requests.find(({ url }) => url.endsWith('/shares/share-1/approve'));
  assert.deepEqual(JSON.parse(String(approval?.init?.body)), { allowFork: true });
  const grantBodies = requests.filter(({ url }) => url.endsWith('/documents/script-1/grants'))
    .map(({ init }) => JSON.parse(String(init?.body)));
  assert.deepEqual(grantBodies, [
    { issuer: 'https://identity.example/', subject: 'analyst-1', permission: 'edit', granted: true },
    { issuer: 'https://identity.example/', subject: 'analyst-1', permission: 'edit', granted: false },
  ]);
});
