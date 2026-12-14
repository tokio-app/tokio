import { type GiveawayWinner, PLATFORMS } from "@/common/types";
import Logger from "@/logger";
import { join } from "node:path";
import { z } from "zod";
import type { JSONManagerService } from "../json";

// The newest a profile keeps
export const MAX_WINNERS = 500;

const WinnerSchema: z.ZodType<GiveawayWinner> = z.object({
  name: z.string(),
  handle: z.string(),
  picture: z.string(),
  // One a newer Tokio saved that this one doesn't know reads as TikTok
  platform: z.enum(PLATFORMS).catch("tiktok"),
  prize: z.string(),
  at: z.number(),
});

// Newest first
const WinnersFileSchema = z.object({ winners: z.array(WinnerSchema) });

type Json = Pick<JSONManagerService, "loadOr" | "saveFile">;

/**
 * The active profile's past giveaway winners, newest first, in their own
 * file, winners/<profile file>. They change only on draws, so each change is
 * saved at once.
 */
export class WinnersList {
  private _json: Json | null = null;
  private _folder = "";
  // The file they came from, null until one loads: nothing is saved then
  private _file: string | null = null;
  // The file the latest load reads, so an earlier one that ends later is dropped
  private _loading = "";
  private _winners: GiveawayWinner[] = [];
  private _saving: Promise<boolean> = Promise.resolve(true);

  constructor(private readonly _log: () => string) {}

  public initialize({ json, folder }: { json: Json; folder: string }) {
    this._json = json;
    this._folder = folder;
  }

  /**
   * Takes a profile's winners, by its file's name. A file that doesn't load
   * is left as it is, and nothing is saved until another load: false then.
   */
  public async load(profileFile: string): Promise<boolean> {
    const path = join(this._folder, profileFile);
    this._loading = path;
    this._file = null;
    this._winners = [];
    // A save still writing, maybe to this file
    await this._saving;
    const data = this._json
      ? await this._json.loadOr(path, WinnersFileSchema, { winners: [] })
      : null;
    if (this._loading !== path) return true;
    if (data) {
      this._winners = data.winners.slice(0, MAX_WINNERS);
      this._file = path;
    } else {
      Logger.warn(
        `<Polls> Not saving giveaway winners, ${path} didn't load`,
        this._log(),
      );
    }
    return data !== null;
  }

  public list(): GiveawayWinner[] {
    return this._winners;
  }

  /** Adds a draw's winners, newest first. */
  public add(winners: GiveawayWinner[]): Promise<boolean> {
    this._winners = [...winners, ...this._winners].slice(0, MAX_WINNERS);
    return this._save();
  }

  /** A redraw: the new winner takes the replaced one's entry. */
  public replace(
    old: GiveawayWinner | undefined,
    next: GiveawayWinner,
  ): Promise<boolean> {
    const at = old ? this._winners.indexOf(old) : -1;
    if (at < 0) return this.add([next]);
    this._winners = this._winners.with(at, next);
    return this._save();
  }

  public clear(): Promise<boolean> {
    this._winners = [];
    return this._save();
  }

  // Into the file they came from, taken before any await
  private _save(): Promise<boolean> {
    const json = this._json;
    const file = this._file;
    if (!json || file === null) return Promise.resolve(false);
    this._saving = json.saveFile(file, WinnersFileSchema, {
      winners: this._winners,
    });
    return this._saving;
  }
}
