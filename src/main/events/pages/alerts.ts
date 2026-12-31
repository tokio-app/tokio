import { listOf, type MessageKey } from "@/common/i18n";
import { AlertSound, AlertTts, MediaFile } from "@/common/schemas";
import {
  AlertTrigger,
  AppError,
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  Platform,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  alertName,
  AUDIO_EXTENSIONS,
  generateTriggerSample,
  MEDIA_EXTENSIONS,
  triggersOf,
} from "@/common/util";
import { showOpenDialog } from "@/helper/dialog";
import { createStack, replyFailure } from "@/helper/events";
import {
  AppFailure,
  LoggedError,
  REPEAT_NOTICE_MS,
  saveFailure,
} from "@/helper/feedback";
import { language, t } from "@/helper/i18n";
import { addToLibrary, upload } from "@/helper/library";
import { sendStudioOverlays } from "@/helper/studio";
import type { MediaRefusal } from "@/services/alerts";
import type { ServiceResult } from "@/services/shared";
import { AppHandlerVariables, ReplyEvent } from "@/types";

const events = createStack("alerts");

// A LIVE with more alerts than time stays behind: said now and then
const LATE_NOTICE_MS = 10 * 60 * 1000;

// Says files were added to the media library, or which of them a streaming
// app may not show
export const noticeAdded = async (
  { alertsService, notifier }: AppHandlerVariables,
  files: MediaFile[],
  code: FEEDBACK_CODES,
  message: string,
) => {
  const hevc = files.length > 0 ? await alertsService.hevcOf(files) : [];
  if (hevc.length === 0) {
    notifier.success("alerts", code, message);
    return;
  }
  notifier.warn(
    "alerts",
    FEEDBACK_CODES.MEDIA_HEVC,
    t("main.alerts.mediaHevc", {
      names: listOf(
        language(),
        hevc.map((file) => file.name),
      ),
    }),
  );
};

events.push(
  APP_EVENTS.UPDATE_ALERTS_SETTINGS,
  async (
    { storeManagerService: store, alertsService, win },
    e,
    { settings, file },
  ) => {
    const active = file === undefined || file === store.getActiveProfileFile();
    const [profile, res] = await Promise.all([
      active ? store.getProfileData() : null,
      store.updateProfileData({ alerts: settings }, file),
    ]);
    if (!res) throw new LoggedError("The alerts settings were not saved.");
    // One turned off or deleted drops what it has waiting in its own queue. A
    // shared queue, its group's or everyone's, goes on.
    const { simultaneous = false, items = [] } = profile?.alerts ?? {};
    for (const { id, enabled, group } of simultaneous ? items : []) {
      if (!enabled || group) continue;
      if (settings.items.some((a) => a.id === id && a.enabled)) continue;
      alertsService.drop(id);
      if (!win.isDestroyed()) {
        win.webContents.send(APP_EVENTS_RESPONSE.ALERT_CLEAR, { id });
      }
    }
    e.reply(APP_EVENTS_RESPONSE.UPDATE_ALERTS_SETTINGS, { success: true });
  },
  {
    source: "system",
    failure: {
      code: FEEDBACK_CODES.PROFILE_SAVE_FAILED,
      message: "main.failure.updateAlertsSettings",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.UPDATE_ALERTS_SETTINGS),
  },
);

// The sound picker shows these failures itself.
events.push(
  APP_EVENTS.SEARCH_SOUNDS,
  async ({ alertsService }, e, { query, page }) => {
    const res = query?.trim()
      ? await alertsService.search(query.trim(), page)
      : await alertsService.getTrending(page);
    if (!res.success) throw new LoggedError(res.error);

    e.reply(APP_EVENTS_RESPONSE.SEARCH_SOUNDS, {
      success: true,
      query: query ?? "",
      page,
      data: res.data?.sounds ?? [],
      hasNextPage: res.data?.hasNextPage ?? false,
    });
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.SOUND_SEARCH_FAILED,
      message: "main.failure.searchSounds",
    },
    onError: (e, error, { query, page }) =>
      e.reply(APP_EVENTS_RESPONSE.SEARCH_SOUNDS, {
        success: false,
        query: query ?? "",
        page,
        data: [],
        hasNextPage: false,
        error,
      }),
  },
);

