# Installation and development

A GitHub Copilot canvas for grouped conversations, linked work items and
evidence-backed Azure DevOps pull request readiness.

The extension runs locally inside Copilot. It reads through each user's own
connections; this repository is not a shared dashboard backend.

## Install

For marketplace installation, publishing and updates, see
[the marketplace guide](marketplace.md). The repository-folder flow below
remains supported; enable only one Radar provider in a session.

In GitHub Copilot, ask:

> Install the canvas extension from
> https://github.com/RehanSaeed/Radar/tree/radar-distribution/.github/extensions/radar
> for my user.

Use the repository-folder installer, not the Gist installer.
Review and approve the app's installation and trust prompts yourself.
This is an install-by-URL flow, not a verified one-click deep link.

The installed folder includes `web/index.html`, a published production build
containing Vue, JavaScript and CSS. **End users do not run npm, Vite or a
development server.** Keep the entire extension folder, including `web/`,
when installing manually. The published extension is not under a `dist/`
or `build/` ancestor, which extension sharing/install flows can skip.
Before installing or updating, verify the distribution commit and its
`source-revision.txt` against the intended, checked `main` commit; if absent or
stale, leave the current installation untouched. See the marketplace guide for
the migration and verification procedure.

Radar's repository and distribution branch are intentionally public.
Enterprise Managed User accounts remain subject to restrictions on outside
collaboration and plugin installation. Do not bypass those policies.

### Installation dependencies

| Dependency                                                                 | Needed for                                                                                   | If unavailable                                                                                                |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A canvas-capable GitHub Copilot app and access to the public Radar package | Installing and opening Radar; the host supplies the Copilot SDK                              | Radar cannot be installed or opened.                                                                          |
| `azure-devops` MCP server and an authorized Azure DevOps account           | Azure DevOps PRs, work items, builds, comments and supported PR actions                      | Azure DevOps data cannot refresh.                                                                             |
| `github` MCP server and an authorized GitHub account                       | GitHub PRs, issues and supported PR actions                                                  | GitHub data cannot refresh.                                                                                   |
| Azure CLI (`az`) and a separately signed-in Radar Azure CLI profile        | Azure DevOps policy verification, PR completion and authenticated avatar metadata and images | Policy evidence is unavailable and Complete stays hidden; some avatars may use the signed-in browser instead. |
| GitHub CLI (`gh`) and an authorized GitHub account                         | Optional contribution calendars                                                              | Contribution calendars are unavailable.                                                                       |
| Copilot host session-discovery and messaging capabilities                  | Automatic coordination groups and chat-based actions                                         | Those features are unavailable; explicitly configured Azure DevOps sources can still refresh.                 |

Install and connect MCP servers separately for the providers you use. Azure
CLI is not installed or signed in by Radar. Its isolated profile is separate
from both the Azure DevOps MCP account and the default Azure CLI profile.
Radar currently provides no built-in sign-in flow for that isolated profile.
Use Azure DevOps itself to review and complete PRs if the profile is unavailable.
Access remains subject to your organization's permissions and policies.

## First use

The provider declares **Radar** as its canvas discovery label and panel title,
with a bundled `radar.png` icon resolved relative to `extension.mjs` by the SDK's
canvas `icon` metadata. Keep that file in manual installation copies as well as
`web/`. This does not add a custom top-level navigation item to Copilot.
App-wide sidebar listing and host icon rendering are not verified; metadata
registration alone does not establish that the app displays them. The extension
folder, manifest name and canvas ID are all `radar`.

When replacing the older extension, stop/remove its installed copy through
Copilot's extension controls before installing Radar. Old open panels must be
reopened using the `radar` canvas ID. Radar starts fresh in `radar-dashboards`
without reading, migrating or deleting the older extension's saved state.
Discover and configure your own projects in the new dashboard; state is not
transferred between users or artifact workspaces.

1. Install and connect the MCP servers needed for the sources you select,
   using your own accounts. Azure DevOps sources require the `azure-devops`
   server; GitHub PR sources require the `github` server. Authorize the tools
   and repository access in the Copilot app. Radar's `get_dependencies` canvas
   action lists the required tool names. The canvas installer does not
   automatically install or connect these servers.
2. Ask Copilot to open the `radar` canvas with `dashboardId` set
   to `default`, discover your coordination groups, and configure the
   sources you want to monitor.
3. Optional GitHub contribution history uses your own GitHub CLI accounts and
   include accessible contributions across all organizations and repositories,
   not only selected projects.
   Microsoft sign-in for Azure DevOps policies, PR completion and portraits
   uses the separate connection described below.

