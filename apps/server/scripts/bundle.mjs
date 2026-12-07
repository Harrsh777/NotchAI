// Bundles the Lambda handler into one file with esbuild and zips it (no node_modules needed at runtime,
// except the AWS SDK which the Node.js 22 runtime already provides).
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve("dist-lambda");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: ["src/lambda.ts"],
  outfile: `${out}/index.mjs`,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minify: true,
  sourcemap: false,
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
});
const zip = resolve("dist-lambda.zip");
if (existsSync(zip)) rmSync(zip);
execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${join(out, "index.mjs")}' -DestinationPath '${zip}'`], { stdio: "inherit" });
console.log("bundled ->", zip);
