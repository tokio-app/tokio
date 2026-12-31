import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  Platform,
  PollRun,
  PollsData,
} from "@/common/types";
import { getOverlayURL, POLLS_PATH } from "@/common/util";
import { failure, gift, profileReply, settingsReply } from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { inList, section } from "@test/queries";
import { renderApp, renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Polls } from ".";

const polls = (recipe?: (data: PollsData) => void) => {
  const data: PollsData = {
    settings: PollsSettingsSchema.parse({}),
    state: { poll: null, giveaway: null, wheel: null, results: [] },
    winners: [],
  };
  recipe?.(data);
  return send(APP_EVENTS_RESPONSE.POLLS, { success: true, data });
};

const run = (overrides: Partial<PollRun> = {}): PollRun => ({
  id: "run-1",
  question: "Which game next?",
  modes: { tiktok: "chat", twitch: "chat", youtube: "chat", kick: "chat" },
  help: null,
  tiktok: "coins",
  tiktokGifts: [],
  options: [
    { text: "Minecraft", gifts: [], color: null, count: 12 },
    { text: "Roblox", gifts: [], color: null, count: 5 },
  ],
  sort: false,
  remaining: 42_000,
  ended: false,
  ...overrides,
});

const profile = (platforms: Platform[]) =>
  send(
    APP_EVENTS_RESPONSE.GET_PROFILE,
    profileReply((p) => {
      p.platforms = platforms;
    }),
  );

const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const enabled = () =>
  ["Start poll", "End now", "Cancel", "Hide"].filter((name) => {
    const shown = screen.queryByRole("button", { name });
    return shown && !shown.matches(":disabled");
  });
const saved = () => sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll;
// A payment's two fields in the Setup section, named by what it is
const amount = (unit: string) =>
  section("Setup").getByRole<HTMLInputElement>("spinbutton", { name: unit });
const sentence = (unit: string) => amount(unit).closest("p")!;
const votesFor = (unit: string) =>
  within(sentence(unit)).getByRole<HTMLInputElement>("spinbutton", {
    name: "Votes",
  });
const rate = (unit: string) =>
  [amount(unit), votesFor(unit)].map((field) => Number(field.value));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const votes = () =>
  within(section("Setup").getByRole("group", { name: "How viewers vote" }));
const ALL: Platform[] = ["tiktok", "twitch", "youtube", "kick"];
// Picks gifts in the picker a field opens, then Done
const pickGifts = async (
  user: ReturnType<typeof renderWithProviders>["user"],
  field: HTMLElement,
  ...names: string[]
) => {
  await user.click(field);
  const picker = within(screen.getByRole("dialog"));
  for (const name of names) await user.click(picker.getByTitle(name));
  await user.click(picker.getByRole("button", { name: "Done" }));
};
const fakeTimers = () => ({
  user: { advanceTimers: (ms: number) => vi.advanceTimersByTime(ms) },
});