// Downloaded and uploaded sounds also go to the sound library.
const addPickedSound = async (
  { storeManagerService, notifier }: AppHandlerVariables,
  e: ReplyEvent,
  { id, request }: { id: string; request: number },
  res: ServiceResult<AlertSound>,
) => {
  if (!res.success || !res.data) throw new LoggedError(res.error);
  const saved = await storeManagerService.addSound(res.data);
  // Main holds it even when the store file wasn't written.
  e.reply(APP_EVENTS_RESPONSE.SET_ALERT_SOUND, {
    success: true,
    id,
    request,
    sound: res.data,
  });
  if (!saved) throw saveFailure();
  notifier.success(
    "alerts",
    FEEDBACK_CODES.SOUND_ADDED,
    t("main.alerts.soundAdded", { name: res.data.name }),
  );
};

const replySoundFailure = (
  e: ReplyEvent,
  error: AppError,
  { id, request }: { id: string; request: number },
) =>
  e.reply(APP_EVENTS_RESPONSE.SET_ALERT_SOUND, {
    success: false,
    id,
    request,
    error,
  });

events.push(
  APP_EVENTS.DOWNLOAD_SOUND,
  async (services, e, { id, request, url, name }) => {
    const res = await services.alertsService.downloadSound(url, name);
    await addPickedSound(services, e, { id, request }, res);
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.SOUND_DOWNLOAD_FAILED,
      message: "main.failure.downloadSound",
    },
    onError: replySoundFailure,
  },
);

events.push(
  APP_EVENTS.IMPORT_SOUND,
  async (services, e, data) => {
    const diagRes = await showOpenDialog(services.win, {
      title: t("main.dialog.selectSound"),
      properties: ["openFile"],
      filters: [{ name: t("main.dialog.audio"), extensions: AUDIO_EXTENSIONS }],
    });
    if (diagRes.canceled || !diagRes.filePaths[0]) return;

    const res = await services.alertsService.importSound(diagRes.filePaths[0]);
    await addPickedSound(services, e, data, res);
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.SOUND_IMPORT_FAILED,
      message: "main.failure.importSound",
    },
    onError: replySoundFailure,
  },
);

// The picker stays open after a pick, so its list gets the new file too.
events.push(
  APP_EVENTS.IMPORT_MEDIA,
  async (services, e, { id, request }) => {
    const { win, alertsService, storeManagerService } = services;
    const diagRes = await showOpenDialog(win, {
      title: t("main.dialog.selectMedia"),
      properties: ["openFile"],
      filters: [
        {
          name: t("main.dialog.imagesAndVideos"),
          extensions: MEDIA_EXTENSIONS,
        },
      ],
    });
    if (diagRes.canceled || !diagRes.filePaths[0]) return;

    const res = await alertsService.importMedia(diagRes.filePaths[0]);
    if (!res.success || !res.data) throw new LoggedError(res.error);
    const saved = await storeManagerService.addMedia(res.data);
    // Main holds it even when the store file wasn't written.
    e.reply(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
      success: true,
      id,
      request,
      media: res.data,
    });
    e.reply(APP_EVENTS_RESPONSE.GET_MEDIA, {
      success: true,
      data: storeManagerService.getMedia(),
    });
    if (!saved) throw saveFailure();
    await noticeAdded(
      services,
      [res.data],
      FEEDBACK_CODES.MEDIA_ADDED,
      t("main.alerts.mediaAdded", { name: res.data.name }),
    );
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MEDIA_IMPORT_FAILED,
      message: "main.failure.importMedia",
    },
    onError: (e, error, { id, request }) =>
      e.reply(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
        success: false,
        id,
        request,
        error,
      }),
  },
);

// The window's queue reached an alert with media: main shows it on time.
events.push(
  APP_EVENTS.SHOW_ALERT_MEDIA,
  ({ alertsService }, _, data) => {
    alertsService.showMedia(data);
  },
  { notify: false },
);

