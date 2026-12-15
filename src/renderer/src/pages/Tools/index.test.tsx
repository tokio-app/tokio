import { sampleGiveawayRun, sampleWheelRun } from "@/common/polls/view";
import { PollsSettingsSchema, TestOverlay } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  Fan,
  GiveawayRun,
  PollRun,
  TimerData,
  WheelRun,
} from "@/common/types";
import {
  failure,
  fan,
  liveSummary,
  profileReply,
  studioOverlay,
  timerReply,
} from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderApp } from "@test/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const OCT_31 = new Date(2026, 9, 31, 20).getTime();
const OCT_24 = new Date(2026, 9, 24, 20).getTime();

const CLOCK: TestOverlay = { id: "4f9c2a", name: "Clock" };

const timer = (recipe?: (data: TimerData) => void) =>
  send(APP_EVENTS_RESPONSE.TIMER, timerReply(recipe));
const polls = (poll: PollRun | null) =>
  send(APP_EVENTS_RESPONSE.POLLS, {
    success: true,
    data: {
      settings: PollsSettingsSchema.parse({}),
      state: { poll, giveaway: null, wheel: null, results: [] },
      winners: [],
    },
  });
const lives = (...data: ReturnType<typeof liveSummary>[]) =>
  send(APP_EVENTS_RESPONSE.LIVES, {
    data: { lives: data, gifters: [], subGifters: [] },
  });
const fans = (...data: Fan[]) => send(APP_EVENTS_RESPONSE.FANS, { data });
const testOverlays = (...data: TestOverlay[]) =>
  send(APP_EVENTS_RESPONSE.GET_TEST_OVERLAYS, { success: true, data });

