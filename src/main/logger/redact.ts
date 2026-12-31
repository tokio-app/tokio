import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";

// Logs are posted in public issues, so nothing in a line may say who the
// streamer or a viewer is. What logs a name leaves it out itself; this
// catches the ones inside errors and other libraries' messages.

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The home folder with either slash, as paths, file URLs and JSON write it
const HOME = new RegExp(
  homedir()
    .split(/[\\/]/)
    .map((part) => `(?:${escape(part)}|${escape(encodeURI(part))})`)
    .join("[\\\\/]+"),
  "gi",
);

const RULES: [RegExp, string][] = [
  [HOME, "~"],
  // Another home folder: one a library built its paths in, or an old log's
  [/((?:\b[a-z]:[\\/]+users|\/users|\/home)[\\/]+)[^\\/\s"'<>|:]+/gi, "$1…"],
  // An address's query can hold a key, a token or a name
  [/(\b(?:https?|wss?):\/\/[^\s?"'<>]+)\?[^\s"'<>)]+/gi, "$1?…"],
  [
    /(\b(?:kick\.com(?:\/api\/v\d)?(?:\/channels)?|twitch\.tv)\/)[\w.-]+/gi,
    "$1…",
  ],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "…@…"],
  // A handle, not a package's scope
  [/(?<![\w.]|node_modules[\\/])@(?!tokioapp\b)[\p{L}\p{N}_.-]+/gu, "@…"],
  // An IPv4 address, this computer's own aside
  [
    /(?<![\d.])(?!127\.0\.0\.1|0\.0\.0\.0)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g,
    "…",
  ],
  // The ids of a LIVE's room and of accounts
  [/\b\d{15,}\b/g, "…"],
  // A profile's file is named after it
  [
    /((?:profiles|fans|winners|history)[\\/]+)[^\\/\n"']+?(?=\.json|[\\/])/g,
    "$1…",
  ],
];

// The channels connected to since Tokio started
const names = new Map<string, RegExp>();

/** Hides a channel's name wherever a line has it from now on. */
export function hideName(name: string) {
  const text = name.replace(/^@/, "").trim();
  // A shorter one would blank out parts of ordinary words
  if (text.length < 3 || names.has(text)) return;
  names.set(
    text,
    new RegExp(`(?<![\\p{L}\\p{N}_])${escape(text)}(?![\\p{L}\\p{N}_])`, "giu"),
  );
}

export function redact(text: string): string {
  for (const [pattern, to] of RULES) text = text.replace(pattern, to);
  for (const pattern of names.values()) text = text.replace(pattern, "…");
  return text;
}

/** A log file's text, which may be from before logs left names out. */
export const redactOld = (text: string) =>
  redact(
    text
      .replace(
        /(<Connector> (?:Connect(?:ed|ing) to:?|Stopped connecting to|Unable to connect to) )(?!room |(?:TikTok|Twitch|YouTube|Kick)\b)\S+?(?=[.:]?(?:\s|$))/g,
        "$1…",
      )
      .replace(/(<YouTube> Connected to @\S+ LIVE )[\w-]+/g, "$1…")
      // The time zone's city
      .replace(/· [\w+-]+(?:\/[\w+-]+)+ \((GMT[^)]*)\)/g, "· $1"),
  );

const SALT = randomUUID();

/**
 * A viewer in Detailed logs: the same tag until Tokio restarts, so a bug can
 * be followed from one event to the next, and nothing that says who it is.
 */
export const viewerTag = (handle: string) =>
  `viewer ${createHash("sha256")
    .update(SALT + handle)
    .digest("hex")
    .slice(0, 6)}`;
