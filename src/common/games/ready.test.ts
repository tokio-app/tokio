import {
  GAME_PICTURES,
  GameActionSchema,
  GameStep,
  MINECRAFT_EDITIONS,
  MOD_GAMES,
  MOD_STEP_MAX_AMOUNT,
} from "@/common/schemas";
import {
  actionPicture,
  createAction,
  gameStepsText,
  JAVA_ONLY_HAZARDS,
  JAVA_ONLY_STEPS,
  MINECRAFT_NAMES,
  modAction,
} from "@/common/util";
import { describe, expect, it } from "vitest";
import { gamePictureURL, PICTURE_PIXELS } from "./pictures";
import { READY_ACTIONS, SHARED_PICTURES } from "./ready";

const mod = (action: string): GameStep => ({ type: "mod", action, amount: 1 });

describe("ready-made actions", () => {
  it.each([...MINECRAFT_EDITIONS, ...MOD_GAMES])(
    "has 12 for %s, each with a picture of its own",
    (edition) => {
      const ready = READY_ACTIONS[edition];
      expect(ready).toHaveLength(12);
      expect(new Set(ready.map(({ picture }) => picture)).size).toBe(12);

      for (const item of ready) {
        const action = createAction(edition, undefined, item);
        expect(GameActionSchema.parse(action)).toEqual(action);
        expect(actionPicture(action)).toBe(item.picture);
        // Named on the overlay, in every language
        for (const language of ["en", "es-419"]) {
          expect(gameStepsText(action, language)).not.toBe("");
        }
      }
    },
  );

  it.each(MOD_GAMES)("only does what %s's mod can at any time", (game) => {
    for (const step of READY_ACTIONS[game].flatMap(({ steps }) => steps)) {
      const known = step.type === "mod" && modAction(game, step.action);
      if (!known) throw new Error(`${game} has no ${JSON.stringify(step)}`);
      expect(known.holiday, known.id).toBeUndefined();
      if (!known.amount) expect(step, known.id).toMatchObject({ amount: 1 });
      expect("amount" in step && step.amount, known.id).toBeLessThanOrEqual(
        known.max ?? MOD_STEP_MAX_AMOUNT,
      );
    }
  });

  it.each(MINECRAFT_EDITIONS)("only makes what %s has", (edition) => {
    const { mobs, items } = MINECRAFT_NAMES[edition];
    for (const step of READY_ACTIONS[edition].flatMap(({ steps }) => steps)) {
      if (step.type === "spawn" || step.type === "morph") {
        expect(mobs).toHaveProperty(step.mob);
      }
      if (step.type === "give") expect(items).toHaveProperty(step.item);
      if (edition === "java") continue;
      expect(JAVA_ONLY_STEPS).not.toContain(step.type);
      if (step.type === "hazard") {
        expect(JAVA_ONLY_HAZARDS).not.toHaveProperty(step.hazard);
      }
    }
  });
});

describe("Tokio's pictures", () => {
  it("are 16 pixels a side, in known colors, each on a ready-made action or a shared one", () => {
    const used = new Set([
      ...Object.values(READY_ACTIONS).flatMap((ready) =>
        ready.map(({ picture }) => picture),
      ),
      ...Object.values(SHARED_PICTURES),
    ]);
    expect(used).toEqual(new Set(GAME_PICTURES));

    for (const picture of GAME_PICTURES) {
      const rows = PICTURE_PIXELS[picture].trim().split("\n");
      expect(
        rows.map((row) => row.length),
        picture,
      ).toEqual(Array(16).fill(16));
      // A color sprites.ts doesn't have would be drawn as "undefined"
      expect(gamePictureURL(picture)).toMatch(/^data:image\/svg\+xml,/);
      expect(gamePictureURL(picture)).not.toContain("undefined");
    }
  });

  it("are of actions some game has", () => {
    for (const action of Object.keys(SHARED_PICTURES)) {
      expect(
        MOD_GAMES.filter((game) => modAction(game, action)).length,
        action,
      ).toBeGreaterThan(1);
    }
  });

  it("follow what the action does, until one is picked or none", () => {
    const action = createAction("howtofish");
    const shown = (steps: GameStep[]) => actionPicture({ ...action, steps });
    expect(shown([mod("piranhas")])).toBe("piranha");
    // How to Fish doesn't have it ready-made, others do
    expect(shown([mod("freeze")])).toBe("ice");
    // The first that has one
    expect(shown([mod("random_skin"), mod("fire")])).toBe("flame");
    expect(shown([mod("random_skin")])).toBeNull();
    // The same id, another picture: balls in Playrooms, golf balls here
    expect(
      actionPicture(createAction("ballpicker", undefined, undefined)),
    ).toBe("golf_ball");

    action.overlay.picture = "shark";
    expect(shown([mod("fire")])).toBe("shark");
    action.overlay.picture = null;
    expect(shown([mod("fire")])).toBeNull();
  });

  it("stay off an action saved before them", () => {
    const { overlay, ...saved } = createAction("peak");
    const { picture, ...before } = overlay;
    expect(picture).toBe("auto");
    expect(
      actionPicture(GameActionSchema.parse({ ...saved, overlay: before })),
    ).toBeNull();
  });
});
