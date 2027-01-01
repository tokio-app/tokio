import type { MessageKey } from "../i18n";
import {
  CatalogMod,
  GameId,
  GamesOverlay,
  GamesSettings,
  MinecraftEdition,
  ModGame,
  ModInstallGame,
  RobloxGame,
} from "../schemas";

// A game's connection, Minecraft's or a mod game's: off, waiting for the
// game to connect, connected, or unable to work, with why in error, for the
// user.
export type GameStatus = {
  state: "off" | "waiting" | "connected" | "error";
  error?: string;
  // Minecraft's connected edition, only while connected
  edition?: MinecraftEdition;
};

export const MINECRAFT_EDITION_NAMES: Record<MinecraftEdition, string> = {
  bedrock: "Bedrock Edition",
  java: "Java Edition",
};

// What each edition's chat types to join Tokio. Java's is the Tokio mod's.
export const MINECRAFT_CONNECT_COMMANDS: Record<MinecraftEdition, string> = {
  bedrock: "/connect",
  java: "/tokio connect",
};

// What a Roblox game's place offers its actions, from its tokio-places item
// (the kit's PROTOCOL.md): names of its models and tools, and its own events
// with their labels. text is false for an event that ignores the step's text.
export type RobloxGameInfo = {
  models: string[];
  tools: string[];
  events: { id: string; label: { en: string; es: string }; text?: boolean }[];
};

// Tokio's Roblox connection, through its relay: off, not paired with a
// player, waiting for them to join one of the games, in one (place), or
// unable to work, with why in error, for the user
export type RobloxStatus = {
  state: "off" | "unpaired" | "waiting" | "connected" | "error";
  error?: string;
  // The paired Roblox player
  paired?: { name: string };
  // The game the player is in, only while connected; null for a place Tokio
  // doesn't know
  place?: RobloxGame | null;
  // Each game's lists, for the pickers, once the relay listed them
  games: Partial<Record<RobloxGame, RobloxGameInfo>>;
};

// Keyed by game, like the settings: one key per mod game
export type GamesStatus = {
  minecraft: GameStatus;
  roblox: RobloxStatus;
} & Record<ModGame, GameStatus>;

// Where a game's Tokio mod stands on this computer:
// - unsupported: Tokio can't install it here (a mod game off Windows)
// - folder: Tokio doesn't know the game's folder (or Minecraft's mods
//   folder) yet
// - install: nothing of Tokio's there
// - other: another mod's version.dll is there, replaced only once the
//   streamer confirms
// - installed: the catalog's version, or no catalog to compare with
// - update, breaking: the catalog has a newer version; a breaking one (a
//   new first number) never installs by itself
export type ModInstallState =
  | "unsupported"
  | "folder"
  | "install"
  | "other"
  | "installed"
  | "update"
  | "breaking";

export type ModInstall = {
  game: ModInstallGame;
  state: ModInstallState;
  // The folder the mod goes in, "" when unknown
  folder: string;
  // Tokio's version there, null when none
  installed: string | null;
  // Minecraft's only: the installed jar's depends.minecraft (~26.3)
  minecraft: string | null;
  // The catalog's version this Tokio runs, null without a catalog
  latest: CatalogMod | null;
};

// What main sends the Games page about the connections
export type GamesData = {
  settings: GamesSettings;
  status: GamesStatus;
};

// What the game answered to one command
export type CommandResult = {
  command: string;
  ok: boolean;
  // The game's reply, or why the command didn't run
  message: string;
  // The game left or was replaced before it answered
  dropped?: true;
  // The message's key when Tokio failed the command, not the game: it
  // never reached the game, or got no answer
  key?: MessageKey;
};

// One action on the games overlay: its event, an arrow, then its picture and
// name, see gameOverlayRows
export type GameOverlayRow = {
  // The action's, which tokio:games:run names
  id: string;
  // The game whose overlay shows it (gameIdOf the action's edition)
  game: GameId;
  // The event's pictures, its gifts' or emotes' or Tokio's own, and its
  // text, which shows only without them, or with withText ("" for none)
  pictures: string[];
  event: string;
  withText: boolean;
  // How many likes it takes, in the picture's corner: "100", "10K"; "" for
  // none
  eventCount: string;
  // Where the action's picture loads from, null for none
  image: string | null;
  // Empty for none
  name: string;
  // How many of what it makes, or its morph's seconds, in the picture's
  // corner: "5", "100K", "30 s"; "" for none
  count: string;
  // Its count is a morph's seconds, which Sticker puts on the top right,
  // clear of the sticker
  timed: boolean;
  // The column whose overlay shows it
  column: number;
};

// What the games overlay gets (tokio:games), and its preview draws
export type GamesOverlayData = {
  // Minecraft's
  look: GamesOverlay;
  // Each Roblox or mod game's (gameLook), every one of them
  looks: Partial<Record<Exclude<GameId, "minecraft">, GamesOverlay>>;
  // Every game's: each page keeps its own game's (row.game)
  rows: GameOverlayRow[];
};
