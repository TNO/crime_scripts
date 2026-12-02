# Crime Script Generator CLI

`@crime-script/generator` turns researched, structured input into a validated standalone crime
script. The CLI is provider-neutral and contains no LLM: it prepares read-only taxonomy context
and validates files, while a person or an AI assistant performs the research and authors the
candidate. The optional `merge` command is not needed when the user imports the standalone JSON
through the GUI review tool.

Commands never modify the input bundle.

## Build and run the executable

Install the workspace dependencies from the repository root:

```sh
pnpm install
```

The recommended way to test the distributable CLI is to compile the standalone executable with
[Bun](https://bun.sh/):

```sh
pnpm --filter @crime-script/generator build:binary
export PATH="$PWD/packages/script-generator/dist:$PATH"
```

The executable is now available as `crime-script-generator`:

```sh
crime-script-generator --help
crime-script-generator --version
crime-script-generator icons
crime-script-generator categories --json
pnpm --filter @crime-script/generator test
```

## Run from source during development

For a faster edit-test cycle without compiling the standalone executable, use the package's
development launcher:

```sh
./packages/script-generator/bin/crime-script-generator --help
```

This Bash script is the `bin` entry declared in `package.json`. It starts `src/cli.ts` with Node's
TypeScript stripping enabled, so it still requires Node.js and the installed workspace
dependencies. It is convenient for local development but is not standalone or suitable for the
Windows release. The Bun build packages the application into the release executable and is
therefore the preferred route for distribution testing.

If you use the source launcher, either replace `crime-script-generator` in the examples below with
its path or temporarily add it to `PATH`:

```sh
export PATH="$PWD/packages/script-generator/bin:$PATH"
```

## Preferred workflow: let an agent run everything

The CLI deliberately does not contain an LLM. An agent reads `prepared/context.json` to reuse
roles, attributes, criminal themes, products, transports, locations, geographic locations, and partners from the
starter bundle; `icons --json` lists built-in script icons and `categories --json` lists measure
category IDs shared with the GUI. It uses supplied documents
as primary evidence, researching the web for scripts without local documents or when external
enrichment is requested. For essential gaps in supplied documents, it asks before expanding
research. It authors `candidate.json`, `evidence.json`, and `research-log.json`;
the CLI then validates those files and builds one GUI-importable standalone JSON.
Assign script-level themes with `script.criminalThemeKeys`; add entries to the hierarchical
`taxonomies.criminalThemes` list with `add-taxonomy --taxonomy criminalThemes`.

You do not need to run `init`, wait for `prepare`, and then hand the workspace to an LLM. Invoke the
skill once. The agent should ask for any missing scope decisions, create an isolated temporary
workspace, control every CLI command, read the prepared materials, perform the research, author and
repair all three files, and build the standalone JSON. It should preserve the workspace until the
review cycle is finished, without merging into the input bundle.

The normal user interaction is therefore:

```text
User: request a new script or update
Agent: ask only for missing scope or safety decisions
Agent + CLI: init -> prepare -> research -> author -> validate -> build
User: review and incorporate the standalone JSON in the GUI
```

There is no LLM handoff after `prepare`: that is only an internal phase transition in the
agent-controlled workflow. The user-facing handoff occurs after `build`; the user handles import
and review in the GUI.

This repository includes the project skill at
[`../../.agents/skills/crime-script-generator/`](../../.agents/skills/crime-script-generator/).
In a Copilot session opened on this repository, ask the agent to use that skill. A complete request
for a new script can be as simple as:

> Use the crime-script-generator skill to create a public Dutch crime script about a fictional
> document-control process. Use `packages/gui/public/starter-bundles/nl.json` as the source bundle.
> The purpose is defensive analyst training in the Netherlands, at an orienting detail level. Use
> `builtin:document-check` as the icon. Research authoritative public sources, build a standalone
> JSON file, and stop before merge so I can review it in the GUI.

For a script based on local material, include the file or directory and its sensitivity:

> Use the crime-script-generator skill to create a restricted Dutch script about [subject], using
> the restricted bundle at `/path/to/bundle.json` and the local restricted source material in
> `/path/to/materials`. Keep all restricted content local. Build the standalone JSON and stop for
> my GUI review; do not merge, overwrite, delete, or change classification without asking me.

For an update, name the existing script ID:

> Use the crime-script-generator skill to update
> `nl-starter:script:arbeidsuitbuiting` in `/path/to/restricted-bundle.json`. Reuse retained node
> IDs and existing taxonomy where possible. Build a standalone JSON and stop before merge.

The agent should perform this workflow:

1. Collect any missing scope decisions and verify `crime-script-generator --version`.
2. Create an isolated temporary workspace, run `init` and `prepare`, then inspect
   `prepared/context.json` and local converted materials.
3. Research authoritative sources and explicitly search for contradictions and missing
   perspectives. For restricted material, preflight proposed queries/URLs locally with
   `check-research --workspace "$WORKSPACE" --file proposed-requests.json --json` before sending.
   The file is an array of `{ "query": "..." }` or `{ "url": "..." }` objects, not a visit log.
   A passing heuristic check still requires manual privacy review.
4. Write a short candidate header and assemble taxonomy items and scenes one at a time with
   `init-candidate`, `add-taxonomy`, and `add-scene`. Register sources and link scene claims with
   `add-source` and `add-scene-claims`;
   add later activities with `add-activity`. Write `research-log.json` separately. See
   [the skill reference](../../.agents/skills/crime-script-generator/REFERENCE.md#scene-sized-authoring)
   for fragment shapes and commands.
5. Run `status --json`, repair every blocking issue, and repeat until the next action is `build`.
6. Run `build` with an output path in the temporary workspace and give you the standalone JSON
   for GUI review.
7. Stop. Do not merge unless separately requested.

If skills are not discovered automatically in another agent environment, tell the agent to read
`.agents/skills/crime-script-generator/SKILL.md` before starting. Do not ask a general chat model to
produce only `candidate.json`: the evidence and research-log files are required parts of the
validated workflow.

## Manual end-to-end trial for CLI development

You normally do not need these steps when using the skill: the agent performs them. This manual
walkthrough is useful when developing or diagnosing the CLI itself. It uses the public Dutch
starter bundle as read-only input and creates the workspace in a temporary directory:

```sh
BUNDLE="$PWD/packages/gui/public/starter-bundles/nl.json"
WORKSPACE="$(mktemp -d)/document-check"

crime-script-generator init \
  --bundle "$BUNDLE" \
  --workspace "$WORKSPACE" \
  --script-id generated:nl:script:documentcontrole-test \
  --subject "Fictieve documentcontrole" \
  --purpose "De generator veilig van begin tot eind testen" \
  --geography "Nederland" \
  --content-language nl \
  --classification public \
  --source-sensitivity public \
  --detail orienting \
  --script-icon builtin:document-check \
  --non-interactive

crime-script-generator prepare --workspace "$WORKSPACE"
crime-script-generator status --workspace "$WORKSPACE"
```

At this point, `status` reports `write-candidate`. This is expected: the CLI does not invent the
content. A blocked status exits with code `3`, even though it successfully reports the next action.

In this manual walkthrough, this is the point where LLM work would occur. In the preferred
skill-driven workflow, the same agent that ran `init` and `prepare` continues immediately: it reads
`brief.yaml`, `prepared/context.json`, and any converted source materials; researches the subject;
and writes small fragments, which the CLI assembles into `candidate.json` and `evidence.json`.
It writes `research-log.json` separately, then runs `status` and repairs its authored files until
the next action is `build`.

The complete division of work is:

```text
CLI: init -> prepare
LLM/agent + CLI: research -> header + scenes + sources + scene claims -> candidate.json + evidence.json
LLM/agent: research-log.json
CLI: status -> build
Human: review and edit the standalone JSON in the GUI
Human: incorporate the standalone JSON in the GUI
```

The workspace files are:

| File | Written by | Purpose |
|---|---|---|
| `brief.yaml` | CLI during `init` | Scope, classification, source sensitivity, language, and input bundle |
| `prepared/context.json` | CLI during `prepare` | Existing script and taxonomy context for the agent to reuse |
| `candidate.json` | CLI from agent-authored fragments | Script, scenes (`stages` in JSON), activities, indicators, measures, and taxonomy additions |
| `evidence.json` | CLI from agent-authored fragments | Sources, supporting passages, provenance, hashes, and claim-to-node links |
| `research-log.json` | LLM/agent | Search decisions, visited URLs, contradictions, and missing perspectives |

The JSON Schemas and shape-only examples are in
[`../../.agents/skills/crime-script-generator/`](../../.agents/skills/crime-script-generator/).
Do not treat the example source or placeholder evidence as actual research.

Run `status` while authoring. Its `--json` output is convenient for tooling:

```sh
crime-script-generator status --workspace "$WORKSPACE" --json
```

When it reports `build`, create a standalone file:

```sh
STANDALONE="$WORKSPACE/documentcontrole.standalone.json"
crime-script-generator build --workspace "$WORKSPACE" --output "$STANDALONE"
```

Import the standalone JSON into the crime-script GUI, review and edit it, assign reviewers, and
export the reviewed JSON. Then merge that reviewed file:

```sh
REVIEWED="$HOME/Downloads/documentcontrole.standalone.json"
crime-script-generator merge \
  --workspace "$WORKSPACE" \
  --standalone "$REVIEWED" \
  --yes
```

Only pass `--yes` after reviewing the exact file being merged. The command writes a new bundle
beside the source bundle; it does not overwrite the source.

## Add local source material

Pass a single supported file (including a PDF) or a directory during initialization:

```sh
crime-script-generator init \
  --bundle "$BUNDLE" \
  --workspace "$WORKSPACE" \
  --materials "/absolute/path/to/source.pdf"
```

`prepare` creates the converted Markdown and metadata inside its own workspace. Do not create
a separate Markdown folder for evidence: `evidence.json` links claims to the prepared source's
relative filename and hash. Markdown, text, and CSV files are read directly. DOCX, PDF, and XLSX
conversion requires a local `docling` executable. Restricted documents must remain local and
must not be uploaded to an external conversion service.

After material changes, rerun:

```sh
crime-script-generator prepare --workspace "$WORKSPACE"
```

Changed sources mark linked evidence as `needs-review`; removed sources become `orphaned`.
Use the exact relative `sourcePath` and recorded `sourceHash` or `markdownHash` from `state.json`
for local evidence. Directly prepared PDFs retain `.pdf`; externally preconverted inputs retain
their `.md` source names.

## Authoring and export compatibility

Measure `category` values must be GUI IDs from `categories --json`, not translated labels.
The command returns `id`, `labelKey`, and `groupKey`; those keys identify the technique and strategy.
Existing drafts with free-text categories must be explicitly mapped to appropriate IDs before
building; the generator does not guess. `0_0` is the explicit "other" choice.
Measures use `label`, `decisionMoment`, and `intendedEffect`, not a free-form candidate description.
Generated prose preserves existing sentence endings instead of adding duplicate full stops.

Authored activity descriptions are exported unchanged. Since CLI 0.1.3, `observableTraces` and
`decisionPoint` also survive as structured activity fields, displayed separately in the GUI and
reports. Traces describe potential checkable artefacts, not proof; `decisionPoint` is an analyst's
verification question ("Toetsvraag" in Dutch), not an offender decision. Legacy candidates without
a description keep their structured fields without generating replacement prose and receive a
non-blocking `missing-activity-description` warning. Explicit empty descriptions fail validation;
omit the optional field when no narrative is available. `hasDesc` reflects the narrative alone.
Identical normalized trace sets produce `duplicate-observable-traces` warnings independently of
description similarity; shared traces can be legitimate, so this does not block a build.
Existing script JSON without these optional fields remains valid.
Script icons are supported; scene and activity-group icons are not.

Standalone exports include only reachable taxonomy and its ancestors. Unreferenced declarations
produce non-blocking `unused-taxonomy` warnings. `reports/build-report.json` lists them under
`unusedTaxonomy`; `newTaxonomy` includes only new entries actually present in the export.

When revising a scene, replace its nodes before replacing the complete scene claim array.
Claim notes stay in the evidence/report files: qualify analyst inferences in reader-facing prose
too. Keep unresolved evidence states honest instead of changing them to satisfy coverage.
See the [skill reference](../../.agents/skills/crime-script-generator/REFERENCE.md#final-output-qa)
for the final candidate-to-export checks.

For iterative builds, select a fresh versioned output path. `--overwrite` exists but requires
explicit approval; preserve files containing independent reviewer changes.

## Update an existing script

Initialize with both IDs set to the existing script ID:

```sh
crime-script-generator init \
  --bundle "$BUNDLE" \
  --workspace "$WORKSPACE" \
  --script-id nl-starter:script:arbeidsuitbuiting \
  --existing-script-id nl-starter:script:arbeidsuitbuiting \
  --subject "Arbeidsuitbuiting" \
  --purpose "Bestaand script actualiseren" \
  --geography "Nederland" \
  --content-language nl \
  --classification restricted \
  --source-sensitivity restricted \
  --detail practical \
  --script-icon builtin:labour-exploitation \
  --non-interactive
```

Reuse each retained node's `existingId`. List deliberate removals in `script.removeIds`; omission
alone never deletes an existing node. Classification changes and removals need explicit build
confirmation after the exact changes have been reviewed.

## Common failures

| Result | Action |
| --- | --- |
| `prepare-required` | Rerun `prepare`, then reconcile changed context or material |
| `write-candidate` | Create `candidate.json`; the CLI deliberately does not generate it |
| `add-evidence` | Complete source records, claims, and both closing research checks |
| `fix-candidate` | Correct the reported schema, taxonomy, hierarchy, safety, or content issue |
| `output-exists` | Choose a new output path; overwrite only with explicit approval |
| `review` | Open the standalone JSON in the GUI and review it |
| `merge` | Merge the reviewed standalone file after approval |

Exit codes are stable: `0` success, `3` invalid or incomplete authored data, `4` stale prepared
state, `5` existing output, `6` document conversion failure, and `7` missing confirmation.

For evidence policy, update safeguards, merge review answers, and recovery procedures, see the
[skill reference](../../.agents/skills/crime-script-generator/REFERENCE.md).
