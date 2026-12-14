// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GiveawayCardView,
  PollCardView,
  PollsBoard,
  PollsBoardView,
  PollsCardView,
  PollsLookView,
  WheelCardView,
} from "../types/polls";
import { createPollsBoard, landingAngle, LEAVE_MS, TURN_MS } from "./board";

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

const SORA = {
  name: "Sora",
  picture: "https://pics/sora.png",
  platform: "tiktok" as const,
};
const KAI = { name: "Kai", picture: "", platform: "twitch" as const };

const GIVEAWAY: GiveawayCardView = {
  kind: "giveaway",
  id: "g1",
  title: "Signed jersey",
  chip: "!join",
  help: "to enter",
  total: "128 entered",
  remaining: 30_000,
  phase: "open",
  joins: [],
  shown: ["Leo", "Sora", "Ana", "Kai", "Ren"].map((name) => ({
    name,
    picture: "",
  })),
  picks: [],
  winners: [],
  draw: "roll",
  drawId: null,
  drawn: [],
  elapsed: 0,
  drawMs: 5000,
  out: [],
  left: [],
};
const NAMES = GIVEAWAY.shown.map((entrant) => entrant.name);

// Two places draw: the first settles at 3425 ms, the last at 4600 ms
const DRAWING: Partial<GiveawayCardView> = {
  phase: "drawing",
  chip: "",
  help: "Picking 2 winners",
  remaining: null,
  winners: [SORA, KAI],
  drawId: "d1",
  drawn: [0, 1],
  picks: [1, 3],
};

// Six entrants on screen, knocked out down to Sora by 4 s
const ELIMINATING: Partial<GiveawayCardView> = {
  ...DRAWING,
  help: "Picking a winner",
  draw: "eliminations",
  winners: [SORA],
  drawn: [0],
  shown: [...GIVEAWAY.shown, { name: "Mia", picture: "" }],
  picks: [1],
  out: [
    { at: 1000, index: 0 },
    { at: 2000, index: 2 },
    { at: 3000, index: 3 },
    { at: 3500, index: 4 },
    { at: 4000, index: 5 },
  ],
  left: [0, 1000, 2000, 3000, 3500, 4000].map((at, k) => ({
    at,
    text: `${6 - k} left`,
  })),
};

const WHEEL: WheelCardView = {
  kind: "wheel",
  id: "w1",
  title: "",
  segments: [
    { text: "Push-ups", color: "#f43f5e", ink: "#121212", share: 0.25 },
    { text: "Sing", color: "#3b82f6", ink: "#121212", share: 0.5 },
    { text: "Nothing", color: "#121212", ink: "#f1f5f9", share: 0.25 },
  ],
  spin: null,
  result: "",
  by: "",
  picture: "",
  help: "Type !spin to spin",
  gifts: [],
  waiting: "",
};

const spin = (id: string, elapsed = 0) => ({
  id,
  at: 1,
  elapsed,
  spinMs: 6000,
  resultMs: 4000,
});

const cards = (...list: PollsCardView[]): PollsBoardView => ({
  look: LOOK,
  cards: list,
});
const giveaway = (patch: Partial<GiveawayCardView> = {}) =>
  cards({ ...GIVEAWAY, ...patch });
const wheel = (patch: Partial<WheelCardView> = {}) =>
  cards({ ...WHEEL, ...patch });

// The angle a rotate() transform turns to
const turned = (el: HTMLElement) =>
  Number(/rotate\((-?[\d.e+-]+)deg\)/.exec(el.style.transform)?.[1]);

describe("landingAngle", () => {
  it("lands inside the segment, the same for every page, past the turns", () => {
    const segments = WHEEL.segments;
    for (const id of ["a", "b", "spin-1", "spin-2", "x9"]) {
      const angle = landingAngle(30, segments, 1, id, 6);
      expect(angle).toBeGreaterThanOrEqual(30 + 6 * 360);
      expect(angle).toBeLessThan(30 + 7 * 360);
      // Under the pointer: Sing spans 90° to 270°
      const under = ((-angle % 360) + 360) % 360;
      expect(under).toBeGreaterThan(90);
      expect(under).toBeLessThan(270);
      expect(landingAngle(30, segments, 1, id, 6)).toBe(angle);
    }
  });
});

