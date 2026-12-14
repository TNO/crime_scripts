import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { DataModel } from '../src/data-model.ts';
import {
  createManagedCatalogueRevision,
  createManagedScriptRevision,
  catalogueFromServerResponse,
  catalogueToServerPut,
  managedScriptEditorModel,
  managedScriptRevisionFromServerContent,
  presentManagedRelatedScripts,
  validateManagedCatalogueRevision,
} from '../src/managed-catalogue.ts';

const starter = (): DataModel =>
  JSON.parse(readFileSync('../gui/public/starter-bundles/nl.json', 'utf8')) as DataModel;

test('catalogue server envelope round-trips the pinned version and uses explicit compare-and-swap', () => {
  const catalogue = createManagedCatalogueRevision('version-2', starter());
  const body = catalogueToServerPut(catalogue, 'version-1');
  assert.deepEqual(body, {
    expectedVersion: 'version-1',
    catalogueVersion: 'version-2',
    content: { schemaVersion: 1, taxonomy: catalogue.taxonomy },
  });
  assert.equal(catalogueToServerPut(catalogue, null).expectedVersion, null);
  const parsed = catalogueFromServerResponse({
    catalogueVersion: body.catalogueVersion,
    content: body.content,
    createdAt: '2026-12-05T00:00:00.000Z',
  });
  assert.deepEqual(parsed, { catalogue, createdAt: '2026-12-05T00:00:00.000Z' });
  body.content.taxonomy.cast[0].label = 'Changed request';
  assert.notEqual(catalogue.taxonomy.cast[0].label, body.content.taxonomy.cast[0].label);
  assert.notEqual(parsed.catalogue.taxonomy.cast[0].label, body.content.taxonomy.cast[0].label);
});

test('catalogue server responses and compare-and-swap versions are validated', () => {
  const catalogue = createManagedCatalogueRevision('version-2', starter());
  assert.throws(() => catalogueToServerPut(catalogue, ''), /expectedVersion/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: 'version-2', content: null, createdAt: 'now' }), /content/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: '', content: { schemaVersion: 1, taxonomy: catalogue.taxonomy }, createdAt: 'now' }), /catalogueVersion/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: 'version-2', content: { schemaVersion: 2, taxonomy: catalogue.taxonomy }, createdAt: 'now' }), /schema/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: 'version-2', content: { schemaVersion: 1, taxonomy: {} }, createdAt: 'now' }), /array/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: 'version-2', content: { schemaVersion: 1, taxonomy: catalogue.taxonomy } }), /createdAt/i);
  assert.throws(() => catalogueFromServerResponse({ catalogueVersion: 'version-2', content: { schemaVersion: 1, taxonomy: catalogue.taxonomy }, createdAt: 123 }), /createdAt/i);
  assert.throws(
    () => catalogueFromServerResponse(
      { catalogueVersion: 'version-2', content: { schemaVersion: 1, taxonomy: catalogue.taxonomy }, createdAt: 'now' },
      'version-1'
    ),
    /version.*match/i
  );
});

test('a script revision pins a detached catalogue snapshot and preserves related links', () => {
  const model = starter();
  const script = model.crimeScripts[0];
  script.stages[0].variants[0].activities[0].relatedScriptIds = ['missing-script', 'visible-script'];
  const catalogue = createManagedCatalogueRevision('catalogue-v1', model);
  const revision = createManagedScriptRevision(catalogue, script);
  model.cast[0].label = 'Changed outside snapshot';
  script.label = 'Changed outside revision';

  const editor = managedScriptEditorModel(catalogue, revision);
  assert.notEqual(editor.cast[0].label, model.cast[0].label);
  assert.notEqual(editor.crimeScripts[0].label, script.label);
  assert.deepEqual(editor.crimeScripts[0].stages[0].variants[0].activities[0].relatedScriptIds,
    ['missing-script', 'visible-script']);
  editor.cast[0].label = 'Changed in editor';
  editor.crimeScripts[0].label = 'Changed in editor';
  assert.notEqual(catalogue.taxonomy.cast[0].label, editor.cast[0].label);
  assert.notEqual(revision.script.label, editor.crimeScripts[0].label);

  const otherCatalogue = createManagedCatalogueRevision('catalogue-v2', starter());
  assert.throws(() => managedScriptEditorModel(otherCatalogue, revision), /catalogue version/i);
});

test('managed script documents decode only against their pinned catalogue snapshot', () => {
  const model = starter();
  const catalogue = createManagedCatalogueRevision('catalogue-v1', model);
  const revision = createManagedScriptRevision(catalogue, model.crimeScripts[0]);
  assert.deepEqual(managedScriptRevisionFromServerContent(catalogue, revision), revision);
  const otherCatalogue = createManagedCatalogueRevision('catalogue-v2', model);
  assert.throws(() => managedScriptRevisionFromServerContent(otherCatalogue, revision), /catalogue version/i);
  assert.throws(
    () => managedScriptRevisionFromServerContent(catalogue, { ...revision, schemaVersion: 2 }),
    /schema version/i,
  );
});

