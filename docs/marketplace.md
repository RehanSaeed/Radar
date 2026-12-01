# Radar marketplace

Radar can be distributed as `radar@radar-marketplace` from the existing
**private** [RehanSaeed/Radar](https://github.com/RehanSaeed/Radar) repository.
This is a custom marketplace, not publication to GitHub's curated/default
marketplace. It does not create a permanent sidebar item.

## Publish the first version

1. Review the PR, its current-head checks and the installation limitations below.
   After explicitly approving the change, merge it into `main`. Nothing needs
   uploading to npm, a Gist, an external service or a second repository.
2. Keep the repository private. Confirm that intended users already have read
   access and can sign in to that repository in their Copilot app. Any new access
   grant is a separate owner decision; these instructions do not grant access.
3. Share `https://github.com/RehanSaeed/Radar` as the marketplace repository URL.
   The catalog is `.github/plugin/marketplace.json` on `main`; the stable
   marketplace name is `radar-marketplace`, not the repository's name.
4. Have each recipient follow the app installation steps below. Publishing a
   catalog does not install or enable its plugins for anyone.

A GitHub Release is optional for this branch-based catalog. The catalog and
plugin files must exist on the ref users add. Before merging, a developer can
test a branch-specific marketplace with `RehanSaeed/Radar#BRANCH` in a separate
test profile; do not repoint an existing user's marketplace for a test.

After the `Tests` workflow succeeds for a push to `main`, the distribution
workflow builds a separate `radar-distribution` branch from that tested commit.
Its `source-revision.txt` identifies the source commit. If a newer main commit
already exists, the older run does not publish. The catalog can also be added
using `RehanSaeed/Radar#radar-distribution`; the standalone folder URL uses
`tree/radar-distribution/.github/extensions/radar`. These are alternative
installation sources, not an automatic migration of existing installations.
The branch contains the extension at its normal path, not inside `dist/`.

Release Drafter maintains a draft with semantic versions and merged PR notes.
An owner reviews and publishes the draft deliberately. After publication, the
release workflow builds a versioned ZIP and SHA-256 checksum from the release
tag and adds them to the GitHub Release. Assets appear only after that workflow
succeeds; publication itself does not prove that the package is ready. The ZIP
contains a repository-shaped marketplace and can be extracted for local plugin
installation. A GitHub Release asset URL is not the documented app folder-URL
installer; use a supported marketplace or folder source instead. Publishing a
release does not update a live installation or change the main-update contract.

Public/default marketplace inclusion would require a separate submission to
that marketplace's maintainers, their review, and a distribution/access decision.
This private catalog neither requests nor implies that inclusion.

## Sam and Andrew: add, install and open in the app

1. Use a current GitHub Copilot desktop app with plugin canvas support. Sign in
   with your own account, with read access to `RehanSaeed/Radar`. Organization
   membership alone does not grant private-repository access. Enterprise Managed
   User and enterprise plugin policies can prevent access or installation; do
   not change repository visibility or bypass those policies.
2. Open **Customize**, then the marketplace settings control beside the
   marketplace dropdown. Add `https://github.com/RehanSaeed/Radar` as a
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

The official app flow above is documented by GitHub; it is not evidence that
this PR has exercised the desktop installer, account prompts or panel rendering.
See the exact evidence boundary below.

For CLI users, the corresponding catalog operations are:

```powershell
copilot plugin marketplace add RehanSaeed/Radar
copilot plugin marketplace browse radar-marketplace
copilot plugin install radar@radar-marketplace
```

CLI installation is not, by itself, proof that a desktop app using another
profile or execution host sees the plugin. Use the app's own Customize flow.
Radar's interactive canvas requires a canvas-capable host, not a plain terminal.

## Publish updates and roll back

1. Change audited source, rebuild the self-contained production assets, and run
   the checks in [development.md](development.md), including
   `npm run check:marketplace` with a current CLI.
2. Increment the semantic version in `.github/plugin.json` and the Radar entry
   in `.github/plugin/marketplace.json`. Increment the catalog's
   `metadata.version` too (the checks require all three to agree). Keep the
   plugin name, marketplace name and canvas ID stable.
3. Review the complete diff for runtime state or private data. Merge the reviewed,
   passing PR into `main` only with owner authorization. That updates the private
   branch-based marketplace. Do not rely on a version bump alone to update clients.
4. Recipients refresh the marketplace and update the installed plugin using
   their client's controls, then reopen in a new session. The CLI equivalents are
   `copilot plugin marketplace update radar-marketplace` followed by
   `copilot plugin update radar`. Do not assume automatic updates of a custom
   marketplace or reload a live dashboard on someone else's behalf.

For a rollback, revert the source change in a new reviewed PR and publish a
**new higher version** containing the known-good implementation. Refresh/update
clients again; moving a tag or merely lowering the version is not a reliable
rollback strategy. This catalog intentionally follows `main`, not an immutable
release pin; audit the ref before installing.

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
      web/index.html          # Committed self-contained production UI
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

Existing repository-folder URL installations remain supported at:

```text
https://github.com/RehanSaeed/Radar/tree/main/.github/extensions/radar
```

There is no forced migration or state deletion. Standalone providers have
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

Desktop Customize UI, a remote private-repository fetch with another person's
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