Contributions combines two independently selectable sources, both enabled on
opening Radar. Azure DevOps counts Radar's signed-in Azure DevOps identity's PR
openings, non-system comments (including on other authors' PRs), and builds
requested for that user in configured repositories. GitHub retains its account-wide
contribution semantics. Neither source is restricted to active conversations.
Dates use UTC and the existing rolling year, aligned to the preceding Sunday.
Month panels wrap rather than making the year horizontally scrollable, preserving
24 CSS pixel day controls.

Azure DevOps history is read separately from PR readiness through the existing
Radar Azure DevOps sign-in. Scanning every PR thread is infeasible in large
repositories, so it reads PRs of any status that the signed-in user created or
reviews, created since the calendar start, and counts their own comments there;
the UI discloses this comment scope. PR lists use offset pagination; thread and
build lists follow continuation headers. A per-dashboard sidecar caches successful
history for one hour (partial reads for five minutes), invalidated when configured
sources, the authenticated account, or the displayed date range change. Cached
history is served only after confirming the current account, not from an unchecked
dashboard snapshot. Concurrent requests share the same
read. Unreadable records and non-advancing pagination produce
explicit incomplete-history notices and unknown totals, not zero contribution
days. Previously recorded events remain available after a failed read.
Counts describe available service records, not a complete measure of work:
permissions, deleted records and Azure DevOps build retention can limit history.

For configured Azure DevOps projects, Work Items shows current sprints for
the teams of Radar's signed-in Azure DevOps identity. It uses the team calendar
and holidays for the working-days headline (including today when it is a
working day), and subtracts personal days off from the sprint capacity.
The capacity bar compares the sprint's assigned remaining work with personal
capacity for the remaining working days, including today in the local calendar.
Elapsed days never contribute capacity; team holidays and personal days off are
excluded. Capacity is recalculated on refresh. The `h` label assumes the team
estimates in hours.
These are team-sprint totals, independent of Radar's conversation filters.
Active conversation cards omit PRs last confirmed completed/merged or
abandoned/closed; the snapshot retains their rows and evidence for history.
An unread or failed PR is not assumed complete. Each PR panel distinguishes a
successful observation from its last attempted read; the dashboard refresh time
is not evidence that a PR was read. Transient disconnected/closed MCP connections
receive three bounded discovery retries (1, 2 and 4 seconds); access failures
still require user action. Normal polling retries with capped backoff, preserving
cooldowns and visibility preferences. Unread/stale PRs whose last attempt is at
least five minutes old take priority in the one-PR rotation; recent failed
attempts return to the ordinary rotation so healthy PRs are not starved.

Visible freshness labels show when Radar successfully observed each source,
not when its underlying work changed. They age with the page clock, independently
of refresh requests. Project/session discovery, PRs, work items and sprint reads
become stale after ten minutes; live chat status after ten seconds; each
contribution source after one hour. `Cached` identifies provider-retained
last-known data immediately. Aggregate labels use the oldest known observation
and explicitly disclose missing observations; old snapshots without provenance
show `Not yet observed`, never the dashboard refresh time. Focus or hover a label
for its absolute time and read diagnostics.

### Microsoft sign-in

Radar's Microsoft connection uses one shared multi-tenant **public-client**
registration (client ID `b050689c-ad00-4d7d-b81e-2a2f2ac10f19`), configured in
`provider/identity-registration.mts` and enabled by default. Users do not need
their own app registration. Until a user signs in, Azure DevOps policy reads,
PR completion and portraits keep using the existing isolated Azure CLI profile.
After sign-in, they use only the pinned Microsoft account and fail closed rather
than falling back to the CLI. Signing out restores the CLI fallback. The
registration is a mobile/desktop app with a `http://localhost/radar/oauth`
redirect (with dynamic loopback ports) and delegated Azure DevOps
`user_impersonation` permission. No client secret is used or accepted.
Synthetic tests do not establish tenant consent, Conditional Access or
publisher approval.

The organizational authority supports Microsoft work/school accounts across
tenants, not personal Microsoft accounts, sovereign clouds or on-premises Azure
DevOps Server. Each organization can deny consent or require administrator
approval; "multi-tenant" does not guarantee access for every user worldwide.
The installed host SDK exposes Entra acquisition as a host callback, not as an
extension-callable sign-in/token API. Radar must not call that callback as though
it were an extension API or reuse the host's private credentials.

**Sign in to Microsoft** checks OS-protected storage, then opens the validated
`login.microsoftonline.com` authorization URL in the default system browser.
Canvas webviews cannot reliably open windows, so the provider launches the
platform opener directly without a shell. **Continue to Microsoft** remains as a
fallback link, and a launch failure is reported in Radar. Sign-in can start
while a refresh or PR update is running. Refreshes started before the identity
changes are discarded instead of saved or served from cache, and PR completion
rechecks the identity before writing. Sign out still waits for running
refreshes and PR updates. Authorization-code + PKCE uses a
five-minute, single-use, loopback-only callback with random state.
The user explicitly selects an account. Renewal is silent and pinned to the
same tenant and account; cancellation, denied consent and renewal failures
never switch accounts or fall back to Azure CLI. Sign out clears Radar's
encrypted token cache, not the operating system account or other apps.
While signed out (including during a sign-in attempt), existing Azure CLI
authentication continues to use the isolated `radar-dashboards/azure-auth`
profile. The two profiles are never migrated or silently mixed. While signed in,
CLI authentication is not used.

MSAL's cache and selected identity are encrypted with AES-256-GCM in the local
artifact workspace under `radar-dashboards/microsoft-identity`. A per-workspace
encryption key is protected by Windows DPAPI CurrentUser, macOS Keychain, or
Linux Secret Service (`secret-tool` must already be available and unlocked).
OS helpers are invoked by the provider; users never run authentication commands.
Keys and caches are not sent to the canvas or model, and secrets are passed to
OS helpers through stdin, not command arguments. There is no plaintext fallback.
Cache access is serialized and cross-process locked. An interrupted writer may
leave `cache.lock`; remove only that file with all Radar providers stopped.
Do not copy this directory into source, previews or another installation.

Azure DevOps MCP remains a **separate connection** and must be connected using
the MCP server's own sign-in controls. Signing in to Radar does not reconnect
MCP. Main PR/work-item refresh errors saying `azure-devops` is not connected are
MCP connection failures, not evidence that Azure CLI caused the refresh failure.
The inspected MCP write supports auto-complete, not guarded expected-head
completion, and has no required-policy evaluation read, so Radar does not
silently replace its guarded REST completion with that tool.

While signed in, the image proxy uses Radar's Microsoft connection. If it is unavailable,
the existing browser image fallback can still try a dashboard-authorized source;
a sign-in redirect is not an image decoding failure. The new connection never
adopts a CLI profile, host token cache, PAT or environment credential.

Azure DevOps PR completion uses Radar's separate Azure DevOps identity, not the MCP
identity. The confirmation identifies the account, PR, branches and reviewed
commit. MSAL may silently renew the pinned account's token. Radar
rechecks the PR and required policies, sends the reviewed source commit without
policy bypass, and never retries an uncertain completion. Azure DevOps' atomic
stale-head behavior has not been independently verified by this project.
Until Microsoft sign-in, completion uses its existing isolated CLI profile. After
sign-in, if OS-protected storage or Microsoft sign-in is unavailable,
completion fails closed rather than using the CLI.
Before showing Complete, refresh also verifies blocking policies using that
connection against the current source and merge revisions. A failed or unavailable
policy read keeps the button hidden and appears in refresh errors; the existing
completion confirmation still rechecks policies before writing. Policy evidence
expires after ten minutes, even when automatic refresh is off.

GitHub drafts use **Ready for review**; open GitHub PRs use **Merge pull request**.
Both actions use the selected GitHub MCP account, not the Azure CLI sign-in.
Ready for review requires an advertised `update_pull_request` draft write and
rechecks the draft/head before writing and the open state afterward. It can notify
reviewers or activate an existing auto-merge setting; the confirmation discloses
these effects and the check/write race.

GitHub merging requires an advertised `merge_pull_request` with
`expectedHeadSha`, current recorded evidence without known failing/pending core
checks or feedback, and a fresh GitHub clean/mergeable verdict. GitHub enforces
repository rules; the observed signals are not treated as a branch-policy
attestation. A two-minute, one-shot confirmation names the account, source,
target and head, and offers GitHub's merge, squash and rebase methods. Confirmation rechecks these values, including the
target revision, then sends the expected head SHA without bypass or branch
deletion. The action verifies merged readback and invalidates saved evidence.
An uncertain result is surfaced and never automatically retried. A repository's
advertised merge methods are respected; absent method metadata uses GitHub's
standard merge method initially. The user can choose another method before
confirmation; GitHub rejects methods disabled by repository settings.

Multiple PR tabs wrap into visible rows rather than a horizontally scrolling
strip. Arrow keys, Home and End retain tab selection and focus behavior.

After a temporary avatar failure, **Refresh now** retries failed portraits even
when the PR refresh is in cooldown or automatic refresh is off. Successfully
loaded portraits are retained. Undisplayable portraits are removed from the
image caches and their failures stay visible until a later load succeeds.
Comment and reviewer portraits use Azure DevOps identity `imageUrl` or
`_links.avatar.href` metadata, including matching PR identities when a comment
omits its photo. A later comment can supply a missing author portrait. Identities
still missing a photo trigger an authenticated, paced Azure DevOps thread-metadata
read using the same isolated Azure connection. Photos are associated by exact
thread and comment IDs, not inferred from names. Metadata failures appear in
refresh errors without discarding connector comment evidence. Downloads advertise
all supported image formats, including Azure DevOps SVG portraits. Identities
without a supplied source retain the generic person icon; no photo URL is guessed.
Metadata responses remain limited to 2 MiB. If a PR's complete thread history
exceeds that limit, Radar cancels it and reads one representative comment per
missing author instead, using exact thread/comment IDs and the same authenticated
request pacing. Each targeted response retains the same limit and validation;
authentication, rate-limit and malformed-response failures are not bypassed.

The comments signal's **Ask agent to address review feedback** action is limited
to active Azure DevOps feedback and a directly linked, currently discoverable chat.
Confirmation shows the exact request and active-thread count; replies are not
separate unresolved findings. Before sending, Radar reads the PR and threads
again without cached fallback and rejects changed heads, closed PRs, missing
feedback or unavailable verification. Missing host messaging disables the action.
Cancel sends nothing. Submission only acknowledges delivery, not fixes or thread
resolution; uncertain sends are not automatically retried. The agent must recheck
current feedback and must not merge or change auto-complete.

The compact **Copy PR link** action beside a PR title copies that selected PR's
recorded URL, not its associated Copilot conversation or local dashboard URL.
It uses the canvas/browser Clipboard API only after activation; clipboard
permission is not assumed. A missing URL, insecure context or unavailable API
disables the action with an explanation. A denied or failed write shows an
explicit error and permits retry; users can instead copy the title link
manually. Pending and success feedback describe the clipboard write only.

`default` is only a neutral local dashboard ID, not a project selection.
Radar discovers each user's own coordination groups through that user's
Copilot session; no project is preselected or embedded in the installed files.

Automatic discovery is incomplete: the session list consumed by Radar does not
expose an Azure DevOps PR identity, and the inspected Azure DevOps session
metadata did not expose one either. A branch or repository match alone does not
prove that a PR belongs to a conversation. Existing explicit selections remain
supported; the `configure` canvas action replaces the entire selection, so read
`get_snapshot` first when updating it. For each Azure DevOps repository the
action accepts a source such as:

```json
{
  "title": "Example",
  "organization": "example-org",
  "project": "example-project",
  "repository": "example-repo",
  "prs": [
    {
      "id": 123,
      "sessions": [
        {
          "id": "chat-id",
          "name": "Example chat",
          "url": "ghapp://sessions/chat-id"
        }
      ]
    }
  ],
  "workItemIds": []
}
```

For multiple repositories use `{ "title": "Radar", "projects": [source1,
source2] }`, with each source shaped as above. Session identities must come
from the user's selection or the native session list; a shared repository,
branch name or chat title alone does not establish a PR association. PRs
without an associated selected chat or group will not appear in that scope.
Connector permission and sign-in failures remain visible on refresh.
For Azure DevOps PR reads, Radar resolves selected project/repository names
through `repo_repository` and passes the returned GUIDs to PR, comment and
build reads. The configured names, URLs and conversation selections are retained.
Already selected project/repository GUIDs are used directly. A failed or
mismatched lookup remains an explicit refresh error; Radar does not substitute
another repository or infer a PR association.

Linked tasks nest beneath directly linked user stories only when Azure DevOps
returns a confirmed parent relationship. Parent URLs may include the work item's
project name or GUID, including a project different from the PR's project;
the organization must still match. Refresh after updating Radar to replace
previously cached work items that lack that relationship.

Refresh now checks the selected providers' live MCP tool lists (both providers
on an unconfigured dashboard), and `get_dependencies` includes those diagnostics.
An available tool is not proof of authentication or repository access. Failures
retain the server name and native error; use that server's sign-in action in
Copilot when requested, not another account or a credential workaround.
Sign-in guidance is added only when the native failure indicates an authentication
problem. Other discovery failures retain their native reason and server-settings
guidance without turning a temporary failure into a permission-paused poller.
The next successful refresh replaces the previous refresh errors; the diagnostic
action alone does not update the persisted dashboard or establish account access.
Chats without a resolved PR association remain visible with unavailable PR
checks; a missing association is not a refresh failure. Missing associations
are unknown, not confirmation that the chat has no PRs. Actual discovery and
connector failures remain explicit errors. Radar does not reconstruct
them from transcripts or dashboard exports. The host must expose forge-aware
session-to-PR identities for complete automatic discovery; neither a successful
connector tool-list request nor a green build establishes that capability.

