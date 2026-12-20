import {
  CatalogMod,
  CatalogModSchema,
  isModInstallGame,
} from "@/common/schemas";
import { compareVersions } from "@/common/util";
import { isUnder, versionsOf } from "@/services/overlay/common/catalog";
import { app } from "electron";
import { z } from "zod";

// The game mods, published with every release of tokio-app/game-mods, of
// any game
export const MODS_CATALOG_URL =
  "https://github.com/tokio-app/game-mods/releases/latest/download/mods.json";
// Mods only come from that repo's releases.
export const MODS_RELEASES_PREFIX =
  "https://github.com/tokio-app/game-mods/releases/download/";
const CATALOG_TIMEOUT_MS = 15_000;

const ModsCatalogSchema = z.object({ mods: z.array(z.unknown()) });

export interface ModsCatalog {
  mods: CatalogMod[];
  // Entries that couldn't be read, by game or position
  dropped: string[];
}

/** Reads the latest catalog. Throws when it can't be fetched or read. */
export async function fetchModsCatalog(): Promise<ModsCatalog> {
  const res = await fetch(MODS_CATALOG_URL, {
    signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub responded with status: ${res.status}`);
  return parseModsCatalog(await res.json());
}

/**
 * Each game's mod, at the newest version this Tokio runs, picked as the
 * overlays' catalog picks (`versions` first, then the top level). Entries
 * that don't parse, or whose file isn't in the mods repo's releases, are
 * dropped; a game this Tokio doesn't know, or one already listed, is left
 * out.
 */
export function parseModsCatalog(
  data: unknown,
  appVersion = app.getVersion(),
): ModsCatalog {
  const catalog = ModsCatalogSchema.safeParse(data);
  if (!catalog.success) throw new Error("It isn't a mods catalog.");

  const mods: CatalogMod[] = [];
  const dropped: string[] = [];
  catalog.data.mods.forEach((value, i) => {
    let readable = false;
    for (const candidate of versionsOf(value)) {
      const entry = CatalogModSchema.safeParse(candidate);
      if (!entry.success || !isUnder(entry.data.url, MODS_RELEASES_PREFIX)) {
        continue;
      }
      readable = true;
      const { tokio, game, ...rest } = entry.data;
      if (tokio && compareVersions(appVersion, tokio) < 0) continue;
      if (isModInstallGame(game) && !mods.some((m) => m.game === game)) {
        mods.push({ ...rest, game });
      }
      return;
    }
    // One only a newer Tokio runs isn't broken
    if (!readable) dropped.push(entryName(value, i));
  });
  return { mods, dropped };
}

function entryName(value: unknown, index: number): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "game" in value &&
    typeof value.game === "string"
  ) {
    return value.game;
  }
  return `#${index + 1}`;
}
