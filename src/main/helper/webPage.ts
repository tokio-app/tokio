import { isWebPageURL } from "@/common/util";

const CHECK_TIMEOUT_MS = 10_000;

// A frame-ancestors source another site's page matches. Overlay pages are
// plain http, so https: alone doesn't take them.
const ANY_ANCESTOR = new Set(["*", "http:"]);

/**
 * Whether a page's headers let another site frame it. A CSP's
 * frame-ancestors wins over X-Frame-Options, as in browsers, and every
 * policy that sets it must take any http page.
 */
export function framingAllowed(headers: Headers): boolean {
  const ancestors = (headers.get("content-security-policy") ?? "")
    // Several headers come joined by commas, one policy each
    .split(",")
    .flatMap((policy) =>
      policy
        .split(";")
        .map((directive) => directive.trim().split(/\s+/))
        .filter(([name]) => name.toLowerCase() === "frame-ancestors")
        .slice(0, 1),
    );
  if (ancestors.length > 0) {
    return ancestors.every(([, ...sources]) =>
      sources.some((source) => ANY_ANCESTOR.has(source.toLowerCase())),
    );
  }
  const options = (headers.get("x-frame-options") ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase());
  return !options.some((value) => value === "deny" || value === "sameorigin");
}

/**
 * Whether the page at the URL lets Overlay Studio show it, from its headers
 * after any redirects; null when it couldn't tell (not a web page's URL, no
 * answer in time, a network error, an error status, whose page can be a bot
 * check's rather than the site's).
 */
export async function checkWebPage(url: string): Promise<boolean | null> {
  if (!isWebPageURL(url)) return null;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    // Only the headers count
    response.body?.cancel().catch(() => {});
    return response.ok ? framingAllowed(response.headers) : null;
  } catch {
    return null;
  }
}
