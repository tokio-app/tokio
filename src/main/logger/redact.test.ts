import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  hideName,
  hidePath,
  redact,
  redactOld,
  unquoted,
  viewerTag,
} from "./redact";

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

  it.each([
    ["/@%E6%9D%B1%E4%BA%AC/live failed", "/@…/live failed"],
    ["/c/MiaCatLive/live failed", "/c/…/live failed"],
    ["/user/miacat99/live failed", "/user/…/live failed"],
    [
      "https://youtube.com/channel/UCq-Fj5jk_A",
      "https://youtube.com/channel/…",
    ],
    ["Kick refused channel_27900211 (103)", "Kick refused channel_… (103)"],
    ["refused chatrooms.123456.v2 (103)", "refused chatrooms.….v2 (103)"],
  ])("hides the channel in %s", (line, hidden) => {
    expect(redact(line)).toBe(hidden);
  });

  it("hides a profile's name in its files", () => {
    expect(redact("~\\.tokio\\profiles\\Mia live.json: bad")).toBe(
      "~\\.tokio\\profiles\\….json: bad",
    );
    expect(redact("~/.tokio/history/mia/123.json")).toBe(
      "~/.tokio/history/…/123.json",
    );
    // A folder at the end of a path
    expect(redact("left in ~\\.tokio\\history\\mia-live")).toBe(
      "left in ~\\.tokio\\history\\…",
    );
    expect(
      redact(
        "EPERM, rename '~/history/mia-live' -> '~/history/mia-live.cleared-17'",
      ),
    ).toBe("EPERM, rename '~/history/…' -> '~/history/….cleared-17'");
  });

  it("hides a file picked for a profile, its name never elsewhere", () => {
    const path = join(homedir(), "Desktop", "default.json");
    hidePath(path);
    for (const text of [path, JSON.stringify(path), pathToFileURL(path).href]) {
      expect(redact(`open ${text}.tmp`)).not.toMatch(/Desktop|default/);
    }
    // Picked again, as after an import that failed
    hidePath(path);
    expect(redact(`open ${path}`)).not.toMatch(/Desktop|default/);
    expect(redact("the default camera")).toBe("the default camera");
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
          "<YouTube> Reconnected to @Mi Canal.",
          "<Connector> tokio:event:gift Rose x1 from @Ana Maria",
          "<System> Tokio · en · America/Bogota (GMT-05:00)",
          "<Connector> Connected to TikTok.",
          "<Music> Unable to play track [for Rosa [call me]] -- offline",
          `<Studio> Unable to capture "Lucia's iPhone Camera" (busy)`,
          `Error: Writing the profile "Mia Live" failed.`,
          "<System> Export failed: Reference profile mia-live.json not found.",
          "Error: Importing the profile ~\\Desktop\\Mia Live.json failed.",
          "Error: Unable to load mia-live.json.",
          `<Games> A command of the Follow action failed -- Syntax error: Unexpected "Cat": at "give Mia >>Cat<<"`,
          "<Games> A step of the Follow action failed in Playrooms -- The game can't do that right now. (Mia Cat: no robots)",
          "<Games> A step of the Follow action failed in PEAK -- You're not in a game yet. (No character)",
          `<Games> A step of the Follow action failed in PEAK -- The game couldn't do it. (Items.Drop: NullReferenceException: no "Rope")`,
        ].join("\n"),
      ).split("\n"),
    ).toEqual([
      "<Connector> Connecting to: …",
      "<Connector> Connected to ….",
      "<Connector> Unable to connect to … on Twitch -- Not signed in",
      "<Connector> tokio:event:chat from @…",
      "<YouTube> Connected to ….",
      "<YouTube> Reconnected to ….",
      "<Connector> tokio:event:gift Rose x1 from @…",
      "<System> Tokio · en · GMT-05:00",
      "<Connector> Connected to TikTok.",
      "<Music> Unable to play track […] -- offline",
      "<Studio> Unable to capture … (busy)",
      "Error: Writing the profile … failed.",
      "<System> Export failed: Reference profile … not found.",
      "Error: Importing the profile … failed.",
      "Error: Unable to load ….",
      "<Games> A command of the Follow action failed -- Syntax error: Unexpected …",
      "<Games> A step of the Follow action failed in Playrooms -- The game can't do that right now. (…: no robots)",
      "<Games> A step of the Follow action failed in PEAK -- You're not in a game yet. (No character)",
      `<Games> A step of the Follow action failed in PEAK -- The game couldn't do it. (Items.Drop: NullReferenceException: no "Rope")`,
    ]);
  });
});

describe("unquoted", () => {
  it.each([
    [
      `Syntax error: Unexpected "Cat": at "Mia >>Cat<<"`,
      "Syntax error: Unexpected …",
    ],
    [`Can't find element 'Mia' of type 'team'`, "Can't find element …"],
    ["Élément « Mia » inconnu", "Élément …"],
    ["不明なチーム'Mia'です", "不明なチーム…"],
    ["No targets matched selector", "No targets matched selector"],
  ])("cuts %s where it quotes the command", (reply, cut) => {
    expect(unquoted(reply)).toBe(cut);
  });
});

describe("viewerTag", () => {
  it("is the same for a viewer and says nothing of who it is", () => {
    expect(viewerTag("mia")).toBe(viewerTag("mia"));
    expect(viewerTag("mia")).not.toBe(viewerTag("ana"));
    expect(viewerTag("mia")).toMatch(/^viewer [0-9a-f]{6}$/);
  });
});