// A stopped Test's video would play on, on stream
events.push(
  APP_EVENTS.HIDE_ALERT_MEDIA,
  ({ alertsService }, _, { id }) => alertsService.hideMedia(id),
  { notify: false },
);

// The window's queue can't play an alert's sound, or runs far behind the LIVE
events.push(
  APP_EVENTS.ALERT_PROBLEM,
  async ({ notifier, storeManagerService }, _, data) => {
    const alerts = t("nav.alerts");
    const profile = await storeManagerService.getProfileData();
    const items = profile?.alerts.items ?? [];
    const index = items.findIndex((a) => a.id === data.id);
    const alert = items.find((a) => a.id === data.id);
    // None for a sound tried in the picker, before an alert has it
    const name = alert ? alertName(alert.name, index) : "";
    if (data.problem === "late") {
      if (!alert) return;
      const late = {
        seconds: Math.round(data.seconds),
        name,
        length: t("common.maxQueueLength"),
        alerts,
      };
      const option = t("alerts.header.simultaneous");
      // One viewer's streak queues it as many times as its gifts
      const everyGift = triggersOf(alert).some(
        (row) => row.type === TOKIO_EVENTS.GIFT && row.every_gift,
      );
      const apart = profile?.alerts.simultaneous;
      const { group } = alert;
      // The rest of its group waits for it
      const shared =
        apart &&
        group !== "" &&
        items.some((a) => a !== alert && a.enabled && a.group === group);
      // In its own queue it holds up nothing else, and each gift plays, as picked
      if (apart && !shared && everyGift) return;
      let message = t("main.alerts.late", { ...late, option });
      if (shared) message = t("main.alerts.lateGroup", { ...late, group });
      else if (apart) message = t("main.alerts.lateApart", late);
      else if (everyGift) {
        message = t("main.alerts.lateGifts", { ...late, option });
      }
      notifier.warn("alerts", FEEDBACK_CODES.ALERTS_LATE, message, {
        key: "alerts:late",
        windowMs: LATE_NOTICE_MS,
      });
      return;
    }
    notifier.warn(
      "alerts",
      FEEDBACK_CODES.ALERT_SOUND_BROKEN,
      name
        ? t("main.alerts.soundBroken", { name, alerts })
        : t("main.alerts.fileBroken"),
      { key: `alert:${data.id}:sound`, windowMs: REPEAT_NOTICE_MS },
    );
  },
  { notify: false },
);

// A TTS test speaks the message filled with sample values for its trigger,
// as the platform would send them.
const speakTest = async (
  { alertsService, storeManagerService }: AppHandlerVariables,
  tts: AlertTts,
  trigger: AlertTrigger,
  platform?: Platform,
) => {
  const profile = await storeManagerService.getProfileData();
  if (!profile) throw new Error("The active profile is missing.");
  const res = await alertsService.speak(
    tts,
    generateTriggerSample(trigger, platform),
    profile.tts,
  );
  if (res.skipped) {
    throw new AppFailure(
      FEEDBACK_CODES.ALERT_TTS_FAILED,
      t("main.alerts.ttsSkipped"),
      { level: "warning" },
    );
  }
  if (!res.success) {
    throw new AppFailure(
      FEEDBACK_CODES.ALERT_TTS_FAILED,
      t("main.alerts.ttsFailed"),
      { logged: true },
    );
  }
  return res;
};

