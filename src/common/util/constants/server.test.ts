import { describe, expect, it } from "vitest";
import { getGameOverlayURL, getRemoteURL, getStudioOverlayURL } from "./server";

describe("getRemoteURL", () => {
  it("puts the key in the fragment, encoded", () => {
    expect(getRemoteURL("192.168.1.20", "a+b/c=")).toBe(
      "http://192.168.1.20:37891/remote/#key=a%2Bb%2Fc%3D",
    );
  });
});

describe("getGameOverlayURL", () => {
  it("serves each game's overlay under /games/<game>/", () => {
    expect(getGameOverlayURL("runner")).toBe(
      "http://tokio-app.local:37891/games/runner/",
    );
    expect(getGameOverlayURL("minecraft", 2)).toBe(
      "http://tokio-app.local:37891/games/minecraft/2/",
    );
  });
});

describe("getStudioOverlayURL", () => {
  it("serves an overlay at /studio/<id>/, a view of two with ?view=", () => {
    expect(getStudioOverlayURL("abc")).toBe(
      "http://tokio-app.local:37891/studio/abc/",
    );
    expect(getStudioOverlayURL("abc", "landscape")).toBe(
      "http://tokio-app.local:37891/studio/abc/?view=landscape",
    );
  });
});
