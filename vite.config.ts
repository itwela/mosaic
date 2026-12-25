import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { rmSync, writeFileSync } from "node:fs";

// Field notes data belongs to whoever builds Mosaic. A build for other people leaves it out:
// the page still loads its two data files, so empty ones take their place.
const publicBuild = {
  name: "leave-out-private-data",
  closeBundle() {
    // @ts-expect-error process is a nodejs global
    if (!process.env.MOSAIC_PUBLIC) return;
    rmSync("dist/fieldnotes/files", { recursive: true, force: true });
    for (const f of ["my-clients.js", "workstreams-data.js"]) writeFileSync(`dist/fieldnotes/${f}`, "");
  },
};

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), publicBuild],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
