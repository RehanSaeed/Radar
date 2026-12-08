import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import Components from "unplugin-vue-components/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import type { Plugin } from "vite";
import {
  bundledPackage,
  thirdPartyNotices,
} from "./scripts/third-party-notices.ts";

const notices = (): Plugin => {
  let packages: string[] = [];
  return {
    name: "radar-third-party-notices",
    apply: "build",
    generateBundle() {
      packages = [...this.getModuleIds()].flatMap(
        (id) => bundledPackage(id) ?? [],
      );
    },
    async writeBundle({ dir }) {
      if (!dir) throw new Error("Radar UI builds require an output directory.");
      await writeFile(
        resolve(dir, "THIRD-PARTY-NOTICES.txt"),
        await thirdPartyNotices(
          packages,
          resolve(import.meta.dirname, "node_modules"),
        ),
      );
    },
  };
};

export default defineConfig({
  root: "ui",
  plugins: [
    vue(),
    Components({
      dirs: [resolve(import.meta.dirname, "ui/components")],
      dts: resolve(import.meta.dirname, "ui/components.d.ts"),
      syncMode: "overwrite",
    }),
    viteSingleFile(),
    notices(),
  ],
  build: {
    outDir: "../dist/radar/.github/extensions/radar/web",
    emptyOutDir: true,
    sourcemap: false,
  },
});
