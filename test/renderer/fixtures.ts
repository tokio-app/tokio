import type { MessageKey } from "@/common/i18n";
import type {
  Alert,
  AlertMedia,
  AlertSound,
  CatalogOverlay,
  MediaFile,
  OverlayConfig,
  OverlayConfigRow,
  OverlayConfigTable,
  Profile,
  StoreSchema,
  StudioOverlay,
} from "@/common/schemas";
import {
  ActivityUser,
  AppNotification,
  CustomGift,
  Fan,
  FEEDBACK_CODES,
  GamesData,
  Gifter,
  LiveSession,
  LiveSummary,
  LiveTotals,
  MusicInfo,
  MyInstantsSound,
  OverlayApp,
  PackageLicense,
  TimerData,
  VoiceData,
  VoiceEngine,
} from "@/common/types";
import { defaultProfile, defaultStoreData } from "@/common/util";

const slug = (name: string) => name.toLowerCase().replace(/\W+/g, "-");

export const overlayApp = (
  id: string,
  patch: Partial<OverlayApp> = {},
): OverlayApp => ({
  id,
  name: id,
  version: "1.0.0",
  external: false,
  config: true,
  path: `C:\\Users\\me\\.tokio\\overlays\\${id}\\index.html`,
  ...patch,
});

export const catalogEntry = (
  id: string,
  patch: Partial<CatalogOverlay> = {},
): CatalogOverlay => ({
  id,
  name: id,
  version: "1.0.0",
  description: `The ${id} overlay.`,
  config: true,
  url: `https://github.com/tokio-app/overlays/releases/download/v1.0.0/${id}.zip`,
  size: 1024,
  sha256: "0".repeat(64),
  preview: null,
  ...patch,
});

export const voice = (
  name: string,
  lang = "en-US",
  engine = "edge",
): VoiceData => ({ engine, name, lang });

export const engine = (
  id: string,
  label: string,
  keyLabel?: MessageKey,
): VoiceEngine => ({ id, label, ...(keyLabel && { keyLabel }) });

export const alertSound = (name: string): AlertSound => ({
  name,
  file: `${slug(name)}.mp3`,
});

// A sound as an alert has it, whole unless cut
export const alertClip = (
  name: string,
  cut: Partial<Pick<NonNullable<Alert["sound"]>, "start" | "end">> = {},
): NonNullable<Alert["sound"]> => ({
  ...alertSound(name),
  start: 0,
  end: null,
  ...cut,
});

// An image in the media library
export const mediaFile = (name: string): MediaFile => ({
  name,
  file: `${slug(name)}.png`,
});

// An alert's image, or a library file as an alert's media
export const alertMedia = (
  file: MediaFile | string,
  patch: Partial<AlertMedia> = {},
): AlertMedia => ({
  ...(typeof file === "string" ? mediaFile(file) : file),
  duration: 5,
  volume: 100,
  start: 0,
  end: null,
  ...patch,
});

export const instantSound = (name: string): MyInstantsSound => ({
  name,
  url: `https://www.myinstants.com/media/sounds/${slug(name)}.mp3`,
  file: `${slug(name)}.mp3`,
});

export const gift = (value: number, label: string): CustomGift => ({
  value,
  label,
  img: `https://example.com/${slug(label)}.png`,
  coins: value,
});

/** A viewer in the Home page's feed, with a picture. */
export const viewer = (name: string): ActivityUser => ({
  handle: slug(name),
  name,
  picture: `https://example.com/${slug(name)}.png`,
});

/** A LIVE's totals: nothing counted, changed by `patch`. */
export const liveTotals = (patch: Partial<LiveTotals> = {}): LiveTotals => ({
  followers: 0,
  shares: 0,
  gifts: 0,
  coins: 0,
  kicks: 0,
  bits: 0,
  superChats: 0,
  giftSubs: 0,
  ...patch,
});

/** LIVE_SESSION's data: no LIVE and nothing counted, changed by `patch`. */
export const liveSession = (patch: Partial<LiveSession> = {}): LiveSession => ({
  startedAt: null,
  totals: liveTotals(),
  activity: [],
  viewers: [],
  platforms: {},
  usd: 0,
  ...patch,
});

