# <img src=".github/extensions/radar/radar.png" alt="" width="48" height="48"> Radar

[![Build][build-badge]][tests] [![GitHub Copilot][copilot-badge]][copilot] [![Latest release][release-badge]][release]

[build-badge]: https://github.com/RehanSaeed/Radar/actions/workflows/tests.yml/badge.svg?branch=main&event=push
[copilot-badge]: https://img.shields.io/badge/GitHub-Copilot-181717?logo=githubcopilot
[release-badge]: https://img.shields.io/badge/release-latest-blue?logo=github
[copilot]: https://github.com/features/copilot
[tests]: https://github.com/RehanSaeed/Radar/actions/workflows/tests.yml?query=branch%3Amain
[release]: https://github.com/RehanSaeed/Radar/releases/latest

Radar brings your Copilot coordination groups, conversations, linked work
items and pull requests together in one dashboard. See activity and
evidence-backed pull request readiness without switching between projects.

Radar runs locally as a canvas in the GitHub Copilot app. It uses your own
connections and is not a shared dashboard service.

![Radar dashboard showing synthetic conversations and pull request readiness](docs/radar-screenshot.png)

## Install

Radar is distributed through a **private** marketplace, not the public
Copilot marketplace. You need a current GitHub Copilot desktop app with plugin
canvas support and an account with read access to this repository. Enterprise
account or plugin policies may prevent installation.

1. In Copilot, open **Customize** and the marketplace settings beside the
   marketplace dropdown.
2. Add `RehanSaeed/Radar#radar-distribution` as a marketplace repository.
3. Find **radar** in **radar-marketplace**, select **Install**, and review and
   approve the prompts. Confirm the plugin is enabled in **Installed**.
4. Start a new local session and ask Copilot:

   > Open the Radar canvas (`canvasId: radar`) with `dashboardId: default`.

Connect your own Azure DevOps MCP account to use Azure DevOps data, then
discover your coordination groups and configure the projects and pull requests
you want to monitor. A new dashboard starts without a project selection.

The [installation guide](docs/marketplace.md) describes the alternative
repository-folder installation, distribution revision verification, and
upgrading an existing installation. End users do not need npm or a development
server.
