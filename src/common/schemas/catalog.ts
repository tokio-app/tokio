import { z } from "zod";
import { PLATFORMS } from "../types/connector";
import {
  ALERTS_PATH,
  GAMES_PATH,
  MCP_PATH,
  POLLS_PATH,
  REMOTE_PATH,
  STUDIO_PATH,
  TIMER_PATH,
} from "../util/constants/server";
import { Translations } from "./overlay";
import { knownPlatforms, MOD_GAMES } from "./profile";

// Paths Tokio serves itself: the phone remote and its API at /remote/, and
// the MCP server at /mcp
const RESERVED_IDS = [
  ALERTS_PATH,
  TIMER_PATH,
  POLLS_PATH,
  GAMES_PATH,
  STUDIO_PATH,
  REMOTE_PATH,
  MCP_PATH,
];

/**
 * An official overlay in the catalog that tokio-app/overlays publishes with
 * every release (overlays.json, format in that repo's README). Only the fields
 * Tokio reads; fields added later are dropped.
 */
export const CatalogOverlaySchema = z.object({
  // Its folder name there, and its folder and URL path here. Never changes.
  // The alerts' overlays are served under /alerts/, the countdown timer's at
  // /timer/, the games overlay at /games/ and Overlay Studio's under /studio/
  // (RESERVED_IDS).
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .refine((id) => !RESERVED_IDS.includes(id)),
  name: z.string(),
  version: z.string(),
  // In English, with its other languages in `translations`. Catalogs published
  // before them have none.
  description: z.string(),
  translations: Translations,
  // Whether it has settings
  config: z.boolean(),
  // The zip, its size in bytes and its SHA-256
  url: z.string(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  preview: z.string().nullable(),
  // The platforms it works on. Missing means every platform, as in catalogs
  // published before it. A platform this Tokio doesn't know is left out, so
  // the entry still parses.
  platforms: z
    .preprocess(knownPlatforms(), z.array(z.enum(PLATFORMS)))
    .optional(),
  // The first Tokio version that runs it, on an item of the entry's
  // `versions`. parseCatalog picks by it and leaves it out.
  tokio: z.string().optional(),
});

export type CatalogOverlay = z.infer<typeof CatalogOverlaySchema>;

// What Tokio installs from the game mods' catalog: each mod game's Tokio mod,
// and Minecraft Java Edition's
export const MOD_INSTALL_GAMES = [...MOD_GAMES, "minecraft"] as const;
export type ModInstallGame = (typeof MOD_INSTALL_GAMES)[number];

export const isModInstallGame = (game: unknown): game is ModInstallGame =>
  MOD_INSTALL_GAMES.some((known) => known === game);

/**
 * A game's Tokio mod in the catalog that tokio-app/game-mods publishes with
 * every release (mods.json). Only the fields Tokio reads. It never says where
 * the file goes: Tokio decides that per game.
 */
export const CatalogModSchema = z.object({
  // A MOD_INSTALL_GAMES id. parseModsCatalog leaves out one this Tokio
  // doesn't know.
  game: z.string(),
  version: z.string(),
  // A zip holding version.dll, or Minecraft's bare jar, with its size in
  // bytes and its SHA-256
  url: z.string(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  // Minecraft's only: its jar's depends.minecraft, as written there (~26.3)
  minecraft: z.string().optional(),
  // The first Tokio version that runs it, as in the overlays' catalog.
  // parseModsCatalog picks by it and leaves it out.
  tokio: z.string().optional(),
});

export type CatalogMod = Omit<
  z.infer<typeof CatalogModSchema>,
  "game" | "tokio"
> & { game: ModInstallGame };
