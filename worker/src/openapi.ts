// 仕様書 (/openapi.json) と、それを人が読める形で出すページ (/docs)。応答の形を変えたら、ここも同じ PR で直す
// (test/api.test.ts が、app の経路と仕様書のパスがそろっていることを確認する)

/** API のバージョン。1.0.0 より前は互換性を約束しない */
export const API_VERSION = "0.1.0";

const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
const num = (description: string) => ({ type: "number", description });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const error = (description: string) => json(ref("Error"), description);
const query = (name: string, schema: object, description: string, required = false) => ({
  name,
  in: "query",
  required,
  description,
  schema,
});

const ERRORS = {
  400: error("未定義のクエリパラメータがあるか、値が不正です (code: invalid_request)"),
  401: error(
    "API キーが正しくない (code: invalid_key) か、有効期限が切れている (code: key_expired)",
  ),
  403: error(
    "キーが止められている (code: key_suspended)、キーに登録していない Origin から呼んだ (code: origin_not_allowed)、キーでこの API を許可していない (code: api_not_allowed)",
  ),
  429: error(
    "回数の上限を超えた (code: rate_limited)。無料のキーは 1 分に 300 回・1 日 5 万回、Pro のキーは 1 分に 3,000 回。アカウントの月間枠を使い切ったときは code: quota_exceeded。Retry-After に次に呼べるまでの秒数",
  ),
  500: error("サーバーの問題 (code: internal)"),
};

const PERIOD =
  "期。暦年は 2020、年度 (4 月から翌年 3 月) は FY2020、四半期は 2020Q1、月は 2020-01。2020年・2020年度・2020年1月・202001 も受ける";

const seriesParam = query(
  "series",
  { type: "string", default: "cpi" },
  "系列。cpi (消費者物価指数 総合)・cpi_core (生鮮食品を除く総合)・cpi_core_core (生鮮食品及びエネルギーを除く総合)・cpi_ex_rent (持家の帰属家賃を除く総合)・gdp_deflator (GDP デフレーター)・consumption_deflator (民間最終消費支出デフレーター)",
);
const areaParam = query(
  "area",
  { type: "string", default: "00000" },
  "地域。00000 は全国、ほかは市の 5 桁の標準地域コード (13100 は東京都区部)。消費者物価指数だけが市の指数を持つ",
);

