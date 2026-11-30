# Copilot project radar

A GitHub Copilot canvas for grouped conversations, linked work items and
evidence-backed Azure DevOps pull request readiness.

The extension runs locally inside Copilot. It reads through each user's own
connections; this repository is not a shared dashboard backend.

## Install

In GitHub Copilot, ask:

> Install the canvas extension from
> https://github.com/RehanSaeed/copilot-project-radar/tree/publish-radar/.github/extensions/scheduling-work
> for my user.

The initial release is on the `publish-radar` branch while its pull request is
reviewed. Use the repository-folder installer, not the Gist installer.
Review and approve the app's installation and trust prompts yourself.
This is an install-by-URL flow, not a verified one-click deep link.

You need a GitHub account with read access to this private repository.
Enterprise Managed User accounts cannot collaborate outside their enterprise;
removing Gists from the installation path does not remove that restriction.
Do not make the repository public to work around an account-access policy.

## First use

1. Connect the Azure DevOps MCP server using your own account.
2. Ask Copilot to open the `scheduling-work` canvas with `dashboardId` set
   to `scheduling`, discover your coordination groups, and configure the
   project and PRs you want to monitor.
3. Optional GitHub contribution calendars use your own GitHub CLI accounts.
   Avatar downloads can use your own Azure CLI sign-in, with a browser
   authentication fallback.

The Copilot app supplies `@microsoft/copilot-sdk`; do not install or bundle it.
Projects/coordinators appear as group headings, not duplicate chat cards.
PRs linked directly to a project still contribute to that project's overview
and work items.

## Privacy

Only extension source, synthetic regression tests, the installation manifest,
documentation and CI configuration belong here.

Never commit dashboard configuration or snapshots, chat/project selections,
work-item/PR exports, credentials, authentication profiles, environment files,
cached photos, logs or runtime locks. Each user's runtime state remains outside
the extension's source folder. The initial publication uses an explicit file
allowlist rather than copying a session or workspace recursively.

## Development

Use Node.js 22 or later. No npm dependencies are needed for the tests:

```powershell
Set-Location .github\extensions\scheduling-work
node --test *.test.mjs
node --check extension.mjs
```

The entry point is `.github/extensions/scheduling-work/extension.mjs`.
After changing a locally loaded copy, reload extensions and reopen the same
canvas instance.
