import { build } from "vite";

await build({
  configFile: false,
  logLevel: "warn",
  build: {
    lib: {
      entry: "ui/github-pr-schema.ts",
      formats: ["es"],
      fileName: () => "github-pr-schema.mjs",
    },
    outDir: ".github/extensions/radar",
    emptyOutDir: false,
    minify: "esbuild",
    target: "node22",
  },
});