For GitHub.com, explicitly select the connected GitHub MCP account and a repository by
adding a source such as `{ "title": "Example", "provider": "github",
"account": "example-user", "organization": "example-org", "repository":
"example-repo", "prs": [], "workItemIds": [] }`. Radar verifies the selected
MCP identity with `get_me`, then reads a session's created PR when its identity
is present in the native session list and matches that repository. This single
field does not establish a complete list of all PRs associated with a chat.
Radar does not search by branch or guess associations. Sign-in
and access errors are displayed; no other account is selected automatically.
GitHub PR cards read current-head commit statuses/check runs, submitted review
verdicts, unresolved review threads, outstanding review requests, auto-merge
configuration and image markup in the description. Evidence is verified against
an unchanged PR head; failed reads remain unknown with explicit refresh errors.
Large first pages are labelled partial, never inferred complete. Review verdicts
do not establish branch-protection approval requirements. Proof of Presence and
screenshot comparison remain unknown. Radar checks up to 20 same-repository
issue references in each PR description with `issue_read`, and displays only
issues whose closing-PR relationship confirms that PR. Manual links, links in
other repositories and references beyond that limit are not discovered; an
empty or populated issue summary may therefore be incomplete. Failed issue
reads retain last-known records as stale and report an actionable error.
Azure DevOps sources still require explicit PR and conversation selections.
Both sources share the refresh pacing and snapshot cache; GitHub rate-limit
cooldowns are tracked per account. Azure DevOps `Retry-After` cooldowns include
an additional ten percent, with a minimum of one second and a maximum of
30 seconds. Caching and cooldowns cannot guarantee avoiding rate limits.