events.push(
  APP_EVENTS.TEST_ALERT,
  async (services, e, data) => {
    const { alertsService, storeManagerService, studioService } = services;
    let res;
    if ("tts" in data) {
      res = await speakTest(services, data.tts, data.trigger, data.platform);
    } else if ("url" in data) res = await alertsService.fetchSound(data.url);
    else res = await alertsService.readSound(data.file);
    if (!res.success) throw new LoggedError(res.error);

    e.reply(APP_EVENTS_RESPONSE.TEST_ALERT, {
      success: true,
      id: data.id,
      request: data.request,
      data: res.data,
      volume: data.volume,
      filters:
        "tts" in data
          ? { speed: data.tts.speed, pitch: data.tts.pitch }
          : undefined,
    });
    // A Studio message plays on stream too, made once
    const { studio } = data;
    if (studio && "tts" in data && res.data) {
      const overlay = storeManagerService
        .getStudio()
        .find((o) => o.id === studio.overlay);
      const speech = Buffer.from(res.data).toString("base64");
      if (overlay) studioService.testSpeech(overlay, studio.element, speech);
    }
  },
  {
    failure: {
      code: FEEDBACK_CODES.SOUND_READ_FAILED,
      message: "main.failure.testAlert",
    },
    onError: (e, error, { id, request, volume }) =>
      e.reply(APP_EVENTS_RESPONSE.TEST_ALERT, {
        success: false,
        id,
        request,
        volume,
        error,
      }),
  },
);

events.push(
  APP_EVENTS.GET_SOUND_DATA,
  async ({ alertsService }, e, { file }) => {
    const res = await alertsService.readSound(file);
    if (!res.success) throw new LoggedError(res.error);
    e.reply(APP_EVENTS_RESPONSE.SOUND_DATA, {
      success: true,
      file,
      data: res.data,
    });
  },
  {
    // The editor says it couldn't read the sound
    notify: false,
    failure: {
      code: FEEDBACK_CODES.SOUND_READ_FAILED,
      message: "main.failure.getSoundData",
    },
    onError: (e, error, { file }) =>
      e.reply(APP_EVENTS_RESPONSE.SOUND_DATA, { success: false, file, error }),
  },
);

