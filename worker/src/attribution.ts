// 応答の出典 (source)。e-Stat の API の利用規約と政府標準利用規約は、出典の表示と、加工したときはその旨の記載を求めるので、
// 結果を公開するときは attribution を一緒に表示してもらう

/** 表のデータセット (所有者/名前) */
export const DATASET = "queria/deflator";

const E_STAT =
  "このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。";

/** 系列の出典 (series.sql の source) ごとの表示 */
const ATTRIBUTION: Record<string, string[]> = {
  "総務省 消費者物価指数": [
    "出典：総務省「消費者物価指数」（https://www.stat.go.jp/data/cpi/）を Queria が加工して作成",
    E_STAT,
  ],
  "内閣府 国民経済計算": [
    "出典：内閣府「国民経済計算」（https://www.esri.cao.go.jp/jp/sna/menu.html）を Queria が加工して作成",
  ],
};

export type Source = { dataset: string; version: string; attribution: string };

export const sourceOf = (version: string, sources: string[]): Source => ({
  dataset: DATASET,
  version,
  attribution: [...new Set(sources.flatMap((s) => ATTRIBUTION[s] ?? [`出典：${s}`]))].join(" / "),
});
