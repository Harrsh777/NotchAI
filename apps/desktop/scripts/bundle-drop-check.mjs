import { build } from "esbuild";
import pkg from "../package.json" with { type: "json" };
await build({
  entryPoints: ["scripts/drop-electron-check.ts"],
  outfile: "out/main/drop-check.js",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", ...Object.keys(pkg.dependencies)],
});