For active PRs, the reviewer signal tile offers a confirmed request to the
verified owning chat. The agent is instructed to identify an appropriate person
from verified team or ownership context using available, authorized sources, then
verify the current PR, provider account and request permissions before asking the PR
provider to request the review. The provider may notify the person. The agent
must stop rather than guess if identity, ownership or permissions cannot be
verified; uncertain delivery is not retried automatically. Radar itself does
not identify people or write review requests.

Conversation cards expose inherited styling hooks for their non-work-item content:
`--card-inset`, `--card-text-size`, `--card-label-size`, `--card-detail-size` and
`--card-line-height`. Header, PR and signal components share these values; the
work-item mosaic and estimate badges retain their own sizing.
Standalone badge outlines are inset by half their stroke width so the complete
border stays inside the SVG viewport, including at fractional badge widths.

The Copilot app supplies `@microsoft/copilot-sdk`; do not install or bundle it.
Projects/coordinators appear as group headings, not duplicate chat cards.
The session list omits the entity type on some hosts. When native `get_session`
is available, discovery reads details for untyped root chats and uses the host's
`session_type: "agent"` Project identity, rather than a display name or repository
container ID. Childless Projects remain visible as empty headings with zero chats;
`general_chat` entries remain ordinary chats. Existing parent/coordinator links
still determine membership. Hosts that omit both entity types and session-detail
capability cannot distinguish a childless Project from an unassociated chat;
Radar retains the existing relationship-based grouping in that case.
The session hosting Radar is excluded from chat cards, but its native identity
remains available to resolve coordination headings and links for its children.
Live activity comes from `get_sessions_status`, whose response can be scoped to
the hosting Project's coordinated sessions rather than every discovered chat.
Radar preserves that scope and labels chats omitted from a fresh scoped response
as "Not in live status". The detail distinguishes omitted chats, returned unknown
status and stale responses; none is treated as idle or inferred from process
liveness. Opening an omitted chat is the supported way to check it when this host
does not provide its live activity. A session-detail read may also have no activity;
Radar does not promise that it can fill gaps in the host's status coverage.
Concurrent activity reads share a host request with a 30-second provider deadline;
the browser allows 35 seconds so the provider can report that deadline first.
Timed-out host reads release the shared request for the next backoff retry.
Late replies cannot replace newer activity. The native tools RPC has no cancellation
in this integration, so the underlying host call may still finish after that deadline.
Failures keep working indicators paused rather than presenting cached status as live.

