import m, { type FactoryComponent } from 'mithril';
import { createManagedCatalogueRevision, type ManagedTaxonomy } from '@crime-script/core/managed-catalogue';
import { CatalogueConflictError } from '@crime-script/core/managed-catalogue-client';
import {
  CatalogueHttpError,
  beginManagedCatalogueLogin,
  clearManagedCatalogueConnection,
  configureManagedCatalogue,
  getManagedCatalogueConnection,
  isMissingManagedCatalogue,
  publishManagedCatalogue,
  readManagedCatalogue,
} from '../services/managed-catalogue-session';
import type { DataModel } from '../models';
import { t } from '../services';
import { ManagedDocumentsPanel } from './managed-documents-panel';

const currentTaxonomy = (model: DataModel): ManagedTaxonomy => ({
  cast: model.cast,
  attributes: model.attributes,
  criminalThemes: model.criminalThemes,
  products: model.products,
  transports: model.transports,
  locations: model.locations,
  geoLocations: model.geoLocations,
  partners: model.partners,
});

const taxonomyNames: (keyof ManagedTaxonomy)[] = [
  'cast', 'attributes', 'criminalThemes', 'products', 'transports', 'locations', 'geoLocations', 'partners',
];

const taxonomyLabel = (name: keyof ManagedTaxonomy): string => {
  switch (name) {
    case 'cast': return String(t('CAST'));
    case 'attributes': return String(t('ATTRIBUTES'));
    case 'criminalThemes': return String(t('CRIMINAL_THEMES', 2));
    case 'products': return String(t('PRODUCTS', 2));
    case 'transports': return String(t('TRANSPORTS'));
    case 'locations': return String(t('LOCATIONS', 2));
    case 'geoLocations': return String(t('GEOLOCATIONS', 2));
    case 'partners': return String(t('PARTNERS'));
  }
};

