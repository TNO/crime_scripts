# Crime Scripts

A web application to create crime scripts.

## Installation

The application is a mono-repository, developed in TypeScript. It typically consists of the following packages:

## Development

```bash
pnpm i
npm start
```

The first GUI start, test, typecheck, or build fetches the pinned public
`workspace-platform` Git commit and compiles its local provider into ignored
`artifacts/workspace-platform/`. Git and network access are required for that build-time
preparation; subsequent browser use does not fetch the provider. Run
`pnpm install --frozen-lockfile` first when setting up a clean checkout.

For cold offline startup, open the deployed app online first and allow its service
worker to finish installing. The browser may evict its cache; revisit online if
offline startup stops working. The cache contains only the versioned app shell,
built-in icons and public starter bundles, never user workspaces or API responses.
Guide images and other resources outside the app shell require a connection.
Updates activate after tabs using the previous version are closed.

The pnpm patch for `mithril-materialized@4.1.0` keeps Space as text input inside
`SearchSelect`, while preserving keyboard selection on the picker trigger.

## Crime-script data

Scenes own their activity-group variants directly. Reusable taxonomies such as roles, attributes, transports, locations, products, and partners remain shared across scripts.

Activities can optionally retain `observableTraces: string[]` and `decisionPoint: string`.
The activity inspector edits traces one per line and labels `decisionPoint` as a verification
question for the analyst. The viewer, Word report, and Markdown export keep both separate from
the action narrative. Traces are potential artefacts to verify, not proof or interpreted indicators.
Existing scripts need no migration or invented field values; outline edits and JSON round-trips
preserve the optional fields.

In the taxonomy editor, administrators can merge two items of the same type: the retained item's label and details win, while references in categories and in both public and restricted scripts are redirected to it. Review the retained item's details before merging, because a public script referencing it will include it in public exports. The merge remains cancellable until the taxonomy changes are saved.

Legacy JSON models with a top-level `acts` collection and schema-version-2 models are migrated when loaded. Scene, variant, and track IDs are preserved, while a reused legacy act is copied into each owning script so later edits cannot affect another script. Newly saved and exported models use `schemaVersion: 3`.

The standalone workspace is stored by the shared local provider under
`CSS_WORKSPACE_PLATFORM_DATA`, isolated from other apps on the same origin. On the first
load of an existing browser workspace, PAX validates it, records a migration backup, and
saves it to the provider. The original
`CSS_MODEL` remains untouched as a recovery copy; later edits update the provider,
not that old key. Existing `CSS_PREVIEW_MODEL` data is copied into a separate
preview workspace in the provider and retained in the old key until the preview is
merged or reset. An older PAX version may therefore display the old `CSS_MODEL` rather
than subsequent edits: export the current
workspace before switching versions. It may also show an old preview. Invalid provider
data stops loading instead of silently falling back to the old copy.

Before a load-time migration or repair replaces data, PAX validates the result and stores a versioned
backup in the same browser and origin. Each backup keeps the original model, preview, and imported
source where applicable. If backup storage is unavailable or full, the replacement is stopped.
Backups can contain restricted content and grow with each migration; they are deleted by **Reset all
local app data**, so export anything needed before resetting or clearing browser storage.

To recover a backup when the app cannot start, open the browser developer console on the same PAX
origin and run the following. It downloads the most recent prior model as a JSON file; import it
through PAX after resolving the problem. For the source, replace `.model` with
`[backup.entries.at(-1).sourceLocation]`; for the preview use `.preview`. If that value is null,
choose an earlier entry from `entries` instead.
Store the downloaded file securely.

```js
const backup = JSON.parse(localStorage.getItem('CSS_MODEL_MIGRATION_BACKUP_V1'));
const data = backup.entries.at(-1).model;
if (!data) throw new Error('No model in this backup entry');
const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
const link = document.createElement('a');
link.href = url;
link.download = 'pax-migration-backup.json';
link.click();
setTimeout(() => URL.revokeObjectURL(url), 1000);
```

