import { normalizeUploadedDataModel } from '@crime-script/core/model-normalization';
import { repairDanglingTaxonomyReferences } from '@crime-script/core/taxonomy-references';

export const prepareLoadedModel = (data: string) => {
  const input: unknown = JSON.parse(data);
  if (input && typeof input === 'object' && 'schemaVersion' in input) {
    const version = input.schemaVersion;
    if (version !== undefined && (!Number.isInteger(version) || (version as number) < 1 || (version as number) > 3)) {
      throw new Error(`Unsupported crime-script model schema version: ${String(version)}.`);
    }
  }
  const normalized = normalizeUploadedDataModel(input);
  const repaired = repairDanglingTaxonomyReferences(normalized.model);
  return { ...normalized, ...repaired };
};
