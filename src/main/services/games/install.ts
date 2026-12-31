import {
  CatalogMod,
  isRecord,
  MOD_INSTALL_GAMES,
  ModGame,
  ModInstallGame,
} from "@/common/schemas";
import { ModInstall, ModInstallState } from "@/common/types";
import { compareVersions, formatError, isBreaking } from "@/common/util";
import { isBusy, isMissing, renameWithRetry } from "@/helper/fs";
import { track } from "@/helper/quit";
import Logger from "@/logger";
import { downloadChecked } from "@/services/overlay/common/catalog";
import { Service, ServiceResult } from "@/services/shared";
import { app } from "electron";
import { strFromU8, unzipSync } from "fflate";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, normalize } from "node:path";
import { promisify } from "node:util";
import { CHECK_INTERVAL_MS, STARTUP_DELAY_MS } from "../updater";
import { fetchModsCatalog, MODS_RELEASES_PREFIX } from "./modCatalog";

// Where each mod game is and its mod goes: the catalog never says. A new
// game is one entry.
export const MOD_TARGETS: Record<
  ModGame,
  // subfolder: where in Steam's folder for the game its exe is
  { steam: number; exe: string; subfolder?: string }
> = {
  playrooms: { steam: 5037510, exe: "Playrooms.exe" },
  ballpicker: { steam: 5035380, exe: "BallPicker.exe" },
  peak: { steam: 3527290, exe: "PEAK.exe" },
  onemillioncoins: { steam: 5258340, exe: "One Million Coins.exe" },
  shredabillion: { steam: 5472080, exe: "ShredABillion.exe" },
  quadrillioncarrots: { steam: 5152560, exe: "Quadrillion_Carrots.exe" },
  drinktheocean: { steam: 3498670, exe: "DrinkTheOcean.exe" },
  howtofish: {
    steam: 4001890,
    exe: "How to Fish.exe",
    subfolder: "How to Fish",
  },
};
// The game loads it from beside its exe, a Unity or a Godot one
export const MOD_FILE = "version.dll";
// Minecraft's: tokio-<version>.jar in the mods folder
const JAR = /^tokio-.*\.jar$/i;
// A DLL or a jar weighs a few MB, this only stops a wrong catalog or file.
const MAX_MOD_BYTES = 50 * 1024 * 1024;
const STEAM_DEFAULT = "C:\\Program Files (x86)\\Steam";
// The catalog is read again after this long, as the overlays' is.
const MODS_CATALOG_TTL_MS = 15 * 60 * 1000;

// Why an install or a remove failed: the game isn't supported here, its
// folder is unknown, the version isn't the catalog's anymore, another mod's
// version.dll is there, the game holds the file (it's running), or anything
// else (logged)
export type ModFailure =
  "unsupported" | "folder" | "gone" | "other" | "locked" | "failed";

// What a background update pass did, see updateAll
export interface ModUpdates {
  updated: ModInstall[];
  // A new first version number, left for the user to confirm
  breaking: ModInstall[];
  // Minecraft's, when the new jar is for another Minecraft version
  waiting: ModInstall[];
  failed: ModInstall[];
}

const execFileAsync = promisify(execFile);

/** Steam's folder, from the registry, else where Steam installs by default. */
async function steamFolder(): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "reg",
      ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"],
      { windowsHide: true, timeout: 5_000 },
    );
    const path = /SteamPath\s+REG_\w+\s+(.+)/.exec(stdout)?.[1]?.trim();
    if (path) return normalize(path);
  } catch {
    // No Steam key: the default folder may still have it
  }
  return STEAM_DEFAULT;
}

// A VDF string's escapes: \\ and \"
const vdfString = (text: string) => text.replace(/\\(.)/g, "$1");

/**
 * The folder of an app's exe, from Steam's libraries (libraryfolders.vdf)
 * and the app's manifest in one of them (appmanifest_<id>.acf), when `exe`
 * is there. Null otherwise.
 */
