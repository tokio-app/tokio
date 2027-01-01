import {
  Alert,
  ALERT_TRIGGERS,
  CatalogOverlay,
  GameAction,
  GOAL_TRIGGER,
  PollsSettingsSchema,
  Profile,
  SavedEmote,
  StudioElementSchema,
  StudioGroupSchema,
  StudioOverlay,
  TimerSettingsSchema,
  Trigger,
  TriggerSchema,
} from "@/common/schemas";
import {
  AlertTrigger,
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CameraCapture,
  ChatEvent,
  CustomGift,
  EMOTE_TRIGGER,
  Emotes,
  Fan,
  FEEDBACK_CODES,
  Files,
  Folders,
  GamesStatus,
  Gift,
  ModInstall,
  GiftEvent,
  Gifter,
  LikeEvent,
  LiveHistory,
  MusicInfo,
  POLLS_MESSAGE,
  RoomUserEvent,
  TOKIO_EVENTS,
  TokioPayload,
  TopGifter,
  UserData,
} from "@/common/types";
import {
  defaultProfile,
  defaultStoreData,
  formatStat,
  generateEventSample,
  SAMPLE_NUMBERS,
  timerTriggers,
} from "@/common/util";
import { pollsView } from "@/common/polls/view";
import config from "@/config";
import { language, setLanguage } from "@/helper/i18n";
import Logger from "@/logger";
import type { AlertAudio, AlertsService } from "@/services/alerts";
import { ControlsService } from "@/services/controls";
import { FAN_EVENTS, type FansService } from "@/services/fans";
import type { GamesService } from "@/services/games";
import type { ModInstallService } from "@/services/games/install";
import { HISTORY_EVENTS, type HistoryService } from "@/services/history";
import { LiveService } from "@/services/live";
import type { MusicService } from "@/services/music";
import type { OverlayService } from "@/services/overlay";
import type { RatesService } from "@/services/rates";
import type { StoreManagerService } from "@/services/store";
import { StudioService } from "@/services/studio";
import { PollsService } from "@/services/polls";
import type { TimerService } from "@/services/timer";
import { TIMER_EVENTS } from "@/services/timer";
import type { ConnectorService } from "@/services/connector";
import type { TranslationService } from "@/services/translation";
import { TranslationError } from "@/services/translation/common";
import type { TTSService } from "@/services/tts";
import { TTSRequestError } from "@/services/tts/common";
import type { UpdaterService } from "@/services/updater";
import { app, globalShortcut, systemPreferences } from "@test/electron";
import { gamesStatus } from "@test/games";
import { createHandler, eventSource } from "@test/handler";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import type { z } from "zod";
import init from "./init";

const files: Files = {
  logs: {
    connector: "connector.log",
    tts: "tts.log",
    system: "system.log",
    server: "server.log",
    alerts: "alerts.log",
    music: "music.log",
    overlays: "overlays.log",
    games: "games.log",
    translation: "translation.log",
  },
  gifts: "extra/gifts.json",
  customGifts: "extra/custom-gifts.json",
};

const folders: Folders = {
  appFolder: "app",
  settingsFolder: "app/settings",
  logsFolder: "app/logs",
  overlaysFolder: "app/overlays",
  profilesFolder: "app/profiles",
  extraFolder: "app/extra",
  soundsFolder: "app/sounds",
  mediaFolder: "app/media",
  minecraftFolder: "app/games/minecraft",
  fansFolder: "app/fans",
  historyFolder: "app/history",
  winnersFolder: "app/winners",
};

const noStats = { likes: 0, viewers: 0, views: 0 };
// What CONNECTED says without a LIVE
const noLiveStats = { ...noStats, platformViewers: {} };
const profile: Profile = { ...defaultProfile, name: "Stream" };
const profiles = [{ name: "Stream", file: "stream.json" }];
const tiktokRose: Gift = {
  id: 5655,
  name: "Rose",
  coins: 1,
  image: "rose.png",
};
const rose: CustomGift = {
  value: 5655,
  label: "Rose",
  img: "rose.png",
  coins: 1,
};
const lion: CustomGift = {
  value: 6369,
  label: "Lion",
  img: "lion.png",
  coins: 29999,
};

const user: UserData = {
  username: "Viewer",
  handle: "viewer",
  profilePictures: [],
};

const emote = (id: string): Emotes => ({
  emoteID: id,
  index: 0,
  images: [`${id}.png`],
});

const chat = (content: string, emotes: Emotes[] = []): ChatEvent => ({
  user,
  comment: { content, emotes, lang: "en" },
});

const giftEvent = (id: string, name: string): GiftEvent => ({
  user,
  gift: {
    id,
    name,
    coins: 1,
    repeatEnd: true,
    type: 1,
    comboCount: 1,
    image: `${id}.png`,
  },
});

const roomUser = (views: number, viewers: number): RoomUserEvent => ({
  ranks: [],
  views,
  viewers,
});

const like = (totalLikes: number): LikeEvent => ({
  user,
  likeCount: 1,
  totalLikes,
});

const alert = (overrides: Partial<Alert> = {}): Alert => ({
  id: "alert-1",
  name: "alert-1",
  group: "",
  enabled: true,
  trigger: {
    type: TOKIO_EVENTS.FOLLOW,
    gifts: [],
    every_gift: false,
    emotes: [],
    keyword: "",
    user: "",
    min_coins: 0,
    roles: [],
  },
  also_triggers: [],
  sound: { name: "Ding", file: "ding.mp3", start: 0, end: null },
  tts: null,
  media: null,
  volume: 80,
  ...overrides,
});

const speech: NonNullable<Alert["tts"]> = {
  voice: { engine: "edge", name: "Aria", lang: "en-US" },
  message: "Thanks for the follow!",
  speed: 1,
  pitch: 1,
};

// Every service LOAD_APP reaches, with the live events of the connector and
// the music service. Tests change the mocks before loading the app.
function setup() {
  const conn = eventSource();
  const music = eventSource();
  const features = { tts: false, music: false, alerts: true };
  const settings = {
    activeProfile: profiles[0],
    server: { enabled: true },
    updates: { auto: false },
    overlayUpdates: { auto: true },
    modUpdates: { auto: true },
    // The fake app's version
    lastVersion: "1.0.0",
    installingVersion: "",
    tray: { enabled: true },
    language: "system",
    activityFeed: structuredClone(defaultStoreData.settings.activityFeed),
    games: { minecraft: { enabled: true } },
    logs: { debug: false },
    shortcuts: { ...defaultStoreData.settings.shortcuts },
  };

  const pathManagerService = {
    files,
    folders,
    initialize: vi.fn(
      async (
        _home: string,
        _folder: string,
        callback?: (data: { files: Files; folders: Folders }) => void,
      ) => callback?.({ files, folders }),
    ),
  };
  const connectorService = {
    ...conn,
    username: "streamer",
    setLogFile: vi.fn(),
    setRates: vi.fn((..._args: Parameters<ConnectorService["setRates"]>) => {}),
    setChatStage: vi.fn(
      (..._args: Parameters<ConnectorService["setChatStage"]>) => {},
    ),
    onReconnect: vi.fn(
      (..._args: Parameters<ConnectorService["onReconnect"]>) => {},
    ),
    onPlatform: vi.fn(
      (..._args: Parameters<ConnectorService["onPlatform"]>) => {},
    ),
    onTwitchAccount: vi.fn(
      (..._args: Parameters<ConnectorService["onTwitchAccount"]>) => {},
    ),
    status: vi.fn((): ReturnType<ConnectorService["status"]> => ({})),
    viewers: vi.fn((): ReturnType<ConnectorService["viewers"]> => ({})),
    livePlatforms: vi.fn(
      (): ReturnType<ConnectorService["livePlatforms"]> => [],
    ),
    isConnected: vi.fn(() => false),
    isReconnecting: vi.fn(() => false),
    isWaiting: vi.fn(() => false),
    endedBy: vi.fn((): ReturnType<ConnectorService["endedBy"]> => "tiktok"),
    fetchGifts: vi.fn(
      async (): Promise<{ success: boolean; data: Gift[] }> => ({
        success: true,
        data: [tiktokRose],
      }),
    ),
  };
  const ttsService = {
    setLogFile: vi.fn(),
    talk: vi.fn((..._args: Parameters<TTSService["talk"]>) => {}),
    clearTalk: vi.fn(),
    releaseHeld: vi.fn(),
  };
  const musicService = {
    ...music,
    setLogFile: vi.fn(),
    setAdBlockFolder: vi.fn((_folder: string) => {}),
    prepareAdBlocker: vi.fn(),
    isActive: vi.fn(() => false),
    handle: vi.fn(),
    clearHandler: vi.fn(),
    onPlaybackError: vi.fn(
      (..._args: Parameters<MusicService["onPlaybackError"]>) => {},
    ),
    onSongChange: vi.fn(
      (..._args: Parameters<MusicService["onSongChange"]>) => {},
    ),
  };
  const serverService = {
    setLogFile: vi.fn(),
    mount: vi.fn(),
    initEvents: vi.fn(),
    setControlRoutes: vi.fn(),
    toggleServer: vi.fn(async (_enabled: boolean) => true),
    onConnect: vi.fn((_listener: (id: string) => void) => {}),
    hasClient: vi.fn((_id: string) => true),
    onStudioMessage: vi.fn(
      (_listener: (id: string, text: string) => void) => {},
    ),
    running: true,
    sendToClient: vi.fn(
      (_id: string, _payload: { type: string; data?: unknown }) => true,
    ),
    sendToAll: vi.fn((_payload: TokioPayload) => {}),
    cameras: {
      captures: vi.fn((): CameraCapture[] => []),
      onChange: vi.fn((_listener: () => void) => {}),
      onKeyframe: vi.fn((_listener: (id: string) => void) => {}),
    },
  };
  const overlayService = {
    setLogFile: vi.fn(),
    initialize: vi.fn(),
    getGifts: vi.fn(async (): Promise<CustomGift[]> => []),
    getCustomGifts: vi.fn(async (): Promise<CustomGift[]> => []),
    getOverlays: vi.fn((): { id: string }[] => []),
    chatCommands: vi.fn((): string[] => []),
    load: vi.fn(async (_gifts: CustomGift[]) => {}),
    refreshGifts: vi.fn(
      async (_gifts: CustomGift[], _shown?: ReadonlySet<number>) => {},
    ),
    onUpdates: vi.fn((..._args: Parameters<OverlayService["onUpdates"]>) => {}),
    setAutoUpdate: vi.fn((_auto: boolean) => {}),
    recordGift: vi.fn(
      async (
        ..._args: Parameters<OverlayService["recordGift"]>
      ): Promise<{ success: boolean; data?: CustomGift[] }> => ({
        success: true,
      }),
    ),
  };
  const studio: StudioOverlay[] = [];
  const stats = { ...noStats };
  const storeManagerService = {
    setLogFile: vi.fn(),
    getStudio: () => studio,
    getActiveProfileFile: () => settings.activeProfile.file,
    getLiveStats: () => stats,
    initialize: vi.fn(
      async (..._args: Parameters<StoreManagerService["initialize"]>) => {},
    ),
    getSettings: () => settings,
    getActiveFeatures: () => features,
    getProfileData: vi.fn(async (): Promise<Profile | null> => profile),
    getProfiles: vi.fn(() => profiles),
    updateLiveStats: vi.fn((data: Partial<typeof stats>) => {
      Object.assign(stats, data);
    }),
    updateTwitchAccount: vi.fn(
      async (
        ..._args: Parameters<StoreManagerService["updateTwitchAccount"]>
      ) => true,
    ),
    updateSettings: vi.fn(async (_patch: object) => true),
    wasRebuilt: vi.fn(() => false),
    corruptedBackup: vi.fn((): string | null => null),
    recordEmotes: vi.fn(
      async (
        ..._args: Parameters<StoreManagerService["recordEmotes"]>
      ): Promise<{ success: boolean; data?: SavedEmote[] }> => ({
        success: true,
      }),
    ),
  };
  const alertsService = {
    setLogFile: vi.fn(),
    setSoundsFolder: vi.fn(),
    setMediaFolder: vi.fn(),
    setSpeaker: vi.fn(),
    setServer: vi.fn(),
    onMediaShow: vi.fn(
      (..._args: Parameters<AlertsService["onMediaShow"]>) => {},
    ),
    onMediaUnseen: vi.fn(
      (..._args: Parameters<AlertsService["onMediaUnseen"]>) => {},
    ),
    handle: vi.fn(async (..._args: Parameters<AlertsService["handle"]>) => {}),
    skip: vi.fn((..._args: Parameters<AlertsService["skip"]>) => {}),
    clear: vi.fn(),
    speak: vi.fn(
      async (
        ..._args: Parameters<AlertsService["speak"]>
      ): ReturnType<AlertsService["speak"]> => ({
        success: true,
        data: new Uint8Array([1, 2]),
      }),
    ),
  };
  const updaterService = {
    setLogFile: vi.fn(),
    initialize: vi.fn(
      async (..._args: Parameters<UpdaterService["initialize"]>) => {},
    ),
    setAuto: vi.fn(),
    markManual: vi.fn((_version: string) => {}),
  };
  const trayService = { setEnabled: vi.fn() };
  const urlManagerService = { setLogFile: vi.fn() };
  const jsonManagerService = {
    setLogFile: vi.fn(),
    // The winners' file, which PollsService reads itself
    loadOr: vi.fn(
      async (_path: string, _schema: unknown, empty: unknown) => empty,
    ),
    saveFile: vi.fn(async () => true),
  };
  const licensesService = { setLogFile: vi.fn() };
  const liveService = new LiveService();
  const timer: ReturnType<TimerService["get"]> = {
    settings: TimerSettingsSchema.parse({}),
    state: { status: "running", remaining: 60_000 },
  };
  const timerService = {
    setLogFile: vi.fn(),
    initialize: vi.fn((..._args: Parameters<TimerService["initialize"]>) => {}),
    load: vi.fn((..._args: Parameters<TimerService["load"]>) => {}),
    handle: vi.fn((..._args: Parameters<TimerService["handle"]>) => {}),
    disconnected: vi.fn(() => false),
    get: vi.fn(() => timer),
    platforms: vi.fn((): ReturnType<TimerService["platforms"]> => ["tiktok"]),
    onChange: vi.fn((_listener: (deltaMs: number) => void) => {}),
    onSaveFailed: vi.fn((_listener: () => void) => {}),
  };
  const pollsService = new PollsService();
  const fansService = {
    setLogFile: vi.fn(),
    initialize: vi.fn((..._args: Parameters<FansService["initialize"]>) => {}),
    load: vi.fn(async (_file: string) => true),
    record: vi.fn((_user: UserData) => {}),
    list: vi.fn((): Fan[] => []),
    save: vi.fn(async () => true),
    onChange: vi.fn((_listener: () => void) => {}),
  };
  const historyService = {
    setLogFile: vi.fn(),
    initialize: vi.fn(
      (..._args: Parameters<HistoryService["initialize"]>) => {},
    ),
    load: vi.fn(async (_file: string) => true),
    start: vi.fn((_username: string) => {}),
    join: vi.fn((..._args: Parameters<HistoryService["join"]>) => {}),
    setRates: vi.fn((..._args: Parameters<HistoryService["setRates"]>) => {}),
    record: vi.fn((..._args: Parameters<HistoryService["record"]>) => {}),
    end: vi.fn(() => {}),
    top: vi.fn((): { live: TopGifter[]; allTime: TopGifter[] } => ({
      live: [],
      allTime: [],
    })),
    topByPlatform: vi.fn(
      (): ReturnType<HistoryService["topByPlatform"]> => ({}),
    ),
    topSubGifters: vi.fn(
      (): ReturnType<HistoryService["topSubGifters"]> => ({}),
    ),
    getHistory: vi.fn((): LiveHistory => ({
      lives: [],
      gifters: [],
      subGifters: [],
    })),
    save: vi.fn(async () => true),
    onChange: vi.fn((_listener: () => void) => {}),
  };
  const gamesService = {
    setLogFile: vi.fn(),
    configure: vi.fn(
      async (..._args: Parameters<GamesService["configure"]>) => true,
    ),
    status: vi.fn((): GamesStatus => gamesStatus()),
    onStatus: vi.fn((..._args: Parameters<GamesService["onStatus"]>) => {}),
    onError: vi.fn((..._args: Parameters<GamesService["onError"]>) => {}),
    onRun: vi.fn((..._args: Parameters<GamesService["onRun"]>) => {}),
    setPicturesFolder: vi.fn(),
    handle: vi.fn(async (..._args: Parameters<GamesService["handle"]>) => {}),
    skip: vi.fn((..._args: Parameters<GamesService["skip"]>) => {}),
    clear: vi.fn(),
    initialize: vi.fn((..._args: Parameters<GamesService["initialize"]>) => {}),
    setLive: vi.fn((_live: boolean) => {}),
    onRobloxUnpaired: vi.fn(
      (..._args: Parameters<GamesService["onRobloxUnpaired"]>) => {},
    ),
  };
  const modInstallService = {
    setLogFile: vi.fn(),
    initialize: vi.fn(),
    statuses: vi.fn(async (): Promise<ModInstall[]> => []),
    onUpdates: vi.fn(
      (..._args: Parameters<ModInstallService["onUpdates"]>) => {},
    ),
    setAutoUpdate: vi.fn((_auto: boolean) => {}),
  };
  const yamlManagerService = { setLogFile: vi.fn() };
  const studioService = new StudioService();
  const controlsService = new ControlsService();
  const rateListeners: (() => void)[] = [];
  const ratesService = {
    setLogFile: vi.fn(),
    refresh: vi.fn(async (_now?: number) => {}),
    toUsd: vi.fn(
      (..._args: Parameters<RatesService["toUsd"]>): number | null => 0,
    ),
    onChange: vi.fn((listener: () => void) => {
      rateListeners.push(listener);
    }),
  };
  const translationService = {
    setLogFile: vi.fn(),
    forChat: vi.fn(
      (
        ..._args: Parameters<TranslationService["forChat"]>
      ): Promise<ChatEvent> | null => null,
    ),
    onFailure: vi.fn(
      (..._args: Parameters<TranslationService["onFailure"]>) => {},
    ),
  };

  const h = createHandler({
    pathManagerService,
    connectorService,
    ttsService,
    musicService,
    serverService,
    overlayService,
    storeManagerService,
    alertsService,
    updaterService,
    urlManagerService,
    jsonManagerService,
    licensesService,
    liveService,
    timerService,
    pollsService,
    fansService,
    historyService,
    gamesService,
    modInstallService,
    studioService,
    trayService,
    yamlManagerService,
    translationService,
    controlsService,
    ratesService,
  });

  return {
    h,
    conn,
    music,
    features,
    settings,
    pathManagerService,
    connectorService,
    ttsService,
    musicService,
    serverService,
    overlayService,
    storeManagerService,
    alertsService,
    updaterService,
    urlManagerService,
    jsonManagerService,
    licensesService,
    liveService,
    timer,
    timerService,
    pollsService,
    fansService,
    historyService,
    gamesService,
    modInstallService,
    studioService,
    studio,
    stats,
    trayService,
    yamlManagerService,
    translationService,
    controlsService,
    ratesService,
    rateListeners,
  };
}

type Setup = ReturnType<typeof setup>;

const load = (s: Setup) => s.h.invoke(init, APP_EVENTS.LOAD_APP);

// A loaded app, without the notices of loading it
async function live(features: Partial<Setup["features"]> = {}) {
  const s = setup();
  Object.assign(s.features, features);
  await load(s);
  s.h.notices.length = 0;
  return s;
}

const noticesFor = (s: Setup, code: FEEDBACK_CODES) =>
  s.h.notices.filter((n) => n.code === code);

// Lets fire-and-forget work finish, before asserting it did nothing
const flushPromises = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

// What the games overlay got of a kind of message, in order
const gamesSent = (s: Setup, type: string) =>
  s.serverService.sendToClient.mock.calls.flatMap(([id, message]) =>
    id === "games" && message.type === type ? [message.data] : [],
  );

// Emits a live event whose type is only known at runtime
const emitLive = (
  source: { emit(event: TOKIO_EVENTS, data: any): void },
  event: TOKIO_EVENTS,
  data: unknown,
) => source.emit(event, data);

