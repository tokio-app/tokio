import { GamesOverlaySchema, type Profile } from "@/common/schemas";
import { createAction, defaultProfile, GAMES_PATH } from "@/common/util";
import { createHandler } from "@test/handler";
import { describe, expect, it, vi } from "vitest";
import { sendGamesOverlay } from "./games";

const send = async (games: Profile["games"]) => {
  const sendToClient = vi.fn();
  const h = createHandler({
    storeManagerService: {
      getProfileData: async () => ({ ...defaultProfile, games }),
    },
    overlayService: {
      getGifts: async () => [],
      getCustomGifts: async () => [],
    },
    serverService: { sendToClient },
  });
  await sendGamesOverlay(h.handler);
  expect(sendToClient).toHaveBeenCalledOnce();
  return sendToClient.mock.calls[0];
};

describe("sendGamesOverlay", () => {
  it("sends each game's look, and every game's rows with their game", async () => {
    const runnerLook = GamesOverlaySchema.parse({ columns: 2 });
    const minecraft = { ...createAction("bedrock"), id: "m" };
    const runner = {
      ...createAction("runner"),
      id: "r",
      overlay: { ...minecraft.overlay, name: "Wall", column: 2 },
    };

    const [id, message] = await send({
      ...defaultProfile.games,
      actions: [minecraft, runner],
      looks: { runner: runnerLook },
    });

    expect(id).toBe(GAMES_PATH);
    expect(message.data.look).toEqual(defaultProfile.games.overlay);
    expect(message.data.looks).toEqual({
      runner: runnerLook,
      playrooms: GamesOverlaySchema.parse({}),
      ballpicker: GamesOverlaySchema.parse({}),
      peak: GamesOverlaySchema.parse({}),
      onemillioncoins: GamesOverlaySchema.parse({}),
      shredabillion: GamesOverlaySchema.parse({}),
      quadrillioncarrots: GamesOverlaySchema.parse({}),
      drinktheocean: GamesOverlaySchema.parse({}),
      howtofish: GamesOverlaySchema.parse({}),
    });
    expect(
      message.data.rows.map(
        ({ id, game, column }: Record<string, unknown>) => ({
          id,
          game,
          column,
        }),
      ),
    ).toEqual([
      { id: "m", game: "minecraft", column: 1 },
      { id: "r", game: "runner", column: 2 },
    ]);
  });

  it("gives a Roblox or mod game without a look of its own the defaults", async () => {
    const [, message] = await send(defaultProfile.games);

    expect(message.data.looks).toEqual({
      runner: GamesOverlaySchema.parse({}),
      playrooms: GamesOverlaySchema.parse({}),
      ballpicker: GamesOverlaySchema.parse({}),
      peak: GamesOverlaySchema.parse({}),
      onemillioncoins: GamesOverlaySchema.parse({}),
      shredabillion: GamesOverlaySchema.parse({}),
      quadrillioncarrots: GamesOverlaySchema.parse({}),
      drinktheocean: GamesOverlaySchema.parse({}),
      howtofish: GamesOverlaySchema.parse({}),
    });
  });
});