export async function findSteamGame(
  steam: string,
  appId: number,
  exe: string,
  subfolder = "",
): Promise<string | null> {
  const libraries = [steam];
  try {
    const vdf = await readFile(
      join(steam, "steamapps", "libraryfolders.vdf"),
      "utf8",
    );
    for (const [, path] of vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) {
      libraries.push(vdfString(path));
    }
  } catch {
    // Only Steam's own library
  }

  for (const library of new Set(libraries.map((l) => normalize(l)))) {
    const acf = await readFile(
      join(library, "steamapps", `appmanifest_${appId}.acf`),
      "utf8",
    ).catch(() => "");
    const dir = /"installdir"\s+"((?:[^"\\]|\\.)*)"/.exec(acf)?.[1];
    if (!dir) continue;
    const folder = join(
      library,
      "steamapps",
      "common",
      vdfString(dir),
      subfolder,
    );
    if (await isFile(join(folder, exe))) return folder;
  }
  return null;
}

/**
 * What a game's version.dll is: null when there's none, else Tokio's version
 * from its marker (TokioMod/<game>/<version>), or null as the version for
 * another mod's.
 */
export async function readModMarker(
  file: string,
  game: string,
): Promise<{ version: string | null } | null> {
  let data: Buffer;
  try {
    // Too big to be Tokio's, so it isn't read whole
    if ((await stat(file)).size > MAX_MOD_BYTES) return { version: null };
    data = await readFile(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const marker = Buffer.from(`TokioMod/${game}/`);
  const at = data.indexOf(marker);
  if (at < 0) return { version: null };
  const tail = data
    .subarray(at + marker.length, at + marker.length + 64)
    .toString("latin1");
  return {
    version: /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/.exec(tail)?.[0] ?? null,
  };
}

type JarInfo = { id: string; version: string; minecraft: string | null };

/** A Fabric jar's id, version and Minecraft target, null for anything else. */
function readJar(data: Uint8Array): JarInfo | null {
  try {
    const files = unzipSync(data, {
      filter: ({ name, originalSize }) =>
        name === "fabric.mod.json" && originalSize < 1024 * 1024,
    });
    const json: unknown = JSON.parse(strFromU8(files["fabric.mod.json"]));
    if (!isRecord(json)) return null;
    const { id, version, depends } = json;
    if (typeof id !== "string" || typeof version !== "string") return null;
    const minecraft = isRecord(depends) ? depends.minecraft : null;
    return {
      id,
      version,
      minecraft: typeof minecraft === "string" ? minecraft : null,
    };
  } catch {
    return null;
  }
}

/** Tokio's jars in a mods folder, by their fabric.mod.json, newest first. */
async function tokioJars(
  folder: string,
): Promise<(JarInfo & { file: string })[]> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const jars: (JarInfo & { file: string })[] = [];
  for (const file of names.filter((name) => JAR.test(name))) {
    const path = join(folder, file);
    const info = await stat(path)
      .then((s) =>
        s.isFile() && s.size <= MAX_MOD_BYTES ? readFile(path) : null,
      )
      .then((data) => data && readJar(data))
      .catch(() => null);
    if (info?.id === "tokio") jars.push({ ...info, file });
  }
  return jars.sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * The zip's version.dll, checked to be Tokio's mod for the game. Throws on
 * any other entry, a file too big, or another game's DLL.
 */
export function dllFromZip(data: Uint8Array, game: string): Uint8Array {
  const files = unzipSync(data, {
    filter: ({ name, originalSize }) => {
      if (name !== MOD_FILE) {
        throw new Error(`The zip has a file other than ${MOD_FILE}: ${name}`);
      }
      if (originalSize > MAX_MOD_BYTES) {
        throw new Error(`The zip's ${MOD_FILE} is too big.`);
      }
      return true;
    },
  });
  const dll = files[MOD_FILE];
  if (!dll) throw new Error(`The zip has no ${MOD_FILE}.`);
  if (Buffer.from(dll).indexOf(`TokioMod/${game}/`) < 0) {
    throw new Error(`The zip's ${MOD_FILE} isn't Tokio's mod for ${game}.`);
  }
  return dll;
}

// The game holds the file: it's running
class LockedError extends Error {}

// Written beside the target, then renamed over it, so a failure leaves the
// old file whole. A file the game holds can't be renamed over.
async function replaceFile(target: string, data: Uint8Array): Promise<void> {
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, data, { flush: true });
    await renameWithRetry(temp, target).catch((error: unknown) => {
      throw isBusy(error) ? new LockedError(formatError(error)) : error;
    });
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

// Deleted, unless the game holds it
async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true }).catch((error: unknown) => {
    throw isBusy(error) ? new LockedError(formatError(error)) : error;
  });
}

const isFile = (path: string) =>
  stat(path).then(
    (s) => s.isFile(),
    () => false,
  );
