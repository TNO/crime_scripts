# Crime Script Generator Reference

## CLI availability

Prefer a user-configured `$CRIME_SCRIPT_GENERATOR` executable or `crime-script-generator` on
`PATH`. In a source checkout, reuse `packages/script-generator/dist/crime-script-generator` when it
exists. Otherwise build it with:

```sh
pnpm --filter @crime-script/generator build:binary
```

That command requires Bun. If Bun is unavailable, use the repository's Node-dependent development
launcher:

```sh
packages/script-generator/bin/crime-script-generator --version
```

Restore missing repository dependencies with its declared package manager. Never download a
binary or install a runtime or package manager without user approval. Always verify that the
resolved CLI reports a compatible `>=0.1.3 <0.2.0` version before creating a workspace. Older
binaries lack the category, reporting, and privacy fixes; try the next resolver option, rebuild
locally, or use the source launcher instead of accepting an older executable.

## Workspace lifecycle

`init` creates a versioned `brief.yaml` and empty evidence/research files. Its default workspace is
`<bundle-basename>-work/<script-slug>/` beside the input bundle. Restricted workspaces must not be
committed or published.

`prepare` normalizes the bundle without changing it and writes:

- `prepared/normalized-bundle.json`
- `prepared/context.json`
- `prepared/materials/*.md`
- `state.json`

Use the bundle as read-only taxonomy context: `prepared/context.json` contains its roles (`cast`),
attributes, criminal themes, products, transports, locations, geographic locations, partners, and (for updates)
the target script. Match existing keys/IDs before adding taxonomy items. Built-in script icon
keys and labels come from `crime-script-generator icons --json`; measure category IDs and their
technique/group translation keys come from `categories --json`. The generator does not import
arbitrary image files. Read relevant context/passages rather than the whole normalized bundle.

`taxonomy-match-candidate` warns when a proposed label resembles a bundle label or a previously
declared new label (checked in list order) at character-trigram similarity >= 0.65. If it is the
same concept, set the existing item's explicit `id` from `prepared/context.json` (even an opaque
one such as `nl-starter:cast:category:7`); otherwise choose a materially distinct label.
Character trigrams can flag substring-style labels such as "Verwerker" and "Eindverwerker".

`--materials` accepts one supported file or a directory. A single PDF does not need a staging
folder. `prepare` creates the Markdown inside its own workspace and records source hashes;
do not create a second Markdown folder to link evidence. Local evidence uses the prepared
source's exact relative `sourcePath` as `filename` and its `sourceHash` or `markdownHash`.
A directly prepared PDF keeps its `.pdf` source name; an externally preconverted Markdown input
has a `.md` source name. Use `sourcePath`, not `markdownPath`. Basenames are accepted for
compatibility but can be ambiguous across subdirectories.

Markdown, text, and CSV files are read directly. DOCX, XLSX, and text-native PDF require a local
`docling` executable for direct conversion. Without Docling, use `pdftotext -layout` (poppler)
for a text-native PDF, pass the resulting local `.md` as `--materials`, or use
<https://erikvullings.github.io/word-convert/> for non-restricted DOCX/PDF only; export XLSX to
CSV or install Docling. Never upload restricted files to a conversion service. Unsupported,
hidden, temporary, executable, and symlink files are ignored. Recursion is opt-in.

Re-running `prepare` preserves authored files. Changed local sources mark linked evidence
`needs-review`; removed sources become `orphaned`.

`status` is safe to run repeatedly. With `--json`, it returns a stable object with `ok`, `issues`,
`nextAction`, and `artifacts`.

### Scene-sized authoring

Create a short header JSON using the `candidate.schema.json` fields, with `script.stages: []`,
explicit `safetyReview`, and taxonomy arrays. The empty stages array is accepted only during
chunked drafting; the completed candidate needs at least one scene. Do not assert that the
safety review passed until checked.
After `prepare`, run:

