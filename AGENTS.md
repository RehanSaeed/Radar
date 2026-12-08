# Agent instructions

Adapted from the applicable conventions in
[the shared blog AGENTS.md](https://github.com/RehanSaeed/rehansaeed.github.io/blob/main/AGENTS.md).
This repository is a local Copilot extension, not a Nuxt application or a shared
dashboard service.

## Scope and privacy

- Start every chat or session name with an emoji.
- Work from audited repository source. Never copy a live extension, user runtime
  state, chat/project selections, credentials, authentication profiles, logs,
  cached photos, work-item exports or colleague contact details into tracked files.
- Use synthetic fixtures. Inspect staged changes for private data and plaintext
  contact addresses before committing. This repository is intentionally public.
- Keep the required `extension.mjs` SDK entry point compatible with Copilot's MJS
  runtime. The host supplies `@microsoft/copilot-sdk`; never install or bundle it.
- Test isolated installation copies. Do not install, replace or reload a user's
  live session-scoped canvas without an explicit request.

## Documentation

- README.md and CONTRIBUTING.md are human documentation, not agent work logs.
  Do not modify them without an explicit request naming those files.
- Keep durable agent guidance here, development instructions in `docs/`, and
  change summaries and validation results in the PR description. Store temporary
  investigation notes outside the repository. Do not use this file as a task log.

## HTML, Vue and TypeScript

- Use semantic HTML, native accessible controls, accessible names and keyboard
  support. Use ARIA only when native semantics are insufficient.
- Order Vue single-file component blocks as `<template>` (HTML), `<script>`
  (TypeScript), then `<style>` (CSS); preserve the relative order of multiple
  script or style blocks.
- Use Composition API with `<script setup lang="ts">` and explicit Vite imports.
  Keep shared state at module scope when its lifetime is shared.
- Keep JavaScript branching and ternary expressions out of templates; compute
  presentation decisions in scripts. Simple boolean `:class` bindings are fine.
- Use strict TypeScript for application code and prefer `const` arrow functions.
  Document public component props and exported type properties with meaningful
  JSDoc. Preserve the existing MJS runtime boundary.
- Validate external JSON as `unknown` with shared Zod schemas and infer types
  from those schemas. Surface validation failures through existing error paths;
  never assert that unvalidated responses match an interface.

## CSS and accessibility

- Do not use inline `style` attributes or Vue `:style` bindings. Prefer intrinsic
  HTML/SVG sizing for data-driven charts and component stylesheets for presentation.
- Use BEM classes, component-owned styles and documented public styling hooks.
  Do not couple parents to a child's private classes.
- Use shared semantic theme tokens and custom properties for design values.
  Prefer logical properties and relative units; preserve accessible control sizes.
- Use class selectors in component stylesheets and element selectors for global
  DOM defaults. Prefer Grid, using Flexbox where wrapping content benefits from it.
- Support light/dark modes, forced colors, reduced motion, responsive layouts,
  200% zoom/scaling and Windows Narrator. Verify what is feasible and explicitly
  report unperformed manual/platform checks.

## Validation and delivery

- Keep `main` source-only. Build generated runtime bundles and web assets into
  ignored `dist/`; do not commit generated payloads in source PRs. Retain audited
  handwritten entry points, manifests and static assets as build inputs.
- After every Radar PR merge, wait for the latest committed `main` revision's
  required checks and distribution publication, then immediately refresh the
  installed Radar from that verified build; never install unmerged changes.
  Pin the distribution commit and verify its recorded source revision equals
  the intended `main` commit before copying. Serialize installs, replace only
  the verified extension payload, and preserve dashboard configuration, runtime
  state and unrelated extension files. Verify installed payload hashes against
  the pinned distribution, then reload extensions and reopen Radar. Report both
  source and distribution revisions and any blocked or failed refresh honestly;
  do not claim the running app reflects `main` until reload/reopen succeeds.
- Bootstrap and failed builds must fail closed: if the distribution is absent,
  stale, unverified or tied to a different source revision, leave the installed
  payload and state untouched and report the blocker. Do not silently install
  an older build or rebuild directly into the live installation. Migrate old
  main-folder and marketplace installation paths to the tested distribution
  without deleting or copying dashboard data into the repository.
- Keep strict type-aware ESLint, Vue accessibility, Playwright, public-property
  JSDoc and selected Unicorn checks enabled. Use Prettier; do not use `all` presets
  or hide failures by weakening rules, assertions or retries.
- Start with focused tests. Run heavy checks serially and preserve supported
  caches. Stop only positively identified task-owned processes.
- Before readiness run `npm run typecheck`, `npm run lint`,
  `npm run format:check`, `npm test`, `npm run build`, `npm run check:package`
  and relevant `npm run test:browser` checks against the actual compiled provider.
- Publish tested per-main distributions separately from source history and use
  Release Drafter to version GitHub Releases. Test the actual archived payload,
  including an isolated supported installer and compiled-provider browser checks.
  End users must not need npm, a dev server, files outside the installed extension
  folder or an external UI CDN. `dist/` is a local build output, not an installer
  folder: publish its contents at supported distribution paths without an
  installer-skipped `dist/` or `build/` ancestor.
- Publish coherent implemented work early with pending checks disclosed. Inspect
  final-head CI and reviews, investigate failures, and distinguish local, CI and
  manual evidence in the PR. Never claim a skipped or unrun check passed.
- Provide a runnable app preview before merging UI changes; a screenshot or green
  build is not a substitute. Keep its ownership and synthetic data isolation clear.
  Merge only with explicit user authorization and after current-head gates pass.
