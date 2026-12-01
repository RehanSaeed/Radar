<img src=".github/extensions/radar/radar.png" alt="" width="64" height="64">

# Radar

[![GitHub Copilot app](https://img.shields.io/badge/GitHub-Copilot-181717?logo=github)](https://github.com/features/copilot)
[![Canvas extension](https://img.shields.io/badge/Extension-Canvas-0969da)](https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-canvas-extensions)
[![Private marketplace](https://img.shields.io/badge/Marketplace-Private-8250df)](docs/marketplace.md)
[![Tests on GitHub Actions](https://img.shields.io/badge/GitHub_Actions-Tests-2088ff?logo=githubactions&logoColor=white)](https://github.com/RehanSaeed/Radar/actions/workflows/tests.yml)
[![GitHub releases](https://img.shields.io/badge/GitHub-Releases-181717?logo=github)](https://github.com/RehanSaeed/Radar/releases)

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
