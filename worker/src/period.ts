// 期の書き方。表 (models/deflator/mart/price_index.sql) の period と同じ形にそろえる
//   year: 2020、fiscal_year: FY2020 (4 月から翌年 3 月)、quarter: 2020Q1 (1-3 月期)、month: 2020-01

export type Frequency = "year" | "fiscal_year" | "quarter" | "month";
export type Period = { frequency: Frequency; period: string };

export const FREQUENCIES: readonly Frequency[] = ["year", "fiscal_year", "quarter", "month"];

const pad = (n: string) => n.padStart(2, "0");

/** 書き方と、表の期への変換。上から順に試す */
const RULES: [RegExp, (m: RegExpExecArray) => Period | null][] = [
  [/^(\d{4})年?$/, (m) => ({ frequency: "year", period: m[1] })],
  [
    /^FY(\d{4})$|^(\d{4})(?:FY|年度)$/i,
    (m) => ({ frequency: "fiscal_year", period: `FY${m[1] ?? m[2]}` }),
  ],
  [
    /^(\d{4})[-/]?Q([1-4])$|^(\d{4})年?第?([1-4])四半期$/i,
    (m) => ({ frequency: "quarter", period: `${m[1] ?? m[3]}Q${m[2] ?? m[4]}` }),
  ],
  [
    /^(\d{4})(?:[-/.年](\d{1,2})月?|(\d{2}))$/,
    (m) => {
      const month = Number(m[2] ?? m[3]);
      return month >= 1 && month <= 12
        ? { frequency: "month", period: `${m[1]}-${pad(String(month))}` }
        : null;
    },
  ],
];

/**
 * 期の文字列を読む。2020・2020年 (暦年)、FY2020・2020年度 (年度)、2020Q1・2020-Q1・2020年第1四半期 (四半期)、
 * 2020-01・2020/1・202001・2020年1月 (月) を受ける。全角の数字も受ける。読めなければ null
 */
export const parsePeriod = (input: string): Period | null => {
  const text = input.normalize("NFKC").replace(/\s+/g, "");
  for (const [re, toPeriod] of RULES) {
    const m = re.exec(text);
    if (m) return toPeriod(m);
  }
  return null;
};
