# Queria Deflator

年や月をまたいだ金額を、物価指数で同じ時点の価格に換算する API です。「1990 年の 1 万円は 2025 年の価格でいくらか」「2000 年度の事業費を今の価格に直すといくらか」を返します。

このリポジトリは、Queria が運用する API（deflator.queria.io）と、API が読む物価指数のテーブルを作る dbt のデータセット（Queria の `deflator`）のソースです。自分の Cloudflare アカウントで同じ API を動かすこともできます（[セルフホスト](#セルフホスト)）。

## 使い方

```bash
curl -H "Authorization: Bearer YOUR_KEY" "https://deflator.queria.io/v1/convert?amount=10000&from=1990&to=2025"
```

```json
{
  "amount": 10000,
  "result": 12488.839285714286,
  "ratio": 1.2488839285714286,
  "from": { "period": "1990", "value": 89.6 },
  "to": { "period": "2025", "value": 111.9 },
  "series": { "id": "cpi", "name": "消費者物価指数 総合", "base": "2020年=100", "source_url": "https://www.stat.go.jp/data/cpi/" },
  "area": { "code": "00000", "name": "全国" },
  "source": { "dataset": "queria/deflator", "version": "…", "attribution": "出典：総務省「消費者物価指数」…" }
}
```

（2026 年 12 月時点の値）

| パス | 内容 |
| --- | --- |
| `/v1/convert` | `amount` を `from` の期の価格から `to` の期の価格に換算する。`to` を省くと `from` と同じ種類の最新の期 |
| `/v1/series` | 系列と地域の一覧と、期の種類ごとの最初と最後の期 |
| `/v1/index` | 1 系列・1 地域の指数を期の順に返す。手元で何件も換算するときに使う |

仕様書は https://deflator.queria.io/docs にあります。API キーは [queria.io](https://queria.io/settings/developer-keys) で発行します。

各パスで定義していないクエリパラメータを送ると、API は HTTP 400（`invalid_request`）を返します。たとえば、`/v1/convert` で `to` を `too` と書くと、エラーの `message` に `Unknown parameter: too` と表示されます。

### 期の書き方

| 種類 | 書き方 | ほかに受ける書き方 |
| --- | --- | --- |
| 暦年 | `2020` | `2020年` |
| 年度（4 月から翌年 3 月） | `FY2020` | `2020年度` |
| 四半期 | `2020Q1` | `2020-Q1`、`2020年第1四半期` |
| 月 | `2020-01` | `2020/1`、`202001`、`2020年1月` |

暦年と月のように種類の違う期どうしも換算します。

### 系列

| `series` | 内容 | 地域 | 期間 |
| --- | --- | --- | --- |
| `cpi`（既定） | 消費者物価指数 総合 | 全国・52 の市 | 1970 年から（月・暦年・年度） |
| `cpi_core` | 消費者物価指数 生鮮食品を除く総合 | 全国・52 の市 | 1970 年から |
| `cpi_core_core` | 消費者物価指数 生鮮食品及びエネルギーを除く総合 | 全国・52 の市 | 1970 年から |
| `cpi_ex_rent` | 消費者物価指数 持家の帰属家賃を除く総合（実質賃金の計算に使う） | 全国・52 の市 | 1970 年から |
| `gdp_deflator` | GDP デフレーター（国内総生産（支出側）、原系列） | 全国 | 1994 年から（四半期・暦年・年度） |
| `consumption_deflator` | 民間最終消費支出デフレーター（原系列） | 全国 | 1994 年から |

市の指数は、市によって最初の年が違います。那覇市・川崎市は 1975 年、浜松市・堺市は 2010 年、相模原市は 2015 年からです。`cpi_core_core` の市の指数は、東京都区部を除いて 2015 年からです。系列と地域ごとの期の範囲は `/v1/series` で確認できます。

`area` は `00000`（全国、既定）か、市の 5 桁の標準地域コード（`13100` は東京都区部）です。市の消費者物価指数は市ごとに 2020年=100 なので、市どうしで物価の水準は比較できません。

## 計算方法

換算後の金額 = 金額 × 換算先の期の指数 ÷ 換算元の期の指数

指数は公表された値をそのまま使います。2020 年基準の消費者物価指数は、総務省が 1970 年まで遡って接続した指数です。結果は丸めずに返します。

## 使うデータ

- 総務省 消費者物価指数（2020 年基準）。Queria の `e_stat` データセットの `cpi.price_indexes_by_item`
- 内閣府 国民経済計算（四半期別 GDP 速報）。Queria の `cao` データセットの `national_accounts.gdp_expenditure_quarterly`

`models/` の dbt が、この 2 つから換算に使う系列だけを 1 つのテーブル（`deflator.price_index`、約 13 万行）にまとめます。毎日 `.github/workflows/sync.yml` が作り直します。API（`worker/`）は、[SDB](https://github.com/queria-io/static-db-builder) がこのテーブルから作った索引を読みます。索引の設定は [`worker/sdb.config.ts`](worker/sdb.config.ts) にあり、1 つの系列・地域の指数を 1 ファイルの読み取りで引けます。索引は Worker と一緒に静的アセットとしてデプロイし、テーブルを作り直すたびにデプロイし直します。

## セルフホスト

自分の Cloudflare アカウントの Worker として、同じ API を動かせます。物価指数の索引は手元で作り、Worker の静的アセットとして一緒にデプロイします。Node.js 24 と pnpm を使います。

```bash
cd worker
pnpm install
pnpm exec cf auth login
pnpm self-host
```

`https://deflator.<アカウントのサブドメイン>.workers.dev` で API が動きます。設定は [`worker/cloudflare.config.ts`](worker/cloudflare.config.ts) の `self-host` にあります。

- `pnpm self-host` は、data.queria.io の `deflator` データセットの今のバージョンから索引を作ってからデプロイします。API を呼ぶたびに data.queria.io を読むことはありません
- Queria のテーブルは毎日更新されます。最新のデータにするのは必要なときだけで構いません。そのときは `pnpm self-host` をもう一度実行します
- データの更新は自分で行います。その代わり、API の呼び出しに Queria への依存も料金もありません
- API キーの照合と回数の上限は付けていません。外に公開するときは、Cloudflare の WAF のレート制限などで上限をかけます

## 開発

```bash
# API (worker/)
cd worker
pnpm install
pnpm build:data  # data.queria.io の deflator から索引を作る (public/data/ と src/sdb.generated.ts)
pnpm test        # 手元の小さなテーブル (test/fixture/) を読み、外部のサービスに接続しない
pnpm typecheck
pnpm check       # oxlint と oxfmt
pnpm dev         # 索引を作ってから http://localhost:8787 で動かす（worker/cloudflare.config.ts の `development`）

# データセット (直下)。dataset-shared を shared/ に置く
git clone https://github.com/queria-io/dataset-shared.git shared
uv sync
scripts/build.sh                            # dbt で作って fdl commit
uv run python worker/test/make-fixture.py   # テストのテーブルを作り直す
```

`worker/src/sdb.generated.ts`（列の型と検索の一覧）は `pnpm build:data` が作るファイルで、Git に入れます。テーブルの列や型が変わるとビルドが止まるので、内容を確認して `pnpm exec sdb build --update` で受け入れ、書き換わったファイルをコミットします。

## デプロイ

Cloudflare の Workers Builds が、`production` ブランチへの push で本番（`queria-deflator`、https://deflator.queria.io）に、`main` への push で stg（`queria-deflator-stg`、https://deflator.stg.queria.io）にデプロイします。main に入った変更は、main → production の PR を「Create a merge commit」でマージすると本番に出ます。索引は `pnpm run deploy` と `pnpm run deploy:stg` の中で作ります。毎日の Sync のあとは、`.github/workflows/sync.yml` の `deploy` ジョブが本番のトリガーの deploy hook（シークレット `WORKERS_DEPLOY_HOOK_URL`）を呼び、新しいテーブルで本番をデプロイし直します。

stg は誰でも呼べますが、stg の Queria で発行した API キーが要ります。キーは stg の Queria で照合します。索引は本番と同じ data.queria.io の公開データセットから、デプロイのときに作ります。手でデプロイするときは`worker/` で `pnpm run deploy`（本番）か `pnpm run deploy:stg`（stg）を実行します。

## ライセンス

ライセンスは [FSL-1.1-MIT](LICENSE.md) です。自分や自社のために使う・動かす・直すのは自由で、同じものを他社向けのサービスとして提供することだけを禁じます。各バージョンは公開から 2 年たつと MIT License になります。
