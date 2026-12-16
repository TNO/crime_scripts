import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import type { DataModel } from '../src/models/data-model.ts';
import {
  BUILT_IN_ICONS,
  ICONS,
  IconOpts,
  type IconValue,
  isBuiltInIconKey,
  REPLACED_ICON_KEYS,
  resolveIconSource,
  resolveIconSources,
} from '../src/models/icons.ts';
import { normalizeDataModel } from '../src/models/model-normalization.ts';
import { createSingleScriptExportModel } from '../src/models/single-script-export.ts';
import { getMatchingStarterBundleMetadata, validateStarterBundle } from '../src/models/starter-library.ts';
import { iconLabelsNL } from '../src/services/lang/icon-labels.nl.ts';

type Attribution = {
  kind: 'original' | 'third-party' | 'ai-generated' | 'provided';
  title: string;
  creator: string;
  sourceUrl: string;
  license: string;
  svgoModified: boolean;
};

type CatalogueManifest = {
  schemaVersion: number;
  icons: Array<{
    key: string;
    label: string;
    category: string;
    file: string;
    attribution: Attribution;
  }>;
};

type RequirementsManifest = {
  requirements: Array<{ id: string; appliesTo: string[]; iconKey: string }>;
};

const publicFile = (path: string) => `public/${path}`;
const readJson = <T>(path: string): T => JSON.parse(readFileSync(publicFile(path), 'utf8')) as T;

test('every icon requirement and starter target resolves to a stable catalogue key', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const requirements = readJson<RequirementsManifest>('starter-bundles/icon-requirements.nl.json');
  const starter = readJson<DataModel>('starter-bundles/nl.json');
  const keys = new Set(catalogue.icons.map(({ key }) => key));
  const starterTargets = starter.crimeScripts.map((script) =>
    [script.id, script.icon] as const
  );
  const expectedTargetIds = starterTargets.map(([id]) => id);

  requirements.requirements.forEach(({ id, appliesTo }) => {
    assert.ok(appliesTo.length > 0, `${id} has no target`);
  });
  const requirementIds = requirements.requirements.map(({ id }) => id);
  assert.equal(new Set(requirementIds).size, requirementIds.length, 'a requirement id is duplicated');
  const mappedTargetIds = requirements.requirements.flatMap(({ appliesTo }) => appliesTo);
  assert.equal(new Set(mappedTargetIds).size, mappedTargetIds.length, 'a target is mapped more than once');
  assert.deepEqual(new Set(mappedTargetIds), new Set(expectedTargetIds));

  const requirementByTarget = new Map(
    requirements.requirements.flatMap(({ appliesTo, iconKey }) =>
      appliesTo.map((target) => [target, iconKey] as const)
    )
  );
  requirements.requirements.forEach(({ iconKey }) => {
    assert.ok(keys.has(iconKey), `${iconKey} is absent from the catalogue`);
  });
  starterTargets.forEach(([target, icon]) => {
    assert.equal(icon, requirementByTarget.get(target), target);
    assert.equal(typeof icon, 'string', `${target} has no stable icon key`);
    assert.ok(isBuiltInIconKey(icon), `${target} uses unknown icon ${String(icon)}`);
  });
});