const isFolder = (path: string) =>
  stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );

function stateOf(
  installed: string | null,
  latest: CatalogMod | null,
): ModInstallState {
  if (!installed) return "install";
  // The catalog's own or older (a build of the mod's own): nothing to do
  if (!latest || compareVersions(latest.version, installed) <= 0) {
    return "installed";
  }
  return isBreaking(installed, latest.version) ? "breaking" : "update";
}

const failure = (error: ModFailure): ServiceResult => ({
  success: false,
  error,
});

/**
 * Installs, updates and removes the Tokio game mods, from the catalog
 * tokio-app/game-mods publishes: a mod game's version.dll beside its exe, and
 * Minecraft's jar in the mods folder the streamer picked.
 */
export class ModInstallService extends Service {
  private _folders: () => Record<string, string> = () => ({});
  private _steamRead: Promise<string> | null = null;
  private _catalog: { mods: CatalogMod[]; time: number } | null = null;
  private _catalogFetch: Promise<ServiceResult<CatalogMod[]>> | null = null;
  // The last task queued for each game's files, see _lock
  private _locks = new Map<ModInstallGame, Promise<unknown>>();
  // Automatic updates, see setAutoUpdate
  private _startup?: NodeJS.Timeout;
  private _interval?: NodeJS.Timeout;
  private _onUpdates?: (updates: ModUpdates) => void;

  constructor(
    private readonly _platform: NodeJS.Platform = process.platform,
    private readonly _steam: () => Promise<string> = steamFolder,
  ) {
    super();
  }

  /** Where the folders the streamer picked come from (the store). */
  public initialize(folders: () => Record<string, string>): void {
    this._folders = folders;
  }

  /**
   * The game mods, from the catalog of tokio-app/game-mods. It's read again
   * after MODS_CATALOG_TTL_MS, calls made while it's read share that read,
   * and a failure isn't kept.
   */
  public getCatalog(): Promise<ServiceResult<CatalogMod[]>> {
    this._catalogFetch ??= this._fetchCatalog().finally(
      () => (this._catalogFetch = null),
    );
    return this._catalogFetch;
  }

  private async _fetchCatalog(): Promise<ServiceResult<CatalogMod[]>> {
    if (
      this._catalog &&
      Date.now() - this._catalog.time < MODS_CATALOG_TTL_MS
    ) {
      return { success: true, data: this._catalog.mods };
    }
    try {
      const { mods, dropped } = await fetchModsCatalog();
      if (dropped.length > 0) {
        Logger.warn(
          `<Mods> Skipped catalog entries that can't be read: ${dropped.join(", ")}`,
          this._logFile,
        );
      }
      this._catalog = { mods, time: Date.now() };
      return { success: true, data: mods };
    } catch (error) {
      // Usually just offline.
      Logger.warn(
        `<Mods> Unable to read the mods catalog -- ${formatError(error)}`,
        this._logFile,
      );
      return { success: false };
    }
  }

  /** Whether Tokio can install the game's mod on this computer. */
  public supported(game: ModInstallGame): boolean {
    return game === "minecraft" || this._platform === "win32";
  }

  /**
   * The folder the game's mod goes in: the one the streamer picked, else, for
   * a mod game, the one Steam installed it in. "" when unknown.
   */
  public async folder(game: ModInstallGame): Promise<string> {
    const saved = this._folders()[game] ?? "";
    if (game === "minecraft") return saved;
    if (!this.supported(game)) return "";
    const { steam, exe, subfolder } = MOD_TARGETS[game];
    if (saved && (await isFile(join(saved, exe)))) return saved;
    // Games asked about together share one read
    this._steamRead ??= this._steam().finally(() => (this._steamRead = null));
    return (
      (await findSteamGame(await this._steamRead, steam, exe, subfolder)) ?? ""
    );
  }

  /**
   * The folder the mod goes in when the streamer picks one, "" when it doesn't
   * fit: a mod game's holds its exe, or is Steam's for a game that has it in
   * a subfolder.
   */
  public async picked(game: ModInstallGame, folder: string): Promise<string> {
    if (game === "minecraft") return (await isFolder(folder)) ? folder : "";
    const { exe, subfolder = "" } = MOD_TARGETS[game];
    for (const place of [folder, join(folder, subfolder)]) {
      if (await isFile(join(place, exe))) return place;
    }
    return "";
  }

