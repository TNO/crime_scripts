import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createLocalModelStorage } from '../src/services/local-model-storage.ts';
import { prepareLoadedModel } from '../src/services/prepare-loaded-model.ts';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
};

test('existing standalone data and preview round-trip using only local storage', () => {
  const storage = memoryStorage();
  const model = readFileSync('public/starter-bundles/nl.json', 'utf8');
  const preview = JSON.stringify({ previewMode: true, crimeScripts: [{ id: 'preview', label: 'Preview' }] });
  storage.setItem('CSS_MODEL', model);
  storage.setItem('CSS_PREVIEW_MODEL', preview);
  const workspace = createLocalModelStorage(storage);

  assert.equal(workspace.readModel(), model);
  assert.equal(workspace.readPreview(), preview);
  workspace.writeModel(model);
  workspace.writeModel(preview, true);
  assert.equal(storage.getItem('CSS_MODEL'), model);
  assert.equal(storage.getItem('CSS_PREVIEW_MODEL'), preview);
});

test('a successful preview merge replaces the model and clears only the preview', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', 'original');
  storage.setItem('CSS_PREVIEW_MODEL', 'preview');
  const workspace = createLocalModelStorage(storage);

  workspace.commitPreview('merged');
  assert.equal(workspace.readModel(), 'merged');
  assert.equal(workspace.readPreview(), null);
});

test('a failed preview merge leaves both original documents intact', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', 'original');
  storage.setItem('CSS_PREVIEW_MODEL', 'preview');
  const workspace = createLocalModelStorage({
    ...storage,
    setItem: () => { throw new Error('storage full'); },
  });

  assert.throws(() => workspace.commitPreview('merged'), /storage full/);
  assert.equal(storage.getItem('CSS_MODEL'), 'original');
  assert.equal(storage.getItem('CSS_PREVIEW_MODEL'), 'preview');
});

test('reset removes both models without deleting unrelated preferences', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', 'original');
  storage.setItem('CSS_PREVIEW_MODEL', 'preview');
  storage.setItem('CSS_LANGUAGE', 'nl');
  createLocalModelStorage(storage).reset();
  assert.equal(storage.getItem('CSS_MODEL'), null);
  assert.equal(storage.getItem('CSS_PREVIEW_MODEL'), null);
  assert.equal(storage.getItem('CSS_LANGUAGE'), 'nl');
});

test('migration validates and preserves the exact model and preview before replacement', () => {
  const storage = memoryStorage();
  const original = readFileSync('public/starter-bundles/nl.json', 'utf8');
  const preview = JSON.stringify({ previewMode: true, crimeScripts: [{ id: 'preview', label: 'Preview' }] });
  storage.setItem('CSS_MODEL', original);
  storage.setItem('CSS_PREVIEW_MODEL', preview);
  const workspace = createLocalModelStorage(storage);
  const prepared = prepareLoadedModel(original);
  workspace.writeMigratedModel(prepared.model, original);
  const backup = JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!);
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.entries[0].model, original);
  assert.equal(backup.entries[0].preview, preview);
  assert.equal(backup.entries[0].source, null);
  assert.equal(backup.entries[0].sourceLocation, 'model');
  assert.equal(backup.entries[0].targetSchemaVersion, 3);
  assert.equal(JSON.parse(workspace.readModel()!).schemaVersion, 3);
  assert.equal(workspace.readPreview(), preview);
});

test('invalid or unsupported models cannot replace stored data', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', '{"crimeScripts":[]}');
  const workspace = createLocalModelStorage(storage);
  for (const invalid of ['{"crimeScripts":"invalid"}', '{"schemaVersion":4,"crimeScripts":[]}']) {
    assert.throws(() => prepareLoadedModel(invalid));
    assert.throws(() => workspace.writeMigratedModel(JSON.parse(invalid), invalid));
    assert.equal(workspace.readModel(), '{"crimeScripts":[]}');
    assert.equal(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1'), null);
  }
});

test('a backup that cannot be read back prevents model replacement', () => {
  const storage = memoryStorage();
  const original = '{"crimeScripts":[]}';
  storage.setItem('CSS_MODEL', original);
  const workspace = createLocalModelStorage({
    ...storage,
    setItem: (key, value) => {
      if (key !== 'CSS_MODEL_MIGRATION_BACKUP_V1') storage.setItem(key, value);
    },
  });
  assert.throws(() => workspace.writeMigratedModel(prepareLoadedModel(original).model, original), /backup could not be verified/);
  assert.equal(workspace.readModel(), original);
});

