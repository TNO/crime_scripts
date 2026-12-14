import m, { type FactoryComponent } from 'mithril';
import {
  createManagedScriptRevision,
  managedScriptEditorModel,
  managedScriptRevisionFromServerContent,
  presentManagedRelatedScripts,
  type ManagedCatalogueRevision,
  type ManagedRelatedScript,
} from '@crime-script/core/managed-catalogue';
import {
  ManagedWorkspaceConflictError,
  ManagedWorkspaceHttpError,
  type ManagedWorkspaceDocument,
  type ManagedWorkspace,
} from '@crime-script/core/managed-workspace-client';
import { CatalogueHttpError } from '@crime-script/core/managed-catalogue-client';
import type { CrimeScript, DataModel, Labelled } from '@crime-script/core/data-model';
import {
  isMissingManagedCatalogue,
  listManagedWorkspaceDocuments,
  listManagedWorkspaces,
  publishManagedWorkspaceDocument,
  readManagedCatalogue,
  readManagedWorkspaceDocument,
  saveManagedWorkspaceDocument,
  clearManagedCatalogueConnection,
} from '../services/managed-catalogue-session';
import { CrimeScriptEditor } from './ui/crime-script-editor';
import { CrimeScriptViewer } from './ui/crime-script-viewer';
import { ManagedCollaborationPanel } from './managed-collaboration-panel';
import { clearUnavailableManagedDocument } from './managed-document-state';
import {
  probeManagedDocumentAccess,
  startManagedDocumentAccessWatcher,
} from './managed-document-revalidation';
import { t } from '../services';

