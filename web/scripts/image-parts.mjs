// The disk image as the site serves it: the image itself, and the same bytes in parts of 1 MiB with a manifest
// (<image>.json: its size, its parts, its SHA-256, and the hash of the sources it was built from).
//
// A static host that compresses what it serves cannot serve the image's ranges: GitHub Pages sends a range of the
// gzip-compressed file (and its compressed size), which cannot be read. The site's service worker (public/coi-sw.js)
// answers the image's ranges from the parts instead, each fetched whole (which a browser decompresses), and its HEAD
// from the manifest: its ETag is the image's hash, so a site published again with the same image keeps the disks
// made over it.
//
//   node scripts/image-parts.mjs <image.qcow2> <dir> [<source hash>]
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const PART = 1 << 20;
const [image, dir, source = ""] = process.argv.slice(2);
if (!image || !dir) throw new Error("usage: image-parts.mjs <image> <dir> [<source hash>]");

const bytes = readFileSync(image);
const name = basename(image);
mkdirSync(dir, { recursive: true });
copyFileSync(image, join(dir, name));
const parts = join(dir, `${name}.parts`);
rmSync(parts, { recursive: true, force: true });
mkdirSync(parts);
const count = Math.ceil(bytes.length / PART);
for (let i = 0; i < count; i++) writeFileSync(join(parts, String(i)), bytes.subarray(i * PART, (i + 1) * PART));
const sha256 = createHash("sha256").update(bytes).digest("hex");
writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ size: bytes.length, part: PART, parts: count, sha256, source })}\n`);
console.log(`${name}: ${bytes.length} bytes in ${count} parts, sha256 ${sha256}`);
