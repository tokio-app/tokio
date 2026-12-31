import { UserData } from "@/common/types";

// A pictograph or skin tone with what modifies it (skin tone, text or emoji
// style, the tags of flags like England's), joined to others by ZWJ.
const EMOJI_PART = String.raw`[\p{Extended_Pictographic}\p{Emoji_Modifier}][\p{Emoji_Modifier}\uFE0E\uFE0F\u{E0020}-\u{E007F}]*`;
// Those, keycaps and flags
const EMOJI_REGEX = new RegExp(
  String.raw`${EMOJI_PART}(?:\u200D${EMOJI_PART})*|[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}+`,
  "gu",
);

/** The text with its regex syntax characters escaped. */
export const escapeRegExp = (text: string) =>
  text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

// Letters of scripts written without spaces don't make a word longer, so
// words are found inside them (おめでとう in 誕生日おめでとう).
const WORD_CHAR = String.raw`[[\p{L}\p{N}_]--[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]]`;
const STARTS_WITH_WORD = new RegExp(`^${WORD_CHAR}`, "v");
const ENDS_WITH_WORD = new RegExp(`${WORD_CHAR}$`, "v");

/**
 * The regex source (for the `v` flag) of the text as a whole word. Ends that
 * aren't word letters (":)", "加油") match anywhere.
 */
export function wholeWord(text: string): string {
  const start = STARTS_WITH_WORD.test(text) ? `(?<!${WORD_CHAR})` : "";
  const end = ENDS_WITH_WORD.test(text) ? `(?!${WORD_CHAR})` : "";
  return `${start}${escapeRegExp(text)}${end}`;
}

/** The text without emojis, each one replaced with `by`. */
export function removeEmojis(text: string, by = ""): string {
  return text.replace(EMOJI_REGEX, by);
}

// Format characters (zero-width spaces and joiners, bidi marks) and the
// fillers that look blank: Hangul fillers and the empty Braille pattern.
export const INVISIBLE = /[\p{Cf}\u115F\u1160\u3164\uFFA0\u2800]/gu;

/** Whether the text has nothing to read: only spaces and invisible characters. */
export function isBlank(text: string): boolean {
  return text.replace(INVISIBLE, "").trim() === "";
}

/**
 * The text in lower case, without emojis and with its spaces collapsed.
 * `asciiOnly` also drops accents and other marks.
 */
export function cleanText(
  input: string | undefined | null,
  { asciiOnly = false }: { asciiOnly?: boolean } = {},
): string {
  if (!input) return "";

  // A space, so the words on each side of an emoji stay apart
  let out = removeEmojis(input, " ").normalize("NFKC");
  if (asciiOnly) out = out.normalize("NFKD").replace(/\p{M}+/gu, "");

  return out.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Whether the chat has the keyword as a whole word or phrase, ignoring case,
 * accents and emojis. An empty keyword matches any chat, and one of only
 * emojis is looked for as written.
 */
export function hasKeyword(content: string, keyword: string): boolean {
  return hasAnyKeyword(content, [keyword]);
}

/** Whether the chat has any of the keywords, each read as hasKeyword does. */
export function hasAnyKeyword(content: string, keywords: string[]): boolean {
  // Cleaned once for all of them
  let cleaned: string | undefined;
  return keywords.some((keyword) => {
    if (!keyword.trim()) return true;
    const needle = cleanText(keyword, { asciiOnly: true });
    if (!needle) return content.includes(keyword.trim());

    cleaned ??= cleanText(content, { asciiOnly: true });
    return new RegExp(wholeWord(needle), "v").test(cleaned);
  });
}

/**
 * Where the chat goes on after the prefix it starts with, in any case and
 * width (a full-width "！" is a "!"), or -1. A blank prefix matches none.
 */
export function startsWithTrigger(content: string, prefix: string): number {
  if (!prefix.trim()) return -1;
  const wanted = prefix.normalize("NFKC").toLowerCase();
  // Not at prefix.length: some letters lowercase to two, like the Turkish
  // dotted capital I to an i and a combining dot
  let cut = 0;
  for (const char of content) {
    cut += char.length;
    const start = content.slice(0, cut).normalize("NFKC").toLowerCase();
    if (start.length >= wanted.length) return start === wanted ? cut : -1;
  }
  return -1;
}

/**
 * Whether the chat starts with the command, in any case, alone or followed by
 * a space and its args. An empty command matches none.
 */
export function startsWithCommand(content: string, command: string): boolean {
  const cut = startsWithTrigger(content, command.trim());
  if (cut < 0) return false;
  const next = content.charAt(cut);
  return next === "" || /\s/.test(next);
}

const bareHandle = (handle: string) =>
  handle.trim().replace(/^@/, "").toLowerCase();

/**
 * Whether two handles are the same, with or without the @, ignoring case and
 * the spaces around them. An empty one matches none.
 */
export function sameHandle(a: string, b: string): boolean {
  const handle = bareHandle(a);
  return handle !== "" && handle === bareHandle(b);
}

/**
 * A viewer's key across platforms: the id, else the platform and handle, as
 * handles repeat across platforms and ids don't (other platforms' are prefixed).
 */
export const viewerKey = (user: UserData) =>
  user.userId || `${user.platform ?? "tiktok"}:${user.handle || user.username}`;

/**
 * Whether the viewer is the one named: by handle, with or without the @, or
 * by name, ignoring case, accents and emojis. An empty name means anyone.
 */
export function isUser(user: UserData, name: string): boolean {
  const wanted = name.trim();
  if (!wanted) return true;

  if (sameHandle(wanted, user.handle)) return true;
  const username = cleanText(user.username, { asciiOnly: true });
  return username !== "" && username === cleanText(wanted, { asciiOnly: true });
}