/** A finished LIVE that ran an hour from `startedAt`, with nothing counted. */
export const liveSummary = (
  startedAt: number,
  patch: Partial<LiveSummary> = {},
): LiveSummary => ({
  username: "streamer",
  startedAt,
  endedAt: startedAt + 3_600_000,
  coins: 0,
  gifts: 0,
  platforms: {},
  ...patch,
});

/** A viewer who sent `coins` in `gifts` gifts, without a picture. */
export const gifter = (
  name: string,
  coins: number,
  gifts = 1,
  patch: Partial<Gifter> = {},
): Gifter => ({
  userId: `id-${slug(name)}`,
  username: name,
  handle: slug(name),
  picture: "",
  coins,
  gifts,
  giftSubs: 0,
  giftedAt: 0,
  ...patch,
});

/** A song in the request queue, waiting its turn, without a thumbnail. */
export const song = (
  title: string,
  patch: Partial<MusicInfo> = {},
): MusicInfo => ({
  title,
  thumbnail: "",
  playing: false,
  played: false,
  ...patch,
});

/** A viewer at fan level `fanLevel`, with TikTok's badge, never seen, not a Super Fan. */
export const fan = (
  name: string,
  fanLevel: number,
  patch: Partial<Fan> = {},
): Fan => ({
  userId: `id-${slug(name)}`,
  username: name,
  handle: slug(name),
  fanLevel,
  fanBadge: `https://example.com/fans_badge_icon_lv${Math.max(1, Math.floor(fanLevel / 10) * 10)}.png`,
  superfan: false,
  seenAt: 0,
  ...patch,
});

let notices = 0;

export const notification = (
  message: string,
  patch: Partial<AppNotification> = {},
): AppNotification => ({
  id: `notice-${++notices}`,
  level: "info",
  source: "system",
  message,
  timestamp: Date.now(),
  ...patch,
});

export const packageLicense = (
  name: string,
  patch: Partial<PackageLicense> = {},
): PackageLicense => ({
  id: `${name}@1.0.0`,
  name,
  version: "1.0.0",
  license: "MIT",
  copyleft: false,
  ...patch,
});

/** Two sections of fields, every value at its default. */
export const overlayConfig = (): OverlayConfig => ({
  sections: [
    { id: "general", name: "General" },
    { id: "style", name: "Style" },
  ],
  fields: [
    {
      id: "title",
      name: "Title",
      section: "general",
      type: "input",
      attributes: {
        mode: "text",
        placeholder: "Type a title",
        value: "Goal",
        default: "Goal",
      },
    },
    {
      id: "size",
      name: "Size",
      section: "style",
      type: "slider",
      attributes: { value: 50, default: 50, min: 0, max: 100 },
    },
    {
      id: "show",
      name: "Show count",
      section: "style",
      type: "check",
      attributes: { value: true, default: true },
    },
  ],
});

/** A table of social links: a platform, a username and a color per row. */
export const socialsTable = (
  value: OverlayConfigRow[] = [
    { platform: "facebook", username: "@tokio", color: "ffffff" },
  ],
  // {} for no limit
  { max }: { max?: number } = { max: 3 },
): OverlayConfigTable => ({
  id: "socials",
  name: "Social links",
  section: "general",
  type: "table",
  attributes: {
    max,
    columns: [
      {
        id: "platform",
        name: "Platform",
        type: "dropdown",
        attributes: {
          multiple: false,
          searchable: false,
          options: [
            { value: "facebook", label: "Facebook" },
            { value: "instagram", label: "Instagram" },
          ],
          default: "instagram",
        },
      },
      {
        id: "username",
        name: "Username",
        type: "input",
        attributes: { mode: "text", placeholder: "@username", default: "" },
      },
      {
        id: "color",
        name: "Icon color",
        type: "color",
        attributes: { default: "ff0000" },
      },
    ],
    value,
    default: [{ platform: "facebook", username: "", color: "ffffff" }],
  },
});

/** An Overlay Studio overlay, Portrait and empty unless patched. */
export const studioOverlay = (
  name: string,
  patch: Partial<StudioOverlay> = {},
): StudioOverlay => ({
  id: crypto.randomUUID(),
  name,
  size: "portrait",
  both_views: false,
  sound_view: "both",
  rulers: false,
  other_guides: { x: [], y: [], locked: false },
  guides: { x: [], y: [], locked: false },
  counters: [],
  items: [],
  ...patch,
});

