// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PollCardView,
  PollsBoard,
  PollsBoardView,
  PollsLookView,
} from "../types/polls";
import { createPollsBoard, LEAVE_MS, TURN_MS } from "./board";

const LOOK: PollsLookView = {
  anchor: "top",
  size: 1,
  font: "",
  card: "#18181b",
  text: "#f1f5f9",
  muted: "#f1f5f99e",
  accent: "#f43f5e",
  track: "#f1f5f91a",
  fill: "#f1f5f93d",
  border: "#f43f5e",
  borderWidth: 0,
  radius: 1,
  bar: 1,
  spacing: "normal",
};

const POLL: PollCardView = {
  kind: "poll",
  id: "p1",
  title: "Which game next?",
  rows: [
    {
      key: 0,
      chip: "1",
      gifts: [],
      label: "Minecraft",
      percent: 62,
      share: "62%",
      votes: "",
      color: null,
      lead: true,
    },
    {
      key: 1,
      chip: "2",
      gifts: [],
      label: "Roblox",
      percent: 38,
      share: "38%",
      votes: "",
      color: null,
      lead: false,
    },
  ],
  help: "Type the number to vote",
  giftChips: false,
  gifts: [],
  total: "100 votes",
  remaining: 42_000,
  ended: false,
};

const view = (
  poll: Partial<PollCardView> | null,
  look: Partial<PollsLookView> = {},
): PollsBoardView => ({
  look: { ...LOOK, ...look },
  cards: poll ? [{ ...POLL, ...poll }] : [],
});

