import { describe, expect, it } from "vitest";
import { PollsSettingsSchema } from "../schemas/polls";
import type { Platform } from "../types/connector";
import type { PollRun } from "../types/polls";
import { pollCardView, pollsLookView, pollsView, samplePollRun } from "./view";

const platforms: Platform[] = ["tiktok", "twitch"];
const deps = {
  giftPicture: (id: number) => `https://gifts/${id}.png`,
  platforms,
};

const run = (patch: Partial<PollRun> = {}): PollRun => ({
  id: "r1",
  question: "Which game next?",
  votes: "chat",
  tiktok: "coins",
  tiktokGifts: [],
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

  it("shows an option's own gift while TikTok counts a gift per option, naming what the platforms send", () => {
    const gifts = pollCardView(
      run({ votes: "both", tiktok: "gifts" }),
      "en",
      deps,
    );

    expect(gifts.rows.map((row) => [row.chip, row.gift])).toEqual([
      ["1", "https://gifts/5655.png"],
      ["2", "https://gifts/5827.png"],
      ["3", null],
    ]);
    expect(gifts.help).toBe(
      "Type the number, and add votes with gifts or Bits",
    );
    // With coins, any gift votes for the typed number: no gift shows
    const both = pollCardView(run({ votes: "both" }), "en", deps);
    expect(both.rows.every((row) => row.gift === null)).toBe(true);
    expect(both.help).toBe("Type the number, and add votes with gifts or Bits");
    expect(pollCardView(run({ votes: "paid" }), "en", deps).help).toBe(
      "Type the number, then send gifts or Bits",
    );
    const kick = { ...deps, platforms: ["kick"] as Platform[] };
    const noTikTok = pollCardView(
      run({ votes: "paid", tiktok: "gifts" }),
      "en",
      kick,
    );
    expect(noTikTok.help).toBe("Type the number, then send Kicks");
    // A gift saved while the profile had TikTok can't vote now
    expect(noTikTok.rows.every((row) => row.gift === null)).toBe(true);
  });

  it("says to send an option's gift on TikTok alone, with a gift per option", () => {
    const tiktok = { ...deps, platforms: ["tiktok"] as Platform[] };
    const paid = run({ votes: "paid", tiktok: "gifts" });

    expect(pollCardView(paid, "en", tiktok).help).toBe(
      "Send an option's gift to vote",
    );
    expect(pollCardView({ ...paid, votes: "both" }, "en", tiktok).help).toBe(
      "Type the number, or send its gift",
    );
    expect(pollCardView(paid, "es-419", tiktok).help).toBe(
      "Envía el regalo de una opción para votar",
    );
  });

  it("shows the chosen gifts after the help line while it runs", () => {
    const chosen = run({
      votes: "paid",
      tiktok: "chosen",
      tiktokGifts: [5655, 5827],
    });
    const tiktok = { ...deps, platforms: ["tiktok"] as Platform[] };

    expect(pollCardView(chosen, "en", tiktok)).toMatchObject({
      help: "Type the number, then send one of these gifts",
      gifts: ["https://gifts/5655.png", "https://gifts/5827.png"],
    });
    expect(pollCardView({ ...chosen, votes: "both" }, "en", tiktok).help).toBe(
      "Type the number, and add votes with these gifts",
    );
    const one = { ...chosen, tiktokGifts: [5655] };
    expect(pollCardView(one, "en", tiktok).help).toBe(
      "Type the number, then send this gift",
    );
    expect(pollCardView(one, "es-419", tiktok).help).toBe(
      "Escribe el número y envía este regalo",
    );
    // With more platforms the usual line, the gifts after it, and no option's
    const several = pollCardView(chosen, "en", deps);
    expect(several).toMatchObject({
      help: "Type the number, then send gifts or Bits",
      gifts: ["https://gifts/5655.png", "https://gifts/5827.png"],
    });
    expect(several.rows.every((row) => row.gift === null)).toBe(true);
    // A picture the gift list misses is left out
    const missing = {
      ...deps,
      giftPicture: (id: number) =>
        id === 5655 ? "" : `https://gifts/${id}.png`,
    };
    expect(pollCardView(chosen, "en", missing).gifts).toEqual([
      "https://gifts/5827.png",
    ]);
    // Once it ended, or without TikTok, none
    expect(
      pollCardView({ ...chosen, ended: true }, "en", tiktok).gifts,
    ).toEqual([]);
    const kick = { ...deps, platforms: ["kick"] as Platform[] };
    expect(pollCardView(chosen, "en", kick).gifts).toEqual([]);
  });

  it("shows whole votes when rates make fractions", () => {
    const card = pollCardView(
      run({
        options: [
          { text: "A", gift: null, count: 1.5 },
          { text: "B", gift: null, count: 2.25 },
        ],
      }),
      "en",
      deps,
    );

    expect(card.total).toBe("4 votes");
    expect(card.rows.map((row) => [row.percent, row.lead])).toEqual([
      [40, false],
      [60, true],
    ]);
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
    expect(pollCardView(run({ votes: "paid" }), "es-419", deps).help).toBe(
      "Escribe el número y envía regalos o Bits",
    );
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
      tiktok: "coins",
      tiktokGifts: [],
      options: [
        { text: "Yes", gift: null, count: 62 },
        { text: "Option 2", gift: null, count: 23 },
      ],
      remaining: 30_000,
      ended: false,
    });
  });
});
