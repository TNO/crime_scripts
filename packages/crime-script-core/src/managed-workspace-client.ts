import type { ManagedScriptRevision } from './managed-catalogue.ts';

export type ManagedWorkspaceRole = 'owner' | 'admin' | 'editor' | 'member';
export type ManagedDocumentPermission = 'read' | 'edit';
export type ManagedDocumentVisibility = 'draft' | 'published' | 'received';

export interface ManagedWorkspace {
  id: string;
  name: string;
  description: string;
  role: ManagedWorkspaceRole;
}

export interface ManagedWorkspaceDirectoryEntry {
  id: string;
  name: string;
  description: string;
}

export type ManagedShareStatus = 'requested' | 'offered' | 'accepted' | 'denied' | 'revoked';

export interface ManagedWorkspaceShare {
  id: string;
  sourceWorkspaceId: string;
  targetWorkspaceId: string;
  documentId: string;
  status: ManagedShareStatus;
  allowFork: boolean;
}

export interface ManagedServerDocument {
  id: string;
  workspaceId: string;
  revision: number;
  content: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedWorkspaceDocument extends ManagedServerDocument {
  permission: ManagedDocumentPermission;
  visibility: ManagedDocumentVisibility;
  publishedRevision: number | null;
}

export class ManagedWorkspaceHttpError extends Error {
  readonly status: number;
  readonly noStore: boolean;

  constructor(status: number, noStore: boolean) {
    super(`Workspace document request failed with HTTP ${status}${noStore ? '' : ' (response missing no-store)'}.`);
    this.name = 'ManagedWorkspaceHttpError';
    this.status = status;
    this.noStore = noStore;
  }
}

export class ManagedWorkspaceConflictError extends ManagedWorkspaceHttpError {
  constructor(noStore: boolean) {
    super(409, noStore);
    this.name = 'ManagedWorkspaceConflictError';
  }
}

export class ManagedWorkspaceResponseError extends Error {
  readonly status: number;