```sh
crime-script-generator init-candidate --workspace "$WORKSPACE" --file header.json
crime-script-generator add-taxonomy --workspace "$WORKSPACE" --taxonomy cast --file role-1.json
crime-script-generator add-scene --workspace "$WORKSPACE" --file scene-1.json
crime-script-generator add-activity --workspace "$WORKSPACE" --scene-key intake --variant-key review --file activity-2.json
crime-script-generator add-source --workspace "$WORKSPACE" --file source-1.json
crime-script-generator add-scene-claims --workspace "$WORKSPACE" --scene-key intake --file claims-1.json
crime-script-generator status --workspace "$WORKSPACE" --json
```

`role-1.json` is one taxonomy item; use `--taxonomy` with `cast`, `attributes`, `criminalThemes`, `products`,
`transports`, `locations`, `geoLocations`, or `partners`. `scene-1.json` is one scene object
containing at least one M.O. variant and activity;
`activity-2.json` is one activity object; `source-1.json` is one source object; `claims-1.json`
is an array of claims for that scene only. Use their existing schema fields and keys; `stages`
remains the on-disk field for scenes in candidate JSON. The CLI validates each chunk before
atomically updating `candidate.json` or `evidence.json`; it rejects duplicate node/source keys,
unknown scene/variant keys, cross-scene claims, and claims referencing unknown sources.
For a deliberate revision of an existing scene, source, or scene's claims, rerun that command
with `--replace`; activity additions require a fresh key. Full evidence coverage, source
provenance, taxonomy, and safety checks still happen at `status` and `build`. Keep fragments in
the temporary workspace; do not put sensitive content in command-line arguments.
When adding nodes in a scene revision, replace the scene first, then replace its claims.
The claims replacement must contain the complete retained claim set for that scene, not just
claims for the newly added nodes. A claim's node must already exist in that scene.

Machine-readable command envelopes use `schemaVersion`, `command`, `success`, and either `data` or
`error`. Exit codes are stable: `0` success, `3` invalid or incomplete authored data, `4` stale
prepared state, `5` an existing output, `6` document conversion failure, and `7` missing explicit
confirmation. A blocked `status` returns its normal data envelope and exits `3`.

`build` validates the current prepared hashes, complete research, evidence coverage, taxonomy,
hierarchy, safety declarations, duplicate content, ID ownership, and update deletions. It writes
`<script-slug>.standalone.json` without changing the bundle. Choose an output in the temporary
workspace so no file is placed beside or merged into the input bundle. The output is one
GUI-importable JSON model containing one script and its needed taxonomy entries, not a modified
copy of the source bundle. Scene and activity-group icons are discarded during normalization;
only script icons remain.
Sources appear as `script.literature` in that JSON; per-node claims stay in the workspace
`evidence.json`, with `keyToId` and `sourceKeyToLiteratureId` mappings in `reports/build-report.json`.
Unused declared taxonomy produces `unused-taxonomy` warnings in both `status` and the build report.
The report's `unusedTaxonomy` lists omitted declarations; `newTaxonomy` lists only newly created
items that actually ship. Referenced ancestors are retained automatically and are not unused.
Remove genuinely unnecessary declarations; add links only when supported by the evidence.
Output paths are never overwritten by default. Choose a fresh versioned path for each iteration;
use `--overwrite` only with explicit user approval, preserving independent reviewer edits.

Use `--confirm-classification-change` or `--confirm-deletions` only after showing the exact change
to the user and receiving approval.

Review the standalone file in the crime-script GUI. The reviewer may edit content, assign reviewers,
and change review status.

After rebuilding a reviewed draft, re-import the new standalone file in every open browser context.
The GUI stores its imported model locally; reloading a tab does not reread the file, and other
browser tabs or profiles may retain the earlier version. Check the rendered label and description
in each active review view before reporting that it has been refreshed.

If the user requested separate handoff copies, compare them with the prior workspace outputs
before replacing them. Preserve restricted file permissions and never overwrite independent
reviewer changes. Updating a disk file does not update an already imported browser model.

The default handoff ends at the standalone file. The user imports and reviews it in the GUI;
do not invoke `merge` unless explicitly requested later. If requested, `merge` compares GUI
edits with the last build. For each evidence-bearing changed node, decide
whether the previous evidence still applies. If not, add replacement source keys or accept an
`unsubstantiated-after-human-edit` marker. Non-interactive runs use a versioned review-answer JSON
file. Merge refuses stale target scripts and writes:

