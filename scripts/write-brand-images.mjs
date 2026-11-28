// Pre-build step: write the brand PNGs (og-image, apple-touch-icon,
// favicon-32) into client/public/ from the base64 text in
// scripts/brand-images.json.
//
// Why: the snapshot-push procedure that ships this repo carries UTF-8
// text files only, so binary PNGs cannot live in the repo. The PNGs are
// stored as base64 text (pushable) and decoded here, before `vite build`
// copies client/public/ into dist/. The favicon.svg and
// manifest.webmanifest are plain text and live in client/public/
// directly. Idempotent: decoding the same base64 twice writes the same
// bytes. Run from the repo root; plain node, no deps.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const data = JSON.parse(readFileSync(path.join(root, "scripts", "brand-images.json"), "utf8"));
for (const [name, b64] of Object.entries(data)) {
  writeFileSync(path.join(root, "client", "public", name), Buffer.from(b64, "base64"));
}
console.log(`brand images: wrote ${Object.keys(data).join(", ")}`);