describe("createPollsBoard", () => {
  let root: HTMLElement;
  let board: PollsBoard;
  const $ = (selector: string) => root.querySelector<HTMLElement>(selector);
  const all = (selector: string) => [
    ...root.querySelectorAll<HTMLElement>(selector),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    root = document.createElement("div");
    document.body.append(root);
  });

  afterEach(() => {
    board.destroy();
    root.remove();
    vi.useRealTimers();
  });

  it("draws a poll's question, rows, help line and total as text", () => {
    board = createPollsBoard(root);
    board.show(view({ title: "<b>Hi</b>" }));

    expect(root.classList.contains("polls-board")).toBe(true);
    expect($(".polls-title")!.textContent).toBe("<b>Hi</b>");
    expect($(".polls-title b")).toBeNull();
    expect(all(".polls-chip").map((c) => c.textContent)).toEqual(["1", "2"]);
    expect(all(".polls-label").map((c) => c.textContent)).toEqual([
      "Minecraft",
      "Roblox",
    ]);
    expect(all(".polls-percent").map((c) => c.textContent)).toEqual([
      "62%",
      "38%",
    ]);
    expect(all(".polls-fill").map((f) => f.style.transform)).toEqual([
      "scaleX(0.62)",
      "scaleX(0.38)",
    ]);
    expect(
      all(".polls-row").map((r) => r.classList.contains("polls-lead")),
    ).toEqual([true, false]);
    expect($(".polls-help")!.textContent).toBe("Type the number to vote");
    expect($(".polls-total")!.textContent).toBe("100 votes");
  });

  it("sets the look on its root, the font as one property", () => {
    board = createPollsBoard(root);
    board.show(
      view(POLL, {
        anchor: "bottom",
        size: 1.5,
        accent: "#00ff00",
        font: 'Comic"; color: red',
      }),
    );

    expect(root.classList.contains("polls-bottom")).toBe(true);
    expect(root.style.getPropertyValue("--polls-size")).toBe("1.5");
    expect(root.style.getPropertyValue("--polls-accent")).toBe("#00ff00");
    expect(root.style.color).toBe("");
    expect(root.style.fontFamily).toContain("Archivo Variable");

    board.show(view(POLL));
    expect(root.classList.contains("polls-bottom")).toBe(false);
    expect(root.style.fontFamily).toBe("");
  });

  it("updates its nodes in place, so the bars ease", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    const card = $(".polls-card");
    const fill = $(".polls-fill");

    board.show(
      view({
        rows: [
          { ...POLL.rows[0], percent: 40, lead: false },
          { ...POLL.rows[1], percent: 60, lead: true },
        ],
      }),
    );

    expect($(".polls-card")).toBe(card);
    expect($(".polls-fill")).toBe(fill);
    expect(fill!.style.transform).toBe("scaleX(0.4)");
    expect(
      all(".polls-row").map((r) => r.classList.contains("polls-lead")),
    ).toEqual([false, true]);
  });

  it("adds and drops rows as the options change", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    const first = $(".polls-row");
    const third = { ...POLL.rows[1], key: 2, chip: "3", label: "Fortnite" };

    board.show(view({ rows: [...POLL.rows, third] }));
    expect(all(".polls-row")).toHaveLength(3);
    expect($(".polls-row")).toBe(first);

    board.show(view({ rows: [POLL.rows[0]] }));
    expect(all(".polls-label").map((l) => l.textContent)).toEqual([
      "Minecraft",
    ]);
  });

  it("moves the rows into the order it's given, each keeping its node", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    const [minecraft, roblox] = all(".polls-row");

    board.show(view({ rows: [POLL.rows[1], POLL.rows[0]] }));

    expect(all(".polls-row")).toEqual([roblox, minecraft]);
    expect(all(".polls-chip").map((c) => c.textContent)).toEqual(["2", "1"]);
  });

  it("shows each option's votes, its share or both, the votes quieter beside it", () => {
    board = createPollsBoard(root);
    const numbers = () =>
      all(".polls-numbers").map((el) =>
        [...el.querySelectorAll<HTMLElement>(":scope > span")].map((n) =>
          n.hidden
            ? null
            : [n.textContent, n.classList.contains("polls-quiet")],
        ),
      );
    expect(numbers()).toEqual([]);

    board.show(view(POLL));
    expect(numbers()[0]).toEqual([null, ["62%", false]]);

    board.show(
      view({
        rows: [{ ...POLL.rows[0], share: "", votes: "33" }, POLL.rows[1]],
      }),
    );
    expect(numbers()[0]).toEqual([["33", false], null]);

    board.show(
      view({ rows: [{ ...POLL.rows[0], votes: "33" }, POLL.rows[1]] }),
    );
    expect(numbers()[0]).toEqual([
      ["33", true],
      ["62%", false],
    ]);
  });

  it("draws an option in its own color", () => {
    board = createPollsBoard(root);
    board.show(
      view({ rows: [{ ...POLL.rows[0], color: "#3b82f6" }, POLL.rows[1]] }),
    );
    const [blue, plain] = all(".polls-row");

    expect(blue.classList.contains("polls-colored")).toBe(true);
    expect(blue.style.getPropertyValue("--polls-option")).toBe("#3b82f6");
    expect(plain.classList.contains("polls-colored")).toBe(false);

    board.show(view(POLL));
    expect(blue.classList.contains("polls-colored")).toBe(false);
    expect(blue.style.getPropertyValue("--polls-option")).toBe("");
  });

  it("hides the total when the look leaves it out", () => {
    board = createPollsBoard(root);
    board.show(view({ total: "" }));

    expect($(".polls-total")!.hidden).toBe(true);
  });

  it("sets the shape and spacing the look gives", () => {
    board = createPollsBoard(root);
    board.show(
      view(POLL, {
        radius: 0,
        borderWidth: 0.1,
        border: "#ffffff",
        bar: 2,
        spacing: "compact",
      }),
    );

    expect(root.style.getPropertyValue("--polls-radius")).toBe("0");
    expect(root.style.getPropertyValue("--polls-border-width")).toBe("0.1em");
    expect(root.style.getPropertyValue("--polls-border")).toBe("#ffffff");
    expect(root.style.getPropertyValue("--polls-bar")).toBe("2");
    expect(root.classList.contains("polls-compact")).toBe(true);

    board.show(view(POLL, { spacing: "roomy" }));
    expect(root.classList.contains("polls-compact")).toBe(false);
    expect(root.classList.contains("polls-roomy")).toBe(true);
  });

  it("turns an option's gifts one at a time after its label, all in step", () => {
    board = createPollsBoard(root);
    const rose = "https://p.example/rose.png";
    const lion = "https://p.example/lion.png";
    const shown = () =>
      all(".polls-name img.polls-on").map((img) => img.getAttribute("src"));
    expect(shown()).toEqual([]);

    board.show(
      view({
        rows: [
          { ...POLL.rows[0], gifts: [rose, lion] },
          { ...POLL.rows[1], gifts: [lion] },
        ],
      }),
    );
    // Every picture is drawn, stacked, one of each showing
    expect(all(".polls-name img")).toHaveLength(3);
    expect(shown()).toEqual([rose, lion]);
    expect(all(".polls-chip").map((c) => c.textContent)).toEqual(["1", "2"]);
    expect($("img.polls-gift")).toHaveProperty("alt", "");

    vi.advanceTimersByTime(TURN_MS);
    expect(shown()).toEqual([lion, lion]);
    vi.advanceTimersByTime(TURN_MS);
    expect(shown()).toEqual([rose, lion]);

    // A change keeps the pictures drawn
    const first = $(".polls-name img");
    board.show(
      view({ rows: [{ ...POLL.rows[0], gifts: [rose, lion] }, POLL.rows[1]] }),
    );
    expect($(".polls-name img")).toBe(first);
    expect(all(".polls-name .polls-turn").map((t) => t.hidden)).toEqual([
      false,
      true,
    ]);
  });

  it("turns an option's gifts in its chip while nobody types", () => {
    board = createPollsBoard(root);
    const rose = "https://p.example/rose.png";
    const lion = "https://p.example/lion.png";
    board.show(
      view({
        giftChips: true,
        rows: [{ ...POLL.rows[0], gifts: [rose, lion] }, POLL.rows[1]],
      }),
    );
    const [chip, other] = all(".polls-chip");
    const on = () => chip.querySelector("img.polls-on")!.getAttribute("src");

    expect(chip.querySelector<HTMLElement>(".polls-chip-text")!.hidden).toBe(
      true,
    );
    expect(on()).toBe(rose);
    expect(all(".polls-name img")).toEqual([]);
    // An option without gifts keeps its number
    expect(other.textContent).toBe("2");

    vi.advanceTimersByTime(TURN_MS);
    expect(on()).toBe(lion);
  });

  it("turns the chosen gifts after the instructions, keeping a picture drawn", () => {
    board = createPollsBoard(root);
    const rose = "https://p.example/rose.png";
    const lion = "https://p.example/lion.png";
    const on = () => $(".polls-help img.polls-on")?.getAttribute("src") ?? null;

    board.show(
      view({
        help: "Type the number, and add votes with these gifts",
        gifts: [rose, lion],
      }),
    );
    expect($(".polls-help")!.textContent).toBe(
      "Type the number, and add votes with these gifts",
    );
    expect(on()).toBe(rose);
    vi.advanceTimersByTime(TURN_MS);
    expect(on()).toBe(lion);

    const first = $(".polls-help img.polls-gift");
    board.show(view({ gifts: [rose] }));
    expect(on()).toBe(rose);
    expect($(".polls-help img.polls-gift")).toBe(first);

    board.show(view({ gifts: [] }));
    expect(on()).toBeNull();
  });

  it("hides the instructions when there are none, keeping the total", () => {
    board = createPollsBoard(root);

    board.show(view({ help: "", gifts: [] }));

    expect($(".polls-help")!.hidden).toBe(true);
    expect($(".polls-total")!.textContent).toBe("100 votes");
  });

  it("hides the question when there's none, and the time without one", () => {
    board = createPollsBoard(root);
    board.show(view({ title: "" }));
    expect($(".polls-title")!.hidden).toBe(true);
    expect($(".polls-head")!.hidden).toBe(false);

    board.show(view({ title: "", remaining: null }));
    expect($(".polls-time")!.hidden).toBe(true);
    expect($(".polls-head")!.hidden).toBe(true);
  });

  it("counts the time down on its own clock, in the accent at the end", () => {
    board = createPollsBoard(root);
    board.show(view({ remaining: 12_000 }));
    const time = $(".polls-time")!;
    expect(time.textContent).toBe("0:12");
    expect(time.classList.contains("polls-hurry")).toBe(false);

    vi.advanceTimersByTime(2_500);
    expect(time.textContent).toBe("0:10");
    expect(time.classList.contains("polls-hurry")).toBe(true);

    vi.advanceTimersByTime(20_000);
    expect(time.textContent).toBe("0:00");

    // A new push starts from its own time
    board.show(view({ remaining: 65_000 }));
    expect(time.textContent).toBe("1:05");
    expect(time.classList.contains("polls-hurry")).toBe(false);
  });

  it("holds the time still in previews", () => {
    board = createPollsBoard(root, { still: true });
    board.show(view({ remaining: 60_000 }));

    vi.advanceTimersByTime(5_000);
    expect($(".polls-time")!.textContent).toBe("1:00");
  });

  it("marks an ended poll, dimming the others only when someone won", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    const card = $(".polls-card")!;
    expect(card.classList.contains("polls-ended")).toBe(false);

    board.show(view({ ended: true, remaining: null, help: "Minecraft wins" }));
    expect(card.classList.contains("polls-ended")).toBe(true);
    expect(card.classList.contains("polls-decided")).toBe(true);
    expect($(".polls-help")!.textContent).toBe("Minecraft wins");

    const none = POLL.rows.map((row) => ({ ...row, lead: false }));
    board.show(view({ ended: true, remaining: null, rows: none }));
    expect(card.classList.contains("polls-decided")).toBe(false);
  });

  it("fades a card out before it goes, and keeps one that comes back", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    const card = $(".polls-card")!;

    board.show(null);
    expect(card.classList.contains("polls-leaving")).toBe(true);
    board.show(view(POLL));
    expect(card.classList.contains("polls-leaving")).toBe(false);
    vi.advanceTimersByTime(LEAVE_MS);
    expect($(".polls-card")).toBe(card);

    board.show(view(null));
    vi.advanceTimersByTime(LEAVE_MS);
    expect(root.children).toHaveLength(0);

    // A new one is a new card
    board.show(view(POLL));
    expect($(".polls-card")).not.toBe(card);
  });

  it("clears everything on destroy", () => {
    board = createPollsBoard(root);
    board.show(view(POLL));
    board.destroy();

    expect(root.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
