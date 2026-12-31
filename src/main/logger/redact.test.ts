import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { hideName, redact, redactOld, viewerTag } from "./redact";

describe("redact", () => {
  it("hides the home folder, however a path is written", () => {
    const path = join(homedir(), ".tokio", "a.log");
    const url = pathToFileURL(path).href;
    for (const text of [path, url, JSON.stringify(path), path.toUpperCase()]) {
      expect(redact(`at ${text}:1:2`).toLowerCase()).toMatch(
        /~[\\/]+\.tokio[\\/]+a\.log/,
      );
    }
    expect(redact("C:\\Users\\Ana\\x /home/ana/x /Users/ana/x")).toBe(
      "C:\\Users\\…\\x /home/…/x /Users/…/x",
    );
  });

  it("hides handles, emails, channels' addresses, ids and queries", () => {
    expect(redact("@mia.live said hi to ana.b+c@mail.example.com")).toBe(
      "@… said hi to …@…",
    );
    expect(
      redact("GET https://www.tiktok.com/@mia/live?room=5&key=a 404"),
    ).toBe("GET https://www.tiktok.com/@…/live?… 404");
    expect(redact("https://kick.com/api/v2/channels/mia failed")).toBe(
      "https://kick.com/api/v2/channels/… failed",
    );
    expect(redact("https://twitch.tv/mia")).toBe("https://twitch.tv/…");
    expect(redact("room 7341234567890123456 from 192.168.1.20:80")).toBe(
      "room … from …:80",
    );
  });

  it("hides a profile's name in its files", () => {
    expect(redact("~\\.tokio\\profiles\\Mia live.json: bad")).toBe(
      "~\\.tokio\\profiles\\….json: bad",
    );
    expect(redact("~/.tokio/history/mia/123.json")).toBe(
      "~/.tokio/history/…/123.json",
    );
  });

  it("keeps what a bug report needs", () => {
    for (const text of [
      "<System> Tokio 0.7.6-beta.1 (installed) · win32 10.0.26300 x64 · Electron 45.8.3 · en · GMT-05:00",
      "Chromium 143.0.3650.75, port 127.0.0.1:37891",
      "at run (node_modules/@tokioapp/connector/dist/index.js:12:5)",
      "Cannot find module '@tokioapp/connector'",
      "node_modules\\@modelcontextprotocol\\server",
      "GitHub responded with status: 403 https://github.com/tokio-app/overlays",
    ]) {
      expect(redact(text)).toBe(text);
    }
  });

  it("hides a channel's name anywhere once it's known, never inside a word", () => {
    expect(redact("Mia is offline")).toBe("Mia is offline");
    hideName("@mia");
    hideName("ab");
    expect(redact("Mia is offline: miami, ab")).toBe("… is offline: miami, ab");
  });

  it("cleans the lines older versions wrote", () => {
    expect(
      redactOld(
        [
          "<Connector> Connecting to: didi.g",
          "<Connector> Connected to didi.g.",
          "<Connector> Unable to connect to didi.g on Twitch -- Not signed in",
          "<Connector> tokio:event:chat from @someone",
          "<YouTube> Connected to @didi's LIVE dQw4w9WgXcQ.",
          "<System> Tokio · en · America/Bogota (GMT-05:00)",
          "<Connector> Connected to TikTok.",
        ].join("\n"),
      ).split("\n"),
    ).toEqual([
      "<Connector> Connecting to: …",
      "<Connector> Connected to ….",
      "<Connector> Unable to connect to … on Twitch -- Not signed in",
      "<Connector> tokio:event:chat from @…",
      "<YouTube> Connected to @…'s LIVE ….",
      "<System> Tokio · en · GMT-05:00",
      "<Connector> Connected to TikTok.",
    ]);
  });
});

describe("viewerTag", () => {
  it("is the same for a viewer and says nothing of who it is", () => {
    expect(viewerTag("mia")).toBe(viewerTag("mia"));
    expect(viewerTag("mia")).not.toBe(viewerTag("ana"));
    expect(viewerTag("mia")).toMatch(/^viewer [0-9a-f]{6}$/);
  });
});
