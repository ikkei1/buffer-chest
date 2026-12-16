import { copyFileSync, existsSync, mkdirSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";
import solid from "@solidjs/vite-plugin";
import { type Plugin, defineConfig } from "vite";

// The machines' threads share memory, which needs a cross-origin isolated page (a host that sends headers:
// public/_headers; one that does not, such as GitHub Pages: the service worker, public/coi-sw.js).
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// In development the dev server also serves the built disk image: public-dev/image, a link to image/out (made here,
// a junction on Windows). The site serves the image from its own place (VITE_BUFFERCHEST_IMAGE).
function devImage(): void {
  const link = resolve(import.meta.dirname, "public-dev/image");
  if (existsSync(link)) return;
  mkdirSync(resolve(import.meta.dirname, "public-dev"), { recursive: true });
  symlinkSync(resolve(import.meta.dirname, "../image/out"), link, "junction");
}

// The page at every path of the site: a static host without rewrites (GitHub Pages) serves 404.html there.
const notFoundPage = (): Plugin => ({
  name: "bufferchest-404",
  apply: "build",
  writeBundle(options) {
    const dir = options.dir ?? resolve(import.meta.dirname, "dist");
    copyFileSync(resolve(dir, "index.html"), resolve(dir, "404.html"));
  },
});

// The path the site is under: BUFFERCHEST_BASE ("/" by default; "/<repo>/" for a GitHub Pages project site).
const base = (process.env.BUFFERCHEST_BASE || "/").replace(/\/*$/, "/").replace(/^\/*/, "/");

export default defineConfig(({ command }) => {
  if (command === "serve") devImage();
  return {
    base,
    plugins: [solid(), notFoundPage()],
    publicDir: command === "serve" ? "public-dev" : "public",
    server: { headers: isolation },
    preview: { headers: isolation },
    // (the SDK's workers stay beside it)
    optimizeDeps: { exclude: ["@tidemarksh/sdk"] },
    worker: { format: "es" },
    build: { target: "es2023", outDir: "dist", emptyOutDir: true },
  };
});
