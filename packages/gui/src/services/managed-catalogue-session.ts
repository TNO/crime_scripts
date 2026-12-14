import { CatalogueHttpError, createManagedCatalogueClient } from '@crime-script/core/managed-catalogue-client';
import type { ManagedCatalogueRevision, ManagedScriptRevision } from '@crime-script/core/managed-catalogue';
import {
  createManagedWorkspaceClient,
  ManagedWorkspaceHttpError,
  type ManagedWorkspaceDocument,
  type ManagedWorkspace,
  type ManagedWorkspaceDirectoryEntry,
  type ManagedWorkspaceShare,
  type ManagedServerDocument,
} from '@crime-script/core/managed-workspace-client';
import { createOidcClient, type OidcClient } from '../../../../artifacts/workspace-platform/packages/oidc-client/src/index.js';

const PENDING_PLATFORM_URL = 'pax:managed-platform-url';
const PENDING_RETURN_HASH = 'pax:managed-return-hash';

type PublicPlatformConfig = {
  configured: boolean;
  issuer?: string;
  clientId?: string;
  audience?: string;
};

type ManagedCatalogueConnection = {
  platformUrl: string;
  oidc: OidcClient;
  catalogue: ReturnType<typeof createManagedCatalogueClient>;
  workspace: ReturnType<typeof createManagedWorkspaceClient>;
};

let connection: ManagedCatalogueConnection | undefined;

