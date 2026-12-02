// 物価換算 API。物価指数の比で、ある期の金額を別の期の価格に換算する。表は models/deflator/mart/ の dbt のモデル
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { cors } from "hono/cors";

import { sourceOf } from "./attribution";
import { convert, kindOf } from "./convert";
import { type DataEnv, openData, type SeriesRow } from "./data";
import { checkKey, type KeyService } from "./keys";
import { DOCS_HTML, openapi } from "./openapi";
import { FREQUENCIES, parsePeriod, type Period } from "./period";

export type Env = DataEnv & {
  /** API キーの照合と回数の上限 (src/keys.ts)。テストでは無い */
  KEYS?: KeyService;
};

type AppEnv = { Bindings: Env };

/** エラーの code。一度出したら意味を変えない */
export type ErrorCode =
  | "invalid_request"
  | "invalid_key"
  | "key_suspended"
  | "origin_not_allowed"
  | "not_found"
  | "rate_limited"
  | "internal";

const ERROR_STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  invalid_request: 400,
  invalid_key: 401,
  key_suspended: 403,
  origin_not_allowed: 403,
  not_found: 404,
  rate_limited: 429,
  internal: 500,
};

const fail = (c: Context, code: ErrorCode, message: string) =>
  c.json({ error: { code, message } }, ERROR_STATUS[code]);

/** 金額の絶対値の上限。倍精度で 1 円の桁まで表せる範囲 */
const MAX_AMOUNT = 1e15;
/** 金額の書き方。符号・小数・指数表記の 10 進数 */
const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
const DEFAULT_SERIES = "cpi";
/** 全国 */
const DEFAULT_AREA = "00000";

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  console.error(err);
  return fail(c, "internal", "サーバーで問題が起きました");
});

app.notFound((c) => fail(c, "not_found", "パスが見つかりません"));

// ブラウザの DuckDB (read_json) とスプレッドシートからも呼ぶ
app.use("*", cors({ origin: "*", allowMethods: ["GET"] }));

// API キーと Origin を照合し、回数の上限を数える (src/keys.ts)。表を読む前に断る
app.use("/v1/*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const checked = await checkKey(c.env.KEYS, "deflator", c.req.raw);
  if (!checked.ok) {
    c.header("Cache-Control", "no-store");
    return fail(c, checked.code, checked.message);
  }
  return next();
});

const data = (c: Context<AppEnv>) => openData(c.env, (p) => c.executionCtx.waitUntil(p));

/** 系列と地域の一覧の行のうち、series と area のもの。無ければ文言 */
const metaOf = (rows: SeriesRow[], series: string, area: string): SeriesRow | string => {
  if (!rows.some((r) => r.series === series)) {
    return `系列 ${series} がありません。/v1/series で一覧を返します`;
  }
  return (
    rows.find((r) => r.series === series && r.area === area) ??
    `系列 ${series} に地域 ${area} がありません。/v1/series?series=${series} で地域の一覧を返します`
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
  return (
    parsePeriod(value) ?? `${name} は 2020・FY2020・2020Q1・2020-01 のいずれかの形で渡してください`
  );
};

// amount を from の期の価格から to の期の価格に換算する。to を省くと from と同じ種類の最新の期
app.get("/v1/convert", async (c) => {
  const text = c.req.query("amount")?.normalize("NFKC").replaceAll(",", "").trim() ?? "";
  // 10 進の数だけを受ける (Number は 0x10・0b11 などの 16 進・2 進も読む)
  const amount = DECIMAL.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
    return fail(c, "invalid_request", "amount に金額 (数値) を渡してください");
  }
  const from = periodOf("from", c.req.query("from"));
  if (from === undefined) return fail(c, "invalid_request", "from は必須です");
  if (typeof from === "string") return fail(c, "invalid_request", from);
  const to = periodOf("to", c.req.query("to"));
  if (typeof to === "string") return fail(c, "invalid_request", to);
  const series = c.req.query("series") || DEFAULT_SERIES;
  const area = c.req.query("area") || DEFAULT_AREA;
  const d = await data(c);
  const meta = metaOf(await d.series(), series, area);
  if (typeof meta === "string") return fail(c, "not_found", meta);
  const values = (await d.values(series)).get(area) ?? new Map<string, number>();
  const answer = convert(values, amount, from, to);
  if ("code" in answer) return fail(c, answer.code, answer.message);
  return c.json({
    ...answer,
    series: seriesOf(meta),
    area: areaOf(meta),
    source: sourceOf(d.version, [meta.source]),
  });
});

// 系列と地域の一覧と、期の種類ごとの最初と最後の期。series・area で絞る
app.get("/v1/series", async (c) => {
  const series = c.req.query("series");
  const area = c.req.query("area");
  const d = await data(c);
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
  const series = c.req.query("series") || DEFAULT_SERIES;
  const area = c.req.query("area") || DEFAULT_AREA;
  const frequency = FREQUENCIES.find((f) => f === (c.req.query("frequency") || "year"));
  if (!frequency) {
    return fail(c, "invalid_request", `frequency は ${FREQUENCIES.join("・")} のいずれかです`);
  }
  const d = await data(c);
  const meta = metaOf(await d.series(), series, area);
  if (typeof meta === "string") return fail(c, "not_found", meta);
  const values = (await d.values(series)).get(area) ?? new Map<string, number>();
  return c.json({
    series: seriesOf(meta),
    area: areaOf(meta),
    frequency,
    values: [...values]
      .filter(([period]) => kindOf(period) === frequency)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, value]) => ({ period, value })),
    source: sourceOf(d.version, [meta.source]),
  });
});

app.get("/openapi.json", (c) => c.json(openapi, 200, { "Cache-Control": "public, max-age=3600" }));
app.get("/docs", (c) => c.html(DOCS_HTML, 200, { "Cache-Control": "public, max-age=3600" }));
app.get("/", (c) => c.redirect("/docs", 302));

export { app };

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;
