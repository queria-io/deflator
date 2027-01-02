// Worker の設定。--mode で出し先を選ぶ
// - 指定なし (cf deploy・cf build は production、vitest は test): 本番 (deflator.queria.io)
// - stg: stg (deflator.stg.queria.io)。pnpm run deploy:stg
// - development: 手元の開発 (pnpm dev)。cf dev の既定
// - self-host: 自分の Cloudflare アカウントへのデプロイ (pnpm self-host)
// 物価指数の索引は pnpm build:data で public/data/ に置き、静的アセットとして一緒に出す。Worker が ASSETS から読む
import { bindings, defineConfig } from "cf/config";

const compatibilityDate = "2025-12-01";
const entrypoint = "src/index.ts";
const ASSETS = bindings.assets();
// 静的アセットはまず Worker が受ける。外からは返さない
const assets = { runWorkerFirst: true };
// 呼び出しのログ (URL に問い合わせが入る) は Workers Logs に残さない。console.log は残る
const observability = {
  enabled: true,
  headSamplingRate: 1,
  redactQueryString: true,
  logs: { invocationLogs: false },
  issues: { enabled: true },
};

export default defineConfig(({ mode }) => {
  switch (mode) {
    // stg のキーの照合は queria-api-keys-stg。workers.dev は出さない (入口は stg のドメインだけ)
    case "stg":
      return {
        worker: {
          name: "queria-deflator-stg",
          compatibilityDate,
          entrypoint,
          workersDev: false,
          observability,
          domains: ["deflator.stg.queria.io"],
          assets,
          env: {
            ASSETS,
            KEYS: bindings.worker({ worker: "queria-api-keys-stg" }),
          },
        },
      };
    // 手元の開発とセルフホスト。API キーの照合 (KEYS) は置かない
    case "development":
    case "self-host":
      return {
        worker: { name: "deflator", compatibilityDate, entrypoint, assets, env: { ASSETS } },
      };
    case undefined:
    case "production":
    case "test":
      return {
        worker: {
          name: "queria-deflator",
          compatibilityDate,
          entrypoint,
          // deflator.queria.io で出す。workers.dev は計測用に残す
          workersDev: true,
          observability,
          domains: ["deflator.queria.io"],
          assets,
          env: {
            ASSETS,
            // API キーの照合と回数の上限 (src/api/keys.ts)。queria.io の queria-api-keys
            KEYS: bindings.worker({ worker: "queria-api-keys" }),
          },
        },
      };
    // 知らない mode (打ち間違い) で本番の Worker を出さない
    default:
      throw new Error(`Unknown mode: ${mode}`);
  }
});
