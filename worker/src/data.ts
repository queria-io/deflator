// 物価指数の索引を読む。索引は sdb build がデータセットから作り (sdb.config.ts)、Worker と一緒に静的アセットとしてデプロイする。
// 1 系列・1 地域の指数と、系列の一覧は、一度読んだら isolate の中で覚えておく
import { createClient, loadManifest } from "static-db-builder/client";

import type { Values } from "./convert";
import type { Frequency } from "./period";
import { type Rows, search } from "./sdb.generated";

export type DataEnv = {
  /** 物価指数の索引 (pnpm build が public/data/ に作る静的アセット) */
  ASSETS: Fetcher;
};

/** models/deflator/mart/series.sql の 1 行。系列・地域・期の種類ごとの範囲 */
export type SeriesRow = Omit<Rows["series"], "frequency"> & { frequency: Frequency };

export type Data = {
  /** 索引を作ったデータセットのバージョンの ID */
  version: string;
  series: () => Promise<SeriesRow[]>;
  /** 1 系列・1 地域の指数。無い系列と地域は空 */
  values: (series: string, area: string) => Promise<Values>;
};

/**
 * 読み終えたもの。索引は Worker のデプロイごとに変わるので、isolate の中では古くならない。読んでいる途中の Promise は
 * 覚えない。Workers では、あるリクエストが作った Promise を別のリクエストで待つと、作ったリクエストが先に終わったとき
 * (呼び手の取り消しなど) に決着せず失敗し続けるため
 */
const kept: { series?: SeriesRow[]; values: Map<string, Values> } = { values: new Map() };
const memory = new Map<string, unknown>();

export const openData = async (env: DataEnv): Promise<Data> => {
  const options = {
    from: "https://assets.local/",
    fetch: (url: string) => env.ASSETS.fetch(url),
    memory,
    maxAge: Infinity,
  };
  const manifest = await loadManifest(search, options);
  const db = await createClient(search, { ...options, manifest });
  return {
    version: manifest.sourceVersion,
    series: async () => (kept.series ??= (await db.series.all()) as SeriesRow[]),
    values: async (series, area) => {
      const key = `${series}/${area}`;
      const found = kept.values.get(key);
      if (found) return found;
      const rows = await db.price_index.byKey(key);
      const read = new Map(rows.map((r) => [r.period, r.value]));
      // 無い系列と地域は覚えない (問い合わせの文字列でメモリーが増え続けないように)
      if (read.size > 0) kept.values.set(key, read);
      return read;
    },
  };
};
