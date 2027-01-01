---
paths:
  - "src/main/helper/reportWindow.ts"
  - "src/preload/report.ts"
---

# The report window

**Problems and ideas**, in the sidebar, opens a page of the website's with the report form alone (`/report/app/`, in `../tokio-web`) in a window like the music players' (the user's calls).

- Tokio never sends a report itself. Its code is public, so a key, a header or a route of its own that skipped the page's bot check would let any bot skip it. Sent from the page, everyone's reports pass the same Cloudflare check and count toward the same limits (`API.md` in `../tokio-api`).
- The page can't be one of Tokio's own: Cloudflare's check only works at the website's address.
- The window shows the form and nothing else (the user's call): every other link opens in the browser, and a form that isn't there (a page not published yet) fails instead of showing the site's "not found", which leads to all its pages.
- Its address, `?version` and `window.tokio` are a contract with the published page (`report.md` in `../tokio-web`), since released Tokios keep opening the newest one: only add to them, and publish the page before the Tokio that needs it.
- The two preloads never share code that isn't a type: Rollup would put it in a third file, and a sandboxed preload can't load another.
- Check Cloudflare's part outside Playwright, which sets `navigator.webdriver`: start the built app with `electron -r <hook.cjs> .`, the hook driving it from main. `--host-resolver-rules` can serve a page that isn't published yet at the site's address.