  /** Where the folder dialog opens for Minecraft: its usual mods folder. */
  public async suggestedFolder(game: ModInstallGame): Promise<string> {
    if (game !== "minecraft") return "";
    const folder =
      this._platform === "linux"
        ? join(homedir(), ".minecraft", "mods")
        : join(
            app.getPath("appData"),
            this._platform === "darwin" ? "minecraft" : ".minecraft",
            "mods",
          );
    return (await isFolder(folder)) ? folder : "";
  }

  /** Where the game's mod stands: its folder, Tokio's version there and the catalog's. */
  public async status(game: ModInstallGame): Promise<ModInstall> {
    const catalog = await this.getCatalog();
    const latest = catalog.data?.find((m) => m.game === game) ?? null;
    const local = await this._local(game);
    return {
      ...local,
      latest,
      state:
        local.state === "install"
          ? stateOf(local.installed, latest)
          : local.state,
    };
  }

  /**
   * Every game's, in MOD_INSTALL_GAMES' order, without a game whose files
   * can't be read (an antivirus, no access, a network share that's off).
   */
  public async statuses(): Promise<ModInstall[]> {
    const statuses = await Promise.all(
      MOD_INSTALL_GAMES.map((game) =>
        this.status(game).catch((error: unknown) => {
          Logger.error(
            `<Mods> Unable to read the ${game} mod -- ${formatError(error)}`,
            this._logFile,
            error,
          );
          return null;
        }),
      ),
    );
    return statuses.filter((status) => status !== null);
  }

  // What's on disk, without the catalog: "install" stands for any state the
  // catalog decides
  private async _local(game: ModInstallGame) {
    const local = {
      game,
      state: "install" as ModInstallState,
      folder: "",
      installed: null as string | null,
      minecraft: null as string | null,
    };
    if (!this.supported(game))
      return { ...local, state: "unsupported" as const };
    local.folder = await this.folder(game);
    if (!local.folder) return { ...local, state: "folder" as const };
    if (game === "minecraft") {
      const [jar] = await tokioJars(local.folder);
      return {
        ...local,
        installed: jar?.version ?? null,
        minecraft: jar?.minecraft ?? null,
      };
    }
    const dll = await readModMarker(join(local.folder, MOD_FILE), game);
    if (dll && !dll.version) return { ...local, state: "other" as const };
    return { ...local, installed: dll?.version ?? null };
  }

  /**
   * Installs the catalog's `version` of the game's mod, the one the page
   * showed (or `entry`, the one an update pass judged), over Tokio's older
   * one. Another mod's version.dll is replaced only with `replace`. Fails
   * with a ModFailure, never rejects.
   */
  public install(
    game: ModInstallGame,
    version: string,
    replace = false,
    entry?: CatalogMod,
  ): Promise<ServiceResult> {
    return this._lock(game, () => this._install(game, version, replace, entry));
  }

  private async _install(
    game: ModInstallGame,
    version: string,
    replace: boolean,
    entry?: CatalogMod,
  ): Promise<ServiceResult> {
    try {
      const status = await this.status(game);
      if (status.state === "unsupported") return failure("unsupported");
      if (status.state === "folder") return failure("folder");
      const latest = entry ?? status.latest;
      if (!latest || latest.version !== version) return failure("gone");
      if (status.state === "other" && !replace) return failure("other");

      const data = await downloadChecked(
        latest,
        MODS_RELEASES_PREFIX,
        MAX_MOD_BYTES,
        `the ${game} mod ${version}`,
      );
      if (game === "minecraft") {
        await this._installJar(status.folder, version, data);
      } else {
        await replaceFile(
          join(status.folder, MOD_FILE),
          dllFromZip(data, game),
        );
      }
      Logger.info(
        `<Mods> Installed the ${game} mod ${version} in ${status.folder}.`,
        this._logFile,
      );
      return { success: true };
    } catch (error) {
      if (error instanceof LockedError) return failure("locked");
      Logger.error(
        `<Mods> Unable to install the ${game} mod ${version} -- ${formatError(error)}`,
        this._logFile,
        error,
      );
      return failure("failed");
    }
  }

