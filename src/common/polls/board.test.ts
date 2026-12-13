// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PollCardView,
  PollsBoard,
  PollsBoardView,
  PollsLookView,
} from "../types/polls";
import { createPollsBoard, LEAVE_MS } from "./board";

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
};

const POLL: PollCardView = {
  kind: "poll",
  id: "p1",
  title: "Which game next?",
  rows: [
    {
      chip: "1",
      gift: null,
      label: "Minecraft",
      percent: 62,
      lead: true,
    },
    {
      chip: "2",
      gift: null,
      label: "Roblox",
      percent: 38,
      lead: false,
    },
  ],
  help: "Type the number to vote",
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
    const third = { ...POLL.rows[1], chip: "3", label: "Fortnite" };

    board.show(view({ rows: [...POLL.rows, third] }));
    expect(all(".polls-row")).toHaveLength(3);
    expect($(".polls-row")).toBe(first);

    board.show(view({ rows: [POLL.rows[0]] }));
    expect(all(".polls-label").map((l) => l.textContent)).toEqual([
      "Minecraft",
    ]);
  });

  it("shows an option's own gift after its label, keeping the chip", () => {
    board = createPollsBoard(root);
    const shown = () =>
      all(".polls-name").map((name) => {
        const img = name.querySelector("img")!;
        return [name.textContent, img.hidden ? null : img.getAttribute("src")];
      });
    expect(shown()).toEqual([]);

    board.show(
      view({
        rows: [
          { ...POLL.rows[0], gift: "https://p.example/rose.png" },
          POLL.rows[1],
        ],
      }),
    );
    expect(shown()).toEqual([
      ["Minecraft", "https://p.example/rose.png"],
      ["Roblox", null],
    ]);
    expect(all(".polls-chip").map((c) => c.textContent)).toEqual(["1", "2"]);
    expect($("img.polls-gift")).toHaveProperty("alt", "");

    // Nothing when the gift list misses its picture
    board.show(view({ rows: [{ ...POLL.rows[0], gift: "" }, POLL.rows[1]] }));
    expect(shown()).toEqual([
      ["Minecraft", null],
      ["Roblox", null],
    ]);
  });

  it("shows the chosen gifts after the help line, keeping a picture drawn", () => {
    board = createPollsBoard(root);
    const gifts = () =>
      [...root.querySelectorAll(".polls-help img.polls-gift")].map((img) =>
        img.getAttribute("src"),
      );
    const rose = "https://p.example/rose.png";
    const lion = "https://p.example/lion.png";

    board.show(
      view({
        help: "Type the number, then send one of these gifts",
        gifts: [rose, lion],
      }),
    );
    expect($(".polls-help")!.textContent).toBe(
      "Type the number, then send one of these gifts",
    );
    expect(gifts()).toEqual([rose, lion]);

    const first = $(".polls-help img.polls-gift");
    board.show(view({ gifts: [rose] }));
    expect(gifts()).toEqual([rose]);
    expect($(".polls-help img.polls-gift")).toBe(first);

    board.show(view({ gifts: [] }));
    expect(gifts()).toEqual([]);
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
