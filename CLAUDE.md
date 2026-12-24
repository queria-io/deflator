# CLAUDE.md

Queria Deflator。物価指数で金額を別の期の価格に換算する API。データとロジックを 1 つのリポジトリに置き、同じ PR で一緒に直す。

- 直下: Worker が読む物価指数の表を作る dbt のデータセット（Queria の `deflator`）。e_stat と cao のデータセットを読み、毎日 `.github/workflows/sync.yml` が作り直し、Worker をデプロイし直す
- `worker/`: Cloudflare Workers の API。SDB がデータセットから作った索引 (`worker/sdb.config.ts`、`pnpm build:data`) を静的アセットから読む

守ること:

- 表の列と期の書き方（`models/deflator/mart/price_index.sql` の period）と `worker/src/period.ts`・`worker/src/convert.ts` の読み方は、片方だけ変えない。`worker/sdb.config.ts` のキー（系列/地域）と `worker/src/data.ts` も同じ
- 表は毎回まるごと作り直す（incremental にしない）
- 系列の ID（`series`）は外に保存される。変えない
- 指数は公表された値をそのまま使う。補間・基準の付け替え・独自の接続をしない
- `main` への直接コミットはしない。PR にして出し、マージは人間が行う。コミットメッセージは Conventional Commits

```bash
cd worker && pnpm test && pnpm typecheck && pnpm check
cd worker && pnpm build:data                     # data.queria.io のテーブルから索引を作る
uv run python worker/test/make-fixture.py       # テストの表を作り直す
scripts/build.sh                                # dbt で作って fdl commit
```
