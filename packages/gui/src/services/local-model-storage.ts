import type { DataModel } from '@crime-script/core/data-model';
import { createLocalProvider } from '../../../../artifacts/workspace-platform/packages/local/src/index.js';
import { prepareLoadedModel } from './prepare-loaded-model.ts';

const MODEL_KEY = 'CSS_MODEL';
const PREVIEW_MODEL_KEY = 'CSS_PREVIEW_MODEL';
const MIGRATION_BACKUP_KEY = 'CSS_MODEL_MIGRATION_BACKUP_V1';
const PROVIDER_KEYS: Record<string, string> = {
  'workspace-platform:data': 'CSS_WORKSPACE_PLATFORM_DATA',
  'workspace-platform:backup': 'CSS_WORKSPACE_PLATFORM_BACKUP',
  'workspace-platform:migration-backup': 'CSS_WORKSPACE_PLATFORM_MIGRATION_BACKUP',
};
const PROVIDER_KEY = PROVIDER_KEYS['workspace-platform:data'];
const WORKSPACE_ID = 'pax-standalone';
const PREVIEW_ID = 'pax-preview';

type ModelStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const canonicalJson = (data: string) => JSON.stringify(JSON.parse(data), (_key, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    : value
);

export const createLocalModelStorage = (storage: ModelStorage) => {
  const providerKey = (key: string) => {
    if (!Object.prototype.hasOwnProperty.call(PROVIDER_KEYS, key)) throw new Error(`Unknown workspace provider key: ${key}`);
    return PROVIDER_KEYS[key];
  };
  const provider = createLocalProvider({
    getItem: (key) => storage.getItem(providerKey(key)),
    setItem: (key, value) => storage.setItem(providerKey(key), value),
    removeItem: (key) => storage.removeItem(providerKey(key)),
  });
  const readProvider = () => {
    const data = provider.read();
    const model = data.workspaces.find((workspace) => workspace.id === WORKSPACE_ID);
    const preview = data.workspaces.find((workspace) => workspace.id === PREVIEW_ID);
    if (!model || data.workspaces.some((workspace) => workspace.id !== WORKSPACE_ID && workspace.id !== PREVIEW_ID) ||
      !model.content || typeof model.content !== 'object' || Array.isArray(model.content) ||
      (preview && typeof preview.content !== 'string')) {
      throw new Error('Invalid PAX workspace in local provider.');
    }
    return {
      model: JSON.stringify(model.content),
      preview: preview && typeof preview.content === 'string' ? preview.content : null,
    };
  };
  const readModel = () => {
    if (storage.getItem(PROVIDER_KEY) === null) return storage.getItem(MODEL_KEY);
    return readProvider().model;
  };
  const readPreview = () => storage.getItem(PROVIDER_KEY) === null
    ? storage.getItem(PREVIEW_MODEL_KEY)
    : readProvider().preview;
  const writeState = (data: string, preview: string | null) => {
    if (storage.getItem(PROVIDER_KEY) !== null) readModel();
    const content = JSON.parse(data);
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
      throw new Error('Invalid PAX workspace model.');
    }
    provider.write({
      schemaVersion: 1,
      workspaces: [
        { id: WORKSPACE_ID, name: 'PAX', version: 1, content },
        ...(preview === null ? [] : [{ id: PREVIEW_ID, name: 'PAX preview', version: 1, content: preview }]),
      ],
    });
  };
  const writePreview = (data: string) => {
    if (storage.getItem(PROVIDER_KEY) === null) storage.setItem(PREVIEW_MODEL_KEY, data);
    else writeState(readModel()!, data);
  };
  return {
    readModel,
    readPreview,
    writeModel: (data: string, preview = false) => {
      if (preview) writePreview(data);
      else {
        if (storage.getItem(PROVIDER_KEY) === null && storage.getItem(MODEL_KEY) !== null) {
          throw new Error('Legacy PAX model must be migrated before saving.');
        }
        writeState(data, readPreview());
      }
    },
    writeMigratedModel: (model: DataModel, source: string) => {
      const data = JSON.stringify(model);
      if (model.schemaVersion !== 3) throw new Error('Migrated crime-script model must use schema version 3.');
      prepareLoadedModel(source);
      const validated = prepareLoadedModel(data);
      if (validated.repairs.length || validated.labelRepairs.length ||
        validated.literatureRepairs.length || validated.removedReferences.length) {
        throw new Error('Migrated crime-script model requires further repair.');
      }
      const original = model.previewMode ? readPreview() : readModel();
      const migratingLegacy = !model.previewMode && storage.getItem(PROVIDER_KEY) === null && original !== null;
      const canonicalData = canonicalJson(data);
      let unchanged = false;
      if (original !== null) {
        try {
          unchanged = canonicalJson(original) === canonicalData;
        } catch {
          // Preserve invalid existing data before replacing it with a valid import.
        }
      }
      const sourceChanged = canonicalJson(source) !== canonicalData;
      if (sourceChanged || (original !== null && !unchanged) || migratingLegacy) {
        const rawBackup = storage.getItem(MIGRATION_BACKUP_KEY);
        const backup: unknown = rawBackup === null ? { schemaVersion: 1, entries: [] } : JSON.parse(rawBackup);
        if (!backup || typeof backup !== 'object' || !('schemaVersion' in backup) ||
          backup.schemaVersion !== 1 || !('entries' in backup) || !Array.isArray(backup.entries) ||
          backup.entries.some((entry: unknown) =>
            !entry || typeof entry !== 'object' || !('model' in entry) || !('preview' in entry) ||
            (entry.model !== null && typeof entry.model !== 'string') ||
            (entry.preview !== null && typeof entry.preview !== 'string'))) {
          throw new Error('Invalid crime-script migration backup; existing data was not replaced.');
        }
        const previousModel = readModel();
        const previousPreview = readPreview();
        const sourceLocation = source === previousModel ? 'model' : source === previousPreview ? 'preview' : 'source';
        backup.entries.push({
          model: previousModel,
          preview: previousPreview,
          source: sourceLocation === 'source' ? source : null,
          sourceLocation,
          sourceSchemaVersion: (JSON.parse(source) as { schemaVersion?: number }).schemaVersion ?? null,
          targetSchemaVersion: 3,
        });
        const backupData = JSON.stringify(backup);
        storage.setItem(MIGRATION_BACKUP_KEY, backupData);
        if (storage.getItem(MIGRATION_BACKUP_KEY) !== backupData) {
          throw new Error('Crime-script migration backup could not be verified.');
        }
      }
      if (model.previewMode) {
        if (!unchanged) writePreview(data);
      } else if (!unchanged || storage.getItem(PROVIDER_KEY) === null) {
        writeState(data, readPreview());
      }
    },
    commitPreview: (data: string) => {
      if (storage.getItem(PROVIDER_KEY) === null && storage.getItem(MODEL_KEY) !== null) {
        throw new Error('Legacy PAX model must be migrated before saving.');
      }
      writeState(data, null);
      storage.removeItem(PREVIEW_MODEL_KEY);
    },
    reset: () => {
      storage.removeItem(PROVIDER_KEY);
      storage.removeItem(PROVIDER_KEYS['workspace-platform:backup']);
      storage.removeItem(PROVIDER_KEYS['workspace-platform:migration-backup']);
      storage.removeItem(MODEL_KEY);
      storage.removeItem(PREVIEW_MODEL_KEY);
      storage.removeItem(MIGRATION_BACKUP_KEY);
    },
  };
};
