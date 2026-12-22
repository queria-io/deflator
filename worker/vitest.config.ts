import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig, type Plugin } from "vitest/config";

const FIXTURE_DIR = join(import.meta.dirname, "test/fixture");
const MODULE_ID = "virtual:table-fixture";

/** テストの表 (test/fixture/ の Parquet と目録) を { 相対パス: ArrayBuffer } として import できるようにする */
const tableFixture: Plugin = {
  name: "table-fixture",
  resolveId: (id) => (id === MODULE_ID ? `\0${MODULE_ID}` : null),
  load(id) {
    if (id !== `\0${MODULE_ID}`) return null;
    const entries = readdirSync(FIXTURE_DIR, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".parquet") || f.endsWith(".json"))
      .map(
        (f) =>
          `${JSON.stringify(f)}: Uint8Array.from(atob("${readFileSync(join(FIXTURE_DIR, f)).toString("base64")}"), (c) => c.charCodeAt(0)).buffer`,
      )
      .join(",\n");
    return `export default {${entries}};`;
  },
};

export default defineConfig({
  plugins: [
    tableFixture,
    cloudflareTest({
      // cloudflare.config.ts を mode test で読む (本番と同じ互換日付とバインディング)
      config: true,
      miniflare: {
        // 本番は data.queria.io を GATEWAY で読む。テストは DATA_URL を空にして R2 の DATA の fixture/ を読む
        bindings: { DATA_SOURCE: "fixture/manifest.json", DATA_URL: "" },
        r2Buckets: ["DATA"],
        serviceBindings: { GATEWAY: () => new Response(null, { status: 404 }) },
        // 本番は queria.io の照合の Worker。テストはすべての呼び出しを Pro のキーとして通す
        workers: [
          {
            name: "queria-api-keys",
            modules: true,
            script: `import { WorkerEntrypoint } from "cloudflare:workers";
export default class extends WorkerEntrypoint {
  check() { return { ok: true, tier: "pro" }; }
}`,
          },
        ],
      },
    }),
  ],
});
