import { escapeRegExp } from "@/helper/chat";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";

// Logs are posted in public issues, so nothing in a line may say who the
// streamer or a viewer is. What logs a name leaves it out itself; this
// catches the ones inside errors and other libraries' messages.

// A path with either slash, as errors, file URLs and JSON write it
const pathPattern = (path: string) =>
  new RegExp(
    path
      .split(/[\\/]/)
      .map(
        (part) => `(?:${escapeRegExp(part)}|${escapeRegExp(encodeURI(part))})`,
      )
      .join("[\\\\/]+"),
    "gi",
  );

const RULES: [RegExp, string][] = [
  [pathPattern(homedir()), "~"],
  // Another home folder: one a library built its paths in, or an old log's
  [/((?:\b[a-z]:[\\/]+users|\/users|\/home)[\\/]+)[^\\/\s"'<>|:]+/gi, "$1…"],
  // An address's query can hold a key, a token or a name
  [/(\b(?:https?|wss?):\/\/[^\s?"'<>]+)\?[^\s"'<>)]+/gi, "$1?…"],
  [
    /(\b(?:kick\.com(?:\/api\/v\d)?(?:\/channels)?|twitch\.tv)\/)[\w.-]+/gi,
    "$1…",
  ],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "…@…"],
  // A handle, in an address's form too, not a package's scope
  [/(?<![\w.]|node_modules[\\/])@(?!tokioapp\b)[\p{L}\p{N}_.%-]+/gu, "@…"],
  // A YouTube channel's other addresses
  [/(\/(?:channel|c|user)\/)[^\s/?"']+/g, "$1…"],
  // Kick's feeds, named after a channel's and its chat's numbers
  [/\b((?:chatrooms?|channel)[._])\d+/g, "$1…"],
  // An IPv4 address, this computer's own aside
  [
    /(?<![\d.])(?!127\.0\.0\.1|0\.0\.0\.0)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g,
    "…",
  ],
  // The ids of a LIVE's room and of accounts
  [/\b\d{15,}\b/g, "…"],
  // A profile's file is named after it, and so is its history's folder
  [
    /((?:profiles|fans|winners|history)[\\/]+)(?:[^\\/\n"']+?(?=\.json|[\\/])|[\w-]+)/g,
    "$1…",
  ],
];

// The channels connected to and the files picked for a profile since Tokio
// started
const names = new Map<string, RegExp>();

/** Hides a channel's name wherever a line has it from now on. */
export function hideName(name: string) {
  const text = name.replace(/^@/, "").trim();
  // A shorter one would blank out parts of ordinary words
  if (text.length < 3 || names.has(text)) return;
  names.set(
    text,
    new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegExp(text)}(?![\\p{L}\\p{N}_])`,
      "giu",
    ),
  );
}

/**
 * Hides a file the user picked from now on: its name can be the profile's.
 * Whole, as a name like "default" is also an ordinary word.
 */
export function hidePath(path: string) {
  // One picked again is hidden already: redact would leave none of it to find
  if (!names.has(path)) names.set(path, pathPattern(redact(path)));
}

export function redact(text: string): string {
  for (const [pattern, to] of RULES) text = text.replace(pattern, to);
  for (const pattern of names.values()) text = text.replace(pattern, "…");
  return text;
}

/**
 * A game's words on a command it refused, up to where they quote it, in the
 * game's language: the command can hold the viewer's name. The apostrophe
 * inside a word, as in "Can't", isn't a quote.
 */
export const unquoted = (reply: string) =>
  reply.replace(/(?:["“”„«»「『]|(?<!\p{Script=Latin})['‘’]|>>).*/su, "…");

/** A log file's text, which may be from before logs left names out. */
export const redactOld = (text: string) =>
  redact(
    text
      .replace(
        /(<Connector> (?:Connect(?:ed|ing) to:?|Stopped connecting to|Unable to connect to) )(?!room |(?:TikTok|Twitch|YouTube|Kick)\b)\S+?(?=[.:]?(?:\s|$))/g,
        "$1…",
      )
      // To the end: a YouTube name can hold spaces, and dots
      .replace(/(<YouTube> (?:C|Rec)onnected to )@.+$/gm, "$1….")
      .replace(/(<Connector> tokio:event:.* from )@.+$/gm, "$1@…")
      // What a viewer typed after !play, and a camera's name
      .replace(/(<Music> Unable to play track \[).*(?=\] -- )/g, "$1…")
      .replace(/(<Studio> Unable to capture )".*"/g, "$1…")
      // A profile's name, its file or the one picked for it
      .replace(
        /(\bprofile (?:file )?|Unable to load )(?:".*?"|[\w-]+\.json|(?:~|\w:)?[\\/].*?\.json)/g,
        "$1…",
      )
      // Minecraft's words, and who Playrooms' notice starts with
      .replace(/<Games> A command of the .+/g, (line) => unquoted(line))
      .replace(
        /(<Games> A step of the .+ failed in Playrooms -- .+?\()[^:)]+: /g,
        "$1…: ",
      )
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
