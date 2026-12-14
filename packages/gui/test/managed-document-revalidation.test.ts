import assert from 'node:assert/strict';
import test from 'node:test';
import { ManagedWorkspaceHttpError } from '@crime-script/core/managed-workspace-client';
import {
  MANAGED_DOCUMENT_REVALIDATION_INTERVAL_MS,
  probeManagedDocumentAccess,
  startManagedDocumentAccessWatcher,
} from '../src/components/managed-document-revalidation.ts';

type RevalidationResult =
  Awaited<ReturnType<ReturnType<typeof startManagedDocumentAccessWatcher>['revalidate']>>;
const workspace = { id: 'target-workspace', name: 'Target', description: '', role: 'owner' as const };

const manualScheduler = () => {
  let tick: (() => Promise<RevalidationResult>) | undefined;
  let interval = 0;
  let disposed = false;
  return {
    scheduler: {
      schedule(callback: () => Promise<RevalidationResult>, delay: number) {
        tick = callback;
        interval = delay;
        return () => { disposed = true; };
      },
    },
    tick: () => tick ? tick() : Promise.resolve('stopped'),
    interval: () => interval,
    disposed: () => disposed,
  };
};

test('remote share revocation clears the active in-memory document without persistence', async () => {
  const scheduler = manualScheduler();
  const managedDocument: { id: string; content: string } | undefined = {
    id: 'received-script',
    content: 'sensitive managed content',
  };
  let activeContent: typeof managedDocument = managedDocument;
  const localStorage = new Map<string, string>();
  const sessionStorage = new Map<string, string>();
  let readCount = 0;
  let lostDocument = false;
  const watcher = startManagedDocumentAccessWatcher(
    () => probeManagedDocumentAccess(
      async () => {
        readCount++;
        throw new ManagedWorkspaceHttpError(404, true);
      },
      async () => [workspace],
      workspace.id,
    ),
    {
      onDocumentUnavailable: () => {
        activeContent = undefined;
        lostDocument = true;
      },
      onWorkspaceUnavailable: () => assert.fail('workspace access should remain available'),
      onError: (error) => assert.fail(`revalidation error: ${String(error)}`),
    },
    scheduler.scheduler,
  );

  assert.equal(scheduler.interval(), MANAGED_DOCUMENT_REVALIDATION_INTERVAL_MS);
  assert.equal(await scheduler.tick(), 'document-unavailable');
  assert.equal(readCount, 1);
  assert.equal(lostDocument, true);
  assert.equal(activeContent, undefined);
  assert.equal(localStorage.size, 0);
  assert.equal(sessionStorage.size, 0);
  assert.equal(scheduler.disposed(), true);
  watcher.stop();
});

test('lost workspace access clears through the workspace-unavailable callback', async () => {
  const scheduler = manualScheduler();
  let cleared = false;
  let documentRead = false;
  const watcher = startManagedDocumentAccessWatcher(
    () => probeManagedDocumentAccess(
      async () => {
        documentRead = true;
        throw new ManagedWorkspaceHttpError(404, true);
      },
      async () => [],
      workspace.id,
    ),
    {
      onDocumentUnavailable: () => assert.fail('missing workspace should not be treated as document-only loss'),
      onWorkspaceUnavailable: () => { cleared = true; },
      onError: (error) => assert.fail(`revalidation error: ${String(error)}`),
    },
    scheduler.scheduler,
  );
  assert.equal(await scheduler.tick(), 'workspace-unavailable');
  assert.equal(cleared, true);
  assert.equal(documentRead, false);
  assert.equal(scheduler.disposed(), true);
});

test('network failures are surfaced and do not clear content', async () => {
  const scheduler = manualScheduler();
  const networkError = new TypeError('network unavailable');
  let surfaced: unknown;
  let cleared = false;
  const watcher = startManagedDocumentAccessWatcher(
    () => probeManagedDocumentAccess(
      async () => { throw networkError; },
      async () => [workspace],
      workspace.id,
    ),
    {
      onDocumentUnavailable: () => { cleared = true; },
      onWorkspaceUnavailable: () => { cleared = true; },
      onError: (error) => { surfaced = error; },
    },
    scheduler.scheduler,
  );
  assert.equal(await scheduler.tick(), 'error');
  assert.equal(surfaced, networkError);
  assert.equal(cleared, false);
  watcher.stop();
  assert.equal(scheduler.disposed(), true);
});

test('stopping on document switch prevents later probes and disposes the timer', async () => {
  const scheduler = manualScheduler();
  let probes = 0;
  const watcher = startManagedDocumentAccessWatcher(
    async () => {
      probes++;
      return 'available';
    },
    {
      onDocumentUnavailable: () => {},
      onWorkspaceUnavailable: () => {},
      onError: (error) => assert.fail(`revalidation error: ${String(error)}`),
    },
    scheduler.scheduler,
  );
  watcher.stop();
  scheduler.tick();
  assert.equal(await scheduler.tick(), 'stopped');
  assert.equal(probes, 0);
  assert.equal(scheduler.disposed(), true);
});
