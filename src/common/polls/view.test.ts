import { describe, expect, it } from "vitest";
import { PollsSettingsSchema } from "../schemas/polls";
import type { PollRun } from "../types/polls";
import { pollCardView, pollsLookView, pollsView, samplePollRun } from "./view";

const deps = { giftPicture: (id: number) => `https://gifts/${id}.png` };

const run = (patch: Partial<PollRun> = {}): PollRun => ({
  id: "r1",
  question: "Which game next?",
  votes: "chat",
  options: [
    { text: "Minecraft", gift: 5655, count: 6 },
    { text: "Roblox", gift: 5827, count: 3 },
    { text: "Fortnite", gift: null, count: 1 },
  ],
  remaining: 42_000,
  ended: false,
  ...patch,
});

describe("pollCardView", () => {
  it("numbers the options, shares the votes and leads with the most", () => {
    const card = pollCardView(run(), "en", deps);

    expect(card.rows.map((row) => [row.chip, row.percent, row.lead])).toEqual([
      ["1", 60, true],
      ["2", 30, false],
      ["3", 10, false],
    ]);
    expect(card.rows[0].gift).toBeNull();
    expect(card.help).toBe("Type the number to vote");
    expect(card.total).toBe("10 votes");
    expect(card.remaining).toBe(42_000);
  });

  it("shows each option's gift, blank for one without, with gift votes", () => {
    const card = pollCardView(run({ votes: "gift" }), "en", deps);

    expect(card.rows.map((row) => [row.chip, row.gift])).toEqual([
      [null, "https://gifts/5655.png"],
      [null, "https://gifts/5827.png"],
      [null, ""],
    ]);
    expect(card.help).toBe("Send its gift to vote");
  });

  it("says who won once it ended, a tie, or no votes, with no time left", () => {
    expect(pollCardView(run({ ended: true }), "en", deps)).toMatchObject({
      help: "Minecraft wins",
      remaining: null,
      ended: true,
    });
    const tied = run({
      ended: true,
      options: [
        { text: "A", gift: null, count: 2 },
        { text: "B", gift: null, count: 2 },
      ],
    });
    const card = pollCardView(tied, "en", deps);
    expect(card.help).toBe("It's a tie");
    expect(card.rows.every((row) => row.lead)).toBe(true);
    const none = run({
      ended: true,
      options: [
        { text: "A", gift: null, count: 0 },
        { text: "B", gift: null, count: 0 },
      ],
    });
    expect(pollCardView(none, "en", deps)).toMatchObject({
      help: "No votes",
      total: "0 votes",
    });
    expect(pollCardView(none, "en", deps).rows.some((row) => row.lead)).toBe(
      false,
    );
  });

  it("writes its texts in the app's language", () => {
    const card = pollCardView(run({ ended: true }), "es-419", deps);

    expect(card.help).toBe("Gana Minecraft");
    expect(pollCardView(run(), "es-419", deps).total).toBe("10 votos");
  });
});

describe("pollsView", () => {
  it("stacks the running poll's card under the look, none without one", () => {
    const settings = PollsSettingsSchema.parse({});

    expect(pollsView({ poll: run() }, settings, "en", deps).cards).toEqual([
      pollCardView(run(), "en", deps),
    ]);
    expect(pollsView({ poll: null }, settings, "en", deps)).toEqual({
      look: pollsLookView(settings.look),
      cards: [],
    });
  });
});

describe("pollsLookView", () => {
  it("makes the quieter colors from the text's, with no color-mix", () => {
    const look = pollsLookView(
      PollsSettingsSchema.parse({ look: { text_color: "#ffffffcc" } }).look,
    );

    expect(look.muted).toBe("#ffffff9e");
    expect(look.fill).toBe("#ffffff3d");
    expect(look.track).toBe("#ffffff1a");
    expect(look.size).toBe(1);
  });
});

describe("samplePollRun", () => {
  it("previews the setup with sample votes and names blank options", () => {
    const setup = PollsSettingsSchema.parse({
      poll: {
        question: " Next? ",
        options: [{ text: "Yes" }, { text: " " }],
        seconds: 30,
      },
    }).poll;

    expect(samplePollRun(setup, "en")).toEqual({
      id: "sample",
      question: "Next?",
      votes: "chat",
      options: [
        { text: "Yes", gift: null, count: 62 },
        { text: "Option 2", gift: null, count: 23 },
      ],
      remaining: 30_000,
      ended: false,
    });
  });
});
