import type { GamesSettings } from "@/common/schemas";
import type { GameStatus, GamesStatus, RobloxStatus } from "@/common/types";

// Builders of the games' settings and status, shared by the main process's
// tests. Each game starts off, and a test names only what it changes.

export const gamesSettings = ({
  minecraft = false,
  roblox = false,
  playrooms = false,
}: {
  minecraft?: boolean;
  roblox?: boolean;
  playrooms?: boolean;
} = {}): GamesSettings => ({
  minecraft: { enabled: minecraft },
  roblox: { enabled: roblox },
  playrooms: { enabled: playrooms },
});

export const gamesStatus = ({
  minecraft = {},
  roblox = {},
  playrooms = {},
}: {
  minecraft?: Partial<GameStatus>;
  roblox?: Partial<RobloxStatus>;
  playrooms?: Partial<GameStatus>;
} = {}): GamesStatus => ({
  minecraft: { state: "off", ...minecraft },
  roblox: { state: "off", games: {}, ...roblox },
  playrooms: { state: "off", ...playrooms },
});
