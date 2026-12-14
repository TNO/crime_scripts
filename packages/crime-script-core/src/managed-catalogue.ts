import type { CrimeScript, DataModel, Hierarchical, ID, Labelled } from './data-model.ts';
import { findDanglingTaxonomyReferences, taxonomyNames, type TaxonomyName } from './taxonomy-references.ts';

export type ManagedTaxonomy = Pick<DataModel, TaxonomyName>;

export type ManagedCatalogueRevision = {
  schemaVersion: 1;
  catalogueVersion: string;
  taxonomy: ManagedTaxonomy;
};

export type ManagedCatalogueServerContent = {
  schemaVersion: 1;
  taxonomy: ManagedTaxonomy;
};

export type ManagedCatalogueServerPut = {
  expectedVersion: string | null;
  catalogueVersion: string;
  content: ManagedCatalogueServerContent;
};

export type ManagedScriptRevision = {
  schemaVersion: 1;
  catalogueVersion: string;
  script: CrimeScript;
};

export type ManagedRelatedScript = { id: ID; label: string };
export type ManagedRelatedScriptPresentation =
  | { id: ID; status: 'available'; label: string }
  | { status: 'unavailable' };

function requireId(id: unknown, path: string): asserts id is string {
  if (typeof id !== 'string' || !id.trim()) throw new Error(`${path} requires a non-empty ID.`);
}

const requireObject = (value: unknown, path: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object.`);
  return value as Record<string, unknown>;
};

const requireArray = (value: unknown, path: string): void => {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array.`);
};

const validateIds = (ids: unknown, path: string): void => {
  requireArray(ids, path);
  (ids as unknown[]).forEach((id, index) => requireId(id, `${path}[${index}]`));
};

