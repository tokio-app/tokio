import { describe, expect, it } from "vitest";
import { gamePictureURL } from "../games/pictures";
import { EVENT_SPRITES } from "../games/sprites";
import {
  GameAction,
  GameActionSchema,
  GamesOverlaySchema,
  Profile,
} from "../schemas/profile";
import { EMOTE_TRIGGER, TOKIO_EVENTS } from "../types/connector";
import { CustomGift } from "../types/overlay";
import {
  createAction,
  createModStep,
  gameCount,
  GAMES,
  gameIdOf,
  robloxResultKey,
  gameEventCount,
  gameEventPictures,
  gameEventText,
  gameOverlayRows,
  gameStepsText,
  giftNames,
  isModGame,
  MOD_ACTIONS,
  modAction,
  modStepName,
} from "./games";

const gift = (value: number, label: string, img = `${label}.png`) =>
  ({ value, label, img, coins: 1 }) satisfies CustomGift;

const gifts = [gift(5655, "Rose"), gift(6369, "Lion"), gift(1, "Bare", "")];
const emotes = [{ id: "e1", image: "e1.png" }];
const picture = { name: "TNT", file: "abc.png" };

// A Follow action shown with a picture, unless changed
const action = (
  change: (a: GameAction) => void = () => {},
  type: GameAction["trigger"]["type"] = TOKIO_EVENTS.FOLLOW,
): GameAction => {
  const a = GameActionSchema.parse({
    id: "a1",
    enabled: true,
    trigger: { type, gifts: [] },
    steps: [],
    overlay: { image: picture },
  });
  change(a);
  return a;
};

describe("giftNames", () => {
  it("names the gifts the lists have, at most as many as asked", () => {
    expect(giftNames([5655, 6369, 1], gifts, "en", 2)).toBe("Rose or 2 more");
    expect(giftNames([5655, 6369, 1], gifts, "en")).toBe("Rose, Lion, or Bare");
    expect(giftNames([5655, 6369], gifts, "es-419")).toBe("Rose o Lion");
    expect(giftNames([42], gifts, "en")).toBeNull();
  });
});

const games = (actions: GameAction[], columns = 1): Profile["games"] => ({
  actions,
  overlay: GamesOverlaySchema.parse({ columns }),
  looks: {},
});

const sources = {
  gifts,
  emotes,
  mediaURL: (file: string) => `/games/minecraft/pictures/${file}`,
  language: "en",
};

const rows = (...actions: GameAction[]) =>
  gameOverlayRows(games(actions), sources);

describe("gameOverlayRows", () => {
  it("gives each shown action its event, picture and name, in order", () => {
    const tnt = action((a) => {
      a.id = "tnt";
      a.trigger.gifts = [5655];
      a.overlay.name = " TNT ";
    }, TOKIO_EVENTS.GIFT);
    const zombie = action((a) => {
      a.id = "zombie";
      a.overlay = {
        show: true,
        image: null,
        picture: null,
        event: "",
        name: "Zombie",
        column: 1,
      };
    });

    expect(rows(tnt, zombie)).toEqual([
      {
        id: "tnt",
        game: "minecraft",
        pictures: ["Rose.png"],
        event: "Rose",
        withText: false,
        eventCount: "",
        image: "/games/minecraft/pictures/abc.png",
        name: "TNT",
        count: "",
        timed: false,
        column: 1,
      },
      {
        id: "zombie",
        game: "minecraft",
        pictures: [EVENT_SPRITES[TOKIO_EVENTS.FOLLOW]],
        event: "Follow",
        withText: false,
        eventCount: "",
        image: null,
        name: "Zombie",
        count: "",
        timed: false,
        column: 1,
      },
    ]);
  });

  it("leaves out actions that are off, hidden, or have no picture or name", () => {
    const off = action((a) => (a.enabled = false));
    const hidden = action((a) => (a.overlay.show = false));
    const empty = action((a) => {
      a.overlay.image = null;
      a.overlay.name = "  ";
    });

    expect(rows(off, hidden, empty)).toEqual([]);
  });

  it("shows Tokio's own picture, with the amount on it, until the streamer's covers it", () => {
    const bees = createAction("peak");
    bees.steps = [{ type: "mod", action: "bees", amount: 3 }];
    bees.overlay.picture = "bee";
    const own = structuredClone(bees);
    own.overlay.image = picture;

    expect(rows(bees, own)).toMatchObject([
      { image: gamePictureURL("bee"), name: "Swarms of bees", count: "3" },
      { image: "/games/minecraft/pictures/abc.png", count: "3" },
    ]);
  });

  it("puts each action in its column, the last one when there are fewer", () => {
    const first = action((a) => (a.id = "first"));
    const third = action((a) => {
      a.id = "third";
      a.overlay.column = 3;
    });

    const columns = (count: number) =>
      gameOverlayRows(games([first, third], count), sources).map(
        (row) => row.column,
      );

    expect(columns(4)).toEqual([1, 3]);
    expect(columns(2)).toEqual([1, 2]);
    expect(columns(1)).toEqual([1, 1]);
  });

  it("uses the streamer's event text, trimmed, over the gift's name", () => {
    const rose = action((a) => {
      a.trigger.gifts = [5655];
      a.overlay.event = " Rosa ";
    }, TOKIO_EVENTS.GIFT);

    expect(rows(rose)[0]).toMatchObject({
      event: "Rosa",
      pictures: ["Rose.png"],
    });
  });

  it("shows a chat's message by its bubble, and the likes on the heart", () => {
    const chat = action((a) => (a.trigger.keyword = "tnt"), TOKIO_EVENTS.CHAT);
    const likes = action((a) => (a.likes_every = 100), TOKIO_EVENTS.LIKE);

    expect(rows(chat)[0]).toMatchObject({
      pictures: [EVENT_SPRITES[TOKIO_EVENTS.CHAT]],
      event: "“tnt”",
      withText: true,
      eventCount: "",
    });
    expect(rows(likes)[0]).toMatchObject({
      pictures: [EVENT_SPRITES[TOKIO_EVENTS.LIKE]],
      event: "100 likes",
      withText: false,
      eventCount: "100",
    });
  });
});

