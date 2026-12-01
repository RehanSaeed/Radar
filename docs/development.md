# Installation and development

A GitHub Copilot canvas for grouped conversations, linked work items and
evidence-backed Azure DevOps pull request readiness.

The extension runs locally inside Copilot. It reads through each user's own
connections; this repository is not a shared dashboard backend.

## Install

In GitHub Copilot, ask:

> Install the canvas extension from
> https://github.com/RehanSaeed/copilot-project-radar/tree/main/.github/extensions/scheduling-work
> for my user.

Use the repository-folder installer, not the Gist installer.
Review and approve the app's installation and trust prompts yourself.
This is an install-by-URL flow, not a verified one-click deep link.

The installed folder includes `web/index.html`, a committed production build
containing Vue, JavaScript and CSS. **End users do not run npm, Vite or a
development server.** Keep the entire extension folder, including `web/`,
when installing manually. Build output deliberately does not use a `dist/`
or `build/` directory, which extension sharing/install flows can skip.

You need a GitHub account with read access to this private repository.
Enterprise Managed User accounts cannot collaborate outside their enterprise;
removing Gists from the installation path does not remove that restriction.
Do not make the repository public to work around an account-access policy.

## First use

1. Connect the Azure DevOps MCP server using your own account.
2. Ask Copilot to open the `scheduling-work` canvas with `dashboardId` set
   to `scheduling`, discover your coordination groups, and configure the
   project and PRs you want to monitor.
3. Merged-PR history uses your signed-in GitHub CLI account or Azure DevOps
   MCP connection. Open the repository dropdown to select a repository. Each entry has a GitHub
   or Azure DevOps icon and its qualified repository name. Configured row
   repositories are available without an account search. Mine is the default; All includes
   other authors. Choose the last 3, 6 or 12 calendar months, then use the
   refresh icon to load activity.
   The interval includes today and clamps month-end dates, using UTC throughout.
   ADO history uses completed PRs and their completion dates, not creation dates.
   The panel sits directly below the title. Type a name in the dropdown and
   press Enter or use the enter-arrow icon to search both providers. Leave the
   name empty to browse them. Escape or a click outside closes the dropdown;
   selecting a repository closes it and returns focus to the trigger. GitHub lists
   repositories available to the signed-in CLI account, including organization
   and collaborator repositories, rather than global public search results.
   ADO searches repository names across accessible projects in the connector's
   connected organization. It does not discover other ADO organizations.
   Each search scans up to five pages per provider. Load more continues from
   the last page, including when a page has no matches. Provider failures are
   shown separately, so a failed connection does not hide the other provider.
   Search results remain in memory and are not written to the dashboard file.
   Team membership and approval filters are not included.
4. Results are cached in memory for up to five minutes per repository, author
   filter and interval. Each read is limited to 2,000 source PRs. When the limit
   prevents a complete history, counts are explicitly marked as lower bounds.
   GitHub scans closed PRs by most recent update; ADO scans completed PRs without
   stopping at old creation dates. Errors do not become zero-activity results.
5. Avatar downloads can use your own Azure CLI sign-in, with a browser
   authentication fallback.

The Copilot app supplies `@microsoft/copilot-sdk`; do not install or bundle it.
Projects/coordinators appear as group headings, not duplicate chat cards.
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

```powershell
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run check:package
npx playwright install chromium
npm run test:browser
```

Commit updated `.github/extensions/scheduling-work/web/index.html` whenever
UI source or build dependencies change. CI rebuilds and rejects drift. The
single HTML file stays below the installer's 1 MB per-file limit and needs no
relative assets, source tree, npm modules or external CDN at runtime.

`ui/` contains typed Vue components, the HTTP client, polling lifecycle,
confirmation actions and Zod-validated snapshot contracts. Behavior-focused Vitest
tests mount the real components rather than extracting functions from HTML.
The existing pure `.mjs` model, validation, pacing, avatar and provider regression
tests still run with Node. ESLint and Prettier cover the new frontend/tooling;
the existing provider/helper files retain their formatting to keep this migration
focused. TypeScript uses strict checking plus unused/override/fallthrough checks.
ESLint uses the type-aware `strictTypeChecked` rules for TypeScript/Vue and
rejects warnings, alongside Vue accessibility, Playwright, public-property JSDoc
and selected Unicorn checks; Prettier owns formatting. Run `npm run format` to format
authored files.

The SDK entry point remains
`.github/extensions/scheduling-work/extension.mjs`. It serves the compiled
page on loopback with the existing token, CSP, request validation, cooldown
and confirmation boundaries. **The SDK is supplied by Copilot, never bundled
or installed by npm.** Declaration files type the shared model's UI-facing
contracts without converting the runtime entry point to TypeScript.

`npm run check:package` copies the extension into an isolated temporary
installation, substitutes only the SDK connection, and opens the real provider.
It checks self-contained assets, loopback/token/CSP behavior and API responses
without reading user state or connecting to Azure DevOps. `npm run test:browser`
also drives that built page in Chromium with synthetic data. This does not claim
to exercise the Copilot app's installer, real SDK routing or authenticated ADO
mutations. Those require a separate explicitly approved installation and account.
Do not install/reload a live session-scoped dashboard just to test repository code.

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
