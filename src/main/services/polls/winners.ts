import { type GiveawayWinner, PLATFORMS } from "@/common/types";
import Logger from "@/logger";
import { z } from "zod";
import type { JSONManagerService } from "../json";
import { ProfileFile } from "../shared/profileFile";

// The newest a profile keeps
const MAX_WINNERS = 500;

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
 * saved at once, and a failed save again before a profile switch.
 */
export class WinnersList {
  private _store = new ProfileFile(WinnersFileSchema, { winners: [] });
  private _winners: GiveawayWinner[] = [];

  constructor(private readonly _log: () => string) {}

  public initialize(deps: { json: Json; folder: string }) {
    this._store.initialize(deps);
  }

  /**
   * Takes a profile's winners, by its file's name. A file that doesn't load
   * is left as it is, and nothing is saved until another load: false then.
   */
  public async load(profileFile: string): Promise<boolean> {
    this._winners = [];
    const data = await this._store.load(profileFile);
    if (data === undefined) return true;
    if (data) {
      this._winners = data.winners.slice(0, MAX_WINNERS);
    } else {
      Logger.warn(
        `<Polls> Not saving giveaway winners, ${this._store.path} didn't load`,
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

  /**
   * Saves them again after a failed save. With nothing to save, how the
   * last save went: true when no file loaded, so a profile whose winners
   * didn't load never blocks a switch.
   */
  public save(): Promise<boolean> {
    return this._store.save(() => ({ winners: this._winners }));
  }

  // Into the file they came from: false with none loaded
  private _save(): Promise<boolean> {
    return this._store.write({ winners: this._winners });
  }
}