const schemas = {
  Error: {
    type: "object",
    required: ["error"],
    properties: {
      error: {
        type: "object",
        required: ["code", "message"],
        properties: {
          code: {
            type: "string",
            enum: [
              "invalid_request",
              "invalid_key",
              "key_expired",
              "key_suspended",
              "origin_not_allowed",
              "api_not_allowed",
              "not_found",
              "method_not_allowed",
              "rate_limited",
              "quota_exceeded",
              "internal",
            ],
            description: "エラーの種類。一度出した code の意味は変えない",
          },
          message: str("人が読むための説明 (英語)"),
        },
      },
    },
  },
  Source: {
    type: "object",
    required: ["dataset", "version", "attribution"],
    properties: {
      dataset: str("指数の表のデータセット (所有者/名前。queria/deflator)"),
      version: str("結果に使った表のバージョン (データセットのバージョンの ID)"),
      attribution: str("出典の表示。結果を公開するときは一緒に表示する"),
    },
  },
  Series: {
    type: "object",
    required: ["id", "name", "base", "source_url"],
    properties: {
      id: str("系列の ID (cpi など)"),
      name: str("系列の名前"),
      base: str("指数の基準 (2020年=100 など)"),
      source_url: str("統計の公表ページ"),
    },
  },
  Area: {
    type: "object",
    required: ["code", "name"],
    properties: { code: str("00000 (全国) か市の 5 桁の標準地域コード"), name: str() },
  },
  Point: {
    type: "object",
    required: ["period", "value"],
    properties: { period: str(PERIOD), value: num("指数") },
  },
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Queria Deflator",
    version: API_VERSION,
    description: [
      "物価指数の比で、ある期の金額を別の期の価格に換算する API。換算後の金額 = 金額 × 換算先の期の指数 ÷ 換算元の期の指数。",
      "API キーは `Authorization: Bearer` で渡す。キーは [queria.io](https://queria.io/settings/developer-keys) でログインして発行する。ブラウザから呼ぶキーは呼び出し元の Origin を登録し、そのキーだけは `key` のクエリでも渡せる。",
      '結果を公開するときは `source.attribution` の出典も表示する。エラーは `{"error": {"code", "message"}}` の形で返す。',
      "回数の上限はキーごとに、無料のキーが 1 分に 300 回・1 日 5 万回、Pro のキーが 1 分に 3,000 回。",
      "`info.version` はセマンティックバージョニングで付ける。1.0.0 より前は互換性を約束しないが、変えるときは [GitHub Releases](https://github.com/queria-io/deflator/releases) に書く。",
    ].join("\n\n"),
  },
  servers: [{ url: "https://deflator.queria.io" }],
  paths: {
    "/v1/convert": {
      get: {
        summary: "金額を別の期の価格に換算する",
        description:
          "from の期の金額 amount を、to の期の価格に換算する。to を省くと from と同じ種類 (暦年・年度・四半期・月) の最新の期にする。暦年と月のように種類の違う期どうしも換算する。地域の消費者物価指数は地域ごとに 2020年=100 なので、地域どうしの物価の水準は比較できない",
        parameters: [
          query(
            "amount",
            { type: "number", minimum: -1e15, maximum: 1e15 },
            "金額。カンマ区切りも受ける",
            true,
          ),
          query("from", { type: "string" }, `換算元の${PERIOD}`, true),
          query("to", { type: "string" }, `換算先の${PERIOD}`),
          seriesParam,
          areaParam,
        ],
        responses: {
          200: json(
            {
              type: "object",
              required: ["amount", "result", "ratio", "from", "to", "series", "area", "source"],
              properties: {
                amount: num("渡した金額"),
                result: num("換算した金額 (丸めない)"),
                ratio: num("to の指数 ÷ from の指数"),
                from: ref("Point"),
                to: ref("Point"),
                series: ref("Series"),
                area: ref("Area"),
                source: ref("Source"),
              },
            },
            "換算の結果",
          ),
          404: error(
            "系列・地域・期の指数が無い (code: not_found)。期が無いときは最新の期を message に書く",
          ),
          ...ERRORS,
        },
      },
    },
    "/v1/series": {
      get: {
        summary: "系列と地域の一覧",
        parameters: [
          query("series", { type: "string" }, "系列で絞る"),
          query("area", { type: "string" }, "地域で絞る"),
        ],
        responses: {
          200: json(
            {
              type: "object",
              required: ["series", "source"],
              properties: {
                series: {
                  type: "array",
                  items: {
                    allOf: [
                      ref("Series"),
                      {
                        type: "object",
                        required: ["areas"],
                        properties: {
                          areas: {
                            type: "array",
                            items: {
                              allOf: [
                                ref("Area"),
                                {
                                  type: "object",
                                  required: ["periods"],
                                  properties: {
                                    periods: {
                                      type: "object",
                                      description:
                                        "期の種類 (year・fiscal_year・quarter・month) ごとの最初と最後の期",
                                      additionalProperties: {
                                        type: "object",
                                        properties: { first: str(), last: str() },
                                      },
                                    },
                                  },
                                },
                              ],
                            },
                          },
                        },
                      },
                    ],
                  },
                },
                source: ref("Source"),
              },
            },
            "系列の一覧",
          ),
          ...ERRORS,
        },
      },
    },
    "/v1/index": {
      get: {
        summary: "1 系列・1 地域の指数を期の順に返す",
        parameters: [
          seriesParam,
          areaParam,
          query(
            "frequency",
            { type: "string", enum: ["year", "fiscal_year", "quarter", "month"], default: "year" },
            "期の種類",
          ),
        ],
        responses: {
          200: json(
            {
              type: "object",
              required: ["series", "area", "frequency", "values", "source"],
              properties: {
                series: ref("Series"),
                area: ref("Area"),
                frequency: str(),
                values: { type: "array", items: ref("Point") },
                source: ref("Source"),
              },
            },
            "指数",
          ),
          404: error("系列か地域が無い (code: not_found)"),
          ...ERRORS,
        },
      },
    },
  },
  components: {
    schemas,
    securitySchemes: {
      ApiKeyQuery: { type: "apiKey", in: "query", name: "key" },
      ApiKeyBearer: { type: "http", scheme: "bearer" },
    },
  },
  security: [{ ApiKeyQuery: [] }, { ApiKeyBearer: [] }, {}],
};

export const DOCS_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Queria Deflator API</title>
</head>
<body>
<script id="api-reference" data-url="/openapi.json"></script>
<script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.74.0"></script>
</body>
</html>`;