const page = () => within(screen.getByRole("main"));
// A tool's row, a link named by the tool
const row = (name: string) => page().getByRole("link", { name });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("Tools", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists the tools in order, each a link to its page", async () => {
    await renderApp("/tools");
    const names = [
      "Countdown",
      "Polls and giveaways",
      "Overlay Studio",
      "LIVE history",
      "Fans",
      "Test overlays",
    ];

    const links = page().getAllByRole("link");
    expect(links).toEqual(names.map(row));
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/tools/timer",
      "/tools/polls",
      "/tools/studio",
      "/tools/coin-stats",
      "/tools/fans",
      "/tools/test-overlays",
    ]);
    expect(row("Countdown")).toHaveAccessibleDescription(
      "A countdown viewers add time to.",
    );
  });

  it("asks main for what each tool holds", async () => {
    await renderApp("/tools");

    expect(sent(APP_EVENTS.GET_TIMER)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_POLLS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_STUDIO)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_LIVES)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_FANS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_TEST_OVERLAYS)).toHaveLength(1);
  });

  it("shows nothing on the right until main sends it", async () => {
    await renderApp("/tools");

    expect(row("Countdown")).toHaveTextContent(
      /^CountdownA countdown viewers add time to\.$/,
    );
    expect(row("Fans")).toHaveTextContent(
      /^FansYour TikTok fan club, and your subscribers and members on other platforms\.$/,
    );
  });

  it("shows each tool's value", async () => {
    await renderApp("/tools");

    await timer();
    await lives(
      liveSummary(OCT_31, { coins: 1234 }),
      liveSummary(OCT_24, { coins: 50 }),
    );
    await fans(fan("Jules", 32), fan("Sofi", 28));
    await testOverlays(CLOCK);

    expect(row("Countdown")).toHaveAccessibleDescription(
      "A countdown viewers add time to. 01:00:00 Ready",
    );
    expect(row("LIVE history")).toHaveAccessibleDescription(
      "Every LIVE, what viewers sent on each platform and who sent the most. 2 LIVEs",
    );
    expect(row("Fans")).toHaveAccessibleDescription(
      "Your TikTok fan club, and your subscribers and members on other platforms. 2 fans",
    );
    expect(row("Test overlays")).toHaveAccessibleDescription(
      "Send test events to an overlay you're building. 1 test overlay",
    );
  });

  it("counts one LIVE, one fan, and no test overlays", async () => {
    await renderApp("/tools");

    await lives(liveSummary(OCT_31, { coins: 1 }));
    await fans(fan("Jules", 32));
    await testOverlays();

    expect(within(row("LIVE history")).getByText("LIVE")).toBeVisible();
    expect(within(row("Fans")).getByText("fan")).toBeVisible();
    expect(within(row("Test overlays")).getByText("0")).toBeVisible();
    expect(
      within(row("Test overlays")).getByText("test overlays"),
    ).toBeVisible();
  });

  it("counts the studio overlays, keeping the count when a reply fails", async () => {
    await renderApp("/tools");

    await send(APP_EVENTS_RESPONSE.STUDIO, {
      success: true,
      data: [studioOverlay("Main scene"), studioOverlay("Just chatting")],
    });
    expect(row("Overlay Studio")).toHaveAccessibleDescription(
      "Build your own overlays that react to your LIVE. 2 overlays",
    );

    await send(APP_EVENTS_RESPONSE.STUDIO, failure());
    expect(within(row("Overlay Studio")).getByText("2")).toBeVisible();

    await send(APP_EVENTS_RESPONSE.STUDIO, {
      success: true,
      data: [studioOverlay("Main scene")],
    });
    expect(within(row("Overlay Studio")).getByText("overlay")).toBeVisible();
  });

  it("counts no LIVEs before the first ends", async () => {
    await renderApp("/tools");

    await lives();

    expect(row("LIVE history")).toHaveAccessibleDescription(
      "Every LIVE, what viewers sent on each platform and who sent the most. 0 LIVEs",
    );
  });

  it("ticks the time left only while the timer runs", async () => {
    vi.useFakeTimers();
    await renderApp("/tools");
    const clock = () => within(row("Countdown"));

    await timer((t) => {
      t.state = { status: "running", remaining: 10_000 };
    });
    expect(clock().getByText("00:00:10")).toBeVisible();
    expect(clock().getByText("Running")).toBeVisible();
    await wait(1000);
    expect(clock().getByText("00:00:09")).toBeVisible();

    await timer((t) => {
      t.state = { status: "paused", remaining: 8_500 };
    });
    await wait(5000);
    expect(clock().getByText("00:00:09")).toBeVisible();
    expect(clock().getByText("Paused, still adding time")).toBeVisible();
  });

  it("shows the poll's votes, live while it runs", async () => {
    await renderApp("/tools");
    const poll = (ended: boolean): PollRun => ({
      id: "run-1",
      question: "Which game next?",
      modes: { tiktok: "chat", twitch: "chat", youtube: "chat", kick: "chat" },
      help: null,
      tiktok: "coins",
      tiktokGifts: [],
      options: [
        { text: "Minecraft", gifts: [], color: null, count: 1200 },
        { text: "Roblox", gifts: [], color: null, count: 34 },
      ],
      sort: false,
      remaining: ended ? null : 42_000,
      ended,
    });

    await polls(null);
    expect(row("Polls and giveaways")).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. Nothing running",
    );
    expect(row("Polls and giveaways").className).not.toMatch(/tool_live/);

    await polls(poll(false));
    expect(row("Polls and giveaways")).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. 1,234 votes so far",
    );
    expect(row("Polls and giveaways").className).toMatch(/tool_live/);

    await polls(poll(true));
    expect(row("Polls and giveaways")).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. 1,234 votes, poll ended",
    );
    expect(row("Polls and giveaways").className).not.toMatch(/tool_live/);
  });

  it("shows a giveaway's entrants or the wheel while no poll runs", async () => {
    await renderApp("/tools");
    const settings = PollsSettingsSchema.parse({});
    const push = (giveaway: GiveawayRun | null, wheel: WheelRun | null) =>
      send(APP_EVENTS_RESPONSE.POLLS, {
        success: true,
        data: {
          settings,
          state: { poll: null, giveaway, wheel, results: [] },
          winners: [],
        },
      });
    const giveaway = (phase: GiveawayRun["phase"]): GiveawayRun => ({
      ...sampleGiveawayRun(settings.giveaway, "en"),
      phase,
      entrants: 1500,
    });
    const wheel = sampleWheelRun(settings.wheel, "en");
    const polls = row("Polls and giveaways");

    await push(giveaway("open"), wheel);
    expect(polls).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. 1,500 entered so far",
    );
    expect(polls.className).toMatch(/tool_live/);

    await push(giveaway("closed"), null);
    expect(polls).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. 1,500 entered, entries closed",
    );
    expect(polls.className).not.toMatch(/tool_live/);

    await push(null, wheel);
    expect(polls).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. Wheel on stream",
    );
    expect(polls.className).toMatch(/tool_live/);

    // A drawn giveaway stays on stream, but the wheel beside it takes spins
    await push(giveaway("drawn"), wheel);
    expect(polls).toHaveAccessibleDescription(
      "Polls, giveaways and a wheel. Wheel on stream",
    );
    expect(polls.className).toMatch(/tool_live/);
  });

  it("warms the timer's row only while it runs", async () => {
    await renderApp("/tools");

    await timer();
    expect(row("Countdown").className).not.toMatch(/tool_live/);

    await timer((t) => {
      t.state = { status: "running", remaining: 10_000 };
    });
    expect(row("Countdown").className).toMatch(/tool_live/);
    expect(row("LIVE history").className).not.toMatch(/tool_live/);
  });

  it("shows the starting time while idle", async () => {
    await renderApp("/tools");

    await timer((t) => {
      t.settings.start = 90;
      t.state = { status: "idle", remaining: 60 * 60_000 };
    });

    expect(within(row("Countdown")).getByText("01:30:00")).toBeVisible();
  });

  it("asks for the LIVEs and the fans again when the profile changes", async () => {
    await renderApp("/tools");
    await lives(liveSummary(OCT_31, { coins: 1234 }));

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, { success: false });
    expect(sent(APP_EVENTS.GET_LIVES)).toHaveLength(1);

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
    expect(sent(APP_EVENTS.GET_LIVES)).toHaveLength(2);
    expect(sent(APP_EVENTS.GET_FANS)).toHaveLength(2);

    await lives();
    expect(within(row("LIVE history")).getByText("0")).toBeVisible();
  });

  it.each([
    ["Countdown", "/tools/timer"],
    ["Overlay Studio", "/tools/studio"],
    ["LIVE history", "/tools/coin-stats"],
    ["Fans", "/tools/fans"],
    ["Test overlays", "/tools/test-overlays"],
  ])("opens %s", async (name, path) => {
    const { user, router } = await renderApp("/tools");

    await user.click(row(name));

    await waitFor(() => expect(router.state.location.pathname).toBe(path));
  });
});
