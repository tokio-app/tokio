import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  Platform,
  PollRun,
  PollsData,
} from "@/common/types";
import { getOverlayURL, POLLS_PATH } from "@/common/util";
import { failure, profileReply, settingsReply } from "@test/fixtures";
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

  it("names what the profile's platforms send, and what it's worth", async () => {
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
    expect(votes).toHaveTextContent("Each coin is a vote.");
    expect(help()).toBe("Type the number, then send gifts");

    await profile(["tiktok", "twitch", "youtube", "kick"]);
    expect(votes).toHaveTextContent(
      "Only gifts, Bits, Super Chats, or Kicks count",
    );
    expect(votes).toHaveTextContent(
      "Each coin, Bit, or Kick is a vote, and each Super Chat dollar is 100.",
    );
    expect(help()).toBe(
      "Type the number, then send gifts, Bits, Super Chats, or Kicks",
    );

    await profile(["youtube"]);
    expect(votes).toHaveTextContent("Sending Super Chats adds votes");
    expect(votes).toHaveTextContent("Each Super Chat dollar is 100 votes.");

    await profile(["twitch", "kick"]);
    expect(votes).toHaveTextContent("Each Bit or Kick is a vote.");
    expect(votes).not.toHaveTextContent("Super Chat dollar");
  });

  it("says nothing of what a vote costs when only typing counts", async () => {
    renderWithProviders(<Polls />);
    await polls();

    expect(section("Setup").queryByText(/is a vote/)).toBeNull();
    expect(document.querySelector(".polls-help")!.textContent).toBe(
      "Type the number to vote",
    );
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

  it("offers each option its own gift while sending counts on TikTok", async () => {
    vi.useFakeTimers();
    const { user } = renderWithProviders(<Polls />, fakeTimers());
    const pickers = () =>
      section("Setup").queryAllByRole("button", {
        name: "Its own gift (optional)",
      });
    await polls();
    expect(pickers()).toEqual([]);

    await polls((d) => {
      d.settings.poll.votes = "both";
      d.settings.poll.options[1].gift = 5655;
    });
    // The second has one, which it can clear
    expect(pickers()).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Clear option 1's gift" }),
    ).toBeNull();
    await user.click(button("Clear option 2's gift"));
    await wait(1000);
    expect(
      sent(APP_EVENTS.SET_POLLS_SETTINGS).at(-1)!.settings.poll.options[1].gift,
    ).toBeNull();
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
