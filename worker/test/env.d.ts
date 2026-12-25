// cloudflare:test の型に、この Worker のバインディングを与える
declare namespace Cloudflare {
  interface Env {
    ASSETS: Fetcher;
  }
}