describe("init events", () => {
  let logError: MockInstance<typeof Logger.error>;
  let logWarn: MockInstance<typeof Logger.warn>;

  // To check what the handlers log
  beforeEach(() => {
    logError = vi.spyOn(Logger, "error").mockImplementation(() => {});
    logWarn = vi.spyOn(Logger, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("alerts", () => {
    const triggers = ALERT_TRIGGERS.filter(
      (t): t is Exclude<AlertTrigger, typeof EMOTE_TRIGGER> =>
        t !== EMOTE_TRIGGER,
    );

    it.each(triggers)("passes %s to the alerts", async (trigger) => {
      const s = await live();
      const { data } = generateEventSample(trigger);

      // Music change comes once per song, through onSongChange
      const songStarts = {
        emit: (_event: TOKIO_EVENTS, songs: MusicInfo[]) =>
          s.musicService.onSongChange.mock.calls[0][0](songs),
      };
      const source =
        trigger === TOKIO_EVENTS.MUSIC_CHANGE ? songStarts : s.conn;
      emitLive(source, trigger, data);

      await vi.waitFor(() => {
        expect(s.alertsService.handle).toHaveBeenCalledExactlyOnceWith(
          trigger,
          data,
          profile,
          expect.any(Function),
          expect.any(Function),
        );
      });
    });

    it("says when no source shows an alert's picture, on a Test at once and on a LIVE hourly", async () => {
      const s = await live();
      const withAlerts = structuredClone(profile);
      withAlerts.alerts.items = [alert({ id: "a", name: "Lion" })];
      s.storeManagerService.getProfileData.mockResolvedValue(withAlerts);
      const [[unseen]] = s.alertsService.onMediaUnseen.mock.calls;
      const notices = () =>
        noticesFor(s, FEEDBACK_CODES.ALERT_UNSEEN).map(
          (notice) => (notice as { message: string }).message,
        );

      s.settings.server.enabled = true;
      unseen("a", true);
      await flushPromises();
      expect(notices()).toEqual([
        "No source on stream shows “Lion”. Add its overlay URL to your streaming app, or refresh the source.",
      ]);
      unseen("a", false);
      unseen("a", false);
      await flushPromises();
      expect(notices()).toHaveLength(2);

      // Its port is taken, though its setting is on
      s.serverService.running = false;
      unseen("b", true);
      await flushPromises();
      expect(notices().at(-1)).toMatch(/^The overlay server couldn't start/);

      s.settings.server.enabled = false;
      unseen("c", true);
      await flushPromises();
      expect(notices().at(-1)).toMatch(/the overlay server is off/);
    });

    it("takes Music change from the song starts and the rest from the connector", async () => {
      const s = await live();
      const subscribed = (source: Setup["conn"]) =>
        source.on.mock.calls.map(([event]) => event);

      // MUSIC_CHANGE also fires when a song is queued, so it's left out
      // Once for the alerts and games, once for Overlay Studio
      expect(s.musicService.onSongChange).toHaveBeenCalledTimes(2);
      // Only Home's queue, and Overlay Studio's end of a song
      expect(subscribed(s.music)).toEqual([
        TOKIO_EVENTS.MUSIC_CHANGE,
        TOKIO_EVENTS.MUSIC_CHANGE,
      ]);
      expect(subscribed(s.conn)).not.toContain(TOKIO_EVENTS.MUSIC_CHANGE);
      for (const trigger of triggers) {
        if (trigger === TOKIO_EVENTS.MUSIC_CHANGE) continue;
        expect(subscribed(s.conn)).toContain(trigger);
      }
    });

    it("doesn't subscribe to the Emote trigger, which isn't a live event", async () => {
      const s = await live();
      const events = [...s.conn.on.mock.calls, ...s.music.on.mock.calls].map(
        ([event]) => event,
      );

      expect(events).not.toContain(EMOTE_TRIGGER);
    });

    it("drops live events while the alerts are off, counting their streaks", async () => {
      const s = await live({ alerts: false });
      const first = generateEventSample(TOKIO_EVENTS.FOLLOW).data;
      const second = generateEventSample(TOKIO_EVENTS.SHARE).data;

      s.conn.emit(TOKIO_EVENTS.FOLLOW, first);
      await flushPromises();
      s.features.alerts = true;
      s.conn.emit(TOKIO_EVENTS.SHARE, second);

      await vi.waitFor(() => {
        expect(s.alertsService.handle).toHaveBeenCalled();
      });
      expect(s.alertsService.skip).toHaveBeenCalledExactlyOnceWith(
        TOKIO_EVENTS.FOLLOW,
        first,
      );
      expect(s.alertsService.handle).toHaveBeenCalledOnce();
      expect(s.alertsService.handle.mock.calls[0][0]).toBe(TOKIO_EVENTS.SHARE);
    });

    it("pushes the sounds the alerts play", async () => {
      const s = await live();
      const audio = {
        data: new Uint8Array([1, 2]),
        volume: 80,
        channel: "alerts",
        maxQueueLength: 100,
        id: "alert-1",
        key: "ding.mp3",
      };
      s.alertsService.handle.mockImplementation(async (_t, _p, _prof, play) => {
        play(audio);
      });

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      await vi.waitFor(() => {
        expect(s.h.pushed(APP_EVENTS_RESPONSE.ALERT_AUDIO)).toEqual([audio]);
      });
    });

    it("pushes no sound to a closed window", async () => {
      const s = await live();
      const played = vi.fn();
      s.alertsService.handle.mockImplementation(async (_t, _p, _prof, play) => {
        s.h.win.close();
        play({
          data: new Uint8Array([1]),
          volume: 80,
          channel: "alerts",
          maxQueueLength: 100,
          id: "alert-1",
          key: "ding.mp3",
        });
        played();
      });

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      await vi.waitFor(() => {
        expect(played).toHaveBeenCalledOnce();
      });
      await flushPromises();
      expect(s.h.pushed(APP_EVENTS_RESPONSE.ALERT_AUDIO)).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("reports an alert that fails to play with its trigger's label", async () => {
      const s = await live();
      s.alertsService.handle.mockRejectedValue(new Error("decode failed"));

      s.conn.emit(
        TOKIO_EVENTS.GIFT,
        generateEventSample(TOKIO_EVENTS.GIFT).data,
      );

      await vi.waitFor(() => {
        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "error",
            source: "alerts",
            code: FEEDBACK_CODES.ALERT_FAILED,
            message: "Unable to play the Gift alert.",
          }),
        ]);
      });
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining(TOKIO_EVENTS.GIFT),
        "alerts.log",
        expect.any(Error),
      );
    });

    it("names a Kicks alert Kicks when it fails", async () => {
      const s = await live();
      s.alertsService.handle.mockRejectedValue(new Error("decode failed"));
      const { data } = generateEventSample(TOKIO_EVENTS.KICKS, "kick");

      s.conn.emit(TOKIO_EVENTS.KICKS, data);

      await vi.waitFor(() => {
        expect(s.h.notices).toEqual([
          expect.objectContaining({
            message: "Unable to play the Kicks alert.",
          }),
        ]);
      });
    });

    // The failure callback the alerts got for a follow
    async function onFailure(items: Alert[] = []) {
      const s = await live();
      if (items.length > 0) {
        s.storeManagerService.getProfileData.mockResolvedValue({
          ...defaultProfile,
          alerts: { ...defaultProfile.alerts, items },
        });
      }
      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
      await vi.waitFor(() => {
        expect(s.alertsService.handle).toHaveBeenCalled();
      });
      const onError = s.alertsService.handle.mock.calls[0][4];
      if (!onError) throw new Error("The alerts got no failure callback.");
      // The row that fired is the alert's own unless a test gives another
      const callback = (
        failed: Alert,
        error?: string,
        row: Trigger = failed.trigger,
      ) => onError(failed, error, row);
      return { s, callback };
    }

    it("warns that a TTS alert couldn't be spoken", async () => {
      const { s, callback } = await onFailure();

      callback(alert({ name: "Follow thanks", tts: speech }));

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "alerts",
          code: FEEDBACK_CODES.ALERT_TTS_FAILED,
          message:
            "Unable to speak “Follow thanks”. Try another voice in Alerts.",
        }),
      ]);
    });

    it("logs the Or row that fired, not the alert's first, and never its name", async () => {
      const { callback } = await onFailure();
      const first = alert({ name: "For Ana" });

      callback(
        {
          ...first,
          also_triggers: [{ ...first.trigger, type: EMOTE_TRIGGER }],
        },
        "ENOENT",
        { ...first.trigger, type: EMOTE_TRIGGER },
      );

      expect(logWarn.mock.calls).toEqual([
        [
          "<Alerts> The sound of the Emote alert is missing -- ENOENT",
          "alerts.log",
        ],
      ]);
    });

    it("names an alert without a name by its place, as Alerts does", async () => {
      const unnamed = alert({ id: "alert-b", name: "" });
      const { s, callback } = await onFailure([alert(), unnamed]);

      callback(unnamed);

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          message:
            "The sound of “alert-2” is missing. Pick it again in Alerts.",
        }),
      ]);
    });

    it("warns that a sound alert's sound is missing", async () => {
      const { s, callback } = await onFailure();

      callback(alert({ name: "Share bell" }));

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "alerts",
          code: FEEDBACK_CODES.ALERT_SOUND_MISSING,
          message:
            "The sound of “Share bell” is missing. Pick it again in Alerts.",
        }),
      ]);
    });

    it("warns about each alert at most once every 30 seconds", async () => {
      const { s, callback } = await onFailure();
      vi.useFakeTimers();

      callback(alert());
      vi.advanceTimersByTime(29_999);
      callback(alert());
      callback(alert({ tts: speech }));
      callback(alert({ id: "alert-2" }));
      expect(s.h.notices.map((n) => n.code)).toEqual([
        FEEDBACK_CODES.ALERT_SOUND_MISSING,
        FEEDBACK_CODES.ALERT_SOUND_MISSING,
      ]);

      vi.advanceTimersByTime(1);
      callback(alert({ tts: speech }));
      expect(s.h.notices.map((n) => n.code)).toEqual([
        FEEDBACK_CODES.ALERT_SOUND_MISSING,
        FEEDBACK_CODES.ALERT_SOUND_MISSING,
        FEEDBACK_CODES.ALERT_TTS_FAILED,
      ]);
    });

    it("logs a missing sound or a TTS failure once per notice", async () => {
      const { s, callback } = await onFailure();
      const spoken = alert({ id: "speech", tts: speech });
      vi.useFakeTimers();

      callback(alert(), "ENOENT: no such file");
      callback(alert(), "ENOENT: no such file");
      callback(spoken, "Engine down");
      callback(spoken, "Engine down");
      vi.advanceTimersByTime(30_000);
      callback(alert(), "ENOENT: no such file");
      callback(spoken, "Engine down");

      expect(s.h.notices).toHaveLength(4);
      const failed = [
        "<Alerts> Unable to speak the Follow alert -- Engine down",
        "alerts.log",
      ];
      expect(logError.mock.calls).toEqual([failed, failed]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Alerts> The sound of the Follow alert is missing -- ENOENT: no such file",
          "alerts.log",
        ],
        [
          "<Alerts> The sound of the Follow alert is missing -- ENOENT: no such file",
          "alerts.log",
        ],
      ]);
    });

    it("warns in the user's language, and logs in English", async () => {
      const { s, callback } = await onFailure();
      setLanguage("es-419");

      callback(alert({ name: "Gracias", tts: speech }), "Engine down");

      expect(s.h.notices[0].message).toBe(
        "No se pudo decir “Gracias”. Prueba otra voz en Alertas.",
      );
      expect(logError.mock.calls).toEqual([
        [
          "<Alerts> Unable to speak the Follow alert -- Engine down",
          "alerts.log",
        ],
      ]);
    });
  });

  describe("games", () => {
    const triggers = ALERT_TRIGGERS.filter(
      (t): t is Exclude<AlertTrigger, typeof EMOTE_TRIGGER> =>
        t !== EMOTE_TRIGGER,
    );

    const action: GameAction = {
      id: "action-1",
      enabled: true,
      edition: "bedrock",
      trigger: alert().trigger,
      likes_every: 100,
      steps: [{ type: "command", command: "say hi" }],
      overlay: {
        show: true,
        image: null,
        picture: null,
        event: "",
        name: "",
        column: 1,
      },
    };

    it.each(triggers)("passes %s to the games", async (trigger) => {
      // Whatever features are on
      const s = await live({ alerts: false });
      const { data } = generateEventSample(trigger);

      // Music change comes once per song, through the alerts' onSongChange
      const songStarts = {
        emit: (_event: TOKIO_EVENTS, songs: MusicInfo[]) =>
          s.musicService.onSongChange.mock.calls[0][0](songs),
      };
      const source =
        trigger === TOKIO_EVENTS.MUSIC_CHANGE ? songStarts : s.conn;
      emitLive(source, trigger, data);

      await vi.waitFor(() => {
        expect(s.gamesService.handle).toHaveBeenCalledExactlyOnceWith(
          trigger,
          data,
          profile.games,
        );
      });
      // The alerts and games share one, Overlay Studio has its own
      expect(s.musicService.onSongChange).toHaveBeenCalledTimes(2);
    });

    it("reports an action that fails to run with its trigger's label", async () => {
      const s = await live();
      s.gamesService.handle.mockRejectedValue(new Error("boom"));

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      await vi.waitFor(() => {
        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "error",
            source: "games",
            code: FEEDBACK_CODES.GAME_ACTION_FAILED,
            message: "Unable to run the Follow game action.",
          }),
        ]);
      });
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining(TOKIO_EVENTS.FOLLOW),
        "games.log",
        expect.any(Error),
      );
    });

    it("forgets the gift streaks when the LIVE disconnects", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(s.gamesService.clear).toHaveBeenCalledOnce();
    });

    it("reads Roblox's heartbeat only during a LIVE session", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(s.gamesService.setLive.mock.calls).toEqual([[true], [false]]);
    });

    it("warns when the relay forgot the Roblox pairing", async () => {
      const s = await live();

      s.gamesService.onRobloxUnpaired.mock.calls[0][0]();

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "games",
          code: FEEDBACK_CODES.ROBLOX_UNPAIRED,
          message: "Roblox unpaired Tokio. Pair it again on Games.",
        }),
      ]);
    });

    it("warns at most once a minute that the player isn't in a Roblox game, per game", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      vi.useFakeTimers();
      const runner = { ...action, edition: "runner" as const };
      const offline = { offline: true, message: "Join the Runner first." };

      fail(runner, offline);
      fail({ ...runner, id: "action-2" }, offline);
      fail(action, offline);

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_NOT_CONNECTED,
          message:
            "You're not in Runner on Roblox, so the Follow action didn't run.",
        }),
        expect.objectContaining({ code: FEEDBACK_CODES.GAME_NOT_CONNECTED }),
      ]);
      expect(logWarn.mock.calls[0]).toEqual([
        "<Games> The Follow action didn't run, the player isn't in the runner game.",
        "games.log",
      ]);
    });

    it("names the Roblox game a step failed in, logging the result in English", async () => {
      const s = await live();
      setLanguage("es-419");
      const fail = s.gamesService.onError.mock.calls[0][0];

      fail(
        { ...action, edition: "runner" },
        {
          offline: false,
          message: "El juego no tiene un modelo llamado Wall.",
          key: "roblox.result.unknown_model",
          params: { name: "Wall" },
        },
      );

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_COMMAND_FAILED,
          message:
            "Un paso de la acción “Seguir” falló en Runner: El juego no tiene un modelo llamado Wall.",
        }),
      ]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Games> A step of the Follow action failed -- The game has no model named Wall.",
          "games.log",
        ],
      ]);
    });

    it("warns at most once a minute that a mod game isn't connected, saying it connects by itself", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      vi.useFakeTimers();
      const playrooms = { ...action, edition: "playrooms" as const };
      const offline = { offline: true, message: "Start Playrooms first." };

      fail(playrooms, offline);
      fail({ ...playrooms, id: "action-2" }, offline);
      // Minecraft's has its own key
      fail(action, offline);

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_NOT_CONNECTED,
          message:
            "Playrooms isn't connected, so the Follow action didn't run. Start the game with its Tokio mod and it connects by itself.",
        }),
        expect.objectContaining({ code: FEEDBACK_CODES.GAME_NOT_CONNECTED }),
      ]);
      expect(logWarn.mock.calls[0]).toEqual([
        "<Games> The Follow action didn't run, Playrooms isn't connected.",
        "games.log",
      ]);
    });

    it("names the mod game a step failed in, logging the code's text and the mod's detail in English", async () => {
      const s = await live();
      setLanguage("es-419");
      const fail = s.gamesService.onError.mock.calls[0][0];
      const playrooms = { ...action, edition: "playrooms" as const };

      fail(playrooms, {
        offline: false,
        message: "Todavía no estás en una partida.",
        key: "main.mods.notInGame",
        detail: "BallService missing",
      });
      fail(playrooms, { offline: false, full: true, message: "100 runs." });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_COMMAND_FAILED,
          message:
            "Un paso de la acción “Seguir” falló en Playrooms: Todavía no estás en una partida.",
        }),
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_BACKLOG_FULL,
          message:
            "La acción “Seguir” tiene 100 ejecuciones en espera, así que las nuevas se omiten hasta que Playrooms se ponga al día.",
        }),
      ]);
      expect(logWarn.mock.calls[0]).toEqual([
        "<Games> A step of the Follow action failed in Playrooms -- You're not in a game yet. (BallService missing)",
        "games.log",
      ]);
    });

    it("pushes each status change with the settings, while the window is open", async () => {
      const s = await live();
      const status: GamesStatus = gamesStatus({
        minecraft: { state: "connected" },
      });

      s.gamesService.onStatus.mock.calls[0][0](status);
      s.h.win.close();
      s.gamesService.onStatus.mock.calls[0][0](status);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        { success: true, data: { settings: s.settings.games, status } },
      ]);
    });

    it("warns at most once a minute that Minecraft isn't connected, logging each notice", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      vi.useFakeTimers();
      const offline = { offline: true, message: "Not connected." };

      fail(action, offline);
      fail({ ...action, id: "action-2" }, offline);
      vi.advanceTimersByTime(59_999);
      fail(action, offline);

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "games",
          code: FEEDBACK_CODES.GAME_NOT_CONNECTED,
          message:
            "Minecraft Bedrock Edition isn't connected, so the Follow action didn't run. Type the /connect command from Games in the game's chat.",
        }),
      ]);
      vi.advanceTimersByTime(1);
      fail(action, offline);
      expect(s.h.notices).toHaveLength(2);
      const logged = [
        "<Games> The Follow action didn't run, Minecraft Bedrock Edition isn't connected.",
        "games.log",
      ];
      expect(logWarn.mock.calls).toEqual([logged, logged]);
    });

    it("tells how Java Edition connects when its action didn't run", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];

      fail(
        { ...action, edition: "java" },
        { offline: true, message: "Connect Minecraft Java Edition first." },
      );

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.GAME_NOT_CONNECTED,
          message:
            "Minecraft Java Edition isn't connected, so the Follow action didn't run. Type the /tokio connect command from Games in the game's chat.",
        }),
      ]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Games> The Follow action didn't run, Minecraft Java Edition isn't connected.",
          "games.log",
        ],
      ]);
    });

    it("warns about each action's refused command at most once every 30 seconds", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      vi.useFakeTimers();
      const refused = { offline: false, message: "Syntax error" };

      fail(action, refused);
      fail(action, refused);
      fail({ ...action, id: "action-2" }, refused);
      vi.advanceTimersByTime(30_000);
      fail(action, refused);

      const notice = expect.objectContaining({
        level: "warning",
        source: "games",
        code: FEEDBACK_CODES.GAME_COMMAND_FAILED,
        message:
          "A command of the Follow action failed in Minecraft: Syntax error",
      });
      expect(s.h.notices).toEqual([notice, notice, notice]);
      const logged = [
        "<Games> A command of the Follow action failed -- Syntax error",
        "games.log",
      ];
      expect(logWarn.mock.calls).toEqual([logged, logged, logged]);
    });

    it("logs Minecraft's reply without the command it quotes", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      const message = `Syntax error: Unexpected "Cat": at "give Mia >>Cat<<"`;

      fail(action, { offline: false, message });

      expect(s.h.notices).toEqual([
        expect.objectContaining({ message: expect.stringContaining(message) }),
      ]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Games> A command of the Follow action failed -- Syntax error: Unexpected …",
          "games.log",
        ],
      ]);
    });

    it("logs Tokio's own failure of a command in English", async () => {
      setLanguage("es-419");
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];

      fail(action, {
        offline: false,
        message: "Minecraft no respondió.",
        key: "main.minecraft.noAnswer",
      });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          message: expect.stringContaining("Minecraft no respondió."),
        }),
      ]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Games> A command of the Follow action failed -- Minecraft didn't answer.",
          "games.log",
        ],
      ]);
    });

    it("warns that an action's backlog is full at most once every 30 seconds", async () => {
      const s = await live();
      const fail = s.gamesService.onError.mock.calls[0][0];
      vi.useFakeTimers();
      const full = { offline: false, full: true, message: "100 runs." };

      fail(action, full);
      fail(action, full);
      fail({ ...action, id: "action-2" }, full);
      vi.advanceTimersByTime(29_999);
      fail(action, full);
      expect(s.h.notices).toHaveLength(2);
      vi.advanceTimersByTime(1);
      fail(action, full);

      const notice = expect.objectContaining({
        level: "warning",
        source: "games",
        code: FEEDBACK_CODES.GAME_BACKLOG_FULL,
        message:
          "The Follow action has 100 runs waiting, so new ones are skipped until Minecraft catches up.",
      });
      expect(s.h.notices).toEqual([notice, notice, notice]);
      const logged = [
        "<Games> The Follow action has 100 runs waiting, new ones are skipped.",
        "games.log",
      ];
      expect(logWarn.mock.calls).toEqual([logged, logged, logged]);
    });

    describe("overlay", () => {
      // A Rose action, whose row shows TikTok's picture over the custom one
      const roseAction: GameAction = {
        ...action,
        trigger: { ...action.trigger, type: TOKIO_EVENTS.GIFT, gifts: [5655] },
        overlay: {
          show: true,
          image: { name: "TNT", file: "my tnt.png" },
          picture: null,
          event: "",
          name: "Boom",
          column: 1,
        },
      };
      const withRose = (s: Setup) => {
        s.storeManagerService.getProfileData.mockResolvedValue({
          ...profile,
          games: { ...profile.games, actions: [roseAction] },
        });
        s.overlayService.getGifts.mockResolvedValue([rose]);
        s.overlayService.getCustomGifts.mockResolvedValue([
          { ...rose, img: "custom-rose.png" },
        ]);
      };

      it("sends the actions and look to the games overlay when it connects", async () => {
        const s = await live();
        withRose(s);
        s.serverService.sendToClient.mockClear();
        const connected = s.serverService.onConnect.mock.calls.map(
          ([listener]) => listener,
        );

        for (const listener of connected) listener("timer");
        s.serverService.sendToClient.mockClear();
        for (const listener of connected) listener("games");

        // The fans go to every overlay that connects
        await vi.waitFor(() => {
          expect(gamesSent(s, "tokio:games")).toEqual([
            {
              look: profile.games.overlay,
              looks: {
                runner: profile.games.overlay,
                playrooms: profile.games.overlay,
                ballpicker: profile.games.overlay,
                peak: profile.games.overlay,
                onemillioncoins: profile.games.overlay,
                shredabillion: profile.games.overlay,
                quadrillioncarrots: profile.games.overlay,
                drinktheocean: profile.games.overlay,
                howtofish: profile.games.overlay,
              },
              rows: [
                {
                  id: "action-1",
                  game: "minecraft",
                  pictures: ["rose.png"],
                  event: "Rose",
                  withText: false,
                  eventCount: "",
                  image: "/games/minecraft/pictures/my%20tnt.png",
                  name: "Boom",
                  count: "",
                  timed: false,
                  column: 1,
                },
              ],
            },
          ]);
        });
      });

      it("sends the games overlay again in a new language", async () => {
        const s = await live();
        s.storeManagerService.getProfileData.mockResolvedValue({
          ...profile,
          games: {
            ...profile.games,
            actions: [
              {
                ...roseAction,
                trigger: { ...roseAction.trigger, gifts: [] },
                overlay: { ...roseAction.overlay, event: "" },
              },
            ],
          },
        });
        s.serverService.sendToClient.mockClear();

        setLanguage("es-419");

        await vi.waitFor(() => {
          expect(s.serverService.sendToClient).toHaveBeenCalledWith(
            "games",
            expect.objectContaining({
              data: expect.objectContaining({
                rows: [expect.objectContaining({ event: "Cualquier regalo" })],
              }),
            }),
          );
        });
      });

      it("sends nothing to the timer's overlay", async () => {
        const s = await live();
        s.serverService.sendToClient.mockClear();
        const connected = s.serverService.onConnect.mock.calls.map(
          ([listener]) => listener,
        );

        for (const listener of connected) listener("timer");
        await flushPromises();

        expect(gamesSent(s, "tokio:games")).toEqual([]);
      });

      it("lights an action's row each time it runs", async () => {
        const s = await live();
        const run = s.gamesService.onRun.mock.calls[0][0];

        run(action);
        run(action);

        expect(gamesSent(s, "tokio:games:run")).toEqual([
          { id: "action-1" },
          { id: "action-1" },
        ]);
      });
    });
  });

  describe("studio", () => {
    const ID = "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f";
    const SOCKET = `studio:${ID}`;
    const element = (id: string, patch: object) =>
      StudioElementSchema.parse({
        id,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        kind: "shape",
        ...patch,
      });
    // One group holding the elements
    const itemsOf = (elements: ReturnType<typeof element>[]) => [
      StudioGroupSchema.parse({ kind: "group", id: "L1", elements }),
    ];
    const withOverlay = (
      s: Setup,
      elements: ReturnType<typeof element>[],
      counters: StudioOverlay["counters"] = [],
    ) => {
      s.studio.push({
        id: ID,
        name: "Main",
        size: "portrait",
        both_views: false,
        sound_view: "both",
        rulers: false,
        other_guides: { x: [], y: [], locked: false },
        guides: { x: [], y: [], locked: false },
        counters,
        items: itemsOf(elements),
      });
    };
    const chats = [
      {
        name: "chats",
        trigger: TriggerSchema.parse({ type: TOKIO_EVENTS.CHAT, gifts: [] }),
      },
    ];
    // What the studio overlay's page got of a kind of message, in order
    const studioSent = (s: Setup, type: string) =>
      s.serverService.sendToClient.mock.calls.flatMap(([id, message]) =>
        id === SOCKET && message.type === type ? [message.data] : [],
      );
    const texts = (s: Setup) =>
      studioSent(s, "tokio:studio").map(
        (data: any) =>
          data.view?.layers.flatMap((l: any) =>
            l.elements.map((e: any) => e.text),
          ) ?? null,
      );
    const connect = (s: Setup, id: string) => {
      for (const [listener] of s.serverService.onConnect.mock.calls) {
        listener(id);
      }
    };

    it("sends a studio overlay's view when its page connects, null when it's gone", async () => {
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "Hi" })]);
      s.serverService.sendToClient.mockClear();

      connect(s, SOCKET);
      connect(s, "studio:gone");

      await vi.waitFor(() => expect(texts(s)).toEqual([["Hi"]]));
      expect(s.serverService.sendToClient).toHaveBeenCalledWith("studio:gone", {
        type: "tokio:studio",
        data: { view: null, other: null },
      });
    });

    it("plays a layer's react on its page, after the stats hold the event", async () => {
      const s = await live();
      withOverlay(s, [
        element("t", {
          kind: "text",
          when: "event",
          trigger: { type: TOKIO_EVENTS.LIKE, gifts: [] },
          likes_every: 1,
          text: "{username}: {likes}",
        }),
      ]);
      // The stats' listener comes first, as in the app

      s.conn.emit(TOKIO_EVENTS.LIKE, like(2500));

      expect(studioSent(s, "tokio:studio:react")).toEqual([
        {
          element: "t",
          text: "Viewer: 2.5K",
          like: true,
          turn: { id: expect.any(String), items: { t: 0 }, delay: 0 },
        },
      ]);
    });

    it("counts the likes TikTok shows only in its total", async () => {
      const s = await live();
      withOverlay(s, [
        element("t", {
          when: "animate",
          trigger: { type: TOKIO_EVENTS.LIKE, gifts: [] },
          likes_every: 100,
        }),
      ]);

      // Each names one like, while the LIVE gets 100 more
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1000));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1050));
      expect(studioSent(s, "tokio:studio:react")).toEqual([]);
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1099));

      expect(studioSent(s, "tokio:studio:react")).toHaveLength(1);
    });

    it("plays an emote layer on a chat, and a Music layer on a song change", async () => {
      const s = await live();
      withOverlay(s, [
        element("e", {
          when: "animate",
          trigger: { type: EMOTE_TRIGGER, gifts: [] },
        }),
        element("m", {
          when: "animate",
          trigger: { type: TOKIO_EVENTS.MUSIC_CHANGE, gifts: [] },
        }),
      ]);
      const songChange = s.musicService.onSongChange.mock.calls.at(-1)![0];

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("1")]));
      songChange([]);

      expect(studioSent(s, "tokio:studio:react")).toEqual([
        { element: "e" },
        { element: "m" },
      ]);
    });

    // The active profile picked its own alert for the box
    const picked = {
      type: "alert",
      id: "party",
      profiles: { "stream.json": "gifts" },
    };

    it("shows an embedded alert's media from the active profile's alert on Test", async () => {
      const s = await live();
      withOverlay(s, [
        element("a", { kind: "overlay", source: picked, when: "always" }),
      ]);
      const withMedia = structuredClone(profile);
      withMedia.alerts.items = [
        alert({
          id: "gifts",
          media: {
            name: "Clip",
            file: "clip.mp4",
            start: 0,
            end: null,
            duration: 5,
            volume: 70,
          },
        }),
      ];
      s.storeManagerService.getProfileData.mockResolvedValue(withMedia);
      const overlay = s.studio.find((o) => o.id === ID)!;

      s.studioService.test(overlay, () => SAMPLE_NUMBERS, ["tiktok"]);

      await vi.waitFor(() =>
        expect(studioSent(s, "tokio:studio:react")).toEqual([
          {
            element: "a",
            seconds: 5,
            media: {
              src: "/alerts/media/clip.mp4",
              kind: "video",
              duration: 5,
              volume: 70,
              start: 0,
              end: null,
            },
          },
        ]),
      );
    });

    it("brings an embedded alert in as its alert's media shows, for as long", async () => {
      const s = await live();
      withOverlay(s, [
        element("a", { kind: "overlay", source: picked, when: "event" }),
      ]);
      const [[shown]] = s.alertsService.onMediaShow.mock.calls;

      shown("gifts", {
        src: "/alerts/media/clip.mp4",
        kind: "video",
        duration: 4,
        volume: 70,
        start: 0,
        end: null,
      });

      expect(studioSent(s, "tokio:studio:react")).toEqual([
        { element: "a", seconds: 4 },
      ]);
    });

    describe("sound elements", () => {
      const voice = { engine: "edge", name: "Aria", lang: "en-US" };
      const tts = { voice, message: "Hi {username}", speed: 1, pitch: 1 };
      const message = element("m", {
        kind: "sound",
        when: "event",
        tts,
        trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
      });

      it("serves the sound library for them", async () => {
        const s = await live();

        expect(s.serverService.mount).toHaveBeenCalledWith(
          "alerts/sounds",
          expect.stringContaining("sounds"),
        );
      });

      it("speaks a message as a live alert and sends it to the page", async () => {
        const s = await live();
        withOverlay(s, [message]);

        s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

        await vi.waitFor(() =>
          expect(studioSent(s, "tokio:studio:react")).toEqual([
            { element: "m", speech: "AQI=" },
          ]),
        );
        expect(s.serverService.hasClient).toHaveBeenCalledWith(SOCKET);
        expect(s.alertsService.speak).toHaveBeenCalledWith(
          tts,
          { user },
          profile.tts,
          { live: true },
        );
      });

      it("makes a pop-up's message once a page takes it", async () => {
        const s = await live();
        withOverlay(s, [message, element("a", { when: "event" })]);
        s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

        await vi.waitFor(() =>
          expect(studioSent(s, "tokio:studio:react")).toHaveLength(2),
        );
        const [asked] = studioSent(s, "tokio:studio:react");
        expect(asked).toMatchObject({ element: "m", message: true });
        expect(s.alertsService.speak).not.toHaveBeenCalled();
        const [[heard]] = s.serverService.onStudioMessage.mock.calls;
        const turn =
          asked && typeof asked === "object" && "turn" in asked
            ? asked.turn
            : null;
        const answer = {
          element: "m",
          turn: turn && typeof turn === "object" && "id" in turn && turn.id,
          taken: true,
        };
        // Anything else a client sends is dropped
        for (const text of ["", "{", "null", JSON.stringify({ data: answer })])
          heard(SOCKET, text);
        expect(s.alertsService.speak).not.toHaveBeenCalled();

        heard(
          SOCKET,
          JSON.stringify({ type: "tokio:studio:turn", data: answer }),
        );
        await vi.waitFor(() =>
          expect(s.alertsService.speak).toHaveBeenCalledOnce(),
        );
      });

      it("makes none for a viewer on the TTS block list", async () => {
        const s = await live();
        withOverlay(s, [message]);
        const blocking = structuredClone(profile);
        blocking.tts.permissions.list = {
          ...blocking.tts.permissions.list,
          enabled: true,
          black: ["viewer"],
        };
        s.storeManagerService.getProfileData.mockResolvedValue(blocking);

        s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
        await vi.waitFor(() =>
          expect(s.storeManagerService.getProfileData).toHaveBeenCalled(),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(s.alertsService.speak).not.toHaveBeenCalled();
        expect(studioSent(s, "tokio:studio:react")).toEqual([]);
        expect(noticesFor(s, FEEDBACK_CODES.STUDIO_FAILED)).toEqual([]);
      });

      it("warns once about a message that fails, logging it then", async () => {
        const s = await live();
        withOverlay(s, [message]);
        const logError = vi.spyOn(Logger, "error");
        s.alertsService.speak.mockResolvedValue({
          success: false,
          error: "offline",
        });

        s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
        await vi.waitFor(() =>
          expect(noticesFor(s, FEEDBACK_CODES.STUDIO_FAILED)).toHaveLength(1),
        );
        s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
        await vi.waitFor(() =>
          expect(s.alertsService.speak).toHaveBeenCalledTimes(2),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(noticesFor(s, FEEDBACK_CODES.STUDIO_FAILED)).toMatchObject([
          {
            message: 'Unable to speak a message in "Main". Try another voice.',
          },
        ]);
        expect(
          logError.mock.calls.filter(([line]) => line.startsWith("<Studio>")),
        ).toHaveLength(1);
      });
    });

    it("reports a layer that fails to react", async () => {
      const s = await live();
      vi.spyOn(s.studioService, "handle").mockImplementation(() => {
        throw new Error("boom");
      });

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      expect(noticesFor(s, FEEDBACK_CODES.STUDIO_FAILED)).toMatchObject([
        {
          message:
            "Unable to show the Follow event in your Overlay Studio overlays.",
        },
      ]);
    });

    it("sends the live numbers again, throttled, only to overlays that show one", async () => {
      vi.useFakeTimers();
      const s = await live();
      withOverlay(s, [
        element("t", { kind: "text", text: "{viewers} watching" }),
      ]);
      s.studio.push({
        id: "7a2e3d2f-5c6b-4d4e-8f9a-1b2c3d4e5f60",
        name: "Plain",
        size: "portrait",
        both_views: false,
        sound_view: "both",
        rulers: false,
        other_guides: { x: [], y: [], locked: false },
        guides: { x: [], y: [], locked: false },
        counters: [],
        items: itemsOf([element("p", { kind: "text", text: "Hi" })]),
      });
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(100, 10));
      await vi.advanceTimersByTimeAsync(0);
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(100, 11));
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(100, 12));
      await vi.advanceTimersByTimeAsync(0);
      expect(texts(s)).toEqual([["10 watching"]]);

      await vi.advanceTimersByTimeAsync(250);
      expect(texts(s)).toEqual([["10 watching"], ["12 watching"]]);
      // The plain overlay never gets one
      expect(
        s.serverService.sendToClient.mock.calls.every(
          ([id]) => id === SOCKET || !id.startsWith("studio:"),
        ),
      ).toBe(true);
    });

    it("sends the numbers again when the exchange rates load", async () => {
      vi.useFakeTimers();
      const s = await live();
      withOverlay(s, [
        element("t", { kind: "text", text: "{viewers} watching" }),
      ]);
      s.serverService.sendToClient.mockClear();

      for (const listener of s.rateListeners) listener();
      await vi.advanceTimersByTimeAsync(0);

      expect(texts(s)).toEqual([["0 watching"]]);
    });

    it("counts the session's followers while LIVE", async () => {
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{followers} new" })]);
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      await flushPromises();
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      await vi.waitFor(() => expect(texts(s)).toEqual([["1 new"]]));
    });

    it("sends a list again when this LIVE's top gifters change", async () => {
      const s = await live();
      withOverlay(s, [element("l", { kind: "list" })]);
      s.serverService.sendToClient.mockClear();
      s.historyService.topByPlatform.mockReturnValue({
        tiktok: [
          {
            userId: "1",
            username: "Ana",
            handle: "ana",
            picture: "",
            coins: 50,
            gifts: 1,
            giftSubs: 0,
            giftedAt: 0,
          },
        ],
      });

      for (const [listener] of s.historyService.onChange.mock.calls) listener();

      await vi.waitFor(() =>
        expect(
          studioSent(s, "tokio:studio").map(
            (data: any) => data.view.layers[0].elements[0].rows,
          ),
        ).toEqual([
          [{ picture: "", name: "Ana", text: "", icon: "", value: "50" }],
        ]),
      );
    });

    it("sends a counter's count on any trigger, from 0 on each LIVE", async () => {
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{chats}" })], chats);
      const startLive = vi.spyOn(s.studioService, "startLive");
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      expect(startLive).toHaveBeenCalled();
      await flushPromises();
      s.serverService.sendToClient.mockClear();

      // Chat isn't a number the LIVE keeps
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi"));
      await vi.waitFor(() => expect(texts(s)).toEqual([["1"]]));

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      await vi.waitFor(() => expect(texts(s)).toEqual([["1"], ["0"]]));
    });

    it("plays the goals reached before it sends the numbers", async () => {
      const s = await live();
      withOverlay(s, [
        element("t", {
          kind: "text",
          when: "animate",
          trigger: { type: GOAL_TRIGGER, number: "likes", goal: 1000 },
          text: "{likes}!",
        }),
      ]);
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.LIKE, like(1200));

      await vi.waitFor(() => expect(texts(s)).toEqual([["1.2K!"]]));
      const sent = s.serverService.sendToClient.mock.calls
        .filter(([id]) => id === SOCKET)
        .map(([, message]) => message.type);
      expect(sent).toEqual(["tokio:studio:react", "tokio:studio"]);
    });

    it("reports goals that fail, and still sends the numbers", async () => {
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{likes}" })]);
      vi.spyOn(s.studioService, "goals").mockImplementation(() => {
        throw new Error("boom");
      });
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.LIKE, like(10));

      await vi.waitFor(() => expect(texts(s)).toHaveLength(1));
      expect(noticesFor(s, FEEDBACK_CODES.STUDIO_FAILED)).toMatchObject([
        {
          message:
            "Unable to show the Goal reached event in your Overlay Studio overlays.",
        },
      ]);
    });

    it("sends {uptime} every second while LIVE, only where a text shows it", async () => {
      vi.useFakeTimers();
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{uptime}" })]);
      s.studio.push({
        ...s.studio[0],
        id: "7a2e3d2f-5c6b-4d4e-8f9a-1b2c3d4e5f60",
        items: itemsOf([element("p", { kind: "text", text: "{likes}" })]),
      });
      s.serverService.sendToClient.mockClear();

      await vi.advanceTimersByTimeAsync(3000);
      expect(s.serverService.sendToClient).not.toHaveBeenCalled();

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      await vi.advanceTimersByTimeAsync(0);
      s.serverService.sendToClient.mockClear();
      await vi.advanceTimersByTimeAsync(2000);
      expect(texts(s)).toEqual([["00:00:01"], ["00:00:02"]]);
      expect(
        s.serverService.sendToClient.mock.calls.every(([id]) => id === SOCKET),
      ).toBe(true);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });
      await vi.advanceTimersByTimeAsync(0);
      s.serverService.sendToClient.mockClear();
      // Each tick reads the start alone, never a copy of the whole session
      const copies = vi.spyOn(s.liveService, "getSession");
      await vi.advanceTimersByTimeAsync(3000);
      expect(texts(s)).toEqual([]);
      expect(copies).not.toHaveBeenCalled();
    });

    it("sends zeros when the LIVE ends, after any push waiting", async () => {
      vi.useFakeTimers();
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{likes}" })]);
      const clear = vi.spyOn(s.studioService, "clear");
      s.conn.emit(TOKIO_EVENTS.LIKE, like(2000));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(3000));
      await vi.advanceTimersByTimeAsync(0);
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });
      await vi.advanceTimersByTimeAsync(1000);

      expect(texts(s)).toEqual([["0"]]);
      expect(clear).toHaveBeenCalled();
    });

    it("has the overlays' pages drop what waits when the LIVE ends", async () => {
      const s = await live();
      withOverlay(s, []);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });

      expect(studioSent(s, "tokio:studio:clear")).toHaveLength(1);
    });

    it("draws an overlay again once its Test is over", async () => {
      vi.useFakeTimers();
      const s = await live();
      withOverlay(s, [
        element("t", { kind: "text", text: "{username}", when: "animate" }),
      ]);
      s.studioService.test(s.studio[0], () => SAMPLE_NUMBERS, ["tiktok"]);
      s.serverService.sendToClient.mockClear();

      await vi.advanceTimersByTimeAsync(7000);

      // Nobody followed yet: no made-up name stays
      expect(texts(s)).toEqual([[""]]);
    });

    it("empties the texts that named a song once none plays", async () => {
      const s = await live();
      withOverlay(s, [
        element("t", {
          kind: "text",
          text: "{song}",
          when: "animate",
          trigger: { type: TOKIO_EVENTS.MUSIC_CHANGE, gifts: [] },
        }),
      ]);
      const songs = generateEventSample(TOKIO_EVENTS.MUSIC_CHANGE).data;
      s.musicService.onSongChange.mock.calls.at(-1)![0](songs);
      expect(studioSent(s, "tokio:studio:react")).toEqual([
        { element: "t", text: expect.stringMatching(/\S/) },
      ]);
      s.serverService.sendToClient.mockClear();

      // One queued changes nothing while another plays
      s.music.emit(TOKIO_EVENTS.MUSIC_CHANGE, [{ ...songs[0], playing: true }]);
      await flushPromises();
      expect(texts(s)).toEqual([]);
      s.music.emit(TOKIO_EVENTS.MUSIC_CHANGE, []);

      await vi.waitFor(() => expect(texts(s)).toEqual([[""]]));
    });

    it("sends the views again once a custom gift is saved", async () => {
      const s = await live();
      withOverlay(s, [element("g", { kind: "gift", gift: lion.value })]);
      s.overlayService.recordGift.mockResolvedValue({
        success: true,
        data: [lion],
      });
      s.overlayService.getCustomGifts.mockResolvedValue([lion]);
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("6369", "Lion"));

      await vi.waitFor(() =>
        expect(studioSent(s, "tokio:studio")).toMatchObject([
          { view: { layers: [{ elements: [{ src: "lion.png" }] }] } },
        ]),
      );
    });

    it("keeps every live event under Node's 10 listeners", async () => {
      const s = await live();

      for (const event of Object.values(TOKIO_EVENTS)) {
        expect(s.conn.listeners(event)).toBeLessThanOrEqual(10);
      }
    });

    it("sends the views again in a new language", async () => {
      const s = await live();
      withOverlay(s, [element("t", { kind: "text", text: "{likes}" })]);
      s.stats.likes = 1500;
      s.serverService.sendToClient.mockClear();

      setLanguage("es-419");

      await vi.waitFor(() =>
        expect(texts(s)).toEqual([[formatStat(1500, "es-419").short]]),
      );
    });
  });

  describe("cameras", () => {
    const capture: CameraCapture = {
      id: "1",
      device: "",
      label: "",
      quality: "720p",
    };
    const cameras = (s: Setup, captures: CameraCapture[]) => {
      s.serverService.cameras.captures.mockReturnValue(captures);
      for (const [listener] of s.serverService.cameras.onChange.mock.calls) {
        listener();
      }
    };
    const keyframe = (s: Setup, id: string) => {
      for (const [listener] of s.serverService.cameras.onKeyframe.mock.calls) {
        listener(id);
      }
    };

    it("pushes the cameras to capture to the window", async () => {
      const s = await live();

      cameras(s, [capture]);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.CAMERAS)).toEqual([
        { captures: [capture] },
      ]);
    });

    it("pushes nothing to a closed window", async () => {
      const s = await live();
      s.h.win.close();

      expect(() => cameras(s, [])).not.toThrow();
      expect(() => keyframe(s, "1")).not.toThrow();
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CAMERAS)).toEqual([]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CAMERA_KEYFRAME)).toEqual([]);
    });

    it("asks the window for the keyframe a page waits for", async () => {
      const s = await live();

      keyframe(s, "1");

      expect(s.h.pushed(APP_EVENTS_RESPONSE.CAMERA_KEYFRAME)).toEqual([
        { id: "1" },
      ]);
    });

    it("asks macOS for the camera once, when one is first wanted", async () => {
      vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
      systemPreferences.getMediaAccessStatus.mockReturnValue("not-determined");
      const s = await live();

      cameras(s, []);
      expect(systemPreferences.askForMediaAccess).not.toHaveBeenCalled();
      cameras(s, [capture]);
      cameras(s, [capture]);

      expect(systemPreferences.askForMediaAccess).toHaveBeenCalledTimes(1);
      expect(systemPreferences.askForMediaAccess).toHaveBeenCalledWith(
        "camera",
      );
    });

    it("doesn't ask once the user decided, or on other systems", async () => {
      vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
      const s = await live();
      cameras(s, [capture]);

      vi.spyOn(process, "platform", "get").mockReturnValue("win32");
      systemPreferences.getMediaAccessStatus.mockReturnValue("not-determined");
      cameras(s, [capture]);

      expect(systemPreferences.askForMediaAccess).not.toHaveBeenCalled();
    });
  });

  describe("stats", () => {
    it("saves the viewers, views and likes", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(120, 8));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(42));

      expect(s.storeManagerService.updateLiveStats).toHaveBeenCalledWith({
        viewers: 8,
        views: 120,
      });
      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith({
        likes: 42,
      });
    });

    it("pushes views and likes at most every 250ms, with the latest values", async () => {
      vi.useFakeTimers();
      const s = await live();

      for (const n of [1, 2, 3]) {
        s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(n * 10, n));
        s.conn.emit(TOKIO_EVENTS.LIKE, like(n * 100));
      }
      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toEqual([
        { data: { views: 10, viewers: 1, platformViewers: {} } },
      ]);
      // On the views' beat
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES)).toEqual([]);

      vi.advanceTimersByTime(249);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toHaveLength(1);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES)).toEqual([]);

      vi.advanceTimersByTime(1);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toEqual([
        { data: { views: 10, viewers: 1, platformViewers: {} } },
        { data: { views: 30, viewers: 3, platformViewers: {} } },
      ]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES)).toEqual([{ likes: 300 }]);
    });

    it("pushes each platform's viewers with the room's, and keeps their minutes", async () => {
      vi.useFakeTimers({ now: 0 });
      const s = await live();
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      s.connectorService.viewers.mockReturnValue({ tiktok: 6, kick: 2 });

      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(100, 8));

      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toEqual([
        {
          data: {
            views: 100,
            viewers: 8,
            platformViewers: { tiktok: 6, kick: 2 },
          },
        },
      ]);
      expect(s.liveService.getSession()).toMatchObject({
        viewers: [8],
        platforms: { tiktok: { viewers: [6] }, kick: { viewers: [2] } },
      });
    });

    it("keeps the likes from going down until the LIVE disconnects", async () => {
      vi.useFakeTimers();
      const s = await live();
      const likes = () => s.h.pushed(APP_EVENTS_RESPONSE.LIKES).at(-1);

      s.conn.emit(TOKIO_EVENTS.LIKE, like(100));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(50));
      vi.advanceTimersByTime(250);

      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith({
        likes: 100,
      });
      expect(likes()).toEqual({ likes: 100 });

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      s.conn.emit(TOKIO_EVENTS.LIKE, like(50));
      vi.advanceTimersByTime(250);

      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith({
        likes: 50,
      });
      expect(likes()).toEqual({ likes: 50 });
    });

    it("counts the likes from 0 when TikTok comes back in a new room while the LIVE goes on", async () => {
      vi.useFakeTimers();
      const s = await live();
      const [changed] = s.connectorService.onPlatform.mock.calls[0];
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      s.conn.emit(TOKIO_EVENTS.LIKE, like(50_000));

      // Kick keeps the LIVE while TikTok's room ends and a new one starts
      changed("tiktok", "lost");
      changed("tiktok", "up");
      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith({
        likes: 0,
      });
      s.conn.emit(TOKIO_EVENTS.LIKE, like(120));
      vi.advanceTimersByTime(250);

      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith({
        likes: 120,
      });
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES).at(-1)).toEqual({
        likes: 120,
      });
    });

    it("doesn't push throttled views or likes to a closed window", async () => {
      vi.useFakeTimers();
      const s = await live();
      for (const n of [1, 2]) {
        s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(n * 10, n));
        s.conn.emit(TOKIO_EVENTS.LIKE, like(n * 100));
      }
      s.h.win.close();

      vi.advanceTimersByTime(250);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toHaveLength(1);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES)).toEqual([]);
    });
  });

  describe("live session", () => {
    const noTotals = {
      followers: 0,
      shares: 0,
      gifts: 0,
      coins: 0,
      kicks: 0,
      bits: 0,
      superChats: 0,
      giftSubs: 0,
    };
    // What the Home page got, oldest first
    const sessions = (s: Setup) =>
      s.h.pushed(APP_EVENTS_RESPONSE.LIVE_SESSION).map(({ data }) => data);
    const connect = (s: Setup) =>
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);

    it("starts the session when the LIVE connects", async () => {
      vi.useFakeTimers({ now: 5000 });
      const s = await live();

      connect(s);

      expect(sessions(s)).toEqual([
        {
          startedAt: 5000,
          totals: noTotals,
          activity: [],
          viewers: [],
          platforms: {},
          usd: 0,
        },
      ]);
    });

    describe("the platforms the LIVE is on", () => {
      const onLive = [
        { platform: "tiktok" as const, channel: "streamer" },
        { platform: "kick" as const, channel: "streamer" },
      ];
      const message = (platforms = onLive) => ({
        type: "tokio:live",
        data: { platforms },
      });
      const sentToAll = (s: Setup) =>
        s.serverService.sendToAll.mock.calls.filter(
          ([sent]) => sent.type === "tokio:live",
        );

      it("sends them to each overlay as it connects", async () => {
        const s = await live();
        s.connectorService.livePlatforms.mockReturnValue(onLive);
        s.serverService.sendToClient.mockClear();

        for (const [listener] of s.serverService.onConnect.mock.calls) {
          listener("gift-jar");
        }

        expect(
          s.serverService.sendToClient.mock.calls.filter(
            ([, sent]) => sent.type === "tokio:live",
          ),
        ).toEqual([["gift-jar", message()]]);
      });

      it("sends them to every overlay when the LIVE starts and ends", async () => {
        const s = await live();
        s.connectorService.livePlatforms.mockReturnValue(onLive);
        connect(s);
        expect(sentToAll(s)).toEqual([[message()]]);

        s.connectorService.livePlatforms.mockReturnValue([]);
        s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
        expect(sentToAll(s)).toEqual([[message()], [message([])]]);
      });

      it("sends them again when a platform comes up or goes down", async () => {
        const s = await live();
        const [changed] = s.connectorService.onPlatform.mock.calls[0];
        connect(s);
        s.serverService.sendToAll.mockClear();

        s.connectorService.livePlatforms.mockReturnValue(onLive);
        changed("kick", "up");
        s.connectorService.livePlatforms.mockReturnValue(onLive.slice(0, 1));
        changed("kick", "lost");

        expect(sentToAll(s)).toEqual([
          [message()],
          [message(onLive.slice(0, 1))],
        ]);
      });
    });

    it("pushes the LIVE's events at most every 250ms, with the latest session", async () => {
      vi.useFakeTimers();
      const s = await live();
      connect(s);

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("5655", "Rose"));
      expect(sessions(s)).toHaveLength(2);

      vi.advanceTimersByTime(250);
      expect(sessions(s)).toHaveLength(3);
      expect(sessions(s)[2]).toMatchObject({
        totals: { followers: 1, shares: 0, gifts: 1, coins: 1 },
        activity: [
          expect.objectContaining({ type: "gift" }),
          expect.objectContaining({ type: "chat", text: "hello" }),
          expect.objectContaining({ type: "follow" }),
        ],
      });
    });

    it("gives the connector the rates, so every Super Chat carries its dollars", async () => {
      const s = await live();
      expect(s.connectorService.setRates).toHaveBeenCalledWith(s.ratesService);
    });

    it("adds up the Super Chats in dollars, and pushes them again when the rates load", async () => {
      vi.useFakeTimers();
      const s = await live();
      connect(s);
      s.ratesService.toUsd.mockReturnValue(null);
      s.conn.emit(TOKIO_EVENTS.SUPER_CHAT, {
        user: { ...user, platform: "youtube" },
        amount: "€5.00",
        message: "",
        sticker: "",
      });
      vi.advanceTimersByTime(250);
      expect(sessions(s).at(-1)).toMatchObject({ usd: null });
      expect(s.ratesService.toUsd).toHaveBeenLastCalledWith({ EUR: 5 });

      s.ratesService.toUsd.mockReturnValue(5.75);
      for (const listener of s.rateListeners) listener();
      vi.advanceTimersByTime(250);

      expect(sessions(s).at(-1)).toMatchObject({ usd: 5.75 });
    });

    it("loads the exchange rates when YouTube is in the LIVE", async () => {
      const s = await live();
      const [changed] = s.connectorService.onPlatform.mock.calls[0];

      connect(s);
      changed("twitch", "up");
      expect(s.ratesService.refresh).not.toHaveBeenCalled();

      s.connectorService.status.mockReturnValue({ youtube: "connected" });
      connect(s);
      expect(s.ratesService.refresh).toHaveBeenCalledOnce();
      changed("youtube", "up");
      changed("youtube", "ended");
      expect(s.ratesService.refresh).toHaveBeenCalledTimes(2);
      expect(s.ratesService.setLogFile).toHaveBeenCalledWith(files.logs.system);
    });

    it("pushes nothing for events that don't change it", async () => {
      vi.useFakeTimers();
      const s = await live();
      connect(s);

      s.conn.emit(TOKIO_EVENTS.LIKE, like(5));
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(10, 1));
      vi.advanceTimersByTime(1000);

      expect(sessions(s)).toHaveLength(1);
    });

    it("pushes the session as each minute of viewers ends", async () => {
      vi.useFakeTimers({ now: 5000 });
      const s = await live();
      connect(s);
      const viewers = (n: number) =>
        s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(100, n));

      viewers(10);
      viewers(30);
      vi.advanceTimersByTime(60_000);
      expect(sessions(s)).toHaveLength(1);

      viewers(20);
      // On the viewers' beat
      vi.advanceTimersByTime(250);
      expect(sessions(s)).toHaveLength(2);
      vi.advanceTimersByTime(30_000);
      viewers(25);
      vi.advanceTimersByTime(30_000);
      viewers(15);
      vi.advanceTimersByTime(250);

      expect(sessions(s).map((session) => session.viewers)).toEqual([
        [],
        [30, 20],
        [30, 25, 15],
      ]);
    });

    it("keeps the kinds of events the saved feed shows", async () => {
      const s = setup();
      s.settings.activityFeed.tiktok.chat = false;
      await load(s);
      connect(s);

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hidden"));
      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      expect(sessions(s).at(-1)).toMatchObject({
        activity: [expect.objectContaining({ type: "follow" })],
      });
    });

    it("doesn't push the session to a closed window", async () => {
      vi.useFakeTimers();
      const s = await live();
      connect(s);
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("bye"));
      // Waits for the throttle
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("see you"));
      s.h.win.close();

      vi.advanceTimersByTime(250);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(sessions(s)).toHaveLength(2);
    });

    it("ends the session when the LIVE disconnects, keeping its feed", async () => {
      vi.useFakeTimers();
      const s = await live();
      connect(s);
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("bye"));
      // Waits for the throttle
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("see you"));

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      vi.advanceTimersByTime(1000);

      expect(sessions(s)).toHaveLength(3);
      expect(sessions(s)[2]).toMatchObject({
        startedAt: null,
        activity: [
          expect.objectContaining({ text: "see you" }),
          expect.objectContaining({ text: "bye" }),
        ],
      });
    });
  });

  describe("countdown timer", () => {
    // What the window and the overlay got, oldest first
    const windowPushes = (s: Setup) => s.h.pushed(APP_EVENTS_RESPONSE.TIMER);
    const overlayPushes = (s: Setup) =>
      s.serverService.sendToClient.mock.calls
        .filter(([id]) => id === "timer")
        .map(([, payload]) => payload);
    const change = (s: Setup, deltaMs: number) =>
      s.timerService.onChange.mock.calls[0][0](deltaMs);
    const overlayState = (s: Setup, added: number) => ({
      type: "tokio:timer",
      data: {
        ...s.timer.state,
        added,
        multiplier: s.timer.settings.multiplier,
        look: s.timer.settings.look,
        language: "en",
        triggers: [],
      },
    });

    it.each(TIMER_EVENTS)("passes %s to the timer", async (event) => {
      const s = await live();
      const { data } = generateEventSample(event);

      emitLive(s.conn, event, data);

      expect(s.timerService.handle).toHaveBeenCalledExactlyOnceWith(
        event,
        data,
      );
    });

    it("pushes its changes at most every 250ms, summing the time added", async () => {
      vi.useFakeTimers();
      const s = await live();
      s.serverService.sendToClient.mockClear();
      s.h.win.webContents.send.mockClear();

      change(s, 30_000);
      change(s, 10_000);
      change(s, 0);
      change(s, 5_000);
      expect(windowPushes(s)).toHaveLength(1);

      s.timer.state = { status: "stopped", remaining: 0 };
      vi.advanceTimersByTime(250);

      const data = (added: number) => ({ ...s.timer, added });
      expect(windowPushes(s)).toEqual([
        { success: true, data: { ...data(30_000), state: expect.anything() } },
        { success: true, data: data(15_000) },
      ]);
      expect(overlayPushes(s)).toEqual([
        expect.objectContaining({ type: "tokio:timer" }),
        overlayState(s, 15_000),
      ]);
    });

    it("doesn't push to a closed window, but still to the overlay", async () => {
      const s = await live();
      s.serverService.sendToClient.mockClear();
      s.h.win.webContents.send.mockClear();
      s.h.win.close();

      change(s, 1000);

      expect(windowPushes(s)).toEqual([]);
      expect(overlayPushes(s)).toEqual([overlayState(s, 1000)]);
    });

    it("sends the carousel's triggers to the overlay while it's on", async () => {
      const s = await live();
      s.timer.settings.look.show_triggers = true;
      s.serverService.sendToClient.mockClear();

      change(s, 0);

      const triggers = timerTriggers(s.timer.settings, "en");
      expect(triggers).toContainEqual({ label: "Follow", value: "+30s" });
      expect(overlayPushes(s)).toEqual([
        expect.objectContaining({
          data: expect.objectContaining({ triggers }),
        }),
      ]);
    });

    it("lists in the carousel only what the profile's platforms send", async () => {
      const s = await live();
      s.timer.settings.look.show_triggers = true;
      s.timer.settings.seconds.bit = 1;
      s.timerService.platforms.mockReturnValue(["twitch"]);
      s.serverService.sendToClient.mockClear();

      change(s, 0);

      const triggers = timerTriggers(s.timer.settings, "en", ["twitch"]);
      expect(triggers).toContainEqual({ label: "1 Bit", value: "+1s" });
      expect(triggers).not.toContainEqual(
        expect.objectContaining({ label: "Share" }),
      );
      expect(overlayPushes(s)).toEqual([
        expect.objectContaining({
          data: expect.objectContaining({ triggers }),
        }),
      ]);
    });

    it("sends the carousel to the overlay again in a new language", async () => {
      const s = await live();
      s.timer.settings.look.show_triggers = true;
      s.serverService.sendToClient.mockClear();

      setLanguage("es-419");

      expect(overlayPushes(s)).toEqual([
        expect.objectContaining({
          data: expect.objectContaining({
            language: "es-419",
            triggers: timerTriggers(s.timer.settings, "es-419"),
          }),
        }),
      ]);
      expect(
        timerTriggers(s.timer.settings, "es-419").map((t) => t.label),
      ).toContain("Seguir");
    });

    it("sends the timer to its overlay when it connects", async () => {
      const s = await live();
      const connected = s.serverService.onConnect.mock.calls.map(
        ([listener]) => listener,
      );
      s.serverService.sendToClient.mockClear();

      for (const listener of connected) listener("other");
      for (const listener of connected) listener("timer");

      expect(
        s.serverService.sendToClient.mock.calls.filter(
          ([, sent]) => sent.type === overlayState(s, 0).type,
        ),
      ).toEqual([["timer", overlayState(s, 0)]]);
    });

    it.each([true, false])(
      "tells the user when a disconnect paused it: %s",
      async (paused) => {
        const s = await live();
        s.timerService.disconnected.mockReturnValue(paused);

        s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

        expect(s.timerService.disconnected).toHaveBeenCalledOnce();
        expect(noticesFor(s, FEEDBACK_CODES.TIMER_PAUSED)).toEqual(
          paused
            ? [
                expect.objectContaining({
                  level: "info",
                  source: "system",
                  message:
                    "The countdown paused, since Tokio is no longer connected to the LIVE.",
                }),
              ]
            : [],
        );
      },
    );

    it("warns once in 30 s when it can't be saved", async () => {
      const s = await live();
      const failed = s.timerService.onSaveFailed.mock.calls[0][0];

      failed();
      failed();

      expect(noticesFor(s, FEEDBACK_CODES.TIMER_SAVE_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "system",
          message: "Unable to save the countdown.",
        }),
      ]);
    });

    it("loads the active profile's timer at startup, after the store", async () => {
      const s = setup();

      await load(s);

      expect(s.timerService.setLogFile).toHaveBeenCalledWith("system.log");
      expect(s.timerService.initialize).toHaveBeenCalledExactlyOnceWith({
        store: s.h.handler.storeManagerService,
      });
      expect(
        s.storeManagerService.initialize.mock.invocationCallOrder[0],
      ).toBeLessThan(s.timerService.initialize.mock.invocationCallOrder[0]);
      expect(s.timerService.load).toHaveBeenCalledExactlyOnceWith(
        profile.timer,
        "stream.json",
        profile.platforms,
      );
    });

    it("loads no timer when the profile didn't load", async () => {
      const s = setup();
      s.storeManagerService.getProfileData.mockResolvedValue(null);

      await load(s);

      expect(s.timerService.load).not.toHaveBeenCalled();
    });
  });

  describe("polls", () => {
    type PollInput = NonNullable<z.input<typeof PollsSettingsSchema>["poll"]>;
    const pollSettings = (poll: PollInput = {}) =>
      PollsSettingsSchema.parse({
        poll: {
          question: "Which game?",
          options: [{ text: "Minecraft" }, { text: "Roblox" }],
          seconds: 0,
          ...poll,
        },
      });
    const windowPushes = (s: Setup) => s.h.pushed(APP_EVENTS_RESPONSE.POLLS);
    const overlayPushes = (s: Setup) =>
      s.serverService.sendToClient.mock.calls
        .filter(
          ([id, payload]) => id === "polls" && payload.type === POLLS_MESSAGE,
        )
        .map(([, payload]) => payload);
    // What the overlay should get now, its gifts from the lists main keeps
    const expected = (s: Setup, lang = "en") => ({
      type: POLLS_MESSAGE,
      data: pollsView(s.pollsService.state(), s.pollsService.settings(), lang, {
        giftPicture: (id) =>
          [rose, lion].find((g) => g.value === id)?.img ?? "",
        platforms: profile.platforms,
      }),
    });
    // Past each throttle window, with setImmediate left real for flushPromises
    const started = async (poll: PollInput = {}) => {
      vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "performance"],
      });
      const s = await live();
      s.overlayService.getGifts.mockResolvedValue([rose]);
      s.overlayService.getCustomGifts.mockResolvedValue([lion]);
      s.pollsService.load(pollSettings(poll));
      expect(s.pollsService.startPoll(profile.platforms)).toEqual({
        success: true,
      });
      // The waiting push goes at 250 ms, and the window closes at 500
      await vi.advanceTimersByTimeAsync(500);
      await flushPromises();
      s.serverService.sendToClient.mockClear();
      s.h.win.webContents.send.mockClear();
      return s;
    };

    it("loads the active profile's settings at startup", async () => {
      const s = setup();
      const load = vi.spyOn(s.pollsService, "load");

      await s.h.invoke(init, APP_EVENTS.LOAD_APP);

      expect(load).toHaveBeenCalledExactlyOnceWith(profile.polls);
    });

    it("loads the active profile's winners at startup, and warns when they don't", async () => {
      const s = setup();
      const loadWinners = vi.spyOn(s.pollsService, "loadWinners");
      s.jsonManagerService.loadOr.mockResolvedValueOnce(null);

      await load(s);

      expect(s.jsonManagerService.loadOr).toHaveBeenCalledWith(
        expect.stringMatching(/winners[\\/]stream\.json$/),
        expect.anything(),
        { winners: [] },
      );
      expect(loadWinners).toHaveBeenCalledExactlyOnceWith("stream.json");
      expect(noticesFor(s, FEEDBACK_CODES.WINNERS_LOAD_FAILED)).toEqual([
        expect.objectContaining({ level: "warning" }),
      ]);
    });

    it("takes giveaway entries from chat and wheel spins from redeems", async () => {
      const s = await started();
      s.pollsService.setSettings(
        PollsSettingsSchema.parse({ wheel: { reward: "Spin" } }),
      );
      s.pollsService.openGiveaway();
      s.pollsService.showWheel();

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("!join"));
      s.conn.emit(TOKIO_EVENTS.REDEEM, {
        user: { ...user, platform: "twitch" },
        reward: { id: "r1", title: "spin", cost: 10 },
        input: "",
      });

      expect(s.pollsService.state()).toMatchObject({
        giveaway: { entrants: 1 },
        wheel: { spin: { via: "reward" } },
      });
    });

    it("pushes the profile's winners with what runs", async () => {
      const s = await started();
      await s.pollsService.loadWinners("stream.json");
      s.pollsService.openGiveaway();
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("!join"));
      await s.pollsService.drawGiveaway();

      await vi.advanceTimersByTimeAsync(250);
      await flushPromises();

      const [last] = windowPushes(s).slice(-1);
      expect(last).toMatchObject({
        success: true,
        data: { winners: [{ handle: user.handle, prize: "" }] },
      });
    });

    it("takes votes from chat and gifts", async () => {
      const s = await started({
        tiktok: {
          mode: "both",
          counts: "chosen",
          chosen: [{ gift: lion.value, votes: 3 }],
        },
      });
      const chatted = vi.spyOn(s.pollsService, "chat");
      const event = { user, gift: giftEvent(String(lion.value), "Lion").gift };

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("2"));
      s.conn.emit(TOKIO_EVENTS.GIFT, event);

      expect(chatted).toHaveBeenCalledExactlyOnceWith(chat("2"));
      expect(s.pollsService.state().poll?.options.map((o) => o.count)).toEqual([
        0, 4,
      ]);
    });

    it("takes votes from Bits, Kicks and Super Chats", async () => {
      const both = { mode: "both" } as const;
      const s = await started({ twitch: both, youtube: both, kick: both });
      const twitch = { ...user, platform: "twitch" as const };

      s.conn.emit(TOKIO_EVENTS.CHEER, { user: twitch, bits: 10, message: "" });
      s.conn.emit(TOKIO_EVENTS.KICKS, {
        user: { ...user, platform: "kick" },
        kicks: 20,
        message: "2",
      });
      s.conn.emit(TOKIO_EVENTS.SUPER_CHAT, {
        user: { ...user, platform: "youtube" },
        amount: "$1.00",
        message: "1",
        sticker: "",
        usd: 1,
      });
      // The Bits go to what the viewer typed, which is a vote too
      s.conn.emit(TOKIO_EVENTS.CHAT, { ...chat("2"), user: twitch });
      s.conn.emit(TOKIO_EVENTS.CHEER, { user: twitch, bits: 5, message: "" });

      expect(s.pollsService.state().poll?.options.map((o) => o.count)).toEqual([
        100, 26,
      ]);
    });

    it("pushes its changes at most every 250ms, read when they go", async () => {
      const s = await started();

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("1"));
      s.conn.emit(TOKIO_EVENTS.CHAT, {
        ...chat("2"),
        user: { ...user, handle: "b" },
      });
      s.conn.emit(TOKIO_EVENTS.CHAT, {
        ...chat("2"),
        user: { ...user, handle: "c" },
      });
      expect(windowPushes(s)).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(250);
      await flushPromises();

      const data = {
        settings: s.pollsService.settings(),
        state: s.pollsService.state(),
        winners: [],
      };
      expect(windowPushes(s)).toEqual([
        { success: true, data: expect.anything() },
        { success: true, data },
      ]);
      expect(data.state.poll?.options.map((o) => o.count)).toEqual([1, 2]);
      expect(overlayPushes(s)).toEqual([expect.anything(), expected(s)]);
    });

    it("sends the overlay its cards with the gifts' pictures", async () => {
      const s = await started({
        tiktok: { mode: "gifts" },
        options: [
          { text: "Rose", gifts: [{ gift: rose.value }] },
          { text: "Lion", gifts: [{ gift: lion.value }] },
        ],
      });
      const connected = s.serverService.onConnect.mock.calls.map(
        ([listener]) => listener,
      );

      for (const listener of connected) listener("other");
      for (const listener of connected) listener("polls");
      await flushPromises();

      expect(overlayPushes(s)).toEqual([expected(s)]);
      const [card] = expected(s).data.cards;
      expect(card.kind === "poll" && card.rows.map((r) => r.gifts)).toEqual([
        ["rose.png"],
        ["lion.png"],
      ]);
    });

    it("sends the overlay again in a new language", async () => {
      const s = await started();

      setLanguage("es-419");
      await flushPromises();

      expect(overlayPushes(s)).toEqual([expected(s, "es-419")]);
      expect(expected(s, "es-419").data.cards[0].help).toBe(
        "Escribe el número para votar",
      );
    });

    it("doesn't push to a closed window, but still to the overlay", async () => {
      const s = await started();
      s.h.win.close();

      s.pollsService.endPoll();
      await flushPromises();

      expect(windowPushes(s)).toEqual([]);
      expect(overlayPushes(s)).toEqual([expected(s)]);
    });

    it.each([
      TOKIO_EVENTS.CHAT,
      TOKIO_EVENTS.GIFT,
      TOKIO_EVENTS.CHEER,
      TOKIO_EVENTS.KICKS,
      TOKIO_EVENTS.SUPER_CHAT,
      TOKIO_EVENTS.REDEEM,
    ])("keeps %s's listeners where Node doesn't warn", async (event) => {
      const s = await live();

      // Plus ServerService's, whose initEvents is a stub here. Node warns
      // past 10.
      expect(s.conn.listeners(event) + 1).toBeLessThanOrEqual(10);
    });

    it("keeps running while Home is paused", async () => {
      const s = await started();
      s.controlsService.setPaused(true);

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("2"));

      expect(s.pollsService.state().poll?.options.map((o) => o.count)).toEqual([
        0, 1,
      ]);
    });

    it("forgets gift combos when the LIVE drops, as their ends may be lost", async () => {
      const s = await started({
        tiktok: {
          mode: "both",
          counts: "chosen",
          chosen: [{ gift: lion.value, votes: 1 }],
        },
      });
      const lionGift = giftEvent(String(lion.value), "Lion");
      const combo = (comboCount: number): GiftEvent => ({
        ...lionGift,
        gift: { ...lionGift.gift, repeatEnd: false, comboCount },
      });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("2"));

      s.conn.emit(TOKIO_EVENTS.GIFT, combo(10));
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      // A new combo in the next LIVE, its end before the drop never sent
      s.conn.emit(TOKIO_EVENTS.GIFT, combo(11));

      expect(s.pollsService.state().poll?.options.map((o) => o.count)).toEqual([
        0,
        1 + 10 + 11,
      ]);
    });
  });

  describe("YouTube's ad blocker", () => {
    it("gets ready at startup when the active profile blocks ads", async () => {
      const s = setup();
      const { music } = profile;
      s.storeManagerService.getProfileData.mockResolvedValue({
        ...profile,
        music: { ...music, provider: { ...music.provider, block_ads: true } },
      });

      await load(s);

      expect(s.musicService.setAdBlockFolder).toHaveBeenCalledExactlyOnceWith(
        "app/extra",
      );
      expect(s.musicService.prepareAdBlocker).toHaveBeenCalledOnce();
    });

    it("downloads nothing while the active profile plays Spotify", async () => {
      const s = setup();
      const { music } = profile;
      const provider = {
        ...music.provider,
        name: "Spotify" as const,
        block_ads: true,
      };
      s.storeManagerService.getProfileData.mockResolvedValue({
        ...profile,
        music: { ...music, provider },
      });

      await load(s);

      expect(s.musicService.prepareAdBlocker).not.toHaveBeenCalled();
    });

    it("waits for a connect when the profile doesn't block ads", async () => {
      const s = setup();

      await load(s);

      expect(s.musicService.prepareAdBlocker).not.toHaveBeenCalled();
    });
  });

  describe("fans", () => {
    const fan: Fan = {
      userId: "42",
      username: "Ana",
      handle: "ana",
      fanLevel: 12,
      fanBadge: "lv10.png",
      superfan: false,
      seenAt: 1000,
    };
    const message = (fans: Fan[]) => ({ type: "tokio:fans", data: { fans } });
    const change = (s: Setup) => s.fansService.onChange.mock.calls[0][0]();

    it.each(FAN_EVENTS)("records the viewer of %s", async (event) => {
      const s = await live();
      const { data } = generateEventSample(event);

      emitLive(s.conn, event, data);

      expect(s.fansService.record).toHaveBeenCalledExactlyOnceWith(
        data.user,
        event,
        "months" in data ? data.months : undefined,
      );
    });

    it("records a sub with its months", async () => {
      const s = await live();
      const { data } = generateEventSample(TOKIO_EVENTS.SUBSCRIBE);

      emitLive(s.conn, TOKIO_EVENTS.SUBSCRIBE, { ...data, months: 7 });

      expect(s.fansService.record).toHaveBeenCalledExactlyOnceWith(
        data.user,
        TOKIO_EVENTS.SUBSCRIBE,
        7,
      );
    });

    it("sends the fans to each overlay as it connects", async () => {
      const s = await live();
      s.fansService.list.mockReturnValue([fan]);
      s.serverService.sendToClient.mockClear();
      const connected = s.serverService.onConnect.mock.calls.map(
        ([listener]) => listener,
      );

      for (const listener of connected) listener("gift-jar");

      expect(
        s.serverService.sendToClient.mock.calls.filter(
          ([, sent]) => sent.type === "tokio:fans",
        ),
      ).toEqual([["gift-jar", message([fan])]]);
    });

    it("pushes their changes at most every 5 s, with the list when it goes", async () => {
      vi.useFakeTimers();
      const s = await live();

      change(s);
      s.fansService.list.mockReturnValue([fan]);
      change(s);
      change(s);
      expect(s.serverService.sendToAll.mock.calls).toEqual([[message([])]]);

      vi.advanceTimersByTime(5000);

      expect(s.serverService.sendToAll.mock.calls).toEqual([
        [message([])],
        [message([fan])],
      ]);
    });

    it("saves them when the connection stops, and every 30 s", async () => {
      vi.useFakeTimers();
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });
      expect(s.fansService.save).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(30_000);
      expect(s.fansService.save).toHaveBeenCalledTimes(2);
    });

    it("warns once in 30 s when they can't be saved", async () => {
      const s = await live();
      s.fansService.save.mockResolvedValue(false);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      await flushPromises();

      expect(s.fansService.save).toHaveBeenCalledTimes(2);
      expect(noticesFor(s, FEEDBACK_CODES.FANS_SAVE_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "overlays",
          message: "Unable to save the LIVE's fans.",
        }),
      ]);
    });

    it("loads the active profile's fans at startup, after the store", async () => {
      const s = setup();

      await load(s);

      expect(s.fansService.setLogFile).toHaveBeenCalledWith("system.log");
      expect(s.fansService.initialize).toHaveBeenCalledExactlyOnceWith({
        json: s.h.handler.jsonManagerService,
        folder: "app/fans",
      });
      expect(
        s.storeManagerService.initialize.mock.invocationCallOrder[0],
      ).toBeLessThan(s.fansService.initialize.mock.invocationCallOrder[0]);
      expect(s.fansService.load).toHaveBeenCalledExactlyOnceWith("stream.json");
    });

    it("warns once when the fans or the LIVE history don't load", async () => {
      const s = setup();
      s.fansService.load.mockResolvedValue(false);
      s.historyService.load.mockResolvedValue(false);

      await load(s);

      expect(noticesFor(s, FEEDBACK_CODES.FANS_LOAD_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          message:
            "Tokio couldn't load this profile's fans, so it won't record any until you restart Tokio or pick another profile.",
        }),
      ]);
      expect(noticesFor(s, FEEDBACK_CODES.HISTORY_LOAD_FAILED)).toEqual([
        expect.objectContaining({ level: "warning" }),
      ]);
    });

    it("loads the fans even when the profile didn't load", async () => {
      const s = setup();
      s.storeManagerService.getProfileData.mockResolvedValue(null);

      await load(s);

      expect(s.fansService.load).toHaveBeenCalledExactlyOnceWith("stream.json");
    });
  });

  describe("history", () => {
    const gifter: TopGifter = {
      userId: "42",
      username: "Ana",
      handle: "ana",
      picture: "ana.png",
      live: { coins: 5, gifts: 5 },
      allTime: { coins: 105, gifts: 6 },
      giftedAt: 1000,
    };
    // Ana's records in this LIVE, which Home gets
    const record: Gifter = {
      userId: "42",
      username: "Ana",
      handle: "ana",
      picture: "ana.png",
      coins: 5,
      gifts: 5,
      giftSubs: 0,
      giftedAt: 1000,
    };
    const top = (live: TopGifter[] = [], allTime: TopGifter[] = []) => ({
      live,
      allTime,
    });
    const message = (data = top()) => ({ type: "tokio:gifters", data });
    const change = (s: Setup) => s.historyService.onChange.mock.calls[0][0]();

    it("starts a LIVE on the connected username", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);

      expect(s.historyService.start).toHaveBeenCalledExactlyOnceWith(
        "streamer",
      );
    });

    it("tells the history each platform in the LIVE, the first one and those that come up later", async () => {
      const s = await live();
      s.connectorService.status.mockReturnValue({
        kick: "connected",
        twitch: "connecting",
      });

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      expect(s.historyService.join.mock.calls).toEqual([["kick"]]);
      expect(s.historyService.start).toHaveBeenCalledBefore(
        s.historyService.join,
      );

      const [changed] = s.connectorService.onPlatform.mock.calls[0];
      changed("twitch", "up");
      changed("youtube", "lost");
      expect(s.historyService.join.mock.calls).toEqual([["kick"], ["twitch"]]);
      expect(s.historyService.setRates).toHaveBeenCalledWith(s.ratesService);
    });

    it.each(HISTORY_EVENTS)("records %s", async (event) => {
      const s = await live();
      const { data } = generateEventSample(event);

      emitLive(s.conn, event, data);

      expect(s.historyService.record).toHaveBeenCalledExactlyOnceWith(
        event,
        data,
      );
    });

    it("ends the LIVE, pushes the LIVEs and saves when the connection stops", async () => {
      const s = await live();
      const history: LiveHistory = { lives: [], gifters: [], subGifters: [] };
      s.historyService.getHistory.mockReturnValue(history);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });

      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIVES)).toEqual([
        { data: history },
      ]);
      const [ended] = s.historyService.end.mock.invocationCallOrder;
      const [read] = s.historyService.getHistory.mock.invocationCallOrder;
      const [saved] = s.historyService.save.mock.invocationCallOrder;
      expect(ended).toBeLessThan(read);
      expect(read).toBeLessThan(saved);
    });

    it("still saves when the window closed", async () => {
      const s = await live();
      s.h.win.close();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIVES)).toEqual([]);
      expect(s.historyService.save).toHaveBeenCalledOnce();
    });

    it("sends the top gifters to each overlay as it connects", async () => {
      const s = await live();
      s.historyService.top.mockReturnValue(top([gifter], [gifter]));
      s.serverService.sendToClient.mockClear();
      const connected = s.serverService.onConnect.mock.calls.map(
        ([listener]) => listener,
      );

      for (const listener of connected) listener("gift-jar");

      expect(
        s.serverService.sendToClient.mock.calls.filter(
          ([, sent]) => sent.type === "tokio:gifters",
        ),
      ).toEqual([["gift-jar", message(top([gifter], [gifter]))]]);
    });

    it("pushes their changes at most every second, with the lists when it goes", async () => {
      vi.useFakeTimers();
      const s = await live();

      change(s);
      s.historyService.top.mockReturnValue(top([gifter]));
      s.historyService.topByPlatform.mockReturnValue({ tiktok: [record] });
      s.historyService.topSubGifters.mockReturnValue({ kick: [record] });
      change(s);
      change(s);
      expect(s.serverService.sendToAll.mock.calls).toEqual([[message()]]);

      vi.advanceTimersByTime(1000);

      expect(s.serverService.sendToAll.mock.calls).toEqual([
        [message()],
        [message(top([gifter]))],
      ]);
      // Home gets each platform's in this LIVE with each push, gifted subs
      // topped apart
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIVE_GIFTERS)).toEqual([
        { byPlatform: {}, subsByPlatform: {} },
        {
          byPlatform: { tiktok: [record] },
          subsByPlatform: { kick: [record] },
        },
      ]);
    });

    it("still pushes them to the overlays when the window closed", async () => {
      const s = await live();
      s.historyService.top.mockReturnValue(top([gifter]));
      s.h.win.close();

      change(s);

      expect(s.serverService.sendToAll).toHaveBeenCalledExactlyOnceWith(
        message(top([gifter])),
      );
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIVE_GIFTERS)).toEqual([]);
    });

    it("saves the LIVE in progress every 30 s", async () => {
      vi.useFakeTimers();
      const s = await live();

      vi.advanceTimersByTime(30_000);
      expect(s.historyService.save).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(30_000);
      expect(s.historyService.save).toHaveBeenCalledTimes(2);
    });

    it("warns once in 30 s when it can't be saved", async () => {
      const s = await live();
      s.historyService.save.mockResolvedValue(false);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      await flushPromises();

      expect(s.historyService.save).toHaveBeenCalledTimes(2);
      expect(noticesFor(s, FEEDBACK_CODES.HISTORY_SAVE_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "system",
          message: "Unable to save the LIVE history.",
        }),
      ]);
    });

    it("loads the active profile's history at startup, after the fans", async () => {
      const s = setup();

      await load(s);

      expect(s.historyService.setLogFile).toHaveBeenCalledWith("system.log");
      expect(s.historyService.initialize).toHaveBeenCalledExactlyOnceWith({
        json: s.h.handler.jsonManagerService,
        folder: "app/history",
      });
      expect(s.historyService.load).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
      );
      expect(s.fansService.load.mock.invocationCallOrder[0]).toBeLessThan(
        s.historyService.load.mock.invocationCallOrder[0],
      );
    });
  });

  describe("Home's pushes", () => {
    const { VIEWS, LIKES, LIVE_SESSION, LIVE_GIFTERS, CONNECTED } =
      APP_EVENTS_RESPONSE;
    const held: string[] = [VIEWS, LIKES, LIVE_SESSION, LIVE_GIFTERS];
    const channels = (s: Setup) =>
      s.h.win.webContents.send.mock.calls.map(([channel]) => channel);
    // The held ones since the last look
    const taken = (s: Setup) => {
      const sent = channels(s).filter((channel) => held.includes(channel));
      s.h.win.webContents.send.mockClear();
      return sent;
    };
    // A LIVE on, in a window that was shown
    const shown = async () => {
      vi.useFakeTimers();
      const s = await live();
      s.h.win.show();
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      taken(s);
      return s;
    };
    // Something for each of the four
    const change = (s: Setup, n: number) => {
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(n * 10, n));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(n * 100));
      s.conn.emit(TOKIO_EVENTS.CHAT, chat(`chat ${n}`));
      for (const [listener] of s.historyService.onChange.mock.calls) listener();
    };
    const session = (s: Setup) => s.h.pushed(LIVE_SESSION).at(-1)?.data;

    it("go out together, at most every 250ms, the gifters every second", async () => {
      const s = await shown();

      change(s, 1);
      expect(taken(s)).toEqual([VIEWS]);
      vi.advanceTimersByTime(249);
      expect(taken(s)).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(taken(s)).toEqual([LIKES, LIVE_SESSION, LIVE_GIFTERS]);

      const beats: string[][] = [];
      for (let n = 2; n < 6; n++) {
        change(s, n);
        expect(taken(s)).toEqual([]);
        vi.advanceTimersByTime(250);
        beats.push(taken(s).sort());
      }
      const three = [VIEWS, LIKES, LIVE_SESSION].sort();
      expect(beats).toEqual([three, three, three, [...held].sort()]);
    });

    it.each(["hide", "minimize"] as const)(
      "wait after a %s, then go once, as they are then",
      async (leave) => {
        const s = await shown();
        s.h.win[leave]();
        change(s, 1);
        vi.advanceTimersByTime(5000);
        change(s, 2);
        vi.advanceTimersByTime(5000);
        expect(taken(s)).toEqual([]);

        // What main holds changed with no push of its own
        s.connectorService.viewers.mockReturnValue({ kick: 2 });
        if (leave === "hide") s.h.win.show();
        else s.h.win.restore();

        expect(s.h.pushed(VIEWS)).toEqual([
          { data: { views: 20, viewers: 2, platformViewers: { kick: 2 } } },
        ]);
        expect(s.h.pushed(LIKES)).toEqual([{ likes: 200 }]);
        expect(session(s)?.activity).toMatchObject([
          { text: "chat 2" },
          { text: "chat 1" },
        ]);
        expect(taken(s).sort()).toEqual([...held].sort());
        vi.advanceTimersByTime(5000);
        expect(taken(s)).toEqual([]);
      },
    );

    it("keep one that waited for the beat as the window hid", async () => {
      const s = await shown();
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(2));
      s.h.win.hide();
      vi.advanceTimersByTime(5000);
      expect(s.h.pushed(LIKES)).toEqual([{ likes: 1 }]);

      s.h.win.show();

      expect(s.h.pushed(LIKES)).toEqual([{ likes: 1 }, { likes: 2 }]);
    });

    it("send only the ones that changed", async () => {
      const s = await shown();
      s.h.win.hide();
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1));

      s.h.win.show();

      expect(taken(s)).toEqual([LIKES]);
    });

    it("show a LIVE that ended while the window was hidden", async () => {
      const s = await shown();
      s.h.win.hide();
      change(s, 5);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      // Everything but the four still goes
      expect(channels(s)).toEqual(
        expect.arrayContaining([
          CONNECTED,
          APP_EVENTS_RESPONSE.TTS_CLEAR,
          APP_EVENTS_RESPONSE.ALERT_CLEAR,
          APP_EVENTS_RESPONSE.LIVES,
        ]),
      );
      expect(s.h.pushed(CONNECTED).at(-1)?.stats).toEqual(noLiveStats);
      expect(taken(s)).toEqual([]);

      s.h.win.show();

      // Its views and likes would show over the zeros
      expect(s.h.pushed(VIEWS)).toEqual([]);
      expect(s.h.pushed(LIKES)).toEqual([]);
      expect(session(s)).toMatchObject({
        startedAt: null,
        activity: [{ text: "chat 5" }],
      });
    });

    it("show the LIVE that started again while the window was hidden", async () => {
      const s = await shown();
      s.h.win.hide();
      change(s, 5);
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      vi.advanceTimersByTime(60_000);
      const startedAt = Date.now();
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      change(s, 1);
      expect(taken(s)).toEqual([]);

      s.h.win.show();

      expect(s.h.pushed(VIEWS)).toEqual([
        { data: { views: 10, viewers: 1, platformViewers: {} } },
      ]);
      expect(s.h.pushed(LIKES)).toEqual([{ likes: 100 }]);
      expect(s.h.pushed(LIVE_SESSION)).toHaveLength(1);
      expect(session(s)).toMatchObject({
        startedAt,
        activity: [{ text: "chat 1" }],
      });
    });

    it("leave the overlays' as they were while the window is hidden", async () => {
      const s = await shown();
      s.h.win.hide();
      s.serverService.sendToAll.mockClear();

      change(s, 1);
      change(s, 2);
      vi.advanceTimersByTime(1000);

      expect(
        s.serverService.sendToAll.mock.calls.filter(
          ([{ type }]) => type === "tokio:gifters",
        ),
      ).toHaveLength(2);
    });
  });

  describe("disconnect", () => {
    it("drops the stats still waiting to be pushed", async () => {
      vi.useFakeTimers();
      const s = await live();
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(10, 1));
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(20, 2));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(1));
      s.conn.emit(TOKIO_EVENTS.LIKE, like(2));

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      vi.advanceTimersByTime(1000);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.VIEWS)).toHaveLength(1);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.LIKES)).toEqual([]);
    });

    it("stops music requests, TTS and alerts, and resets the stats", async () => {
      const s = await live();
      s.conn.emit(TOKIO_EVENTS.ROOM_USER, roomUser(10, 1));

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(s.musicService.clearHandler).toHaveBeenCalledOnce();
      expect(s.ttsService.clearTalk).toHaveBeenCalledOnce();
      expect(s.alertsService.clear).toHaveBeenCalledOnce();
      expect(s.h.pushed(APP_EVENTS_RESPONSE.TTS_CLEAR)).toEqual([undefined]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.ALERT_CLEAR)).toEqual([undefined]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toEqual([
        {
          success: false,
          live: false,
          reconnecting: false,
          waiting: false,
          platforms: {},
          stats: noLiveStats,
        },
      ]);
      expect(s.storeManagerService.updateLiveStats).toHaveBeenLastCalledWith(
        noStats,
      );
    });

    it("still stops everything when the window is closed, pushing nothing", async () => {
      const s = await live();
      s.h.win.close();
      s.h.win.webContents.send.mockClear();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      expect(s.musicService.clearHandler).toHaveBeenCalledOnce();
      expect(s.ttsService.clearTalk).toHaveBeenCalledOnce();
      expect(s.alertsService.clear).toHaveBeenCalledOnce();
      expect(s.h.win.webContents.send).not.toHaveBeenCalled();
    });

    it("says when the LIVE has ended", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "info",
          source: "connector",
          code: FEEDBACK_CODES.LIVE_ENDED,
          message: "The LIVE has ended.",
        }),
      ]);
    });

    it("says when the connection was lost", async () => {
      const s = await live();

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "lost" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "connector",
          code: FEEDBACK_CODES.CONNECTION_LOST,
          message: "Unable to reconnect to the LIVE. Connect again from Home.",
        }),
      ]);
    });

    it("says when the connection was lost and it looks for the LIVE", async () => {
      const s = await live();
      s.connectorService.isConnected.mockReturnValue(true);
      s.connectorService.isWaiting.mockReturnValue(true);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "lost" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.CONNECTION_LOST,
          message:
            "Tokio lost the connection to the LIVE and will keep trying for 2 minutes.",
        }),
      ]);
      // Home shows Waiting for the LIVE, with the profile still locked
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toEqual([
        {
          success: true,
          live: false,
          reconnecting: false,
          waiting: true,
          platforms: {},
          stats: noLiveStats,
        },
      ]);
    });

    it("says when the LIVE ended while it reconnected and it looks for it", async () => {
      const s = await live();
      s.connectorService.isWaiting.mockReturnValue(true);

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "info",
          code: FEEDBACK_CODES.LIVE_ENDED,
          message:
            "The LIVE ended while Tokio was reconnecting. If it's back within 2 minutes, Tokio connects to it again.",
        }),
      ]);
    });

    it("says the LIVE ended, not TikTok's look, when another platform ended it", async () => {
      const s = await live();
      // TikTok dropped earlier and looks for its LIVE
      s.connectorService.isWaiting.mockReturnValue(true);
      s.connectorService.endedBy.mockReturnValue("kick");

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "ended" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.LIVE_ENDED,
          message: "The LIVE has ended.",
        }),
      ]);
    });

    it("says to sign in again when Twitch signing Tokio out ended the LIVE", async () => {
      const s = await live();
      s.connectorService.isWaiting.mockReturnValue(true);
      s.connectorService.endedBy.mockReturnValue("twitch");

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, { reason: "lost" });

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.CONNECTION_LOST,
          message:
            "Twitch signed Tokio out. Sign in with Twitch again in Settings.",
        }),
      ]);
    });

    it("warns when it stopped looking for the LIVE, and shows it offline", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];

      reconnect("stopped", "tiktok");

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "connector",
          code: FEEDBACK_CODES.RECONNECT_FAILED,
          message: "Unable to reconnect to the LIVE. Connect again from Home.",
        }),
      ]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toEqual([
        {
          success: false,
          live: false,
          reconnecting: false,
          waiting: false,
          platforms: {},
          stats: noLiveStats,
        },
      ]);
    });

    it("says while it reconnects, and once it's back, keeping the LIVE", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];
      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);
      s.connectorService.isConnected.mockReturnValue(true);
      s.connectorService.isReconnecting.mockReturnValue(true);

      reconnect("reconnecting", "tiktok");
      s.connectorService.isReconnecting.mockReturnValue(false);
      reconnect("reconnected", "tiktok");

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "connector",
          code: FEEDBACK_CODES.RECONNECTING,
          message: "The connection to the LIVE dropped. Reconnecting…",
        }),
        expect.objectContaining({
          level: "info",
          source: "connector",
          code: FEEDBACK_CODES.RECONNECTED,
          message: "Reconnected to the LIVE.",
        }),
      ]);
      // Home says Reconnecting… in place of the timer, then the LIVE again
      const state = {
        success: true,
        live: true,
        waiting: false,
        platforms: {},
        stats: noLiveStats,
      };
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toEqual([
        { ...state, reconnecting: true },
        { ...state, reconnecting: false },
      ]);
    });

    it("pushes nothing to a closed window while it reconnects", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];
      s.h.win.close();

      reconnect("reconnecting", "tiktok");

      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toEqual([]);
    });

    it("says it once while the connection keeps dropping", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];

      for (let i = 0; i < 3; i++) {
        reconnect("reconnecting", "tiktok");
        reconnect("reconnected", "tiktok");
      }

      expect(s.h.notices.map((n) => n.code)).toEqual([
        FEEDBACK_CODES.RECONNECTING,
        FEEDBACK_CODES.RECONNECTED,
      ]);
    });

    it("says it again every 30 seconds while it retries", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];
      vi.useFakeTimers();

      reconnect("reconnecting", "tiktok");
      reconnect("reconnected", "tiktok");
      vi.advanceTimersByTime(10_000);
      reconnect("reconnecting", "tiktok");
      vi.advanceTimersByTime(21_000);
      reconnect("reconnecting", "tiktok");

      expect(s.h.notices.map((n) => n.code)).toEqual([
        FEEDBACK_CODES.RECONNECTING,
        FEEDBACK_CODES.RECONNECTED,
        FEEDBACK_CODES.RECONNECTING,
      ]);
    });

    it("names the platform in its reconnect notices while others are on", async () => {
      const s = await live();
      const [reconnect] = s.connectorService.onReconnect.mock.calls[0];
      s.connectorService.status.mockReturnValue({
        tiktok: "reconnecting",
        twitch: "connected",
      });

      reconnect("reconnecting", "tiktok");
      // Its own key, so TikTok's doesn't hide it
      reconnect("reconnecting", "twitch");
      reconnect("reconnected", "tiktok");
      s.connectorService.status.mockReturnValue({ twitch: "connected" });
      reconnect("stopped", "tiktok");

      expect(s.h.notices.map((n) => n.message)).toEqual([
        "The connection to TikTok dropped. Reconnecting…",
        "The connection to Twitch dropped. Reconnecting…",
        "Reconnected to TikTok.",
        "Unable to reconnect to TikTok. Connect again from Home.",
      ]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toHaveLength(4);
    });

    it("says when a platform ends, is signed out, drops or stops while the LIVE goes on", async () => {
      const s = await live();
      const [changed] = s.connectorService.onPlatform.mock.calls[0];

      changed("twitch", "up");
      changed("twitch", "ended");
      changed("twitch", "lost");
      changed("twitch", "stopped");
      // TikTok looks for its LIVE again after an abnormal stop
      s.connectorService.status.mockReturnValue({ tiktok: "waiting" });
      changed("tiktok", "lost");
      changed("tiktok", "ended");

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "info",
          code: FEEDBACK_CODES.LIVE_ENDED,
          message: "The LIVE on Twitch has ended.",
        }),
        // Twitch's lost is always its sign-out
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.CONNECTION_LOST,
          message:
            "Twitch signed Tokio out. Sign in with Twitch again in Settings.",
        }),
        expect.objectContaining({
          level: "info",
          code: FEEDBACK_CODES.DISCONNECTED,
          message: "Disconnected from Twitch.",
        }),
        expect.objectContaining({
          message:
            "Tokio lost the connection to TikTok and will keep trying for 2 minutes.",
        }),
        expect.objectContaining({
          message:
            "The LIVE on TikTok ended while Tokio was reconnecting. If it's back within 2 minutes, Tokio connects to it again.",
        }),
      ]);
      // Up too, so Home shows it
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONNECTED)).toHaveLength(6);
      // The session goes on
      expect(s.alertsService.clear).not.toHaveBeenCalled();
    });

    it("saves each change to the Twitch account, warning when it can't", async () => {
      const s = await live();
      const [save] = s.connectorService.onTwitchAccount.mock.calls[0];
      const account = { id: "twitch:1", login: "mia", key: "token" };

      expect(await save(account)).toBe(true);
      expect(s.storeManagerService.updateTwitchAccount).toHaveBeenCalledWith(
        account,
      );
      expect(s.h.notices).toEqual([]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([]);

      s.storeManagerService.updateTwitchAccount.mockResolvedValue(false);
      expect(await save(account)).toBe(false);
      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.TWITCH_TOKEN_SAVE_FAILED,
        }),
      ]);
    });

    it("shows the Twitch account signed out once Twitch forgot it", async () => {
      const s = await live();
      const [save] = s.connectorService.onTwitchAccount.mock.calls[0];

      // Twitch revoked Tokio's access, or refused the refresh
      await save({ id: "", login: "", key: "" });

      expect(s.h.pushed(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: true, login: "" },
      ]);
    });

    it.each([undefined, {}])(
      "says it disconnected for any other reason (%o)",
      async (data) => {
        const s = await live();

        s.conn.emit(TOKIO_EVENTS.DISCONNECTED, data);

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            source: "connector",
            code: FEEDBACK_CODES.DISCONNECTED,
            message: "Disconnected from the LIVE.",
          }),
        ]);
      },
    );
  });

  describe("chat", () => {
    // What TTS got for the first chat
    async function talked(s: Setup) {
      await vi.waitFor(() => {
        expect(s.ttsService.talk).toHaveBeenCalled();
      });
      const [, , onAudio, onFailure] = s.ttsService.talk.mock.calls[0];
      if (!onAudio || !onFailure) throw new Error("TTS got no callbacks.");
      return { onAudio, onFailure };
    }

    it("reads chats aloud with the profile's TTS settings while TTS is on", async () => {
      const s = await live({ tts: true });
      const message = chat("hello there");

      s.conn.emit(TOKIO_EVENTS.CHAT, message);

      await talked(s);
      expect(s.ttsService.talk).toHaveBeenCalledExactlyOnceWith(
        message,
        profile.tts,
        expect.any(Function),
        expect.any(Function),
      );
      expect(s.ttsService.clearTalk).not.toHaveBeenCalled();
    });

    it("pushes the audio TTS made", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onAudio } = await talked(s);
      const audio = {
        id: 1,
        data: Buffer.from([7]),
        filters: profile.tts.filters,
        queueOptions: { gapTime: 2, maxQueueLength: 10 },
      };

      onAudio(audio);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.TTS_AUDIO)).toEqual([audio]);
    });

    it("pushes no TTS audio to a closed window", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onAudio } = await talked(s);
      s.h.win.close();

      onAudio({
        id: 1,
        data: Buffer.from([7]),
        filters: profile.tts.filters,
        queueOptions: { gapTime: 2, maxQueueLength: 10 },
      });

      expect(s.h.pushed(APP_EVENTS_RESPONSE.TTS_AUDIO)).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("reports TTS failures at most once every 30 seconds", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onFailure } = await talked(s);
      vi.useFakeTimers();
      const failure = expect.objectContaining({
        level: "error",
        source: "tts",
        code: FEEDBACK_CODES.TTS_GENERATION_FAILED,
        message:
          "Unable to generate TTS audio. Try another voice, or check its engine's key in Settings.",
      });

      onFailure();
      vi.advanceTimersByTime(29_999);
      onFailure();
      expect(s.h.notices).toEqual([failure]);

      vi.advanceTimersByTime(1);
      onFailure();
      expect(s.h.notices).toEqual([failure, failure]);
    });

    it("says why the engine refused, under the same key", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onFailure } = await talked(s);

      onFailure(new TTSRequestError("ElevenLabs", "x", "HTTP 402", 402));
      onFailure(new Error("Engine down"));

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          source: "tts",
          code: FEEDBACK_CODES.TTS_GENERATION_FAILED,
          message:
            "Your ElevenLabs account is out of credits. Add more on its website, or pick another voice.",
        }),
      ]);
    });

    it("leaves the TTS page's own failures their notice", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onFailure } = await talked(s);

      onFailure();
      s.h.handler.notifier.report({
        source: "tts",
        error: new Error("Engine down"),
        fallback: {
          code: FEEDBACK_CODES.TTS_GENERATION_FAILED,
          message: "Unable to test the voice.",
        },
      });

      expect(s.h.notices.map((n) => n.message)).toEqual([
        "Unable to generate TTS audio. Try another voice, or check its engine's key in Settings.",
        "Unable to test the voice.",
      ]);
    });

    it("logs a TTS failure once per notice", async () => {
      const s = await live({ tts: true });
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      const { onFailure } = await talked(s);
      vi.useFakeTimers();
      const error = new Error("Engine down");

      onFailure(error);
      onFailure(error);
      vi.advanceTimersByTime(30_000);
      onFailure(error);

      expect(s.h.notices).toHaveLength(2);
      const logged = [
        "<TTS> Unable to generate audio - Engine down",
        "tts.log",
        error,
      ];
      expect(logError.mock.calls).toEqual([logged, logged]);
    });

    it("stops reading chats while TTS is off", async () => {
      const s = await live({ tts: false });

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));

      await vi.waitFor(() => {
        expect(s.ttsService.clearTalk).toHaveBeenCalledOnce();
      });
      expect(s.ttsService.talk).not.toHaveBeenCalled();
    });

    it("passes chats to music requests while music is on and connected", async () => {
      const s = await live({ music: true });
      s.musicService.isActive.mockReturnValue(true);
      const message = chat("!play song");

      s.conn.emit(TOKIO_EVENTS.CHAT, message);

      await vi.waitFor(() => {
        expect(s.musicService.handle).toHaveBeenCalledExactlyOnceWith(
          message,
          profile.music,
          profile.connector.username,
        );
      });
      expect(s.musicService.clearHandler).not.toHaveBeenCalled();
    });

    it.each([
      { music: true, active: false },
      { music: false, active: true },
    ])(
      "stops music requests when music is on: $music, connected: $active",
      async ({ music, active }) => {
        const s = await live({ music });
        s.musicService.isActive.mockReturnValue(active);

        s.conn.emit(TOKIO_EVENTS.CHAT, chat("!play song"));

        await vi.waitFor(() => {
          expect(s.musicService.clearHandler).toHaveBeenCalledOnce();
        });
        expect(s.musicService.handle).not.toHaveBeenCalled();
      },
    );

    it("records the emotes of a chat and pushes the new list", async () => {
      const s = await live({ alerts: false });
      s.serverService.sendToClient.mockClear();
      const saved = [{ id: "wave", image: "wave.png" }];
      s.storeManagerService.recordEmotes.mockResolvedValue({
        success: true,
        data: saved,
      });
      const emotes = [emote("wave")];

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", emotes));

      expect(
        s.storeManagerService.recordEmotes,
      ).toHaveBeenCalledExactlyOnceWith(emotes, "stream.json");
      await vi.waitFor(() => {
        expect(s.h.pushed(APP_EVENTS_RESPONSE.EMOTES)).toEqual([
          { data: saved },
        ]);
      });
      // Its picture, for the games overlay's rows
      await vi.waitFor(() => {
        expect(gamesSent(s, "tokio:games")).toHaveLength(1);
      });
    });

    it("pushes nothing when the chat brought no new emotes", async () => {
      const s = await live({ alerts: false });
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("wave")]));

      expect(s.storeManagerService.recordEmotes).toHaveBeenCalledOnce();
      await flushPromises();
      expect(s.h.pushed(APP_EVENTS_RESPONSE.EMOTES)).toEqual([]);
      expect(gamesSent(s, "tokio:games")).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("saves a busy chat's emotes every 10 seconds, each once", async () => {
      const s = await live({ alerts: false });
      vi.useFakeTimers();
      const { recordEmotes } = s.storeManagerService;
      const say = (...ids: string[]) =>
        s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", ids.map(emote)));
      say("wave");
      say("heart", "fire");
      say("heart");
      await vi.advanceTimersByTimeAsync(9999);
      expect(recordEmotes).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(1);
      expect(recordEmotes).toHaveBeenCalledTimes(2);
      expect(recordEmotes).toHaveBeenLastCalledWith(
        [emote("heart"), emote("fire")],
        "stream.json",
      );
      // Nothing came since
      await vi.advanceTimersByTimeAsync(60_000);
      expect(recordEmotes).toHaveBeenCalledTimes(2);
    });

    it("saves the emotes left when the LIVE ends, to the profile they came on", async () => {
      const s = await live({ alerts: false });
      vi.useFakeTimers();
      const { recordEmotes } = s.storeManagerService;
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("wave")]));
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("heart")]));
      vi.spyOn(s.storeManagerService, "getActiveProfileFile").mockReturnValue(
        "other.json",
      );

      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      expect(recordEmotes).toHaveBeenCalledTimes(2);
      expect(recordEmotes).toHaveBeenLastCalledWith(
        [emote("heart")],
        "stream.json",
      );
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(recordEmotes).toHaveBeenCalledTimes(2);
    });

    it("warns when the emotes can't be saved, at most once every 30 seconds", async () => {
      const s = await live({ alerts: false });
      const warn = vi.spyOn(s.h.handler.notifier, "warn");
      s.storeManagerService.recordEmotes.mockResolvedValue({ success: false });

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("wave")]));
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("heart")]));
      // The LIVE's end saves the second
      s.conn.emit(TOKIO_EVENTS.DISCONNECTED, undefined);

      await vi.waitFor(() => {
        expect(warn).toHaveBeenCalledTimes(2);
      });
      expect(warn).toHaveBeenCalledWith(
        "alerts",
        FEEDBACK_CODES.EMOTES_SAVE_FAILED,
        "Unable to save the LIVE's new emotes.",
        { key: "emotes", windowMs: 30_000 },
      );
      expect(noticesFor(s, FEEDBACK_CODES.EMOTES_SAVE_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.EMOTES_SAVE_FAILED,
        }),
      ]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.EMOTES)).toEqual([]);
    });

    it("records the new emotes when the window is closed, sending only the games overlay", async () => {
      const s = await live({ alerts: false });
      s.serverService.sendToClient.mockClear();
      s.storeManagerService.recordEmotes.mockResolvedValue({
        success: true,
        data: [{ id: "wave", image: "wave.png" }],
      });
      s.h.win.close();

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hi", [emote("wave")]));

      expect(s.storeManagerService.recordEmotes).toHaveBeenCalledOnce();
      await vi.waitFor(() => {
        expect(gamesSent(s, "tokio:games")).toHaveLength(1);
      });
      expect(s.h.pushed(APP_EVENTS_RESPONSE.EMOTES)).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("records nothing for a chat without emotes", async () => {
      const s = await live({ alerts: false });

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("no emotes here"));

      expect(s.storeManagerService.recordEmotes).not.toHaveBeenCalled();
    });

    it("records the gifts viewers send and pushes the new custom gifts", async () => {
      const s = await live({ alerts: false });
      const custom = [{ value: 9, label: "Galaxy", img: "9.png", coins: 1 }];
      s.serverService.sendToClient.mockClear();
      s.overlayService.recordGift.mockResolvedValue({
        success: true,
        data: custom,
      });
      const sent = giftEvent("9", "Galaxy");

      s.conn.emit(TOKIO_EVENTS.GIFT, sent);

      expect(s.overlayService.recordGift).toHaveBeenCalledExactlyOnceWith(
        sent.gift,
      );
      await vi.waitFor(() => {
        expect(s.h.pushed(APP_EVENTS_RESPONSE.CUSTOM_GIFTS)).toEqual([
          { data: custom },
        ]);
      });
      // Its picture, for the games overlay's rows
      await vi.waitFor(() => {
        expect(gamesSent(s, "tokio:games")).toHaveLength(1);
      });
    });

    it("still sends the games overlay a new gift when the window is closed", async () => {
      const s = await live({ alerts: false });
      s.serverService.sendToClient.mockClear();
      s.overlayService.recordGift.mockResolvedValue({
        success: true,
        data: [{ value: 9, label: "Galaxy", img: "9.png", coins: 1 }],
      });
      s.h.win.close();

      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("9", "Galaxy"));

      await vi.waitFor(() => {
        expect(gamesSent(s, "tokio:games")).toHaveLength(1);
      });
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CUSTOM_GIFTS)).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("pushes nothing when a gift changed no custom gift", async () => {
      const s = await live({ alerts: false });
      s.serverService.sendToClient.mockClear();

      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("5655", "Rose"));

      expect(s.overlayService.recordGift).toHaveBeenCalledOnce();
      await flushPromises();
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CUSTOM_GIFTS)).toEqual([]);
      expect(gamesSent(s, "tokio:games")).toEqual([]);
      expect(s.h.notices).toEqual([]);
    });

    it("warns when the gifts can't be saved, at most once every 30 seconds", async () => {
      const s = await live({ alerts: false });
      const warn = vi.spyOn(s.h.handler.notifier, "warn");
      s.overlayService.recordGift.mockResolvedValue({ success: false });

      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("9", "Galaxy"));
      s.conn.emit(TOKIO_EVENTS.GIFT, giftEvent("8", "Comet"));

      await vi.waitFor(() => {
        expect(warn).toHaveBeenCalledTimes(2);
      });
      expect(warn).toHaveBeenCalledWith(
        "alerts",
        FEEDBACK_CODES.GIFTS_SAVE_FAILED,
        "Unable to save the LIVE's new gifts.",
        { key: "gifts", windowMs: 30_000 },
      );
      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.GIFTS_SAVE_FAILED,
        }),
      ]);
      expect(s.h.pushed(APP_EVENTS_RESPONSE.CUSTOM_GIFTS)).toEqual([]);
    });
  });

  describe("chat translation", () => {
    it("translates chat with the profile's commands, read when a message needs them", async () => {
      const s = await live();
      s.overlayService.chatCommands.mockReturnValue(["!socials"]);
      const stage = s.connectorService.setChatStage.mock.calls[0][0];
      const message = chat("hola");
      const reads = s.storeManagerService.getProfileData.mock.calls.length;

      expect(stage(message)).toBeNull();
      expect(s.storeManagerService.getProfileData).toHaveBeenCalledTimes(reads);

      const [given, commands] = s.translationService.forChat.mock.calls[0];
      expect(given).toBe(message);
      expect(await commands()).toEqual({
        trigger: "",
        commands: [
          ...Object.values(profile.music.controls)
            .filter((control) => control.enabled)
            .map((control) => control.command),
          "!socials",
        ],
        keywords: [],
      });
      expect(s.translationService.setLogFile).toHaveBeenCalledWith(
        "translation.log",
      );
    });

    it("warns once a while when Google fails, logging with the notice", async () => {
      const s = await live();
      const [onFailure] = s.translationService.onFailure.mock.calls[0];
      vi.useFakeTimers();
      const down = new TranslationError("Google down");
      const busy = new TranslationError("Google busy", 429);

      onFailure(down);
      onFailure(down);
      vi.advanceTimersByTime(30_000);
      onFailure(busy);

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.TRANSLATION_FAILED,
          source: "translation",
          level: "warning",
          message:
            "Google didn't answer, so chat stays untranslated for a minute.",
        }),
        expect.objectContaining({
          message:
            "Google is getting too many requests, so chat stays untranslated for a minute.",
        }),
      ]);
      expect(logWarn.mock.calls).toEqual([
        [
          "<Translation> Unable to translate chat - Google down",
          "translation.log",
        ],
        [
          "<Translation> Unable to translate chat - Google busy",
          "translation.log",
        ],
      ]);
    });
  });

  describe("music playback", () => {
    it("pushes the queue to the window as it changes", async () => {
      const s = await live();
      const { data: songs } = generateEventSample(TOKIO_EVENTS.MUSIC_CHANGE);

      s.music.emit(TOKIO_EVENTS.MUSIC_CHANGE, songs);
      s.h.win.close();
      s.music.emit(TOKIO_EVENTS.MUSIC_CHANGE, []);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.SONGS)).toEqual([{ data: songs }]);
    });

    it("warns when a song request couldn't be played", async () => {
      const s = await live();
      const [listener] = s.musicService.onPlaybackError.mock.calls[0];

      listener(new Error("unavailable"));

      expect(s.h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "music",
          code: FEEDBACK_CODES.MUSIC_PLAYBACK_FAILED,
          message: "A song request couldn't be played.",
        }),
      ]);
    });

    it("warns at most once every 30 seconds", async () => {
      const s = await live();
      const [listener] = s.musicService.onPlaybackError.mock.calls[0];
      vi.useFakeTimers();
      const failed = () => listener(new Error("unavailable"));
      const warned = () =>
        noticesFor(s, FEEDBACK_CODES.MUSIC_PLAYBACK_FAILED).length;

      failed();
      vi.advanceTimersByTime(29_999);
      failed();
      expect(warned()).toBe(1);

      vi.advanceTimersByTime(1);
      failed();
      expect(warned()).toBe(2);
    });

    it("logs a failed song request once per notice", async () => {
      const s = await live();
      const [listener] = s.musicService.onPlaybackError.mock.calls[0];
      vi.useFakeTimers();
      const error = new Error("unavailable");

      listener(error);
      listener(error);
      vi.advanceTimersByTime(30_000);
      listener(error);

      expect(noticesFor(s, FEEDBACK_CODES.MUSIC_PLAYBACK_FAILED)).toHaveLength(
        2,
      );
      const logged = [
        "<Music> Unable to play a requested song -- unavailable",
        "music.log",
        error,
      ];
      expect(logError.mock.calls).toEqual([logged, logged]);
    });
  });

  describe("live controls", () => {
    const sound = (id: string): AlertAudio => ({
      id,
      key: `${id}.mp3`,
      volume: 80,
      channel: "alerts",
      maxQueueLength: 100,
    });

    it("ignores chat while paused, keeping the song queue", async () => {
      const s = await live({ tts: true, music: false });
      s.controlsService.setPaused(true);

      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      await flushPromises();

      expect(s.ttsService.talk).not.toHaveBeenCalled();
      expect(s.musicService.handle).not.toHaveBeenCalled();
      expect(s.musicService.clearHandler).not.toHaveBeenCalled();
    });

    it("ignores alerts and game actions while paused, counting their streaks", async () => {
      const s = await live();
      s.controlsService.setPaused(true);

      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
      await flushPromises();

      expect(s.alertsService.handle).not.toHaveBeenCalled();
      expect(s.gamesService.handle).not.toHaveBeenCalled();
      expect(s.alertsService.skip).toHaveBeenCalledExactlyOnceWith(
        TOKIO_EVENTS.FOLLOW,
        { user },
      );
      expect(s.gamesService.skip).toHaveBeenCalledExactlyOnceWith(
        TOKIO_EVENTS.FOLLOW,
        { user },
      );
    });

    it("skips an event whose profile read ended after the pause came", async () => {
      const s = await live();
      // The alerts' read and the games'
      const reads: (() => void)[] = [];
      s.storeManagerService.getProfileData.mockImplementation(
        () => new Promise((resolve) => reads.push(() => resolve(profile))),
      );
      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });

      s.controlsService.setPaused(true);
      for (const read of reads) read();
      await flushPromises();

      expect(s.alertsService.handle).not.toHaveBeenCalled();
      expect(s.gamesService.handle).not.toHaveBeenCalled();
      expect(s.alertsService.skip).toHaveBeenCalled();
      expect(s.gamesService.skip).toHaveBeenCalled();
    });

    it("drops a spoken alert made after the pause came", async () => {
      const s = await live();
      let speak = (_audio: AlertAudio) => {};
      s.alertsService.handle.mockImplementation(async (_t, _p, _prof, play) => {
        speak = play;
      });
      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
      await vi.waitFor(() => expect(s.alertsService.handle).toHaveBeenCalled());

      s.controlsService.setPaused(true);
      speak(sound("spoken"));

      expect(s.h.pushed(APP_EVENTS_RESPONSE.ALERT_AUDIO)).toEqual([]);
      expect(s.controlsService.lastAlerts()).toEqual([]);
    });

    it("keeps each event's alerts for a replay, spoken ones made later too", async () => {
      const s = await live();
      const plays: ((audio: AlertAudio) => void)[] = [];
      s.alertsService.handle.mockImplementation(async (_t, _p, _prof, play) => {
        plays.push(play);
      });
      s.conn.emit(TOKIO_EVENTS.FOLLOW, { user });
      s.conn.emit(
        TOKIO_EVENTS.SHARE,
        generateEventSample(TOKIO_EVENTS.SHARE).data,
      );
      await vi.waitFor(() => expect(plays).toHaveLength(2));
      const [follow, share] = plays;

      follow(sound("follow"));
      share(sound("share"));
      // The follow's spoken message, made after the share's sound
      follow(sound("follow-spoken"));

      expect(s.controlsService.lastAlerts()).toEqual([sound("share")]);
      share(sound("share-spoken"));
      expect(s.controlsService.lastAlerts()).toEqual([
        sound("share"),
        sound("share-spoken"),
      ]);
    });

    it("clears the pause when a LIVE connects", async () => {
      const s = await live();
      s.controlsService.setPaused(true);

      s.conn.emit(TOKIO_EVENTS.CONNECTED, undefined);

      expect(s.controlsService.isPaused()).toBe(false);
    });

    it("pushes the state on every change, not to a closed window", async () => {
      const s = await live();

      s.controlsService.setPaused(true);
      s.controlsService.setPaused(false);
      s.h.win.close();
      s.controlsService.setPaused(true);

      expect(s.h.pushed(APP_EVENTS_RESPONSE.CONTROLS)).toEqual([
        { paused: true },
        { paused: false },
      ]);
    });

    it("applies the saved shortcuts on the first load, warning about taken ones", async () => {
      const s = setup();
      s.settings.shortcuts.skipSong = "F9";
      s.settings.shortcuts.pause = "F10";
      globalShortcut.take("F10");

      await load(s);
      await load(s);

      expect(globalShortcut.isRegistered("F9")).toBe(true);
      expect(globalShortcut.register).toHaveBeenCalledTimes(2);
      expect(noticesFor(s, FEEDBACK_CODES.SHORTCUT_TAKEN)).toEqual([
        expect.objectContaining({
          level: "warning",
          message: expect.stringContaining("Pause everything"),
        }),
      ]);
    });

    it("turns the shortcuts back on at every load", async () => {
      const s = setup();
      await load(s);
      globalShortcut.setSuspended(true);

      await load(s);

      expect(globalShortcut.isSuspended()).toBe(false);
    });
  });

  describe("GET_PROFILE", () => {
    it("answers with the active profile, its file and the list of profiles", async () => {
      const s = setup();

      await s.h.invoke(init, APP_EVENTS.GET_PROFILE);

      expect(s.h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([
        { success: true, profile, profiles, file: profiles[0].file },
      ]);
      expect(s.h.notices).toEqual([]);
    });

    it("reads the profile after the saves still writing", async () => {
      const s = setup();

      await s.h.invoke(init, APP_EVENTS.GET_PROFILE);

      expect(s.storeManagerService.getProfileData).toHaveBeenCalledWith({
        fresh: true,
      });
    });

    const failure = {
      code: FEEDBACK_CODES.PROFILE_LOAD_FAILED,
      message: "Unable to load the profile.",
    };

    it("fails when the profile is missing", async () => {
      const s = setup();
      s.storeManagerService.getProfileData.mockResolvedValue(null);

      await s.h.invoke(init, APP_EVENTS.GET_PROFILE);

      expect(s.h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([
        { success: false, error: failure },
      ]);
      expect(s.h.notices).toEqual([expect.objectContaining(failure)]);
    });
  });

  describe("LOAD_APP", () => {
    it("starts every log file with the run header, once per start", async () => {
      const run = vi.spyOn(Logger, "run").mockImplementation(() => {});
      const s = setup();

      await load(s);
      await load(s);

      expect(run).toHaveBeenCalledTimes(1);
      const [text, logFiles] = run.mock.calls[0];
      expect(text).toMatch(
        new RegExp(
          `^<System> Tokio 1\\.0\\.0 \\(dev\\) · ${process.platform} .+ ${process.arch} · Electron .+ · en · GMT.*$`,
        ),
      );
      expect(logFiles).toEqual(Object.values(files.logs));
    });

    it("turns on the detailed logs saved last time", async () => {
      const setDebug = vi.spyOn(Logger, "setDebug");
      const s = setup();
      s.settings.logs.debug = true;

      await load(s);

      expect(setDebug).toHaveBeenCalledWith(true);
    });

    it("shows the saved language from the store, before its reply on every load", async () => {
      const s = setup();
      s.settings.language = "es-419";

      await load(s);
      await load(s);

      const watched: string[] = [
        APP_EVENTS_RESPONSE.LANGUAGE,
        APP_EVENTS_RESPONSE.LOAD_APP,
      ];
      expect(language()).toBe("es-419");
      expect(
        s.h
          .sent()
          .map(([channel]) => channel)
          .filter((channel) => watched.includes(channel)),
      ).toEqual([
        APP_EVENTS_RESPONSE.LANGUAGE,
        APP_EVENTS_RESPONSE.LOAD_APP,
        APP_EVENTS_RESPONSE.LANGUAGE,
        APP_EVENTS_RESPONSE.LOAD_APP,
      ]);
      expect(s.h.replies(APP_EVENTS_RESPONSE.LANGUAGE)).toEqual([
        "es-419",
        "es-419",
      ]);
    });

    it("tells only the first load the version Tokio was updated from, and records the new one", async () => {
      const s = setup();
      s.settings.lastVersion = "0.9.0";

      await load(s);
      await load(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true, updatedFrom: "0.9.0" },
        { success: true },
      ]);
      expect(s.storeManagerService.updateSettings.mock.calls).toEqual([
        [{ lastVersion: "1.0.0" }],
      ]);
    });

    it('says an update from before Tokio kept its version came from ""', async () => {
      const s = setup();
      s.settings.lastVersion = "";

      await load(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true, updatedFrom: "" },
      ]);
    });

    it("records the version of a new store, and tells only its first load it's new for the welcome and the tour", async () => {
      const s = setup();
      s.settings.lastVersion = "";
      s.storeManagerService.wasRebuilt.mockReturnValue(true);

      await load(s);
      await load(s);

      // No updatedFrom: What's new doesn't open over the tour
      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true, newStore: true, welcome: true },
        { success: true },
      ]);
      expect(s.storeManagerService.updateSettings.mock.calls).toEqual([
        [{ lastVersion: "1.0.0" }],
      ]);
    });

    it.each<[string, Partial<Profile>]>([
      ["another platform", { platforms: ["tiktok", "kick"] }],
      ["a username", { connector: { username: "streamer" } }],
      ["a channel", { channels: { youtube: "@me" } }],
    ])(
      "gives a new store over a profile with %s only the tour",
      async (_what, saved) => {
        const s = setup();
        s.settings.lastVersion = "";
        s.storeManagerService.wasRebuilt.mockReturnValue(true);
        s.storeManagerService.getProfileData.mockResolvedValue({
          ...profile,
          ...saved,
        });

        await load(s);

        expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
          { success: true, newStore: true },
        ]);
      },
    );

    it("warns that a store that didn't load was reset, without the tour", async () => {
      const s = setup();
      s.settings.lastVersion = "";
      s.storeManagerService.wasRebuilt.mockReturnValue(true);
      s.storeManagerService.corruptedBackup.mockReturnValue(
        "app/tokio.corrupted-1.json",
      );

      await load(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
      ]);
      expect(noticesFor(s, FEEDBACK_CODES.SETTINGS_LOAD_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          message:
            "Tokio couldn't load its settings file, so it went back to the default settings. The old file is saved as app/tokio.corrupted-1.json.",
        }),
      ]);
    });

    it("writes nothing when Tokio runs as the version it last ran as", async () => {
      const s = setup();

      await load(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
      ]);
      expect(s.storeManagerService.updateSettings).not.toHaveBeenCalled();
    });

    it("says once when the update Tokio restarted for didn't install", async () => {
      const s = setup();
      s.settings.installingVersion = "2.0.0";
      const warn = vi.spyOn(Logger, "warn").mockImplementation(() => {});

      await load(s);
      await load(s);

      expect(warn.mock.calls).toEqual([
        [
          "<Updater> The update to 2.0.0 didn't install: Tokio is still on 1.0.0.",
          "system.log",
        ],
      ]);
      expect(noticesFor(s, FEEDBACK_CODES.UPDATE_NOT_INSTALLED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "system",
          message:
            "Tokio 2.0.0 didn't install. Download it from the title bar and run its installer yourself.",
        }),
      ]);
      expect(s.updaterService.markManual).toHaveBeenCalledExactlyOnceWith(
        "2.0.0",
      );
      expect(
        s.storeManagerService.updateSettings,
      ).toHaveBeenCalledExactlyOnceWith({ installingVersion: "" });
    });

    it.each(["1.0.0", "1.0.0-beta.2"])(
      "clears an update that installed, or a newer one put in by hand (%s), without a notice",
      async (installing) => {
        const s = setup();
        s.settings.installingVersion = installing;

        await load(s);

        expect(noticesFor(s, FEEDBACK_CODES.UPDATE_NOT_INSTALLED)).toEqual([]);
        expect(s.updaterService.markManual).not.toHaveBeenCalled();
        expect(
          s.storeManagerService.updateSettings,
        ).toHaveBeenCalledExactlyOnceWith({ installingVersion: "" });
      },
    );

    it("sets up the folders in the home folder and hands out the log files", async () => {
      const s = setup();
      app.getPath.mockImplementation((name) => `/users/${name}`);

      await load(s);

      expect(app.getPath).toHaveBeenCalledWith("home");
      expect(s.pathManagerService.initialize).toHaveBeenCalledWith(
        "/users/home",
        config.APP.folderName,
        expect.any(Function),
      );
      expect(s.connectorService.setLogFile).toHaveBeenCalledWith(
        "connector.log",
      );
      expect(s.ttsService.setLogFile).toHaveBeenCalledWith("tts.log");
      expect(s.serverService.setLogFile).toHaveBeenCalledWith("server.log");
      expect(s.overlayService.setLogFile).toHaveBeenCalledWith("overlays.log");
      // Why an overlay's YAML was refused
      expect(s.yamlManagerService.setLogFile).toHaveBeenCalledWith(
        "overlays.log",
      );
      expect(s.alertsService.setLogFile).toHaveBeenCalledWith("alerts.log");
      expect(s.musicService.setLogFile).toHaveBeenCalledWith("music.log");
      expect(s.gamesService.setLogFile).toHaveBeenCalledWith("games.log");
      for (const service of [
        s.urlManagerService,
        s.storeManagerService,
        s.jsonManagerService,
        s.licensesService,
        s.updaterService,
      ]) {
        expect(service.setLogFile).toHaveBeenCalledWith("system.log");
      }
      expect(s.alertsService.setSoundsFolder).toHaveBeenCalledWith(
        "app/sounds",
      );
      expect(s.alertsService.setSpeaker.mock.calls[0][0]).toBe(
        s.h.handler.ttsService,
      );
      // Each alert's overlay shows its media from the media folder.
      expect(s.alertsService.setMediaFolder).toHaveBeenCalledWith("app/media");
      expect(s.alertsService.setServer.mock.calls[0][0]).toBe(
        s.h.handler.serverService,
      );
      expect(s.serverService.mount).toHaveBeenCalledWith(
        "alerts/media",
        "app/media",
      );
      // The games overlay shows the Minecraft pictures from their folder
      expect(s.gamesService.setPicturesFolder).toHaveBeenCalledWith(
        "app/games/minecraft",
      );
      expect(s.serverService.mount).toHaveBeenCalledWith(
        "games/minecraft/pictures",
        "app/games/minecraft",
      );
    });

    it("initializes the store, the overlays and the server's events", async () => {
      const s = setup();
      const { handler } = s.h;

      await load(s);

      const [name, providers, json, paths] =
        s.storeManagerService.initialize.mock.calls[0];
      expect(name).toBe(config.DB.name);
      expect(providers.connector).toBe(handler.connectorService);
      expect(providers.tts).toBe(handler.ttsService);
      expect(json).toBe(handler.jsonManagerService);
      expect(paths).toBe(handler.pathManagerService);

      const [locations, services] = s.overlayService.initialize.mock.calls[0];
      expect(locations).toEqual({
        folder: "app/overlays",
        giftsFile: "extra/gifts.json",
        customGiftsFile: "extra/custom-gifts.json",
      });
      expect(services.yaml).toBe(handler.yamlManagerService);
      expect(services.json).toBe(handler.jsonManagerService);
      expect(services.server).toBe(handler.serverService);
      expect(services.store).toBe(handler.storeManagerService);

      const [connector, music] = s.serverService.initEvents.mock.calls[0];
      expect(connector).toBe(handler.connectorService);
      expect(music).toBe(handler.musicService);
      expect(s.storeManagerService.updateLiveStats).toHaveBeenCalledWith(
        noStats,
      );
    });

    describe("with gifts saved last time", () => {
      it("loads the overlays with them before asking TikTok", async () => {
        const s = setup();
        s.overlayService.getGifts.mockResolvedValue([lion]);

        await load(s);

        expect(s.overlayService.load).toHaveBeenCalledExactlyOnceWith([lion]);
        expect(s.overlayService.load.mock.invocationCallOrder[0]).toBeLessThan(
          s.connectorService.fetchGifts.mock.invocationCallOrder[0],
        );
        await vi.waitFor(() => {
          // None shown by Overlay Studio, to keep if TikTok dropped it
          expect(s.overlayService.refreshGifts).toHaveBeenCalledExactlyOnceWith(
            [rose],
            new Set(),
          );
        });
      });

      // Before, the server isn't listening yet: a games overlay gets the
      // saved gifts when it connects
      it("sends the games overlay again with the fresh gifts", async () => {
        const s = setup();
        s.overlayService.getGifts.mockResolvedValue([lion]);
        let refreshed!: () => void;
        s.overlayService.refreshGifts.mockReturnValue(
          new Promise<void>((resolve) => (refreshed = resolve)),
        );

        await load(s);

        expect(gamesSent(s, "tokio:games")).toEqual([]);
        await vi.waitFor(() =>
          expect(s.overlayService.refreshGifts).toHaveBeenCalled(),
        );
        refreshed();
        await vi.waitFor(() =>
          expect(gamesSent(s, "tokio:games")).toHaveLength(1),
        );
      });

      it("doesn't wait for TikTok to answer", async () => {
        const s = setup();
        s.overlayService.getGifts.mockResolvedValue([lion]);
        s.connectorService.fetchGifts.mockReturnValue(new Promise(() => {}));

        await load(s);

        expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
          { success: true },
        ]);
      });

      it("keeps them when TikTok sends no gifts", async () => {
        const s = setup();
        s.overlayService.getGifts.mockResolvedValue([lion]);
        s.connectorService.fetchGifts.mockResolvedValue({
          success: false,
          data: [],
        });

        await load(s);
        await flushPromises();

        expect(s.overlayService.refreshGifts).not.toHaveBeenCalled();
        expect(noticesFor(s, FEEDBACK_CODES.GIFTS_FETCH_FAILED)).toEqual([]);
      });

      it("warns when the fresh gifts can't be used", async () => {
        const s = setup();
        s.overlayService.getGifts.mockResolvedValue([lion]);
        s.overlayService.refreshGifts.mockRejectedValue(new Error("EACCES"));

        await load(s);

        await vi.waitFor(() => {
          expect(noticesFor(s, FEEDBACK_CODES.GIFTS_FETCH_FAILED)).toEqual([
            expect.objectContaining({
              level: "warning",
              source: "overlays",
              message:
                "Unable to update the gifts from TikTok. Overlays use the ones saved last time.",
            }),
          ]);
        });
        expect(logWarn).toHaveBeenCalledWith(
          expect.stringContaining("EACCES"),
          "overlays.log",
        );
      });
    });

    describe("without saved gifts", () => {
      it("loads the overlays with the gifts from TikTok", async () => {
        const s = setup();

        await load(s);

        expect(s.overlayService.load).toHaveBeenCalledExactlyOnceWith([rose]);
        expect(s.overlayService.refreshGifts).not.toHaveBeenCalled();
        expect(noticesFor(s, FEEDBACK_CODES.GIFTS_FETCH_FAILED)).toEqual([]);
      });

      it("warns that the gift options stay empty when TikTok sends none", async () => {
        const s = setup();
        s.connectorService.fetchGifts.mockResolvedValue({
          success: false,
          data: [],
        });

        await load(s);

        expect(s.overlayService.load).toHaveBeenCalledExactlyOnceWith([]);
        expect(noticesFor(s, FEEDBACK_CODES.GIFTS_FETCH_FAILED)).toEqual([
          expect.objectContaining({
            level: "warning",
            source: "overlays",
            message:
              "Unable to get the gifts from TikTok. Overlay gift options stay empty until the next start.",
          }),
        ]);
        expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
          { success: true },
        ]);
      });
    });

    describe("on a profile without TikTok", () => {
      const kickOnly = (s: ReturnType<typeof setup>) =>
        s.storeManagerService.getProfileData.mockResolvedValue({
          ...profile,
          platforms: ["kick"],
        });

      it("never asks TikTok, and loads the gifts saved last time", async () => {
        const s = setup();
        kickOnly(s);
        s.overlayService.getGifts.mockResolvedValue([lion]);

        await load(s);

        expect(s.overlayService.load).toHaveBeenCalledExactlyOnceWith([lion]);
        expect(s.connectorService.fetchGifts).not.toHaveBeenCalled();
      });

      it("loads none without saved ones, and doesn't warn", async () => {
        const s = setup();
        kickOnly(s);

        await load(s);

        expect(s.overlayService.load).toHaveBeenCalledExactlyOnceWith([]);
        expect(s.connectorService.fetchGifts).not.toHaveBeenCalled();
        expect(noticesFor(s, FEEDBACK_CODES.GIFTS_FETCH_FAILED)).toEqual([]);
      });
    });

    it("starts the server as saved", async () => {
      const s = setup();

      await load(s);

      expect(s.serverService.toggleServer).toHaveBeenCalledExactlyOnceWith(
        true,
      );
      expect(s.storeManagerService.updateSettings).not.toHaveBeenCalled();
      expect(noticesFor(s, FEEDBACK_CODES.SERVER_START_FAILED)).toEqual([]);
    });

    it("turns Minecraft on as saved, after the store loads", async () => {
      const s = setup();

      await load(s);

      expect(s.gamesService.configure).toHaveBeenCalledExactlyOnceWith(
        s.settings.games,
      );
      expect(
        s.storeManagerService.initialize.mock.invocationCallOrder[0],
      ).toBeLessThan(s.gamesService.configure.mock.invocationCallOrder[0]);
      expect(noticesFor(s, FEEDBACK_CODES.GAME_LISTEN_FAILED)).toEqual([]);
      // Roblox's pairing comes from the store, before it's turned on
      expect(s.gamesService.initialize).toHaveBeenCalledExactlyOnceWith({
        store: s.storeManagerService,
      });
      expect(
        s.gamesService.initialize.mock.invocationCallOrder[0],
      ).toBeLessThan(s.gamesService.configure.mock.invocationCallOrder[0]);
    });

    it("warns when it can't listen for Minecraft, keeping the setting", async () => {
      const s = setup();
      s.gamesService.configure.mockResolvedValue(false);
      s.gamesService.status.mockReturnValue(
        gamesStatus({ minecraft: { state: "error", error: "In use" } }),
      );

      await load(s);

      const message =
        "Tokio couldn't listen for Minecraft. Port 37892 may be in use.";
      expect(noticesFor(s, FEEDBACK_CODES.GAME_LISTEN_FAILED)).toEqual([
        expect.objectContaining({ level: "warning", source: "games", message }),
      ]);
      // The service logged why
      expect(logWarn).not.toHaveBeenCalledWith(
        expect.stringContaining(message),
        "games.log",
      );
      expect(s.settings.games.minecraft.enabled).toBe(true);
      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
      ]);
    });

    it("warns when it can't listen for a mod game", async () => {
      const s = setup();
      s.gamesService.configure.mockResolvedValue(false);
      s.gamesService.status.mockReturnValue(
        gamesStatus({ playrooms: { state: "error", error: "In use" } }),
      );

      await load(s);

      expect(noticesFor(s, FEEDBACK_CODES.GAME_LISTEN_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "games",
          message:
            "Tokio couldn't listen for Playrooms. Port 37893 may be in use.",
        }),
      ]);
    });

    it("keeps trying to start the server when it can't, its setting on", async () => {
      vi.useFakeTimers();
      const s = setup();
      s.serverService.toggleServer.mockResolvedValue(false);

      await load(s);

      const message =
        "The overlay server couldn't start: port 37891 may be in use. Tokio keeps trying.";
      expect(noticesFor(s, FEEDBACK_CODES.SERVER_START_FAILED)).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "server",
          message,
        }),
      ]);
      // The service logged why
      expect(logWarn).not.toHaveBeenCalledWith(
        expect.stringContaining(message),
        "server.log",
      );
      expect(s.storeManagerService.updateSettings).not.toHaveBeenCalled();
      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
      ]);

      // Each time after twice as long, until it starts
      const { toggleServer } = s.serverService;
      expect(toggleServer).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(toggleServer).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(29_999);
      expect(toggleServer).toHaveBeenCalledTimes(2);
      toggleServer.mockResolvedValue(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(toggleServer).toHaveBeenCalledTimes(3);
      expect(toggleServer).toHaveBeenLastCalledWith(true);
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(toggleServer).toHaveBeenCalledTimes(3);
    });

    it("stops trying to start the server once it's turned off", async () => {
      vi.useFakeTimers();
      const s = setup();
      s.serverService.toggleServer.mockResolvedValue(false);
      await load(s);
      s.settings.server.enabled = false;

      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(s.serverService.toggleServer).toHaveBeenCalledOnce();
    });

    it("answers quietly, shows the tray and starts the updater as saved", async () => {
      const s = setup();

      await load(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
      ]);
      expect(s.h.notices).toEqual([]);
      expect(s.updaterService.initialize).toHaveBeenCalledOnce();
      expect(s.trayService.setEnabled).toHaveBeenCalledExactlyOnceWith(true);
      expect(s.updaterService.setAuto).toHaveBeenCalledExactlyOnceWith(false);
      expect(
        s.updaterService.initialize.mock.invocationCallOrder[0],
      ).toBeLessThan(s.updaterService.setAuto.mock.invocationCallOrder[0]);
    });

    it("starts the official overlay updates as saved, after the updater", async () => {
      const s = setup();

      await load(s);

      expect(s.overlayService.onUpdates).toHaveBeenCalledOnce();
      expect(s.overlayService.setAutoUpdate).toHaveBeenCalledExactlyOnceWith(
        true,
      );
      expect(s.updaterService.setAuto.mock.invocationCallOrder[0]).toBeLessThan(
        s.overlayService.onUpdates.mock.invocationCallOrder[0],
      );
      expect(
        s.overlayService.onUpdates.mock.invocationCallOrder[0],
      ).toBeLessThan(
        s.overlayService.setAutoUpdate.mock.invocationCallOrder[0],
      );
    });

    describe("official overlay updates", () => {
      const entry = (
        id: string,
        name: string,
        version = "1.1.0",
      ): CatalogOverlay => ({
        id,
        name,
        version,
        description: "",
        config: true,
        url: `https://github.com/tokio-app/overlays/releases/download/v${version}/${id}.zip`,
        size: 1,
        sha256: "0".repeat(64),
        preview: null,
      });
      const none = { updated: [], breaking: [], failed: [], saved: true };

      async function report() {
        const s = await live();
        const [listener] = s.overlayService.onUpdates.mock.calls[0];
        return { s, listener };
      }

      it("pushes the overlays and names the updated ones", async () => {
        const { s, listener } = await report();
        const overlays = [{ id: "gift-jar" }, { id: "top-likes" }];
        s.overlayService.getOverlays.mockReturnValue(overlays);

        listener({ ...none, updated: [entry("gift-jar", "Gift Jar")] });
        listener({
          ...none,
          updated: [
            entry("gift-jar", "Gift Jar"),
            entry("top-likes", "Top Likes"),
          ],
        });

        expect(s.h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toEqual([
          { success: true, data: overlays },
          { success: true, data: overlays },
        ]);
        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            source: "overlays",
            code: FEEDBACK_CODES.OVERLAYS_UPDATED,
            message:
              "Gift Jar updated. Refresh it in your streaming app to load the new version.",
          }),
          expect.objectContaining({
            message:
              "Gift Jar and Top Likes updated. Refresh them in your streaming app to load the new versions.",
          }),
        ]);
      });

      it("names them in Spanish", async () => {
        const { s, listener } = await report();
        setLanguage("es-419");

        listener({
          ...none,
          updated: [
            entry("gift-jar", "Gift Jar"),
            entry("top-likes", "Top Likes"),
          ],
        });

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            message:
              "Se actualizaron Gift Jar y Top Likes. Recárgalos en tu app de streaming para cargar las versiones nuevas.",
          }),
        ]);
      });

      it("doesn't push to a closed window", async () => {
        const { s, listener } = await report();
        s.h.win.close();

        listener({ ...none, updated: [entry("gift-jar", "Gift Jar")] });

        expect(s.h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toEqual([]);
        expect(noticesFor(s, FEEDBACK_CODES.OVERLAYS_UPDATED)).toHaveLength(1);
      });

      it("tells about each breaking version once a day", async () => {
        const { s, listener } = await report();
        vi.useFakeTimers();
        const breaking = [
          entry("gift-jar", "Gift Jar", "2.0.0"),
          entry("top-likes", "Top Likes", "3.0.0"),
        ];

        listener({ ...none, breaking });
        listener({ ...none, breaking });
        listener({
          ...none,
          breaking: [entry("gift-jar", "Gift Jar", "2.1.0")],
        });

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            source: "overlays",
            code: FEEDBACK_CODES.OVERLAY_UPDATE_WAITING,
            message:
              "Gift Jar 2.0.0 changes how the overlay works, so Tokio didn't update it. Update it from Official overlays when you're ready.",
          }),
          expect.objectContaining({
            message: expect.stringContaining("Top Likes 3.0.0"),
          }),
          expect.objectContaining({
            message: expect.stringContaining("Gift Jar 2.1.0"),
          }),
        ]);
        expect(s.h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toEqual([]);

        vi.advanceTimersByTime(24 * 60 * 60 * 1000);
        listener({ ...none, breaking });
        expect(s.h.notices).toHaveLength(5);
      });

      it("warns about the updates that failed", async () => {
        const { s, listener } = await report();

        listener({ ...none, failed: [entry("gift-jar", "Gift Jar")] });

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "warning",
            source: "overlays",
            code: FEEDBACK_CODES.OVERLAY_UPDATE_FAILED,
            message: "Unable to update Gift Jar. Tokio will try again later.",
          }),
        ]);
        expect(s.h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toEqual([]);

        // An Update click that fails right after still says so
        s.h.handler.notifier.error(
          "overlays",
          FEEDBACK_CODES.OVERLAY_UPDATE_FAILED,
          "Unable to update the overlay.",
        );
        expect(
          noticesFor(s, FEEDBACK_CODES.OVERLAY_UPDATE_FAILED),
        ).toHaveLength(2);
      });

      it("reports an update the store couldn't save", async () => {
        const { s, listener } = await report();

        listener({
          ...none,
          updated: [entry("gift-jar", "Gift Jar")],
          saved: false,
        });

        expect(s.h.notices).toEqual([
          expect.objectContaining({ code: FEEDBACK_CODES.OVERLAYS_UPDATED }),
          expect.objectContaining({
            level: "error",
            source: "overlays",
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        ]);
      });

      it("says nothing when nothing changed", async () => {
        const { s, listener } = await report();

        listener(none);

        expect(s.h.notices).toEqual([]);
        expect(s.h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toEqual([]);
      });
    });

    describe("game mod updates", () => {
      const mod = (
        game: ModInstall["game"],
        version: string,
        minecraft?: string,
      ): ModInstall => ({
        game,
        state: "update",
        folder: "C:\\Games",
        installed: "0.1.0",
        minecraft: null,
        latest: {
          game,
          version,
          url: `https://github.com/tokio-app/game-mods/releases/download/${game}-v${version}/x`,
          size: 1,
          sha256: "0".repeat(64),
          minecraft,
        },
      });
      const none = { updated: [], breaking: [], waiting: [], failed: [] };

      async function report() {
        const s = await live();
        const [listener] = s.modInstallService.onUpdates.mock.calls[0];
        return { s, listener };
      }

      it("starts them as saved, after the overlays'", async () => {
        const s = await live();

        expect(s.modInstallService.setAutoUpdate).toHaveBeenCalledWith(true);
        expect(
          s.overlayService.setAutoUpdate.mock.invocationCallOrder[0],
        ).toBeLessThan(
          s.modInstallService.onUpdates.mock.invocationCallOrder[0],
        );
      });

      it("pushes the mods and names the updated games", async () => {
        const { s, listener } = await report();
        const statuses = [mod("playrooms", "0.2.0")];
        s.modInstallService.statuses.mockResolvedValue(statuses);

        listener({
          ...none,
          updated: [mod("playrooms", "0.2.0"), mod("minecraft", "0.3.0")],
        });

        await vi.waitFor(() =>
          expect(s.h.pushed(APP_EVENTS_RESPONSE.MOD_INSTALLS)).toEqual([
            { success: true, data: statuses },
          ]),
        );
        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            source: "games",
            code: FEEDBACK_CODES.MODS_UPDATED,
            message: "Updated the Tokio mods for Playrooms and Minecraft.",
          }),
        ]);
      });

      it("tells about a breaking version and Minecraft's for another version once a day", async () => {
        const { s, listener } = await report();
        vi.useFakeTimers();
        const updates = {
          ...none,
          breaking: [mod("playrooms", "1.0.0")],
          waiting: [mod("minecraft", "0.3.0", "~26.4")],
        };

        listener(updates);
        listener(updates);

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            code: FEEDBACK_CODES.MOD_UPDATE_WAITING,
            message:
              "The Playrooms mod 1.0.0 is a big change, so Tokio didn't install it. Update it from Games when you're ready.",
          }),
          expect.objectContaining({
            code: FEEDBACK_CODES.MOD_UPDATE_WAITING,
            message:
              "The Tokio mod 0.3.0 is for Minecraft 26.4, so Tokio didn't install it. Update it from Games once you play that version.",
          }),
        ]);

        vi.advanceTimersByTime(24 * 60 * 60 * 1000);
        listener(updates);
        expect(s.h.notices).toHaveLength(4);
      });

      it("warns about the updates that failed, with its own key", async () => {
        const { s, listener } = await report();

        listener({ ...none, failed: [mod("playrooms", "0.2.0")] });
        s.h.handler.notifier.error(
          "games",
          FEEDBACK_CODES.MOD_UPDATE_FAILED,
          "Unable to install the mod.",
        );

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "warning",
            code: FEEDBACK_CODES.MOD_UPDATE_FAILED,
            message:
              "Unable to update the Tokio mod for Playrooms. Tokio will try again later.",
          }),
          expect.objectContaining({ message: "Unable to install the mod." }),
        ]);
      });

      it("says nothing when nothing changed", async () => {
        const { s, listener } = await report();

        listener(none);

        expect(s.h.notices).toEqual([]);
        expect(s.modInstallService.statuses).not.toHaveBeenCalled();
      });
    });

    describe("updater", () => {
      async function callbacks() {
        const s = await live();
        const [handlers] = s.updaterService.initialize.mock.calls[0];
        if (!handlers) throw new Error("The updater got no callbacks.");
        return { s, ...handlers };
      }

      it("pushes the update status until the window is closed", async () => {
        const { s, onStatus } = await callbacks();

        onStatus?.({ state: "checking" });
        s.h.win.close();
        onStatus?.({ state: "none", checkedAt: 1 });

        expect(s.h.pushed(APP_EVENTS_RESPONSE.UPDATE_STATUS)).toEqual([
          { state: "checking" },
        ]);
      });

      it("says when an update is ready", async () => {
        const { s, onUpdate } = await callbacks();

        onUpdate?.({ state: "ready", version: "1.2.0" });

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            source: "system",
            code: FEEDBACK_CODES.UPDATE_READY,
            message:
              "Tokio 1.2.0 is ready. Restart from the title bar to update.",
          }),
        ]);
      });

      it("says when an update has to be downloaded", async () => {
        const { s, onUpdate } = await callbacks();

        onUpdate?.({
          state: "available",
          version: "1.2.0",
          manual: true,
          url: "https://github.com/tokio-app/tokio/releases/tag/v1.2.0",
        });

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "info",
            code: FEEDBACK_CODES.UPDATE_AVAILABLE,
            message:
              "Tokio 1.2.0 is available. Download it from the title bar.",
          }),
        ]);
      });

      it("tells about each version once a day", async () => {
        const { s, onUpdate } = await callbacks();
        vi.useFakeTimers();
        const versions = () => s.h.notices.map((n) => n.message.split(" ")[1]);

        onUpdate?.({ state: "ready", version: "1.2.0" });
        vi.advanceTimersByTime(24 * 60 * 60 * 1000 - 1);
        onUpdate?.({ state: "ready", version: "1.2.0" });
        onUpdate?.({ state: "ready", version: "1.3.0" });
        expect(versions()).toEqual(["1.2.0", "1.3.0"]);

        vi.advanceTimersByTime(1);
        onUpdate?.({ state: "ready", version: "1.2.0" });
        expect(versions()).toEqual(["1.2.0", "1.3.0", "1.2.0"]);
      });

      it("warns when an update can't be downloaded", async () => {
        const { s, onDownloadFailed } = await callbacks();

        onDownloadFailed?.(new Error("ENOSPC"));

        expect(s.h.notices).toEqual([
          expect.objectContaining({
            level: "warning",
            source: "system",
            code: FEEDBACK_CODES.UPDATE_DOWNLOAD_FAILED,
            message:
              "Unable to download the Tokio update. Tokio will try again later.",
          }),
        ]);
      });
    });

    it("answers with a failure when it can't load", async () => {
      const s = setup();
      s.storeManagerService.initialize.mockRejectedValue(new Error("EPERM"));

      await load(s);

      const failure = {
        code: FEEDBACK_CODES.APP_LOAD_FAILED,
        message:
          "Tokio couldn't start. Close it and open it again. Its logs are in the .tokio folder in your user folder.",
      };
      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: false, error: failure },
      ]);
      expect(s.h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining("EPERM"),
        "system.log",
        expect.any(Error),
      );
      expect(s.updaterService.setAuto).not.toHaveBeenCalled();
      // So closing the window quits
      expect(s.trayService.setEnabled).not.toHaveBeenCalled();
    });

    // A chat read aloud, to count the listeners LOAD_APP added
    const chatAloud = async (s: Setup) => {
      s.conn.emit(TOKIO_EVENTS.CHAT, chat("hello"));
      await vi.waitFor(() => expect(s.ttsService.talk).toHaveBeenCalled());
      await flushPromises();
    };

    it("starts the app once when the page loads again", async () => {
      const s = setup();
      s.features.tts = true;

      await load(s);
      await load(s);
      await chatAloud(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
        { success: true },
      ]);
      expect(s.pathManagerService.initialize).toHaveBeenCalledOnce();
      expect(s.storeManagerService.initialize).toHaveBeenCalledOnce();
      expect(s.serverService.initEvents).toHaveBeenCalledOnce();
      expect(s.serverService.setControlRoutes).toHaveBeenCalledOnce();
      expect(s.overlayService.load).toHaveBeenCalledOnce();
      expect(s.updaterService.initialize).toHaveBeenCalledOnce();
      expect(s.updaterService.setAuto).toHaveBeenCalledOnce();
      expect(s.ttsService.talk).toHaveBeenCalledOnce();
      // The reloaded window plays none of the TTS it had
      expect(s.ttsService.releaseHeld).toHaveBeenCalledOnce();
    });

    it("answers a load that comes while the app is starting once it's up", async () => {
      const s = setup();
      let started = () => {};
      s.storeManagerService.initialize.mockImplementation(
        () => new Promise<void>((done) => (started = done)),
      );

      const first = load(s);
      const second = load(s);
      await vi.waitFor(() =>
        expect(s.storeManagerService.initialize).toHaveBeenCalled(),
      );
      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([]);
      started();
      await Promise.all([first, second]);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        { success: true },
        { success: true },
      ]);
      expect(s.storeManagerService.initialize).toHaveBeenCalledOnce();
      expect(s.updaterService.setAuto).toHaveBeenCalledOnce();
    });

    it("starts again on the next load after failing, adding the listeners once", async () => {
      const s = setup();
      s.features.tts = true;
      s.overlayService.load.mockRejectedValueOnce(new Error("EBUSY"));

      await load(s);
      await load(s);
      await chatAloud(s);

      expect(s.h.replies(APP_EVENTS_RESPONSE.LOAD_APP)).toEqual([
        expect.objectContaining({ success: false }),
        { success: true },
      ]);
      expect(s.storeManagerService.initialize).toHaveBeenCalledTimes(2);
      expect(s.serverService.initEvents).toHaveBeenCalledOnce();
      expect(s.ttsService.talk).toHaveBeenCalledOnce();
      expect(s.updaterService.setAuto).toHaveBeenCalledOnce();
    });
  });
});
