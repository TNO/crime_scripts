import m, { type FactoryComponent } from 'mithril';
import {
  ManagedWorkspaceHttpError,
  type ManagedWorkspace,
  type ManagedWorkspaceDirectoryEntry,
  type ManagedWorkspaceShare,
} from '@crime-script/core/managed-workspace-client';
import {
  actOnManagedWorkspaceShare,
  createManagedWorkspaceShare,
  listManagedWorkspaceDirectory,
  listManagedWorkspaceShares,
  requestManagedWorkspaceShare,
  setManagedDocumentGrant,
} from '../services/managed-catalogue-session';
import { refreshAfterManagedShareAction, type ManagedShareAction } from './managed-document-state';
import { t } from '../services';

type ManagedDocumentAccess = {
  id: string;
  visibility: 'draft' | 'published' | 'received';
  publishedRevision: number | null;
};

export const ManagedCollaborationPanel: FactoryComponent<{
  workspace: ManagedWorkspace;
  document: ManagedDocumentAccess;
  onAuthorizationFailure: () => void;
  onDocumentsChanged: () => Promise<void>;
}> = () => {
  let directory: ManagedWorkspaceDirectoryEntry[] = [];
  let shares: ManagedWorkspaceShare[] = [];
  let offerTargetId = '';
  let requestSourceId = '';
  let requestDocumentId = '';
  let grantIssuer = '';
  let grantSubject = '';
  let grantPermission: 'read' | 'edit' = 'read';
  const approvalForks = new Map<string, boolean>();
  let allowFork = false;
  let busy = false;
  let error = '';
  let message = '';
  let removed = false;

  const canManage = (role: ManagedWorkspace['role']) => role === 'owner' || role === 'admin';
  const statusLabel = (status: ManagedWorkspaceShare['status']): string => {
    switch (status) {
      case 'requested': return String(t('MANAGED_SHARE_STATUS_REQUESTED'));
      case 'offered': return String(t('MANAGED_SHARE_STATUS_OFFERED'));
      case 'accepted': return String(t('MANAGED_SHARE_STATUS_ACCEPTED'));
      case 'denied': return String(t('MANAGED_SHARE_STATUS_DENIED'));
      case 'revoked': return String(t('MANAGED_SHARE_STATUS_REVOKED'));
    }
  };
  const clearState = () => {
    removed = true;
    directory = [];
    shares = [];
    offerTargetId = '';
    requestSourceId = '';
    requestDocumentId = '';
    grantIssuer = '';
    grantSubject = '';
    approvalForks.clear();
    error = '';
    message = '';
  };
  const load = async (workspace: ManagedWorkspace) => {
    if (!canManage(workspace.role)) return;
    const [nextDirectory, nextShares] = await Promise.all([
      listManagedWorkspaceDirectory(workspace.id),
      listManagedWorkspaceShares(workspace.id),
    ]);
    if (removed) return;
    directory = nextDirectory;
    shares = nextShares;
  };
  const run = async (
    action: () => Promise<void>,
    workspace: ManagedWorkspace,
    onAuthorizationFailure: () => void,
    refresh = true
  ) => {
    busy = true;
    error = '';
    message = '';
    try {
      await action();
      if (refresh && !removed) await load(workspace);
    } catch (cause) {
      if (cause instanceof ManagedWorkspaceHttpError && (cause.status === 401 || cause.status === 403)) {
        clearState();
        onAuthorizationFailure();
      }
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
      m.redraw();
    }
  };

  return {
    oninit: ({ attrs: { workspace, onAuthorizationFailure } }) => {
      void run(async () => {}, workspace, onAuthorizationFailure);
    },
    onremove: clearState,
    view: ({ attrs: { workspace, document, onAuthorizationFailure, onDocumentsChanged } }) => {
      if (!canManage(workspace.role)) return null;
      const owner = workspace.role === 'owner';
      const outgoing = (share: ManagedWorkspaceShare) => share.sourceWorkspaceId === workspace.id;
      const workspaceLabel = (id: string) => directory.find(({ id: candidate }) => candidate === id)?.name ?? id;
      const act = (
        share: ManagedWorkspaceShare,
        action: ManagedShareAction,
        allowFork = false,
      ) => void run(async () => {
        if (action === 'revoke' && !window.confirm(String(t('MANAGED_REVOKE_SHARE_CONFIRM')))) return;
        await actOnManagedWorkspaceShare(workspace.id, share.id, action, allowFork);
        await refreshAfterManagedShareAction(action, onDocumentsChanged);
        message = String(t(action === 'fork' ? 'MANAGED_SHARE_FORKED' : 'MANAGED_SHARE_ACTION_DONE'));
      }, workspace, onAuthorizationFailure);
      const canOffer = owner && document.visibility !== 'received' && document.publishedRevision !== null;

      return m('details.managed-collaboration', [
        m('summary', t('MANAGED_ACCESS_AND_SHARING')),
        m('p', t('MANAGED_GRANT_IDENTITY_HELP')),
        document.visibility !== 'received' && m('form', {
          onsubmit: (event: Event) => {
            event.preventDefault();
            void run(async () => {
              await setManagedDocumentGrant(workspace.id, document.id,
                { issuer: grantIssuer.trim(), subject: grantSubject.trim() }, grantPermission, true);
              message = String(t('MANAGED_GRANT_SAVED'));
            }, workspace, onAuthorizationFailure);
          },
        }, [
          m('fieldset', [
            m('legend', t('MANAGED_DOCUMENT_GRANT')),
            m('label', [
              m('span', t('MANAGED_IDENTITY_ISSUER')),
              m('input[type=url][required]', {
                value: grantIssuer,
                disabled: busy,
                oninput: (event: Event) => { grantIssuer = (event.target as HTMLInputElement).value; },
              }),
            ]),
            m('label', [
              m('span', t('MANAGED_IDENTITY_SUBJECT')),
              m('input[required]', {
                value: grantSubject,
                disabled: busy,
                oninput: (event: Event) => { grantSubject = (event.target as HTMLInputElement).value; },
              }),
            ]),
            m('label', [
              m('span', t('MANAGED_PERMISSION')),
              m('select.browser-default', {
                value: grantPermission,
                disabled: busy,
                onchange: (event: Event) => {
                  grantPermission = (event.target as HTMLSelectElement).value as 'read' | 'edit';
                },
              }, [
                m('option', { value: 'read' }, t('MANAGED_PERMISSION_READ')),
                m('option', { value: 'edit' }, t('MANAGED_PERMISSION_EDIT')),
              ]),
            ]),
            m('.managed-grant-actions', [
              m('button[type=submit].btn-flat', {
                disabled: busy || !grantIssuer.trim() || !grantSubject.trim(),
              }, t('MANAGED_GRANT_ACCESS')),
              m('button[type=button].btn-flat', {
                disabled: busy || !grantIssuer.trim() || !grantSubject.trim(),
                onclick: () => void run(async () => {
                  if (!window.confirm(String(t('MANAGED_REVOKE_GRANT_CONFIRM')))) return;
                  await setManagedDocumentGrant(workspace.id, document.id,
                    { issuer: grantIssuer.trim(), subject: grantSubject.trim() }, grantPermission, false);
                  message = String(t('MANAGED_GRANT_REVOKED'));
                }, workspace, onAuthorizationFailure),
              }, t('MANAGED_REVOKE_GRANT')),
            ]),
          ]),
        ]),
        m('p', t('MANAGED_SHARE_ID_HELP')),
        canOffer && m('form', {
          onsubmit: (event: Event) => {
            event.preventDefault();
            void run(async () => {
              if (!offerTargetId) return;
              await createManagedWorkspaceShare(workspace.id, offerTargetId, document.id, allowFork);
              message = String(t('MANAGED_SHARE_OFFERED'));
            }, workspace, onAuthorizationFailure);
          },
        }, [
          m('fieldset', [
            m('legend', t('MANAGED_OFFER_PUBLISHED_SCRIPT')),
            m('label', [
              m('span', t('MANAGED_TARGET_WORKSPACE')),
              m('select.browser-default', {
                value: offerTargetId,
                disabled: busy,
                onchange: (event: Event) => { offerTargetId = (event.target as HTMLSelectElement).value; },
              }, [
                m('option', { value: '' }, t('MANAGED_CHOOSE_WORKSPACE')),
                ...directory.map(({ id, name }) => m('option', { value: id }, name || id)),
              ]),
            ]),
            m('label.managed-fork-option', [
              m('input[type=checkbox]', {
                checked: allowFork,
                disabled: busy,
                onchange: (event: Event) => { allowFork = (event.target as HTMLInputElement).checked; },
              }),
              m('span', t('MANAGED_ALLOW_FORK')),
            ]),
            m('button[type=submit].btn-flat', {
              disabled: busy || !offerTargetId,
            }, t('MANAGED_CREATE_OFFER')),
          ]),
        ]),
        m('form', {
          onsubmit: (event: Event) => {
            event.preventDefault();
            void run(async () => {
              if (!requestSourceId || !requestDocumentId.trim()) return;
              await requestManagedWorkspaceShare(workspace.id, requestSourceId, requestDocumentId.trim());
              message = String(t('MANAGED_SHARE_REQUESTED'));
              requestDocumentId = '';
            }, workspace, onAuthorizationFailure);
          },
        }, [
          m('fieldset', [
            m('legend', t('MANAGED_REQUEST_PUBLISHED_SCRIPT')),
            m('label', [
              m('span', t('MANAGED_SOURCE_WORKSPACE')),
              m('select.browser-default', {
                value: requestSourceId,
                disabled: busy,
                onchange: (event: Event) => { requestSourceId = (event.target as HTMLSelectElement).value; },
              }, [
                m('option', { value: '' }, t('MANAGED_CHOOSE_WORKSPACE')),
                ...directory.map(({ id, name }) => m('option', { value: id }, name || id)),
              ]),
            ]),
            m('label', [
              m('span', t('MANAGED_PUBLISHED_DOCUMENT_ID')),
              m('input[required]', {
                value: requestDocumentId,
                disabled: busy,
                oninput: (event: Event) => { requestDocumentId = (event.target as HTMLInputElement).value; },
              }),
            ]),
            m('button[type=submit].btn-flat', {
              disabled: busy || !requestSourceId || !requestDocumentId.trim(),
            }, t('MANAGED_CREATE_REQUEST')),
          ]),
        ]),
        m('button[type=button].btn-flat', {
          disabled: busy,
          onclick: () => void run(async () => {}, workspace, onAuthorizationFailure),
        }, t('MANAGED_REFRESH_SHARES')),
        shares.length
          ? m('ul.managed-share-list', shares.map((share) => {
            const isOutgoing = outgoing(share);
            const peerId = isOutgoing ? share.targetWorkspaceId : share.sourceWorkspaceId;
            const mayApprove = isOutgoing && owner && share.status === 'requested';
            const mayAccept = !isOutgoing && share.status === 'offered';
            const mayDeny = mayApprove || mayAccept;
            const mayRevoke = ['offered', 'accepted'].includes(share.status)
              && (isOutgoing ? owner : canManage(workspace.role));
            const mayFork = !isOutgoing && owner && share.status === 'accepted' && share.allowFork;
            return m('li', { key: share.id }, [
              m('strong', workspaceLabel(peerId)),
              m('span', ` · ${statusLabel(share.status)}`),
              m('p', [t('MANAGED_DOCUMENT'), ': ', m('code', share.documentId), ' · ',
                share.allowFork ? t('MANAGED_ALLOW_FORK') : t('MANAGED_READ_ONLY')]),
              mayApprove && m('label.managed-fork-option', [
                m('input[type=checkbox]', {
                  checked: approvalForks.get(share.id) ?? false,
                  disabled: busy,
                  onchange: (event: Event) => {
                    approvalForks.set(share.id, (event.target as HTMLInputElement).checked);
                  },
                }),
                m('span', t('MANAGED_ALLOW_FORK')),
              ]),
              m('.managed-share-actions', [
                mayApprove && m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => act(share, 'approve', approvalForks.get(share.id) ?? false),
                }, t('MANAGED_APPROVE_SHARE')),
                mayAccept && m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => act(share, 'accept'),
                }, t('MANAGED_ACCEPT_SHARE')),
                mayDeny && m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => act(share, 'deny'),
                }, t('MANAGED_DENY_SHARE')),
                mayRevoke && m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => act(share, 'revoke'),
                }, t('MANAGED_REVOKE_SHARE')),
                mayFork && m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => act(share, 'fork'),
                }, t('MANAGED_FORK_RECEIVED_SCRIPT')),
              ]),
            ]);
          }))
          : m('p', t('MANAGED_NO_SHARES')),
        message && m('p[role=status]', message),
        error && m('p[role=alert]', error),
      ]);
    },
  };
};