describe("createPollsBoard's giveaway", () => {
  let root: HTMLElement;
  let board: PollsBoard;
  const $ = (selector: string) => root.querySelector<HTMLElement>(selector);
  const all = (selector: string) => [
    ...root.querySelectorAll<HTMLElement>(selector),
  ];
  const names = () => all(".polls-slot-name").map((n) => n.textContent);
  const lit = (cls = "polls-lit") =>
    all(".polls-slot").map((s) => s.classList.contains(cls));

  beforeEach(() => {
    vi.useFakeTimers();
    root = document.createElement("div");
    document.body.append(root);
  });

  afterEach(() => {
    board.destroy();
    root.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows what to type, big, while it's open", () => {
    board = createPollsBoard(root);
    board.show(giveaway());

    expect($(".polls-card")!.classList.contains("polls-giveaway")).toBe(true);
    expect($(".polls-title")!.textContent).toBe("Signed jersey");
    expect($(".polls-time")!.textContent).toBe("0:30");
    expect($(".polls-keyword")!.textContent).toBe("!join");
    expect($(".polls-enter-text")!.textContent).toBe("to enter");
    expect($(".polls-help")!.hidden).toBe(true);
    expect($(".polls-total")!.textContent).toBe("128 entered");
    expect($(".polls-slots")!.hidden).toBe(true);
    expect($(".polls-wheel-box")!.hidden).toBe(true);
    expect($(".polls-rows")).toBeNull();

    board.show(
      giveaway({
        phase: "closed",
        chip: "",
        help: "Entries closed",
        remaining: null,
      }),
    );
    expect($(".polls-enter")!.hidden).toBe(true);
    expect($(".polls-time")!.hidden).toBe(true);
    expect($(".polls-help")!.textContent).toBe("Entries closed");
    expect($(".polls-help")!.hidden).toBe(false);
  });

  it("rolls each place's names, settling one after another with a sweep", () => {
    board = createPollsBoard(root);
    board.show(giveaway(DRAWING));
    expect(lit()).toEqual([false, false]);
    expect(all(".polls-place").map((p) => p.textContent)).toEqual(["1", "2"]);
    const seen = new Set<string | null>();
    for (let i = 0; i < 10; i++) {
      seen.add(names()[0]);
      vi.advanceTimersByTime(50);
    }
    // It rolls through the entrants' names
    expect(seen.size).toBeGreaterThan(3);
    expect($(".polls-picture")!.hidden).toBe(true);

    vi.advanceTimersByTime(3450 - 500);
    expect(lit()).toEqual([true, false]);
    expect(lit("polls-sweep")).toEqual([true, false]);
    expect(names()[0]).toBe("Sora");
    expect($(".polls-picture")!.getAttribute("src")).toBe(
      "https://pics/sora.png",
    );

    vi.advanceTimersByTime(4650 - 3450);
    expect(lit()).toEqual([true, true]);
    expect(names()).toEqual(["Sora", "Kai"]);
    // Kai has no picture: their initial shows
    const faces = all(".polls-face");
    expect(faces[1].querySelector("img")!.hidden).toBe(true);
    expect(faces[1].querySelector(".polls-initial")!.textContent).toBe("K");
    // Nothing rolls once every place settled
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the initial when a picture fails", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ ...DRAWING, phase: "drawn" }));
    const img = $(".polls-picture")!;
    expect(img.hidden).toBe(false);

    img.dispatchEvent(new Event("error"));
    expect(img.hidden).toBe(true);
    expect($(".polls-initial")!.hidden).toBe(false);
    expect($(".polls-initial")!.textContent).toBe("S");
  });

  it("catches up with a draw that began before the page opened", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ ...DRAWING, elapsed: 4000 }));

    // The first place settled before: no sweep
    expect(lit()).toEqual([true, false]);
    expect(lit("polls-sweep")).toEqual([false, false]);
    vi.advanceTimersByTime(650);
    expect(lit()).toEqual([true, true]);
    expect(lit("polls-sweep")).toEqual([false, true]);
  });

  it("plays a draw once per id, and a redraw only its place", () => {
    board = createPollsBoard(root);
    board.show(giveaway(DRAWING));
    vi.advanceTimersByTime(2000);
    // Main sends it again, say for a new entrant count: it goes on
    board.show(giveaway({ ...DRAWING, total: "129 entered" }));
    vi.advanceTimersByTime(2650);
    expect(lit()).toEqual([true, true]);

    board.show(
      giveaway({ ...DRAWING, phase: "drawn", help: "Sora and Kai win" }),
    );
    expect(lit()).toEqual([true, true]);
    expect($(".polls-help")!.textContent).toBe("Sora and Kai win");
    expect($(".polls-card")!.classList.contains("polls-ended")).toBe(true);

    const ana = { name: "Ana", picture: "", platform: "kick" as const };
    board.show(
      giveaway({ ...DRAWING, winners: [SORA, ana], drawId: "d2", drawn: [1] }),
    );
    expect(lit()).toEqual([true, false]);
    expect(names()[0]).toBe("Sora");
    vi.advanceTimersByTime(4650);
    expect(names()).toEqual(["Sora", "Ana"]);
    expect(lit("polls-sweep")).toEqual([true, true]);
  });

  it("shows a draw that ended before the page opened as it ended", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ ...DRAWING, phase: "drawn", elapsed: 0 }));

    expect(names()).toEqual(["Sora", "Kai"]);
    expect(lit()).toEqual([true, true]);
    expect(lit("polls-sweep")).toEqual([false, false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("numbers no place when there's one winner", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ ...DRAWING, winners: [SORA], drawn: [0] }));

    expect($(".polls-slots")!.classList.contains("polls-one")).toBe(true);
    expect($(".polls-place")!.hidden).toBe(true);
  });

  it("spins the entrants' wheel to the first winner, then lists the winners", () => {
    board = createPollsBoard(root);
    board.show(
      giveaway({
        ...DRAWING,
        draw: "wheel",
        winners: [SORA],
        drawn: [0],
        elapsed: 1000,
      }),
    );
    const disc = $(".polls-disc")!;
    expect($(".polls-wheel-box")!.hidden).toBe(false);
    expect($(".polls-slots")!.hidden).toBe(true);
    expect(all(".polls-slice").map((s) => s.textContent)).toEqual(NAMES);
    expect(disc.classList.contains("polls-turning")).toBe(true);
    expect(disc.style.transitionDuration).toBe("4250ms");
    expect(disc.style.transitionDelay).toBe("-1000ms");
    const shares = NAMES.map(() => ({ share: 0.2 }));
    expect(turned(disc)).toBeCloseTo(landingAngle(0, shares, 1, "d1", 4));
    const sora = all(".polls-slice")[1];
    expect(sora.style.color).toBe("var(--polls-text)");

    vi.advanceTimersByTime(3250);
    // Landed: Sora's wedge lights
    expect(all(".polls-slice")[1].style.color).toBe("var(--polls-card)");

    board.show(
      giveaway({
        ...DRAWING,
        draw: "wheel",
        phase: "drawn",
        winners: [SORA],
        drawn: [0],
      }),
    );
    expect($(".polls-wheel-box")!.hidden).toBe(false);
    expect($(".polls-slots")!.hidden).toBe(false);
    expect(names()).toEqual(["Sora"]);
    expect(lit("polls-sweep")).toEqual([false]);
  });

  it("takes longer to roll and turn a longer draw, at the same pace", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ ...DRAWING, drawMs: 10_000 }));
    // The first place settles at 6850 ms
    vi.advanceTimersByTime(6800);
    expect(lit()).toEqual([false, false]);
    vi.advanceTimersByTime(100);
    expect(lit()).toEqual([true, false]);

    board.show(
      giveaway({
        ...DRAWING,
        draw: "wheel",
        drawId: "d2",
        drawn: [0],
        drawMs: 10_000,
      }),
    );
    const shares = NAMES.map(() => ({ share: 0.2 }));
    // 8 turns for 10 s, as 4 for 5 s
    expect(turned($(".polls-disc")!)).toBeCloseTo(
      landingAngle(0, shares, 1, "d2", 8),
    );
  });

  it("shows the newest entrants, adding only a new one", () => {
    const join = (key: number, name: string) => ({ key, name, picture: "" });
    const joined = () => all(".polls-join-name").map((n) => n.textContent);
    board = createPollsBoard(root);
    board.show(giveaway({ joins: [join(2, "Kai"), join(1, "Sora")] }));
    expect(joined()).toEqual(["Kai", "Sora"]);
    const kai = all(".polls-join")[0];

    board.show(
      giveaway({ joins: [join(4, "Ana"), join(3, "Mika"), join(2, "Kai")] }),
    );
    expect(joined()).toEqual(["Ana", "Mika", "Kai"]);
    // Kai keeps its node, so only the new ones come in
    expect(all(".polls-join")[2]).toBe(kai);
    expect(all(".polls-join .polls-initial")[0].textContent).toBe("A");

    board.show(giveaway({ phase: "closed", chip: "", joins: [] }));
    expect($(".polls-joins")!.hidden).toBe(true);
  });

  it("hides the words beside the keyword when there are none", () => {
    board = createPollsBoard(root);
    board.show(giveaway({ help: "" }));

    expect($(".polls-enter-text")!.hidden).toBe(true);
    expect($(".polls-keyword")!.hidden).toBe(false);
  });

  describe("elimination", () => {
    const tiles = (cls: string) =>
      all(".polls-tile").map((t) => t.classList.contains(cls));
    const total = () => $(".polls-total")!.textContent;

    it("knocks its entrants out on its own clock, leaving ghosts in place", () => {
      board = createPollsBoard(root);
      board.show(giveaway(ELIMINATING));

      expect(all(".polls-tile-name").map((n) => n.textContent)).toEqual([
        ...NAMES,
        "Mia",
      ]);
      expect($(".polls-slots")!.hidden).toBe(true);
      expect(tiles("polls-gone")).toEqual(Array(6).fill(false));
      expect(total()).toBe("6 left");
      expect($(".polls-help")!.textContent).toBe("Picking a winner");

      vi.advanceTimersByTime(1000);
      expect(tiles("polls-gone")).toEqual([
        true,
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(tiles("polls-still")).toEqual(Array(6).fill(false));
      expect(total()).toBe("5 left");
      expect(tiles("polls-lit")).toEqual(Array(6).fill(false));

      vi.advanceTimersByTime(3000);
      // Every tile keeps its place
      expect(all(".polls-tile")).toHaveLength(6);
      expect(tiles("polls-gone")).toEqual([
        true,
        false,
        true,
        true,
        true,
        true,
      ]);
      expect(total()).toBe("1 left");
      // The last knockout lights who's left, with the one sweep
      expect(tiles("polls-lit")).toEqual([
        false,
        true,
        false,
        false,
        false,
        false,
      ]);
      expect(tiles("polls-sweep")[1]).toBe(true);
      // Nothing ticks once the last went
      expect(vi.getTimerCount()).toBe(0);
    });

    it("gives way to the winners' places once drawn", () => {
      board = createPollsBoard(root);
      board.show(giveaway(ELIMINATING));
      vi.advanceTimersByTime(5000);
      board.show(
        giveaway({
          ...ELIMINATING,
          phase: "drawn",
          help: "Sora wins",
          total: "6 entered",
        }),
      );

      expect($(".polls-tiles")!.hidden).toBe(true);
      expect($(".polls-slots")!.hidden).toBe(false);
      expect(names()).toEqual(["Sora"]);
      expect(lit()).toEqual([true]);
      // It swept in the grid already
      expect(lit("polls-sweep")).toEqual([false]);
      expect(total()).toBe("6 entered");
    });

    it("shows who went before the page opened as ghosts at once", () => {
      board = createPollsBoard(root);
      board.show(giveaway({ ...ELIMINATING, elapsed: 2500 }));

      expect(tiles("polls-gone")).toEqual([
        true,
        false,
        true,
        false,
        false,
        false,
      ]);
      expect(tiles("polls-still")).toEqual([
        true,
        false,
        true,
        false,
        false,
        false,
      ]);
      expect(total()).toBe("4 left");
      vi.advanceTimersByTime(500);
      expect(tiles("polls-gone")[3]).toBe(true);
      expect(tiles("polls-still")[3]).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(tiles("polls-sweep")[1]).toBe(true);
    });

    it("lights who's left without a sweep when they were left before", () => {
      board = createPollsBoard(root);
      board.show(giveaway({ ...ELIMINATING, elapsed: 4500 }));

      expect(tiles("polls-lit")[1]).toBe(true);
      expect(tiles("polls-sweep")[1]).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("shows its end at once without motion", () => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("reduce"),
      }));
      board = createPollsBoard(root);
      board.show(giveaway(ELIMINATING));

      expect(tiles("polls-gone").filter(Boolean)).toHaveLength(5);
      expect(tiles("polls-lit")[1]).toBe(true);
      expect(total()).toBe("1 left");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("plays a redraw's own elimination", () => {
      board = createPollsBoard(root);
      board.show(giveaway(ELIMINATING));
      vi.advanceTimersByTime(5000);
      const ana = { name: "Ana", picture: "" };
      board.show(
        giveaway({
          ...ELIMINATING,
          drawId: "d2",
          shown: [ana, { name: "Ren", picture: "" }],
          picks: [0],
          out: [{ at: 2000, index: 1 }],
          left: [
            { at: 0, text: "2 left" },
            { at: 2000, text: "1 left" },
          ],
        }),
      );

      expect(all(".polls-tile-name").map((n) => n.textContent)).toEqual([
        "Ana",
        "Ren",
      ]);
      expect(tiles("polls-gone")).toEqual([false, false]);
      expect(total()).toBe("2 left");
      vi.advanceTimersByTime(2000);
      expect(tiles("polls-gone")).toEqual([false, true]);
      expect(tiles("polls-lit")).toEqual([true, false]);
    });
  });

  it("shows the winners at once without motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
    }));
    board = createPollsBoard(root);
    board.show(giveaway(DRAWING));

    expect(names()).toEqual(["Sora", "Kai"]);
    // Its stylesheet makes the sweep a short fade
    expect(lit("polls-sweep")).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timers on destroy", () => {
    board = createPollsBoard(root);
    board.show(
      cards({ ...GIVEAWAY, ...DRAWING }, { ...WHEEL, spin: spin("s1") }),
    );
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    board.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("createPollsBoard's wheel", () => {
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
    vi.unstubAllGlobals();
  });

  it("shows its title in the head", () => {
    board = createPollsBoard(root);
    board.show(wheel({ title: "Dares" }));

    expect($(".polls-head")!.hidden).toBe(false);
    expect($(".polls-title")!.textContent).toBe("Dares");
    expect($(".polls-time")!.hidden).toBe(true);
  });

  it("draws its segments as a disc, their labels along their middles", () => {
    board = createPollsBoard(root);
    board.show(wheel());
    const disc = $(".polls-disc")!;

    expect($(".polls-head")!.hidden).toBe(true);
    expect(all(".polls-slice").map((s) => s.textContent)).toEqual([
      "Push-ups",
      "Sing",
      "Nothing",
    ]);
    // The right half's from the hub out, the left half's from the rim in
    expect(all(".polls-slice").map((s) => s.style.transform)).toEqual([
      "rotate(-45deg)",
      "rotate(90deg)",
      "rotate(405deg)",
    ]);
    expect(
      all(".polls-slice").map((s) => s.classList.contains("polls-flip")),
    ).toEqual([false, false, true]);
    expect(all(".polls-slice")[2].style.color).toBe("rgb(241, 245, 249)");
    expect(disc.classList.contains("polls-turning")).toBe(false);
    expect($(".polls-result")!.hidden).toBe(true);
    expect($(".polls-help")!.textContent).toBe("Type !spin to spin");
    expect($(".polls-total")!.hidden).toBe(true);
  });

  it("names a wheel down to one segment upright, off the disc", () => {
    board = createPollsBoard(root);
    board.show(wheel());
    expect($(".polls-whole")!.hidden).toBe(true);

    board.show(
      wheel({
        segments: [
          { text: "Sora", color: "#f43f5e", ink: "#121212", share: 1 },
        ],
      }),
    );

    expect(all(".polls-slice")).toHaveLength(0);
    expect($(".polls-whole")!.hidden).toBe(false);
    expect($(".polls-whole")!.textContent).toBe("Sora");
    expect($(".polls-whole")!.style.color).toBe("rgb(18, 18, 18)");
    // Outside the disc, so the turn doesn't take it along
    expect($(".polls-disc")!.contains($(".polls-whole"))).toBe(false);
  });

  it("turns to the spin's segment, then says what it landed on and who spun it", () => {
    board = createPollsBoard(root);
    board.show(wheel());
    board.show(
      wheel({
        spin: spin("s1"),
        by: "Sora",
        picture: "https://pics/sora.png",
        waiting: "2 waiting",
      }),
    );
    const disc = $(".polls-disc")!;

    expect(disc.classList.contains("polls-turning")).toBe(true);
    expect(disc.style.transitionDuration).toBe("6000ms");
    expect(turned(disc)).toBeCloseTo(
      landingAngle(0, WHEEL.segments, 1, "s1", 6),
    );
    expect($(".polls-total")!.textContent).toBe("2 waiting");
    expect($(".polls-result")!.hidden).toBe(true);

    vi.advanceTimersByTime(6000);
    expect($(".polls-result")!.hidden).toBe(false);
    expect($(".polls-result-text")!.textContent).toBe("Sing");
    expect($(".polls-by")!.textContent).toBe("Sora");
    expect($(".polls-result .polls-picture")!.getAttribute("src")).toBe(
      "https://pics/sora.png",
    );

    // The same spin again doesn't turn it again
    const at = disc.style.transform;
    board.show(wheel({ spin: spin("s1", 7000), result: "Sing", by: "Sora" }));
    expect(disc.style.transform).toBe(at);

    board.show(wheel());
    expect($(".polls-result")!.hidden).toBe(true);

    // The next spin turns from where it stopped
    const from = turned(disc) % 360;
    board.show(wheel({ spin: spin("s2") }));
    expect(turned(disc)).toBeCloseTo(
      landingAngle(from, WHEEL.segments, 1, "s2", 6),
    );
    vi.advanceTimersByTime(6000);
    // The streamer's spin names nobody
    expect($(".polls-result .polls-face")!.hidden).toBe(true);
    expect($(".polls-by")!.hidden).toBe(true);
  });

  it("catches up with a spin that began before the page opened", () => {
    board = createPollsBoard(root);
    board.show(wheel({ spin: spin("s1", 4000) }));
    const disc = $(".polls-disc")!;

    expect(disc.style.transitionDelay).toBe("-4000ms");
    vi.advanceTimersByTime(2000);
    expect($(".polls-result")!.hidden).toBe(false);

    board.destroy();
    board = createPollsBoard(root);
    board.show(wheel({ spin: spin("s1", 6500) }));
    expect($(".polls-disc")!.classList.contains("polls-turning")).toBe(false);
    expect($(".polls-result-text")!.textContent).toBe("Sing");
  });

  it("lands at once without motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    board = createPollsBoard(root);
    board.show(wheel({ spin: spin("s1") }));

    expect($(".polls-disc")!.classList.contains("polls-turning")).toBe(false);
    expect($(".polls-result-text")!.textContent).toBe("Sing");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("turns TikTok's chosen gifts after its help line", () => {
    board = createPollsBoard(root);
    board.show(
      wheel({ gifts: ["https://gifts/1.png", "https://gifts/2.png"] }),
    );

    const gifts = all(".polls-help .polls-gift");
    expect(gifts.map((g) => g.classList.contains("polls-on"))).toEqual([
      true,
      false,
    ]);
    vi.advanceTimersByTime(TURN_MS);
    expect(gifts.map((g) => g.classList.contains("polls-on"))).toEqual([
      false,
      true,
    ]);
  });
});