const validateItem = (item: Labelled, path: string): void => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${path} must be an object.`);
  requireId(item.id, `${path}.id`);
  if (typeof item.label !== 'string') throw new Error(`${path}.label must be a string.`);
  for (const field of ['description', 'abbrev'] as const) {
    if (item[field] !== undefined && typeof item[field] !== 'string') {
      throw new Error(`${path}.${field} must be a string.`);
    }
  }
  if (item.hasDesc !== undefined && typeof item.hasDesc !== 'boolean') {
    throw new Error(`${path}.hasDesc must be a boolean.`);
  }
};

const validateHierarchy = (items: (Labelled & Hierarchical)[], path: string): void => {
  requireArray(items, path);
  const byId = new Map<ID, Labelled & Hierarchical>();
  items.forEach((item, index) => {
    validateItem(item, `${path}[${index}]`);
    if (byId.has(item.id)) throw new Error(`${path} has duplicate ID "${item.id}".`);
    if (item.parents !== undefined) validateIds(item.parents, `${path}[${index}].parents`);
    if (item.synonyms !== undefined) {
      requireArray(item.synonyms, `${path}[${index}].synonyms`);
      if (item.synonyms.some((synonym) => typeof synonym !== 'string')) {
        throw new Error(`${path}[${index}].synonyms must contain strings.`);
      }
    }
    byId.set(item.id, item);
  });
  const visited = new Set<ID>();
  const active = new Set<ID>();
  const visit = (id: ID) => {
    if (active.has(id)) throw new Error(`${path} has a parent cycle.`);
    if (visited.has(id)) return;
    const item = byId.get(id);
    if (!item) throw new Error(`${path} has missing parent "${id}".`);
    active.add(id);
    item.parents?.forEach(visit);
    active.delete(id);
    visited.add(id);
  };
  byId.forEach((_, id) => visit(id));
};

/** Validates catalogue structure and parent dependencies; the server must enforce revision immutability. */
export const validateManagedCatalogueRevision = (revision: ManagedCatalogueRevision): void => {
  if (!revision || revision.schemaVersion !== 1) throw new Error('Unsupported catalogue schema version.');
  requireId(revision.catalogueVersion, 'catalogueVersion');
  if (!revision.taxonomy || typeof revision.taxonomy !== 'object' || Array.isArray(revision.taxonomy)) {
    throw new Error('Catalogue taxonomy is required.');
  }
  const unexpected = Object.keys(revision.taxonomy).find((key) => !taxonomyNames.some((name) => name === key));
  if (unexpected) throw new Error(`Unexpected catalogue taxonomy field "${unexpected}".`);
  const ids = new Set<ID>();
  taxonomyNames.forEach((name) => {
    const items = revision.taxonomy[name];
    validateHierarchy(items, `taxonomy.${name}`);
    items.forEach(({ id }) => {
      if (ids.has(id)) throw new Error(`Catalogue has duplicate ID "${id}".`);
      ids.add(id);
    });
  });
};

export const createManagedCatalogueRevision = (
  catalogueVersion: string,
  model: ManagedTaxonomy
): ManagedCatalogueRevision => {
  const taxonomy = Object.fromEntries(taxonomyNames.map((name) => [name, structuredClone(model[name])])) as ManagedTaxonomy;
  const revision: ManagedCatalogueRevision = { schemaVersion: 1, catalogueVersion, taxonomy };
  validateManagedCatalogueRevision(revision);
  return revision;
};

/** Translate a validated PAX revision into the server's compare-and-swap request body. */
export const catalogueToServerPut = (
  catalogue: ManagedCatalogueRevision,
  expectedVersion: string | null
): ManagedCatalogueServerPut => {
  validateManagedCatalogueRevision(catalogue);
  if (expectedVersion !== null) requireId(expectedVersion, 'expectedVersion');
  return {
    expectedVersion,
    catalogueVersion: catalogue.catalogueVersion,
    content: { schemaVersion: 1, taxonomy: structuredClone(catalogue.taxonomy) },
  };
};

/** Decode the opaque server content without trusting its schema or taxonomy references. */
export const catalogueFromServerResponse = (
  value: unknown,
  requestedVersion?: string
): { catalogue: ManagedCatalogueRevision; createdAt: string } => {
  const response = requireObject(value, 'Catalogue response');
  requireId(response.catalogueVersion, 'catalogueVersion');
  if (requestedVersion !== undefined) {
    requireId(requestedVersion, 'requestedVersion');
    if (response.catalogueVersion !== requestedVersion) throw new Error('Catalogue version does not match the requested version.');
  }
  if (typeof response.createdAt !== 'string' || !response.createdAt.trim()) {
    throw new Error('Catalogue response requires a createdAt string.');
  }
  const content = requireObject(response.content, 'Catalogue content');
  if (content.schemaVersion !== 1) throw new Error('Unsupported catalogue content schema version.');
  const revision: ManagedCatalogueRevision = {
    schemaVersion: 1,
    catalogueVersion: response.catalogueVersion,
    taxonomy: content.taxonomy as ManagedTaxonomy,
  };
  validateManagedCatalogueRevision(revision);
  return { catalogue: structuredClone(revision), createdAt: response.createdAt };
};

const validateScriptDependencies = (script: CrimeScript): void => {
  validateItem(script, 'script');
  requireId(script.scriptFamilyId, 'script.scriptFamilyId');
  if (script.classification !== 'public' && script.classification !== 'restricted') {
    throw new Error('Invalid script classification.');
  }
  if (typeof script.owner !== 'string') throw new Error('script.owner must be a string.');
  if (!Number.isFinite(script.updated)) throw new Error('script.updated must be a finite number.');
  validateIds(script.reviewer, 'script.reviewer');
  if (!Number.isInteger(script.status) || script.status < 1 || script.status > 5) throw new Error('Invalid script status.');
  if (script.language !== 'nl' && script.language !== 'en') throw new Error('Invalid script language.');
  if (typeof script.aiGenerated !== 'boolean') throw new Error('script.aiGenerated must be a boolean.');
  requireArray(script.literature, 'script.literature');
  script.literature.forEach((source) => validateItem(source, 'literature'));
  validateIds(script.productIds, 'script.productIds');
  validateIds(script.criminalThemeIds, 'script.criminalThemeIds');
  if (script.geoLocationIds !== undefined) validateIds(script.geoLocationIds, 'script.geoLocationIds');
  requireArray(script.stages, 'script.stages');
  const scenes = new Map<ID, Set<ID>>();
  script.stages.forEach((scene) => {
    validateItem(scene, 'scene');
    if (scenes.has(scene.id)) throw new Error(`Duplicate scene ID "${scene.id}".`);
    requireArray(scene.variants, 'scene.variants');
    const variants = new Set<ID>();
    scene.variants.forEach((variant) => {
      validateItem(variant, 'variant');
      if (variants.has(variant.id)) throw new Error(`Duplicate variant ID "${variant.id}".`);
      variants.add(variant.id);
      if (variant.locationIds !== undefined) validateIds(variant.locationIds, 'variant.locationIds');
      requireArray(variant.activities, 'variant.activities');
      requireArray(variant.measures, 'variant.measures');
      requireArray(variant.conditions, 'variant.conditions');
      validateHierarchy(variant.opportunities, 'variant.opportunities');
      validateHierarchy(variant.indicators, 'variant.indicators');
      const activities = new Map<ID, (typeof variant.activities)[number]>();
      variant.activities.forEach((activity) => {
        validateItem(activity, 'activity');
        if (activities.has(activity.id)) throw new Error(`Duplicate activity ID "${activity.id}".`);
        activities.set(activity.id, activity);
        for (const field of ['cast', 'attributes', 'transports', 'relatedScriptIds'] as const) {
          if (activity[field] !== undefined) validateIds(activity[field], `activity.${field}`);
        }
      });
      variant.activities.forEach((activity) => {
        if (activity.parentId !== undefined && !activities.has(activity.parentId)) {
          throw new Error(`Activity has missing parent "${activity.parentId}".`);
        }
        const visited = new Set<ID>([activity.id]);
        let parentId = activity.parentId;
        while (parentId !== undefined) {
          if (visited.has(parentId)) throw new Error('Activity parent cycle.');
          visited.add(parentId);
          const parent = activities.get(parentId);
          if (!parent) throw new Error(`Activity has missing parent "${parentId}".`);
          parentId = parent.parentId;
        }
      });
      variant.measures.forEach((measure) => {
        validateItem(measure, 'measure');
        validateIds(measure.partners, 'measure.partners');
      });
      variant.conditions.forEach((condition) => validateItem(condition, 'condition'));
    });
    if (scene.selectedVariantId !== undefined && !variants.has(scene.selectedVariantId)) {
      throw new Error(`Scene has missing selected variant "${scene.selectedVariantId}".`);
    }
    scenes.set(scene.id, variants);
  });
  if (script.tracks !== undefined) {
    requireArray(script.tracks, 'script.tracks');
    script.tracks.forEach((track) => {
      validateItem(track, 'track');
      if (!track.sceneVariants || typeof track.sceneVariants !== 'object' || Array.isArray(track.sceneVariants)) {
        throw new Error('Track sceneVariants must be an object.');
      }
      Object.entries(track.sceneVariants).forEach(([sceneId, variantId]) => {
        const variants = scenes.get(sceneId);
        if (!variants || (variantId !== undefined && !variants.has(variantId))) {
          throw new Error('Track references a missing scene or variant.');
        }
      });
    });
  }
};

/** Checks key fields and dependencies; this is not a complete untrusted-JSON schema validator. */
export const validateManagedScriptRevision = (
  catalogue: ManagedCatalogueRevision,
  revision: ManagedScriptRevision
): void => {
  validateManagedCatalogueRevision(catalogue);
  if (!revision || revision.schemaVersion !== 1) throw new Error('Unsupported managed script schema version.');
  if (revision.catalogueVersion !== catalogue.catalogueVersion) throw new Error('Script catalogue version does not match.');
  validateScriptDependencies(revision.script);
  const model: DataModel = {
    schemaVersion: 3, version: 1, lastUpdate: revision.script.updated,
    crimeScripts: [revision.script], ...catalogue.taxonomy,
  };
  const missing = findDanglingTaxonomyReferences(model)[0];
  if (missing) throw new Error(`Missing ${missing.taxonomy} reference "${missing.itemId}".`);
};

export const createManagedScriptRevision = (
  catalogue: ManagedCatalogueRevision,
  script: CrimeScript
): ManagedScriptRevision => {
  const revision: ManagedScriptRevision = {
    schemaVersion: 1, catalogueVersion: catalogue.catalogueVersion, script: structuredClone(script),
  };
  validateManagedScriptRevision(catalogue, revision);
  return revision;
};

export const managedScriptRevisionFromServerContent = (
  catalogue: ManagedCatalogueRevision,
  value: unknown
): ManagedScriptRevision => {
  const content = requireObject(value, 'Managed script content');
  if (content.schemaVersion !== 1) throw new Error('Unsupported managed script schema version.');
  requireId(content.catalogueVersion, 'catalogueVersion');
  const revision: ManagedScriptRevision = {
    schemaVersion: 1,
    catalogueVersion: content.catalogueVersion,
    script: requireObject(content.script, 'script') as unknown as CrimeScript,
  };
  validateManagedScriptRevision(catalogue, revision);
  return structuredClone(revision);
};

/** Produce a detached editor model; this does not authenticate or persist managed data. */
export const managedScriptEditorModel = (
  catalogue: ManagedCatalogueRevision,
  revision: ManagedScriptRevision
): DataModel => {
  validateManagedScriptRevision(catalogue, revision);
  return {
    schemaVersion: 3, version: 1, lastUpdate: revision.script.updated,
    crimeScripts: [structuredClone(revision.script)], ...structuredClone(catalogue.taxonomy),
  };
};

/** Only pass independently authorized target projections; missing and inaccessible targets are indistinguishable. */
export const presentManagedRelatedScripts = (
  ids: readonly ID[],
  authorized: readonly ManagedRelatedScript[]
): ManagedRelatedScriptPresentation[] => {
  const targets = new Map<ID, ManagedRelatedScript>();
  authorized.forEach((target) => {
    validateItem(target, 'authorized related script');
    if (targets.has(target.id)) throw new Error(`Duplicate authorized related script ID "${target.id}".`);
    targets.set(target.id, target);
  });
  return ids.map((id) => {
    requireId(id, 'related script ID');
    const target = targets.get(id);
    return target ? { id, status: 'available', label: target.label } : { status: 'unavailable' };
  });
};
