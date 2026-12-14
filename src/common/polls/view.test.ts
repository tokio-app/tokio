import { describe, expect, it } from "vitest";
import { PollsSettingsSchema } from "../schemas/polls";
import type { Platform } from "../types/connector";
import {
  GIVEAWAY_DRAW_MS,
  type GiveawayRun,
  type PollRun,
  WHEEL_RESULT_MS,
  WHEEL_SPIN_MS,
  type WheelRun,
} from "../types/polls";
import {
  giveawayCardView,
  inkOn,
  pollCardView,
  pollHelp,
  pollsLookView,
  pollsView,
  sampleGiveawayRun,
  samplePollRun,
  sampleWheelRun,
  wheelCardView,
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

const sora = {
  name: "Sora",
  picture: "https://pics/sora.png",
  platform: "tiktok" as const,
};
const kai = { name: "Kai", picture: "", platform: "twitch" as const };

const giveaway = (patch: Partial<GiveawayRun> = {}): GiveawayRun => ({
  id: "g1",
  prize: "Signed jersey",
  keyword: "!join",
  phase: "open",
  entrants: 128,
  names: ["Sora", "Kai", "Leo"],
  winners: [],
  draw: "roll",
  drawId: null,
  drawn: [],
  elapsed: 0,
  remaining: 30_000,
  ...patch,
});

describe("giveawayCardView", () => {
  it("says what to type while it's open, and how many entered", () => {
    const card = giveawayCardView(giveaway(), "en", deps);

    expect(card).toMatchObject({
      kind: "giveaway",
      title: "Signed jersey",
      chip: "!join",
      help: "to enter",
      total: "128 entered",
      remaining: 30_000,
      drawMs: GIVEAWAY_DRAW_MS,
    });
    expect(giveawayCardView(giveaway({ entrants: 1 }), "es-419").total).toBe(
      "1 participante",
    );
  });

  it("closes, draws and names its winners", () => {
    const closed = giveawayCardView(giveaway({ phase: "closed" }), "en");
    expect([closed.chip, closed.help, closed.remaining]).toEqual([
      "",
      "Entries closed",
      null,
    ]);

    const drawing = giveaway({
      phase: "drawing",
      winners: [sora, kai, sora],
      drawId: "d1",
      drawn: [0, 1, 2],
      elapsed: 1200,
    });
    expect(giveawayCardView(drawing, "en")).toMatchObject({
      help: "Picking 3 winners",
      drawId: "d1",
      drawn: [0, 1, 2],
      elapsed: 1200,
    });
    // A redraw picks one place again
    expect(giveawayCardView({ ...drawing, drawn: [1] }, "en").help).toBe(
      "Picking a winner",
    );

    const one = giveaway({ phase: "drawn", winners: [sora] });
    expect(giveawayCardView(one, "en").help).toBe("Sora wins");
    const two = giveaway({ phase: "drawn", winners: [sora, kai] });
    expect(giveawayCardView(two, "en").help).toBe("Sora and Kai win");
    expect(giveawayCardView(two, "es-419").help).toBe("Ganan Sora y Kai");
    expect(giveawayCardView(one, "es-419").help).toBe("Gana Sora");
  });
});

describe("inkOn", () => {
  it("picks Paper or Ink by the color's luminance", () => {
    expect(inkOn("#121212")).toBe("#f1f5f9");
    expect(inkOn("#7f1d1d")).toBe("#f1f5f9");
    expect(inkOn("#ffffff")).toBe("#121212");
    expect(inkOn("#f43f5e")).toBe("#121212");
    // An alpha doesn't count
    expect(inkOn("#000000ff")).toBe("#f1f5f9");
  });
});

const wheel = (patch: Partial<WheelRun> = {}): WheelRun => ({
  id: "w1",
  segments: [
    { text: "Push-ups", chance: 1, color: "#121212" },
    { text: "Sing", chance: 2, color: "#ffffff" },
    { text: "Nothing", chance: 1, color: "#3b82f6" },
  ],
  command: "!spin",
  gifts: [],
  sends: [],
  reward: "",
  spin: null,
  waiting: 0,
  ...patch,
});

describe("wheelCardView", () => {
  it("draws each segment as big as its chance, its words in the ink that reads", () => {
    const card = wheelCardView(wheel(), "en", deps);

    expect(card.segments.map((s) => [s.share, s.ink])).toEqual([
      [0.25, "#f1f5f9"],
      [0.5, "#121212"],
      [0.25, "#121212"],
    ]);
    expect([card.spin, card.result, card.by, card.waiting]).toEqual([
      null,
      "",
      "",
      "",
    ]);
  });

  it("names what it landed on once the spin's turn is over", () => {
    const spin = {
      id: "s1",
      at: 1,
      by: sora,
      via: "command" as const,
      gift: null,
      elapsed: 1000,
    };
    const turning = wheelCardView(wheel({ spin, waiting: 3 }), "en", deps);
    expect(turning.spin).toEqual({
      id: "s1",
      at: 1,
      elapsed: 1000,
      spinMs: WHEEL_SPIN_MS,
      resultMs: WHEEL_RESULT_MS,
    });
    expect(turning.result).toBe("");
    expect(turning.by).toBe("Sora");
    expect(turning.picture).toBe("https://pics/sora.png");
    expect(turning.waiting).toBe("3 waiting");

    const landed = { ...spin, elapsed: WHEEL_SPIN_MS };
    expect(wheelCardView(wheel({ spin: landed }), "en", deps).result).toBe(
      "Sing",
    );
    // A gift shows its own picture; the streamer's spin names nobody
    const gift = { ...spin, via: "gift" as const, gift: 5655 };
    expect(wheelCardView(wheel({ spin: gift }), "en", deps).picture).toBe(
      "https://gifts/5655.png",
    );
    const button = { ...spin, by: null, via: "button" as const };
    const mine = wheelCardView(wheel({ spin: button }), "en", deps);
    expect([mine.by, mine.picture]).toEqual(["", ""]);
  });

  it("says how viewers spin it on the profile's platforms", () => {
    const help = (patch: Partial<WheelRun>, d = deps, language = "en") =>
      wheelCardView(wheel(patch), language, d).help;

    expect(help({})).toBe("Type !spin to spin");
    expect(help({ command: null })).toBe("");
    expect(help({ command: null, sends: ["twitch"] })).toBe(
      "Send Bits to spin",
    );
    expect(help({ gifts: [5655], sends: ["twitch"] })).toBe(
      "Type !spin or send gifts or Bits to spin",
    );
    expect(help({ command: null, reward: "Spin it" })).toBe(
      "Redeem Spin it to spin",
    );
    expect(help({ gifts: [5655], sends: ["twitch"], reward: "Spin it" })).toBe(
      "Type !spin, send gifts or Bits, or redeem Spin it to spin",
    );
    // A platform the profile doesn't have spins nothing
    expect(help({ sends: ["kick"], reward: "Spin it" }, only("tiktok"))).toBe(
      "Type !spin to spin",
    );
    expect(help({ gifts: [5655], sends: ["twitch"] }, deps, "es-419")).toBe(
      "Escribe !spin o envía regalos o Bits para girar",
    );
  });

  it("points at TikTok's chosen gifts when they're all that's sent", () => {
    const card = wheelCardView(wheel({ gifts: [5655, 5827] }), "en", deps);

    expect(card.help).toBe("Type !spin or send these gifts to spin");
    expect(card.gifts).toEqual([
      "https://gifts/5655.png",
      "https://gifts/5827.png",
    ]);
    expect(
      wheelCardView(wheel({ command: null, gifts: [5655] }), "en", deps).help,
    ).toBe("Send this gift to spin");
    expect(
      wheelCardView(wheel({ gifts: [5655] }), "en", only("twitch")).gifts,
    ).toEqual([]);
  });
});

describe("pollsView's giveaway and wheel", () => {
  it("stacks them after the poll", () => {
    const settings = PollsSettingsSchema.parse({});
    const view = pollsView(
      { poll: run(), giveaway: giveaway(), wheel: wheel(), results: [] },
      settings,
      "en",
      deps,
    );

    expect(view.cards.map((card) => card.kind)).toEqual([
      "poll",
      "giveaway",
      "wheel",
    ]);
  });
});

describe("sampleGiveawayRun and sampleWheelRun", () => {
  it("preview a giveaway taking entries and the wheel at rest", () => {
    const settings = PollsSettingsSchema.parse({
      giveaway: { prize: " Jersey ", seconds: 60, draw: "wheel" },
      wheel: {
        segments: [{ text: " Sing " }, { text: "", color: "#000000" }],
        command: { on: true },
        tiktok: [{ gift: 5655 }],
        twitch: { on: true },
      },
    });

    expect(sampleGiveawayRun(settings.giveaway, "en")).toMatchObject({
      prize: "Jersey",
      keyword: "!join",
      phase: "open",
      entrants: 128,
      draw: "wheel",
      remaining: 60_000,
    });
    expect(sampleWheelRun(settings.wheel, "en")).toEqual({
      id: "sample",
      segments: [
        { text: "Sing", chance: 1, color: "#f43f5e" },
        { text: "Segment 2", chance: 1, color: "#000000" },
      ],
      command: "!spin",
      gifts: [5655],
      sends: ["twitch"],
      reward: "",
      spin: null,
      waiting: 0,
    });
    expect(
      sampleWheelRun(PollsSettingsSchema.parse({}).wheel, "es-419").segments[3]
        .text,
    ).toBe("Segmento 4");
  });
});
