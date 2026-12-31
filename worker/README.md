# 物価指数の索引

索引を作るときは、SDB の `source/fdl` が FDL SDK で公開バージョンを一度だけ選び、目録のハッシュを確認します。DuckDB がそのコミットの Iceberg カタログを開き、削除済みの行を除いて読みます。

`pnpm build:data` で公開データから索引を作成します。`pnpm test` はテスト用の表で API を検証します。
