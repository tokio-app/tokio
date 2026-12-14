import { describe, expect, it } from "vitest";
import { PollsSettingsSchema } from "../schemas/polls";
import type { Platform } from "../types/connector";
import type { PollRun } from "../types/polls";
import {
  pollCardView,
  pollHelp,
  pollsLookView,
  pollsView,
  samplePollRun,
} from "./view";

const platforms: Platform[] = ["tiktok", "twitch"];
const deps = {
  giftPicture: (id: number) => `https://gifts/${id}.png`,
  platforms,
};

const modes = (patch: Partial<PollRun["modes"]>) => ({
  modes: { ...run().modes, ...patch },
});
const only = (...platforms: Platform[]) => ({ ...deps, platforms });

const run = (patch: Partial<PollRun> = {}): PollRun => ({
  id: "r1",
  question: "Which game next?",
  modes: { tiktok: "chat", twitch: "chat", youtube: "chat", kick: "chat" },
  help: null,
  tiktok: "coins",
  tiktokGifts: [],
  options: [
    { text: "Minecraft", gifts: [5655], color: null, count: 6 },
    { text: "Roblox", gifts: [5827, 6369], color: null, count: 3 },
    { text: "Fortnite", gifts: [], color: null, count: 1 },
  ],
  sort: false,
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
    expect(card.rows[0].gifts).toEqual([]);
    expect(card.help).toBe("Type the number to vote");
    expect(card.total).toBe("10 votes");
    expect(card.remaining).toBe(42_000);
  });

  it("names what's sent where sending adds votes for the number typed", () => {
    const both = pollCardView(
      run(modes({ tiktok: "both", twitch: "both" })),
      "en",
      deps,
    );
    expect(both.help).toBe("Type the number, and add votes with gifts or Bits");
    expect(both.rows.every((row) => row.gifts.length === 0)).toBe(true);
    expect(pollCardView(run(modes({ twitch: "both" })), "en", deps).help).toBe(
      "Type the number, and add votes with Bits",
    );
    // A mode saved for a platform the profile dropped counts nothing
    expect(pollCardView(run(modes({ kick: "both" })), "en", deps).help).toBe(
      "Type the number to vote",
    );
  });

  it("shows each option's gifts while TikTok is on gifts", () => {
    const gifts = run(modes({ tiktok: "gifts" }));
    const card = pollCardView(gifts, "en", only("tiktok"));

    expect(card.help).toBe("Send an option's gift to vote");
    // Nobody types: the gifts take the numbers' place
    expect(card.giftChips).toBe(true);
    expect(card.rows.map((row) => row.gifts)).toEqual([
      ["https://gifts/5655.png"],
      ["https://gifts/5827.png", "https://gifts/6369.png"],
      [],
    ]);
    expect(pollCardView(gifts, "es-419", only("tiktok")).help).toBe(
      "Envía el regalo de una opción para votar",
    );
    // Other platforms still type, which TikTok's viewers can't
    expect(pollCardView(gifts, "en", deps)).toMatchObject({
      help: "Send an option's gift on TikTok, or type the number on Twitch",
      giftChips: false,
    });
    expect(
      pollCardView(
        { ...gifts, ...modes({ tiktok: "gifts", twitch: "both" }) },
        "en",
        only("tiktok", "twitch", "kick"),
      ).help,
    ).toBe(
      "Send an option's gift on TikTok, or type the number on Twitch and Kick and add votes with Bits",
    );
    // A gift picture the list misses is left out
    const missing = {
      ...only("tiktok"),
      giftPicture: (id: number) =>
        id === 5827 ? "" : `https://gifts/${id}.png`,
    };
    expect(pollCardView(gifts, "en", missing).rows[1].gifts).toEqual([
      "https://gifts/6369.png",
    ]);
    // Without TikTok, its gifts can't vote
    const kick = pollCardView(gifts, "en", only("kick"));
    expect(kick.help).toBe("Type the number to vote");
    expect(kick.rows.every((row) => row.gifts.length === 0)).toBe(true);
  });

  it("shows the chosen gifts after the help line while it runs", () => {
    const chosen = run({
      ...modes({ tiktok: "both" }),
      tiktok: "chosen",
      tiktokGifts: [5655, 5827],
    });
    const pictures = ["https://gifts/5655.png", "https://gifts/5827.png"];

    expect(pollCardView(chosen, "en", only("tiktok"))).toMatchObject({
      help: "Type the number, and add votes with these gifts",
      gifts: pictures,
    });
    // Only TikTok adds votes: Twitch's viewers type
    expect(pollCardView(chosen, "en", deps).help).toBe(
      "Type the number, and add votes with these gifts",
    );
    const one = { ...chosen, tiktokGifts: [5655] };
    expect(pollCardView(one, "en", only("tiktok")).help).toBe(
      "Type the number, and add votes with this gift",
    );
    expect(pollCardView(one, "es-419", only("tiktok")).help).toBe(
      "Escribe el número y suma votos con este regalo",
    );
    // With Bits too the usual line, the gifts after it, and no option's
    const several = pollCardView(
      { ...chosen, ...modes({ tiktok: "both", twitch: "both" }) },
      "en",
      deps,
    );
    expect(several).toMatchObject({
      help: "Type the number, and add votes with gifts or Bits",
      gifts: pictures,
    });
    expect(several.rows.every((row) => row.gifts.length === 0)).toBe(true);
    // Once it ended, or without TikTok, none
    expect(pollCardView({ ...chosen, ended: true }, "en", deps).gifts).toEqual(
      [],
    );
    expect(pollCardView(chosen, "en", only("kick")).gifts).toEqual([]);
  });

  it("shows each option's votes, its share or both, as the look says", () => {
    const shown = (numbers: "percent" | "votes" | "both") =>
      pollCardView(run(), "en", deps, {
        show_title: true,
        show_time: true,
        show_total: true,
        numbers,
      }).rows.map((row) => [row.votes, row.share]);

    expect(shown("percent")[0]).toEqual(["", "60%"]);
    expect(shown("votes")[0]).toEqual(["6", ""]);
    expect(shown("both")).toEqual([
      ["6", "60%"],
      ["3", "30%"],
      ["1", "10%"],
    ]);
    // Many votes read short, fractions whole
    const many = run({
      options: [
        { text: "A", gifts: [], color: null, count: 12_345 },
        { text: "B", gifts: [], color: null, count: 2.6 },
      ],
    });
    expect(
      pollCardView(many, "en", deps, {
        show_title: true,
        show_time: true,
        show_total: true,
        numbers: "votes",
      }).rows.map((row) => row.votes),
    ).toEqual(["12.3K", "3"]);
  });

  it("leaves out the question, the time and the total the look hides", () => {
    const card = pollCardView(run(), "en", deps, {
      show_title: false,
      show_time: false,
      show_total: false,
      numbers: "percent",
    });

    expect(card).toMatchObject({ title: "", remaining: null, total: "" });
  });

  it("puts the leader first while the options move by their votes", () => {
    const tie = run({
      sort: true,
      options: [
        { text: "A", gifts: [], color: null, count: 1 },
        { text: "B", gifts: [], color: "#3b82f6", count: 5 },
        { text: "C", gifts: [], color: null, count: 5 },
      ],
    });

    const rows = pollCardView(tie, "en", deps).rows;
    // A tie keeps the options' order, and each row its number and color
    expect(rows.map((row) => [row.key, row.chip, row.color])).toEqual([
      [1, "2", "#3b82f6"],
      [2, "3", null],
      [0, "1", null],
    ]);
    expect(
      pollCardView({ ...tie, sort: false }, "en", deps).rows.map(
        (row) => row.key,
      ),
    ).toEqual([0, 1, 2]);
  });

  it("takes the streamer's instructions, or none, while it runs", () => {
    const chosen = run({
      ...modes({ tiktok: "both" }),
      tiktok: "chosen",
      tiktokGifts: [5655],
    });
    const tiktok = only("tiktok");

    expect(
      pollCardView({ ...chosen, help: "Roses for 1!" }, "en", tiktok),
    ).toMatchObject({
      help: "Roses for 1!",
      gifts: ["https://gifts/5655.png"],
    });
    expect(pollCardView({ ...chosen, help: "" }, "en", tiktok)).toMatchObject({
      help: "",
      gifts: [],
    });
    // Who won shows all the same
    expect(
      pollCardView({ ...chosen, help: "", ended: true }, "en", tiktok).help,
    ).toBe("Minecraft wins");
  });

  it("shows whole votes when rates make fractions", () => {
    const card = pollCardView(
      run({
        options: [
          { text: "A", gifts: [], color: null, count: 1.5 },
          { text: "B", gifts: [], color: null, count: 2.25 },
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
        { text: "A", gifts: [], color: null, count: 2 },
        { text: "B", gifts: [], color: null, count: 2 },
      ],
    });
    const card = pollCardView(tied, "en", deps);
    expect(card.help).toBe("It's a tie");
    expect(card.rows.every((row) => row.lead)).toBe(true);
    const none = run({
      ended: true,
      options: [
        { text: "A", gifts: [], color: null, count: 0 },
        { text: "B", gifts: [], color: null, count: 0 },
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
    expect(
      pollCardView(
        run(modes({ tiktok: "both", twitch: "both" })),
        "es-419",
        deps,
      ).help,
    ).toBe("Escribe el número y suma votos con regalos o Bits");
    expect(
      pollCardView(run(modes({ tiktok: "gifts" })), "es-419", deps).help,
    ).toBe(
      "Envía el regalo de una opción en TikTok o escribe el número en Twitch",
    );
  });
});

describe("pollsView", () => {
  it("stacks the running poll's card under the look, none without one", () => {
    const settings = PollsSettingsSchema.parse({});

    expect(
      pollsView(
        { poll: run(), giveaway: null, wheel: null, results: [] },
        settings,
        "en",
        deps,
      ).cards,
    ).toEqual([pollCardView(run(), "en", deps)]);
    expect(
      pollsView(
        { poll: null, giveaway: null, wheel: null, results: [] },
        settings,
        "en",
        deps,
      ),
    ).toEqual({
      look: pollsLookView(settings.look),
      cards: [],
    });
  });
});

describe("pollsLookView", () => {
  it("makes the muted color from the text's, with no color-mix", () => {
    const look = pollsLookView(
      PollsSettingsSchema.parse({ look: { text_color: "#ffffffcc" } }).look,
    );

    expect(look.muted).toBe("#ffffff9e");
    // The bars' colors are their own
    expect(look.fill).toBe("#f1f5f93d");
    expect(look.track).toBe("#f1f5f91a");
    expect(look.size).toBe(1);
  });

  it("turns the shape's settings into the factors the stylesheet takes", () => {
    const look = pollsLookView(
      PollsSettingsSchema.parse({
        look: { corners: 0, border: 4, bar_size: 200, spacing: "roomy" },
      }).look,
    );

    expect(look).toMatchObject({
      radius: 0,
      borderWidth: 0.1,
      bar: 2,
      spacing: "roomy",
    });
    expect(pollsLookView(PollsSettingsSchema.parse({}).look)).toMatchObject({
      radius: 1,
      borderWidth: 0,
      bar: 1,
    });
  });
});

describe("pollHelp", () => {
  it('gives the streamer\'s instructions trimmed, null for the automatic ones, "" for none', () => {
    expect(pollHelp({ help: " Go! ", show_help: true })).toBe("Go!");
    expect(pollHelp({ help: "  ", show_help: true })).toBeNull();
    expect(pollHelp({ help: "Go!", show_help: false })).toBe("");
  });
});

describe("samplePollRun", () => {
  it("colors the options by place while each has its own", () => {
    const setup = PollsSettingsSchema.parse({
      poll: {
        option_colors: true,
        sort: true,
        options: [
          { text: "A" },
          { text: "B", color: "#000000" },
          { text: "C" },
        ],
      },
    }).poll;

    const sample = samplePollRun(setup, "en");
    expect(sample.options.map((option) => option.color)).toEqual([
      "#f43f5e",
      "#000000",
      "#f59e0b",
    ]);
    expect(sample.sort).toBe(true);
  });

  it("previews the setup with sample votes and names blank options", () => {
    const setup = PollsSettingsSchema.parse({
      poll: {
        question: " Next? ",
        options: [
          { text: "Yes", gifts: [{ gift: 5655, votes: 3 }] },
          { text: " " },
        ],
        seconds: 30,
        tiktok: { mode: "both", counts: "chosen", chosen: [{ gift: 6369 }] },
        kick: { mode: "both" },
      },
    }).poll;

    expect(samplePollRun(setup, "en")).toEqual({
      id: "sample",
      question: "Next?",
      modes: { tiktok: "both", twitch: "chat", youtube: "chat", kick: "both" },
      help: null,
      tiktok: "chosen",
      tiktokGifts: [6369],
      options: [
        { text: "Yes", gifts: [5655], color: null, count: 62 },
        { text: "Option 2", gifts: [], color: null, count: 23 },
      ],
      sort: false,
      remaining: 30_000,
      ended: false,
    });
  });
});
