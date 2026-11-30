import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    root: ".",
    test: {
      maxWorkers: 2,
      restoreMocks: true,
      unstubGlobals: true,
      projects: [
        {
          extends: true,
          test: {
            name: "provider",
            environment: "node",
            include: [
              ".github/extensions/radar/*.test.mjs",
              "provider/**/*.test.mts",
            ],
          },
        },
        {
          extends: true,
          test: {
            name: "tooling",
            environment: "node",
            include: ["scripts/**/*.test.{mjs,ts}"],
          },
        },
        {
          extends: true,
          test: {
            name: "ui",
            environment: "jsdom",
            include: ["ui/**/*.test.ts"],
          },
        },
      ],
      coverage: {
        provider: "v8",
        reporter: ["text", "html", "lcov"],
        include: [
          "ui/**/*.{ts,vue}",
          ".github/extensions/radar/*.mjs",
          "provider/**/*.mts",
        ],
        exclude: [
          "**/*.test.*",
          "**/*.d.*",
          "ui/test/**",
          "ui/main.ts",
          ".github/extensions/radar/extension.mjs",
          ".github/extensions/radar/requests.mjs",
          ".github/extensions/radar/autocomplete.mjs",
          ".github/extensions/radar/autocomplete-controller.mjs",
          ".github/extensions/radar/activity.mjs",
          ".github/extensions/radar/fixes.mjs",
          ".github/extensions/radar/estimates.mjs",
          ".github/extensions/radar/avatars.mjs",
          ".github/extensions/radar/avatar-request.mjs",
          ".github/extensions/radar/calendar.mjs",
          ".github/extensions/radar/chat-requests.mjs",
          ".github/extensions/radar/config.mjs",
          ".github/extensions/radar/connector.mjs",
          ".github/extensions/radar/discovery.mjs",
          ".github/extensions/radar/evidence.mjs",
          ".github/extensions/radar/github.mjs",
          ".github/extensions/radar/github-cache.mjs",
          ".github/extensions/radar/groups.mjs",
          ".github/extensions/radar/http.mjs",
          ".github/extensions/radar/model.mjs",
          ".github/extensions/radar/persistence.mjs",
          ".github/extensions/radar/pr-status.mjs",
          ".github/extensions/radar/presence.mjs",
          ".github/extensions/radar/project-fetch.mjs",
          ".github/extensions/radar/refresh-controller.mjs",
          ".github/extensions/radar/server.mjs",
          ".github/extensions/radar/snapshot-store.mjs",
          ".github/extensions/radar/work.mjs",
          ".github/extensions/radar/work-record.mjs",
          ".github/extensions/radar/work-fetch.mjs",
        ],
      },
    },
  }),
);