test('catalogue rejects duplicate IDs, missing parents and cycles', () => {
  const catalogue = createManagedCatalogueRevision('v1', starter());
  const duplicate = structuredClone(catalogue);
  duplicate.taxonomy.cast.push(structuredClone(duplicate.taxonomy.cast[0]));
  assert.throws(() => validateManagedCatalogueRevision(duplicate), /duplicate/i);
  const dangling = structuredClone(catalogue);
  dangling.taxonomy.cast[0].parents = ['not-in-catalogue'];
  assert.throws(() => validateManagedCatalogueRevision(dangling), /parent/i);
  const cycle = structuredClone(catalogue);
  cycle.taxonomy.cast[0].parents = [cycle.taxonomy.cast[0].id];
  assert.throws(() => validateManagedCatalogueRevision(cycle), /cycle/i);
});

test('catalogue payload cannot replace the script or editor model metadata', () => {
  const model = starter();
  const catalogue = createManagedCatalogueRevision('v1', model);
  const revision = createManagedScriptRevision(catalogue, model.crimeScripts[0]);
  Reflect.set(catalogue.taxonomy, 'crimeScripts', []);
  Reflect.set(catalogue.taxonomy, 'schemaVersion', 99);
  assert.throws(() => managedScriptEditorModel(catalogue, revision), /unexpected.*taxonomy/i);
});

test('script revisions reject invalid classification and missing taxonomy dependencies', () => {
  const model = starter();
  const catalogue = createManagedCatalogueRevision('v1', model);
  const script = structuredClone(model.crimeScripts[0]);
  script.productIds.push('missing-product');
  assert.throws(() => createManagedScriptRevision(catalogue, script), /products.*missing-product/i);
  script.productIds.pop();
  script.classification = 'other' as typeof script.classification;
  assert.throws(() => createManagedScriptRevision(catalogue, script), /classification/i);
});

test('all script taxonomy reference locations are checked against the pinned catalogue', () => {
  const model = starter();
  const catalogue = createManagedCatalogueRevision('v1', model);
  const changes = [
    { type: 'products', apply: (script: DataModel['crimeScripts'][number]) => { script.productIds.push('missing'); } },
    { type: 'criminalThemes', apply: (script: DataModel['crimeScripts'][number]) => { script.criminalThemeIds.push('missing'); } },
    { type: 'geoLocations', apply: (script: DataModel['crimeScripts'][number]) => { script.geoLocationIds = ['missing']; } },
    { type: 'locations', apply: (script: DataModel['crimeScripts'][number]) => { script.stages[0].variants[0].locationIds = ['missing']; } },
    { type: 'cast', apply: (script: DataModel['crimeScripts'][number]) => { script.stages[0].variants[0].activities[0].cast = ['missing']; } },
    { type: 'attributes', apply: (script: DataModel['crimeScripts'][number]) => { script.stages[0].variants[0].activities[0].attributes = ['missing']; } },
    { type: 'transports', apply: (script: DataModel['crimeScripts'][number]) => { script.stages[0].variants[0].activities[0].transports = ['missing']; } },
    { type: 'partners', apply: (script: DataModel['crimeScripts'][number]) => {
      script.stages[0].variants[0].measures.push({ id: 'test-measure', label: '', cat: '0_0', partners: ['missing'] });
    } },
  ];
  for (const { type, apply } of changes) {
    const script = structuredClone(model.crimeScripts[0]);
    apply(script);
    assert.throws(() => createManagedScriptRevision(catalogue, script), new RegExp(`Missing ${type} reference "missing"`));
  }
});

test('malformed script structure and internal references cannot become editor models', () => {
  const model = starter();
  const catalogue = createManagedCatalogueRevision('v1', model);
  const script = structuredClone(model.crimeScripts[0]);
  const activity = script.stages[0].variants[0].activities[0];
  activity.parentId = 'missing-activity';
  assert.throws(() => createManagedScriptRevision(catalogue, script), /missing parent/i);
  activity.parentId = activity.id;
  assert.throws(() => createManagedScriptRevision(catalogue, script), /activity.*cycle/i);
  delete activity.parentId;
  script.stages[0].selectedVariantId = 'missing-variant';
  assert.throws(() => createManagedScriptRevision(catalogue, script), /selected variant/i);
  delete script.stages[0].selectedVariantId;
  Reflect.set(script, 'literature', undefined);
  assert.throws(() => createManagedScriptRevision(catalogue, script), /literature.*array/i);
});

test('both public starter libraries can be represented as managed revisions', () => {
  for (const language of ['nl', 'en']) {
    const model = JSON.parse(readFileSync(`../gui/public/starter-bundles/${language}.json`, 'utf8')) as DataModel;
    const catalogue = createManagedCatalogueRevision(language, model);
    for (const script of model.crimeScripts) {
      assert.deepEqual(managedScriptEditorModel(catalogue, createManagedScriptRevision(catalogue, script)).crimeScripts[0], script);
    }
  }
});

test('deleted and inaccessible related scripts have the same unavailable presentation', () => {
  const visible = [{ id: 'visible', label: 'Visible', privateDetail: 'must not escape' }];
  const result = presentManagedRelatedScripts(['deleted', 'inaccessible', 'visible'], visible);
  assert.deepEqual(result, [
    { status: 'unavailable' },
    { status: 'unavailable' },
    { id: 'visible', status: 'available', label: 'Visible' },
  ]);
});
