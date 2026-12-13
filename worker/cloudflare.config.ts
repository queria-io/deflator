// Worker の設定。--mode で出し先を選ぶ
// - 指定なし (cf deploy・cf build は production、vitest は test): 本番 (deflator.queria.io)
// - stg: stg (deflator.stg.queria.io)。pnpm run deploy:stg
// - development: 手元の開発 (pnpm dev)。cf dev の既定
// - self-host: 自分の Cloudflare アカウントへのデプロイ (pnpm self-host)
import { bindings, defineConfig } from "cf/config";

const compatibilityDate = "2025-12-01";
const entrypoint = "src/index.ts";
const DATA_SOURCE = bindings.text("datasets/queria/deflator/");
const DATA_URL = bindings.text("https://data.queria.io/");
// 呼び出しのログ (URL に問い合わせが入る) は Workers Logs に残さない。console.log は残る
const observability = {
  enabled: true,
  headSamplingRate: 1,
  logs: { invocationLogs: false },
  issues: { enabled: true },
};

export default defineConfig(({ mode }) => {
  switch (mode) {
    // stg のキーの照合は queria-api-keys-stg。
    // データは本番と同じ data.queria.io の公開データセットを読むだけ。workers.dev は出さない (入口は stg のドメインだけ)
    case "stg":
      return {
        worker: {
          name: "queria-deflator-stg",
          compatibilityDate,
          entrypoint,
          workersDev: false,
          observability,
          domains: ["deflator.stg.queria.io"],
          env: {
            DATA_URL,
            DATA_SOURCE,
            GATEWAY: bindings.worker({ worker: "queria-data-gateway", exportName: "Internal" }),
            KEYS: bindings.worker({ worker: "queria-api-keys-stg" }),
          },
        },
      };
    // 物価指数の表は data.queria.io を公開の URL から HTTP の Range で読む。開発では写しを作らずに済ませるため。
    // 読むのは試した換算に要る範囲だけで、上限 (IP ごとに 1 分 300 回のファイルの読み) に当たらない。API キーの照合 (KEYS) は置かない
    case "development":
      return {
        worker: { name: "deflator", compatibilityDate, entrypoint, env: { DATA_URL, DATA_SOURCE } },
      };
    // 物価指数の表は、自分の R2 バケット deflator-data を読む。pnpm mirror で data.queria.io から写す。API キーの照合 (KEYS) は置かない
    case "self-host":
      return {
        worker: {
          name: "deflator",
          compatibilityDate,
          entrypoint,
          env: { DATA: bindings.r2({ name: "deflator-data" }), DATA_SOURCE },
        },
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
          env: {
            DATA_URL,
            DATA_SOURCE,
            // 物価指数の表は data.queria.io のデータセット queria/deflator を、data-gateway へのサービスバインディングで読む。
            // entrypoint の Internal は Queria の API の Worker 用の入口で、トークンなしで公開データを読める。
            // refs/heads/main が指すバージョンを読む (src/source.ts)
            GATEWAY: bindings.worker({ worker: "queria-data-gateway", exportName: "Internal" }),
            // API キーの照合と回数の上限 (@queria-io/api-kit)。queria.io の queria-api-keys
            KEYS: bindings.worker({ worker: "queria-api-keys" }),
          },
        },
      };
    // 知らない mode (打ち間違い) で本番の Worker を出さない
    default:
      throw new Error(`Unknown mode: ${mode}`);
  }
});