test('supplied icons are selectable and public starter scripts show one appropriate icon', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const supplied = [
    'biogas-digester', 'car-drugs', 'chemical-lab', 'company-registry-document',
    'dangerous-dog', 'dog', 'freight-truck', 'hospital', 'oil-pipeline-tap',
    'no-electronic-waste', 'pitbull', 'shipping-container', 'wholesale-currency-cocaine', 'windhond',
  ];
  for (const name of supplied) {
    const sourceName = name === 'car-drugs' ? 'car_drugs' : name;
    assert.ok(existsSync(`src/assets/icons/${sourceName}.svg`), `source asset ${name} is missing`);
    assert.ok(catalogue.icons.some(({ key }) => key === `builtin:${name}`));
    assert.ok(IconOpts.some(({ id }) => id === `builtin:${name}`));
  }

  const expected = new Map([
    ['cocaine-import-havens', 'builtin:port-import'],
    ['bijtincidenten-honden', 'builtin:dog-bite'],
    ['co-vergisting', 'builtin:biogas-waste'],
    ['complexe-zorgstructuren', 'builtin:healthcare-structures'],
    ['criminele-uitbuiting', 'builtin:criminal-exploitation'],
    ['mensenhandel-seksuele-uitbuiting', 'builtin:sexual-exploitation'],
    ['mensensmokkel', 'builtin:people-smuggling'],
  ]);
  for (const lang of ['nl', 'en']) {
    const bundle = readJson<DataModel>(`starter-bundles/${lang}.json`);
    for (const [suffix, icon] of expected) {
      const script = bundle.crimeScripts.find(({ id }) => id === `${lang}-starter:script:${suffix}`);
      assert.ok(script, `${lang} starter script ${suffix} is missing`);
      assert.equal(script.icon, icon);
      assert.deepEqual(script.icons, [icon]);
      assert.deepEqual(resolveIconSources(script.icons, script.icon), [`icons/${icon.slice(8)}.svg`]);
    }
  }
});

test('linked single-subject icons remain selectable alongside script icons', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const linked = new Map([
    ['asbestos-fibers', 'asbestos-exposure-8074144'],
    ['blast', 'blast-6297938'],
    ['bribe', 'bribe-26816'],
    ['clothing', 'clothing-5260292'],
    ['gang', 'gang-3859536'],
    ['lab-flask', 'lab-6650883'],
    ['mortgage-house', 'mortage-7360676'],
    ['oil-drop', 'oil-7301814'],
    ['souvenir-shop', 'souvenir-shop-4687505'],
  ]);
  for (const [name, source] of linked) {
    const key = `builtin:${name}`;
    assert.ok(existsSync(`src/assets/icons/${name}.svg`), `source asset ${name} is missing`);
    assert.ok(catalogue.icons.some(({ key: catalogueKey }) => catalogueKey === key), `${key} is missing`);
    assert.ok(IconOpts.some(({ id }) => id === key), `${key} is not selectable`);
    const entry = catalogue.icons.find(({ key: catalogueKey }) => catalogueKey === key);
    assert.equal(entry?.attribution.kind, 'third-party');
    assert.equal(entry?.attribution.license, 'CC BY 3.0');
    assert.equal(entry?.attribution.sourceUrl, `https://thenounproject.com/icon/${source}/`);
    assert.equal(entry?.file, `${name}.svg`);
    assert.deepEqual(readFileSync(publicFile(`icons/${name}.svg`)), readFileSync(`src/assets/icons/${name}.svg`));
  }

  const expected = new Map([
    ['synthetische-drugsproductie', 'builtin:synthetic-production'],
    ['illegale-asbestverwijdering', 'builtin:asbestos-fibers'],
    ['asbestsaneringsketen', 'builtin:asbestos-cleanup'],
    ['pijplijndiefstal-olieproducten', 'builtin:oil-pipeline-tap'],
  ]);
  for (const lang of ['nl', 'en']) {
    const bundle = readJson<DataModel>(`starter-bundles/${lang}.json`);
    for (const [suffix, icon] of expected) {
      const script = bundle.crimeScripts.find(({ id }) => id === `${lang}-starter:script:${suffix}`);
      assert.ok(script, `${lang} starter script ${suffix} is missing`);
      assert.equal(script.icon, icon);
      assert.deepEqual(script.icons, [icon]);
      assert.deepEqual(resolveIconSources(script.icons, script.icon), [`icons/${icon.slice(8)}.svg`]);
    }
  }
});

