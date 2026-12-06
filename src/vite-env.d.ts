/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" for the static build (GitHub Pages): no server, the browser reads public sources. */
  readonly VITE_STATIC?: string;
}