describe("Polls", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows its header and URL, and a loader until main sends the polls", async () => {
    renderWithProviders(<Polls />);

    expect(sentEvents()).toContain(APP_EVENTS.GET_POLLS);
    const header = section("Polls and giveaways");
    expect(header.getByText("Polls, giveaways and a wheel.")).toBeVisible();
    expect(
      header.getByRole("button", { name: "Back to Tools" }),
    ).toBeInTheDocument();
    expect(header.getByTitle("Copy the polls overlay's URL")).toHaveTextContent(
      getOverlayURL(POLLS_PATH),
    );
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();

    await polls();

    expect(screen.queryByRole("status", { name: "Loading" })).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Poll",
      "Giveaway",
      "Wheel",
      "Look",
    ]);
    expect(tab("Poll")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Poll");
    expect(sent(APP_EVENTS.GET_GIFTS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
  });

  it("opens from Tools' route", async () => {
    await renderApp("/tools/polls");

    expect(
      screen.getByRole("heading", { name: /Polls and giveaways/ }),
    ).toBeInTheDocument();
  });

  it("saves the setup as it changes", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const setup = section("Setup");

    await user.type(
      within(setup.getByRole("group", { name: "Question" })).getByRole(
        "textbox",
      ),
      "Which game?",
    );
    await user.type(setup.getByRole("textbox", { name: "Option 1" }), "Yes");
    await wait(1000);

    const saved = sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll;
    expect(saved.question).toBe("Which game?");
    expect(saved.options[0].text).toBe("Yes");
  });

  it("saves each platform's way to vote, in a tab each", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    await profile(["kick", "tiktok", "youtube"]);
    const tabs = () =>
      votes()
        .queryAllByRole("tab")
        .map((t) => t.textContent);
    const radio = (name: RegExp) => votes().queryByRole("radio", { name });

    // In PLATFORMS order, TikTok's first
    expect(tabs()).toEqual(["TikTok", "YouTube", "Kick"]);
    expect(votes().getByRole("tab", { name: "TikTok" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(radio(/Typing its number/)).toBeChecked();
    expect(votes().getByRole("tabpanel")).toHaveTextContent(
      "Sending gifts adds votes",
    );
    // Sending only is TikTok's
    expect(radio(/Sending only/)).toBeInTheDocument();
    await user.click(radio(/Typing and sending/)!);

    await user.click(votes().getByRole("tab", { name: "Kick" }));
    expect(votes().getByRole("tabpanel")).toHaveAccessibleName("Kick");
    expect(radio(/Sending only/)).toBeNull();
    expect(radio(/Typing its number/)).toBeChecked();
    expect(votes().getByRole("tabpanel")).toHaveTextContent(
      "Sending Kicks adds votes",
    );
    await user.click(radio(/Typing and sending/)!);
    await wait(1000);
    expect(saved()).toMatchObject({
      tiktok: { mode: "both" },
      youtube: { mode: "chat" },
      kick: { mode: "both" },
    });

    // A platform the profile drops takes its tab, and the picked one, along
    await profile(["twitch", "tiktok"]);
    expect(tabs()).toEqual(["TikTok", "Twitch"]);
    expect(votes().getByRole("tabpanel")).toHaveAccessibleName("TikTok");

    // Alone, a platform needs no tab
    await profile(["youtube"]);
    expect(tabs()).toEqual([]);
    expect(votes().getByText("Sending Super Chats adds votes")).toBeVisible();
  });

  it("asks viewers to type when only typing counts", async () => {
    renderWithProviders(<Polls />);
    await polls();

    expect(document.querySelector(".polls-help")!.textContent).toBe(
      "Type the number to vote",
    );
  });

  it("tells viewers where to send gifts and where to type", async () => {
    renderWithProviders(<Polls />);
    await polls((d) => {
      d.settings.poll.tiktok.mode = "gifts";
    });
    const help = () => document.querySelector(".polls-help")!.textContent;
    expect(help()).toBe("Send an option's gift to vote");

    await profile(["tiktok", "twitch"]);
    expect(help()).toBe(
      "Send an option's gift on TikTok, or type the number on Twitch",
    );
  });

  it("saves what each platform's sending adds", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      for (const platform of ALL) d.settings.poll[platform].mode = "both";
    });
    await profile(ALL);
    const type = async (unit: string, every: string, votes: string) => {
      for (const [field, value] of [
        [amount(unit), every],
        [votesFor(unit), votes],
      ] as const) {
        await user.clear(field);
        await user.type(field, value);
      }
    };

    await type("Coins", "10", "2");
    await user.click(section("Setup").getByRole("tab", { name: "Twitch" }));
    await type("Bits", "100", "1");
    // The words follow the numbers
    expect(sentence("Bits")).toHaveTextContent("Every Bits are worth vote");
    await user.click(section("Setup").getByRole("tab", { name: "YouTube" }));
    await type("Super Chat dollars", "1", "0.5");
    await user.click(section("Setup").getByRole("tab", { name: "Kick" }));
    await type("Kicks", "2.5", "0");
    await wait(1000);

    expect(saved()).toMatchObject({
      tiktok: { rate: { every: 10, votes: 2 } },
      twitch: { rate: { every: 100, votes: 1 } },
      youtube: { rate: { every: 1, votes: 0.5 } },
      kick: { rate: { every: 2.5, votes: 0 } },
    });

    // An amount must be more than 0
    await user.clear(amount("Kicks"));
    await user.type(amount("Kicks"), "0");
    expect(amount("Kicks")).toHaveAttribute("aria-invalid", "true");
    await wait(1000);
    expect(saved().kick.rate.every).toBe(2.5);
  });

  it("starts each rate at about a cent a vote, shown only while sending adds", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    await profile(["youtube"]);
    expect(
      section("Setup").queryByRole("spinbutton", {
        name: "Super Chat dollars",
      }),
    ).toBeNull();

    await user.click(
      votes().getByRole("radio", { name: /Typing and sending/ }),
    );

    expect(rate("Super Chat dollars")).toEqual([1, 100]);
    expect(sentence("Super Chat dollars")).toHaveTextContent(
      "Every Super Chat dollar is worth votes",
    );
  });

  it("saves what adds votes on TikTok, the coin rate only for coins", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.tiktok.mode = "both";
    });
    const coins = () =>
      section("Setup").queryByRole("spinbutton", { name: "Coins" });
    const chosen = () =>
      section("Setup").queryByRole("group", { name: "The gifts that count" });
    expect(votes().getByRole("radio", { name: /^Coins/ })).toBeChecked();
    expect(rate("Coins")).toEqual([1, 1]);
    expect(sentence("Coins")).toHaveTextContent("Every coin is worth vote");
    expect(chosen()).toBeNull();

    await user.click(votes().getByRole("radio", { name: /Chosen gifts/ }));
    await wait(1000);
    expect(saved().tiktok.counts).toBe("chosen");
    expect(coins()).toBeNull();
    expect(chosen()).toBeInTheDocument();

    // Back to the setup main holds, which needs no save
    await user.click(votes().getByRole("radio", { name: /^Coins/ }));
    expect(coins()).toBeInTheDocument();
    expect(chosen()).toBeNull();
  });

  it("chooses TikTok's gifts, each starting at 1 vote", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.tiktok.mode = "both";
      d.settings.poll.tiktok.counts = "chosen";
    });
    // The tabs ask for the gifts once main sent the polls
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(1, "Rose"), gift(500, "Galaxy")],
    });
    const group = () =>
      within(
        section("Setup").getByRole("group", { name: "The gifts that count" }),
      );
    // "Select gifts...", then what's chosen ("2 gifts")
    const field = () => group().getByRole("button");
    const votesFor = (name: string) =>
      group().getByRole<HTMLInputElement>("spinbutton", {
        name: `Votes for each ${name}`,
      });

    await pickGifts(user, field(), "Rose", "Galaxy");
    await wait(1000);
    expect(saved().tiktok.chosen).toEqual([
      { gift: 1, votes: 1 },
      { gift: 500, votes: 1 },
    ]);
    expect(group().getByText("Galaxy")).toBeVisible();
    expect(group().getByText("500 coins")).toBeVisible();
    expect(votesFor("Galaxy").parentElement).toHaveTextContent("vote each");

    await user.clear(votesFor("Galaxy"));
    await user.type(votesFor("Galaxy"), "100");
    await wait(1000);
    expect(saved().tiktok.chosen[1]).toEqual({ gift: 500, votes: 100 });
    expect(votesFor("Galaxy").parentElement).toHaveTextContent("votes each");

    // A gift taken off leaves the others' votes alone
    await pickGifts(user, field(), "Rose");
    await wait(1000);
    expect(saved().tiktok.chosen).toEqual([{ gift: 500, votes: 100 }]);
    expect(group().queryByText("Rose")).toBeNull();
  });

  it("gives each option its gifts while TikTok sends only", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.tiktok.mode = "gifts";
      d.settings.poll.options[0].text = "Minecraft";
    });
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(1, "Rose"), gift(500, "Galaxy")],
    });
    // Each by its name, a blank one as "Option 2"
    const option = (name: string) =>
      within(section("Setup").getByRole("group", { name }));

    expect(option("Option 2").getByRole("button")).toHaveTextContent(
      "Select gifts...",
    );
    await pickGifts(
      user,
      option("Minecraft").getByRole("button"),
      "Rose",
      "Galaxy",
    );
    const galaxy = option("Minecraft").getByRole("spinbutton", {
      name: "Votes for each Galaxy for option 1",
    });
    await user.clear(galaxy);
    await user.type(galaxy, "50");
    await wait(1000);
    expect(saved().options[0].gifts).toEqual([
      { gift: 1, votes: 1 },
      { gift: 500, votes: 50 },
    ]);

    // Typing and sending adds to the number typed instead
    await user.click(
      votes().getByRole("radio", { name: /Typing and sending/ }),
    );
    expect(
      section("Setup").queryByRole("group", { name: "Each option's gifts" }),
    ).toBeNull();
  });

  it("names the ways to vote in Spanish", async () => {
    history.replaceState(null, "", "?lang=es-419");
    try {
      renderWithProviders(<Polls />);
      await polls((d) => {
        d.settings.poll.tiktok.mode = "gifts";
        d.settings.poll.options[0].gifts = [{ gift: 5655, votes: 2 }];
      });
      await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(5655, "Rose")] });
      const setup = section("Configuración");

      expect(setup.getByRole("radio", { name: /Solo enviando/ })).toBeChecked();
      expect(
        setup.getByText("Los regalos de cada opción votan por ella"),
      ).toBeVisible();
      expect(
        setup.getByRole("group", { name: "Los regalos de cada opción" }),
      ).toBeVisible();
      const votes = setup.getByRole("spinbutton", {
        name: "Votos por cada Rose para la opción 1",
      });
      expect(votes).toHaveValue(2);
      expect(votes.parentElement).toHaveTextContent("votos cada uno");
    } finally {
      history.replaceState(null, "", "/");
    }
  });

  it("writes or hides the instructions, the automatic ones while empty", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const group = within(
      section("Setup").getByRole("group", { name: "Instructions" }),
    );
    const field = group.getByRole("textbox");
    const help = () => document.querySelector<HTMLElement>(".polls-help")!;
    expect(field).toHaveAttribute("placeholder", "Type the number to vote");

    await user.type(field, "Vote now!");
    await wait(1000);
    expect(saved().help).toBe("Vote now!");
    expect(help().textContent).toBe("Vote now!");

    await user.click(group.getByRole("checkbox", { name: "Hide them" }));
    await wait(1000);
    expect(saved().show_help).toBe(false);
    expect(field).toBeDisabled();
    expect(help().hidden).toBe(true);
  });

  it("gives each option its color, puts the leader on top, and times the result", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const setup = section("Setup");
    const swatch = (number: number) =>
      setup.queryByRole("button", { name: `Option ${number}'s color` });
    expect(swatch(1)).toBeNull();

    await user.click(setup.getByRole("checkbox", { name: "A color each" }));
    // Each starts at its place's color
    expect(swatch(1)).toHaveStyle({ backgroundColor: "#f43f5e" });
    expect(swatch(2)).toHaveStyle({ backgroundColor: "#3b82f6" });
    await user.click(setup.getByRole("checkbox", { name: "Leader on top" }));
    const result = within(setup.getByRole("group", { name: "Result" }));
    const seconds = result.getByRole("spinbutton");
    expect(seconds).toHaveValue(20);
    await user.clear(seconds);
    await user.type(seconds, "45");
    await wait(1000);
    expect(saved()).toMatchObject({
      option_colors: true,
      sort: true,
      result_seconds: 45,
    });

    await user.click(result.getByRole("checkbox", { name: "Until I hide it" }));
    expect(seconds).toBeDisabled();
    await wait(1000);
    expect(saved().result_seconds).toBe(0);
  });

  it("adds options up to six and removes them down to two", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    const setup = section("Setup");
    const add = button("Add an option");
    const options = () => setup.getAllByRole("textbox", { name: /^Option/ });
    expect(button("Remove option 1")).toBeDisabled();

    for (let i = 0; i < 4; i++) await user.click(add);
    expect(options()).toHaveLength(6);
    expect(add).toBeDisabled();
    // The new option, as Add went out of reach
    expect(options()[5]).toHaveFocus();

    await user.click(button("Remove option 6"));
    expect(options()).toHaveLength(5);
    expect(add).toBeEnabled();
    expect(button("Remove option 5")).toHaveFocus();
  });

  it("runs until it's ended with its time checked off", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const time = within(section("Setup").getByRole("group", { name: "Time" }));
    const seconds = time.getByRole("spinbutton");
    expect(seconds).toHaveValue(60);

    await user.click(time.getByRole("checkbox", { name: "Until I end it" }));
    expect(seconds).toBeDisabled();
    await wait(1000);
    expect(
      sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll.seconds,
    ).toBe(0);

    // Main's echo
    await polls((d) => {
      d.settings.poll.seconds = 0;
    });
    await user.click(time.getByRole("checkbox", { name: "Until I end it" }));
    await wait(1000);
    expect(
      sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll.seconds,
    ).toBe(60);
  });

  it("saves the setup being typed before the controls", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();

    await user.type(
      section("Setup").getByRole("textbox", { name: "Option 2" }),
      "No",
    );
    await user.click(button("Start poll"));

    expect(
      sentEvents().filter(
        (e) =>
          e === APP_EVENTS.SET_POLLS_SETTINGS || e === APP_EVENTS.POLL_CONTROL,
      ),
    ).toEqual([APP_EVENTS.SET_POLLS_SETTINGS, APP_EVENTS.POLL_CONTROL]);
    expect(sent(APP_EVENTS.POLL_CONTROL)).toEqual([{ action: "start" }]);

    await polls((d) => {
      d.state.poll = run();
    });
    await user.click(button("End now"));
    await user.click(button("Cancel"));
    expect(sent(APP_EVENTS.POLL_CONTROL)).toEqual([
      { action: "start" },
      { action: "end" },
      { action: "cancel" },
    ]);
  });

  it("enables the controls that apply, and shows the status", async () => {
    renderWithProviders(<Polls />);
    await polls();
    expect(screen.getByText("Not running")).toBeInTheDocument();
    expect(enabled()).toEqual(["Start poll"]);

    await polls((d) => {
      d.state.poll = run();
    });
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(enabled()).toEqual(["Start poll", "End now", "Cancel"]);

    // An ended poll stays on stream until it's hidden
    await polls((d) => {
      d.state.poll = run({ ended: true, remaining: null });
    });
    expect(screen.getByText("Ended")).toBeInTheDocument();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(enabled()).toEqual(["Start poll", "Hide"]);
  });

  it("ticks the time left and marks the Poll tab while one runs", async () => {
    vi.useFakeTimers();
    renderWithProviders(<Polls />);
    await polls();
    expect(tab("Poll")).toHaveAccessibleName("Poll");

    await polls((d) => {
      d.state.poll = run();
    });
    expect(tab("Poll, running")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("0:42");
    expect(screen.getByRole("timer").parentElement).toHaveTextContent(
      "0:42 left",
    );
    await wait(2000);
    expect(screen.getByRole("timer")).toHaveTextContent("0:40");

    // Without a time limit, nothing ticks
    await polls((d) => {
      d.state.poll = run({ remaining: null });
    });
    expect(screen.queryByRole("timer")).toBeNull();
  });

  // Main sends the time left only when something changes
  it("previews a running poll's time left, back on its tab or while its setup is edited", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.state.poll = run({ remaining: 60_000 });
    });
    const card = () => document.querySelector(".polls-board .polls-time");
    await wait(20_000);

    await user.click(tab("Giveaway"));
    await user.click(tab("Poll, running"));
    expect(card()).toHaveTextContent("0:40");

    await user.type(
      within(
        section("Setup").getByRole("group", { name: "Question" }),
      ).getByRole("textbox"),
      "N",
    );
    expect(card()).toHaveTextContent("0:40");
  });

  it("offers the gifts TikTok's list misses, and shows them as on stream", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls((d) => {
      d.settings.poll.tiktok.mode = "both";
      d.settings.poll.tiktok.counts = "chosen";
      d.settings.poll.tiktok.chosen = [{ gift: 77, votes: 1 }];
    });
    expect(sentEvents()).toContain(APP_EVENTS.GET_CUSTOM_GIFTS);
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(1, "Rose")] });
    await send(APP_EVENTS_RESPONSE.CUSTOM_GIFTS, { data: [gift(77, "Tamal")] });

    const chosen = within(
      section("Setup").getByRole("group", { name: "The gifts that count" }),
    );
    expect(
      chosen.getByRole("spinbutton", { name: "Votes for each Tamal" }),
    ).toBeInTheDocument();
    await user.click(chosen.getByRole("button"));
    const picker = within(screen.getByRole("dialog"));
    expect(picker.getByTitle("Tamal")).toBeInTheDocument();
    expect(picker.getByTitle("Rose")).toBeInTheDocument();
  });

  it("keeps what it shows when a request fails", async () => {
    renderWithProviders(<Polls />);
    await polls((d) => {
      d.state.poll = run();
    });

    await send(APP_EVENTS_RESPONSE.POLLS, failure());

    expect(screen.getByText("Running")).toBeInTheDocument();
  });

  it("saves the look, which the preview follows", async () => {
    vi.useFakeTimers();
    const { user, container } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const number = (area: ReturnType<typeof section>, name: string | RegExp) =>
      within(area.getByRole("group", { name })).getByRole("spinbutton");
    const type = async (field: HTMLElement, value: string) => {
      await user.clear(field);
      await user.type(field, value);
    };
    const pick = async (
      area: ReturnType<typeof section>,
      name: string,
      option: string,
    ) => {
      await user.click(area.getByRole("combobox", { name }));
      await user.click(inList(container, option)!);
    };

    await user.click(tab("Look"));
    expect(screen.getByRole("tabpanel", { name: "Look" })).toBeInTheDocument();
    const colors = section("Colors");
    expect(
      ["Card", "Text", "Accent", "Bars", "Bar background", "Border"].map(
        (name) => colors.queryByRole("group", { name }),
      ),
    ).not.toContain(null);

    const shape = section("Shape");
    await type(number(shape, /Roundness/), "0");
    await type(number(shape, "Border width"), "4");
    await type(number(shape, /Bar thickness/), "200");
    await pick(shape, "Spacing", "Roomy");
    const card = section("On the card");
    await user.click(card.getByRole("checkbox", { name: "Titles" }));
    await pick(card, "Each option shows", "Both");
    const place = section("Size and place");
    await user.click(place.getByRole("radio", { name: "The bottom" }));
    await type(number(place, /Size/), "150");
    expect(place.getByRole("group", { name: "Font" })).toBeVisible();
    await wait(1000);

    expect(
      sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.look,
    ).toMatchObject({
      corners: 0,
      border: 4,
      bar_size: 200,
      spacing: "roomy",
      show_title: false,
      show_time: true,
      show_total: true,
      numbers: "both",
      anchor: "bottom",
      size: 150,
    });
    expect(document.querySelector<HTMLElement>(".polls-title")!.hidden).toBe(
      true,
    );
    expect(document.querySelector(".polls-board")).toHaveClass("polls-roomy");
  });

  it("previews any card on the Look tab", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    await user.click(tab("Look"));
    const board = (card: string) =>
      // A card that left stays for its exit
      document.querySelector(`.polls-board .polls-${card}:not(.polls-leaving)`);
    const picks = () =>
      within(screen.getByRole("tablist", { name: "Preview" }));

    // The poll first
    expect(picks().getByRole("tab", { name: "Poll" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(board("poll")).not.toBeNull();
    expect(board("giveaway")).toBeNull();

    await user.click(picks().getByRole("tab", { name: "Giveaway" }));
    expect(board("giveaway")).not.toBeNull();
    expect(board("poll")).toBeNull();

    await user.click(picks().getByRole("tab", { name: "Wheel" }));
    expect(board("wheel")).not.toBeNull();
    expect(board("giveaway")).toBeNull();
  });

  it("warns while the overlay server is off", async () => {
    renderWithProviders(<Polls />);
    const notice = (_: string, el: Element | null) =>
      el?.tagName === "P" &&
      el.textContent ===
        "The overlay server is off. Enable it in Settings to show polls on stream.";
    await polls();
    expect(screen.queryByText(notice)).toBeNull();

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.server.enabled = false;
      }),
    );

    expect(
      within(screen.getByText(notice)).getByRole("link", { name: "Settings" }),
    ).toHaveAttribute("href", "/settings");
  });
});
