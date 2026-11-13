import { defineConfig } from "vite";

// The API server reads PORT from the root .env; `bun run dev` loads it and passes it down.
const apiPort = process.env.PORT || "3200";

// JSX is compiled by esbuild with Preact's automatic runtime: no preset plugin needed.
export default defineConfig({
  esbuild: { jsx: "automatic", jsxImportSource: "preact" },
  server: {
    proxy: { "/api": `http://127.0.0.1:${apiPort}` },
  },
  build: { target: "es2022" },
});