test('a failed migration backup prevents replacing the stored model', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', '{"crimeScripts":[]}');
  const workspace = createLocalModelStorage({
    ...storage,
    setItem: (key, value) => {
      if (key === 'CSS_MODEL_MIGRATION_BACKUP_V1') throw new Error('storage full');
      storage.setItem(key, value);
    },
  });
  const prepared = prepareLoadedModel('{"crimeScripts":[]}');
  assert.throws(() => workspace.writeMigratedModel(prepared.model, '{"crimeScripts":[]}'), /storage full/);
  assert.equal(workspace.readModel(), '{"crimeScripts":[]}');
});

test('a failed model write retains the migration backup and both original documents', () => {
  const storage = memoryStorage();
  const original = '{"crimeScripts":[]}';
  storage.setItem('CSS_MODEL', original);
  storage.setItem('CSS_PREVIEW_MODEL', 'preview');
  const workspace = createLocalModelStorage({
    ...storage,
    setItem: (key, value) => {
      if (key === 'CSS_MODEL') throw new Error('storage full');
      storage.setItem(key, value);
    },
  });
  assert.throws(() => workspace.writeMigratedModel(prepareLoadedModel(original).model, original), /storage full/);
  assert.equal(workspace.readModel(), original);
  assert.equal(workspace.readPreview(), 'preview');
  assert.equal(JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!).entries[0].model, original);
});

test('an imported legacy source is backed up even with no existing workspace', () => {
  const storage = memoryStorage();
  const source = '{"crimeScripts":[]}';
  const workspace = createLocalModelStorage(storage);
  workspace.writeMigratedModel(prepareLoadedModel(source).model, source);
  const entry = JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!).entries[0];
  assert.equal(entry.model, null);
  assert.equal(entry.source, source);
  assert.equal(entry.sourceLocation, 'source');
});

test('a preview import backs up the old preview without changing the main model', () => {
  const storage = memoryStorage();
  storage.setItem('CSS_MODEL', 'main');
  storage.setItem('CSS_PREVIEW_MODEL', 'old preview');
  const source = '{"previewMode":true,"crimeScripts":[]}';
  const workspace = createLocalModelStorage(storage);
  workspace.writeMigratedModel(prepareLoadedModel(source).model, source);
  const entry = JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!).entries[0];
  assert.equal(entry.model, 'main');
  assert.equal(entry.preview, 'old preview');
  assert.equal(workspace.readModel(), 'main');
  assert.equal(JSON.parse(workspace.readPreview()!).previewMode, true);
});

test('later migrations retain earlier backups and reset clears them', () => {
  const storage = memoryStorage();
  const first = '{"crimeScripts":[]}';
  storage.setItem('CSS_MODEL', first);
  const workspace = createLocalModelStorage(storage);
  workspace.writeMigratedModel(prepareLoadedModel(first).model, first);
  const second = '{"crimeScripts":[],"version":12}';
  workspace.writeMigratedModel(prepareLoadedModel(second).model, second);
  const entries = JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!).entries;
  assert.equal(entries.length, 2);
  assert.equal(entries[0].model, first);
  assert.equal(entries[0].sourceLocation, 'model');
  assert.equal(entries[1].source, second);
  workspace.reset();
  assert.equal(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1'), null);
});

test('reloading an unchanged migrated model does not add another backup', () => {
  const storage = memoryStorage();
  const source = '{"crimeScripts":[]}';
  const workspace = createLocalModelStorage(storage);
  workspace.writeMigratedModel(prepareLoadedModel(source).model, source);
  const current = workspace.readModel()!;
  workspace.writeMigratedModel(prepareLoadedModel(current).model, current);
  assert.equal(JSON.parse(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1')!).entries.length, 1);
});

test('an invalid backup is not overwritten during a migration', () => {
  const storage = memoryStorage();
  const original = '{"crimeScripts":[]}';
  storage.setItem('CSS_MODEL', original);
  storage.setItem('CSS_MODEL_MIGRATION_BACKUP_V1', '{"schemaVersion":2,"entries":[]}');
  const workspace = createLocalModelStorage(storage);
  assert.throws(() => workspace.writeMigratedModel(prepareLoadedModel(original).model, original), /Invalid.*backup/);
  assert.equal(workspace.readModel(), original);
  assert.equal(storage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1'), '{"schemaVersion":2,"entries":[]}');
});
