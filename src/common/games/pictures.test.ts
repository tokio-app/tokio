import {
  GAME_HAZARDS,
  GAME_HELPS,
  GAME_PICTURES,
  GameActionSchema,
  GameStep,
  MOD_GAMES,
} from "@/common/schemas";
import {
  actionPicture,
  createAction,
  MINECRAFT_NAMES,
  MOD_ACTIONS,
  TIME_NAMES,
  WEATHER_NAMES,
} from "@/common/util";
import { describe, expect, it } from "vitest";
import { PICTURE_PIXELS } from "./picture-pixels";
import {
  gamePictureURL,
  MINECRAFT_PICTURES,
  minecraftPicture,
  MOD_PICTURES,
  modPicture,
} from "./pictures";

const mod = (action: string): GameStep => ({ type: "mod", action, amount: 1 });

const idsIn = (shown: Record<string, string>) =>
  Object.values(shown).flatMap((ids) => ids.split(" "));

// What Tokio itself does in Minecraft
const MINECRAFT = [
  ...GAME_HAZARDS,
  ...GAME_HELPS,
  ...Object.keys(WEATHER_NAMES),
  ...Object.keys(TIME_NAMES),
];

describe("Tokio's pictures", () => {
  it("are 16 pixels a side, in known colors", () => {
    for (const [id, pixels] of Object.entries(PICTURE_PIXELS)) {
      const rows = pixels.trim().split("\n");
      expect(
        rows.map((row) => row.length),
        id,
      ).toEqual(Array(16).fill(16));
    }
    for (const picture of GAME_PICTURES) {
      const url = gamePictureURL(picture);
      expect(url).toMatch(/^data:image\/svg\+xml,/);
      // A color sprites.ts doesn't have would be drawn as "undefined"
      expect(url, picture).not.toContain("undefined");
    }
    expect(gamePictureURL("no_robot")).not.toBe(gamePictureURL("robot"));
  });

  it.each(MOD_GAMES)("show everything %s's mod does", (game) => {
    const missing = MOD_ACTIONS[game].filter(({ id }) => !modPicture(game, id));
    expect(missing).toEqual([]);
  });

  it("show every hazard, help, weather and time of Minecraft", () => {
    expect(MINECRAFT.filter((id) => !minecraftPicture(id))).toEqual([]);
  });

  it("are each shown by something", () => {
    const shown = new Set([
      ...MOD_GAMES.flatMap((game) =>
        MOD_ACTIONS[game].map(({ id }) => modPicture(game, id)),
      ),
      ...Object.keys(MINECRAFT_PICTURES),
    ]);
    expect(GAME_PICTURES.filter((picture) => !shown.has(picture))).toEqual([]);
  });

  it("are listed for what exists, once", () => {
    const known = new Set(
      MOD_GAMES.flatMap((game) =>
        MOD_ACTIONS[game].flatMap(({ id }) => {
          // A tool, listed without what viewers do with it
          const tool = id.replace(/_(on|off|lend|take|give)$/, "");
          return [id, tool, `${game}.${id}`];
        }),
      ),
    );
    expect(idsIn(MOD_PICTURES).filter((id) => !known.has(id))).toEqual([]);

    const { bedrock, java } = MINECRAFT_NAMES;
    const ids = new Set([
      ...MINECRAFT,
      ...[bedrock.mobs, bedrock.items, java.mobs, java.items].flatMap(
        Object.keys,
      ),
    ]);
    expect(idsIn(MINECRAFT_PICTURES).filter((id) => !ids.has(id))).toEqual([]);

    for (const shown of [MOD_PICTURES, MINECRAFT_PICTURES]) {
      const listed = idsIn(shown);
      expect(listed.filter((id, at) => listed.indexOf(id) !== at)).toEqual([]);
    }
  });

  it("cross out a tool that's taken away", () => {
    for (const given of ["hand_vacuum_on", "vacuum_lend"]) {
      expect(modPicture("playrooms", given)).toBe("vacuum");
    }
    for (const taken of ["hand_vacuum_off", "vacuum_take"]) {
      expect(modPicture("playrooms", taken)).toBe("no_vacuum");
    }
    expect(modPicture("howtofish", "rod_give")).toBe("rod");
    // None is drawn, or a newer Tokio's
    expect(modPicture("howtofish", "rod_take")).toBeUndefined();
    expect(modPicture("howtofish", "hologram_lend")).toBeUndefined();
    expect(modPicture("howtofish", "constructor")).toBeUndefined();
  });

  it("follow what the action does, until one is picked or none", () => {
    const action = createAction("howtofish");
    const shown = (steps: GameStep[]) => actionPicture({ ...action, steps });
    expect(shown([mod("piranhas")])).toBe("piranha");
    expect(shown([mod("fire"), mod("freeze")])).toBe("flame");
    // The first that has one
    const command: GameStep = { type: "command", command: "/say hi" };
    const heal: GameStep = {
      type: "help",
      help: "heal",
      duration: 30,
      enchanted: false,
      replace: false,
    };
    const minecraft = { ...createAction("bedrock"), steps: [command, heal] };
    expect(actionPicture(minecraft)).toBe("heart");
    expect(actionPicture({ ...minecraft, steps: [command] })).toBeNull();
    // The same id, another picture: balls in Playrooms, golf balls here
    expect(actionPicture(createAction("playrooms"))).toBe("balls");
    expect(actionPicture(createAction("ballpicker"))).toBe("golf_ball");
    // A Roblox game's models are its own, whatever they're called
    const zombie: GameStep = {
      type: "spawn",
      mob: "zombie",
      amount: 1,
      name: "",
    };
    expect(
      actionPicture({ ...createAction("runner"), steps: [zombie] }),
    ).toBeNull();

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
