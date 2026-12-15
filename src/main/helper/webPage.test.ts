import { describe, expect, it, vi } from "vitest";
import { checkWebPage, framingAllowed } from "./webPage";

const allowed = (headers: Record<string, string> | [string, string][]) =>
  framingAllowed(new Headers(headers));

describe("framingAllowed", () => {
  it("takes a page that says nothing", () => {
    expect(allowed({})).toBe(true);
    expect(allowed({ "Content-Security-Policy": "default-src 'self'" })).toBe(
      true,
    );
  });

  it("refuses X-Frame-Options DENY and SAMEORIGIN, in any case", () => {
    expect(allowed({ "X-Frame-Options": "DENY" })).toBe(false);
    expect(allowed({ "X-Frame-Options": "sameorigin" })).toBe(false);
    expect(
      allowed([
        ["X-Frame-Options", "ALLOWALL"],
        ["X-Frame-Options", "SAMEORIGIN"],
      ]),
    ).toBe(false);
    expect(allowed({ "X-Frame-Options": "ALLOWALL" })).toBe(true);
  });

  it("refuses frame-ancestors unless it takes any http page", () => {
    const csp = (policy: string) =>
      allowed({ "Content-Security-Policy": policy });
    expect(csp("frame-ancestors 'none'")).toBe(false);
    expect(csp("frame-ancestors 'self'")).toBe(false);
    expect(csp("default-src 'self'; frame-ancestors https://a.com")).toBe(
      false,
    );
    expect(csp("frame-ancestors")).toBe(false);
    expect(csp("frame-ancestors *")).toBe(true);
    // Overlay pages are plain http
    expect(csp("Frame-Ancestors 'self' HTTPS:")).toBe(false);
    expect(csp("Frame-Ancestors 'self' HTTP:")).toBe(true);
    expect(csp("frame-ancestors 'self' http: https:")).toBe(true);
  });

  it("needs every policy's frame-ancestors to take it", () => {
    expect(
      allowed([
        ["Content-Security-Policy", "frame-ancestors *"],
        ["Content-Security-Policy", "frame-ancestors 'self'"],
      ]),
    ).toBe(false);
  });

  it("lets frame-ancestors win over X-Frame-Options, as browsers do", () => {
    expect(
      allowed({
        "Content-Security-Policy": "frame-ancestors *",
        "X-Frame-Options": "DENY",
      }),
    ).toBe(true);
  });
});

describe("checkWebPage", () => {
  it("reads the headers and drops the body", async () => {
    const cancel = vi.fn(async () => {});
    const response = new Response("x", {
      headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
    });
    vi.spyOn(response.body!, "cancel").mockImplementation(cancel);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );

    expect(await checkWebPage("https://example.com/")).toBe(false);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("can't tell from an error status", async () => {
    const cancel = vi.fn(async () => {});
    const response = new Response("blocked", {
      status: 403,
      headers: { "X-Frame-Options": "DENY" },
    });
    vi.spyOn(response.body!, "cancel").mockImplementation(cancel);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );

    expect(await checkWebPage("https://example.com/")).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("can't tell without an answer or a web page's URL", async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    vi.stubGlobal("fetch", fetch);

    expect(await checkWebPage("https://example.com/")).toBeNull();
    expect(await checkWebPage("file:///C:/page.html")).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
});
