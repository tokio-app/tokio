import { StudioElementOf, StudioOverlay, StudioSource } from "@/common/schemas";
import {
  CustomGift,
  Gifter,
  STUDIO_CLEAR_MESSAGE,
  STUDIO_MESSAGE,
  STUDIO_REACT_MESSAGE,
  STUDIO_TURN_MESSAGE,
  StudioMessage,
  StudioNumbers,
  StudioReact,
  StudioTurnAnswer,
  StudioListEntry,
  StudioView,
} from "@/common/types";
import {
  alertMediaPath,
  ALERTS_PATH,
  alertSoundPath,
  formatError,
  gameOverlayPath,
  goalValue,
  listInUsd,
  listRow,
  pickedAlert,
  sampleCounts,
  sampleDeps,
  Samples,
  studioCameraPath,
  studioElements,
  studioSocketId,
  sentPicture,
  studioView,
  StudioViewDeps,
  otherView,
  POLLS_PATH,
  TIMER_PATH,
  usesNumbers,
} from "@/common/util";
import { language } from "@/helper/i18n";
import Logger from "@/logger";
import { studioText } from "@/services/studio";
import { AppHandlerVariables } from "@/types";
import { z } from "zod";

type Services = Pick<
  AppHandlerVariables,
  | "storeManagerService"
  | "overlayService"
  | "serverService"
  | "liveService"
  | "studioService"
  | "historyService"
  | "pathManagerService"
>;

type History = Services["historyService"];
// One push's tops, each ranked on the first list that needs it
type Tops = {
  gifters: () => ReturnType<History["topByPlatform"]>;
  giftsubs: () => ReturnType<History["topSubGifters"]>;
};

const topsOf = (history: History): Tops => {
  let gifters: ReturnType<History["topByPlatform"]> | undefined;
  let giftsubs: ReturnType<History["topSubGifters"]> | undefined;
  return {
    gifters: () => (gifters ??= history.topByPlatform()),
    giftsubs: () => (giftsubs ??= history.topSubGifters()),
  };
};

// A top list's rows: who sent the most of the platform's money, with an
// amount, or who gifted the most subs, apart (the user's call)
const topOf = (
  tops: Tops,
  { source, platform }: Pick<StudioElementOf<"list">, "source" | "platform">,
): StudioListEntry[] =>
  source === "giftsubs"
    ? (tops.giftsubs()[platform] ?? []).map((g) => topRow(g, g.giftSubs))
    : (tops.gifters()[platform] ?? [])
        .filter((g) => g.coins > 0)
        .map((g) => topRow(g, g.coins));

const topRow = (gifter: Gifter, value: number): StudioListEntry => ({
  picture: gifter.picture,
  name: gifter.username || gifter.handle,
  text: "",
  icon: "",
  value,
});

/**
 * The live numbers studio texts show: the LIVE's likes and viewers, the
 * session's totals and how long it has run, 0 while not LIVE so they reset
 * with the others.
 */
export function liveNumbers(
  {
    storeManagerService,
    liveService,
  }: Pick<Services, "storeManagerService" | "liveService">,
  now = Date.now(),
): StudioNumbers {
  const { likes, viewers } = storeManagerService.getLiveStats();
  const { startedAt, totals, usd } = liveService.getNumbers();
  const live = startedAt !== null;
  return {
    likes,
    viewers,
    followers: live ? totals.followers : 0,
    shares: live ? totals.shares : 0,
    coins: live ? totals.coins : 0,
    kicks: live ? totals.kicks : 0,
    bits: live ? totals.bits : 0,
    superchats: live ? usd : 0,
    gifts: live ? totals.gifts : 0,
    giftsubs: live ? totals.giftSubs : 0,
    uptime: live ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0,
  };
}

