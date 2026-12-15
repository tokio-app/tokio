import { join } from "node:path";
import type { z } from "zod";
import type { JSONManagerService } from "../json";

type Json = Pick<JSONManagerService, "loadOr" | "saveFile">;

/**
 * A profile's own file of what it collects, like its fans or its giveaway
 * winners: `<folder>/<profile file>`. It keeps which file loaded, so data is
 * only ever saved into the file it came from, and whether the data changed
 * since it was saved. The data itself, its events and its logs stay with the
 * service.
 */
export class ProfileFile<T> {
  private _json: Json | null = null;
  private _folder = "";
  // The file the data came from, null until one loads: nothing is saved then
  private _file: string | null = null;
  // The file the latest load reads, so an earlier one that ends later is dropped
  private _loading = "";
  private _unsaved = false;
  private _saving: Promise<boolean> = Promise.resolve(true);

  constructor(
    private readonly _schema: z.ZodType<T>,
    private readonly _empty: T,
  ) {}

  public initialize({ json, folder }: { json: Json; folder: string }) {
    this._json = json;
    this._folder = folder;
  }

  /** Whether a file loaded. */
  public get loaded(): boolean {
    return this._file !== null;
  }

  /** The path the latest load reads. */
  public get path(): string {
    return this._loading;
  }

  /**
   * Reads a profile's file, by the profile file's name: its data, the empty
   * value without one, null when it's there but doesn't load (nothing is
   * saved then until another load), or undefined when a later load started
   * meanwhile. The file before is dropped at once, and a save still writing,
   * maybe to this file, ends first.
   */
  public async load(profileFile: string): Promise<T | null | undefined> {
    const path = join(this._folder, profileFile);
    this._loading = path;
    this._file = null;
    this._unsaved = false;
    await this._saving;
    const data = this._json
      ? await this._json.loadOr(path, this._schema, this._empty)
      : null;
    if (this._loading !== path) return undefined;
    if (data) this._file = path;
    return data;
  }

  /** The data changed, so the next save() writes it. */
  public changed() {
    this._unsaved = true;
  }

  /**
   * Writes the data when it changed. With nothing to write, how the last
   * write went, so a switch waits for one still writing.
   */
  public save(data: () => T): Promise<boolean> {
    if (!this._unsaved || this._file === null) return this._saving;
    return this.write(data());
  }

  /**
   * Writes it now into the file it came from, taken before the await: false
   * with none loaded. A failed write is tried again on the next save, unless
   * another file loaded since.
   */
  public write(data: T): Promise<boolean> {
    const json = this._json;
    const file = this._file;
    if (!json || file === null) return Promise.resolve(false);
    this._unsaved = false;
    this._saving = json.saveFile(file, this._schema, data).then((saved) => {
      if (!saved && this._file === file) this._unsaved = true;
      return saved;
    });
    return this._saving;
  }
}
