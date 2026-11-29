import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The version at the foot of the pages, when the image does not name a release (docs/user-guide.md)
const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  define: { __WISHALIA_VERSION__: JSON.stringify(version) },
  plugins: [
    sveltekit({
      // Node server in the Docker image (node build): PORT, ORIGIN and the app variables come from the environment
      adapter: adapter(),
      // Absolute paths: the root Vitest run (pnpm coverage) starts from the repository root
      files: {
        src: fileURLToPath(new URL("src", import.meta.url)),
        assets: fileURLToPath(new URL("static", import.meta.url)),
        serviceWorker: fileURLToPath(new URL("src/service-worker", import.meta.url)),
      },
      // Strict Content Security Policy: hashes or nonces for SvelteKit's own scripts, nothing else
      csp: {
        mode: "auto",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self"],
          // blob: the image being added, shown from the device while it is sent (docs/images.md)
          "img-src": ["self", "data:", "blob:"],
          "connect-src": ["self"],
          // The service worker (src/service-worker.ts) and the manifest, from this app only
          "worker-src": ["self"],
          "manifest-src": ["self"],
          "object-src": ["none"],
          "base-uri": ["self"],
          "form-action": ["self"],
          "frame-ancestors": ["none"],
        },
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
