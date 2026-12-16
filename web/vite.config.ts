import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

// The machines' threads share memory, which needs a cross-origin isolated page (the site: public/_headers).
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

export default defineConfig(({ command }) => {
  if (command === "serve") devImage();
  return {
    plugins: [solid()],
    publicDir: command === "serve" ? "public-dev" : "public",
    server: { headers: isolation },
    preview: { headers: isolation },
    // (the SDK's workers stay beside it)
    optimizeDeps: { exclude: ["@tidemarksh/sdk"] },
    worker: { format: "es" },
    build: { target: "es2023", outDir: "dist", emptyOutDir: true },
  };
});
