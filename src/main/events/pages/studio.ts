import type { MessageKey } from "@/common/i18n";
import type { StudioOverlay } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  AppError,
  CAMERA_FAILURES,
  CameraColors,
  CameraConfig,
  FEEDBACK_CODES,
  Platform,
} from "@/common/types";
import {
  installedId,
  otherView,
  SERVER_PORT,
  studioGroups,
  studioSocketId,
  testable,
  testedItems,
} from "@/common/util";
import { createStack } from "@/helper/events";
import { AppFailure, REPEAT_NOTICE_MS, saveFailure } from "@/helper/feedback";
import { t } from "@/helper/i18n";
import {
  liveNumbers,
  sendStudioMessage,
  sendStudioOverlay,
} from "@/helper/studio";
import { checkWebPage } from "@/helper/webPage";
import Logger from "@/logger";
import { AppHandlerVariables, ReplyEvent } from "@/types";

const events = createStack("overlays");

// How often a Test says that no source shows its overlay: one is tested many
// times before it goes on stream
const UNSEEN_NOTICE_MS = 30 * 60 * 1000;

// The largest camera chunk main takes: a 1080p keyframe is far smaller
const MAX_CAMERA_FRAME = 4 * 1024 * 1024;
const MAX_CAMERA_SIDE = 8192;

const isCameraSide = (side: unknown) =>
  typeof side === "number" &&
  Number.isInteger(side) &&
  side >= 1 &&
  side <= MAX_CAMERA_SIDE;

// A color space's name as WebCodecs gives one, or none
const isColorName = (name: unknown) =>
  name === null || (typeof name === "string" && /^[a-z0-9-]{1,32}$/.test(name));

const isCameraColors = (colors: unknown): colors is CameraColors => {
  if (colors === null) return true;
  if (typeof colors !== "object") return false;
  const {
    primaries,
    transfer,
    matrix,
    fullRange,
  }: Partial<Record<keyof CameraColors, unknown>> = colors;
  return (
    isColorName(primaries) &&
    isColorName(transfer) &&
    isColorName(matrix) &&
    (fullRange === null || typeof fullRange === "boolean")
  );
};

// H.264 only, as pages play it in MP4: a codec string like avc1.42001f,
// which goes into the stream's Content-Type, an
// AVCDecoderConfigurationRecord, 7 bytes before its parameter sets, and its
// colors
const isCameraConfig = (config: unknown): config is CameraConfig => {
  if (typeof config !== "object" || config === null) return false;
  const {
    codec,
    width,
    height,
    description,
    colors,
  }: Partial<Record<keyof CameraConfig, unknown>> = config;
  return (
    typeof codec === "string" &&
    /^avc1\.[A-Za-z0-9._-]{1,59}$/.test(codec) &&
    isCameraSide(width) &&
    isCameraSide(height) &&
    description instanceof Uint8Array &&
    description.byteLength >= 7 &&
    description.byteLength <= 1024 &&
    isCameraColors(colors)
  );
};

// Every request is answered with the overlays main holds, failures included
export const replyStudio = (
  e: ReplyEvent,
  { storeManagerService }: AppHandlerVariables,
) =>
  e.reply(APP_EVENTS_RESPONSE.STUDIO, {
    success: true,
    data: [...storeManagerService.getStudio()],
  });

const options = (message: MessageKey) => ({
  failure: { code: FEEDBACK_CODES.STUDIO_FAILED, message },
  onError: (
    e: ReplyEvent,
    error: AppError,
    _: unknown,
    { storeManagerService }: AppHandlerVariables,
  ) =>
    e.reply(APP_EVENTS_RESPONSE.STUDIO, {
      success: false,
      data: [...storeManagerService.getStudio()],
      error,
    }),
});

// The editor saved or tested, or the list deleted or duplicated, an overlay
// that was deleted meanwhile
const missing = () =>
  new AppFailure(FEEDBACK_CODES.STUDIO_FAILED, t("main.studio.missing"), {
    level: "warning",
  });