References receive an ID as soon as they are added. On loading an older workspace or JSON
file, empty reference drafts are removed and references with content but no ID receive one.
Recovery preserves source content, reports the changes, and saves the repaired workspace.

The core package provides managed catalogue and workspace-document adapters. In Taxonomy
settings, **Managed** mode reads/publishes immutable catalogue revisions and lists authorized
workspaces plus their draft, published, and received script documents. The existing viewer and
editor operate on a detached in-memory model loaded from the document's pinned catalogue
revision. Document saves use the platform revision as a compare-and-swap expectation; conflicts
are shown without retry or overwrite. Publication and withdrawal use the platform's document
publication endpoint. Related script IDs remain in the document and targets not present in the
independently authorized target list are rendered as unavailable.

Managed catalogue/document content and access tokens are never written to localStorage,
IndexedDB, CacheStorage, or the offline shell. Requests use `no-store`, and the platform marks
account, document, grant, directory, and sharing responses no-store as well. The OIDC access
token remains in memory; temporary PKCE transaction state uses sessionStorage to complete the
redirect. Workspace switches, sign-out, authorization failures, and revoked workspace access
clear managed content and the in-memory token. Standalone mode and its local provider are
unchanged.
While a managed document is open, its access is revalidated every 30 seconds; revoked document
or workspace access clears the in-memory model. Network and server failures are surfaced in the
panel instead of being treated as a successful check.

Workspace owners and admins can grant or revoke per-document read/edit access for an active
member using that member's exact OIDC issuer and subject. The platform remains the authorization
authority and this surface does not list existing grants. Owners can offer published scripts,
and workspace owners/admins can request published scripts, approve/accept or deny offers, revoke
sharing, and make independent copies when the source permits forking. Managed revision
validation checks catalogue pins, PAX dependencies, and classification values, but is not a
complete validator for arbitrary untrusted PAX JSON. Deployment-specific OIDC callback
configuration must be tested separately.

On first launch, users choose the fixed Dutch starter library at `/starter-bundles/nl.json` or an empty workspace. Starter imports are explicit and preserve local conflicts by default. Script language, AI/review provenance, starter origin, and source usage notes remain in JSON and Word exports.

The Dutch and English public starter bundles retain their own taxonomy IDs and include descriptions, synonyms, and category ancestry from matching taxonomy items used by their public scripts. Taxonomy exclusive to restricted scripts is not included in the public bundles.

Starter bundle 1.0.7 repairs measure categories to use shared catalogue IDs in both languages.
General response or support measures outside the situational-prevention techniques use `0_0`
(other). Legacy JSON's `other` category and missing categories normalize to that same ID;
unrecognized custom categories remain visible for explicit analyst review rather than being guessed.
Existing browser workspaces are not overwritten: re-import the updated starter library and review
its replacement choices to update previously imported scripts.

The Dutch and English starter libraries each contain seventeen AI-assisted, unreviewed public-safety scripts. Their original content is available under CC BY 4.0; third-party bibliography items retain their own rights. See `/starter-bundles/NOTICE.nl.md` and `/starter-bundles/NOTICE.en.md`. Icon requirements for the separate catalogue work are recorded in `/starter-bundles/icon-requirements.nl.json` and `/starter-bundles/icon-requirements.en.json`.

Every script has a `public` or `restricted` classification and a stable family ID that links counterparts. The global script mode defaults to public and is only persisted after the user switches it. Public exports omit restricted scripts and their private-only taxonomy data. Restricted JSON and Word exports require confirmation and use classified filenames and document headers; permanent links are unavailable when their model contains restricted content.

The application-level icon catalogue is available in `/icons/catalogue.json`, so built-in icons remain available in empty workspaces and single-script exports only need to retain their stable `builtin:*` key. Uploaded images remain embedded as data URLs. The supplied source artwork is retained in `src/assets/icons/`; its optimized catalogue counterpart is served from `/icons/`. Catalogue provenance and licensing are documented in `/icons/NOTICE.md`. Optimize catalogue artwork before committing changes:

```bash
pnpm --dir packages/gui icons:optimize
```

## Deployment to GitHub docs

```bash
pnpm i
npm run build:domain
```