// Where the overlay server serves an embed, an alert's box at the active
// profile's pick
const embedPath = (
  source: StudioSource,
  store: Services["storeManagerService"],
) => {
  if (source.type === "installed") return `/${encodeURIComponent(source.id)}/`;
  if (source.type === "alert") {
    const id = pickedAlert(source, store.getActiveProfileFile());
    return `/${ALERTS_PATH}/${encodeURIComponent(id)}/`;
  }
  if (source.type === "timer") return `/${TIMER_PATH}/`;
  if (source.type === "polls") return `/${POLLS_PATH}/`;
  if (source.type === "url") return source.url;
  // One column's page, or every column's
  const path = `/${gameOverlayPath(source.game)}/`;
  return source.column === null ? path : `${path}${source.column}/`;
};

function viewOf(
  overlay: StudioOverlay,
  services: Services,
  gifts: CustomGift[],
  served: Set<string>,
  numbers: StudioNumbers,
  tops: Tops,
): StudioMessage {
  const { studioService: studio } = services;
  // By the overlay's and the elements' ids, which both views share
  const deps: StudioViewDeps = {
    gifts,
    served: (id) => served.has(id),
    mediaURL: alertMediaPath,
    soundURL: alertSoundPath,
    embedPath: (source) => embedPath(source, services.storeManagerService),
    camera: (element) =>
      studioCameraPath(
        services.serverService.cameraKey,
        element.camera,
        element.quality,
      ),
    text: (element) =>
      studioText(
        element,
        numbers,
        studio.counts(overlay),
        studio.kept(overlay.id, element)?.values ?? null,
      ),
    viewer: (element) => {
      const kept = studio.kept(overlay.id, element);
      return { src: kept?.picture ?? "", name: kept?.name ?? "" };
    },
    sent: (element) =>
      sentPicture(element, studio.kept(overlay.id, element)?.values ?? null),
    fill: (element) =>
      goalValue(element.number, numbers, studio.counts(overlay)) / element.goal,
    // This LIVE's top gifters on the list's platform, by its money alone or
    // by gifted subs, else the newest first
    rows: (list) =>
      (list.source === "gifters" || list.source === "giftsubs"
        ? topOf(tops, list)
        : studio.list(list.source)
      ).map((entry) => listRow(entry, language(), listInUsd(list))),
    // The page doesn't show it; the editor names embeds itself
    label: () => "",
  };
  return {
    view: studioView(overlay, deps),
    other: overlay.both_views ? studioView(otherView(overlay), deps) : null,
  };
}

/** Tells a studio overlay's page what to draw, null once it's removed. */
export const sendStudioMessage = (
  { serverService }: Pick<Services, "serverService">,
  id: string,
  message: StudioMessage,
) =>
  serverService.sendToClient(studioSocketId(id), {
    type: STUDIO_MESSAGE,
    data: message,
  });

/** Plays an element's reaction on its overlay's page. */
export const sendStudioReact = (
  { serverService }: Pick<Services, "serverService">,
  id: string,
  react: StudioReact,
) =>
  serverService.sendToClient(studioSocketId(id), {
    type: STUDIO_REACT_MESSAGE,
    data: react,
  });

const AnswerSchema = z.object({
  type: z.literal(STUDIO_TURN_MESSAGE),
  data: z.object({
    element: z.string(),
    turn: z.string(),
    taken: z.boolean(),
  }),
});

/** What a page says of a pop-up's turn, null for anything else it sends. */
export const studioAnswer = (text: string): StudioTurnAnswer | null => {
  try {
    return AnswerSchema.safeParse(JSON.parse(text)).data?.data ?? null;
  } catch {
    return null;
  }
};

/** Has every overlay's page drop what waits its turn: the LIVE ended. */
export const clearStudio = ({
  serverService,
  storeManagerService,
}: Pick<Services, "serverService" | "storeManagerService">) => {
  for (const { id } of storeManagerService.getStudio()) {
    serverService.sendToClient(studioSocketId(id), {
      type: STUDIO_CLEAR_MESSAGE,
      data: undefined,
    });
  }
};

