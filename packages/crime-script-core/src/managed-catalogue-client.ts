import {
  catalogueFromServerResponse,
  catalogueToServerPut,
  type ManagedCatalogueRevision,
} from './managed-catalogue.ts';

export class CatalogueHttpError extends Error {
  readonly status: number;
  readonly noStore: boolean;

  constructor(status: number, noStore: boolean) {
    super(`Catalogue request failed with HTTP ${status}${noStore ? '' : ' (response missing no-store)'}.`);
    this.name = 'CatalogueHttpError';
    this.status = status;
    this.noStore = noStore;
  }
}

export class CatalogueConflictError extends CatalogueHttpError {
  constructor(noStore: boolean) {
    super(409, noStore);
    this.name = 'CatalogueConflictError';
  }
}

export class CatalogueResponseError extends Error {
  readonly status: number;

  constructor(status: number, cause: unknown) {
    super(`Invalid catalogue response (HTTP ${status}): ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'CatalogueResponseError';
    this.status = status;
  }
}

export const createManagedCatalogueClient = (
  platformBaseUrl: string,
  getBearerToken: () => Promise<string>,
  fetcher: typeof fetch
) => {
  const base = new URL(platformBaseUrl);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('Platform base URL must be an HTTP(S) URL without credentials, query, or fragment.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const endpoint = new URL('api/v1/instance/catalogue', base);

  const request = async (url: URL, init: RequestInit, version?: string) => {
    const token = await getBearerToken();
    if (typeof token !== 'string' || !token.trim()) throw new Error('A bearer token is required.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('Cache-Control', 'no-store');
    const response = await fetcher(url, {
      ...init, headers, cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
    const noStore = (response.headers.get('Cache-Control') || '').split(',')
      .some((directive) => directive.trim().toLowerCase() === 'no-store');
    if (!response.ok) {
      if (response.status === 409) throw new CatalogueConflictError(noStore);
      throw new CatalogueHttpError(response.status, noStore);
    }
    if (!noStore) throw new CatalogueHttpError(response.status, false);
    try {
      return { ...catalogueFromServerResponse(await response.json(), version), status: response.status };
    } catch (error) {
      throw new CatalogueResponseError(response.status, error);
    }
  };

  return {
    read: (version?: string) => {
      const url = new URL(endpoint);
      if (version !== undefined) {
        if (!version.trim()) throw new Error('Catalogue version must be non-empty.');
        url.searchParams.set('version', version);
      }
      return request(url, { method: 'GET' }, version);
    },
    publish: (catalogue: ManagedCatalogueRevision, expectedVersion: string | null) => {
      const body = catalogueToServerPut(catalogue, expectedVersion);
      return request(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }, catalogue.catalogueVersion);
    },
  };
};
