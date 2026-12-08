# Radar marketplace

Radar can be distributed as `radar@radar-marketplace` from the intentionally
public [RehanSaeed/Radar](https://github.com/RehanSaeed/Radar) repository.
This is a custom marketplace, not publication to GitHub's curated/default
marketplace. It does not create a permanent sidebar item.

## Publish the first version

1. Review the PR, its current-head checks and the installation limitations below.
   After explicitly approving the change, merge it into `main`. Nothing needs
   uploading to npm, a Gist, an external service or a second repository.
2. Confirm that intended users can sign in to Copilot and that their account
   and enterprise policies allow plugin installation. Publishing this catalog
   does not grant access to connected services.
3. Share `RehanSaeed/Radar#radar-distribution` as the marketplace source.
   The published catalog is `.github/plugin/marketplace.json` on that branch; the stable
   marketplace name is `radar-marketplace`, not the repository's name.
4. Have each recipient follow the app installation steps below. Publishing a
   catalog does not install or enable its plugins for anyone.

A GitHub Release is optional for this branch-based catalog. Source branches
do not contain a complete installable payload. Test a locally built archive in
an isolated profile; do not repoint an existing user's marketplace for a test.

After the `Tests` workflow succeeds for a push to `main`, the distribution
workflow publishes its tested archive to the separate `radar-distribution` branch.
Its `source-revision.txt` identifies the source commit. If a newer main commit
already exists, the older run does not publish. The catalog can also be added
using `RehanSaeed/Radar#radar-distribution`; the standalone folder URL uses
`tree/radar-distribution/.github/extensions/radar`. These are alternative
installation sources, not an automatic migration of existing installations.
The branch contains the extension at its normal path, not inside `dist/`.

Release Drafter maintains a draft with semantic versions and merged PR notes.
Enable GitHub immutable releases before preparing a new release. An owner runs
the **Prepare release assets** workflow with the draft tag and the exact tested
current-main SHA. It tests the archived versioned payload, pins the draft to that
SHA and uploads and verifies its ZIP and checksum. The workflow token cannot read
the repository's administrator-only immutable-release setting: an administrator
must check it is enabled both before preparation and immediately before publishing.
Review the draft and successful workflow before publishing: verify its target
SHA and the archive's `source-revision.txt` still match the intended source and
that both assets are present. Ensure the tag does not already exist. Publishing
then locks the assets and tag. Do not publish an incomplete or stale draft. The ZIP
contains a repository-shaped marketplace and can be extracted for local plugin
installation. A GitHub Release asset URL is not the documented app folder-URL
installer; use a supported marketplace or folder source instead. Publishing a
release does not update a live installation or change the main-update contract.
If preparation fails after an upload, the draft may contain partial assets;
inspect and reconcile it before retrying. Never publish that partial draft.

Public/default marketplace inclusion would require a separate submission to
that marketplace's maintainers, their review, and a distribution/access decision.
This custom catalog neither requests nor implies that inclusion.

## Add, install and open in the app

1. Use a current GitHub Copilot desktop app with plugin canvas support. Sign in
   with your own account. Enterprise Managed User and enterprise plugin
   policies can prevent access or installation; do not change repository
   visibility or bypass those policies.
2. Verify the distribution source revision as described below. Open **Customize**, then the marketplace settings control beside the
   marketplace dropdown. Add `RehanSaeed/Radar#radar-distribution` as a
   marketplace repository. Review any access, trust or installation prompts.
3. In **Customize** browse/search for **radar** in **radar-marketplace**, then
   select **Install** and approve it yourself. In **Installed**, confirm that
   the plugin is enabled. Adding the marketplace alone is not installation.
4. Start a new local session. Ask:

   > Open the Radar canvas (`canvasId: radar`) with `dashboardId: default`.

   Radar opens as a canvas panel. If multiple Radar providers are available, ask
   the agent to inspect the available canvases and use the plugin provider
   `plugin:radar:radar`. Avoid enabling a standalone copy and plugin copy
   together; see the transition notes below.

5. Connect your own Azure DevOps MCP account when you want Azure DevOps data.
   Discover your own coordination groups and configure your own project/PRs.
   `default` is a neutral dashboard ID: there is no embedded project, colleague
   configuration, shared credential or shared dashboard backend.

Before using provider-specific features, review the
[installation dependencies](development.md#installation-dependencies): GitHub
sources also need the GitHub MCP server; Azure DevOps policy checks and PR
completion need Azure CLI with a separate Radar profile; optional contribution
calendars need GitHub CLI. Radar does not install or sign in these dependencies.
Without the Azure CLI profile, use Azure DevOps to review and complete PRs.

The official app flow above is documented by GitHub; it is not evidence that
this PR has exercised the desktop installer, account prompts or panel rendering.
See the exact evidence boundary below.

For CLI users, the corresponding catalog operations are:

```powershell
copilot plugin marketplace add 'RehanSaeed/Radar#radar-distribution'
copilot plugin marketplace browse radar-marketplace
copilot plugin install radar@radar-marketplace
```

CLI installation is not, by itself, proof that a desktop app using another
profile or execution host sees the plugin. Use the app's own Customize flow.
Radar's interactive canvas requires a canvas-capable host, not a plain terminal.

## Publish updates and roll back

1. Change audited source, build the self-contained production assets, and run
   the checks in [development.md](development.md), including
   `npm run check:marketplace` with a current CLI.
2. Keep the source manifest versions consistent and the plugin name, marketplace
   name and canvas ID stable. Release Drafter chooses the next semantic version;
   the release build stamps that version into both manifests.
3. Review the complete diff for runtime state or private data. Merge the reviewed,
   passing PR into `main` only with owner authorization. Wait for successful
   current-main tests and distribution publication.
4. Verify the pinned distribution commit's `source-revision.txt` equals the
   intended current `main` commit before replacing anything. If it does not, or
   publication failed or is missing, stop and retain the existing installation.
   The source manifest version does not advance on every main build, so do not
   assume a marketplace update alone replaces the installed payload. Use a
   verified, pinned distribution for the replacement, verify the installed
   payload hashes, and reopen the dashboard. Do not reload a live dashboard on
   someone else's behalf.

For a rollback, revert the source change in a new reviewed PR and publish a
**new higher version** containing the known-good implementation. Refresh/update
clients again; moving a tag or merely lowering the version is not a reliable
rollback strategy. The distribution branch moves; verify and pin its commit
for each update rather than assuming it is current.

## Layout and compatibility

```text
.github/
  plugin/marketplace.json     # Catalog; source "./.github" is repository-relative
  plugin.json                 # Plugin root is .github, not the repository root
  extensions/
    radar/
      copilot-extension.json  # Standalone installer format version 1
      extension.mjs           # SDK entry point
      *.mjs                   # Bundled helpers
      radar.png               # Icon relative to extension.mjs
      LICENSE                 # Radar's MIT license
      THIRD-PARTY-NOTICES.txt # Licenses of packages bundled into *.mjs
      web/index.html          # Published self-contained production UI
      web/THIRD-PARTY-NOTICES.txt # Licenses of packages bundled into the UI
```

The legacy Copilot plugin manifest deliberately uses
`"extensions": ["./extensions"]`. This names a container of immediate provider
subdirectories, relative to the **plugin root**. Pointing it at Radar's entry
directory instead does not discover the provider in the tested runtime.
Do not add an Agent Plugins `$schema` without migrating the manifest:
Agent Plugins uses a namespaced object for `extensions`, not this path array.
The `.github` source also contains inert catalog/workflow metadata; it does not
include the repository's development dependencies or any user runtime state.

The host resolves `@microsoft/copilot-sdk/extension` and routes the provider's
`joinSession` canvas registration to the desktop renderer. Never install or
bundle that SDK into Radar. The renderer loads the returned loopback URL;
`web/index.html` contains the production Vue/JS/CSS, without npm, a dev server,
source files outside the extension folder or a UI CDN. The icon and web paths
stay relative to `extension.mjs`. `copilot-extension.json`'s numeric version is
an installer format version, not the plugin's semantic release version.

New repository-folder installations use:

```text
https://github.com/RehanSaeed/Radar/tree/radar-distribution/.github/extensions/radar
```

Before migrating an old `main` folder or marketplace installation, resolve the
current `main` SHA, wait for its required checks and distribution workflow,
resolve the `radar-distribution` commit SHA, and read `source-revision.txt` at
that exact commit. Proceed only if it equals the intended current `main` SHA.
Use that pinned distribution commit for the replacement, verify the installed
payload hashes against it, then reload extensions and reopen Radar. Serialize
updates and preserve unrelated extension files and all dashboard artifacts.
Never replace a live installation with a local build or an older distribution.
For an existing marketplace, switch its source from `main` to the verified
distribution ref using the client's controls; a refresh of the old source is
not a migration. If the client cannot pin or verify a revision, do not claim
the migration succeeded: retain the existing installation until it can be
replaced and verified safely.

There is no forced state deletion. Standalone providers have
different source-qualified identities (`project:radar`, `user:radar`, or a
session-scoped identity) from `plugin:radar:radar`. Before switching, preserve
the old session/artifact workspace and disable the old provider through the
client's controls; do not delete its artifacts. Close/reopen panels explicitly.
Radar still reads `radar-dashboards/<dashboardId>.json` in the session's artifact
workspace. The same workspace/dashboard ID retains its data, but a new session
workspace starts fresh; the plugin neither copies nor migrates another
workspace's state. Do not put that state into this repository to transfer it.

## Verification boundary

`npm run check:package` resolves the catalog and manifest paths, checks version
agreement, relocates the actual production provider, substitutes only its SDK
connection, and verifies fresh neutral defaults, existing synthetic state,
assets and HTTP boundaries. `npm run test:browser` drives that compiled provider
in Chromium, not a Vite facsimile.

`npm run check:marketplace` uses an empty temporary Copilot home, cache, working
directory and account-configuration directories. Its subprocess environment is
allowlisted, not inherited from the running app. It exercises local catalog
registration, browsing and plugin installation. Runtime/SDK checks additionally
exercise source-qualified discovery, canvas registration/open, loopback serving
and a neutral snapshot action without an LLM turn or account mutation. Machine
managed policies still apply. The test removes only its own temporary directory.

Desktop Customize UI, a remote marketplace fetch with another person's
account, desktop icon/sidebar rendering, Windows Narrator and authenticated
service operations require separate explicitly approved manual checks.
Do not install/reload the live Radar canvas to turn these into automated checks.

## References

Reviewed against the current official documentation and installed SDK's
`docs/extensions.md`, `canvas.d.ts` and connection/session types:

- [App customization and marketplace UI](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app)
- [Canvas extensions in the app](https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-canvas-extensions)
- [Create and share a marketplace](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/create-and-share-plugin-marketplaces)
- [Shared format and surface differences](https://docs.github.com/en/copilot/reference/plugin-and-marketplace-reference)
- [Legacy extension paths, catalog fields and update commands](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