test('new source icons resolve to the published artwork without replacing existing icons', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const sourceFiles = new Map([
    ['burner', 'burner'], ['car-drugs', 'car_drugs'],
    ['car-robber', 'car-robber'], ['car-theft-noun', 'car-theft'],
    ['chemical-lab', 'chemical-lab'], ['cocaine', 'cocaine'],
    ['containership', 'containership'], ['crane', 'crane'],
    ['oil-pipeline-tap', 'oil-pipeline-tap'], ['pollution', 'pollution'],
    ['under-waterline', 'under_waterline'],
    ['wholesale-currency-cocaine', 'wholesale-currency-cocaine'],
  ]);
  for (const [name, source] of sourceFiles) {
    const key = `builtin:${name}`;
    const entry = catalogue.icons.find(({ key: catalogueKey }) => catalogueKey === key);
    assert.ok(entry, `${key} is not in the catalogue`);
    assert.ok(IconOpts.some(({ id }) => id === key), `${key} is not selectable`);
    assert.deepEqual(readFileSync(publicFile(`icons/${entry.file}`)), readFileSync(`src/assets/icons/${source}.svg`));
    assert.deepEqual(resolveIconSources([key]), [`icons/${entry.file}`]);
  }
  assert.equal(catalogue.icons.find(({ key }) => key === 'builtin:car-theft')?.file, 'car-theft.svg');
});

test('requested artwork replaces the displayed icons without changing their catalogue keys', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  assert.deepEqual(readFileSync(publicFile('icons/biogas-waste.svg')), readFileSync(publicFile('icons/biogas-digester.svg')));
  assert.deepEqual(readFileSync(publicFile('icons/sexual-exploitation.svg')), readFileSync('src/assets/icons/sexual-exploitation.svg'));
  assert.deepEqual(readFileSync(publicFile('icons/money-laundering-washer.svg')), readFileSync('src/assets/icons/money-laundering-washer.svg'));
  for (const key of ['builtin:biogas-waste', 'builtin:sexual-exploitation', 'builtin:mobile-gangs', 'builtin:money-laundering-washer'] as const) {
    const entry = catalogue.icons.find((icon) => icon.key === key);
    assert.ok(entry);
    assert.deepEqual(resolveIconSources([key]), [`icons/${entry.file}`]);
  }
});

test('hand-drawn script icons retain their artwork instead of simplified stand-ins', () => {
  const originalHashes = new Map([
    ['animal-trafficking', 'f4bc2d2b03f3e47949cb4233eb73aa230f4be60c0b1c88aa543c64ee5fbf0cf3'],
    ['car-theft', 'b9a2c656136254d3be17a2444571167b59e50ea0fe002ff99e6ccb1f289c30ce'],
    ['human-trafficking', '8dbc33d4a1d6e88d150f30cb695f6a9d5b258c1889b9f201672529992214e3f7'],
    ['illegal-asbestos-removal', '981a8d8183df0bb13479b76bc070c6b1ef4d6254145cf65c2028a89cd78de423'],
    ['illegal-dumping', '35a75d4c8faf6ec2a233a395bb8face942e131853e090a790d24f22eb82606d8'],
    ['laboratory', '7e396f1042f466532252e315d01150963f564049c3af4aab4b708bb6ad453d5b'],
    ['money-laundering', '027f929e4c039ca3316e8ace95d6e754d76d54e5b3aaa52264e6b6160a916c4f'],
    ['payment-fraud', '03f2b34b4404ff3601148286428138cc29efacf83c96da54fbaf0de06482ecd7'],
    ['poaching', 'd6872d5440f32bf01bf98313fca680823438e143a5af9c8fe713a138a9d9dbbc'],
  ]);
  for (const [name, expected] of originalHashes) {
    const actual = createHash('sha256').update(readFileSync(publicFile(`icons/${name}.svg`))).digest('hex');
    assert.equal(actual, expected, `${name} no longer displays the original artwork`);
  }
});