events.push(
  APP_EVENTS.GET_STUDIO,
  async (handler, e) => replyStudio(e, handler),
  { ...options("main.failure.getStudio"), notify: false },
);

events.push(
  APP_EVENTS.ADD_STUDIO_OVERLAY,
  async (handler, e, { id, name, copy }) => {
    const { storeManagerService, notifier } = handler;
    let source;
    if (copy !== undefined) {
      source = storeManagerService.getStudio().find((o) => o.id === copy);
      if (!source) throw missing();
    }
    const saved = await storeManagerService.addStudioOverlay(id, name, source);
    if (saved === null) throw new Error(`Studio overlay ${id} is taken.`);
    // The page ignores the failure reply, so it keeps the list sent here.
    replyStudio(e, handler);
    if (!saved) throw saveFailure();
    if (source) {
      notifier.success(
        "overlays",
        FEEDBACK_CODES.STUDIO_OVERLAY_DUPLICATED,
        t("main.studio.duplicated", { name: name.trim() }),
      );
      return;
    }
    notifier.success(
      "overlays",
      FEEDBACK_CODES.STUDIO_OVERLAY_ADDED,
      t("main.studio.added", { name: name.trim() }),
    );
  },
  options("main.failure.addStudioOverlay"),
);

// The editor's autosave, so no notice
events.push(
  APP_EVENTS.SAVE_STUDIO_OVERLAY,
  async (handler, e, { overlay }) => {
    const { storeManagerService, studioService } = handler;
    const held = () =>
      storeManagerService.getStudio().find((o) => o.id === overlay.id);
    const before = held();
    const saved = await storeManagerService.saveStudioOverlay(overlay);
    // As it was checked and saved, not as it came
    const after = held();
    if (saved === null) throw missing();
    if (before && after) studioService.renameCounters(before, after);
    replyStudio(e, handler);
    // Main holds the change even when the file wasn't written
    await sendStudioOverlay(handler, overlay.id);
    if (!saved) throw saveFailure();
  },
  options("main.failure.saveStudioOverlay"),
);

events.push(
  APP_EVENTS.REMOVE_STUDIO_OVERLAY,
  async (handler, e, { id }) => {
    const { storeManagerService, studioService, notifier } = handler;
    const saved = await storeManagerService.removeStudioOverlay(id);
    if (saved === null) throw missing();
    replyStudio(e, handler);
    sendStudioMessage(handler, id, { view: null, other: null });
    studioService.forget(id);
    if (!saved) throw saveFailure();
    notifier.success(
      "overlays",
      FEEDBACK_CODES.STUDIO_OVERLAY_REMOVED,
      t("main.studio.removed"),
    );
  },
  options("main.failure.removeStudioOverlay"),
);

/**
 * Plays the installed overlays a Test finds in either view, each with the
 * next moment of its test LIVE: the reply is for the editor's previews. They
 * keep what they get for hours, so on stream only an item's own Test plays
 * them: testing a text would leave fake gifts in a jar (the user's call).
 */
const testInstalled = (
  e: ReplyEvent,
  { overlayService, serverService }: AppHandlerVariables,
  overlay: StudioOverlay,
  platforms: readonly Platform[],
  item?: string,
) => {
  const views = overlay.both_views ? [overlay, otherView(overlay)] : [overlay];
  const shown = new Set(
    views.flatMap((view) => {
      const groups = studioGroups(view);
      return testedItems(view, item)
        .filter((tested) => testable(tested, groups.get(tested.id)))
        .map(installedId);
    }),
  );
  for (const { id } of overlayService.getOverlays()) {
    if (!shown.has(id)) continue;
    const payloads = overlayService.getTestPayloads(id, platforms);
    e.reply(APP_EVENTS_RESPONSE.TEST_OVERLAY, { id, payloads });
    if (item === undefined) continue;
    for (const payload of payloads) serverService.sendToClient(id, payload);
  }
};

