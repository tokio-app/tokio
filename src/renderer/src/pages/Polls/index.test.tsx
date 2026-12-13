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
import { section } from "@test/queries";
import { renderApp, renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Polls } from ".";

const polls = (recipe?: (data: PollsData) => void) => {
  const data: PollsData = {
    settings: PollsSettingsSchema.parse({}),
    state: { poll: null },
  };
  recipe?.(data);
  return send(APP_EVENTS_RESPONSE.POLLS, { success: true, data });
};

const run = (overrides: Partial<PollRun> = {}): PollRun => ({
  id: "run-1",
  question: "Which game next?",
  votes: "chat",
  tiktok: "coins",
  tiktokGift: null,
  options: [
    { text: "Minecraft", gift: null, count: 12 },
    { text: "Roblox", gift: null, count: 5 },
  ],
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
    expect(header.getByText("Polls your viewers vote in.")).toBeVisible();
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

  it("saves each way to vote", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();
    const votes = within(
      section("Setup").getByRole("group", { name: "How viewers vote" }),
    );
    const saved = () =>
      sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll.votes;
    expect(
      votes.getByRole("radio", { name: /Typing its number/ }),
    ).toBeChecked();

    await user.click(votes.getByRole("radio", { name: /Typing and sending/ }));
    await wait(1000);
    expect(saved()).toBe("both");

    await user.click(votes.getByRole("radio", { name: /Sending only/ }));
    await wait(1000);
    expect(saved()).toBe("paid");

    // Main's echo, then back
    await polls((d) => {
      d.settings.poll.votes = "paid";
    });
    await user.click(votes.getByRole("radio", { name: /Typing its number/ }));
    await wait(1000);
    expect(saved()).toBe("chat");
  });

  it("names what the profile's platforms send", async () => {
    renderWithProviders(<Polls />);
    await polls((d) => {
      d.settings.poll.votes = "paid";
    });
    const votes = section("Setup").getByRole("group", {
      name: "How viewers vote",
    });
    const help = () => document.querySelector(".polls-help")!.textContent;

    expect(votes).toHaveTextContent("One vote each, in any platform's chat");
    expect(votes).toHaveTextContent("Sending gifts adds votes");
    expect(votes).toHaveTextContent("Only gifts count");
    expect(help()).toBe("Type the number, then send gifts");

    await profile(["tiktok", "twitch", "youtube", "kick"]);
    expect(votes).toHaveTextContent(
      "Only gifts, Bits, Super Chats, or Kicks count",
    );
    expect(help()).toBe(
      "Type the number, then send gifts, Bits, Super Chats, or Kicks",
    );

    await profile(["youtube"]);
    expect(votes).toHaveTextContent("Sending Super Chats adds votes");
  });

  it("shows a tab per platform of the profile's while sending counts", async () => {
    const { user } = renderWithProviders(<Polls />);
    await polls();
    await profile(["kick", "tiktok", "youtube"]);
    const tabs = () =>
      section("Setup")
        .queryAllByRole("tab")
        .map((t) => t.textContent);

    // Typing alone adds nothing to set
    expect(tabs()).toEqual([]);
    expect(
      section("Setup").queryByRole("spinbutton", { name: "Votes" }),
    ).toBeNull();

    await user.click(
      section("Setup").getByRole("radio", { name: /Typing and sending/ }),
    );
    // In PLATFORMS order, TikTok's first
    expect(tabs()).toEqual(["TikTok", "YouTube", "Kick"]);
    expect(
      section("Setup").getByRole("tab", { name: "TikTok" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(rate("Coins")).toEqual([1, 1]);
    expect(sentence("Coins")).toHaveTextContent("Every coin is worth vote");

    await user.click(section("Setup").getByRole("tab", { name: "YouTube" }));
    expect(section("Setup").getByRole("tabpanel")).toHaveAccessibleName(
      "YouTube",
    );
    expect(rate("Super Chat dollars")).toEqual([1, 100]);
    expect(sentence("Super Chat dollars")).toHaveTextContent(
      "Every Super Chat dollar is worth votes",
    );
    expect(
      section("Setup").queryByRole("spinbutton", { name: "Coins" }),
    ).toBeNull();

    // A platform the profile drops takes its tab, and the picked one, along
    await profile(["twitch", "kick"]);
    expect(tabs()).toEqual(["Twitch", "Kick"]);
    expect(rate("Bits")).toEqual([1, 1]);

    // Alone, a platform needs no tab
    await profile(["kick"]);
    expect(tabs()).toEqual([]);
    expect(rate("Kicks")).toEqual([1, 1]);

    await user.click(
      section("Setup").getByRole("radio", { name: /Typing its number/ }),
    );
    expect(
      section("Setup").queryByRole("spinbutton", { name: "Kicks" }),
    ).toBeNull();
  });

  it("asks viewers to type when only typing counts", async () => {
    renderWithProviders(<Polls />);
    await polls();

    expect(document.querySelector(".polls-help")!.textContent).toBe(
      "Type the number to vote",
    );
  });

  it("saves what each platform's payments add", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.votes = "both";
    });
    await profile(["tiktok", "twitch", "youtube", "kick"]);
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

    expect(saved().payments).toMatchObject({
      coin: { every: 10, votes: 2 },
      bit: { every: 100, votes: 1 },
      dollar: { every: 1, votes: 0.5 },
      kick: { every: 2.5, votes: 0 },
    });

    // An amount must be more than 0
    await user.clear(amount("Kicks"));
    await user.type(amount("Kicks"), "0");
    expect(amount("Kicks")).toHaveAttribute("aria-invalid", "true");
    await wait(1000);
    expect(saved().payments.kick.every).toBe(2.5);
  });

  it("saves what counts on TikTok, and how its gifts count", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.votes = "paid";
    });
    const setup = section("Setup");
    const how = () => setup.queryByRole("group", { name: "How a gift counts" });
    const shown = (name: string) => setup.queryByRole("spinbutton", { name });
    expect(setup.getByRole("radio", { name: /Coins/ })).toBeChecked();
    expect(how()).toBeNull();

    await user.click(setup.getByRole("radio", { name: /A gift per option/ }));
    await wait(1000);
    expect(saved().payments.tiktok).toBe("gifts");
    expect(
      within(how()!).getByRole("radio", { name: "By its coins" }),
    ).toBeChecked();
    expect(shown("Coins")).toBeInTheDocument();

    await user.click(within(how()!).getByRole("radio", { name: "Per gift" }));
    await wait(1000);
    expect(saved().payments.gift_counts).toBe("gift");
    expect(shown("Coins")).toBeNull();
    expect(sentence("Gifts")).toHaveTextContent("Every gift is worth vote");
    await user.clear(votesFor("Gifts"));
    await user.type(votesFor("Gifts"), "10");
    await wait(1000);
    expect(saved().payments.gift).toEqual({ every: 1, votes: 10 });

    // Any gift's coins again: by coins, whatever a gift was set to
    await user.click(setup.getByRole("radio", { name: /Coins/ }));
    await wait(1000);
    expect(saved().payments.tiktok).toBe("coins");
    expect(how()).toBeNull();
    expect(shown("Coins")).toBeInTheDocument();
  });

  it("picks the specific gift that counts on TikTok, which no option shows", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.votes = "paid";
    });
    const setup = section("Setup");

    await user.click(setup.getByRole("radio", { name: /A specific gift/ }));
    await wait(1000);
    expect(saved().payments.tiktok).toBe("gift");
    expect(setup.getByRole("button", { name: "Pick the gift" })).toBeVisible();
    expect(setup.queryAllByRole("button", { name: "Pick its gift" })).toEqual(
      [],
    );
    expect(
      setup.getByRole("group", { name: "How a gift counts" }),
    ).toBeVisible();

    await polls((d) => {
      d.settings.poll.votes = "paid";
      d.settings.poll.payments.tiktok = "gift";
      d.settings.poll.payments.gift_id = 5655;
    });
    await user.click(button("Clear the gift that counts"));
    await wait(1000);
    expect(saved().payments.gift_id).toBeNull();
  });

  it("starts a specific gift counted by its coins at one vote a gift", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls((d) => {
      d.settings.poll.votes = "paid";
      d.settings.poll.payments.tiktok = "gift";
    });
    // The tabs ask for the gifts once main sent the polls
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(5655, "Rose"), gift(500, "Galaxy")],
    });
    const setup = section("Setup");

    await user.click(setup.getByRole("button", { name: "Pick the gift" }));
    await user.click(within(screen.getByRole("dialog")).getByTitle("Galaxy"));
    await wait(1000);
    expect(saved().payments).toMatchObject({
      gift_id: 500,
      coin: { every: 500, votes: 1 },
    });

    // Per gift leaves the coins alone; its coins again start at its price
    const how = within(setup.getByRole("group", { name: "How a gift counts" }));
    await user.click(how.getByRole("radio", { name: "Per gift" }));
    await wait(1000);
    expect(saved().payments.coin).toEqual({ every: 500, votes: 1 });
  });

  it("names the payments in Spanish", async () => {
    history.replaceState(null, "", "?lang=es-419");
    try {
      renderWithProviders(<Polls />);
      await polls((d) => {
        d.settings.poll.votes = "both";
        d.settings.poll.payments.tiktok = "gifts";
        d.settings.poll.payments.gift_counts = "gift";
        d.settings.poll.payments.gift = { every: 2, votes: 1 };
      });
      const setup = section("Configuración");

      expect(
        setup.getByRole("radio", { name: /Un regalo por opción/ }),
      ).toBeChecked();
      expect(setup.getByText("Los demás regalos no cuentan")).toBeVisible();
      expect(setup.getByRole("radio", { name: "Por regalo" })).toBeChecked();
      const every = setup.getByRole("spinbutton", { name: "Regalos" });
      expect(every).toHaveValue(2);
      expect(setup.getByRole("spinbutton", { name: "Votos" })).toHaveValue(1);
      expect(every.closest("p")).toHaveTextContent("Cada regalos valen voto");
      expect(
        setup.getAllByRole("button", { name: "Elige su regalo" }),
      ).toHaveLength(2);
    } finally {
      history.replaceState(null, "", "/");
    }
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

  it("offers each option its gift while TikTok counts a gift per option", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    const pickers = () =>
      section("Setup").queryAllByRole("button", { name: "Pick its gift" });
    await polls((d) => {
      d.settings.poll.payments.tiktok = "gifts";
    });
    // Only while sending counts
    expect(pickers()).toEqual([]);

    await polls((d) => {
      d.settings.poll.votes = "both";
      d.settings.poll.options[1].gift = 5655;
    });
    // TikTok counts any gift's coins
    expect(pickers()).toEqual([]);

    await polls((d) => {
      d.settings.poll.votes = "both";
      d.settings.poll.payments.tiktok = "gifts";
      d.settings.poll.options[1].gift = 5655;
    });
    // The second has one, which it can clear
    expect(pickers()).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Clear option 1's gift" }),
    ).toBeNull();
    await user.click(button("Clear option 2's gift"));
    await wait(1000);
    expect(saved().options[1].gift).toBeNull();
    expect(pickers()).toHaveLength(2);

    // Only TikTok has gifts of its own
    await profile(["twitch", "youtube"]);
    expect(pickers()).toEqual([]);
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

  it("keeps what it shows when a request fails", async () => {
    renderWithProviders(<Polls />);
    await polls((d) => {
      d.state.poll = run();
    });

    await send(APP_EVENTS_RESPONSE.POLLS, failure());

    expect(screen.getByText("Running")).toBeInTheDocument();
  });

  it("saves the look", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    await polls();

    await user.click(tab("Look"));
    const look = section("Look");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Look");
    await user.click(look.getByRole("radio", { name: "The bottom" }));
    const size = within(look.getByRole("group", { name: /Size/ })).getByRole(
      "spinbutton",
    );
    await user.clear(size);
    await user.type(size, "150");
    await wait(1000);

    const saved = sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.look;
    expect(saved.anchor).toBe("bottom");
    expect(saved.size).toBe(150);
    expect(
      ["Card", "Text", "Accent", "Font"].map((name) =>
        look.queryByRole("group", { name }),
      ),
    ).not.toContain(null);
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