The renderer reads snapshots and activity through an authenticated loopback
listener. The extension session owns one listener per dashboard and coalesces
concurrent opens; closing a view only removes its canvas association. A close
notification can overlap a reopen or another view of the same dashboard, so it
must not stop that shared endpoint. Listeners remain available until the
extension process exits and do not keep that process alive. After an extension
reload, reopen the canvas to obtain the new process's URL and token.

A local connection error invalidates live activity and pauses working indicators;
it does not establish a GitHub/Azure DevOps MCP failure. A successful native
`get_snapshot` action reads saved state, not the renderer's HTTP connection.

If native metadata omits `list_sessions_and_chats`, Radar does not attempt that
unavailable tool. Automatic groups and GitHub PR associations cannot refresh, but
explicit Azure DevOps selections can still refresh. This host capability is
separate from MCP connector authentication; availability in the assistant's tool
catalog does not prove availability to an extension's native tools RPC.
PRs linked directly to a project still contribute to that project's overview
and work items.

## Privacy

Only extension source, reproducible built UI assets, dependency metadata,
synthetic regression tests, the installation manifest, documentation and CI
configuration belong here. The built UI contains no dashboard data or token;
the provider inserts an ephemeral per-instance request token when serving it.

Never commit dashboard configuration or snapshots, chat/project selections,
work-item/PR exports, credentials, authentication profiles, environment files,
cached photos, logs or runtime locks. Each user's runtime state remains outside
the extension's source folder. The initial publication uses an explicit file
allowlist rather than copying a session or workspace recursively.

## Development

Use Node.js 22.18 or later. From the repository root:

