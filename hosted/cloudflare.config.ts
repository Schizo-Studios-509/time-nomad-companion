import { bindings, defineConfig } from "cf/config";
export default defineConfig({
  worker: {
    name: "schizo-studios-time-nomad",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    env: {
      OAUTH_KV: bindings.kv(),
      CHARTS: bindings.d1({ name: "time-nomad-hosted-charts" }),
    },
  },
});