`<bundle-basename>-<script-slug>.json`

The original bundle remains unchanged.

## Research protocol

1. Read the brief, prepared context, and relevant portions of provided local documents.
2. Extract source-supported activities, roles, resources, traces, and measures. Use the supplied
   documents as the primary evidence, checking contradictions, alternative explanations, and
   missing perspectives within them. Never present a single document as independent corroboration.
3. If no adequate local documents exist, or the user asks for enrichment, research authoritative
   public sources. Supplement local documents when essential claims cannot otherwise be supported;
   do not fill gaps with model memory or invented details. Ask before broadening the requested scope.
4. Keep web queries generic when working with restricted material. Record visited URLs and decisions
   in `research-log.json`; with local-only research, do not invent web entries. Complete its two
   closing checks only after actually assessing contradictions and missing perspectives.
   Before sending a proposed query or URL, run the local privacy preflight below.
5. Store short supporting passages, locators, provenance, reliability rationale, and hashes in
   `evidence.json`. Link evidence claims to candidate node keys. Do not copy complete works.
6. Stop only when all core factual nodes have adequate evidence; omit unsupported optional claims.

Age alone does not invalidate a source. Report its age. A source already marked invalid remains
blocking until replaced or explicitly repaired.

### Privacy preflight

Write proposed requests to a separate local JSON array, for example
`[{"query":"generic public oversight guidance"},{"url":"https://example.org/public-guidance"}]`.
This is not a research log and requires no invented visit dates or research decisions. Run:

```sh
crime-script-generator check-research --workspace "$WORKSPACE" --file proposed-requests.json --json
```

Only send the requests after the check passes and a manual privacy review. It works after
`prepare`, before any candidate exists, reads local files only, and records no visits or decisions.
The checker rejects matching names, identifiers, filenames, and 3-6-word phrases with at least
three non-function words. English/Dutch function words do not alone make a phrase distinctive.
This heuristic is not proof of safety: keep sensitive information local even if no match is found.
`status` and `build` also check the actual research log. Keep that log truthful; a failed check
is not permission to rewrite the history of requests already sent.

### Evidence states and inferences

Claim states are `valid`, `needs-review`, `orphaned`, `invalid`, and
`unsubstantiated-after-human-edit`; an omitted claim state behaves as `valid`.
Required nodes need a usable claim linked to a valid source. `needs-review` does not provide
coverage. A valid link means the passage supports the assertion; it does not establish that an
analyst-proposed measure is documented or effective. Qualify supported inferences in the node's
reader-facing text as well as its claim `note`, which is not rendered in the GUI.
Resolve, qualify, or omit unsupported assertions rather than changing their state to pass a build.
Describe conflicting accounts with their citations and uncertainty. Use a condition only for
an actual prerequisite, facilitator, or enforcement factor, not as a generic conflict container.

## Source hierarchy

Prefer, in order:

1. Legislation, court decisions, treaty bodies, and official government guidance.
2. Police, prosecution, inspectorate, regulator, and international-organization publications.
3. Peer-reviewed research and recognized professional standards.
4. High-quality journalism for named-case context only.
5. Encyclopedias for explicitly secondary historical context only.

Anonymous, SEO, social-media, model-memory, and unattributed claims do not count as evidence.

## Candidate quality bar

Every stage must explain its role in the overall process. Each activity needs:

- a concrete event;
- an unnumbered label and a concrete `description` of the actual event (the GUI adds numbering);
- source-supported `observableTraces` as potential artefacts and an optional `decisionPoint` as an
  analyst's verification question, exported separately from the reader-facing activity description;
- only applicable role, attribute, and transport keys.