export const ManagedCataloguePanel: FactoryComponent<{
  model: DataModel;
  mode: 'standalone' | 'managed';
  onModeChange: (mode: 'standalone' | 'managed') => void;
}> = () => {
  let platformUrl = '';
  let catalogue: Awaited<ReturnType<typeof readManagedCatalogue>>['catalogue'] | undefined;
  let createdAt: string | undefined;
  let expectedVersion: string | null | undefined;
  let version: string = crypto.randomUUID();
  let selectedManagedWorkspaceId = '';
  let busy = false;
  let error = '';
  let message = '';

  const run = async (action: () => Promise<void>) => {
    busy = true;
    error = '';
    message = '';
    try {
      await action();
    } catch (cause) {
      if (cause instanceof CatalogueHttpError && (cause.status === 401 || cause.status === 403)) {
        clearManagedCatalogueConnection();
        catalogue = undefined;
        createdAt = undefined;
        expectedVersion = undefined;
        selectedManagedWorkspaceId = '';
      }
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
      m.redraw();
    }
  };

  return {
    oninit: () => {
      platformUrl = getManagedCatalogueConnection()?.platformUrl ?? '';
    },
    view: ({ attrs: { model, mode, onModeChange } }) => {
      const connection = getManagedCatalogueConnection();
      const authenticated = connection?.authenticated ?? false;
      if (connection && platformUrl === '') platformUrl = connection.platformUrl;
      if (!authenticated && mode === 'managed') {
        catalogue = undefined;
        createdAt = undefined;
        expectedVersion = undefined;
      }
      const currentCatalogue = catalogue;
      const clearManagedContent = () => {
        catalogue = undefined;
        createdAt = undefined;
        expectedVersion = undefined;
      };
      const onCatalogueRead = (revision: NonNullable<typeof catalogue>, date: string) => {
        catalogue = revision;
        createdAt = date;
        expectedVersion = revision.catalogueVersion;
      };
      const onWorkspaceChange = (workspaceId: string) => {
        selectedManagedWorkspaceId = workspaceId;
        message = String(t('MANAGED_WORKSPACE_SWITCH_SIGN_IN'));
        error = '';
        clearManagedCatalogueConnection();
      };
      const onAuthorizationFailure = () => {
        error = String(t('MANAGED_WORKSPACE_ACCESS_REVOKED'));
        message = '';
      };

      return m('section.card.managed-catalogue-panel', [
        m('h3', t('MANAGED_CATALOGUE_TITLE')),
        m('p', t('CATALOGUE_MODE')),
        m('div[role=group][aria-label="Catalogue mode"]', [
          m('button[type=button].btn-flat', {
            'aria-pressed': mode === 'standalone',
            onclick: () => {
              onModeChange('standalone');
              clearManagedCatalogueConnection();
              clearManagedContent();
              selectedManagedWorkspaceId = '';
              error = '';
              message = '';
            },
          }, t('CATALOGUE_STANDALONE')),
          m('button[type=button].btn-flat', {
            'aria-pressed': mode === 'managed',
            onclick: () => {
              onModeChange('managed');
              error = '';
              message = '';
            },
          }, t('CATALOGUE_MANAGED')),
        ]),
        mode === 'standalone'
          ? m('p', t('CATALOGUE_STANDALONE_DESCRIPTION'))
          : m('.managed-catalogue-content', [
            m('p', t('CATALOGUE_MANAGED_DESCRIPTION')),
            m('label[for=managed-platform-url]', t('CATALOGUE_PLATFORM_URL')),
            m('input#managed-platform-url[type=url]', {
              value: platformUrl,
              disabled: busy || authenticated,
              oninput: (event: Event) => { platformUrl = (event.target as HTMLInputElement).value; },
              placeholder: 'https://platform.example/',
            }),
            !authenticated
              ? m('button[type=button].btn-flat', {
                disabled: busy || !platformUrl.trim(),
                onclick: () => void run(async () => {
                  await configureManagedCatalogue(platformUrl);
                  await beginManagedCatalogueLogin();
                }),
              }, connection ? t('CATALOGUE_SIGN_IN') : t('CATALOGUE_CONNECT'))
              : m('.managed-catalogue-actions', [
                m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => void run(async () => {
                  catalogue = undefined;
                  createdAt = undefined;
                  expectedVersion = undefined;
                    try {
                      const result = await readManagedCatalogue();
                      catalogue = result.catalogue;
                      createdAt = result.createdAt;
                      expectedVersion = result.catalogue.catalogueVersion;
                    } catch (cause) {
                      if (!isMissingManagedCatalogue(cause)) throw cause;
                      catalogue = undefined;
                      createdAt = undefined;
                      expectedVersion = null;
                      message = t('CATALOGUE_NOT_FOUND');
                    }
                  }),
                }, t('CATALOGUE_READ')),
                m('button[type=button].btn-flat', {
                  disabled: busy,
                  onclick: () => {
                    clearManagedCatalogueConnection();
                    clearManagedContent();
                    selectedManagedWorkspaceId = '';
                    onModeChange('standalone');
                    message = '';
                    error = '';
                  },
                }, t('CATALOGUE_SIGN_OUT')),
              ]),
            authenticated && [
              currentCatalogue && m('.managed-catalogue-current', [
                m('p', `${t('CATALOGUE_VERSION')}: ${currentCatalogue.catalogueVersion}`),
              createdAt && m('p', `${t('CATALOGUE_CREATED')}: ${createdAt}`),
                m('ul', taxonomyNames.map((name) => {
                  const items = currentCatalogue.taxonomy[name];
                  return m('li', m('details', [
                    m('summary', `${taxonomyLabel(name)}: ${items.length}`),
                  m('ul', items.map(({ id, label, description, synonyms }) => m('li', [
                    m('strong', label),
                    m('small', ` (${id})`),
                    description ? m('p', description) : null,
                    synonyms?.length ? m('p', synonyms.join(', ')) : null,
                  ]))),
                  ]));
                })),
            ]),
              expectedVersion === null && m('p', t('CATALOGUE_NOT_FOUND')),
              m('p', t('CATALOGUE_PUBLISH_HELP')),
              m('label[for=managed-catalogue-version]', t('CATALOGUE_VERSION')),
              m('input#managed-catalogue-version', {
                value: version,
                disabled: busy,
                oninput: (event: Event) => { version = (event.target as HTMLInputElement).value; },
              }),
              m('button[type=button].btn-flat', {
                  disabled: busy || expectedVersion === undefined || !version.trim() || version.trim() === expectedVersion,
                onclick: () => void run(async () => {
                  if (expectedVersion === undefined) throw new Error(t('CATALOGUE_READ_REQUIRED'));
                  const revision = createManagedCatalogueRevision(version.trim(), currentTaxonomy(model));
                  try {
                    const result = await publishManagedCatalogue(revision, expectedVersion);
                    catalogue = result.catalogue;
                    createdAt = result.createdAt;
                    expectedVersion = result.catalogue.catalogueVersion;
                    version = crypto.randomUUID();
                    message = t('CATALOGUE_PUBLISHED');
                  } catch (cause) {
                    if (cause instanceof CatalogueConflictError) {
                      expectedVersion = undefined;
                      error = cause.noStore ? String(t('CATALOGUE_CONFLICT')) : `${t('CATALOGUE_CONFLICT')} ${cause.message}`;
                      return;
                    }
                    throw cause;
                  }
                }),
              }, t('CATALOGUE_PUBLISH')),
              m(ManagedDocumentsPanel, {
                model,
                latestCatalogue: currentCatalogue,
                preferredWorkspaceId: selectedManagedWorkspaceId,
                onClearManagedContent: clearManagedContent,
                onCatalogueRead,
                onWorkspaceChange,
                onAuthorizationFailure,
              }),
            ],
          ]),
        message ? m('p[role=status]', message) : null,
        error ? m('p[role=alert]', error) : null,
      ]);
    },
  };
};
