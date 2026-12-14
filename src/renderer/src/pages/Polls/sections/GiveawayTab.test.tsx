import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  GiveawayRun,
  GiveawayWinner,
  Platform,
  PollsData,
} from "@/common/types";
import { profileReply } from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Polls } from "..";

const polls = (recipe?: (data: PollsData) => void) => {
  const data: PollsData = {
    settings: PollsSettingsSchema.parse({}),
    state: { poll: null, giveaway: null, wheel: null, results: [] },
    winners: [],
  };
  recipe?.(data);
  return send(APP_EVENTS_RESPONSE.POLLS, { success: true, data });
};

const run = (overrides: Partial<GiveawayRun> = {}): GiveawayRun => ({
  id: "giveaway-1",
  prize: "A game key",
  keyword: "!join",
  phase: "open",
  entrants: 12,
  names: [],
  winners: [],
  draw: "roll",
  drawId: null,
  drawn: [],
  elapsed: 0,
  remaining: 30_000,
  ...overrides,
});

const WINNERS = [
  { name: "Sora", picture: "", platform: "tiktok" as const },
  { name: "Kai", picture: "", platform: "twitch" as const },
];

const past = (
  name: string,
  platform: Platform,
  at: number,
): GiveawayWinner => ({
  name,
  handle: name.toLowerCase(),
  picture: "",
  platform,
  prize: "A game key",
  at,
});

const profile = (platforms: Platform[]) =>
  send(
    APP_EVENTS_RESPONSE.GET_PROFILE,
    profileReply((p) => {
      p.platforms = platforms;
    }),
  );

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const button = (name: string) => screen.getByRole("button", { name });
const CONTROLS = [
  "Open entries",
  "Close entries",
  "Draw winners",
  "Cancel",
  "Hide",
];
const enabled = () =>
  CONTROLS.filter((name) => {
    const shown = screen.queryByRole("button", { name });
    return shown && !shown.matches(":disabled");
  });
const saved = () =>
  sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.giveaway;
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const fakeTimers = () => ({
  user: { advanceTimers: (ms: number) => vi.advanceTimersByTime(ms) },
});
const field = (name: string) =>
  within(section("Setup").getByRole("group", { name }));
const roles = () =>
  field("Who can join")
    .getAllByRole("checkbox")
    .map((box) => box.closest("label")!.textContent);

// The page's own text, not the preview's card, which can say the same
const onPage = (text: string) =>
  screen.getAllByText(text).filter((el) => !el.closest(".polls-board"));

