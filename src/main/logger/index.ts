import { track } from "@/helper/quit";
import { strToU8, zipSync } from "fflate";
import { appendFile, readdir, readFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { inspect } from "node:util";
import { redact, redactOld } from "./redact";

type Level = "error" | "warn" | "info" | "debug";

// A bigger log is moved to `<name>.old.log` before its next line, keeping one
// backup, so a long LIVE can't grow it past this.
const MAX_LOG_SIZE = 5 * 1024 * 1024;

// The website's report page posts this file of the export in an issue, which
// holds 65,536 characters with what the person wrote (tokio-api's MAX_LOGS)
const REPORT_FILE = "report.txt";
const MAX_REPORT = 40_000;
// A longer entry is cut there, so one can't take the whole report
const MAX_REPORT_ENTRY = 4000;

const TIME = "0000-00-00 00:00:00.000".length;
const byTime = (a: string, b: string) => {
  const [x, y] = [a.slice(0, TIME), b.slice(0, TIME)];
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * Every log's entries together, oldest first, each with its stack: the newest
 * errors, warnings and infos up to half the report, as Detailed logs write a
 * line per LIVE event, then the newest of any level.
 */
function latest(logs: string[]) {
  const start = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} \[/;
  const entries = [
    ...new Set(
      logs
        .flatMap((log) =>
          log.split(new RegExp(`\\n(?=${start.source.slice(1)})`)),
        )
        .map((entry) => entry.trimEnd().slice(0, MAX_REPORT_ENTRY))
        // Before the first entry there can be lines of an older format
        .filter((entry) => start.test(entry)),
    ),
  ].sort(byTime);

  const kept = new Set<string>();
  let size = 0;
  const keep = (from: string[], max: number) => {
    for (const entry of from.toReversed()) {
      if (kept.has(entry)) continue;
      if (size + entry.length + 1 > max) break;
      kept.add(entry);
      size += entry.length + 1;
    }
  };
  keep(
    entries.filter((entry) => !entry.startsWith(" [debug]", TIME)),
    MAX_REPORT / 2,
  );
  keep(entries, MAX_REPORT);
  return entries.filter((entry) => kept.has(entry)).join("\n");
}

// The wall clock, as desktop apps write their logs: shifted by the zone's
// offset, toISOString prints the local time.
export const localTime = (date = new Date()) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 23)
    .replace("T", " ");

export default class Logger {
  // One write chain per file keeps its lines in call order.
  private static _writes = new Map<string, Promise<void>>();
  // Files whose last write failed, so a broken file is reported only once.
  private static _failed = new Set<string>();
  // Settings → Logs → Detailed logs
  private static _debug = false;

  private static format(level: Level, msg: string, error?: unknown) {
    // inspect prints the stack, the cause chain and fields such as `code`.
    const text = error instanceof Error ? `${msg}\n${inspect(error)}` : msg;
    return `${localTime()} [${level}] ${redact(text).replace(/\n/g, "\n    ")}`;
  }

  private static log(
    level: Level,
    msg: string,
    logFile?: string,
    error?: unknown,
  ) {
    const line = Logger.format(level, msg, error);

    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);

    if (logFile) Logger.write(logFile, `${line}\n`);
  }

  private static write(logFile: string, line: string) {
    const previous = Logger._writes.get(logFile) ?? Promise.resolve();
    const next = previous.then(async () => {
      try {
        await Logger.rotate(logFile);
        await appendFile(logFile, line, "utf-8");
        Logger._failed.delete(logFile);
      } catch (error) {
        // Logging must never crash the app, so the error stops here.
        if (Logger._failed.has(logFile)) return;
        Logger._failed.add(logFile);
        console.error(`Logger: unable to write to ${logFile}`, error);
      }
    });
    // A quit waits for it too.
    Logger._writes.set(logFile, track(next));
    void next.then(() => {
      if (Logger._writes.get(logFile) === next) Logger._writes.delete(logFile);
    });
  }

  // In the file's write chain, so no line lands between the check and the move
  private static async rotate(logFile: string) {
    const size = await stat(logFile).then(
      ({ size }) => size,
      () => 0,
    );
    if (size <= MAX_LOG_SIZE) return;
    // A log another program holds only grows past the limit
    await rename(logFile, logFile.replace(/\.log$/, ".old.log")).catch(
      () => {},
    );
  }

  /** Detailed logs: `debug` lines are written only while it's on. */
  public static setDebug(on: boolean) {
    Logger._debug = on;
  }

  public static isDebug() {
    return Logger._debug;
  }

  /** Starts a run in every file with what wrote it, printed once. */
  public static run(text: string, logFiles: string[]) {
    const line = Logger.format("info", text);
    console.log(line);
    for (const logFile of logFiles) Logger.write(logFile, `${line}\n`);
  }

  /**
   * Every log in the folder by its file, the backups too, once the writes
   * still running are done. Lines from before logs left names out lose them
   * here.
   */
  private static async read(folder: string): Promise<Record<string, string>> {
    await Promise.all(Logger._writes.values());
    const logs: Record<string, string> = {};
    for (const name of await readdir(folder)) {
      if (!name.endsWith(".log")) continue;
      logs[name] = redactOld(await readFile(join(folder, name), "utf-8"));
    }
    return logs;
  }

  /** The newest lines of every log, for a report. */
  public static async report(folder: string): Promise<string> {
    return latest(Object.values(await Logger.read(folder)));
  }

  /** Zips every log, with what a report would take of them in one file. */
  public static async zip(folder: string): Promise<Uint8Array> {
    const logs = await Logger.read(folder);
    const files: Record<string, Uint8Array> = {};
    for (const [name, log] of Object.entries(logs)) files[name] = strToU8(log);
    files[REPORT_FILE] = strToU8(latest(Object.values(logs)));
    // shortcut: zipSync blocks main while it compresses. Each log stays under
    // 5 MB, so switch to fflate's async zip if exports get slow.
    return zipSync(files);
  }

  public static debug(msg: string, logFile?: string) {
    if (Logger._debug) Logger.log("debug", msg, logFile);
  }
  public static info(msg: string, logFile?: string) {
    Logger.log("info", msg, logFile);
  }
  public static warn(msg: string, logFile?: string) {
    Logger.log("warn", msg, logFile);
  }
  /** Pass the caught `error` to append its stack trace to the entry. */
  public static error(msg: string, logFile?: string, error?: unknown) {
    Logger.log("error", msg, logFile, error);
  }
}
