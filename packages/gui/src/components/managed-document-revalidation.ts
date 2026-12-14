import {
  ManagedWorkspaceHttpError,
  type ManagedWorkspace,
} from '@crime-script/core/managed-workspace-client';

export const MANAGED_DOCUMENT_REVALIDATION_INTERVAL_MS = 30_000;

export type ManagedDocumentAccessResult = 'available' | 'document-unavailable' | 'workspace-unavailable';
type RevalidationResult = ManagedDocumentAccessResult | 'error' | 'skipped' | 'stopped';

export type ManagedDocumentAccessHandlers = {
  onDocumentUnavailable: () => void;
  onWorkspaceUnavailable: () => void;
  onError: (error: unknown) => void;
};

export type ManagedDocumentRevalidationScheduler = {
  schedule: (callback: () => Promise<RevalidationResult>, delay: number) => () => void;
};

export const probeManagedDocumentAccess = async (
  readDocument: () => Promise<unknown>,
  listWorkspaces: () => Promise<ManagedWorkspace[]>,
  workspaceId: string,
): Promise<ManagedDocumentAccessResult> => {
  let workspaces: ManagedWorkspace[];
  try {
    workspaces = await listWorkspaces();
  } catch (error) {
    if (error instanceof ManagedWorkspaceHttpError && (error.status === 401 || error.status === 403)) {
      return 'workspace-unavailable';
    }
    throw error;
  }
  if (!workspaces.some(({ id }) => id === workspaceId)) return 'workspace-unavailable';

  try {
    await readDocument();
    return 'available';
  } catch (error) {
    if (!(error instanceof ManagedWorkspaceHttpError)) throw error;
    if (error.status === 401 || error.status === 403) return 'workspace-unavailable';
    if (error.status === 404) return 'document-unavailable';
    throw error;
  }
};

const browserScheduler: ManagedDocumentRevalidationScheduler = {
  schedule: (callback, delay) => {
    const timer = setInterval(() => { void callback(); }, delay);
    return () => clearInterval(timer);
  },
};

export const startManagedDocumentAccessWatcher = (
  probe: () => Promise<ManagedDocumentAccessResult>,
  handlers: ManagedDocumentAccessHandlers,
  scheduler: ManagedDocumentRevalidationScheduler = browserScheduler,
) => {
  let stopped = false;
  let checking = false;
  let cancelTimer = () => {};

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelTimer();
  };

  const revalidate = async (): Promise<RevalidationResult> => {
    if (stopped) return 'stopped';
    if (checking) return 'skipped';
    checking = true;
    try {
      const result = await probe();
      if (stopped) return 'stopped';
      if (result === 'document-unavailable') {
        stop();
        handlers.onDocumentUnavailable();
      } else if (result === 'workspace-unavailable') {
        stop();
        handlers.onWorkspaceUnavailable();
      }
      return result;
    } catch (error) {
      if (stopped) return 'stopped';
      handlers.onError(error);
      return 'error';
    } finally {
      checking = false;
    }
  };

  cancelTimer = scheduler.schedule(revalidate, MANAGED_DOCUMENT_REVALIDATION_INTERVAL_MS);
  return { revalidate, stop };
};