export const validatePlatformBaseUrl = (value: string, origin: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid workspace platform URL.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Workspace platform URL must be an HTTP(S) URL without credentials, query, or fragment.');
  }
  if (url.origin !== origin) {
    throw new Error('PAX and the workspace platform must be served from the same origin.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
};

export const loadPublicPlatformConfig = async (
  platformUrl: string,
  fetcher: typeof fetch = fetch
): Promise<Required<Pick<PublicPlatformConfig, 'issuer' | 'clientId' | 'audience'>>> => {
  const response = await fetcher(new URL('api/v1/config', platformUrl), {
    method: 'GET',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`Workspace platform configuration request failed (${response.status}).`);
  const config: unknown = await response.json();
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Workspace platform returned invalid authentication configuration.');
  }
  const { configured, issuer, clientId, audience } = config as PublicPlatformConfig;
  if (configured !== true || typeof issuer !== 'string' || typeof clientId !== 'string' || typeof audience !== 'string' ||
    !issuer.trim() || !clientId.trim() || !audience.trim()) {
    throw new Error('Workspace platform authentication is not configured.');
  }
  return { issuer, clientId, audience };
};

export const configureManagedCatalogue = async (
  value: string,
  fetcher: typeof fetch = fetch
): Promise<void> => {
  const platformUrl = validatePlatformBaseUrl(value, window.location.origin);
  const { issuer, clientId, audience } = await loadPublicPlatformConfig(platformUrl, fetcher);
  const redirectUri = new URL(window.location.pathname, window.location.origin).href;
  const oidc = createOidcClient({
    issuer,
    clientId,
    audience,
    authorizationUrl: new URL('authorize', issuer).href,
    tokenUrl: new URL('oauth/token', issuer).href,
    redirectUri,
    scope: 'openid profile email',
  }, {
    storage: sessionStorage,
    navigate: (url) => window.location.assign(url),
    fetch: fetcher,
  });
  const getBearerToken = async () => {
    const token = oidc.getAccessToken();
    if (!token) throw new Error('Sign in to the workspace platform before accessing its catalogue.');
    return token;
  };
  const catalogue = createManagedCatalogueClient(platformUrl, getBearerToken, fetcher);
  const workspace = createManagedWorkspaceClient(platformUrl, getBearerToken, fetcher);
  connection = { platformUrl, oidc, catalogue, workspace };
};

export const getManagedCatalogueConnection = () => {
  if (!connection) return undefined;
  return {
    platformUrl: connection.platformUrl,
    authenticated: connection.oidc.getAccessToken() !== undefined,
  };
};

export const beginManagedCatalogueLogin = async (): Promise<void> => {
  if (!connection) throw new Error('Connect to a workspace platform first.');
  sessionStorage.setItem(PENDING_PLATFORM_URL, connection.platformUrl);
  sessionStorage.setItem(PENDING_RETURN_HASH, window.location.hash);
  await connection.oidc.startLogin();
};

export const readManagedCatalogue = (version?: string) => {
  if (!connection) throw new Error('Connect to a workspace platform first.');
  return connection.catalogue.read(version);
};

export const publishManagedCatalogue = (
  catalogue: ManagedCatalogueRevision,
  expectedVersion: string | null
) => {
  if (!connection) throw new Error('Connect to a workspace platform first.');
  return connection.catalogue.publish(catalogue, expectedVersion);
};

const withManagedWorkspace = async <T>(
  action: (client: NonNullable<typeof connection>['workspace']) => Promise<T>
): Promise<T> => {
  if (!connection) throw new Error('Connect to a workspace platform first.');
  try {
    return await action(connection.workspace);
  } catch (error) {
    if (error instanceof ManagedWorkspaceHttpError && (error.status === 401 || error.status === 403)) {
      clearManagedCatalogueConnection();
    }
    throw error;
  }
};

export const listManagedWorkspaces = (): Promise<ManagedWorkspace[]> =>
  withManagedWorkspace((client) => client.listWorkspaces());

export const listManagedWorkspaceDocuments = (
  workspaceId: string,
  includeReceived?: boolean
): Promise<ManagedWorkspaceDocument[]> =>
  withManagedWorkspace((client) => client.listWorkspaceDocuments(workspaceId, includeReceived));

export const listManagedWorkspaceDirectory = (workspaceId: string): Promise<ManagedWorkspaceDirectoryEntry[]> =>
  withManagedWorkspace((client) => client.listWorkspaceDirectory(workspaceId));

export const listManagedWorkspaceShares = (workspaceId: string): Promise<ManagedWorkspaceShare[]> =>
  withManagedWorkspace((client) => client.listWorkspaceShares(workspaceId));

export const createManagedWorkspaceShare = (
  workspaceId: string,
  targetWorkspaceId: string,
  documentId: string,
  allowFork: boolean
): Promise<string> =>
  withManagedWorkspace((client) => client.createWorkspaceShare(workspaceId, targetWorkspaceId, documentId, allowFork));

export const requestManagedWorkspaceShare = (
  workspaceId: string,
  sourceWorkspaceId: string,
  documentId: string
): Promise<string> =>
  withManagedWorkspace((client) => client.requestWorkspaceShare(workspaceId, sourceWorkspaceId, documentId));

export const actOnManagedWorkspaceShare = (
  workspaceId: string,
  shareId: string,
  action: 'approve' | 'accept' | 'deny' | 'revoke' | 'fork',
  allowFork?: boolean
): Promise<void> =>
  withManagedWorkspace((client) => client.actOnWorkspaceShare(workspaceId, shareId, action, allowFork));

export const setManagedDocumentGrant = (
  workspaceId: string,
  documentId: string,
  grantee: { issuer: string; subject: string },
  permission: 'read' | 'edit',
  granted: boolean
): Promise<void> =>
  withManagedWorkspace((client) => client.setDocumentGrant(workspaceId, documentId, grantee, permission, granted));

export const readManagedWorkspaceDocument = (
  workspaceId: string,
  documentId: string,
  visibility: 'draft' | 'published' | 'received'
): Promise<ManagedServerDocument> =>
  withManagedWorkspace((client) => client.readDocument(workspaceId, documentId, visibility));

export const saveManagedWorkspaceDocument = (
  workspaceId: string,
  documentId: string,
  expectedRevision: number | null,
  content: ManagedScriptRevision
): Promise<ManagedServerDocument> =>
  withManagedWorkspace((client) => client.saveDocument(workspaceId, documentId, expectedRevision, content));

export const publishManagedWorkspaceDocument = (
  workspaceId: string,
  documentId: string,
  revision: number | null
): Promise<void> =>
  withManagedWorkspace((client) => client.publishDocument(workspaceId, documentId, revision));

export const isMissingManagedCatalogue = (error: unknown): boolean =>
  error instanceof CatalogueHttpError && error.status === 404 && error.noStore;

export const clearManagedCatalogueConnection = (): void => {
  connection?.oidc.clear();
  connection = undefined;
  sessionStorage.removeItem(PENDING_PLATFORM_URL);
  sessionStorage.removeItem(PENDING_RETURN_HASH);
};

export const completeManagedCatalogueLogin = async (): Promise<string | undefined> => {
  const callback = new URL(window.location.href);
  const platformUrl = sessionStorage.getItem(PENDING_PLATFORM_URL);
  if (!platformUrl || (!callback.searchParams.has('code') && !callback.searchParams.has('error'))) return undefined;

  const returnHash = sessionStorage.getItem(PENDING_RETURN_HASH) ?? '';
  let error: string | undefined;
  try {
    await configureManagedCatalogue(platformUrl);
    await connection!.oidc.completeAuthorization(callback.href);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
    clearManagedCatalogueConnection();
  } finally {
    sessionStorage.removeItem(PENDING_PLATFORM_URL);
    sessionStorage.removeItem(PENDING_RETURN_HASH);
    window.history.replaceState(window.history.state, '', `${callback.pathname}${returnHash}`);
  }
  return error;
};

export { CatalogueHttpError };
