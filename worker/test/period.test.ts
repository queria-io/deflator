import { describe, expect, it } from "vitest";

import { parsePeriod } from "../src/period";

describe("parsePeriod", () => {
  it.each([
    ["2020", "year", "2020"],
    ["2020年", "year", "2020"],
    ["２０２０", "year", "2020"],
    ["FY2020", "fiscal_year", "FY2020"],
    ["fy2020", "fiscal_year", "FY2020"],
    ["2020年度", "fiscal_year", "FY2020"],
    ["2020Q1", "quarter", "2020Q1"],
    ["2020-Q4", "quarter", "2020Q4"],
    ["2020年第3四半期", "quarter", "2020Q3"],
    ["2020-01", "month", "2020-01"],
    ["2020/1", "month", "2020-01"],
    ["202012", "month", "2020-12"],
    ["2020年 1月", "month", "2020-01"],
  ])("%s は %s の %s", (input, frequency, period) => {
    expect(parsePeriod(input)).toEqual({ frequency, period });
  });

  it.each(["", "20", "2020-13", "2020-00", "2020Q5", "令和2年", "2020-01-01"])(
    "%s は読めない",
    (input) => {
      expect(parsePeriod(input)).toBeNull();
    },
  );
});
