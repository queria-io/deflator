// 物価指数の表を読む。表は小さい (約 13 万行で 1 MB 未満) ので、系列ごとに 1 回読んで isolate の中で覚える。
// 表のバージョンが変われば読み直す
import {
  type HttpOptions,
  httpStore,
  openParquet,
  r2Store,
  readRows,
  readWhere,
  type Store,
} from "@queria-io/fdl-js";

import type { Values } from "./convert";
import type { Frequency } from "./period";
import { type FileRef, type Index, loadIndex, type StoreAt, type Table } from "./source";

export type DataEnv = {
  /**
   * 表の置き場の URL。本番は data.queria.io をサービスバインディング (GATEWAY、entrypoint は Internal) で読む。
   * 同じゾーンの Worker からは data.queria.io を fetch で読めない。セルフホストと手元は GATEWAY を置かず、公開の URL として読む
   */
  DATA_URL?: string;
  GATEWAY?: Fetcher;
  /** Queria の API トークン (任意、secret)。公開の URL から読むとき (セルフホスト) に名乗り、data.queria.io の上限をトークンごとにする */
  QUERIA_TOKEN?: string;
  /** テストの表の置き場。DATA_URL が無いときに読む */
  DATA?: R2Bucket;
  /** 表の置き場 (DATA_URL か DATA の下)。FDL のリポジトリ (「…/」) か目録 (「….json」)。src/source.ts */
  DATA_SOURCE: string;
};

/** models/deflator/mart/series.sql の 1 行。系列・地域・期の種類ごとの範囲 */
export type SeriesRow = {
  series: string;
  series_name: string;
  area: string;
  area_name: string;
  frequency: Frequency;
  first_period: string;
  last_period: string;
  periods: number;
  base: string;
  source: string;
  source_url: string;
};

export type Data = {
  /** 読んだ表のバージョン (データセットのバージョンの ID) */
  version: string;
  series: () => Promise<SeriesRow[]>;
  /** 系列の地域ごとの指数。キーは地域コード */
  values: (series: string) => Promise<ReadonlyMap<string, Values>>;
};

const storeAt = (env: DataEnv): StoreAt => {
  const { DATA_URL: base, DATA: bucket, GATEWAY: gateway, QUERIA_TOKEN: token } = env;
  if (base) {
    // サービスバインディングで読むときは名乗らない (Internal はトークンを見ない)
    const options: HttpOptions = gateway
      ? { fetch: (input, init) => gateway.fetch(input, init) }
      : { headers: token ? { Authorization: `Bearer ${token}` } : {} };
    return (prefix) => httpStore(base + prefix, options);
  }
  if (bucket) return (prefix) => r2Store(bucket, prefix);
  throw new Error("DATA_URL is not set");
};

const open = async (store: Store, ref: FileRef) =>
  openParquet(store, { ...ref, rows: 0, bytes: ref.bytes ?? (await store.size(ref.key)) ?? 0 });

const readTable = async <T>(
  index: Index,
  table: Table,
  read: (file: Awaited<ReturnType<typeof open>>) => Promise<T[]>,
): Promise<T[]> =>
  (
    await Promise.all(index.tables[table].map(async (f) => read(await open(index.store, f))))
  ).flat();

type IndexRow = { area: string; period: string; value: number };

const byArea = (rows: IndexRow[]): ReadonlyMap<string, Values> =>
  rows.reduce((areas, { area, period, value }) => {
    const values = areas.get(area) ?? new Map<string, number>();
    values.set(period, value);
    return areas.set(area, values);
  }, new Map<string, Map<string, number>>());

/** バージョンごとに読んだもの。古いバージョンは捨てる */
let kept: {
  version: string;
  series?: Promise<SeriesRow[]>;
  values: Map<string, Promise<ReadonlyMap<string, Values>>>;
} | null = null;

/** 失敗した読みは覚えない (次の問い合わせで読み直す) */
const remember = <T>(p: Promise<T>, forget: () => void): Promise<T> => {
  p.catch(forget);
  return p;
};

export const openData = async (
  env: DataEnv,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<Data> => {
  const index = await loadIndex(storeAt(env), env.DATA_SOURCE, waitUntil);
  if (kept?.version !== index.version) kept = { version: index.version, values: new Map() };
  const cache = kept;
  return {
    version: index.version,
    series: () =>
      (cache.series ??= remember(
        readTable<SeriesRow>(index, "deflator.series", (f) => readRows<SeriesRow>(f)).then((rows) =>
          rows.map((r) => ({ ...r, periods: Number(r.periods) })),
        ),
        () => (cache.series = undefined),
      )),
    values: (series) => {
      const found = cache.values.get(series);
      if (found) return found;
      const read = remember(
        readTable(index, "deflator.price_index", (f) =>
          readWhere<IndexRow>(f, "series", series, ["area", "period", "value"]),
        ).then(byArea),
        () => cache.values.delete(series),
      );
      cache.values.set(series, read);
      return read;
    },
  };
};
