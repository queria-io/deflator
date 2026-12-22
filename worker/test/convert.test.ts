import { describe, expect, it } from "vitest";

import { convert, kindOf, latestOf } from "../src/convert";

const values = new Map([
  ["1970", 30.9],
  ["2020", 100],
  ["2025", 111.9],
  ["FY2025", 112.3],
  ["2026-08", 114],
  ["2026-09", 114.5],
]);

describe("convert", () => {
  it("金額に換算先と換算元の指数の比を掛ける", () => {
    const answer = convert(
      values,
      10_000,
      { frequency: "year", period: "1970" },
      {
        frequency: "year",
        period: "2020",
      },
    );
    expect(answer).toMatchObject({
      amount: 10_000,
      from: { period: "1970", value: 30.9 },
      to: { period: "2020", value: 100 },
    });
    expect("result" in answer && answer.result).toBeCloseTo(32_362.46, 2);
  });

  it("to が無ければ from と同じ種類の最新の期にする", () => {
    expect(convert(values, 100, { frequency: "year", period: "2020" })).toMatchObject({
      to: { period: "2025" },
      result: 111.9,
    });
  });

  it("種類の違う期どうしも換算する", () => {
    expect(
      convert(
        values,
        100,
        { frequency: "year", period: "2020" },
        {
          frequency: "month",
          period: "2026-09",
        },
      ),
    ).toMatchObject({ result: 114.5 });
  });

  it("期が無ければ最新の期を添えて not_found", () => {
    expect(convert(values, 100, { frequency: "month", period: "2026-10" })).toEqual({
      code: "not_found",
      message: "No index for 2026-10 (the latest in the series is 2026-09)",
    });
    expect(convert(values, 100, { frequency: "year", period: "1960" })).toEqual({
      code: "not_found",
      message: "No index for 1960 (the series starts at 1970)",
    });
    expect(convert(values, 100, { frequency: "quarter", period: "2025Q1" })).toMatchObject({
      code: "not_found",
    });
  });
});

describe("kindOf と latestOf", () => {
  it("期の文字列から種類を決め、同じ種類で最も新しい期を返す", () => {
    expect(["2020", "FY2020", "2020Q1", "2020-01"].map(kindOf)).toEqual([
      "year",
      "fiscal_year",
      "quarter",
      "month",
    ]);
    expect(latestOf(values, { frequency: "month", period: "2020-01" })).toEqual({
      period: "2026-09",
      value: 114.5,
    });
    expect(latestOf(values, { frequency: "quarter", period: "2020Q1" })).toBeNull();
  });
});