// The ones that follow are pushed with CUSTOM_GIFTS.
events.push(
  APP_EVENTS.GET_CUSTOM_GIFTS,
  async ({ overlayService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.CUSTOM_GIFTS, {
      data: await overlayService.getCustomGifts(),
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.GIFTS_FETCH_FAILED,
      message: "main.failure.getCustomGifts",
    },
    onError: (e) => e.reply(APP_EVENTS_RESPONSE.CUSTOM_GIFTS, { data: [] }),
  },
);

events.push(
  APP_EVENTS.GET_SOUNDS,
  ({ storeManagerService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.GET_SOUNDS, {
      success: true,
      data: storeManagerService.getSounds(),
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.SOUNDS_LOAD_FAILED,
      message: "main.failure.getSounds",
    },
    onError: (e, error) =>
      e.reply(APP_EVENTS_RESPONSE.GET_SOUNDS, {
        success: false,
        data: [],
        error,
      }),
  },
);

type Store = AppHandlerVariables["storeManagerService"];

// What the sound and the media library's handlers differ in
interface Library {
  field: "sound" | "media";
  // Replies the library as main holds it
  reply: (e: ReplyEvent, store: Store, error?: AppError) => void;
  list: (store: Store) => MediaFile[];
  add: (store: Store, files: MediaFile[]) => Promise<boolean>;
  remove: (store: Store, file: string) => Promise<boolean>;
  importFile: (
    services: AppHandlerVariables,
    path: string,
  ) => Promise<ServiceResult<MediaFile>>;
  deleteFile: (
    services: AppHandlerVariables,
    file: string,
  ) => Promise<ServiceResult<void>>;
  dialog: { title: MessageKey; filter: MessageKey; extensions: string[] };
  codes: {
    uploaded: FEEDBACK_CODES;
    uploadFailed: FEEDBACK_CODES;
    removed: FEEDBACK_CODES;
    removeFailed: FEEDBACK_CODES;
  };
  text: {
    uploaded: MessageKey;
    uploadFailed: MessageKey;
    removed: MessageKey;
    fileNotDeleted: MessageKey;
    failedUpload: MessageKey;
    failedRemove: MessageKey;
  };
}

const SOUNDS: Library = {
  field: "sound",
  reply: (e, store, error) =>
    e.reply(APP_EVENTS_RESPONSE.GET_SOUNDS, {
      success: !error,
      data: store.getSounds(),
      error,
    }),
  list: (store) => store.getSounds(),
  add: (store, files) => store.addSounds(files),
  remove: (store, file) => store.removeSound(file),
  importFile: ({ alertsService }, path) => alertsService.importSound(path),
  deleteFile: ({ alertsService }, file) => alertsService.deleteSound(file),
  dialog: {
    title: "main.dialog.uploadSounds",
    filter: "main.dialog.audio",
    extensions: AUDIO_EXTENSIONS,
  },
  codes: {
    uploaded: FEEDBACK_CODES.SOUNDS_UPLOADED,
    uploadFailed: FEEDBACK_CODES.SOUND_IMPORT_FAILED,
    removed: FEEDBACK_CODES.SOUND_REMOVED,
    removeFailed: FEEDBACK_CODES.SOUND_REMOVE_FAILED,
  },
  text: {
    uploaded: "main.alerts.soundsUploaded",
    uploadFailed: "main.alerts.soundsUploadFailed",
    removed: "main.alerts.soundRemoved",
    fileNotDeleted: "main.alerts.soundFileNotDeleted",
    failedUpload: "main.failure.uploadSounds",
    failedRemove: "main.failure.removeSound",
  },
};

const MEDIA: Library = {
  field: "media",
  reply: (e, store, error) =>
    e.reply(APP_EVENTS_RESPONSE.GET_MEDIA, {
      success: !error,
      data: store.getMedia(),
      error,
    }),
  list: (store) => store.getMedia(),
  add: (store, files) => store.addMediaFiles(files),
  remove: (store, file) => store.removeMedia(file),
  importFile: ({ alertsService }, path) => alertsService.importMedia(path),
  deleteFile: ({ alertsService }, file) => alertsService.deleteMedia(file),
  dialog: {
    title: "main.dialog.uploadMedia",
    filter: "main.dialog.imagesAndVideos",
    extensions: MEDIA_EXTENSIONS,
  },
  codes: {
    uploaded: FEEDBACK_CODES.MEDIA_UPLOADED,
    uploadFailed: FEEDBACK_CODES.MEDIA_IMPORT_FAILED,
    removed: FEEDBACK_CODES.MEDIA_REMOVED,
    removeFailed: FEEDBACK_CODES.MEDIA_REMOVE_FAILED,
  },
  text: {
    uploaded: "main.alerts.mediaUploaded",
    uploadFailed: "main.alerts.mediaUploadFailed",
    removed: "main.alerts.mediaRemoved",
    fileNotDeleted: "main.alerts.mediaFileNotDeleted",
    failedUpload: "main.failure.uploadMedia",
    failedRemove: "main.failure.removeMedia",
  },
};

// The library shows its failures itself.
function pushUpload(
  event: APP_EVENTS.UPLOAD_SOUNDS | APP_EVENTS.UPLOAD_MEDIA,
  library: Library,
) {
  const { codes, text, dialog } = library;
  events.push(
    event,
    async (services, e) => {
      const { win, storeManagerService: store } = services;
      const diagRes = await showOpenDialog(win, {
        title: t(dialog.title),
        properties: ["openFile", "multiSelections"],
        filters: [{ name: t(dialog.filter), extensions: dialog.extensions }],
      });
      if (diagRes.canceled) return;

      const { failed, added, imported } = await upload(
        diagRes.filePaths,
        (path) => library.importFile(services, path),
        {
          list: () => library.list(store),
          add: (files) => library.add(store, files),
        },
      );
      const error =
        failed > 0
          ? {
              code: codes.uploadFailed,
              message: t(text.uploadFailed, { failed }),
            }
          : undefined;

      library.reply(e, store, error);
      if (added > 0) {
        await noticeAdded(
          services,
          library === MEDIA ? imported : [],
          codes.uploaded,
          t(text.uploaded, { count: added }),
        );
      }
    },
    {
      notify: false,
      failure: { code: codes.uploadFailed, message: text.failedUpload },
      onError: (e, error, _, { storeManagerService }) =>
        library.reply(e, storeManagerService, error),
    },
  );
}

// A file taken out of its library leaves every alert that had it, in every
// profile, and every Overlay Studio element (which stays, empty), and the
// pages drop it too. Then it's deleted, unless a profile or the store
// couldn't be saved: its alerts and elements still need the file. The
// service logs a failed delete. The library shows its failures itself.
function pushRemove(
  event: APP_EVENTS.REMOVE_SOUND | APP_EVENTS.REMOVE_MEDIA,
  library: Library,
) {
  const { field, codes, text } = library;
  events.push(
    event,
    async (services, e, { file }) => {
      const { storeManagerService: store, notifier } = services;
      if (!(await library.remove(store, file))) throw saveFailure();
      const cleared = await store.removeFromAlerts(field, file);
      const swept = await store.removeFromStudio(field, file);
      await sendStudioOverlays(services);
      e.reply(APP_EVENTS_RESPONSE.ALERT_FILE_REMOVED, { field, file });
      if (!cleared || !swept) throw saveFailure();
      const { success } = await library.deleteFile(services, file);

      library.reply(e, store);
      if (success) {
        notifier.success("alerts", codes.removed, t(text.removed));
      } else {
        notifier.warn("alerts", codes.removeFailed, t(text.fileNotDeleted));
      }
    },
    {
      notify: false,
      failure: { code: codes.removeFailed, message: text.failedRemove },
      onError: (e, error, _, { storeManagerService }) =>
        library.reply(e, storeManagerService, error),
    },
  );
}

pushUpload(APP_EVENTS.UPLOAD_SOUNDS, SOUNDS);
pushRemove(APP_EVENTS.REMOVE_SOUND, SOUNDS);
pushUpload(APP_EVENTS.UPLOAD_MEDIA, MEDIA);

// Why a link's file wasn't added
const REFUSED: Record<MediaRefusal, MessageKey> = {
  link: "main.alerts.mediaUrlInvalid",
  download: "main.alerts.mediaUrlDownloadFailed",
  format: "main.alerts.mediaUrlNotMedia",
  size: "main.alerts.mediaUrlTooBig",
};

// The Library's modal waits for the reply with its link and shows why one
// failed: as notices, a second refusal within DEDUPE_MS would be dropped.
events.push(
  APP_EVENTS.ADD_MEDIA_URL,
  async (services, e, { url }) => {
    const { alertsService, storeManagerService: store } = services;
    const res = await alertsService.downloadMedia(url);
    if (!res.data) {
      if (!res.refused) throw new LoggedError(res.error);
      throw new AppFailure(
        FEEDBACK_CODES.MEDIA_IMPORT_FAILED,
        t(REFUSED[res.refused]),
        { level: "warning", logged: true, cause: res.error },
      );
    }
    const media = res.data;
    let added;
    try {
      added = await addToLibrary([media], {
        list: () => MEDIA.list(store),
        add: (files) => MEDIA.add(store, files),
      });
    } finally {
      // Main holds it even when the store file wasn't written.
      MEDIA.reply(e, store);
    }
    e.reply(APP_EVENTS_RESPONSE.ADD_MEDIA_URL, { success: true, url, media });
    if (added > 0) {
      await noticeAdded(
        services,
        [media],
        FEEDBACK_CODES.MEDIA_ADDED,
        t("main.alerts.mediaAdded", { name: media.name }),
      );
    }
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MEDIA_IMPORT_FAILED,
      message: "main.failure.addMediaUrl",
    },
    onError: (e, error, { url }) =>
      e.reply(APP_EVENTS_RESPONSE.ADD_MEDIA_URL, {
        success: false,
        url,
        error,
      }),
  },
);

events.push(
  APP_EVENTS.GET_MEDIA,
  ({ storeManagerService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.GET_MEDIA, {
      success: true,
      data: storeManagerService.getMedia(),
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.MEDIA_LOAD_FAILED,
      message: "main.failure.getMedia",
    },
    onError: (e, error) =>
      e.reply(APP_EVENTS_RESPONSE.GET_MEDIA, {
        success: false,
        data: [],
        error,
      }),
  },
);

pushRemove(APP_EVENTS.REMOVE_MEDIA, MEDIA);

export default events;
