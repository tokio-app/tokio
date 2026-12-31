import { formatError } from "@/common/util";
import { track } from "@/helper/quit";
import Logger from "@/logger";
import { Service, ServiceResult } from ".";
import { CHECK_INTERVAL_MS, STARTUP_DELAY_MS } from "../updater";

// A catalog is read again after this long, so new versions show up while
// Tokio stays open.
export const CATALOG_TTL_MS = 15 * 60 * 1000;

/**
 * Installs what one of Tokio's own catalogs lists and updates it on its own:
 * the official overlays and the game mods. `Updates` is what an update pass
 * did.
 */
export abstract class CatalogService<Entry, Updates> extends Service {
  private _catalog: { entries: Entry[]; time: number } | null = null;
  private _catalogFetch: Promise<ServiceResult<Entry[]>> | null = null;
  // The last task queued for each item's files, see _lock
  private _locks = new Map<string, Promise<unknown>>();
  // Automatic updates, see setAutoUpdate
  private _startup?: NodeJS.Timeout;
  private _interval?: NodeJS.Timeout;
  private _onUpdates?: (updates: Updates) => void;

  // Starts its log lines
  protected abstract logTag: string;
  // What the log calls its catalog
  protected abstract catalogName: string;
  // Its catalog, and the names of the entries that can't be read
  protected abstract loadCatalog(): Promise<{
    entries: Entry[];
    dropped: string[];
  }>;
  /** Installs the new versions that don't need the user. Never rejects. */
  public abstract updateAll(): Promise<Updates>;

  /**
   * The catalog. It's read again after CATALOG_TTL_MS, calls made while it's
   * read share that read, and a failure isn't kept, so the next call tries
   * again.
   */
  public getCatalog(): Promise<ServiceResult<Entry[]>> {
    this._catalogFetch ??= this._fetchCatalog().finally(
      () => (this._catalogFetch = null),
    );
    return this._catalogFetch;
  }

  private async _fetchCatalog(): Promise<ServiceResult<Entry[]>> {
    if (this._catalog && Date.now() - this._catalog.time < CATALOG_TTL_MS) {
      return { success: true, data: this._catalog.entries };
    }
    try {
      const { entries, dropped } = await this.loadCatalog();
      if (dropped.length > 0) {
        Logger.warn(
          `${this.logTag} Skipped catalog entries that can't be read: ${dropped.join(", ")}`,
          this._logFile,
        );
      }
      this._catalog = { entries, time: Date.now() };
      return { success: true, data: entries };
    } catch (error) {
      // Usually just offline.
      Logger.warn(
        `${this.logTag} Unable to read the ${this.catalogName} catalog -- ${formatError(error)}`,
        this._logFile,
      );
      return { success: false };
    }
  }

  /**
   * Runs updateAll on startup and every few hours while `auto` is on, and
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
  public onUpdates(listener: (updates: Updates) => void): void {
    this._onUpdates = listener;
  }

  /** Stops the automatic updates. */
  public dispose(): void {
    clearTimeout(this._startup);
    clearInterval(this._interval);
    this._startup = undefined;
    this._interval = undefined;
  }

  // A quit waits for the pass, so it can't cut a file or folder swap short.
  private async _autoUpdate(): Promise<void> {
    const updates = await track(this.updateAll());
    this._onUpdates?.(updates);
  }

  /**
   * Runs the tasks on one item's files one after another, so an update pass
   * and a click can't swap them at once, nor a write put back what it read
   * before another's save. A task must not call a method that takes the lock,
   * or it waits on itself.
   */
  protected _lock<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (this._locks.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(task);
    this._locks.set(id, run);
    const idle = () => {
      if (this._locks.get(id) === run) this._locks.delete(id);
    };
    run.then(idle, idle);
    return run;
  }
}