/** A failed reply, as main sends them. */
export const failure = (message = "Something went wrong.") => ({
  success: false,
  error: { code: FEEDBACK_CODES.UNKNOWN, message },
});

/**
 * The GET_PROFILE reply with the default profile, changed by `recipe`. The
 * defaults are cloned, so tests never change the shared ones. Its `file` is
 * the name's, "default.json" for Default, unless one is given: a rename keeps
 * the file.
 */
export function profileReply(
  recipe?: (profile: Profile) => void,
  file?: string,
) {
  const profile = structuredClone(defaultProfile);
  recipe?.(profile);
  return {
    success: true,
    profile,
    file: file ?? `${profile.name.toLowerCase()}.json`,
  };
}

/** The GET_SETTINGS reply with the default store, changed by `recipe`. */
export function settingsReply(recipe?: (store: StoreSchema) => void) {
  const data = structuredClone(defaultStoreData);
  recipe?.(data);
  return { success: true, data };
}

/**
 * A TIMER reply or push with the default timer, idle at its starting time,
 * changed by `recipe`.
 */
export function timerReply(recipe?: (data: TimerData) => void) {
  const settings = structuredClone(defaultProfile.timer.settings);
  const data: TimerData = {
    settings,
    state: { status: "idle", remaining: settings.start * 60_000 },
    added: 0,
  };
  recipe?.(data);
  return { success: true, data };
}

/**
 * A GAMES reply or push: Minecraft and Roblox off unless `patch` says
 * otherwise. A switch follows its status (on unless off) unless given.
 */
export function gamesReply(
  patch: {
    minecraft?: Partial<GamesData["status"]["minecraft"]>;
    roblox?: Partial<GamesData["status"]["roblox"]>;
    playrooms?: Partial<GamesData["status"]["playrooms"]>;
    ballpicker?: Partial<GamesData["status"]["ballpicker"]>;
    peak?: Partial<GamesData["status"]["peak"]>;
    onemillioncoins?: Partial<GamesData["status"]["onemillioncoins"]>;
    shredabillion?: Partial<GamesData["status"]["shredabillion"]>;
    quadrillioncarrots?: Partial<GamesData["status"]["quadrillioncarrots"]>;
    drinktheocean?: Partial<GamesData["status"]["drinktheocean"]>;
    howtofish?: Partial<GamesData["status"]["howtofish"]>;
    settings?: Partial<GamesData["settings"]>;
  } = {},
) {
  const minecraft = { state: "off" as const, ...patch.minecraft };
  const roblox = { state: "off" as const, games: {}, ...patch.roblox };
  const playrooms = { state: "off" as const, ...patch.playrooms };
  const ballpicker = { state: "off" as const, ...patch.ballpicker };
  const peak = { state: "off" as const, ...patch.peak };
  const onemillioncoins = { state: "off" as const, ...patch.onemillioncoins };
  const shredabillion = { state: "off" as const, ...patch.shredabillion };
  const quadrillioncarrots = {
    state: "off" as const,
    ...patch.quadrillioncarrots,
  };
  const drinktheocean = { state: "off" as const, ...patch.drinktheocean };
  const howtofish = { state: "off" as const, ...patch.howtofish };
  const data: GamesData = {
    settings: {
      minecraft: { enabled: minecraft.state !== "off" },
      roblox: { enabled: roblox.state !== "off" },
      playrooms: { enabled: playrooms.state !== "off" },
      ballpicker: { enabled: ballpicker.state !== "off" },
      peak: { enabled: peak.state !== "off" },
      onemillioncoins: { enabled: onemillioncoins.state !== "off" },
      shredabillion: { enabled: shredabillion.state !== "off" },
      quadrillioncarrots: { enabled: quadrillioncarrots.state !== "off" },
      drinktheocean: { enabled: drinktheocean.state !== "off" },
      howtofish: { enabled: howtofish.state !== "off" },
      ...patch.settings,
    },
    status: {
      minecraft,
      roblox,
      playrooms,
      ballpicker,
      peak,
      onemillioncoins,
      shredabillion,
      quadrillioncarrots,
      drinktheocean,
      howtofish,
    },
  };
  return { success: true, data };
}
