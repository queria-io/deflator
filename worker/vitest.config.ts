import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { buildProject, type SourcePlugin } from "static-db-builder/build";
import { parquet } from "static-db-builder/source/parquet";
import { defineConfig } from "vitest/config";

import config, { withKeys } from "./sdb.config";

const FIXTURE_DIR = join(import.meta.dirname, "test/fixture");
const OUT = mkdtempSync(join(tmpdir(), "deflator-"));

/** テストの表 (test/make-fixture.py)。バージョンは local */
const fixture: SourcePlugin = {
  async snapshot(context) {
    const source = parquet(
      {
        price_index: join(FIXTURE_DIR, "price_index-0.parquet"),
        series: join(FIXTURE_DIR, "series-0.parquet"),
      },
      { snapshotDir: join(OUT, "sources") },
    );
    return { ...(await source.snapshot(context)), version: "local" };
  },
};

// 本番と同じ設定で、テストの表から索引を作る
await buildProject({
  ...config,
  source: withKeys(fixture),
  host: { ...config.host, directory: join(OUT, "public/data") },
  output: join(OUT, "sdb.generated.ts"),
});

export default defineConfig({
  plugins: [
    cloudflareTest({
      // cloudflare.config.ts を mode test で読む (本番と同じ互換日付とバインディング)
      config: true,
      miniflare: {
        assets: { directory: join(OUT, "public"), binding: "ASSETS" },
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