describe("gameStepsText", () => {
  const steps = (
    edition: GameAction["edition"],
    ...list: GameAction["steps"]
  ) =>
    gameStepsText(
      action((a) => {
        a.edition = edition;
        a.steps = list;
      }),
      "en",
    );

  it("names what the steps make, as the action's edition names it", () => {
    expect(
      steps(
        "java",
        { type: "spawn", mob: "zombie", amount: 5, name: "" },
        {
          type: "give",
          item: "diamond",
          amount: 1,
          enchanted: false,
          replace: false,
        },
        { type: "weather", weather: "thunder" },
        { type: "time", time: "night" },
      ),
    ).toBe("Zombie ×5, Diamond, Thunder, Night");
    expect(
      steps("bedrock", {
        type: "spawn",
        mob: "chicken_jockey",
        amount: 3,
        name: "",
      }),
    ).toBe("Chicken Jockey ×3");
    // Bedrock's id for Java's cobweb
    expect(
      steps("bedrock", {
        type: "give",
        item: "web",
        amount: 1,
        enchanted: false,
        replace: false,
      }),
    ).toBe("Cobweb");
  });

  it("names hazards, counted only when they repeat", () => {
    const hazard = {
      type: "hazard",
      fuse: 4,
      height: 50,
      seconds: 1,
      duration: 10,
      distance: 1000,
      depth: 10,
    } as const;
    expect(
      steps(
        "bedrock",
        { ...hazard, hazard: "lightning", amount: 5 },
        { ...hazard, hazard: "tnt", amount: 3 },
        { ...hazard, hazard: "launch_water", amount: 1 },
      ),
    ).toBe("Lightning bolt ×5, Falling TNT, Launch + water");
  });

  it("names the traps and the ground's hazards, in the language", () => {
    const hazard = {
      type: "hazard",
      amount: 3,
      fuse: 4,
      height: 50,
      seconds: 1,
      duration: 10,
      distance: 1000,
      depth: 10,
    } as const;
    const hazards = [
      "cobweb_trap",
      "honey_trap",
      "obsidian_prison",
      "lava_lake",
      "hole",
      "clear_inventory",
    ] as const;
    const all = hazards.map((name) => ({ ...hazard, hazard: name }));
    expect(steps("java", ...all)).toBe(
      "Cobweb trap, Honey trap, Obsidian prison, Lava lake, Hole below, Clear inventory",
    );
    const spanish = action((a) => {
      a.steps = all;
    });
    expect(gameStepsText(spanish, "es-419")).toBe(
      "Trampa de telarañas, Trampa de miel, Prisión de obsidiana, Lago de lava, Hoyo debajo, Vaciar el inventario",
    );
  });

  it("names the Tokio mod's hazards, counting the meteors", () => {
    const hazard = {
      type: "hazard",
      fuse: 4,
      height: 50,
      seconds: 1,
      duration: 10,
      distance: 1000,
      depth: 10,
    } as const;
    expect(
      steps(
        "java",
        { ...hazard, hazard: "meteor", amount: 5 },
        { ...hazard, hazard: "laser", amount: 3 },
        { ...hazard, hazard: "super_laser", amount: 1 },
        { ...hazard, hazard: "super_duper_laser", amount: 1 },
      ),
    ).toBe("Meteor ×5, Laser, Super laser, Super duper laser");
  });

  it("names a morph by its mob, and the way back", () => {
    expect(
      steps(
        "java",
        { type: "morph", mob: "zombie", seconds: 30 },
        { type: "unmorph" },
        { type: "morph", mob: "not_a_mob", seconds: null },
      ),
    ).toBe("Zombie form, Back to normal");
  });

  it("names helps", () => {
    expect(
      steps(
        "java",
        {
          type: "help",
          help: "netherite_armor",
          duration: 30,
          enchanted: false,
          replace: false,
        },
        {
          type: "help",
          help: "heal",
          duration: 30,
          enchanted: false,
          replace: false,
        },
      ),
    ).toBe("Netherite armor, Full heal");
  });

  it("names nothing for commands and ids the game doesn't have", () => {
    expect(
      steps(
        "java",
        { type: "command", command: "say hi" },
        { type: "spawn", mob: "constructor", amount: 1, name: "" },
        {
          type: "give",
          item: "web",
          amount: 1,
          enchanted: false,
          replace: false,
        },
      ),
    ).toBe("");
  });

  it("leaves out the count its picture shows: the first mob's or item's", () => {
    const zombies = action((a) => {
      a.steps = [
        { type: "weather", weather: "thunder" },
        { type: "spawn", mob: "zombie", amount: 5, name: "" },
        {
          type: "give",
          item: "diamond",
          amount: 3,
          enchanted: false,
          replace: false,
        },
      ];
    });

    expect(gameCount(zombies, "en")).toBe("5");
    expect(gameStepsText(zombies, "en", true)).toBe(
      "Thunder, Zombie, Diamond ×3",
    );
    expect(gameStepsText(zombies, "en")).toBe("Thunder, Zombie ×5, Diamond ×3");
    expect(gameCount(action(), "en")).toBe("");
  });

  it("puts a timed morph's seconds on its picture, never in its name", () => {
    const morph = (seconds: number | null) =>
      action((a) => {
        a.edition = "java";
        a.steps = [
          { type: "morph", mob: "zombie", seconds },
          { type: "spawn", mob: "zombie", amount: 5, name: "" },
        ];
      });

    expect(gameCount(morph(30), "es-419")).toBe("30 s");
    expect(gameStepsText(morph(30), "en", true)).toBe("Zombie form, Zombie ×5");
    // Until turned back it has no time, so the spawn's amount counts
    expect(gameCount(morph(null), "en")).toBe("5");
    // Sticker moves the seconds off the sticker's corner
    expect(rows(morph(30))[0]).toMatchObject({ count: "30 s", timed: true });
    expect(rows(morph(null))[0]).toMatchObject({ count: "5", timed: false });
  });

  it("counts a row on its picture, and in its name without one", () => {
    const zombies = (image: typeof picture | null) =>
      action((a) => {
        a.overlay.image = image;
        a.overlay.name = "";
        a.steps = [{ type: "spawn", mob: "zombie", amount: 5, name: "" }];
      });

    expect(rows(zombies(picture))[0]).toMatchObject({
      name: "Zombie",
      count: "5",
    });
    expect(rows(zombies(null))[0]).toMatchObject({
      name: "Zombie ×5",
      count: "",
      timed: false,
    });
  });

  it("names a row on the overlay until the streamer types one", () => {
    const zombie = action((a) => {
      a.overlay.name = "";
      a.steps = [{ type: "spawn", mob: "zombie", amount: 1, name: "" }];
    });

    expect(rows(zombie)[0].name).toBe("Zombie");
  });

  it("names Tokio's own steps in the language, and mobs and items in English", () => {
    const night = action((a) => {
      a.steps = [
        { type: "spawn", mob: "zombie", amount: 2, name: "" },
        { type: "time", time: "night" },
        {
          type: "help",
          help: "heal",
          duration: 30,
          enchanted: false,
          replace: false,
        },
      ];
    });

    expect(gameStepsText(night, "es-419")).toBe(
      "Zombie ×2, Noche, Curación completa",
    );
  });
});