The `cross-spawn` override uses the immutable upstream 7.1.0 release source
archive, with its SHA-512 recorded in the lockfile. The registries currently do
not serve that release, while 7.0.6 remains affected by
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
Do not downgrade it to make installation succeed. Once the patched package is
available from npm, regenerate the lockfile with npm and verify a cold-cache
installation before switching back. CI requires a separate uncached install;
cached quality and runtime jobs alone do not prove package availability.

```powershell
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run check:package
npm run check:marketplace
npx playwright install chromium
npm run test:browser
```

`npm run build` stages the handwritten manifest and entry points and builds the
provider and UI under ignored `dist/radar/.github/extensions/radar`. Do not
commit generated assets. The
single HTML file stays below the installer's 1 MB per-file limit and needs no
relative assets, source tree, npm modules or external CDN at runtime.

Provider modules are bundled together by `scripts/build-provider.ts`, sharing
dependencies in the generated `chunks/` directory rather than repeating them in
each entry point. The generated directory must remain inside every installation
copy. Successful builds replace obsolete
chunks without deleting the handwritten entry point, manifest, icon or UI assets.
Provider entry points are discovered from non-test `provider/*.mts` files.
The browser imports the authored provider model, letting Vite deduplicate and
tree-shake shared schemas instead of rebundling already compiled dependencies.

Type checks keep separate incremental caches for the full Vue/TypeScript project
and provider build under ignored `node_modules/.cache/typescript/`. Both commands
still check changed dependencies and report errors; removing that directory forces
a cold check.

GitHub Actions runs `Tests` for every push, pull request (including drafts and
updates), and manual dispatch. There are no branch or path filters and no skipped
validation jobs for documentation-only changes.

CI runs quality checks and unit coverage independently of the build,
package, real-runtime and browser checks. The final `test` check requires both
jobs to succeed, including on failure or cancellation. Superseded runs on the same
branch/PR are canceled. CI caches dependency downloads and TypeScript build
information, not compiled extension assets. CI archives, extracts and tests the
actual compiled payload before publishing that same archive as an artifact.
Distribution publication consumes only a successful `main` push's exact tested
archive, and release preparation still requires successful `main` push validation
for its source SHA. Keep the `Tests` workflow and `Quality and unit tests`,
`Build and runtime tests` and `test` check names stable for repository rules.
Browser checks install only Chromium's
headless shell; the normal interactive development instructions above still
install the full browser.
`test:browser` runs the complete package checker before and alongside its browser
assertions, so CI does not also invoke the standalone `check:package` command on
the same archive. Local `check:package` remains available for a fast non-browser
check. Dependency installation prefers the existing npm download cache while
retaining lockfile integrity checks, lifecycle scripts and npm's audit.

Vue components in `ui/components/` are auto-imported in templates by
`unplugin-vue-components`, shared by Vite and Vitest. The production build
regenerates `ui/components.d.ts`; commit it so type checking works before a
build on a clean checkout. CI checks the declaration and built asset for drift.
Keep explicit imports for components used as script values and for other
modules and types.

`ui/` contains typed Vue components, the HTTP client, polling lifecycle,
confirmation actions and Zod-validated snapshot contracts. Behavior-focused Vitest
tests mount the real components rather than extracting functions from HTML.
One root Vitest configuration shares the Vite/Vue transforms and runs three
isolated projects: `provider` and `tooling` use Node, while `ui` uses jsdom and
Vue Test Utils. Provider regression tests retain their native Node assertions;
mocks use Vitest and are restored between tests. ESLint and Prettier cover
the frontend, tooling and TypeScript provider source; the remaining MJS
provider/helper files retain their existing formatting. TypeScript uses strict
checking plus unused/override/fallthrough checks.
ESLint uses the type-aware `strictTypeChecked` rules for TypeScript/Vue and
rejects warnings, alongside Vue accessibility, Playwright, public-property JSDoc
and selected Unicorn checks; Prettier owns formatting. Run `npm run format` to format
authored files.

`npm test` runs every Vitest project once. Use `npm run test:provider`,
`npm run test:lint` (the tooling project), or `npm run test:ui` for focused runs.
`npm run test:watch` reruns affected tests during development; `npm run test:explore`
opens Vitest's local UI. Append `-- --project ui` to either interactive command to
focus on components. Neither command starts an installed canvas or uses real
dashboard data.

`npm run test:coverage` runs every tooling test first, then every provider and UI
test with V8 coverage, and writes text, HTML and LCOV reports to ignored
`coverage/`. Tooling tests exercise build scripts and ESLint, which are outside
the coverage include set; keeping their TypeScript/ESLint internals out of V8's
collection avoids instrumentation overhead without removing tests or covered
application files. Both runs must succeed. CI runs this command and uploads the
report. Coverage includes UI and shared provider/helper modules;
the bootstrapping `ui/main.ts` and host-SDK `extension.mjs` entry points are
instead exercised by the separate compiled-package/browser checks below, which
are not included in Vitest coverage. No coverage percentage gate is claimed.