test('catalogue files are valid images with complete attribution', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const notice = readFileSync(publicFile('icons/NOTICE.md'), 'utf8');

  assert.equal(catalogue.schemaVersion, 1);
  assert.deepEqual(
    catalogue.icons.map(({ key }) => key),
    BUILT_IN_ICONS.map(({ key }) => key)
  );
  catalogue.icons.forEach(({ key, file, attribution }) => {
    const path = publicFile(`icons/${file}`);
    assert.ok(existsSync(path), `${key} points to missing ${path}`);
    assert.match(file, /\.svg$/);
    const svg = readFileSync(path, 'utf8');
    if (attribution.kind === 'third-party') {
      assert.match(svg, /^(?:<\?xml[^>]+>\s*)?<svg\b/);
      assert.match(svg, /\bviewBox="[^"]+"/);
      assert.match(svg, /<path\b/);
      assert.doesNotMatch(svg, /<!DOCTYPE|<(?:script|style|foreignObject|image|use)\b|\b(?:xlink:)?href\s*=|\bon[a-z]+\s*=/i);
      assert.equal(attribution.svgoModified, false);
    } else if (attribution.kind === 'ai-generated' || attribution.kind === 'provided' || !attribution.svgoModified) {
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[^"]+">/);
      assert.match(svg, /<(?:path|circle|rect|polygon|ellipse)\b/);
      assert.doesNotMatch(svg, /<!|<\?|\b(?:style|(?:xlink:)?href)\s*=|\bon[a-z]+\s*=|url\s*\(/i);
      const allowedElements = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'polygon', 'polyline', 'line']);
      for (const [, element] of svg.matchAll(/<\/?([a-z][\w:.-]*)\b/gi)) {
        assert.ok(allowedElements.has(element), `${key} contains an unsupported SVG element: ${element}`);
      }
      if (attribution.kind === 'ai-generated') assert.equal(attribution.license, 'Unverified');
      assert.equal(attribution.svgoModified, false);
    } else {
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[^"]+">/);
      assert.match(svg, /<(?:path|circle|rect|polygon)\b/);
      assert.doesNotMatch(svg, /<(?:script|style|metadata|title|desc)\b|<!--|\b(?:width|height|stroke|class|id)=/);
      assert.doesNotMatch(svg.trimEnd(), /\n|>\s+</);
      assert.equal(attribution.svgoModified, true);
    }
    assert.ok(attribution.title && attribution.creator && attribution.sourceUrl && attribution.license);
    if (attribution.kind === 'third-party') {
      assert.match(attribution.license, /^(?:Public Domain|CC BY 3\.0)$/);
      assert.match(notice, new RegExp(attribution.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
  });
});

test('scene pictograms use one legible subject rather than a grid of miniature symbols', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const scenes = catalogue.icons.filter(({ category }) => category === 'Starter scenes');
  assert.equal(scenes.length, 59);
  for (const { key, file } of scenes) {
    const svg = readFileSync(publicFile(`icons/${file}`), 'utf8');
    assert.doesNotMatch(svg, /<g\b|transform=/, `${key} contains a nested miniature symbol`);
    assert.ok(
      (svg.match(/<(?:path|circle|rect|polygon|ellipse)\b/g) ?? []).length <= 4,
      `${key} contains too many separate miniatures`
    );
  }
});

test('public starter cards display one icon rather than shrinking a grid', () => {
  for (const language of ['nl', 'en']) {
    const bundle = readJson<DataModel>(`starter-bundles/${language}.json`);
    for (const script of bundle.crimeScripts) {
      assert.deepEqual(script.icons, [script.icon], `${script.id} displays miniature icon tiles`);
    }
  }
});

test('the production deployment contains the catalogue metadata, notice, and every icon', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const deployedRoot = '../../docs/icons';

  ['nl.json', 'en.json', 'icon-requirements.nl.json', 'icon-requirements.en.json', 'NOTICE.nl.md', 'NOTICE.en.md'].forEach((file) => {
    assert.equal(
      readFileSync(`../../docs/starter-bundles/${file}`, 'utf8'),
      readFileSync(publicFile(`starter-bundles/${file}`), 'utf8')
    );
  });
  assert.equal(
    readFileSync(`${deployedRoot}/catalogue.json`, 'utf8'),
    readFileSync(publicFile('icons/catalogue.json'), 'utf8')
  );
  assert.equal(
    readFileSync(`${deployedRoot}/NOTICE.md`, 'utf8'),
    readFileSync(publicFile('icons/NOTICE.md'), 'utf8')
  );
  catalogue.icons.forEach(({ file }) => {
    assert.deepEqual(readFileSync(`${deployedRoot}/${file}`), readFileSync(publicFile(`icons/${file}`)));
  });
});

