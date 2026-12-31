import { fdlSource } from "@queria-io/fdl-files/sdb";
import { describeSource, type SourcePlugin } from "static-db-builder/build";
import { all, exact } from "static-db-builder/engine/parquet";
import { workersAssets } from "static-db-builder/host/workers-assets";
import { views } from "static-db-builder/source/views";

const fdl = fdlSource(describeSource);

/** price_index を「系列/地域」のキーで引けるようにする。src/data.ts が同じ形のキーを作る */
export const withKeys = (source: SourcePlugin) =>
  views(source, {
    price_index: "select series || '/' || area as key, period, value from price_index",
  });

export default {
  source: withKeys(fdl("https://data.queria.io/datasets/queria/deflator/", { schema: "deflator" })),
  indexes: {
    price_index: { byKey: exact("key", { order: ["period"] }) },
    series: { all: all({ order: ["series", "area", "frequency"] }) },
  },
  host: workersAssets({ directory: "./public/data" }),
};
