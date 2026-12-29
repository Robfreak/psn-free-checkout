import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const banner = readFileSync(resolve(root, "src/metadata.txt"), "utf8").trimEnd();

await build({
  entryPoints: [resolve(root, "src/main.ts")],
  bundle: true,
  outfile: resolve(root, "psn-free-checkout.user.js"),
  format: "iife",
  target: ["es2020"],
  banner: { js: banner },
  legalComments: "none",
  logLevel: "info",
});
