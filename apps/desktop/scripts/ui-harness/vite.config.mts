import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
export default defineConfig({
  root: __dirname, base: "./", plugins: [react()],
  build: { outDir: resolve(__dirname, process.env.HARNESS_DIST || "dist"), emptyOutDir: true, rollupOptions: { input: { notch: resolve(__dirname, "notch.html"), studio: resolve(__dirname, "studio.html"), "notch-full": resolve(__dirname, "notch-full.html") } } },
});
