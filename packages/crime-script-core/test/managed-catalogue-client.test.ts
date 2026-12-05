import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { DataModel } from '../src/data-model.ts';
import { createManagedCatalogueRevision } from '../src/managed-catalogue.ts';
import {
  CatalogueConflictError,
  CatalogueHttpError,
  CatalogueResponseError,
  createManagedCatalogueClient,
} from '../src/managed-catalogue-client.ts';

const model: DataModel = JSON.parse(readFileSync('../gui/public/starter-bundles/nl.json', 'utf8'));
const catalogue = createManagedCatalogueRevision('v2', model);

test('catalogue client fetches the latest and a specific revision with bearer auth and no-store', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json({
      catalogueVersion: 'v2',
      content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
      createdAt: '2026-12-05T00:00:00.000Z',
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  };
  const client = createManagedCatalogueClient('https://example.test/base/', async () => 'secret', fetcher);
  const current = await client.read();
  const historic = await client.read('v2');
  assert.equal(current.status, 200);
  assert.deepEqual(current.catalogue, catalogue);
  assert.deepEqual(historic.catalogue, catalogue);
  assert.equal(calls[0].url, 'https://example.test/base/api/v1/instance/catalogue');
  assert.equal(calls[1].url, 'https://example.test/base/api/v1/instance/catalogue?version=v2');
  for (const { init } of calls) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer secret');
    assert.equal(init?.cache, 'no-store');
    assert.equal(new Headers(init?.headers).get('cache-control'), 'no-store');
    assert.equal(init?.redirect, 'error');
  }
});

test('catalogue client publishes the exact CAS body and decodes the response', async () => {
  let init: RequestInit | undefined;
  const fetcher: typeof fetch = async (_url, request) => {
    init = request;
    return Response.json({
      catalogueVersion: 'v2',
      content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
      createdAt: '2026-12-05T00:00:00.000Z',
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  };
  const client = createManagedCatalogueClient('https://example.test/', async () => 'secret', fetcher);
  const published = await client.publish(catalogue, 'v1');
  assert.equal(published.status, 201);
  assert.equal(init?.method, 'PUT');
  assert.equal(init?.cache, 'no-store');
  assert.equal(new Headers(init?.headers).get('content-type'), 'application/json');
  assert.deepEqual(JSON.parse(String(init?.body)), {
    expectedVersion: 'v1', catalogueVersion: 'v2',
    content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
  });
  assert.deepEqual(published.catalogue, catalogue);
});

test('catalogue HTTP errors retain status and conflicts are not retried', async () => {
  for (const status of [403, 404, 409]) {
    let calls = 0;
    const fetcher: typeof fetch = async () => {
      calls++;
      return Response.json({ error: 'private server detail' }, { status, headers: { 'Cache-Control': 'no-store' } });
    };
    const client = createManagedCatalogueClient('https://example.test/', async () => 'secret', fetcher);
    await assert.rejects(
      status === 409 ? client.publish(catalogue, 'v1') : client.read(),
      (error: unknown) => error instanceof CatalogueHttpError && error.status === status &&
        (status !== 409 || error instanceof CatalogueConflictError) &&
        !error.message.includes('private server detail')
    );
    assert.equal(calls, 1);
  }
});

test('catalogue client refuses cacheable responses and mismatched versions', async () => {
  const response = {
    catalogueVersion: 'v2',
    content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
    createdAt: '2026-12-05T00:00:00.000Z',
  };
  const cacheable = createManagedCatalogueClient('https://example.test/', async () => 'secret', async () =>
    Response.json(response));
  await assert.rejects(cacheable.read(), /no-store/i);
  const wrongVersion = createManagedCatalogueClient('https://example.test/', async () => 'secret', async () =>
    Response.json(response, { headers: { 'Cache-Control': 'no-store' } }));
  await assert.rejects(wrongVersion.read('v1'), (error: unknown) =>
    error instanceof CatalogueResponseError && error.status === 200 && /version.*match/i.test(error.message));
  const cacheableError = createManagedCatalogueClient('https://example.test/', async () => 'secret', async () =>
    new Response(null, { status: 403 }));
  await assert.rejects(cacheableError.read(), (error: unknown) =>
    error instanceof CatalogueHttpError && error.status === 403 && !error.noStore);
});

test('historical versions are URL-encoded and tokens are obtained for each request', async () => {
  const urls: string[] = [];
  const authorizations: Array<string | null> = [];
  let tokenNumber = 0;
  const fetcher: typeof fetch = async (url, init) => {
    urls.push(String(url));
    authorizations.push(new Headers(init?.headers).get('authorization'));
    return Response.json({
      catalogueVersion: 'a/b ?#',
      content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
      createdAt: '2026-12-05T00:00:00.000Z',
    }, { headers: { 'Cache-Control': 'no-store' } });
  };
  const client = createManagedCatalogueClient('https://example.test', async () => `token${++tokenNumber}`, fetcher);
  await client.read('a/b ?#');
  await client.read('a/b ?#');
  assert.deepEqual(urls, [
    'https://example.test/api/v1/instance/catalogue?version=a%2Fb+%3F%23',
    'https://example.test/api/v1/instance/catalogue?version=a%2Fb+%3F%23',
  ]);
  assert.deepEqual(authorizations, ['Bearer token1', 'Bearer token2']);
});