## Component boundaries

`App.vue` owns polling, selected coordination scope and the shared mutation
provider. `RadarNavigation` owns section-link presentation and delegates polling
controls and live help to `RefreshControls`; the app retains the intersection
observer and polling actions. `GroupSelector` exposes an immutable selection model, `ProjectActivity`
owns calendar selection, and `ConversationList` owns readiness filtering and
collapse state while emitting the shared inventory query. `SectionHeading`
provides their common chapter presentation.

The app navigation contains the bundled Radar icon, section links and both
refresh controls. Group selection lives in Projects & Sessions and scopes
conversations and Work Items, not account contribution history. The refresh controls expose rich help on hover
and keyboard focus, including live freshness, cache and cooldown details rather
than a separate status disclosure. Escape dismisses help; unavailable controls
remain focusable to explain their state. The navigation retains the Radar brand;
the page has a visually hidden Radar h1, peer section headings and subordinate
group, card and work-status headings. The group selector retains its accessible
legend without a visible subtitle or divider. Ungrouped chats have a decorative
outlined chat bubble; configured Project icons are not exposed by supported
metadata and are not inferred.
Work-item state filters wrap as compact, single-selection toggle buttons with
neutral count badges and an All states reset. Counts describe the selected scope
independently of the shared text query; unrecorded states remain Unknown status.
A fresh Working indicator animates independently of automatic polling,
including after Refresh now while polling is off; reduced-motion mode keeps its
dots visible and stationary. Activity still expires through the existing
freshness checks.
`WorkingIndicator` is reusable independently of chat data: its optional `label`
prop names the ongoing activity (default: "Working"), with indeterminate
progressbar semantics and no claimed percentage. `ChatActivity` delegates to it
only while busy and still owns chat-specific waiting and hidden states.
The eight dots fall into two columns bottom-first, hold as a complete grid,
then fall out in the same order. The 2.4-second CSS cycle follows the supplied
reference's staggered refill and emptying rather than rotating a spinner; no
reference image is included in the payload. A stationary full grid is expected
when the webview reports `prefers-reduced-motion: reduce` (for example, Windows
Accessibility > Visual effects > Animation effects is off).
The compiled-provider browser check explicitly exercises both motion preferences,
compares real rendered indicator pixels across wall-clock samples, and checks
the full-grid/empty-grid phases. It does not sample CSS through the page's mocked
timer clock. Set `RADAR_MOTION_FRAMES` to an external artifact directory when
running `npm run test:browser` to retain the indicator-only PNG samples.

`DisclosureToggle` shares the borderless caret control between project headings
and chat cards. The compiled-provider browser check compares their resting and
hover styles in light and dark modes and retains expansion persistence coverage.

`ChatCard` owns conversation presentation, selected-PR identity and collapse
requests to `ConversationList`. `PullRequestTabs` owns roving focus and keyboard
navigation while emitting selection changes; stable tab IDs still identify the
card-owned PR panel. `LinkedWorkSummary` owns the linked-work mosaic, partial
estimate totals and existing estimate action. PR readiness remains in the
existing check evidence; no-PR cards show a compact unavailable-checks message
without a nonfunctional setup link.
`SignalTile` owns its evidence disclosure and actions. `signal-evidence.ts`
constructs status, tooltip and recorded counts; `SignalBreakdown` renders
reviewer/comment portraits and signal-specific summaries, and `BuildEvidence`
renders recorded pipeline/source links. The ADO comments signal offers a
confirmed request to the directly linked agent only when recorded active
threads contain comments; stale feedback disables it. The provider rechecks
the recorded association and head before submission, and the agent must
recheck the live PR. An accepted message does not establish that feedback was
addressed.
`PullRequestPanel` renders the selected PR's status, conflict action and signal
grid without owning its caller's tab selection. Its native root accepts the
caller's tab-panel attributes, while evidence/action IDs are generated internally.
Its grid layout uses its own public root class on each signal, never a private
`SignalTile` selector. `AutocompleteButton` owns its confirmation trigger,
revision/freshness guards and focus-return identity; read-only signal evidence
does not require a mutation provider. Its parent positions the otherwise inline
button through a public root layout class.