test('the picker is application-level and retains every legacy numeric icon value', () => {
  const legacyValues = Object.values(ICONS).filter((value): value is number => typeof value === 'number');
  const optionIds = new Set(IconOpts.map(({ id }) => id));

  legacyValues.forEach((value) => assert.ok(optionIds.has(value), `legacy icon ${value} is absent`));
  BUILT_IN_ICONS.forEach(({ key }) => assert.ok(optionIds.has(key), `${key} is absent`));
});

test('icon labels describe pictograms and have Dutch translations', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const byKey = new Map(catalogue.icons.map(({ key, label }) => [key, label]));
  BUILT_IN_ICONS.forEach(({ key, label }) => assert.equal(byKey.get(key), label));
  const labels = new Set(IconOpts.map(({ label }) => label));
  assert.deepEqual(new Set(Object.keys(iconLabelsNL)), labels);
  for (const label of labels) {
    assert.ok(iconLabelsNL[label], `Dutch label missing for ${label}`);
  }
  assert.equal(
    iconLabelsNL[IconOpts.find(({ id }) => id === 'builtin:arbeidsuitbuiting-reis')!.label],
    'Koffer'
  );
});

test('removed icons resolve to available replacements and normalize on import', () => {
  const catalogue = readJson<CatalogueManifest>('icons/catalogue.json');
  const currentKeys = new Set(catalogue.icons.map(({ key }) => key));
  for (const [oldKey, newKey] of Object.entries(REPLACED_ICON_KEYS)) {
    assert.ok(!currentKeys.has(oldKey), `${oldKey} remains in the picker`);
    assert.ok(currentKeys.has(newKey), `${newKey} is not an available replacement`);
    assert.equal(resolveIconSource(oldKey as IconValue), resolveIconSource(newKey as IconValue));
    assert.ok(!existsSync(publicFile(`icons/${oldKey.slice(8)}.svg`)), `${oldKey} asset remains`);
    const model = normalizeDataModel({
      crimeScripts: [{ id: 'old', label: 'Old', icon: oldKey, icons: [oldKey], stages: [] }],
    });
    assert.equal(model.crimeScripts[0].icon, newKey);
    assert.deepEqual(model.crimeScripts[0].icons, [newKey]);
  }
});

test('icon resolution preserves uploaded images and resolves catalogue keys', () => {
  const upload = 'data:image/png;base64,dXNlci1pbWFnZQ==';
  assert.equal(resolveIconSource(ICONS.OTHER, upload), upload);
  assert.match(resolveIconSource(BUILT_IN_ICONS[0].key, upload), /^icons\/.+\.svg$/);
  assert.equal(resolveIconSource(999_999 as ICONS, upload), undefined);
});

test('icon compositions resolve up to four symbols and retain legacy fallback', () => {
  const upload = 'data:image/png;base64,dXNlci1pbWFnZQ==';
  const iconKeys = BUILT_IN_ICONS.slice(0, 4).map(({ key }) => key);

  assert.deepEqual(resolveIconSources(undefined, iconKeys[0]), [`icons/${BUILT_IN_ICONS[0].file}`]);
  assert.deepEqual(resolveIconSources([ICONS.OTHER], undefined, upload), [upload]);
  assert.equal(resolveIconSources(iconKeys).length, 4);
  assert.deepEqual(resolveIconSources([999_999 as ICONS], iconKeys[0]), []);
});

