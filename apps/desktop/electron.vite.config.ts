import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Strict CSP for production. In dev, Vite's HMR + React refresh need inline scripts and a websocket.
function csp(isDev: boolean): Plugin {
  const policy = [
    "default-src 'self'",
    `script-src 'self'${isDev ? " 'unsafe-inline'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: mediastream:",
    "font-src 'self' data:",
    `connect-src 'self' wss://*.amazonaws.com:8443${isDev ? " ws://localhost:* http://localhost:*" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
  ].join("; ");
  return {
    name: "notchai-csp",
    transformIndexHtml: (html: string) => html.replace("%CSP%", policy),
  };
}

export default defineConfig(({ command }) => ({
  main: {
    // Provider SDKs are bundled rather than externalized: @google/genai is ESM-only while the main bundle is CJS,
    // and bundling keeps the packaged app free of node_modules.
    build: { externalizeDeps: { exclude: ["@anthropic-ai/sdk", "openai", "@google/genai", "ical.js"] }, rollupOptions: { input: { index: resolve(__dirname, "src/main/index.ts") } } },
  },
  preload: {
    build: { rollupOptions: { input: { index: resolve(__dirname, "src/preload/index.ts") } } },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [react(), csp(command === "serve")],
    build: {
      rollupOptions: {
        input: {
          notch: resolve(__dirname, "src/renderer/notch.html"),
          studio: resolve(__dirname, "src/renderer/studio.html"),
        },
      },
    },
  },
}));