Conversation searches and card summaries use scoped work-item associations.
Each distinct session has its own card and directly associated PRs, even when
another session shares a PR. Related-chat links identify sessions sharing a PR;
they do not expand the card's action or search scope.
Estimate totals and requests include only Azure DevOps work items; GitHub
issues have no estimate controls. A numeric work-item ID is not a cross-organization
identity; do not rebuild that relationship with an ID-only filter.
Each project's chat list uses a responsive CSS grid with a minimum side-by-side
card width of 32rem. The dashboard has no maximum width or column cap:
two fit a 1167px Copilot canvas pane, while wider panes gain columns as space permits.
Container units, CSS math and `sibling-index()` assign cards left to right in the
existing PR-first DOM order, then wrap back to the first column for the next row. Each
column stacks its assigned cards independently, so changing a card's height never
moves it into a different column.
The `v-masonry` directive observes natural item sizes and supplies integer row
starts and spans through data attributes, without inline styles or moving card DOM nodes.
Resize callbacks are batched into an animation frame; removed cards and unmounted
lists release their observers. CSS typed `attr()` consumes these spans in the
Chromium host. Browsers without typed attributes, sibling-index math or
`ResizeObserver` retain an
ordinary row-major grid rather than overlapping cards. Native `auto-fit` handles
sparse groups without empty columns; containers below 65.25rem (1044px at the
default root font size) use a single column. The breakpoint uses the project's
available width, not the full Copilot window width.
Compact side-by-side cards retain their existing text size and allow long titles
to wrap to three lines; titles with at least 30rem of available text width retain
the two-line regression limit.
Native ungrouped/coordinator-without-link records use a nullable group URL.
Validate that representation without inventing a destination or dropping chats;
`SafeLink` renders the heading as text when no link is exposed.

Components use explicit typed props, models and events. Their BEM styles are
scoped; lint rejects unscoped SFC styles. Internal accessible labels use
per-instance IDs so repeated components do not collide. Keep native DOM defaults,
theme tokens and the documented `.u-muted`, `.u-eyebrow` and `radar-status` text/status
utilities in `ui/style.css`, not a parent component. Public root layout classes
and custom properties such as `--signal-icon-size` are intentional styling hooks;
parents must not target a child's private classes. The application mounts one
shared evidence-popover host and mutation-dialog host per document.

The model, PR evidence, HTTP server and body parser, snapshot persistence,
refresh coordinator, request scheduler, avatar cache, activity calendars,
native discovery, conversation grouping, PR status, auto-complete, project
and work-item fetching, fix and estimate helpers are authored in `provider/`. The build
typechecks and emits MJS modules into the staged distribution. The SDK entry point remains
`.github/extensions/radar/extension.mjs`. It serves the compiled
page on loopback with the existing token, CSP, request validation, cooldown
and confirmation boundaries. This JavaScript entry point adapts the host SDK
and remains discoverable by Copilot; ESLint's JavaScript config remains native
to its loader. **The SDK is supplied by Copilot, never bundled or installed by
npm.** The UI imports the authored model contracts directly.

`npm run check:package` copies the extension into an isolated temporary
installation, substitutes only the SDK connection, and opens the real provider.
It checks Radar discovery/panel metadata, the packaged PNG, preserved dashboard
labels, self-contained assets, loopback/token/CSP behavior and API responses
without reading user state or connecting to Azure DevOps. `npm run test:browser`
also drives that built page in Chromium with synthetic data. This does not claim
to exercise the Copilot app's installer, real SDK routing or authenticated ADO
mutations. Those require a separate explicitly approved installation and account.
Do not install/reload a live session-scoped dashboard just to test repository code.

The activity-row browser regression delays a synthetic contributions
response and checks alignment before and after the resulting card reflow.
Related geometry must be sampled in one browser evaluation so that measurements
cannot mix layout frames while asynchronous dashboard sections load.

`npm run check:marketplace` additionally requires Copilot CLI 1.0.115-7 for the
full canvas lifecycle check. Set `COPILOT_TEST_CLI` to an absolute CLI executable
or official package `index.js` path when `copilot` on PATH is older. Set
`COPILOT_TEST_SDK` to that runtime's `copilot-sdk/index.js` to include real SDK
registration/open/action checks; without it, only catalog/installation checks
run. For example, with the complete official CLI package extracted at
`C:\tools\copilot\package`:

```powershell
$env:COPILOT_TEST_CLI = "C:\tools\copilot\package\index.js"
$env:COPILOT_TEST_SDK = "C:\tools\copilot\package\copilot-sdk\index.js"
npm run check:marketplace
```

CI downloads the pinned official platform package, verifies its release checksum
and runs both checks with its matching SDK. Neither the CLI package nor SDK is
a Radar dependency or distribution asset. Older runtimes can accept the catalog
yet fail to resolve Radar's current `@microsoft/copilot-sdk` import: metadata-only
installation is not a compatibility test. The checks use synthetic temporary
installation state, never the active app profile; see
[marketplace.md](marketplace.md).

`npm run preview` opens the same compiled provider against an isolated synthetic
snapshot and prints its loopback URL. Leave that process running while reviewing
the app, then press Ctrl+C to remove its temporary installation. SDK account
operations are denied; GitHub and Azure CLI configuration is redirected to empty
temporary directories and token environment variables are removed for the preview
process. It does not install or reload a live canvas.

`npm run dev` starts the Vite UI server for frontend development only; it is not
an installed extension and has no privileged dashboard API. Use component tests
for synthetic scenarios and the isolated package/browser checks for integration.
To update an intentionally installed development copy, build, copy the complete
extension folder, reload extensions and reopen its canvas.
