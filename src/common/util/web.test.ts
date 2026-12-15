import { describe, expect, it } from "vitest";
import { isWebPageURL, WEB_PAGE_URL_MAX_LENGTH } from "./web";

describe("isWebPageURL", () => {
  it("takes http and https pages only", () => {
    expect(isWebPageURL("https://example.com/")).toBe(true);
    expect(isWebPageURL("http://example.com/chat?room=1#top")).toBe(true);
    expect(isWebPageURL("http://192.168.1.20:8080/")).toBe(true);
    expect(isWebPageURL("javascript:alert(1)")).toBe(false);
    expect(isWebPageURL("data:text/html,<p>hi</p>")).toBe(false);
    expect(isWebPageURL("file:///C:/page.html")).toBe(false);
    expect(isWebPageURL("ftp://example.com/")).toBe(false);
    expect(isWebPageURL("example.com")).toBe(false);
    expect(isWebPageURL("")).toBe(false);
  });

  it("refuses a user or a password", () => {
    expect(isWebPageURL("https://user@example.com/")).toBe(false);
    expect(isWebPageURL("https://:secret@example.com/")).toBe(false);
  });

  it("refuses Tokio's own port on any host", () => {
    expect(isWebPageURL("http://localhost:37891/")).toBe(false);
    expect(isWebPageURL("http://tokio-app.local:37891/studio/x/")).toBe(false);
    expect(isWebPageURL("https://example.com:37891/")).toBe(false);
    expect(isWebPageURL("http://[::1]:37891/")).toBe(false);
    // Another port on the same hosts is another origin
    expect(isWebPageURL("http://localhost:8080/")).toBe(true);
    expect(isWebPageURL("http://localhost/")).toBe(true);
  });

  it("refuses a URL past its length", () => {
    const base = "https://example.com/";
    const at = (length: number) => base + "a".repeat(length - base.length);
    expect(isWebPageURL(at(WEB_PAGE_URL_MAX_LENGTH))).toBe(true);
    expect(isWebPageURL(at(WEB_PAGE_URL_MAX_LENGTH + 1))).toBe(false);
  });
});
