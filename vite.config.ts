import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "ui",
  plugins: [vue(), viteSingleFile()],
  build: {
    outDir: "../.github/extensions/scheduling-work/web",
    emptyOutDir: true,
    sourcemap: false,
  },
});
