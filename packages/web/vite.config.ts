import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type PluginOption } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Relative URLs keep the build working under any subpath (GitHub Pages, the MCP bridge, file servers).
  base: "./",
  // The workspace root also carries the Vite copy that vitest needs; its plugin types differ in name only.
  plugins: [react() as unknown as PluginOption],
  resolve: {
    alias: {
      "@circuitikz-editor/core": path.resolve(here, "../core/src/index.ts"),
    },
  },
  server: { host: "127.0.0.1", port: 5173 },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          katex: ["katex"],
        },
      },
    },
  },
});