describe("Polls' Giveaway tab", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks the Giveaway and Wheel tabs while they run", async () => {
    renderWithProviders(<Polls />);
    await polls();
    expect(tab("Giveaway")).toHaveAccessibleName("Giveaway");
    expect(tab("Wheel")).toHaveAccessibleName("Wheel");

    await polls((d) => {
      d.state.giveaway = run({ phase: "closed" });
      d.state.wheel = {
        id: "wheel-1",
        segments: [],
        command: null,
        gifts: [],
        sends: [],
        reward: "",
        spin: null,
        waiting: 0,
      };
    });
    expect(tab("Giveaway, running")).toBeInTheDocument();
    expect(tab("Wheel, running")).toBeInTheDocument();

    // Drawn, its winners only show
    await polls((d) => {
      d.state.giveaway = run({ phase: "drawn", winners: WINNERS });
    });
    expect(tab("Giveaway")).toHaveAccessibleName("Giveaway");
    expect(tab("Wheel")).toHaveAccessibleName("Wheel");
  });

  it("opens, closes, draws and hides, saving the setup first", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Giveaway"));
    expect(onPage("Not running")).toHaveLength(1);
    expect(enabled()).toEqual(["Open entries"]);
    expect(button("Open entries").className).toMatch(/accent/);

    await user.type(field("Prize").getByRole("textbox"), "A game key");
    await user.click(button("Open entries"));
    expect(
      sentEvents().filter(
        (e) =>
          e === APP_EVENTS.SET_POLLS_SETTINGS ||
          e === APP_EVENTS.GIVEAWAY_CONTROL,
      ),
    ).toEqual([APP_EVENTS.SET_POLLS_SETTINGS, APP_EVENTS.GIVEAWAY_CONTROL]);

    await polls((d) => {
      d.state.giveaway = run();
    });
    expect(onPage("Taking entries")).toHaveLength(1);
    expect(onPage("12 entered")).toHaveLength(1);
    // Taking entries, drawing is the next step
    expect(button("Draw winners").className).toMatch(/accent/);
    expect(button("Open entries").className).not.toMatch(/accent/);
    expect(screen.getByRole("timer")).toHaveTextContent("0:30");
    await wait(2000);
    expect(screen.getByRole("timer")).toHaveTextContent("0:28");
    expect(enabled()).toEqual([
      "Open entries",
      "Close entries",
      "Draw winners",
      "Cancel",
    ]);
    await user.click(button("Close entries"));

    // Closed, drawing is the next step
    await polls((d) => {
      d.state.giveaway = run({ phase: "closed", remaining: null });
    });
    expect(onPage("Entries closed")).toHaveLength(1);
    expect(screen.queryByRole("timer")).toBeNull();
    expect(button("Draw winners").className).toMatch(/accent/);
    expect(button("Open entries").className).not.toMatch(/accent/);
    await user.click(button("Draw winners"));

    await polls((d) => {
      d.state.giveaway = run({ phase: "drawing", winners: WINNERS });
    });
    expect(onPage("Drawing")).toHaveLength(1);
    expect(button("Redraw Kai")).toBeDisabled();

    await polls((d) => {
      d.state.giveaway = run({ phase: "drawn", winners: WINNERS });
    });
    expect(onPage("Drawn")).toHaveLength(1);
    expect(enabled()).toEqual(["Open entries", "Hide"]);
    const drawn = within(screen.getByRole("list", { name: "Winners" }));
    expect(drawn.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "SSoraTikTok Redraw",
      "KKaiTwitch Redraw",
    ]);
    expect(drawn.getByTitle("Twitch")).toBeInTheDocument();
    await user.click(button("Redraw Kai"));
    await user.click(button("Hide"));

    expect(sent(APP_EVENTS.GIVEAWAY_CONTROL)).toEqual([
      { action: "open" },
      { action: "close" },
      { action: "draw" },
      { action: "redraw", winner: 1 },
      { action: "cancel" },
    ]);
  });

  it("saves the setup as it changes", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Giveaway"));

    await user.type(field("Prize").getByRole("textbox"), "Skin");
    const keyword = field("Keyword to join").getByRole("textbox");
    expect(keyword).toHaveValue("!join");
    await user.clear(keyword);
    await user.type(keyword, "!enter");
    await user.click(
      field("Who can join").getByRole("checkbox", { name: "Followers" }),
    );
    const seconds = field("Entry time").getByRole("spinbutton");
    // Until they're closed by default
    expect(seconds).toBeDisabled();
    await user.click(
      field("Entry time").getByRole("checkbox", { name: "Until I close them" }),
    );
    expect(seconds).toHaveValue(60);
    await user.clear(seconds);
    await user.type(seconds, "90");
    const winners = field("Winners").getByRole("spinbutton");
    await user.clear(winners);
    await user.type(winners, "3");
    await user.click(
      field("The draw").getByRole("radio", { name: "A wheel of entrants" }),
    );
    await wait(1000);

    expect(saved()).toEqual({
      prize: "Skin",
      keyword: "!enter",
      roles: ["follower"],
      seconds: 90,
      winners: 3,
      draw: "wheel",
    });

    // 1 to 10 winners
    await user.clear(winners);
    await user.type(winners, "11");
    expect(winners).toHaveAttribute("aria-invalid", "true");
  });

  it("offers the roles the profile's platforms say", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls((d) => {
      d.settings.giveaway.roles = ["vip"];
    });
    await user.click(tab("Giveaway"));

    // TikTok alone: no VIPs, but the one saved stays to clear
    await profile(["tiktok"]);
    expect(roles()).toEqual(["Followers", "Moderators", "Super Fans", "VIPs"]);
    expect(
      field("Who can join").getByText("None checked: any viewer."),
    ).toBeVisible();

    await profile(["twitch", "youtube"]);
    expect(roles()).toEqual(["Moderators", "Subscribers and members", "VIPs"]);

    await polls();
    await profile(["youtube"]);
    expect(roles()).toEqual(["Moderators", "Members"]);
  });

  it("lists past winners and clears them after asking", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    await user.click(tab("Giveaway"));
    const winners = () => section("Past winners");
    expect(winners().getByText("No winners yet.")).toBeVisible();
    expect(button("Clear winners")).toBeDisabled();

    await polls((d) => {
      d.winners = [
        past("Sora", "tiktok", new Date(2026, 11, 13, 20, 5).getTime()),
        {
          ...past("", "kick", new Date(2026, 11, 6, 19).getTime()),
          handle: "kai",
        },
      ];
    });
    const rows = within(
      winners().getByRole("list", { name: "Past winners" }),
    ).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Dec 13, 2026, 8:05 PMSSoraTikTokA game key",
      // The handle without a name
      "Dec 6, 2026, 7:00 PMKkaiKickA game key",
    ]);
    expect(within(rows[1]).getByTitle("Kick")).toBeInTheDocument();

    await user.click(button("Clear winners"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Clear winners?")).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Clear winners" }));
    expect(sent(APP_EVENTS.CLEAR_WINNERS)).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the giveaway and the wheel in Spanish", async () => {
    history.replaceState(null, "", "?lang=es-419");
    try {
      const { user } = renderWithProviders(<Polls />);
      await polls((d) => {
        d.state.giveaway = run({ entrants: 1 });
        d.settings.wheel.twitch.on = true;
      });
      await profile(["tiktok", "twitch"]);
      await user.click(tab("Sorteo, en curso"));

      expect(screen.getByText("Inscripciones abiertas")).toBeInTheDocument();
      expect(onPage("1 participante")).toHaveLength(1);
      expect(button("Cerrar inscripciones")).toBeEnabled();
      expect(
        section("Configuración").getByRole("group", {
          name: "Quién puede participar",
        }),
      ).toHaveTextContent(
        /^Quién puede participarSeguidoresModeradoresSuper Fans y suscriptoresVIPsSin marcar: cualquier espectador\.$/,
      );
      expect(
        section("Ganadores anteriores").getByText("Todavía no hay ganadores."),
      ).toBeVisible();

      await user.click(tab("Ruleta"));
      expect(button("Mostrar ruleta")).toBeEnabled();
      expect(section("Segmentos").getAllByRole("textbox")).toHaveLength(4);
      await user.click(section("Giros").getByRole("tab", { name: "Twitch" }));
      const rate = section("Giros").getByRole("spinbutton", {
        name: "Bits",
      });
      expect(rate.closest("p")).toHaveTextContent("Cada Bits la giran vez");
    } finally {
      history.replaceState(null, "", "/");
    }
  });
});
