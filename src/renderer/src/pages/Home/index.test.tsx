import { APP_EVENTS, APP_EVENTS_RESPONSE, LiveSession } from "@/common/types";
import { defaultStoreData, EULER_SIGNUP_URL } from "@/common/util";
import { createAlert } from "@/common/util";
import {
  gifter,
  liveSession,
  liveTotals,
  profileReply,
  settingsReply,
  song,
  viewer,
} from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { renderApp } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const connected = (
  stats = {
    views: 1234,
    viewers: 12,
    likes: 5,
    platformViewers: { tiktok: 12 },
  },
) =>
  send(APP_EVENTS_RESPONSE.CONNECTED, {
    success: true,
    live: true,
    platforms: { tiktok: "connected" },
    stats,
  });

const disconnected = () =>
  send(APP_EVENTS_RESPONSE.CONNECTED, {
    success: false,
    live: false,
    stats: { views: 0, viewers: 0, likes: 0, platformViewers: {} },
  });

// As main sends it with TikTok alone, whose numbers are all of them
const session = (patch: Partial<LiveSession> = {}) => {
  const data = liveSession(patch);
  const { totals, viewers } = data;
  return send(APP_EVENTS_RESPONSE.LIVE_SESSION, {
    data: { ...data, platforms: { tiktok: { totals, viewers } } },
  });
};

const page = () => within(screen.getByRole("main"));
const username = () => page().getByPlaceholderText("@username");
// The value shown above a stat's label
const stat = (label: string) => page().getByText(label).previousElementSibling;
// "Offline", or "LIVE" (said only to screen readers) and how long
const status = () =>
  page()
    .getByText(/^(Offline|LIVE)$/)
    .closest("p");
const events = () =>
  within(page().getByRole("list", { name: "Activity" })).getAllByRole(
    "listitem",
  );

afterEach(() => {
  vi.useRealTimers();
});

