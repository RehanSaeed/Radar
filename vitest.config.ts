import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    root: ".",
    test: {
      restoreMocks: true,
      unstubGlobals: true,
      projects: [
        {
          extends: true,
          test: {
            name: "provider",
            environment: "node",
            include: [".github/extensions/radar/*.test.mjs"],
          },
        },
        {
          extends: true,
          test: {
            name: "tooling",
            environment: "node",
            include: ["scripts/**/*.test.mjs"],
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
        include: ["ui/**/*.{ts,vue}", ".github/extensions/radar/*.mjs"],
        exclude: [
          "**/*.test.*",
          "**/*.d.*",
          "ui/test/**",
          "ui/main.ts",
          ".github/extensions/radar/extension.mjs",
        ],
      },
    },
  }),
);
