import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import Components from "unplugin-vue-components/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { resolve } from "node:path";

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
  ],
  build: {
    outDir: "../dist/radar/.github/extensions/radar/web",
    emptyOutDir: true,
    sourcemap: false,
  },
});
