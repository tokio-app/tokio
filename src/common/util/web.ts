import { SERVER_PORT } from "./constants/server";

export const WEB_PAGE_URL_MAX_LENGTH = 2048;

/**
 * Whether a studio web page may load the URL: http or https, no user or
 * password, and never Tokio's own port on any host, which could be the same
 * origin as the Studio page framing it: a same-origin frame with scripts and
 * allow-same-origin can lift its own sandbox and read that page.
 */
export function isWebPageURL(url: string): boolean {
  if (url.length > WEB_PAGE_URL_MAX_LENGTH) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const { protocol, username, password, port } = parsed;
  if (protocol !== "http:" && protocol !== "https:") return false;
  if (username || password) return false;
  // The default port reads "", so only an explicit one can be Tokio's
  return port !== String(SERVER_PORT);
}
