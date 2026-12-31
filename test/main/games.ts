import { type GamesSettings, type ModGame, perModGame } from "@/common/schemas";
import type { GameStatus, GamesStatus, RobloxStatus } from "@/common/types";

// Builders of the games' settings and status, shared by the main process's
// tests. Each game starts off, and a test names only what it changes.

export const gamesSettings = (
  on: Partial<Record<keyof GamesSettings, boolean>> = {},
): GamesSettings => ({
  minecraft: { enabled: on.minecraft ?? false },
  roblox: { enabled: on.roblox ?? false },
  ...perModGame((game) => ({ enabled: on[game] ?? false })),
});

export const gamesStatus = (
  status: {
    minecraft?: Partial<GameStatus>;
    roblox?: Partial<RobloxStatus>;
  } & Partial<Record<ModGame, Partial<GameStatus>>> = {},
): GamesStatus => ({
  minecraft: { state: "off", ...status.minecraft },
  roblox: { state: "off", games: {}, ...status.roblox },
  ...perModGame((game) => ({ state: "off" as const, ...status[game] })),
});