test('legacy scripts display an embedded image when no icon was selected', () => {
  const upload = 'data:image/png;base64,dXNlci1pbWFnZQ==';
  const model = normalizeDataModel({
    crimeScripts: [{ id: 'legacy', label: 'Legacy', url: upload, stages: [] }],
  });
  const script = model.crimeScripts[0];
  assert.deepEqual(resolveIconSources(script.icons, script.icon, script.url), [upload]);
  assert.deepEqual(resolveIconSources([], undefined, upload), [upload]);
  assert.deepEqual(resolveIconSources(undefined, undefined, ''), []);
  assert.deepEqual(resolveIconSources(undefined, undefined, 'https://example.org/source'), []);
  assert.deepEqual(resolveIconSources([BUILT_IN_ICONS[0].key], undefined, upload), [
    `icons/${BUILT_IN_ICONS[0].file}`,
  ]);
});

test('model normalization promotes legacy icons and caps compositions', () => {
  const legacyIcon = BUILT_IN_ICONS[0].key;
  const model = normalizeDataModel({
    crimeScripts: [
      { id: 'legacy', label: 'Legacy', icon: legacyIcon, stages: [] },
      { id: 'composed', label: 'Composed', icons: BUILT_IN_ICONS.slice(0, 4).map(({ key }) => key), stages: [] },
    ],
  });

  assert.deepEqual(model.crimeScripts[0].icons, [legacyIcon]);
  assert.equal(model.crimeScripts[1].icons?.length, 4);
});

test('normalization and export retain script visuals but discard scene visuals', () => {
  const model = normalizeDataModel({
    crimeScripts: [
      {
        id: 'script',
        label: 'Export',
        icon: 'builtin:port-security',
        url: 'data:image/png;base64,c2NyaXB0',
        stages: [{
          id: 'scene',
          label: 'Scene',
          icon: ICONS.OTHER,
          url: 'data:image/png;base64,c2NlbmU=',
          variants: [{
            id: 'variant',
            label: 'Variant',
            icon: 'builtin:port-security',
            url: 'data:image/png;base64,dmFyaWFudA==',
            activities: [],
            conditions: [],
            opportunities: [],
            indicators: [],
            measures: [],
          }],
        }],
      },
    ],
  });

  const exported = createSingleScriptExportModel(model.crimeScripts[0], model, 123);
  assert.equal(exported.crimeScripts[0].icon, 'builtin:port-security');
  assert.equal(exported.crimeScripts[0].url, 'data:image/png;base64,c2NyaXB0');
  const exportedScene = exported.crimeScripts[0].stages[0] as unknown as {
    icon?: unknown;
    url?: unknown;
  };
  assert.equal(exportedScene.icon, undefined);
  assert.equal(exportedScene.url, undefined);
  const exportedVariant = exported.crimeScripts[0].stages[0].variants[0] as unknown as {
    icon?: unknown;
    url?: unknown;
  };
  assert.equal(exportedVariant.icon, undefined);
  assert.equal(exportedVariant.url, undefined);
});

test('every public starter script exports as a standalone valid model', () => {
  const starter = validateStarterBundle(readJson<DataModel>('starter-bundles/nl.json'));

  starter.crimeScripts.forEach((script) => {
    const exported = validateStarterBundle(createSingleScriptExportModel(script, starter, 123));
    assert.deepEqual(exported.crimeScripts.map(({ id }) => id), [script.id]);
    assert.equal(exported.crimeScripts[0].starterOrigin?.scriptId, script.id);
    assert.equal(exported.starterBundle?.license, 'CC BY 4.0');
  });
});

test('starter metadata is only associated with scripts from the same bundle version', () => {
  const starter = validateStarterBundle(readJson<DataModel>('starter-bundles/nl.json'));
  const script = starter.crimeScripts[0];
  assert.equal(getMatchingStarterBundleMetadata(script, starter)?.license, 'CC BY 4.0');

  const mismatched = {
    ...starter,
    starterBundle: { ...starter.starterBundle!, version: '2.0.0', attribution: 'Andere attributie' },
  };
  assert.equal(getMatchingStarterBundleMetadata(script, mismatched), undefined);
  assert.equal(createSingleScriptExportModel(script, mismatched, 123).starterBundle, undefined);
});
