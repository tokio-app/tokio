import type { ModGame, RobloxGame } from "../../schemas/profile";

// Tokio's source, linked from the About page.
export const REPOSITORY_URL = "https://github.com/tokio-app/tokio";

// yarn dev:live: every platform connects to a made-up LIVE, with the data in
// ~/.tokio-dev. The build fixes the mode, so a release never has it.
export const FAKE_LIVE = import.meta.env.MODE === "live";

// Euler Stream signs the TikTok LIVE connection, with the user's own key.
export const EULER_STREAM_URL = "https://www.eulerstream.com";
export const EULER_SIGNUP_URL = `${EULER_STREAM_URL}/register`;
export const EULER_PRICING_URL = `${EULER_STREAM_URL}/pricing`;

// How to install the Tokio mod for Minecraft Java Edition, linked from Games.
export const MINECRAFT_MOD_DOCS_URL =
  "https://tokio.ialfaro.com/docs/features/games/minecraft/#java-edition";

// How to install each mod game's Tokio mod, linked from the game's page
export const MOD_DOCS_URLS: Record<ModGame, string> = {
  playrooms: "https://tokio.ialfaro.com/docs/features/games/playrooms/",
  ballpicker: "https://tokio.ialfaro.com/docs/features/games/ball-picker/",
  peak: "https://tokio.ialfaro.com/docs/features/games/peak/",
  onemillioncoins:
    "https://tokio.ialfaro.com/docs/features/games/one-million-coins/",
  shredabillion:
    "https://tokio.ialfaro.com/docs/features/games/shred-a-billion/",
  quadrillioncarrots:
    "https://tokio.ialfaro.com/docs/features/games/quadrillion-carrots/",
  drinktheocean:
    "https://tokio.ialfaro.com/docs/features/games/drink-the-ocean/",
  howtofish: "https://tokio.ialfaro.com/docs/features/games/how-to-fish/",
};

// The channel the report window's preload asks main for the logs on
export const REPORT_LOGS = "app:report:logs";

// NOTE: DO NOT CHANGE. Tokio's relay to its Roblox games (tokio-app/api's
// API.md): every Tokio has it built in.
export const ROBLOX_API_URL = "https://api.tokio.ialfaro.com/v1";
// The dev relay, which main picks with TOKIO_ROBLOX=dev
export const ROBLOX_DEV_API_URL = "https://api-dev.ialfaro.dev/v1";

// Each Roblox game's place, in Tokio's universe and its dev copy, which the
// heartbeat's place names and the game's link opens.
export const ROBLOX_PLACE_IDS: Record<
  RobloxGame,
  { prod: number; dev: number }
> = {
  runner: { prod: 130955043634714, dev: 123909966703038 },
};

// Where a Roblox game opens, to join it
export const getRobloxGameURL = (placeId: number) =>
  `https://www.roblox.com/games/${placeId}`;
