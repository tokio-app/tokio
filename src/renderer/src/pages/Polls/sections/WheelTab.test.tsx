import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  Platform,
  PollsData,
  WheelRun,
} from "@/common/types";
import { gift, profileReply } from "@test/fixtures";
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

const run = (overrides: Partial<WheelRun> = {}): WheelRun => ({
  id: "wheel-1",
  title: "",
  segments: [
    { text: "Push-ups", chance: 1, color: "#f43f5e" },
    { text: "Sing", chance: 1, color: "#3b82f6" },
  ],
  command: null,
  gifts: [],
  sends: [],
  reward: "",
  help: null,
  spin: null,
  waiting: 0,
  spinMs: 6000,
  resultMs: 4000,
  away: false,
  ...overrides,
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
const enabled = () =>
  ["Show wheel", "Spin", "Hide"].filter(
    (name) => !button(name).matches(":disabled"),
  );
const saved = () => sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.wheel;
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const fakeTimers = () => ({
  user: { advanceTimers: (ms: number) => vi.advanceTimersByTime(ms) },
});
const spins = () => section("Spins");
const sends = () =>
  within(spins().getByRole("group", { name: "What viewers send" }));
type User = ReturnType<typeof renderWithProviders>["user"];
const retype = async (user: User, field: Element, value: string) => {
  await user.clear(field);
  await user.type(field, value);
};

// The page's own text, not the preview's card, which can say the same
const onPage = (text: string) =>
  screen.getAllByText(text).filter((el) => !el.closest(".polls-board"));

describe("Polls' Wheel tab", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows, spins and hides, saving the setup first, and lists the results", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    await user.click(tab("Wheel"));
    expect(onPage("Hidden")).toHaveLength(1);
    expect(enabled()).toEqual(["Show wheel"]);
    expect(button("Show wheel").className).toMatch(/accent/);

    await user.type(
      section("Segments").getByRole("textbox", { name: "Segment 1" }),
      "Push-ups",
    );
    await user.click(button("Show wheel"));
    expect(
      sentEvents().filter(
        (e) =>
          e === APP_EVENTS.SET_POLLS_SETTINGS || e === APP_EVENTS.WHEEL_CONTROL,
      ),
    ).toEqual([APP_EVENTS.SET_POLLS_SETTINGS, APP_EVENTS.WHEEL_CONTROL]);

    await polls((d) => {
      d.state.wheel = run({ waiting: 3 });
      d.state.results = [
        {
          text: "Sing",
          by: { name: "Sora", picture: "", platform: "tiktok" },
          via: "gift",
          gift: 5655,
          at: new Date(2026, 11, 13, 20, 5).getTime(),
        },
        {
          text: "Push-ups",
          by: null,
          via: "button",
          gift: null,
          at: new Date(2026, 11, 13, 20, 1).getTime(),
        },
      ];
    });
    expect(onPage("On stream")).toHaveLength(1);
    expect(onPage("3 waiting")).toHaveLength(1);
    expect(enabled()).toEqual(["Show wheel", "Spin", "Hide"]);
    expect(button("Spin").className).toMatch(/accent/);
    expect(button("Show wheel").className).not.toMatch(/accent/);
    const results = within(
      section("Wheel").getByRole("group", { name: "Last results" }),
    ).getAllByRole("listitem");
    expect(results.map((row) => row.textContent)).toEqual([
      "8:05 PMSSoraTikTokGiftSing",
      "8:01 PMYouSpin buttonPush-ups",
    ]);

    await user.click(button("Spin"));
    await user.click(button("Hide"));
    expect(sent(APP_EVENTS.WHEEL_CONTROL)).toEqual([
      { action: "show" },
      { action: "spin" },
      { action: "hide" },
    ]);
  });

  it("adds segments up to 24, removes them down to 2, and saves each one's chance and color", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Wheel"));
    const segments = section("Segments");
    const texts = () => segments.getAllByRole("textbox", { name: /^Segment/ });
    const add = button("Add a segment");
    expect(texts()).toHaveLength(4);

    for (let i = 0; i < 20; i++) await user.click(add);
    expect(texts()).toHaveLength(24);
    expect(add).toBeDisabled();
    // The new segment, as Add went out of reach
    expect(texts()[23]).toHaveFocus();

    await user.click(button("Remove segment 24"));
    expect(texts()).toHaveLength(23);
    expect(button("Remove segment 23")).toHaveFocus();
    for (let i = 23; i > 2; i--)
      await user.click(button(`Remove segment ${i}`));
    expect(texts()).toHaveLength(2);
    expect(button("Remove segment 1")).toBeDisabled();

    const chance = segments.getByRole("spinbutton", {
      name: "Segment 2's chance",
    });
    expect(chance).toHaveValue(1);
    await retype(user, chance, "2.5");
    // Each starts at its place's color
    expect(
      segments.getByRole("button", { name: "Segment 2's color" }),
    ).toHaveStyle({ backgroundColor: "#3b82f6" });
    await wait(1000);
    expect(saved().segments).toEqual([
      { text: "", chance: 1, color: null },
      { text: "", chance: 2.5, color: null },
    ]);

    // More than 0, at most 100
    await retype(user, chance, "0");
    expect(chance).toHaveAttribute("aria-invalid", "true");
    await retype(user, chance, "101");
    expect(chance).toHaveAttribute("aria-invalid", "true");
  });

  it("saves a segment's color", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Wheel"));

    await user.click(
      section("Segments").getByRole("button", { name: "Segment 1's color" }),
    );
    // The picker's hex field takes the focus
    const hex = document.activeElement!;
    await retype(user, hex, "00ff00");
    await wait(1000);
    expect(saved().segments[0].color).toBe("#00ff00");
  });

  it("saves its title, times, instructions and what it does between spins", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Wheel"));
    const setup = section("Setup");
    const field = (name: string) => within(setup.getByRole("group", { name }));

    await user.type(field("Title").getByRole("textbox"), "Spin for a dare");
    const spin = field("Spin time").getByRole("spinbutton");
    expect(spin).toHaveValue(6);
    await retype(user, spin, "12");
    // 3 to 30 seconds
    await retype(user, spin, "31");
    expect(spin).toHaveAttribute("aria-invalid", "true");
    await retype(user, spin, "12");
    const result = field("Result").getByRole("spinbutton");
    expect(result).toHaveValue(4);
    await retype(user, result, "0");
    expect(result).toHaveAttribute("aria-invalid", "true");
    await retype(user, result, "8");

    // The automatic instructions show until some are typed, none without a
    // way to spin it
    const help = field("Instructions").getByRole("textbox");
    expect(help).toHaveAttribute("placeholder", "");
    await user.click(
      spins().getByRole("checkbox", { name: "Spin with a chat command" }),
    );
    expect(help).toHaveAttribute("placeholder", "Type !spin to spin");
    await user.type(help, "Chat decides");
    await user.click(
      setup.getByRole("checkbox", { name: "Only on screen while it spins" }),
    );
    await user.click(
      section("Segments").getByRole("checkbox", { name: "Remove each result" }),
    );
    await wait(1000);

    expect(saved()).toMatchObject({
      title: "Spin for a dare",
      spin_seconds: 12,
      result_seconds: 8,
      help: "Chat decides",
      show_help: true,
      only_spinning: true,
      remove: true,
    });

    // Hidden instructions can't be typed
    await user.click(field("Instructions").getByRole("checkbox"));
    expect(help).toBeDisabled();
    await wait(1000);
    expect(saved().show_help).toBe(false);
  });

  it("goes on with a spin where it is, back on its tab", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.state.wheel = run({
        spin: {
          id: "s1",
          at: 1,
          by: null,
          via: "button",
          gift: null,
          elapsed: 0,
        },
      });
    });
    await user.click(tab(/^Wheel/));
    await wait(4000);

    await user.click(tab(/^Poll/));
    await user.click(tab(/^Wheel/));

    expect(
      document.querySelector<HTMLElement>(".polls-disc")?.style.transitionDelay,
    ).toBe("-4000ms");
  });

  it("says when it's hidden between spins, and still previews it", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls((d) => {
      d.state.wheel = run({ title: "Dare", away: true });
    });
    await user.click(tab("Wheel, running"));
    expect(onPage("On stream")).toHaveLength(1);
    expect(onPage("Hidden between spins")).toHaveLength(1);
    // The page's preview keeps it in view
    expect(document.querySelector(".polls-board .polls-wheel")).not.toBeNull();

    // Something waiting is the news
    await polls((d) => {
      d.state.wheel = run({ away: true, waiting: 2 });
    });
    expect(screen.queryByText("Hidden between spins")).toBeNull();
    expect(onPage("2 waiting")).toHaveLength(1);

    await polls((d) => {
      d.state.wheel = run({ away: false });
    });
    expect(screen.queryByText("Hidden between spins")).toBeNull();
  });

  it("saves the chat command, shown only while it's on", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await user.click(tab("Wheel"));
    const group = (name: string) =>
      within(spins().getByRole("group", { name }));
    expect(spins().queryByRole("group", { name: "Command" })).toBeNull();

    await user.click(
      spins().getByRole("checkbox", { name: "Spin with a chat command" }),
    );
    const keyword = group("Command").getByRole("textbox");
    expect(keyword).toHaveValue("!spin");
    await retype(user, keyword, "!roll");
    const cooldown = group("Wait per viewer").getByRole("spinbutton");
    expect(cooldown).toHaveValue(300);
    await retype(user, cooldown, "0");
    await user.click(
      group("Who can spin").getByRole("checkbox", { name: "Moderators" }),
    );
    await wait(1000);

    expect(saved().command).toEqual({
      on: true,
      keyword: "!roll",
      cooldown: 0,
      roles: ["moderator"],
    });
  });

  it("saves what each platform's viewers send, in a tab each", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await profile(["tiktok", "twitch", "youtube", "kick"]);
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(1, "Rose"), gift(500, "Galaxy")],
    });
    await user.click(tab("Wheel"));
    expect(
      sends()
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["TikTok", "Twitch", "YouTube", "Kick"]);

    // TikTok's chosen gifts, each 1 spin to start
    const gifts = within(
      sends().getByRole("group", { name: "Gifts that spin it" }),
    );
    await user.click(gifts.getByRole("button"));
    const picker = within(screen.getByRole("dialog"));
    await user.click(picker.getByTitle("Galaxy"));
    await user.click(picker.getByRole("button", { name: "Done" }));
    const galaxy = gifts.getByRole("spinbutton", {
      name: "Spins for each Galaxy",
    });
    expect(galaxy.parentElement).toHaveTextContent("spin each");
    // Whole spins only
    await retype(user, galaxy, "1.5");
    expect(galaxy).toHaveAttribute("aria-invalid", "true");
    await retype(user, galaxy, "10");
    expect(galaxy.parentElement).toHaveTextContent("spins each");

    // The others at a rate, while on
    await user.click(sends().getByRole("tab", { name: "Twitch" }));
    expect(sends().queryByRole("spinbutton")).toBeNull();
    await user.click(sends().getByRole("checkbox", { name: "Bits spin it" }));
    const bits = sends().getByRole("spinbutton", { name: "Bits" });
    const sentence = bits.closest("p")!;
    expect(sentence).toHaveTextContent("Every Bits spin it time");
    await retype(user, bits, "1");
    await retype(
      user,
      within(sentence).getByRole("spinbutton", { name: "Spins" }),
      "2",
    );
    expect(sentence).toHaveTextContent("Every Bit spins it times");

    await user.click(sends().getByRole("tab", { name: "YouTube" }));
    await user.click(
      sends().getByRole("checkbox", { name: "Super Chats spin it" }),
    );
    await retype(
      user,
      sends().getByRole("spinbutton", { name: "Super Chat dollars" }),
      "5",
    );
    await user.click(sends().getByRole("tab", { name: "Kick" }));
    await user.click(sends().getByRole("checkbox", { name: "Kicks spin it" }));
    await wait(1000);

    expect(saved()).toMatchObject({
      tiktok: [{ gift: 500, spins: 10 }],
      twitch: { on: true, every: 1, spins: 2 },
      youtube: { on: true, every: 5, spins: 1 },
      kick: { on: true, every: 100, spins: 1 },
    });
  });

  it("matches a Twitch reward by its title, only with Twitch", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await profile(["tiktok"]);
    await user.click(tab("Wheel"));
    const reward = () =>
      spins().queryByRole("group", { name: "Twitch channel points" });
    expect(reward()).toBeNull();
    // Alone, TikTok needs no tabs
    expect(sends().queryByRole("tab")).toBeNull();

    await profile(["tiktok", "twitch"]);
    await user.type(
      within(reward()!).getByPlaceholderText("The reward's title"),
      "Spin the wheel",
    );
    await wait(1000);
    expect(saved().reward).toBe("Spin the wheel");
  });
});