describe("Home", () => {
  it("asks main for the profile, the settings, the connection, the music, the LIVE, its gifters and the songs", async () => {
    await renderApp();

    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        APP_EVENTS.GET_PROFILE,
        APP_EVENTS.GET_SETTINGS,
        APP_EVENTS.IS_CONNECTED,
        APP_EVENTS.IS_MUSIC_CONNECTED,
        APP_EVENTS.GET_LIVE_SESSION,
        APP_EVENTS.GET_LIVE_GIFTERS,
        APP_EVENTS.GET_SONGS,
      ]),
    );
  });

  it("fills in the saved username and features", async () => {
    await renderApp();

    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.connector.username = "@streamer";
      }),
    );
    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.activeFeatures = { tts: true, music: false, alerts: true };
      }),
    );

    expect(username()).toHaveValue("@streamer");
    expect(page().getByRole("checkbox", { name: "TTS" })).toBeChecked();
    expect(page().getByRole("checkbox", { name: "Music" })).not.toBeChecked();
    expect(page().getByRole("checkbox", { name: "Alerts" })).toBeChecked();
  });

  it("keeps the username being typed when main sends the profile", async () => {
    const { user } = await renderApp();
    const withUsername = (name: string) =>
      profileReply((p) => {
        p.connector.username = name;
      });

    await user.type(username(), "@typing");
    // An MCP write sends the profile again
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, withUsername("@saved"));

    expect(username()).toHaveValue("@typing");

    await user.click(page().getByRole("checkbox", { name: "TTS" }));
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, withUsername("@saved"));

    expect(username()).toHaveValue("@saved");
  });

  it("connects with the username, loading until main answers", async () => {
    const { user } = await renderApp();
    const connect = page().getByRole("button", { name: "Connect" });

    await user.type(username(), "@streamer");
    await user.click(connect);

    expect(sent(APP_EVENTS.CONNECT)).toEqual([
      { username: "@streamer", channels: {} },
    ]);
    expect(connect).toHaveAttribute("aria-busy", "true");

    await connected();

    expect(status()).toHaveTextContent("LIVE");
    expect(username()).toBeDisabled();
    expect(
      page().getByRole("button", { name: "Disconnect" }),
    ).not.toHaveAttribute("aria-busy");
  });

  it("connects on Enter in the username field, once while it loads", async () => {
    const { user } = await renderApp();

    await user.type(username(), "@streamer{Enter}");
    await user.keyboard("{Enter}");

    expect(sent(APP_EVENTS.CONNECT)).toEqual([
      { username: "@streamer", channels: {} },
    ]);
    expect(page().getByRole("button", { name: "Loading" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("shows a connect still in progress when it opens", async () => {
    await renderApp();

    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: false,
      stats: { views: 0, viewers: 0, likes: 0, platformViewers: {} },
    });

    expect(status()).toHaveTextContent("Offline");
    expect(page().getByRole("button", { name: "Loading" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("doesn't connect without a username", async () => {
    const { user } = await renderApp();
    const connect = page().getByRole("button", { name: "Connect" });

    await user.click(connect);
    await user.type(username(), "@ ");
    await user.click(connect);

    expect(sent(APP_EVENTS.CONNECT)).toEqual([]);
    expect(connect).not.toHaveAttribute("aria-busy");
  });

  it("says connecting needs an Euler Stream API key until one is saved", async () => {
    await renderApp();
    const hint = () => page().queryByText(/needs your Euler Stream API key/);

    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, settingsReply());

    expect(hint()).toBeInTheDocument();
    expect(
      page().getByRole("link", { name: "Get a free key" }),
    ).toHaveAttribute("href", EULER_SIGNUP_URL);
    expect(page().getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.activeConnProvider.key = "euler-key";
      }),
    );

    expect(hint()).not.toBeInTheDocument();
  });

  it("disconnects, loading until main answers", async () => {
    const { user } = await renderApp();
    await connected();

    await user.click(page().getByRole("button", { name: "Disconnect" }));
    expect(sent(APP_EVENTS.DISCONNECT)).toHaveLength(1);

    await disconnected();

    expect(status()).toHaveTextContent("Offline");
    expect(username()).toBeEnabled();
    expect(page().getByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("counts how long the LIVE has been on", async () => {
    vi.useFakeTimers({ now: 100_000 });
    await renderApp();
    await connected();

    await session({ startedAt: 100_000 - 65_000 });
    expect(status()).toHaveTextContent("LIVE 00:01:05");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(status()).toHaveTextContent("LIVE 00:01:07");

    await disconnected();
    await session();
    expect(status()).toHaveTextContent(/^Offline$/);
  });

  it("says Reconnecting… in place of the timer while the connection comes back", async () => {
    vi.useFakeTimers({ now: 100_000 });
    await renderApp();
    await connected();
    await session({ startedAt: 100_000 - 65_000 });

    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: true,
      reconnecting: true,
      platforms: { tiktok: "reconnecting" },
      stats: { views: 1234, viewers: 12, likes: 5, platformViewers: {} },
    });

    // The status line, apart from the row's own
    const line = page()
      .getAllByText("Reconnecting…")
      .find((text) => !text.closest("li"));
    expect(line?.closest("p")).toHaveTextContent(/^Reconnecting…$/);
    // The LIVE goes on: its numbers stay, and Disconnect still stops it
    expect(page().queryByText("Coins")).toBeInTheDocument();
    expect(page().getByRole("button", { name: "Disconnect" })).toBeEnabled();

    await connected();
    expect(status()).toHaveTextContent("LIVE 00:01:05");
  });

  it("says it's waiting for the LIVE while main looks for it, with Disconnect to stop", async () => {
    const { user } = await renderApp();

    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: false,
      waiting: true,
      stats: { views: 0, viewers: 0, likes: 0, platformViewers: {} },
    });

    expect(page().getByText("Waiting for the LIVE…")).toBeInTheDocument();
    expect(username()).toBeDisabled();
    expect(page().queryByText("Coins")).not.toBeInTheDocument();
    const disconnect = page().getByRole("button", { name: "Disconnect" });
    expect(disconnect).not.toHaveAttribute("aria-busy");

    await user.click(disconnect);
    expect(sent(APP_EVENTS.DISCONNECT)).toHaveLength(1);

    await disconnected();
    expect(status()).toHaveTextContent(/^Offline$/);
  });

  it("turns features on and off", async () => {
    const { user } = await renderApp();
    const music = page().getByRole("checkbox", { name: "Music" });

    await user.click(music);
    expect(music).toBeChecked();

    await user.click(music);
    expect(music).not.toBeChecked();

    expect(sent(APP_EVENTS.ACTIVE_FEATURES)).toEqual([
      { music: true },
      { music: false },
    ]);
  });

  it("shows the LIVE's numbers, its chart and top gifters only while LIVE", async () => {
    await renderApp();
    const shown = () => ({
      numbers: page().queryByText("Coins") !== null,
      chart: page().queryByRole("img", { name: "Viewers during the LIVE" }),
      gifters: page().queryByRole("heading", { name: "Top gifters" }),
    });
    await session({
      totals: liveTotals({ followers: 3, shares: 2, gifts: 1, coins: 1 }),
    });

    expect(shown()).toEqual({ numbers: false, chart: null, gifters: null });

    // A connect still in progress
    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: false,
      stats: { views: 0, viewers: 0, likes: 0, platformViewers: {} },
    });
    expect(shown()).toEqual({ numbers: false, chart: null, gifters: null });

    await connected();
    expect(shown()).toEqual({
      numbers: true,
      chart: expect.any(HTMLElement),
      gifters: expect.any(HTMLElement),
    });
  });

  it("shows the live stats short, with the exact number on hover", async () => {
    await renderApp();
    await connected();

    expect(stat("Viewers")).toHaveTextContent("12");
    expect(stat("Likes")).toHaveTextContent("5");
    expect(stat("Total views")).toHaveTextContent("1.2K");
    expect(stat("Total views")).toHaveAttribute("title", "1,234");

    await send(APP_EVENTS_RESPONSE.VIEWS, {
      data: { viewers: 40, views: 2000, platformViewers: { tiktok: 40 } },
    });
    await send(APP_EVENTS_RESPONSE.LIKES, { likes: 99 });

    expect(stat("Viewers")).toHaveTextContent("40");
    expect(stat("Total views")).toHaveTextContent("2K");
    expect(stat("Likes")).toHaveTextContent("99");
  });

  it("shows what the LIVE brought since connecting", async () => {
    await renderApp();
    await connected();

    await session({
      startedAt: Date.now(),
      totals: liveTotals({
        followers: 3,
        shares: 2,
        gifts: 1500,
        coins: 12_000,
      }),
    });

    expect(stat("New followers")).toHaveTextContent("3");
    expect(stat("Shares")).toHaveTextContent("2");
    expect(stat("Gifts")).toHaveTextContent("1.5K");
    expect(stat("Coins")).toHaveTextContent("12K");
    expect(stat("Coins")).toHaveAttribute("title", "12,000");
  });

  describe("viewers chart", () => {
    const chart = () =>
      page().getByRole("img", { name: "Viewers during the LIVE" });
    const peak = () => page().getByText(/^Peak/);
    const views = (viewers: number) =>
      send(APP_EVENTS_RESPONSE.VIEWS, {
        data: { viewers, views: 2000, platformViewers: { tiktok: viewers } },
      });

    it("draws each minute, with the live count for this one", async () => {
      await renderApp();
      await connected();
      // The first minute's peak is the count over it
      expect(page().queryByText(/^Peak/)).toBeNull();
      await session({ startedAt: Date.now(), viewers: [10, 30, 20] });

      await views(25);
      expect(peak()).toHaveTextContent("Peak 30");

      await views(40);
      expect(peak()).toHaveTextContent("Peak 40");
    });

    it("says a minute's count and when on hover", async () => {
      const { user } = await renderApp();
      await connected();
      await session({ startedAt: Date.now(), viewers: [10, 30, 20] });
      await views(25);
      vi.spyOn(chart(), "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 300, 72),
      );

      // Ten pixels a minute, in the half hour it has room for
      await user.pointer({ target: chart(), coords: { clientX: 15 } });

      expect(chart()).toHaveTextContent("30");
      expect(chart()).toHaveTextContent("00:01:00");

      // Minutes still to come say nothing
      await user.pointer({ target: chart(), coords: { clientX: 150 } });
      expect(chart()).toHaveTextContent("");

      await user.pointer({ target: chart(), coords: { clientX: 15 } });
      await user.unhover(chart());
      expect(chart()).toHaveTextContent("");
    });
  });

  describe("top gifters", () => {
    const gifters = () =>
      within(page().getByRole("list", { name: "Top gifters" })).getAllByRole(
        "listitem",
      );

    it("lists this LIVE's top 3", async () => {
      await renderApp();
      await connected();

      const top = [
        gifter("Leo", 1000),
        gifter("Ana", 480, 1, { username: "" }),
        gifter("Sam", 300),
        gifter("Kai", 120),
      ];
      await send(APP_EVENTS_RESPONSE.LIVE_GIFTERS, {
        byPlatform: { tiktok: top },
        subsByPlatform: {},
      });

      expect(gifters().map((g) => g.textContent)).toEqual([
        "1LLeo1,000 coins",
        "2Aana480 coins",
        "3SSam300 coins",
      ]);
      // With no name, the handle
      expect(within(gifters()[1]).getByText("ana")).toHaveAttribute(
        "title",
        "@ana",
      );
    });

    it("says when nobody has sent a gift yet", async () => {
      await renderApp();
      await connected();

      await send(APP_EVENTS_RESPONSE.LIVE_GIFTERS, {
        byPlatform: {},
        subsByPlatform: {},
      });

      expect(page().getByText("No gifts yet")).toBeInTheDocument();
    });
  });

  describe("now playing", () => {
    const playing = () => page().queryByText("Now playing");
    const footer = (title: string) =>
      page().getByText(title).closest("footer")!;

    it("shows the song playing while the music player is connected", async () => {
      await renderApp();
      await send(APP_EVENTS_RESPONSE.SONGS, {
        data: [
          song("Levitating - Dua Lipa", { played: true }),
          song("Blinding Lights - The Weeknd", {
            playing: true,
            thumbnail: "https://example.com/blinding-lights.jpg",
          }),
          song("Flowers - Miley Cyrus"),
        ],
      });

      expect(playing()).not.toBeInTheDocument();

      await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success: true });

      expect(playing()).toBeInTheDocument();
      // The name, then the artist under it
      expect(footer("Blinding Lights")).toHaveTextContent(
        "Now playingBlinding LightsThe Weeknd",
      );
      expect(footer("Blinding Lights").querySelector("img")).toHaveAttribute(
        "src",
        "https://example.com/blinding-lights.jpg",
      );

      await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success: false });
      expect(playing()).not.toBeInTheDocument();
    });

    it("shows nothing while no song plays", async () => {
      await renderApp();
      await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success: true });

      await send(APP_EVENTS_RESPONSE.SONGS, {
        data: [song("Flowers - Miley Cyrus")],
      });

      expect(playing()).not.toBeInTheDocument();
    });

    it("leaves the picture out without a thumbnail", async () => {
      await renderApp();
      await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success: true });

      await send(APP_EVENTS_RESPONSE.SONGS, {
        data: [song("Flowers - Miley Cyrus", { playing: true })],
      });

      expect(footer("Flowers").querySelector("img")).toBeNull();
    });
  });

  describe("activity", () => {
    it("lists the LIVE's events, newest first", async () => {
      await renderApp();
      await connected();

      await session({
        startedAt: Date.now(),
        activity: [
          {
            id: 6,
            type: "join",
            users: [viewer("kai"), viewer("yui")],
            count: 5,
          },
          {
            id: 5,
            type: "gift",
            user: viewer("mia"),
            gift: { name: "Rose", image: "rose.png", count: 5, coins: 5 },
          },
          {
            id: 4,
            type: "chat",
            user: viewer("kenji"),
            text: "hello from Osaka",
            emotes: ["wave.png"],
          },
          { id: 3, type: "superfan", user: viewer("yui") },
          { id: 2, type: "share", user: viewer("ren") },
          { id: 1, type: "follow", user: viewer("sora") },
        ],
      });

      expect(events().map((event) => event.textContent)).toEqual([
        "kai, yui, and 3 others joined",
        "mia sent Rose ×5 5 coins",
        "kenji hello from Osaka",
        "yui became a Super Fan",
        "ren shared the LIVE",
        "sora followed you",
      ]);
      expect(within(events()[1]).getByText("mia")).toHaveAttribute(
        "title",
        "@mia",
      );
    });

    it("leaves the count out of a single gift", async () => {
      await renderApp();

      await session({
        activity: [
          {
            id: 1,
            type: "gift",
            user: viewer("hana"),
            gift: {
              name: "Galaxy",
              image: "galaxy.png",
              count: 1,
              coins: 1000,
            },
          },
        ],
      });

      expect(events()[0].textContent).toBe("hana sent Galaxy 1,000 coins");
    });

    it.each([
      [[viewer("kai")], 1, "kai joined"],
      [[viewer("kai"), viewer("yui")], 2, "kai and yui joined"],
      [[viewer("kai"), viewer("yui")], 3, "kai, yui, and 1 other joined"],
    ])("names who joined: %#", async (users, count, text) => {
      await renderApp();

      await session({ activity: [{ id: 1, type: "join", users, count }] });

      expect(events()[0]).toHaveTextContent(text);
    });

    it("shows a viewer's initial when TikTok sent no picture", async () => {
      await renderApp();

      await session({
        activity: [
          {
            id: 1,
            type: "follow",
            user: { handle: "sora", name: "sora", picture: "" },
          },
        ],
      });

      expect(events()[0].querySelector("img")).toBeNull();
      expect(within(events()[0]).getByText("S")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
    });

    it("keeps an emoji initial whole", async () => {
      await renderApp();

      await session({
        activity: [
          {
            id: 1,
            type: "follow",
            user: { handle: "sora", name: "🌸sora", picture: "" },
          },
          {
            id: 2,
            type: "follow",
            user: { handle: "kai", name: "🇯🇵kai", picture: "" },
          },
        ],
      });

      expect(within(events()[0]).getByText("🌸")).toBeInTheDocument();
      expect(within(events()[1]).getByText("🇯🇵")).toBeInTheDocument();
    });

    it("says what it shows before connecting", async () => {
      await renderApp();

      expect(
        page().getByText(
          "Your LIVE's events show up here once you're connected.",
        ),
      ).toBeInTheDocument();
    });

    it("says it's waiting while the LIVE is quiet", async () => {
      await renderApp();
      await connected();
      await session({ startedAt: Date.now() });

      expect(
        page().getByText("Waiting for the first event…"),
      ).toBeInTheDocument();
    });

    it("says when every event is hidden", async () => {
      await renderApp();
      await connected();

      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        // The profile's platform, TikTok
        settingsReply((s) => {
          s.settings.activityFeed.tiktok = {
            chat: false,
            gift: false,
            follow: false,
            share: false,
            superfan: false,
            join: false,
            sub: false,
            giftsub: false,
            cheer: false,
            raid: false,
            redeem: false,
            superchat: false,
            kicks: false,
          };
        }),
      );

      expect(
        page().getByText(
          "Every event is hidden. Pick what the feed shows in its settings.",
        ),
      ).toBeInTheDocument();
    });
  });

  describe("feed settings", () => {
    const dialog = () => within(screen.getByRole("dialog"));
    const kind = (name: string) => dialog().getByRole("checkbox", { name });
    const openSettings = (user: UserEvent) =>
      user.click(page().getByRole("button", { name: "Feed settings" }));

    it("starts from what the feed shows", async () => {
      const { user } = await renderApp();
      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((s) => {
          s.settings.activityFeed.tiktok.chat = false;
        }),
      );

      await openSettings(user);

      expect(kind("Chats")).not.toBeChecked();
      for (const name of [
        "Gifts",
        "Follows",
        "Shares",
        "New Super Fans",
        "Viewers joining",
      ]) {
        expect(kind(name)).toBeChecked();
      }
    });

    it("saves the events picked", async () => {
      const { user } = await renderApp();
      await openSettings(user);

      await user.click(kind("Chats"));
      await user.click(kind("Viewers joining"));
      await user.click(dialog().getByRole("button", { name: "Save" }));

      const feed = structuredClone(defaultStoreData.settings.activityFeed);
      feed.tiktok.chat = false;
      feed.tiktok.join = false;
      expect(sent(APP_EVENTS.SET_ACTIVITY_FEED)).toEqual([{ feed }]);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      await openSettings(user);
      expect(kind("Chats")).not.toBeChecked();
    });

    it("changes nothing on Cancel", async () => {
      const { user } = await renderApp();
      await openSettings(user);

      await user.click(kind("Chats"));
      await user.click(dialog().getByRole("button", { name: "Cancel" }));

      expect(sent(APP_EVENTS.SET_ACTIVITY_FEED)).toEqual([]);
      await openSettings(user);
      expect(kind("Chats")).toBeChecked();
    });
  });

  describe("features", () => {
    const featureRow = (name: string) =>
      page().getByRole("checkbox", { name }).closest("li")!;

    it("names the TTS voice", async () => {
      await renderApp();

      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.tts.voice = { engine: "Edge", name: "Aria", lang: "en-US" };
        }),
      );

      expect(featureRow("TTS")).toHaveTextContent("Voice: Aria");
    });

    it("says whether music is connected, as a warning while Music is on", async () => {
      await renderApp();
      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((s) => {
          s.settings.activeFeatures.music = true;
        }),
      );

      // Module class names are hashed in tests
      const warned = (text: string) =>
        within(featureRow("Music"))
          .getByText(text)
          .className.includes("feature_warn");

      expect(warned("YouTube isn't connected")).toBe(true);

      await send(APP_EVENTS_RESPONSE.MUSIC_CONNECTED, { success: true });

      expect(warned("Connected to YouTube")).toBe(false);
    });

    it("counts the alerts that are on", async () => {
      await renderApp();
      expect(featureRow("Alerts")).toHaveTextContent("No alerts yet");

      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.alerts.items = [
            createAlert(),
            { ...createAlert(), enabled: false },
          ];
        }),
      );

      // Whatever each alert's own switch, none play while this one is off
      expect(featureRow("Alerts")).toHaveTextContent("None play on a LIVE");
      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((s) => {
          s.settings.activeFeatures.alerts = true;
        }),
      );
      expect(featureRow("Alerts")).toHaveTextContent("1 of 2 alerts on");
    });

    it("opens a feature's page", async () => {
      const { user, router } = await renderApp();

      await user.click(page().getByRole("link", { name: "Go to TTS" }));

      expect(router.state.location.pathname).toBe("/tts");
    });

    it("turns the overlay server on after asking, as Settings does", async () => {
      const { user } = await renderApp();
      const overlays = page().getByRole("checkbox", { name: "Overlays" });
      const dialog = () => within(screen.getByRole("dialog"));

      await user.click(overlays);
      expect(dialog().getByText("Enable the overlay server?")).toBeVisible();
      await user.click(dialog().getByRole("button", { name: "Cancel" }));

      expect(overlays).not.toBeChecked();
      expect(sentEvents()).not.toContain(APP_EVENTS.REQ_FQDN);

      await user.click(overlays);
      await user.click(dialog().getByRole("button", { name: "Enable server" }));

      expect(overlays).toBeChecked();
      expect(sent(APP_EVENTS.SET_SERVER)).toEqual([]);

      // Once main has set up tokio-app.local, it starts the server itself
      await send(APP_EVENTS_RESPONSE.REQ_FQDN, { success: true });

      expect(overlays).toBeChecked();
      expect(sent(APP_EVENTS.SET_SERVER)).toEqual([]);
      expect(sent(APP_EVENTS.ACTIVE_FEATURES)).toEqual([]);
    });

    it("stops the overlay server at once", async () => {
      const { user } = await renderApp();
      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((s) => {
          s.settings.server.enabled = true;
        }),
      );
      const overlays = page().getByRole("checkbox", { name: "Overlays" });
      expect(overlays).toBeChecked();

      await user.click(overlays);

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(overlays).not.toBeChecked();
      expect(sent(APP_EVENTS.SET_SERVER)).toEqual([{ enabled: false }]);
    });

    it("counts the overlays, with the server on or off", async () => {
      await renderApp();
      expect(featureRow("Overlays")).toHaveTextContent("No overlays yet");

      await send(
        APP_EVENTS_RESPONSE.GET_SETTINGS,
        settingsReply((s) => {
          s.settings.overlays = [
            {
              id: "gift-jar",
              name: "Gift Jar",
              version: "1.0.0",
              config: true,
            },
            { id: "clock", name: "Clock", version: "1.0.0", config: false },
          ];
        }),
      );

      expect(featureRow("Overlays")).toHaveTextContent("2 overlays");
      expect(
        page().getByRole("link", { name: "Go to Overlays" }),
      ).toHaveAttribute("href", "/overlays");
    });
  });

  describe("Paused", () => {
    const banner = () =>
      page().queryByRole("region", { name: "Tokio is paused" });

    it("asks whether Tokio is paused, and shows it until main says it resumed", async () => {
      const { user } = await renderApp();
      expect(sent(APP_EVENTS.GET_CONTROLS)).toHaveLength(1);
      expect(banner()).not.toBeInTheDocument();

      await send(APP_EVENTS_RESPONSE.CONTROLS, { paused: true });
      expect(banner()).toBeVisible();
      expect(
        within(banner()!).getByText(
          "It ignores chat TTS, alerts, song requests and game actions until you resume. The music keeps playing.",
        ),
      ).toBeVisible();

      await user.click(
        within(banner()!).getByRole("button", { name: "Resume" }),
      );
      expect(sent(APP_EVENTS.CONTROL)).toEqual([
        { action: "pause", paused: false },
      ]);
      // Main's push hides it
      expect(banner()).toBeVisible();

      await send(APP_EVENTS_RESPONSE.CONTROLS, { paused: false });
      expect(banner()).not.toBeInTheDocument();
    });
  });
});
