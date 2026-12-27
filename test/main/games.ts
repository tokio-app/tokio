import type { GamesSettings } from "@/common/schemas";
import type { GameStatus, GamesStatus, RobloxStatus } from "@/common/types";

// Builders of the games' settings and status, shared by the main process's
// tests. Each game starts off, and a test names only what it changes.

export const gamesSettings = ({
  minecraft = false,
  roblox = false,
  playrooms = false,
  ballpicker = false,
  peak = false,
  onemillioncoins = false,
  shredabillion = false,
  quadrillioncarrots = false,
  drinktheocean = false,
  howtofish = false,
}: {
  minecraft?: boolean;
  roblox?: boolean;
  playrooms?: boolean;
  ballpicker?: boolean;
  peak?: boolean;
  onemillioncoins?: boolean;
  shredabillion?: boolean;
  quadrillioncarrots?: boolean;
  drinktheocean?: boolean;
  howtofish?: boolean;
} = {}): GamesSettings => ({
  minecraft: { enabled: minecraft },
  roblox: { enabled: roblox },
  playrooms: { enabled: playrooms },
  ballpicker: { enabled: ballpicker },
  peak: { enabled: peak },
  onemillioncoins: { enabled: onemillioncoins },
  shredabillion: { enabled: shredabillion },
  quadrillioncarrots: { enabled: quadrillioncarrots },
  drinktheocean: { enabled: drinktheocean },
  howtofish: { enabled: howtofish },
});

export const gamesStatus = ({
  minecraft = {},
  roblox = {},
  playrooms = {},
  ballpicker = {},
  peak = {},
  onemillioncoins = {},
  shredabillion = {},
  quadrillioncarrots = {},
  drinktheocean = {},
  howtofish = {},
}: {
  minecraft?: Partial<GameStatus>;
  roblox?: Partial<RobloxStatus>;
  playrooms?: Partial<GameStatus>;
  ballpicker?: Partial<GameStatus>;
  peak?: Partial<GameStatus>;
  onemillioncoins?: Partial<GameStatus>;
  shredabillion?: Partial<GameStatus>;
  quadrillioncarrots?: Partial<GameStatus>;
  drinktheocean?: Partial<GameStatus>;
  howtofish?: Partial<GameStatus>;
} = {}): GamesStatus => ({
  minecraft: { state: "off", ...minecraft },
  roblox: { state: "off", games: {}, ...roblox },
  playrooms: { state: "off", ...playrooms },
  ballpicker: { state: "off", ...ballpicker },
  peak: { state: "off", ...peak },
  onemillioncoins: { state: "off", ...onemillioncoins },
  shredabillion: { state: "off", ...shredabillion },
  quadrillioncarrots: { state: "off", ...quadrillioncarrots },
  drinktheocean: { state: "off", ...drinktheocean },
  howtofish: { state: "off", ...howtofish },
});