  // The new jar goes in, then Tokio's others leave: two would stop Minecraft
  // from starting, so the new one leaves again if Minecraft holds an old one.
  private async _installJar(
    folder: string,
    version: string,
    data: Uint8Array,
  ): Promise<void> {
    if (readJar(data)?.id !== "tokio") {
      throw new Error("The download isn't the Tokio mod's jar.");
    }
    if (!/^[\w.+-]+$/.test(version)) {
      throw new Error(`The version ${version} can't name a file.`);
    }
    const file = `tokio-${version}.jar`;
    const old = (await tokioJars(folder)).filter(
      (jar) => jar.file.toLowerCase() !== file.toLowerCase(),
    );
    await replaceFile(join(folder, file), data);
    try {
      for (const jar of old) await removeFile(join(folder, jar.file));
    } catch (error) {
      await rm(join(folder, file), { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * Deletes Tokio's own mod for the game: its version.dll (never another
   * mod's) or its jars. The mod's settings and log stay. Fails with a
   * ModFailure, never rejects.
   */
  public remove(game: ModInstallGame): Promise<ServiceResult> {
    return this._lock(game, () => this._remove(game));
  }

  private async _remove(game: ModInstallGame): Promise<ServiceResult> {
    try {
      const { folder, installed } = await this._local(game);
      if (!folder || !installed) return { success: true };
      if (game === "minecraft") {
        for (const jar of await tokioJars(folder)) {
          await removeFile(join(folder, jar.file));
        }
      } else {
        await removeFile(join(folder, MOD_FILE));
      }
      Logger.info(
        `<Mods> Removed the ${game} mod from ${folder}.`,
        this._logFile,
      );
      return { success: true };
    } catch (error) {
      if (error instanceof LockedError) return failure("locked");
      Logger.error(
        `<Mods> Unable to remove the ${game} mod -- ${formatError(error)}`,
        this._logFile,
        error,
      );
      return failure("failed");
    }
  }

  /**
   * Installs the catalog's new versions of the installed mods, one at a
   * time, except a breaking one and a Minecraft jar for another Minecraft
   * version, which wait for the user. A game that holds its file is skipped
   * until the next pass. Never rejects.
   */
  public async updateAll(): Promise<ModUpdates> {
    const updates: ModUpdates = {
      updated: [],
      breaking: [],
      waiting: [],
      failed: [],
    };
    // getCatalog logged why it has none.
    if (!(await this.getCatalog()).success) return updates;
    for (const game of MOD_INSTALL_GAMES) {
      const status = await this.status(game).catch(() => null);
      if (status?.state === "breaking") updates.breaking.push(status);
      if (status?.state !== "update" || !status.latest) continue;
      if (
        game === "minecraft" &&
        status.latest.minecraft !== status.minecraft
      ) {
        updates.waiting.push(status);
        continue;
      }
      // This entry, so a catalog read again can't install a breaking version
      const res = await this.install(
        game,
        status.latest.version,
        false,
        status.latest,
      );
      if (res.success) {
        updates.updated.push(status);
      } else if (res.error !== "locked") {
        updates.failed.push(status);
      }
    }
    return updates;
  }

  /**
   * Runs updateAll on the app updater's timings while `auto` is on, and
   * hands each result to the onUpdates listener.
   */
  public setAutoUpdate(auto: boolean): void {
    this.dispose();
    if (!auto) return;
    this._startup = setTimeout(() => void this._autoUpdate(), STARTUP_DELAY_MS);
    this._interval = setInterval(
      () => void this._autoUpdate(),
      CHECK_INTERVAL_MS,
    );
    this._startup.unref?.();
    this._interval.unref?.();
  }

  /** Where each automatic pass's result goes. */
  public onUpdates(listener: (updates: ModUpdates) => void): void {
    this._onUpdates = listener;
  }

  /** Stops the automatic updates. */
  public dispose(): void {
    clearTimeout(this._startup);
    clearInterval(this._interval);
    this._startup = undefined;
    this._interval = undefined;
  }

  // A quit waits for the pass, so it can't cut a file swap short.
  private async _autoUpdate(): Promise<void> {
    const updates = await track(this.updateAll());
    this._onUpdates?.(updates);
  }

  // One task at a time on a game's files, so an update pass and a click
  // can't swap the same file at once
  private _lock<T>(game: ModInstallGame, task: () => Promise<T>): Promise<T> {
    const run = (this._locks.get(game) ?? Promise.resolve())
      .catch(() => {})
      .then(task);
    this._locks.set(game, run);
    const idle = () => {
      if (this._locks.get(game) === run) this._locks.delete(game);
    };
    run.then(idle, idle);
    return run;
  }
}