describe("gameEventText", () => {
  const text = (a: GameAction, language = "en") =>
    gameEventText(a, gifts, language);

  it("names the gifts, or any gift when none are picked", () => {
    const giftAction = (ids: number[]) =>
      action((a) => (a.trigger.gifts = ids), TOKIO_EVENTS.GIFT);

    expect(text(giftAction([5655, 6369]))).toBe("Rose or Lion");
    expect(text(giftAction([5655, 6369, 1]))).toBe("Rose, Lion, or Bare");
    expect(text(giftAction([]))).toBe("Any gift");
    // Until the gift lists load
    expect(text(giftAction([42]))).toBe("Gift");
    expect(text(giftAction([]), "es-419")).toBe("Cualquier regalo");
    expect(text(giftAction([42]), "es-419")).toBe("Regalo");
  });

  it("names a Kicks row Kicks", () => {
    const kicks = action(
      (a) => (a.trigger.platform = "kick"),
      TOKIO_EVENTS.KICKS,
    );

    expect(text(kicks)).toBe("Kicks");
  });

  it("counts the likes", () => {
    const likes = (n: number) =>
      action((a) => (a.likes_every = n), TOKIO_EVENTS.LIKE);

    expect(text(likes(100))).toBe("100 likes");
    expect(text(likes(1))).toBe("1 like");
    expect(text(likes(1000), "es-419")).toBe("1,000 Me gusta");
  });

  it("quotes chat's keyword, as the timer's carousel does", () => {
    const chat = (keyword: string) =>
      action((a) => (a.trigger.keyword = keyword), TOKIO_EVENTS.CHAT);

    // Its bubble says chat
    expect(text(chat(" tnt "))).toBe("“tnt”");
    expect(text(chat(""))).toBe("");
  });

  it("gives other events their trigger's label", () => {
    expect(text(action())).toBe("Follow");
    expect(text(action(() => {}, TOKIO_EVENTS.SUPER_FAN))).toBe("Super Fan");
  });
});

