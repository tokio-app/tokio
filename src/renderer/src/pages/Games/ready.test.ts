import {
  GAME_HELPS,
  GameActionSchema,
  GameStep,
  MINECRAFT_EDITIONS,
  MOD_GAMES,
  MOD_STEP_MAX_AMOUNT,
} from "@/common/schemas";
import {
  createAction,
  gameStepsText,
  MOD_ACTIONS,
  modAction,
  stepPicture,
} from "@/common/util";
import { describe, expect, it } from "vitest";
import { HAZARDS } from "./helper";
import {
  BEST_MOD_ACTIONS,
  gamePictures,
  MOD_GROUPS,
  readyGroups,
  STARTS,
} from "./ready";

const EDITIONS = [...MINECRAFT_EDITIONS, ...MOD_GAMES] as const;
const idOf = (step: GameStep) => (step.type === "mod" ? step.action : "");

describe("ready-made actions", () => {
  it.each(EDITIONS)(
    "start with %s's 12 best, each with a picture of its own",
    (edition) => {
      const [{ name, steps }] = readyGroups(edition);
      expect(name).toBe("games.ready.best");
      expect(steps).toHaveLength(12);
      const pictures = steps.map((step) => stepPicture(edition, step));
      expect(new Set(pictures).size).toBe(12);
    },
  );

  it.each(EDITIONS)(
    "can all be saved in %s, and have a picture and a name",
    (edition) => {
      for (const step of readyGroups(edition).flatMap(({ steps }) => steps)) {
        const action = createAction(edition, undefined, step);
        expect(GameActionSchema.parse(action)).toEqual(action);
        // Its own, so changing one action never changes the next one added
        expect(action.steps[0]).not.toBe(step);
        expect(stepPicture(edition, step), JSON.stringify(step)).toBeDefined();
        for (const language of ["en", "es-419"]) {
          expect(gameStepsText(action, language)).not.toBe("");
        }
      }
    },
  );

  it.each(MOD_GAMES)("do everything %s's mod does, by group", (game) => {
    const [best, ...groups] = readyGroups(game);
    expect(groups.flatMap(({ steps }) => steps.map(idOf))).toEqual(
      MOD_ACTIONS[game].map(({ id }) => id),
    );
    // Each starts at an action the game has, in the same order
    expect(groups.map(({ name }) => name)).toEqual(
      Object.values(MOD_GROUPS[game]),
    );

    expect(best.steps.map(idOf).join(" ")).toBe(BEST_MOD_ACTIONS[game]);
    for (const step of best.steps) {
      expect(modAction(game, idOf(step))?.holiday, idOf(step)).toBeUndefined();
    }
  });

  it.each(MOD_GAMES)("start with an amount %s takes", (game) => {
    for (const step of readyGroups(game).flatMap(({ steps }) => steps)) {
      const known = modAction(game, idOf(step));
      const amount = "amount" in step ? step.amount : 0;
      if (known?.amount) {
        expect(amount, known.id).toBeLessThanOrEqual(
          known.max ?? MOD_STEP_MAX_AMOUNT,
        );
      } else {
        expect(amount, known?.id).toBe(1);
      }
    }
  });

  it("only have a start of their own for actions with that unit", () => {
    const units = new Set(
      MOD_GAMES.flatMap((game) =>
        MOD_ACTIONS[game].flatMap(({ id, amount, unit }) =>
          amount ? `${unit ?? "count"} ${id}` : [],
        ),
      ),
    );
    const starts = Object.entries(STARTS).flatMap(([unit, amounts]) =>
      Object.values(amounts).flatMap((ids) =>
        ids.split(" ").map((id) => `${unit} ${id}`),
      ),
    );
    expect(starts.filter((start) => !units.has(start))).toEqual([]);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it.each(MINECRAFT_EDITIONS)(
    "do every hazard, help, weather and time of %s",
    (edition) => {
      const [, hazards, helps, weather] = readyGroups(edition);
      expect(
        hazards.steps.map((step) => step.type === "hazard" && step.hazard),
      ).toEqual(HAZARDS[edition].map(({ value }) => value));
      expect(helps.steps).toHaveLength(GAME_HELPS.length);
      expect(weather.steps).toHaveLength(7);
    },
  );
});

describe("the pictures to pick from", () => {
  it("are each named once, after what the game does with it", () => {
    for (const game of ["minecraft", ...MOD_GAMES] as const) {
      const pictures = gamePictures(game, "en");
      const ids = pictures.map(({ picture }) => picture);
      expect(new Set(ids).size).toBe(ids.length);
      expect(pictures.filter(({ name }) => !name)).toEqual([]);
    }
    expect(gamePictures("peak", "en")).toContainEqual({
      picture: "bee",
      name: "Swarms of bees",
    });
  });

  it("have Minecraft's mobs and items after its actions, with no amounts", () => {
    const names = new Map(
      gamePictures("minecraft", "en").map(({ picture, name }) => [
        picture,
        name,
      ]),
    );
    expect(names.get("armor")).toBe("Netherite armor");
    expect(names.get("bolt")).toBe("Lightning bolt");
    expect(names.get("zombie")).toBe("Zombie");
    expect(names.get("bee")).toBe("Bee");
    expect(names.get("sword")).toBe("Wooden Sword");
    // Not "Clear", the weather's, which is also the picker's button
    expect(names.get("sun")).toBe("Day");
  });

  it("are none for a Roblox game", () => {
    expect(gamePictures("runner", "en")).toEqual([]);
  });
});
