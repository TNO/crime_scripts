import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDataModel } from '../src/model-normalization.ts';
import { importStandaloneScript } from '../src/starter-library.ts';

test('standalone import remaps activity parent references after global ID collisions', () => {
  const current = normalizeDataModel({
    crimeScripts: [],
    cast: [{ id: 'parent-activity', label: 'Existing taxonomy collision' }],
  });

  test('standalone import remaps criminal-theme references after taxonomy ID collisions', () => {
    const current = normalizeDataModel({
      crimeScripts: [],
      criminalThemes: [{ id: 'shared-theme', label: 'Existing theme' }],
    });
    const imported = normalizeDataModel({
      crimeScripts: [{
        id: 'script',
        label: 'Script',
        criminalThemeIds: ['shared-theme'],
        productIds: [],
        stages: [],
      }],
      criminalThemes: [{ id: 'shared-theme', label: 'Imported theme' }],
    });

    const result = importStandaloneScript(current, imported);
    const script = result.crimeScripts[0];

    assert.notEqual(script.criminalThemeIds[0], 'shared-theme');
    assert.equal(result.criminalThemes.find(({ id }) => id === script.criminalThemeIds[0])?.label, 'Imported theme');
  });
  const imported = normalizeDataModel({
    crimeScripts: [{
      id: 'script',
      scriptFamilyId: 'script',
      classification: 'public',
      label: 'Script',
      owner: '',
      updated: 1,
      reviewer: [],
      status: 1,
      literature: [],
      stages: [{
        id: 'stage',
        label: 'Stage',
        selectedVariantId: 'variant',
        variants: [{
          id: 'variant',
          label: 'Variant',
          activities: [
            { id: 'parent-activity', label: 'Parent', type: 0 },
            { id: 'child-activity', label: 'Child', type: 0, parentId: 'parent-activity' },
          ],
          conditions: [],
          opportunities: [],
          indicators: [],
          measures: [],
        }],
      }],
      tracks: [],
      productIds: [],
      geoLocationIds: [],
      language: 'en',
    }],
  });

  const result = importStandaloneScript(current, imported);
  const activities = result.crimeScripts[0].stages[0].variants[0].activities;
  assert.notEqual(activities[0].id, 'parent-activity');
  assert.equal(activities[1].parentId, activities[0].id);
});
