import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createLocalModelStorage } from '../src/services/local-model-storage.ts';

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
