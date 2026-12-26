// 物価換算 API。物価指数の比で、ある期の金額を別の期の価格に換算する。表は models/deflator/mart/ の dbt のモデル
import { type ApiBindings, apiApp, fail, reject } from "./api/app";
import { rejectUnknown } from "./api/parameters";
import type { Context } from "hono";

import { sourceOf } from "./attribution";
import { convert, kindOf } from "./convert";
import { type DataEnv, openData, type SeriesRow } from "./data";
import { DOCS_HTML, openapi } from "./openapi";
import { FREQUENCIES, parsePeriod, type Period } from "./period";

export type Env = DataEnv & ApiBindings;

type AppEnv = { Bindings: Env };

/** 金額の絶対値の上限。倍精度で 1 円の桁まで表せる範囲 */
const MAX_AMOUNT = 1e15;
/** 金額の書き方。符号・小数・指数表記の 10 進数 */
const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
const DEFAULT_SERIES = "cpi";
/** 全国 */
const DEFAULT_AREA = "00000";

// エラーの形・CORS・API キーの照合 (/v1/*) は src/api/app.ts。
// ブラウザの DuckDB (read_json) とスプレッドシートからも呼ぶ
const app = apiApp<AppEnv>("deflator");

/** 系列の一覧と、1 系列・1 地域の指数を同時に読む */
const read = async (c: Context<AppEnv>, series: string, area: string) => {
  const d = await openData(c.env);
  const [rows, values] = await Promise.all([d.series(), d.values(series, area)]);
  return { version: d.version, rows, values };
};

/** 系列と地域の一覧の行のうち、series と area のもの。無ければ文言 */
const metaOf = (rows: SeriesRow[], series: string, area: string): SeriesRow | string => {
  if (!rows.some((r) => r.series === series)) {
    return `No series ${series}. /v1/series lists them`;
  }
  return (
    rows.find((r) => r.series === series && r.area === area) ??
    `Series ${series} has no area ${area}. /v1/series?series=${series} lists its areas`
  );
};

const seriesOf = (r: SeriesRow) => ({
  id: r.series,
  name: r.series_name,
  base: r.base,
  source_url: r.source_url,
});
const areaOf = (r: SeriesRow) => ({ code: r.area, name: r.area_name });

/** 期の問い合わせを読む。誤りは文言 */
const periodOf = (name: string, value: string | undefined): Period | undefined | string => {
  if (value === undefined || value.trim() === "") return undefined;
  return parsePeriod(value) ?? `Write ${name} as 2020, FY2020, 2020Q1 or 2020-01`;
};

// amount を from の期の価格から to の期の価格に換算する。to を省くと from と同じ種類の最新の期
app.get("/v1/convert", async (c) => {
  rejectUnknown(new URL(c.req.url).searchParams, ["amount", "from", "to", "series", "area"]);
  const text = c.req.query("amount")?.normalize("NFKC").replaceAll(",", "").trim() ?? "";
  // 10 進の数だけを受ける (Number は 0x10・0b11 などの 16 進・2 進も読む)
  const amount = DECIMAL.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
    return fail("invalid_request", "amount must be a number from -1e15 to 1e15");
  }
  const from = periodOf("from", c.req.query("from"));
  if (from === undefined) return fail("invalid_request", "from is required");
  if (typeof from === "string") return fail("invalid_request", from);
  const to = periodOf("to", c.req.query("to"));
  if (typeof to === "string") return fail("invalid_request", to);
  const series = c.req.query("series") || DEFAULT_SERIES;
  const area = c.req.query("area") || DEFAULT_AREA;
  const { version, rows, values } = await read(c, series, area);
  const meta = metaOf(rows, series, area);
  if (typeof meta === "string") return fail("not_found", meta);
  const answer = convert(values, amount, from, to);
  if ("code" in answer) return fail(answer.code, answer.message);
  return c.json({
    ...answer,
    series: seriesOf(meta),
    area: areaOf(meta),
    source: sourceOf(version, [meta.source]),
  });
});

// 系列と地域の一覧と、期の種類ごとの最初と最後の期。series・area で絞る
app.get("/v1/series", async (c) => {
  rejectUnknown(new URL(c.req.url).searchParams, ["series", "area"]);
  const series = c.req.query("series");
  const area = c.req.query("area");
  const d = await openData(c.env);
  const rows = (await d.series()).filter(
    (r) => (!series || r.series === series) && (!area || r.area === area),
  );
  const groups = Map.groupBy(rows, (r) => r.series);
  return c.json({
    series: [...groups.values()].map((ofSeries) => ({
      ...seriesOf(ofSeries[0]),
      areas: [...Map.groupBy(ofSeries, (r) => r.area).values()].map((ofArea) => ({
        ...areaOf(ofArea[0]),
        periods: Object.fromEntries(
          ofArea.map((r) => [r.frequency, { first: r.first_period, last: r.last_period }]),
        ),
      })),
    })),
    source: sourceOf(d.version, [...new Set(rows.map((r) => r.source))]),
  });
});

// 1 系列・1 地域の指数を期の順に返す。手元で何件も換算するときや、グラフに使う
app.get("/v1/index", async (c) => {
  rejectUnknown(new URL(c.req.url).searchParams, ["series", "area", "frequency"]);
  const series = c.req.query("series") || DEFAULT_SERIES;
  const area = c.req.query("area") || DEFAULT_AREA;
  const frequency = FREQUENCIES.find((f) => f === (c.req.query("frequency") || "year"));
  if (!frequency) {
    return fail("invalid_request", `frequency is one of ${FREQUENCIES.join(", ")}`);
  }
  const { version, rows, values } = await read(c, series, area);
  const meta = metaOf(rows, series, area);
  if (typeof meta === "string") return fail("not_found", meta);
  return c.json({
    series: seriesOf(meta),
    area: areaOf(meta),
    frequency,
    values: [...values]
      .filter(([period]) => kindOf(period) === frequency)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, value]) => ({ period, value })),
    source: sourceOf(version, [meta.source]),
  });
});

// 経路はあるが、メソッドが違う
for (const path of ["/v1/convert", "/v1/series", "/v1/index"]) {
  app.all(path, () => reject("method_not_allowed", "Use GET", { Allow: "GET" }));
}

app.get("/openapi.json", (c) => c.json(openapi, 200, { "Cache-Control": "public, max-age=3600" }));
app.get("/docs", (c) => c.html(DOCS_HTML, 200, { "Cache-Control": "public, max-age=3600" }));
app.get("/", (c) => c.redirect("/docs", 302));

export { app };

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;