// Plays every element that reacts on stream, or only the item's, with samples
// it doesn't keep. No page connected isn't a failure: the editor plays it on
// its own stage, and the notice says that it's the only one.
events.push(
  APP_EVENTS.TEST_STUDIO_OVERLAY,
  async (handler, e, { id, item, spoken }) => {
    const { storeManagerService, studioService, serverService, notifier } =
      handler;
    const overlay = storeManagerService.getStudio().find((o) => o.id === id);
    if (!overlay) throw missing();
    const profile = await storeManagerService.getProfileData();
    const platforms = profile?.platforms ?? ["tiktok"];
    // The last change may still be on its way to the file, which its own
    // push waits for: the page must have it before it plays
    await sendStudioOverlay(handler, id);
    // Its reacts go out through onReact, each after its delay
    studioService.test(
      overlay,
      () => liveNumbers(handler),
      platforms,
      item,
      spoken,
    );
    testInstalled(e, handler, overlay, platforms, item);
    replyStudio(e, handler);
    // The page says when the server is off
    if (
      storeManagerService.getSettings().server.enabled &&
      !serverService.hasClient(studioSocketId(id))
    ) {
      notifier.warn(
        "overlays",
        FEEDBACK_CODES.STUDIO_UNSEEN,
        serverService.running
          ? t("main.studio.unseen")
          : t("main.init.serverStartFailed", { port: String(SERVER_PORT) }),
        { key: `studio:${id}:unseen`, windowMs: UNSEEN_NOTICE_MS },
      );
    }
  },
  { ...options("main.failure.testOverlay"), notify: false },
);

// A check the editor shows only when a site refuses, so no notice
events.push(
  APP_EVENTS.CHECK_WEB_PAGE,
  async (_handler, e, { url }) =>
    e.reply(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE, {
      url,
      embeddable: await checkWebPage(url),
    }),
  { notify: false },
);

// The main window asks what to capture when it loads
events.push(
  APP_EVENTS.GET_CAMERAS,
  async ({ serverService }, e) =>
    e.reply(APP_EVENTS_RESPONSE.CAMERAS, {
      captures: serverService.cameraCaptures(),
    }),
  { notify: false },
);

// A chunk comes many times a second, from a page: anything that isn't an
// encoded chunk of a sane size is dropped
events.push(
  APP_EVENTS.CAMERA_FRAME,
  async ({ serverService }, _e, data) => {
    const { id, key, timestamp, frame, config }: Partial<typeof data> =
      data ?? {};
    if (typeof id !== "string" || typeof key !== "boolean") return;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return;
    if (!(frame instanceof Uint8Array)) return;
    if (frame.byteLength < 1 || frame.byteLength > MAX_CAMERA_FRAME) return;
    if (config !== undefined && !isCameraConfig(config)) return;
    serverService.cameraFrame({ id, key, timestamp, frame, config });
  },
  { notify: false },
);

// The window tries again every few seconds while the camera is wanted, so
// the notice and its log go out at most once in REPEAT_NOTICE_MS
events.push(
  APP_EVENTS.CAMERA_FAILED,
  async ({ serverService, notifier, pathManagerService }, _e, data) => {
    const { id, reason }: Partial<typeof data> = data ?? {};
    if (!reason || !CAMERA_FAILURES.includes(reason)) return;
    const capture = serverService.cameraCaptures().find((c) => c.id === id);
    if (!capture) return;
    const name = capture.label || t("main.camera.default");
    const sent = notifier.warn(
      "overlays",
      FEEDBACK_CODES.CAMERA_FAILED,
      t(`main.camera.${reason}`, { name }),
      {
        key: `camera:${capture.device}\n${capture.label}`,
        windowMs: REPEAT_NOTICE_MS,
      },
    );
    if (!sent) return;
    // Logs stay English, and a camera's name can be its owner's
    const camera = capture.label ? "a camera" : "the default camera";
    Logger.warn(
      `<Studio> Unable to capture ${camera} (${reason})`,
      pathManagerService.files.logs.overlays,
    );
  },
  { notify: false },
);

export default events;