describe("gameEventPictures", () => {
  it("shows every gift's picture once, skipping gifts without one", () => {
    const many = action(
      (a) => (a.trigger.gifts = [1, 5655, 6369, 5655, 6369]),
      TOKIO_EVENTS.GIFT,
    );

    expect(gameEventPictures(many, gifts, emotes)).toEqual([
      "Rose.png",
      "Lion.png",
    ]);
  });

  it("takes the first entry of a gift listed twice, TikTok's", () => {
    const rose = action((a) => (a.trigger.gifts = [5655]), TOKIO_EVENTS.GIFT);
    const both = [
      gift(5655, "Rose", "tiktok.png"),
      gift(5655, "Rose", "x.png"),
    ];

    expect(gameEventPictures(rose, both, emotes)).toEqual(["tiktok.png"]);
  });

  it("shows the emotes' pictures, and none with no gift or emote picked", () => {
    const emote = action(
      (a) => (a.trigger.emotes = ["e1", "gone"]),
      EMOTE_TRIGGER,
    );

    expect(gameEventPictures(emote, gifts, emotes)).toEqual(["e1.png"]);
    for (const type of [TOKIO_EVENTS.GIFT, EMOTE_TRIGGER] as const) {
      expect(
        gameEventPictures(
          action(() => {}, type),
          gifts,
          emotes,
        ),
      ).toEqual([]);
    }
  });

  it("draws Tokio's own for follows, shares, likes, chat and Super Fans", () => {
    const events: GameAction["trigger"]["type"][] = [
      TOKIO_EVENTS.FOLLOW,
      TOKIO_EVENTS.SHARE,
      TOKIO_EVENTS.LIKE,
      TOKIO_EVENTS.CHAT,
      TOKIO_EVENTS.SUPER_FAN,
    ];
    const pictures = events.map((type) =>
      gameEventPictures(
        action(() => {}, type),
        gifts,
        emotes,
      ),
    );

    expect(new Set(pictures.flat()).size).toBe(5);
    for (const [src] of pictures) {
      expect(src).toMatch(/^data:image\/svg\+xml,/);
    }
    // A rectangle per run of pixels of one color, on a 13×13 grid
    const heart = decodeURIComponent(EVENT_SPRITES[TOKIO_EVENTS.LIKE]!);
    expect(heart).toContain('viewBox="0 0 13 13"');
    expect(heart).toMatch(/<path fill="#000000" d="M2 1h3v1H2zM8 1h3v1H8z/);
  });
});

describe("gameEventCount", () => {
  it("counts a Like action's likes, none for one or other events", () => {
    const likes = (n: number) =>
      action((a) => (a.likes_every = n), TOKIO_EVENTS.LIKE);

    expect(gameEventCount(likes(100), "en")).toBe("100");
    expect(gameEventCount(likes(10_000), "en")).toBe("10K");
    expect(gameEventCount(likes(1), "en")).toBe("");
    expect(
      gameEventCount(
        action((a) => (a.likes_every = 100)),
        "en",
      ),
    ).toBe("");
  });
});

describe("Roblox games", () => {
  const runner = (steps: GameAction["steps"], name = "") =>
    action((a) => {
      a.edition = "runner";
      a.steps = steps;
      a.overlay.name = name;
    });

  it("lists Minecraft, each Roblox game, then each mod game, in that order", () => {
    expect(GAMES.map(({ id, kind }) => [id, kind])).toEqual([
      ["minecraft", "minecraft"],
      ["runner", "roblox"],
      ["playrooms", "mod"],
      ["ballpicker", "mod"],
      ["peak", "mod"],
      ["onemillioncoins", "mod"],
      ["shredabillion", "mod"],
      ["quadrillioncarrots", "mod"],
      ["drinktheocean", "mod"],
      ["howtofish", "mod"],
    ]);
    expect(gameIdOf("bedrock")).toBe("minecraft");
    expect(gameIdOf("runner")).toBe("runner");
  });

  it("starts a Roblox action with a message, Minecraft's with a zombie", () => {
    expect(createAction("runner").steps).toEqual([
      { type: "message", text: "" },
    ]);
    expect(createAction("java").steps[0]).toMatchObject({ mob: "zombie" });
  });

  it("names the place's models and tools as they are, and Tokio's steps", () => {
    const a = runner([
      { type: "spawn", mob: "Wall", amount: 3, name: "" },
      {
        type: "give",
        item: "Boost",
        amount: 1,
        enchanted: false,
        replace: false,
      },
      { type: "explosion", kill: true },
      { type: "effect", effect: "low_gravity", seconds: 10 },
      { type: "message", text: "Hi" },
      { type: "event", event: "wall", text: "" },
      { type: "spawn", mob: " ", amount: 1, name: "" },
    ]);

    expect(gameStepsText(a, "en")).toBe(
      "Wall ×3, Boost, Explosion, Low gravity",
    );
    expect(gameStepsText(a, "es-419")).toBe(
      "Wall ×3, Boost, Explosión, Gravedad baja",
    );
    expect(gameCount(a, "en")).toBe("3");
  });

  it("puts each row in its game's look's columns", () => {
    const shown = gameOverlayRows(
      {
        ...games([runner([], "Run")]),
        looks: { runner: GamesOverlaySchema.parse({ columns: 2 }) },
      },
      sources,
    );
    expect(shown).toMatchObject([{ game: "runner", name: "Run", column: 1 }]);
  });

  it("words the kit's result codes, a newer one too", () => {
    expect(robloxResultKey("unknown_model")).toBe(
      "roblox.result.unknown_model",
    );
    expect(robloxResultKey("brand_new")).toBe("roblox.result.other");
  });
});

describe("Mod games", () => {
  const playrooms = (steps: GameAction["steps"], name = "") =>
    action((a) => {
      a.edition = "playrooms";
      a.steps = steps;
      a.overlay.name = name;
    });
  const step = (id: string, amount = 1) =>
    ({ type: "mod", action: id, amount }) as const;

  it("knows its games, and gives them their own page and overlay", () => {
    expect(isModGame("playrooms")).toBe(true);
    expect(isModGame("runner")).toBe(false);
    expect(gameIdOf("playrooms")).toBe("playrooms");
  });

  it("starts an action with the game's first action", () => {
    const first = MOD_ACTIONS.playrooms[0];
    expect(createAction("playrooms").steps).toEqual([
      { type: "mod", action: first.id, amount: 1 },
    ]);
    expect(createModStep("playrooms")).toEqual({
      type: "mod",
      action: first.id,
      amount: 1,
    });
  });

  it("finds an action by its id, and nothing for one it doesn't list", () => {
    expect(modAction("playrooms", "rain_balls")).toMatchObject({
      amount: true,
    });
    expect(modAction("playrooms", "sunrise")?.amount).toBeUndefined();
    expect(modAction("playrooms", "constructor")).toBeUndefined();
  });

  it("counts what rains and bursts together, for the games with one counter", () => {
    const counted = Object.entries(MOD_ACTIONS).flatMap(([game, actions]) =>
      actions.filter((a) => a.counts).map((a) => `${game} ${a.id}`),
    );
    expect(counted).toEqual([
      "playrooms rain_balls",
      "playrooms rain_balls_around",
      "playrooms rain_golden",
      "playrooms rain_rainbow",
      "playrooms ball_burst",
      "quadrillioncarrots carrot_rain",
      "quadrillioncarrots carrot_burst",
      "howtofish fish_rain",
    ]);
  });

  it("marks the actions that need a run of the game's holiday event", () => {
    expect(
      MOD_ACTIONS.playrooms.filter((a) => a.holiday).map(({ id }) => id),
    ).toEqual([
      "rain_golden",
      "gold_turn",
      "fake_closing",
      "noise",
      "cage",
      "gingerbread_swarm",
      "gift_drop",
      "elves",
      "scare_elves",
    ]);
  });

  it("lists each action's id once, as the mod tells them apart by it", () => {
    const ids = MOD_ACTIONS.playrooms.map(({ id }) => id);
    expect(ids).toHaveLength(56);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        "rain_golden",
        "rain_rainbow",
        "ball_burst",
        "add_time",
        "remove_time",
        "creature_kill",
      ]),
    );
  });

  it("says euros and percent in their unit, which aren't lengths", () => {
    const money = playrooms([step("money_give", 500), step("bag_hole", 50)]);

    expect(gameStepsText(money, "en")).toBe(
      "Give money 500 €, Hole in the bag 50 %",
    );
    expect(gameStepsText(money, "es-419")).toBe(
      "Dar dinero 500 €, Agujero en la bolsa 50 %",
    );
    expect(modStepName("playrooms", step("money_take", 1), "es-419")).toBe(
      "Quitar dinero 1 €",
    );
    expect(rows(money)[0]).toMatchObject({ count: "500 €", timed: false });
    const hole = playrooms([step("bag_hole", 50)]);
    expect(rows(hole)[0]).toMatchObject({ count: "50 %", timed: false });
    // A count without a unit keeps its ×
    expect(modStepName("playrooms", step("robots", 3), "en")).toBe(
      "Robot vacuums ×3",
    );
  });

  it("gives Ball Picker its own actions, with money in dollars", () => {
    const yard = action((a) => {
      a.edition = "ballpicker";
      a.steps = [step("money_give", 500), step("rain_balls", 1000)];
    });

    expect(gameIdOf("ballpicker")).toBe("ballpicker");
    expect(gameStepsText(yard, "en")).toBe("Give money $500, Rain balls ×1000");
    expect(gameStepsText(yard, "es-419")).toBe(
      "Dar dinero $500, Lluvia de pelotas ×1000",
    );
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.ballpicker;
    expect(new Set(all.map((a) => a.id)).size).toBe(33);
    expect(all.filter((a) => a.amount)).toHaveLength(19);
  });

  it("gives PEAK its own actions, with statuses in percent", () => {
    const climb = action((a) => {
      a.edition = "peak";
      a.steps = [step("poison", 20), step("scorpions", 3), step("launch", 1)];
    });

    expect(gameStepsText(climb, "en")).toBe(
      "Poison 20 %, Scorpions ×3, Launch into the air",
    );
    expect(gameStepsText(climb, "es-419")).toBe(
      "Veneno 20 %, Escorpiones ×3, Lanzar por los aires",
    );
    // A new action starts with something to see, whatever its amount
    expect(createModStep("peak")).toMatchObject({ action: "trip" });
    // The mod's caps (native/peak): a whole bar, and its network objects
    expect(modAction("peak", "poison")).toMatchObject({
      unit: "percent",
      max: 100,
    });
    expect(modAction("peak", "zombies")).toMatchObject({ max: 10 });
    // The ids of the mod's catalog, and which of them take an amount
    const ids = (amount: boolean) =>
      MOD_ACTIONS.peak.filter((a) => !!a.amount === amount).map((a) => a.id);
    expect(MOD_ACTIONS.peak).toHaveLength(70);
    expect(new Set([...ids(true), ...ids(false)]).size).toBe(70);
    expect(ids(true)).toHaveLength(33);
  });

  it("gives One Million Coins its own actions, in coins and seconds", () => {
    const vault = action((a) => {
      a.edition = "onemillioncoins";
      a.steps = [step("coins", 500), step("freeze", 5), step("push", 1)];
    });

    expect(gameStepsText(vault, "en")).toBe(
      "Coins to the bank ×500, Freeze 5 s, Push",
    );
    expect(gameStepsText(vault, "es-419")).toBe(
      "Monedas al banco ×500, Congelar 5 s, Empujar",
    );
    // No cap: how many coins a gift is worth is up to the streamer
    expect(modAction("onemillioncoins", "coins")?.max).toBeUndefined();
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.onemillioncoins;
    expect(new Set(all.map((a) => a.id)).size).toBe(55);
    expect(all.filter((a) => a.amount)).toHaveLength(41);
  });

  it("gives Shred a Billion its own actions, in bills, percent and seconds", () => {
    const vault = action((a) => {
      a.edition = "shredabillion";
      a.steps = [
        step("bills", 5000),
        step("robbery", 30),
        step("fly", 10),
        step("vacuum_off", 1),
      ];
    });

    expect(gameStepsText(vault, "en")).toBe(
      "Money to the shredder ×5000, Steal cash 30 %, Fly 10 s, Disable the vacuum",
    );
    expect(gameStepsText(vault, "es-419")).toContain(
      "Desactivar la aspiradora",
    );
    // No cap: how much money a gift is worth is up to the streamer
    expect(modAction("shredabillion", "bills")?.max).toBeUndefined();
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.shredabillion;
    expect(new Set(all.map((a) => a.id)).size).toBe(68);
    expect(all.filter((a) => a.amount)).toHaveLength(47);
  });

  it("gives Quadrillion Carrots its own actions, in carrots, percent and seconds", () => {
    const field = action((a) => {
      a.edition = "quadrillioncarrots";
      a.steps = [
        step("carrots", 5000),
        step("robbery", 30),
        step("blackout", 10),
        step("beacon_off", 1),
      ];
    });

    expect(gameStepsText(field, "en")).toBe(
      "Carrots to the sell point ×5000, Steal coins 30 %, Blackout 10 s, Disable the beacon",
    );
    expect(gameStepsText(field, "es-419")).toContain("Desactivar la baliza");
    // No cap: how many carrots a gift is worth is up to the streamer
    expect(modAction("quadrillioncarrots", "carrots")?.max).toBeUndefined();
    expect(modAction("quadrillioncarrots", "carrot_rain")?.max).toBeUndefined();
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.quadrillioncarrots;
    expect(new Set(all.map((a) => a.id)).size).toBe(69);
    expect(all.filter((a) => a.amount)).toHaveLength(45);
  });

  it("gives Drink the Ocean its own actions, in percent, dollars and seconds", () => {
    const sea = action((a) => {
      a.edition = "drinktheocean";
      a.steps = [
        step("sea_down", 30),
        step("kraken", 1),
        step("whale_lend", 30),
        step("give_money", 500),
      ];
    });

    expect(gameStepsText(sea, "en")).toBe(
      "Drain the sea 30 %, Kraken, Lend a whale 30 s, Give money $500",
    );
    expect(gameStepsText(sea, "es-419")).toBe(
      "Vaciar el mar 30 %, Kraken, Prestar una ballena 30 s, Dar dinero $500",
    );
    // No cap but on the shares that can't go past everything
    expect(modAction("drinktheocean", "sea_down")?.max).toBeUndefined();
    for (const id of ["sea_up", "drink_or_lose", "robbery"]) {
      expect(modAction("drinktheocean", id)?.max).toBe(100);
    }
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.drinktheocean;
    expect(new Set(all.map((a) => a.id)).size).toBe(49);
    expect(all.filter((a) => a.amount)).toHaveLength(40);
  });

  it("gives How to Fish its own actions, in fish, seconds, euros and percent", () => {
    const island = action((a) => {
      a.edition = "howtofish";
      a.steps = [
        step("fish_rain", 200),
        step("rifle_lend", 60),
        step("give_euros", 5),
        step("lava_whale", 1),
      ];
    });

    expect(gameStepsText(island, "en")).toBe(
      "Fish rain ×200, Lend an assault rifle 60 s, Give euros 5 €, Boss: Mutated Bowhead Whale",
    );
    expect(gameStepsText(island, "es-419")).toBe(
      "Lluvia de peces ×200, Prestar un fusil de asalto 60 s, Dar euros 5 €, Jefe: Ballena boreal mutada",
    );
    // What a rain brings goes on the game's one counter, without a cap
    expect(modAction("howtofish", "fish_rain")).toMatchObject({
      counts: "mods.games.howtofish.fish",
    });
    expect(modAction("howtofish", "fish_rain")?.max).toBeUndefined();
    // The ids of the mod's catalog, and which of them take an amount
    const all = MOD_ACTIONS.howtofish;
    expect(new Set(all.map((a) => a.id)).size).toBe(119);
    expect(all.filter((a) => a.amount)).toHaveLength(69);
  });

  it("gives each viewer effect its game's cap", () => {
    expect(modAction("playrooms", "robots")).toMatchObject({ max: 3 });
    expect(modAction("playrooms", "cage")).toMatchObject({
      unit: "seconds",
      max: 300,
    });
    // The game caps money itself, and the clock's float stops far past a day
    expect(modAction("playrooms", "money_give")?.max).toBe(100_000);
    expect(modAction("playrooms", "add_time")?.max).toBe(100_000);
    // The mod's own: more balls would fall for hours
    expect(modAction("playrooms", "rain_balls")?.max).toBe(200_000);
    expect(modAction("playrooms", "ball_burst")?.max).toBe(1_000);
    expect(modAction("playrooms", "clean_balls")?.max).toBeUndefined();
    expect(modAction("playrooms", "gold_turn")?.amount).toBeUndefined();
  });

  it("says a seconds action's seconds, never ×, and counts them as a length", () => {
    const a = playrooms([step("add_time", 60), step("rain_balls", 5)]);

    expect(gameStepsText(a, "en")).toBe("Add time 60 s, Rain balls ×5");
    expect(gameStepsText(a, "es-419")).toBe(
      "Agregar tiempo 60 s, Lluvia de pelotas ×5",
    );
    expect(modStepName("playrooms", step("remove_time", 1), "en")).toBe(
      "Remove time 1 s",
    );
    expect(gameCount(a, "en")).toBe("60 s");
    expect(gameStepsText(a, "en", true)).toBe("Add time, Rain balls ×5");
    expect(rows(a)[0]).toMatchObject({ count: "60 s", timed: true });
    // A ball action first counts how many, not a length
    const balls = playrooms([step("rain_balls", 5), step("add_time", 60)]);
    expect(rows(balls)[0]).toMatchObject({ count: "5", timed: false });
  });

  it("shortens big amounts on the overlay, not in what ran", () => {
    const rain = playrooms([step("rain_balls", 100_000)]);
    const pay = playrooms([
      step("money_give", 50_000),
      step("rain_balls", 12_500),
    ]);

    expect(rows(rain)[0].count).toBe("100K");
    expect(rows(pay)[0]).toMatchObject({
      count: "50K €",
      name: "Give money, Rain balls ×12.5K",
    });
    expect(gameStepsText(pay, "en")).toBe(
      "Give money 50K €, Rain balls ×12.5K",
    );
    expect(modStepName("playrooms", step("rain_balls", 100_000), "en")).toBe(
      "Rain balls ×100000",
    );
  });

  it("names its actions in the language, counting only those with amounts", () => {
    const a = playrooms([
      step("sunrise", 50),
      step("rain_balls", 50),
      step("pear"),
      step("not_yet", 3),
    ]);

    expect(gameStepsText(a, "en")).toBe("Sunrise, Rain balls ×50, Eat a pear");
    expect(gameStepsText(a, "es-419")).toBe(
      "Amanecer, Lluvia de pelotas ×50, Comer una pera",
    );
    // The night's amount is a leftover of another action: the rain's counts
    expect(gameCount(a, "en")).toBe("50");
    expect(gameStepsText(a, "en", true)).toBe(
      "Sunrise, Rain balls, Eat a pear",
    );
  });

  it("puts each row in its own look's columns", () => {
    const shown = gameOverlayRows(
      {
        ...games([playrooms([step("clean_balls", 5)])]),
        looks: { playrooms: GamesOverlaySchema.parse({ columns: 2 }) },
      },
      sources,
    );
    expect(shown).toMatchObject([
      { game: "playrooms", name: "Clean up balls", count: "5", column: 1 },
    ]);
  });
});