  constructor(status: number, cause: unknown) {
    super(`Invalid workspace response (HTTP ${status}): ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'ManagedWorkspaceResponseError';
    this.status = status;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

const isManagedWorkspaceRole = (value: unknown): value is ManagedWorkspaceRole =>
  value === 'owner' || value === 'admin' || value === 'editor' || value === 'member';

const parseDocument = (value: unknown): ManagedServerDocument => {
  if (!isRecord(value) || !nonEmptyString(value.id) || !nonEmptyString(value.workspaceId)
    || !Number.isInteger(value.revision) || (value.revision as number) < 1
    || typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string'
    || value.content === undefined) {
    throw new Error('Workspace document has an invalid shape.');
  }
  return value as unknown as ManagedServerDocument;
};

const noStore = (response: Response): boolean => (response.headers.get('Cache-Control') || '')
  .split(',')
  .some((directive) => directive.trim().toLowerCase() === 'no-store');

export const createManagedWorkspaceClient = (
  platformBaseUrl: string,
  getBearerToken: () => Promise<string>,
  fetcher: typeof fetch,
  createMutationId: () => string = () => crypto.randomUUID()
) => {
  const base = new URL(platformBaseUrl);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('Platform base URL must be an HTTP(S) URL without credentials, query, or fragment.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const api = new URL('api/v1/', base);

  const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const token = await getBearerToken();
    if (!nonEmptyString(token)) throw new Error('A bearer token is required.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('Cache-Control', 'no-store');
    const response = await fetcher(new URL(path, api), {
      ...init,
      headers,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    const responseIsNoStore = noStore(response);
    if (!response.ok) {
      if (response.status === 409) throw new ManagedWorkspaceConflictError(responseIsNoStore);
      throw new ManagedWorkspaceHttpError(response.status, responseIsNoStore);
    }
    if (!responseIsNoStore) throw new ManagedWorkspaceHttpError(response.status, false);
    return response;
  };

  const json = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await request(path, init);
    try {
      return await response.json() as T;
    } catch (error) {
      throw new ManagedWorkspaceResponseError(response.status, error);
    }
  };

  const documentPath = (workspaceId: string, documentId?: string): string =>
    `workspaces/${encodeURIComponent(workspaceId)}/documents${documentId === undefined
      ? ''
      : `/${encodeURIComponent(documentId)}`}`;

  const decodeWorkspace = (value: unknown): ManagedWorkspace[] => {
    if (!isRecord(value) || !Array.isArray(value.workspaces)) {
      throw new Error('Workspace account response has an invalid shape.');
    }
    return value.workspaces.map((workspace) => {
      if (!isRecord(workspace) || !nonEmptyString(workspace.id) || typeof workspace.name !== 'string'
        || typeof workspace.description !== 'string' || !isManagedWorkspaceRole(workspace.role)) {
        throw new Error('Workspace account response contains an invalid workspace.');
      }
      return {
        id: workspace.id,
        name: workspace.name,
        description: workspace.description,
        role: workspace.role,
      };
    });
  };

  const decodeDirectory = (value: unknown): ManagedWorkspaceDirectoryEntry[] => {
    if (!Array.isArray(value)) throw new Error('Workspace directory response has an invalid shape.');
    return value.map((entry) => {
      if (!isRecord(entry) || !nonEmptyString(entry.id) || typeof entry.name !== 'string'
        || typeof entry.description !== 'string') {
        throw new Error('Workspace directory response contains an invalid entry.');
      }
      return { id: entry.id, name: entry.name, description: entry.description };
    });
  };

  const decodeShares = (value: unknown): ManagedWorkspaceShare[] => {
    if (!Array.isArray(value)) throw new Error('Workspace share response has an invalid shape.');
    return value.map((share) => {
      if (!isRecord(share) || !nonEmptyString(share.id) || !nonEmptyString(share.sourceWorkspaceId)
        || !nonEmptyString(share.targetWorkspaceId) || !nonEmptyString(share.documentId)
        || !['requested', 'offered', 'accepted', 'denied', 'revoked'].includes(String(share.status))
        || typeof share.allowFork !== 'boolean') {
        throw new Error('Workspace share response contains an invalid entry.');
      }
      return {
        id: share.id,
        sourceWorkspaceId: share.sourceWorkspaceId,
        targetWorkspaceId: share.targetWorkspaceId,
        documentId: share.documentId,
        status: share.status as ManagedShareStatus,
        allowFork: share.allowFork,
      };
    });
  };

  return {
    async listWorkspaces(): Promise<ManagedWorkspace[]> {
      return decodeWorkspace(await json<unknown>('me'));
    },

    async listWorkspaceDocuments(
      workspaceId: string,
      includeReceived = true
    ): Promise<ManagedWorkspaceDocument[]> {
      const path = documentPath(workspaceId);
      const [draftValues, snapshot, receivedValues] = await Promise.all([
        json<unknown>(path),
        json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/sync`),
        includeReceived
          ? json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/received`)
          : Promise.resolve([]),
      ]);
      if (!Array.isArray(draftValues) || !isRecord(snapshot) || !Array.isArray(snapshot.documents)
        || !Array.isArray(receivedValues)) {
        throw new ManagedWorkspaceResponseError(200, new Error('Workspace document list has an invalid shape.'));
      }

      const documents = new Map<string, ManagedWorkspaceDocument>();
      snapshot.documents.forEach((value) => {
        const document = parseDocument(value);
        if (document.workspaceId !== workspaceId) throw new Error('Workspace snapshot contains a foreign document.');
        documents.set(document.id, {
          ...document,
          permission: 'read',
          visibility: 'published',
          publishedRevision: document.revision,
        });
      });
      draftValues.forEach((value) => {
        if (!isRecord(value) || (value.permission !== 'read' && value.permission !== 'edit')) {
          throw new ManagedWorkspaceResponseError(200, new Error('Workspace document permission is invalid.'));
        }
        const document = parseDocument(value);
        if (document.workspaceId !== workspaceId) throw new Error('Workspace list contains a foreign document.');
        const publishedRevision = documents.get(document.id)?.publishedRevision ?? null;
        documents.set(document.id, {
          ...document,
          permission: value.permission,
          visibility: 'draft',
          publishedRevision,
        });
      });
      receivedValues.forEach((value) => {
        const document = parseDocument(value);
        documents.set(document.id, {
          ...document,
          permission: 'read',
          visibility: 'received',
          publishedRevision: document.revision,
        });
      });
      return [...documents.values()];
    },

    async listWorkspaceDirectory(workspaceId: string): Promise<ManagedWorkspaceDirectoryEntry[]> {
      return decodeDirectory(await json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/directory`));
    },

    async listWorkspaceShares(workspaceId: string): Promise<ManagedWorkspaceShare[]> {
      return decodeShares(await json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/shares`));
    },

    async createWorkspaceShare(
      workspaceId: string,
      targetWorkspaceId: string,
      documentId: string,
      allowFork: boolean
    ): Promise<string> {
      const result = await json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetWorkspaceId, documentId, allowFork }),
      });
      if (!isRecord(result) || !nonEmptyString(result.id)) {
        throw new ManagedWorkspaceResponseError(201, new Error('Share response has an invalid shape.'));
      }
      return result.id;
    },

    async requestWorkspaceShare(
      workspaceId: string,
      sourceWorkspaceId: string,
      documentId: string
    ): Promise<string> {
      const result = await json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/share-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceWorkspaceId, documentId }),
      });
      if (!isRecord(result) || !nonEmptyString(result.id)) {
        throw new ManagedWorkspaceResponseError(201, new Error('Share request response has an invalid shape.'));
      }
      return result.id;
    },

    async actOnWorkspaceShare(
      workspaceId: string,
      shareId: string,
      action: 'approve' | 'accept' | 'deny' | 'revoke' | 'fork',
      allowFork = false
    ): Promise<void> {
      await request(`workspaces/${encodeURIComponent(workspaceId)}/shares/${encodeURIComponent(shareId)}/${action}`, {
        method: 'POST',
        ...(action === 'approve' ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allowFork }),
        } : {}),
      });
    },

    async setDocumentGrant(
      workspaceId: string,
      documentId: string,
      grantee: { issuer: string; subject: string },
      permission: ManagedDocumentPermission,
      granted: boolean
    ): Promise<void> {
      if (!nonEmptyString(grantee.issuer) || !nonEmptyString(grantee.subject)) {
        throw new Error('A grant requires a non-empty issuer and subject.');
      }
      await request(`${documentPath(workspaceId, documentId)}/grants`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...grantee, permission, granted }),
      });
    },

    async readDocument(
      workspaceId: string,
      documentId: string,
      visibility: ManagedDocumentVisibility
    ): Promise<ManagedServerDocument> {
      if (visibility === 'received') {
        const received = await json<unknown>(`workspaces/${encodeURIComponent(workspaceId)}/received`);
        if (!Array.isArray(received)) {
          throw new ManagedWorkspaceResponseError(200, new Error('Received document list has an invalid shape.'));
        }
        const value = received.find((item) => isRecord(item) && item.id === documentId);
        if (!value) throw new ManagedWorkspaceHttpError(404, true);
        return parseDocument(value);
      }
      const url = `${documentPath(workspaceId, documentId)}?visibility=${visibility}`;
      const document = parseDocument(await json<unknown>(url));
      if (document.workspaceId !== workspaceId || document.id !== documentId) {
        throw new ManagedWorkspaceResponseError(200, new Error('Workspace returned a different document.'));
      }
      return document;
    },

    async saveDocument(
      workspaceId: string,
      documentId: string,
      expectedRevision: number | null,
      content: ManagedScriptRevision
    ): Promise<ManagedServerDocument> {
      return parseDocument(await json<unknown>(documentPath(workspaceId, documentId), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mutationId: createMutationId(), expectedRevision, content }),
      }));
    },

    async publishDocument(workspaceId: string, documentId: string, revision: number | null): Promise<void> {
      await request(`${documentPath(workspaceId, documentId)}/publication`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision }),
      });
    },
  };
};
