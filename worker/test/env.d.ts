// cloudflare:test の型に、この Worker のバインディングを与える
declare namespace Cloudflare {
  interface Env {
    DATA: R2Bucket;
    DATA_SOURCE: string;
  }
}

declare module "virtual:table-fixture" {
  /** test/fixture/ の Parquet と目録。キーは test/fixture/ からの相対パス */
  const files: Record<string, ArrayBuffer>;
  export default files;
}
