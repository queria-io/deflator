// 金額の換算。指数の比を掛けるだけ: 換算後の金額 = 金額 × 換算先の期の指数 ÷ 換算元の期の指数
import type { Period } from "./period";

/** 1 系列・1 地域の指数。キーは期 (2020・FY2020・2020Q1・2020-01) */
export type Values = ReadonlyMap<string, number>;

export type Point = { period: string; value: number };

export type Converted = { amount: number; result: number; ratio: number; from: Point; to: Point };

export type ConvertError = { code: "not_found"; message: string };

/** 同じ期の種類で最も新しい期。期の文字列は同じ種類どうしなら辞書順が時間の順 */
export const latestOf = (values: Values, like: Period): Point | null =>
  [...values]
    .filter(([period]) => kindOf(period) === like.frequency)
    .reduce<Point | null>(
      (last, [period, value]) => (last && last.period > period ? last : { period, value }),
      null,
    );

/** 表の期の種類 */
export const kindOf = (period: string): Period["frequency"] =>
  period.startsWith("FY")
    ? "fiscal_year"
    : period.includes("Q")
      ? "quarter"
      : period.includes("-")
        ? "month"
        : "year";

/** 同じ期の種類で最も古い期 */
const firstOf = (values: Values, like: Period): string | null =>
  [...values.keys()]
    .filter((period) => kindOf(period) === like.frequency)
    .reduce<string | null>((first, period) => (first && first < period ? first : period), null);

const pointOf = (values: Values, p: Period): Point | ConvertError => {
  const value = values.get(p.period);
  if (value !== undefined) return { period: p.period, value };
  const last = latestOf(values, p);
  const first = firstOf(values, p);
  return {
    code: "not_found",
    message: !last
      ? `This series has no periods of the same kind as ${p.period}`
      : first && p.period < first
        ? `No index for ${p.period} (the series starts at ${first})`
        : p.period > last.period
          ? `No index for ${p.period} (the latest in the series is ${last.period})`
          : `No index for ${p.period} (the series runs from ${first} to ${last.period} without it)`,
  };
};

/**
 * amount を from の期の価格から to の期の価格に換算する。to が無ければ from と同じ種類の最新の期。
 * 暦年と月のように種類の違う期どうしも換算する (指数の基準は系列の中で同じ)
 */
export const convert = (
  values: Values,
  amount: number,
  from: Period,
  to?: Period,
): Converted | ConvertError => {
  const a = pointOf(values, from);
  if ("code" in a) return a;
  const b = to ? pointOf(values, to) : (latestOf(values, from) ?? a);
  if ("code" in b) return b;
  const ratio = b.value / a.value;
  return { amount, result: amount * ratio, ratio, from: a, to: b };
};
