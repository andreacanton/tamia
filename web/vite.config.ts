import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { precacheVersion } from "./precache.ts";

const root = dirname(fileURLToPath(import.meta.url));

// The API server reads PORT from the root .env; `bun run dev` loads it and passes it down.
const apiPort = process.env.PORT || "3200";

/** Every file under `dir`, as a URL path. */
function publicFiles(dir: string, prefix = "/"): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? publicFiles(resolve(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}

/** Writes the list of files of the build into the service worker, in place of `__PRECACHE__`. */
function precacheManifest(): Plugin {
  return {
    name: "tamia-precache-manifest",
    apply: "build",
    generateBundle(_options, bundle) {
      const worker = Object.values(bundle).find((f) => f.type === "chunk" && f.fileName === "sw.js");
      if (worker?.type !== "chunk") throw new Error("sw.js is missing from the bundle");
      // Registered as a classic script: a module shared with the page would leave an import in it.
      if (worker.imports.length > 0) throw new Error("sw.js must not import other chunks");
      const built = Object.keys(bundle).filter((name) => name !== "sw.js" && name !== "index.html");
      const publics = publicFiles(resolve(root, "public"));
      const files = [...new Set(["/", ...built.map((name) => `/${name}`), ...publics])].sort();
      // The version hashes contents (not only names), including index.html behind "/".
      const contents: Record<string, string | Uint8Array> = {};
      for (const name of [...built, "index.html"]) {
        const file = bundle[name];
        if (!file) continue;
        contents[`/${name}`] = file.type === "chunk" ? file.code : file.source;
      }
      for (const url of publics) contents[url] = readFileSync(resolve(root, "public", url.slice(1)));
      const version = precacheVersion(contents);
      worker.code = worker.code.replaceAll("__PRECACHE__", JSON.stringify({ version, files }));
    },
  };
}

// JSX is compiled by Oxc with Preact's automatic runtime: no preset plugin needed.
export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  plugins: [precacheManifest()],
  server: {
    proxy: { "/api": `http://127.0.0.1:${apiPort}` },
  },
  build: {
    target: "es2022",
    rolldownOptions: {
      // The page and the service worker; the worker keeps a fixed name so it can be registered at /sw.js.
      input: { index: resolve(root, "index.html"), sw: resolve(root, "src/sw.ts") },
      output: {
        entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
      },
    },
  },
});