type DocumentSummary = Omit<ManagedWorkspaceDocument, 'content'> & { label: string };
type ManagedScriptDocumentContent = {
  schemaVersion: 1;
  catalogueVersion: string;
  script: { id: string; label: string };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isManagedScriptDocument = (
  document: ManagedWorkspaceDocument
): document is ManagedWorkspaceDocument & { content: ManagedScriptDocumentContent } =>
  isRecord(document.content) && document.content.schemaVersion === 1
  && typeof document.content.catalogueVersion === 'string' && !!document.content.catalogueVersion.trim()
  && isRecord(document.content.script) && document.content.script.id === document.id
  && typeof document.content.script.label === 'string' && !!document.content.script.label.trim();

const labelFromContent = (document: ManagedWorkspaceDocument): string => {
  return isManagedScriptDocument(document) ? document.content.script.label : document.id;
};

const relatedTargetFromContent = (document: ManagedWorkspaceDocument): ManagedRelatedScript | undefined => {
  if (!isManagedScriptDocument(document)) return undefined;
  return { id: document.id, label: document.content.script.label };
};

const summary = (document: ManagedWorkspaceDocument): DocumentSummary => ({
  id: document.id,
  workspaceId: document.workspaceId,
  revision: document.revision,
  createdAt: document.createdAt,
  updatedAt: document.updatedAt,
  permission: document.permission,
  visibility: document.visibility,
  publishedRevision: document.publishedRevision,
  label: labelFromContent(document),
});

export const ManagedDocumentsPanel: FactoryComponent<{
  model: DataModel;
  latestCatalogue?: ManagedCatalogueRevision;
  preferredWorkspaceId: string;
  onClearManagedContent: () => void;
  onCatalogueRead: (catalogue: ManagedCatalogueRevision, createdAt: string) => void;
  onWorkspaceChange: (workspaceId: string) => void;
  onAuthorizationFailure: () => void;
}> = () => {
  let workspaces: ManagedWorkspace[] = [];
  let selectedWorkspaceId = '';
  let documents: DocumentSummary[] = [];
  let selectedDocument: DocumentSummary | undefined;
  let activeDocumentId = '';
  let activeRevision: number | null = null;
  let pinnedCatalogue: ManagedCatalogueRevision | undefined;
  let editorModel: DataModel | undefined;
  let relatedTargets: ManagedRelatedScript[] = [];
  let createScriptId = '';
  let editing = false;
  let dirty = false;
  let isNew = false;
  let conflict = false;
  let busy = false;
  let message = '';
  let error = '';
  let loadGeneration = 0;
  let mounted = true;
  let documentAccessWatcher: ReturnType<typeof startManagedDocumentAccessWatcher> | undefined;

  const stopDocumentAccessWatcher = () => {
    documentAccessWatcher?.stop();
    documentAccessWatcher = undefined;
  };

  const clearActiveDocument = () => {
    stopDocumentAccessWatcher();
    selectedDocument = undefined;
    activeDocumentId = '';
    activeRevision = null;
    pinnedCatalogue = undefined;
    editorModel = undefined;
    editing = false;
    dirty = false;
    isNew = false;
    conflict = false;
  };

  const clearWorkspaceContent = (onClearManagedContent: () => void) => {
    documents = [];
    relatedTargets = [];
    createScriptId = '';
    clearActiveDocument();
    onClearManagedContent();
  };

  const clearAllManagedContent = (onClearManagedContent: () => void) => {
    loadGeneration += 1;
    workspaces = [];
    selectedWorkspaceId = '';
    clearWorkspaceContent(onClearManagedContent);
  };

  const startDocumentAccessWatcher = (
    workspace: ManagedWorkspace,
    document: DocumentSummary,
    onClearManagedContent: () => void,
    onAuthorizationFailure: () => void,
  ) => {
    stopDocumentAccessWatcher();
    const isCurrent = () => mounted
      && selectedWorkspaceId === workspace.id
      && activeDocumentId === document.id;
    documentAccessWatcher = startManagedDocumentAccessWatcher(
      async () => {
        const result = await probeManagedDocumentAccess(
          () => readManagedWorkspaceDocument(workspace.id, document.id, document.visibility),
          listManagedWorkspaces,
          workspace.id,
        );
        if (result === 'available' && isCurrent() && error) {
          error = '';
          m.redraw();
        }
        return result;
      },
      {
        onDocumentUnavailable: () => {
          if (!isCurrent()) return;
          documents = documents.filter(({ id }) => id !== document.id);
          relatedTargets = relatedTargets.filter(({ id }) => id !== document.id);
          clearActiveDocument();
          onClearManagedContent();
          error = String(t('MANAGED_DOCUMENT_UNAVAILABLE'));
          m.redraw();
        },
        onWorkspaceUnavailable: () => {
          if (!isCurrent()) return;
          clearManagedCatalogueConnection();
          clearAllManagedContent(onClearManagedContent);
          onAuthorizationFailure();
          error = String(t('MANAGED_WORKSPACE_ACCESS_REVOKED'));
          m.redraw();
        },
        onError: (cause) => {
          if (!isCurrent()) return;
          error = cause instanceof Error ? cause.message : String(cause);
          m.redraw();
        },
      },
    );
  };

  const ensureWorkspaceAccess = async (
    workspaceId: string,
    onClearManagedContent: () => void,
    onAuthorizationFailure: () => void
  ): Promise<void> => {
    const currentWorkspaces = await listManagedWorkspaces();
    if (currentWorkspaces.some(({ id }) => id === workspaceId)) return;
    clearManagedCatalogueConnection();
    clearAllManagedContent(onClearManagedContent);
    onAuthorizationFailure();
    throw new Error(String(t('MANAGED_WORKSPACE_ACCESS_REVOKED')));
  };

  const run = async (
    action: () => Promise<void>,
    onClearManagedContent: () => void,
    onAuthorizationFailure: () => void
  ): Promise<void> => {
    busy = true;
    message = '';
    error = '';
    try {
      await action();
    } catch (cause) {
      if ((cause instanceof ManagedWorkspaceHttpError || cause instanceof CatalogueHttpError)
        && (cause.status === 401 || cause.status === 403)) {
        clearManagedCatalogueConnection();
        clearAllManagedContent(onClearManagedContent);
        onAuthorizationFailure();
      }
      if (cause instanceof ManagedWorkspaceConflictError) {
        conflict = true;
        error = String(t('MANAGED_DOCUMENT_CONFLICT'));
      } else {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      busy = false;
      m.redraw();
    }
  };

  const loadWorkspace = async (
    workspace: ManagedWorkspace,
    onClearManagedContent: () => void,
    onCatalogueRead: (catalogue: ManagedCatalogueRevision, createdAt: string) => void,
    onAuthorizationFailure: () => void
  ): Promise<void> => {
    const generation = ++loadGeneration;
    selectedWorkspaceId = workspace.id;
    clearWorkspaceContent(onClearManagedContent);
    await run(async () => {
      const currentCatalogue = await readManagedCatalogue().catch((cause) => {
        if (isMissingManagedCatalogue(cause)) return undefined;
        throw cause;
      });
      const documentsByWorkspace = await Promise.all(workspaces.map((item) =>
        listManagedWorkspaceDocuments(item.id, item.role !== 'admin').catch((cause) => {
          if (cause instanceof ManagedWorkspaceHttpError && cause.status === 404) {
            clearManagedCatalogueConnection();
            clearAllManagedContent(onClearManagedContent);
            onAuthorizationFailure();
            throw new Error(String(t('MANAGED_WORKSPACE_ACCESS_REVOKED')), { cause });
          }
          throw cause;
        })
      ));
      if (generation !== loadGeneration || selectedWorkspaceId !== workspace.id) return;
      if (currentCatalogue) onCatalogueRead(currentCatalogue.catalogue, currentCatalogue.createdAt);
      const currentDocs = documentsByWorkspace[workspaces.findIndex(({ id }) => id === workspace.id)] ?? [];
      documents = currentDocs.filter(isManagedScriptDocument).map(summary);
      const targets = new Map<string, ManagedRelatedScript>();
      documentsByWorkspace.flat().forEach((document) => {
        const target = relatedTargetFromContent(document);
        if (target && !targets.has(target.id)) targets.set(target.id, target);
      });
      relatedTargets = [...targets.values()];
      if (workspaces.length > 0 && !currentCatalogue) message = String(t('MANAGED_CATALOGUE_REQUIRED'));
    }, onClearManagedContent, onAuthorizationFailure);
  };

  const loadWorkspaces = async (
    onClearManagedContent: () => void,
    onCatalogueRead: (catalogue: ManagedCatalogueRevision, createdAt: string) => void,
    preferredWorkspaceId: string,
    onAuthorizationFailure: () => void
  ) => {
    await run(async () => {
      const next = await listManagedWorkspaces();
      if (selectedWorkspaceId && !next.some(({ id }) => id === selectedWorkspaceId)) {
        clearManagedCatalogueConnection();
        clearAllManagedContent(onClearManagedContent);
        onAuthorizationFailure();
        throw new Error(String(t('MANAGED_WORKSPACE_ACCESS_REVOKED')));
      }
      const currentRole = workspaces.find(({ id }) => id === selectedWorkspaceId)?.role;
      const refreshedRole = next.find(({ id }) => id === selectedWorkspaceId)?.role;
      if (currentRole && refreshedRole && currentRole !== refreshedRole) {
        clearManagedCatalogueConnection();
        clearAllManagedContent(onClearManagedContent);
        onAuthorizationFailure();
        throw new Error(String(t('MANAGED_WORKSPACE_ACCESS_REVOKED')));
      }
      workspaces = next;
      if (!next.length) {
        clearWorkspaceContent(onClearManagedContent);
        message = String(t('MANAGED_NO_WORKSPACES'));
        return;
      }
      const selected = next.find(({ id }) => id === preferredWorkspaceId)
        ?? next.find(({ id }) => id === selectedWorkspaceId)
        ?? next[0];
      await loadWorkspace(selected, onClearManagedContent, onCatalogueRead, onAuthorizationFailure);
    }, onClearManagedContent, onAuthorizationFailure);
  };

  const loadDocument = async (
    document: DocumentSummary,
    onClearManagedContent: () => void,
    onAuthorizationFailure: () => void,
    confirmDiscard = true
  ) => {
    if (dirty && confirmDiscard && !window.confirm(String(t('MANAGED_DISCARD_EDITS')))) return;
    clearActiveDocument();
    selectedDocument = document;
    activeDocumentId = document.id;
    const generation = loadGeneration;
    await run(async () => {
      const workspace = workspaces.find(({ id }) => id === selectedWorkspaceId);
      if (!workspace) throw new Error(String(t('MANAGED_SELECT_WORKSPACE')));
      const serverDocument = await readManagedWorkspaceDocument(
        workspace.id,
        document.id,
        document.visibility
      ).catch((cause) => {
        if (cause instanceof ManagedWorkspaceHttpError && cause.status === 404) {
          return ensureWorkspaceAccess(workspace.id, onClearManagedContent, onAuthorizationFailure).then(() => {
            clearActiveDocument();
            throw new Error(String(t('MANAGED_DOCUMENT_UNAVAILABLE')), { cause });
          });
        }
        throw cause;
      });
      if (!isRecord(serverDocument.content) || typeof serverDocument.content.catalogueVersion !== 'string'
        || !serverDocument.content.catalogueVersion.trim()) {
        throw new Error(String(t('MANAGED_DOCUMENT_INVALID')));
      }
      const catalogue = await readManagedCatalogue(serverDocument.content.catalogueVersion).catch(async (cause) => {
        if (cause instanceof CatalogueHttpError && cause.status === 404) {
          await ensureWorkspaceAccess(workspace.id, onClearManagedContent, onAuthorizationFailure);
          clearActiveDocument();
          throw new Error(String(t('MANAGED_DOCUMENT_INVALID')), { cause });
        }
        throw cause;
      });
      const revision = managedScriptRevisionFromServerContent(catalogue.catalogue, serverDocument.content);
      if (revision.script.id !== serverDocument.id) throw new Error(String(t('MANAGED_DOCUMENT_ID_MISMATCH')));
      if (!mounted || generation !== loadGeneration
        || selectedWorkspaceId !== workspace.id || activeDocumentId !== document.id) return;
      pinnedCatalogue = catalogue.catalogue;
      activeRevision = serverDocument.revision;
      editorModel = managedScriptEditorModel(catalogue.catalogue, revision);
      editing = false;
      dirty = false;
      isNew = false;
      conflict = false;
      startDocumentAccessWatcher(workspace, document, onClearManagedContent, onAuthorizationFailure);
    }, onClearManagedContent, onAuthorizationFailure);
  };

  return {
    oninit: ({ attrs: {
      onClearManagedContent, onCatalogueRead, preferredWorkspaceId, onAuthorizationFailure,
    } }) => {
      void loadWorkspaces(onClearManagedContent, onCatalogueRead, preferredWorkspaceId, onAuthorizationFailure);
    },
    onremove: () => {
      mounted = false;
      loadGeneration++;
      stopDocumentAccessWatcher();
    },
    view: ({ attrs: {
      model, latestCatalogue, preferredWorkspaceId, onClearManagedContent, onCatalogueRead, onWorkspaceChange,
      onAuthorizationFailure,
    } }) => {
      const workspace = workspaces.find(({ id }) => id === selectedWorkspaceId);
      const handleAuthorizationFailure = () => {
        clearAllManagedContent(onClearManagedContent);
        onAuthorizationFailure();
      };
      const currentDocument = selectedDocument;
      const activeScript = editorModel?.crimeScripts[0];
      const canCreate = workspace && ['owner', 'admin', 'editor'].includes(workspace.role);
      const canPublish = workspace && (workspace.role === 'owner' || workspace.role === 'admin');
      const canManage = Boolean(workspace && ['owner', 'admin'].includes(workspace.role));
      const canEdit = Boolean(isNew || selectedDocument?.permission === 'edit');
      const availableIds = new Set(documents.map(({ id }) => id));
      const relatedIds = activeScript?.stages.flatMap((scene) =>
        scene.variants.flatMap((variant) => variant.activities.flatMap((activity) => activity.relatedScriptIds ?? []))
      ) ?? [];
      const related = presentManagedRelatedScripts([...new Set(relatedIds)], relatedTargets);

      const updateEditor = (
        type: 'crimeScript' | 'cast' | 'attributes' | 'transports' | 'locations',
        option: Labelled
      ) => {
        if (!editorModel) return;
        if (type === 'crimeScript') editorModel.crimeScripts = [option as CrimeScript];
        else {
          switch (type) {
            case 'cast':
              editorModel.cast = [option as DataModel['cast'][number], ...editorModel.cast.filter(({ id }) => id !== option.id)];
              break;
            case 'attributes':
              editorModel.attributes = [option as DataModel['attributes'][number], ...editorModel.attributes.filter(({ id }) => id !== option.id)];
              break;
            case 'transports':
              editorModel.transports = [option as DataModel['transports'][number], ...editorModel.transports.filter(({ id }) => id !== option.id)];
              break;
            case 'locations':
              editorModel.locations = [option as DataModel['locations'][number], ...editorModel.locations.filter(({ id }) => id !== option.id)];
              break;
          }
        }
        dirty = true;
        conflict = false;
      };

      const refreshDocuments = async () => {
        if (!workspace) return;
        const refreshed = await listManagedWorkspaceDocuments(workspace.id, workspace.role !== 'admin');
        if (selectedWorkspaceId !== workspace.id) return;
        documents = refreshed.filter(isManagedScriptDocument).map(summary);
        const targets = new Map<string, ManagedRelatedScript>();
        refreshed.forEach((item) => {
          const target = relatedTargetFromContent(item);
          if (target) targets.set(target.id, target);
        });
        relatedTargets = [...targets.values()];
        const activeDocumentUnavailable = clearUnavailableManagedDocument(
          documents,
          activeDocumentId,
          clearActiveDocument,
          onClearManagedContent,
        );
        if (!activeDocumentUnavailable) {
          selectedDocument = documents.find(({ id }) => id === activeDocumentId);
        }
      };

      return m('section.card.managed-documents-panel', [
        m('h3', t('MANAGED_DOCUMENTS_TITLE')),
        m('p', t('MANAGED_DOCUMENTS_HELP')),
        m('button[type=button].btn-flat', {
          disabled: busy,
          onclick: () => void loadWorkspaces(
            onClearManagedContent, onCatalogueRead, preferredWorkspaceId, onAuthorizationFailure
          ),
        }, t('MANAGED_REFRESH_WORKSPACES')),
        workspaces.length
          ? m('label', [
            m('span', t('MANAGED_WORKSPACE')),
            m('select.browser-default', {
              value: selectedWorkspaceId,
              disabled: busy,
              onchange: (event: Event) => {
                const next = workspaces.find(({ id }) => id === (event.target as HTMLSelectElement).value);
                if (next) {
                  selectedWorkspaceId = next.id;
                  clearWorkspaceContent(onClearManagedContent);
                  onWorkspaceChange(next.id);
                }
              },
            }, workspaces.map(({ id, name }) => m('option', { value: id }, name || id))),
          ])
          : null,
        workspace && [
          m('label', [
            m('span', t('MANAGED_DOCUMENT')),
            m('select.browser-default', {
              value: selectedDocument?.id ?? '',
              disabled: busy,
              onchange: (event: Event) => {
                const next = documents.find(({ id }) => id === (event.target as HTMLSelectElement).value);
                if (next) void loadDocument(next, onClearManagedContent, onAuthorizationFailure);
                else clearActiveDocument();
              },
            }, [
              m('option', { value: '' }, t('MANAGED_SELECT_DOCUMENT')),
              ...documents.map((document) =>
                m('option', { value: document.id }, `${document.label} · ${document.id}`)
              ),
            ]),
          ]),
          canCreate && latestCatalogue && m('.managed-document-create', [
            m('label', [
              m('span', t('MANAGED_CREATE_FROM_LOCAL')),
              m('select.browser-default', {
                value: createScriptId,
                disabled: busy,
                onchange: (event: Event) => { createScriptId = (event.target as HTMLSelectElement).value; },
              }, [
                m('option', { value: '' }, t('MANAGED_SELECT_LOCAL_SCRIPT')),
                ...model.crimeScripts.map((script) =>
                  m('option', { value: script.id, disabled: availableIds.has(script.id) }, `${script.label} · ${script.id}`)
                ),
              ]),
            ]),
            m('button[type=button].btn-flat', {
              disabled: busy || !createScriptId || availableIds.has(createScriptId),
              onclick: () => void run(async () => {
                const source = model.crimeScripts.find(({ id }) => id === createScriptId);
                if (!source) return;
                const currentCatalogue = await readManagedCatalogue();
                onCatalogueRead(currentCatalogue.catalogue, currentCatalogue.createdAt);
                const revision = createManagedScriptRevision(currentCatalogue.catalogue, source);
                pinnedCatalogue = currentCatalogue.catalogue;
                editorModel = managedScriptEditorModel(currentCatalogue.catalogue, revision);
                activeDocumentId = source.id;
                activeRevision = null;
                selectedDocument = undefined;
                editing = true;
                dirty = true;
                isNew = true;
                conflict = false;
                error = '';
                message = '';
              }, onClearManagedContent, onAuthorizationFailure),
            }, t('MANAGED_CREATE_DOCUMENT')),
          ]),
          selectedDocument && m('.managed-document-meta', [
            m('p', `${t('MANAGED_REVISION')}: ${activeRevision ?? selectedDocument.revision}`),
            m('p', `${t('CATALOGUE_VERSION')}: ${pinnedCatalogue?.catalogueVersion ?? ''}`),
            m('p', `${t('MANAGED_CLASSIFICATION')}: ${activeScript?.classification ?? ''}`),
          ]),
          activeScript && editorModel && [
            m('.right-align.managed-document-actions', [
              canEdit && !editing && m('button[type=button].btn-flat', {
                disabled: busy || conflict,
                onclick: () => { editing = true; dirty = false; },
              }, t('EDIT_SCRIPT')),
              editing && m('button[type=button].btn-flat', {
                disabled: busy || !dirty || conflict,
                onclick: () => void run(async () => {
                  const workspace = workspaces.find(({ id }) => id === selectedWorkspaceId);
                  if (!workspace || !pinnedCatalogue) throw new Error(String(t('MANAGED_CATALOGUE_REQUIRED')));
                  const script = editorModel!.crimeScripts[0];
                  if (script.id !== activeDocumentId) throw new Error(String(t('MANAGED_DOCUMENT_ID_MISMATCH')));
                  script.updated = Date.now();
                  const revision = createManagedScriptRevision(pinnedCatalogue, script);
                  const saved = await saveManagedWorkspaceDocument(
                    workspace.id,
                    activeDocumentId,
                    activeRevision,
                    revision
                  );
                  activeRevision = saved.revision;
                  dirty = false;
                  editing = false;
                  isNew = false;
                  const savedSummary: DocumentSummary = {
                    id: saved.id,
                    workspaceId: saved.workspaceId,
                    revision: saved.revision,
                    createdAt: saved.createdAt,
                    updatedAt: saved.updatedAt,
                    permission: 'edit',
                    visibility: 'draft',
                    publishedRevision: selectedDocument?.publishedRevision ?? null,
                    label: script.label,
                  };
                  documents = [...documents.filter((item) => item.id !== saved.id), savedSummary];
                  selectedDocument = documents.find(({ id }) => id === saved.id);
                  message = String(t('MANAGED_DOCUMENT_SAVED'));
                }, onClearManagedContent, onAuthorizationFailure),
              }, t('SAVE_SCRIPT')),
              editing && m('button[type=button].btn-flat', {
                disabled: busy,
                onclick: () => {
                  if (isNew) clearActiveDocument();
                  else if (selectedDocument) {
                    void loadDocument(selectedDocument, onClearManagedContent, onAuthorizationFailure, false);
                  }
                },
              }, t('CANCEL')),
              currentDocument && currentDocument.visibility !== 'received'
                && !editing && canPublish && activeRevision !== null &&
                m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => void run(async () => {
                    const workspace = workspaces.find(({ id }) => id === selectedWorkspaceId);
                    if (!workspace || dirty) return;
                    const revision = currentDocument.publishedRevision === activeRevision ? null : activeRevision;
                    await publishManagedWorkspaceDocument(workspace.id, currentDocument.id, revision);
                    documents = documents.map((item) => item.id === currentDocument.id
                      ? { ...item, publishedRevision: revision }
                      : item);
                    selectedDocument = documents.find(({ id }) => id === activeDocumentId);
                    message = String(t(revision === null ? 'MANAGED_DOCUMENT_WITHDRAWN' : 'MANAGED_DOCUMENT_PUBLISHED'));
                  }, onClearManagedContent, onAuthorizationFailure),
                }, currentDocument.publishedRevision === activeRevision
                  ? t('MANAGED_WITHDRAW_PUBLICATION')
                  : t('MANAGED_PUBLISH_DOCUMENT')),
              selectedDocument && !editing && m('button[type=button].btn-flat', {
                disabled: busy,
                onclick: () => {
                  if (selectedDocument) {
                    void loadDocument(selectedDocument, onClearManagedContent, onAuthorizationFailure);
                  }
                },
              }, t('MANAGED_RELOAD_DOCUMENT')),
            ]),
            conflict && m('p[role=alert]', t('MANAGED_DOCUMENT_CONFLICT')),
            editing
              ? m(CrimeScriptEditor, {
                key: activeDocumentId,
                crimeScript: activeScript,
                model: editorModel,
                scriptMode: activeScript.classification,
                update: updateEditor,
              })
              : m(CrimeScriptViewer, {
                key: activeDocumentId,
                crimeScript: activeScript,
                cast: editorModel.cast,
                attributes: editorModel.attributes,
                transports: editorModel.transports,
                locations: editorModel.locations,
                geoLocations: editorModel.geoLocations,
                criminalThemes: editorModel.criminalThemes,
                products: editorModel.products,
                partners: editorModel.partners,
                update: () => {},
                model: editorModel,
                scriptMode: activeScript.classification,
              }),
            related.length > 0 && m('.managed-related-scripts', [
              m('h4', t('MANAGED_RELATED_SCRIPTS')),
              m('ul', related.map((target, index) => m('li', { key: index },
                target.status === 'available' ? target.label : t('MANAGED_TARGET_UNAVAILABLE')
              ))),
            ]),
            canManage && currentDocument && workspace && m(ManagedCollaborationPanel, {
              key: `${workspace.id}:${currentDocument.id}`,
              workspace,
              document: currentDocument,
              onAuthorizationFailure: handleAuthorizationFailure,
              onDocumentsChanged: refreshDocuments,
            }),
          ],
        ],
        message ? m('p[role=status]', message) : null,
        error ? m('p[role=alert]', error) : null,
        conflict && !error ? m('p[role=alert]', t('MANAGED_DOCUMENT_CONFLICT')) : null,
      ]);
    },
  };
};
