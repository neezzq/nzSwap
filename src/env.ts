/** True in the static build (GitHub Pages), where there is no /api server. */
export const STATIC = import.meta.env.VITE_STATIC === '1';

/**
 * The Cloudflare Worker in proxy/ that holds the Swift Gifts key and reads
 * Tonnel, MRKT, Getgems and MarketApp lots. VITE_PROXY_URL overrides it; an
 * empty value turns it off.
 */
export const PROXY_URL: string = (import.meta.env.VITE_PROXY_URL ?? 'https://nzswap-proxy.neezzyqqe.workers.dev').replace(/\/+$/, '');
