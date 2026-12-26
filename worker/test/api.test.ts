import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { app } from "../src/index";
import { openapi } from "../src/openapi";

const get = async (url: string) => {
  const res = await app.request(url, {}, env);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe("/v1/convert", () => {
  it("1970 年の 1 万円を 2025 年の価格に換算する (既定は全国の消費者物価指数 総合)", async () => {
    const { status, body } = await get("/v1/convert?amount=10000&from=1970年&to=2025");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      amount: 10000,
      from: { period: "1970", value: 30.9 },
      to: { period: "2025", value: 111.9 },
      series: { id: "cpi", name: "消費者物価指数 総合", base: "2020年=100" },
      area: { code: "00000", name: "全国" },
      source: { dataset: "queria/deflator", version: "local" },
    });
    expect(body.result).toBeCloseTo((10000 * 111.9) / 30.9, 6);
  });

  it("系列と地域を選ぶ。出典は系列の統計のもの", async () => {
    const tokyo = await get("/v1/convert?amount=1,000&from=2020&area=13100");
    expect(tokyo.body).toMatchObject({ result: 1100, area: { name: "東京都区部" } });
    const gdp = await get("/v1/convert?amount=100&from=1994&to=2025Q3&series=gdp_deflator");
    expect(gdp.body).toMatchObject({ to: { period: "2025Q3" } });
    expect((gdp.body.source as { attribution: string }).attribution).toContain("国民経済計算");
  });

  it("金額は絶対値 1000 兆まで受け、超えたら範囲を示して断る", async () => {
    expect((await get("/v1/convert?amount=-1e15&from=2020")).status).toBe(200);
    expect(await get("/v1/convert?amount=1000000000000001&from=2020")).toEqual({
      status: 400,
      body: {
        error: {
          code: "invalid_request",
          message: "amount must be a number from -1e15 to 1e15",
        },
      },
    });
  });

  it("入力の誤りは invalid_request、無い系列・地域・期は not_found", async () => {
    expect((await get("/v1/convert?from=2020")).status).toBe(400);
    expect((await get("/v1/convert?amount=abc&from=2020")).status).toBe(400);
    expect((await get("/v1/convert?amount=0x10&from=2020")).status).toBe(400);
    expect((await get("/v1/convert?amount=1")).status).toBe(400);
    expect((await get("/v1/convert?amount=1&from=令和2年")).status).toBe(400);
    expect((await get("/v1/convert?amount=1&from=2020&series=wage")).status).toBe(404);
    expect((await get("/v1/convert?amount=1&from=2020&area=01100")).status).toBe(404);
    const missing = await get("/v1/convert?amount=1&from=2026-10");
    expect(missing).toEqual({
      status: 404,
      body: {
        error: {
          code: "not_found",
          message: "No index for 2026-10 (the latest in the series is 2026-09)",
        },
      },
    });
  });
});

describe("/v1/series と /v1/index", () => {
  it("系列ごとに地域と期の範囲を返す", async () => {
    const { body } = await get("/v1/series?series=cpi");
    expect(body.series).toEqual([
      {
        id: "cpi",
        name: "消費者物価指数 総合",
        base: "2020年=100",
        source_url: "https://www.stat.go.jp/data/cpi/",
        areas: [
          {
            code: "00000",
            name: "全国",
            periods: {
              fiscal_year: { first: "FY2025", last: "FY2025" },
              month: { first: "2020-01", last: "2026-09" },
              year: { first: "1970", last: "2025" },
            },
          },
          { code: "13100", name: "東京都区部", periods: { year: { first: "2020", last: "2025" } } },
        ],
      },
    ]);
  });

  it("1 系列・1 地域の指数を期の順に返す", async () => {
    const { body } = await get("/v1/index?frequency=month");
    expect(body.values).toEqual([
      { period: "2020-01", value: 100.5 },
      { period: "2026-08", value: 114 },
      { period: "2026-09", value: 114.5 },
    ]);
    expect((await get("/v1/index?frequency=week")).status).toBe(400);
  });
});

describe("API の共通の決めごと", () => {
  it.each([
    ["/v1/convert?amount=100&from=2020&too=2025", "too"],
    ["/v1/series?frequency=month", "frequency"],
    ["/v1/index?frequncy=month", "frequncy"],
  ])("未定義のパラメータがあると 400 を返す (%s)", async (url, name) => {
    expect(await get(url)).toEqual({
      status: 400,
      body: { error: { code: "invalid_request", message: `Unknown parameter: ${name}` } },
    });
  });

  it("ブラウザ用の key を受け付ける", async () => {
    expect((await get("/v1/series?key=qa_test&series=cpi")).status).toBe(200);
  });

  it("エラーは code と message を返し、無いパスも JSON の not_found にする", async () => {
    expect(await get("/v1/unknown")).toMatchObject({
      status: 404,
      body: { error: { code: "not_found" } },
    });
  });

  it.each(["/v1/convert", "/v1/series", "/v1/index"])(
    "メソッドが違えば 405 と Allow を返す (%s)",
    async (path) => {
      const res = await app.request(path, { method: "POST" }, env);
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("GET");
      expect(await res.json()).toEqual({
        error: { code: "method_not_allowed", message: "Use GET" },
      });
    },
  );

  it("仕様書のパスは app の経路とそろっている", async () => {
    const { body } = await get("/openapi.json");
    const spec = body as typeof openapi;
    const routes = app.routes
      .filter((r) => r.path.startsWith("/v1/") && r.method !== "ALL")
      .map((r) => `${r.method.toLowerCase()} ${r.path}`);
    const documented = Object.entries(spec.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m} ${path}`),
    );
    expect(new Set(documented)).toEqual(new Set(routes));
  });
});