For source tables with setting, hulpmiddelen, and roles, make a per-activity coverage check rather
than copying only the event labels. Map the actual function to `castKeys`, equipment and other
applicable resources to `attributeKeys`, and vehicles to `transportKeys`. Put reusable, broad
places in `taxonomies.locations` and link them through variant `locationKeys`; the current model
has no activity-level location field, so state an activity-specific setting in its `description`.
Keep the source's concrete non-operational categories and mark optional or speculative items as
such. Do not invent a role or tool merely to fill an empty cell. Check the generated JSON:
activities must retain their role/attribute/transport links, each relevant variant its locations,
and each sourced activity its distinct setting. In the viewer, equipment is grouped by variant
even though the JSON links it to individual activities.

The generated description may not contain the normalized activity label. Each description should
say who does what and in what broad context without procedural crime-enabling detail. Distinguish
documented events from assumptions. Replace vague references to "the source" with supported
specifics or an explicit, relevant qualification. Do not present signs of an event or an
investigator's decision as the event itself.

Each indicator needs an observation, corroboration method, plausible benign alternatives, and
relevance. Corroboration means checking the observation against independent evidence; it is not
proof by itself. Each measure needs a partner or owner, decision moment, intended effect, category,
and evidence. A measure has no free-form candidate `description`: its exported description is
assembled from `decisionMoment` and `intendedEffect`. Use short clauses in those fields.
Choose `category` from `categories --json` and store the ID, such as `2_1`, not a translated
label or a newly invented category. Choose `0_0` only when "other" is genuinely appropriate.
Write all reader-facing text in the brief's content language. Existing terminal punctuation is
preserved. Exact or near-duplicate final descriptions at similarity >= 0.92 block builds;
identical trace sets (ignoring order, repeats, case, punctuation, and whitespace) produce a
non-blocking `duplicate-observable-traces` warning even when narratives differ. Verify whether
shared traces are justified. The separate taxonomy-match warning uses >= 0.65.
Neither threshold is an editorial quality score.

### Final output QA

Compare the built JSON against the candidate and supporting evidence before handoff:

- Confirm authored descriptions remain action narratives. Verify that `observableTraces` and
  `decisionPoint` survive as structured fields in the built JSON; the GUI and reports show them
  separately; the Dutch question label is "Toetsvraag", distinct from indicator "Verificatie".
  Legacy candidates without descriptions retain their fields and produce a
  `missing-activity-description` warning. Explicit empty descriptions fail validation: omit the
  optional field if unavailable. `hasDesc` refers only to the narrative, not traces or questions.
- Verify applicable cast, equipment, transports, and locations survive. Cast and decision points
  are optional; add only source-supported links. Each variant needs activities, selected variants
  must resolve, and condition types must be legal.
- Check indicator corroboration/alternatives/relevance and measure timing/effect in the chosen
  language. Every measure category must resolve to the GUI catalogue and partners must exist.
- Review `unusedTaxonomy` by ID, including ancestor reachability, rather than comparing counts.
  Resolve every error and material warning; understood warnings need not make `issues` empty.
- Inspect reader-facing prose for punctuation, repeated words, and unintended language mixing.
  Preserve valid URLs, names, quotations, abbreviations, and deliberate ellipses; a whole-file
  regex scan cannot distinguish them from prose defects.

Restricted classification allows more concrete categories, dependencies, handoffs, evidence, and
intervention windows. It never permits operational instructions, exact exploitable parameters,
vulnerable security details, or evasion advice.

## Update rules

Set `existingScriptId` to the target script ID. Keep `scriptId` identical. Reuse `existingId` for
every retained stage, variant, activity, indicator, measure, and condition. Declare intended
removals in `script.removeIds`; omission alone never deletes an existing node.

The target script hash is guarded from `prepare` through `merge`. Unrelated bundle changes are
allowed. If the target changed, re-prepare and reconcile rather than forcing the merge.

## Fail safely

- Missing web tools: stop or use only sufficient available sources.
- Ambiguous taxonomy or materially conflicting evidence: ask the user.
- Missing Docling: for text-native PDFs, run `pdftotext -layout input.pdf staging.md` (poppler)
  locally and pass `staging.md` via `--materials`; never upload restricted files to a conversion service.
- Stale brief, bundle, or target: run `prepare` and reconcile changes.
- Existing output: choose a new path; use overwrite only with user approval.
- Invalid or unsupported source: replace it, do not downgrade or silently ignore it.
