/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" for the static build (GitHub Pages): no server, the browser reads public sources. */
  readonly VITE_STATIC?: string;
  /** Base URL of the Swift Gifts proxy (proxy/); empty turns it off. */
  readonly VITE_PROXY_URL?: string;
}
