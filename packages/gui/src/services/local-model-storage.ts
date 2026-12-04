import type { DataModel } from '@crime-script/core/data-model';
import { prepareLoadedModel } from './prepare-loaded-model.ts';

const MODEL_KEY = 'CSS_MODEL';
const PREVIEW_MODEL_KEY = 'CSS_PREVIEW_MODEL';
const MIGRATION_BACKUP_KEY = 'CSS_MODEL_MIGRATION_BACKUP_V1';

type ModelStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const canonicalJson = (data: string) => JSON.stringify(JSON.parse(data), (_key, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    : value
);

export const createLocalModelStorage = (storage: ModelStorage) => ({
  readModel: () => storage.getItem(MODEL_KEY),
  readPreview: () => storage.getItem(PREVIEW_MODEL_KEY),
  writeModel: (data: string, preview = false) =>
    storage.setItem(preview ? PREVIEW_MODEL_KEY : MODEL_KEY, data),
  writeMigratedModel: (model: DataModel, source: string) => {
    const data = JSON.stringify(model);
    if (model.schemaVersion !== 3) throw new Error('Migrated crime-script model must use schema version 3.');
    prepareLoadedModel(source);
    const validated = prepareLoadedModel(data);
    if (validated.repairs.length || validated.labelRepairs.length ||
      validated.literatureRepairs.length || validated.removedReferences.length) {
      throw new Error('Migrated crime-script model requires further repair.');
    }
    const target = model.previewMode ? PREVIEW_MODEL_KEY : MODEL_KEY;
    const original = storage.getItem(target);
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
    if (sourceChanged || (original !== null && !unchanged)) {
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
      const previousModel = storage.getItem(MODEL_KEY);
      const previousPreview = storage.getItem(PREVIEW_MODEL_KEY);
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
    if (!unchanged) storage.setItem(target, data);
  },
  commitPreview: (data: string) => {
    storage.setItem(MODEL_KEY, data);
    storage.removeItem(PREVIEW_MODEL_KEY);
  },
  reset: () => {
    storage.removeItem(MODEL_KEY);
    storage.removeItem(PREVIEW_MODEL_KEY);
    storage.removeItem(MIGRATION_BACKUP_KEY);
  },
});