// Whether it shows something the LIVE changes, sent again as it does: a
// text with a live number or one of its counters, a goal bar or a list
export const showsNumbers = (overlay: StudioOverlay) =>
  studioElements(overlay).some(
    (e) =>
      e.kind === "bar" ||
      e.kind === "list" ||
      (e.kind === "text" &&
        (usesNumbers(e.text) ||
          overlay.counters.some((c) => e.text.includes(`{${c.name}}`)))),
  );

// Whether one of its texts shows {uptime}, sent again every second while LIVE
export const showsUptime = (overlay: StudioOverlay) =>
  studioElements(overlay).some(
    (e) => e.kind === "text" && e.text.includes("{uptime}"),
  );

// The gifts a view draws, and the ids of the overlays Tokio serves
const giftsAndServed = async (
  overlayService: Pick<
    Services["overlayService"],
    "getGifts" | "getCustomGifts" | "getOverlays"
  >,
) => ({
  // TikTok's first, so its entry wins for a gift on both lists
  gifts: [
    ...(await overlayService.getGifts()),
    ...(await overlayService.getCustomGifts()),
  ],
  served: new Set(overlayService.getOverlays().map((o) => o.id)),
});

/**
 * Sends the studio overlays' pages what to draw: every overlay, or those
 * `only` keeps. One with no page connected is left out, before its view is
 * made: a page gets it as it connects (init.ts). Best effort: a failure is
 * logged, never thrown, so it can't fail the change that called it.
 */
export async function sendStudioOverlays(
  services: Services,
  only: (overlay: StudioOverlay) => boolean = () => true,
) {
  try {
    const overlays = services.storeManagerService
      .getStudio()
      .filter(
        (o) =>
          only(o) && services.serverService.hasClient(studioSocketId(o.id)),
      );
    if (overlays.length === 0) return;

    const { gifts, served } = await giftsAndServed(services.overlayService);
    // After the awaits, so a push can't show a LIVE that ended meanwhile
    const numbers = liveNumbers(services);
    const tops = topsOf(services.historyService);
    for (const overlay of overlays) {
      sendStudioMessage(
        services,
        overlay.id,
        viewOf(overlay, services, gifts, served, numbers, tops),
      );
    }
  } catch (error) {
    Logger.error(
      `<Studio> Unable to update the studio overlays -- ${formatError(error)}`,
      services.pathManagerService.files.logs.overlays,
      error,
    );
  }
}

/**
 * Sends one studio overlay's page what to draw, { view: null } when there's
 * no such overlay. Never throws, like sendStudioOverlays.
 */
export async function sendStudioOverlay(services: Services, id: string) {
  try {
    if (!services.storeManagerService.getStudio().some((o) => o.id === id)) {
      sendStudioMessage(services, id, { view: null, other: null });
      return;
    }
  } catch (error) {
    Logger.error(
      `<Studio> Unable to update studio overlay ${id} -- ${formatError(error)}`,
      services.pathManagerService.files.logs.overlays,
      error,
    );
    return;
  }
  await sendStudioOverlays(services, (o) => o.id === id);
}

/**
 * An overlay's view with the samples Test plays instead of the LIVE's
 * values, for MCP's preview. No camera turns on for it.
 */
export async function studioSampleView(
  {
    overlayService,
    storeManagerService,
  }: Pick<Services, "overlayService" | "storeManagerService">,
  overlay: StudioOverlay,
): Promise<StudioView> {
  const profile = await storeManagerService.getProfileData();
  const { gifts, served } = await giftsAndServed(overlayService);
  return studioView(overlay, {
    gifts,
    served: (id) => served.has(id),
    mediaURL: alertMediaPath,
    soundURL: alertSoundPath,
    embedPath: (source) => embedPath(source, storeManagerService),
    camera: () => null,
    label: () => "",
    ...sampleDeps(
      new Samples(profile?.platforms ?? ["tiktok"]),
      language(),
      sampleCounts(overlay),
    ),
  });
}
