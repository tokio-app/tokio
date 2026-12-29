import { AboutInfo, LicenseText } from "../about";
import { MyInstantsSound } from "../alerts";
import {
  Fan,
  MusicInfo,
  Platform,
  PlatformStatus,
  TokioPayload,
} from "../connector";
import { ControlAction, ControlState } from "../controls";
import { CustomGift, OverlayConfigRedux } from "../overlay";
import {
  AlertMedia,
  AlertSound,
  CatalogOverlay,
  MediaFile,
  ModInstallGame,
  OverlayConfig,
  Profile,
  SavedEmote,
  StoreSchema,
  StudioOverlay,
  TestOverlay,
} from "../../schemas";
import { AppNotification, Reply } from "../feedback";
import { CommandResult, GamesData, ModInstall } from "../games";
import {
  Gifter,
  LiveHistory,
  LiveRecord,
  LiveSession,
  LiveSummary,
  RankedGifter,
} from "../live";
import { PollsData } from "../polls";
import { OverlayApp } from "../server";
import { VoiceData, VoiceEngine, VoiceSample } from "../store";
import { CameraCapture } from "../studio";
import { TimerData } from "../timer";
import { TranslationTest } from "../translation";
import { UpdateStatus } from "../updates";

type WindowState = { state: "normal" | "maximized" };

type AlertFilters = { speed: number; pitch: number };

export enum APP_EVENTS_RESPONSE {
  // INIT
  LOAD_APP = "app:load:res:all",

  // GLOBAL
  NOTIFY = "app:notify",
  TTS_AUDIO = "app:tts:audio",
  TTS_CLEAR = "app:tts:clear",

  // WINDOW
  RESIZE_WINDOW = "app:window:res:resize",
  WINDOW_SHOWN = "app:window:res:shown",
  RESIZE_MUSIC_WINDOW = "app:music:window:res:resize",

  // PROFILE
  GET_PROFILE = "app:profile:res",

  // VOICES
  GET_VOICES = "app:tts:res:voices",

  //TTS PAGE
  UPDATE_TTS_SETTINGS = "app:tts:res:update:settings",

  // TTS PAGE TESTER
  GET_TTS_TEST = "app:tts:res:test",

  // VOICE CLONING
  PICK_VOICE_SAMPLES = "app:tts:res:pick:voice-samples",
  CLONE_VOICE = "app:tts:res:clone-voice",
  ASK_MICROPHONE = "app:tts:res:ask:microphone",

  //MUSIC PAGE
  UPDATE_MUSIC_SETTINGS = "app:music:res:update:settings",
  MUSIC_CONNECTED = "app:music:res:music:connected",

  // SETTINGS
  GET_SETTINGS = "app:settings:res",
  CREATE_PROFILE = "app:settings:res:create:profile",
  CLONE_PROFILE = "app:settings:res:clone:profile",
  RENAME_PROFILE = "app:settings:res:rename:profile",
  DELETE_PROFILE = "app:settings:res:delete:profile",
  IMPORT_ENTITY = "app:settings:res:import:entity",
  EXPORT_ENTITY = "app:settings:res:export:entity",
  SET_PROVIDER = "app:settings:res:set:provider",
  GET_VOICE_KEYS = "app:settings:res:voice-keys",
  SET_VOICE_KEY = "app:settings:res:set:voice-key",
  SET_SERVER = "app:settings:res:set:server",
  SET_AUTO_UPDATES = "app:settings:res:set:updates",
  SET_OVERLAY_UPDATES = "app:settings:res:set:overlay-updates",
  SET_MOD_UPDATES = "app:settings:res:set:mod-updates",
  SET_TRAY = "app:settings:res:set:tray",
  SET_LOGS = "app:settings:res:set:logs",
  LANGUAGE = "app:settings:res:language",
  TEST_TRANSLATION = "app:settings:res:test:translation",
  REQ_FQDN = "app:settings:res:fqdn",
  GET_NETWORK_ADDRESSES = "app:settings:res:network",
  SET_SHORTCUTS = "app:settings:res:set:shortcuts",
  SET_REMOTE = "app:settings:res:set:remote",
  NEW_REMOTE_KEY = "app:settings:res:new:remote-key",
  // The code to type at Twitch's page while a sign-in waits, pushed
  TWITCH_CODE = "app:settings:res:twitch:code",
  // The account signed in to, "" once signed out
  TWITCH_ACCOUNT = "app:settings:res:twitch:account",

  // LIVE CONTROLS
  CONTROL = "app:controls:res:run",
  CONTROLS = "app:controls:res:state",

  // MCP
  FLUSH_SETTINGS = "app:mcp:res:flush",

  //HOME
  CONNECTED = "app:home:res:connect",
  VIEWS = "app:home:res:views",
  LIKES = "app:home:res:likes",
  LIVE_SESSION = "app:home:res:session",
  LIVE_GIFTERS = "app:home:res:gifters",
  SONGS = "app:home:res:songs",
  SET_PLATFORMS = "app:home:res:set:platforms",
  SET_CHANNELS = "app:home:res:set:channels",

  // LIVES
  LIVES = "app:lives:res:get",
  LIVE = "app:lives:res:live",
  GIFTERS = "app:lives:res:gifters",

  // OVERLAYS
  GET_OVERLAYS = "app:overlays:res:get",
  GET_OVERLAY_CONFIG = "app:overlays:res:get:config",
  SAVE_OVERLAY_CONFIG = "app:overlays:res:save:config",
  GET_GIFTS = "app:overlays:res:get:gifts",
  TEST_OVERLAY = "app:overlays:res:test",
  GET_OVERLAY_CATALOG = "app:overlays:res:get:catalog",
  INSTALL_OVERLAY = "app:overlays:res:install",

  // TOOLS
  GET_TEST_OVERLAYS = "app:tools:res:overlays:get",
  SEND_TEST_EVENTS = "app:tools:res:overlays:test",
  TIMER = "app:tools:res:timer",
  POLLS = "app:tools:res:polls",
  FANS = "app:tools:res:fans:get",

  // OVERLAY STUDIO
  STUDIO = "app:studio:res:list",
  CHECK_WEB_PAGE = "app:studio:res:webpage:check",
  CAMERAS = "app:studio:res:cameras",
  CAMERA_KEYFRAME = "app:studio:res:cameras:keyframe",

  // ALERTS
  ALERT_AUDIO = "app:alerts:audio",
  ALERT_CLEAR = "app:alerts:clear",
  TEST_ALERT = "app:alerts:res:test",
  SOUND_DATA = "app:alerts:res:sound:data",
  UPDATE_ALERTS_SETTINGS = "app:alerts:res:update:settings",
  SEARCH_SOUNDS = "app:alerts:res:search:sounds",
  SET_ALERT_SOUND = "app:alerts:res:set:sound",
  SET_ALERT_MEDIA = "app:alerts:res:set:media",
  ALERT_FILE_REMOVED = "app:alerts:res:file:removed",
  EMOTES = "app:alerts:res:emotes",
  CUSTOM_GIFTS = "app:alerts:res:gifts",

  // GAMES
  GAMES = "app:games:res:games",
  UPDATE_GAMES_SETTINGS = "app:games:res:update:settings",
  TEST_GAME_ACTION = "app:games:res:test",
  ROBLOX_PAIRED = "app:games:res:roblox:paired",

  // GAME MODS
  MOD_INSTALLS = "app:games:res:mods",
  MOD_RESULT = "app:games:res:mods:result",

  // MINECRAFT PICTURES
  MINECRAFT_PICTURES = "app:games:res:pictures",
  SET_MINECRAFT_PICTURE = "app:games:res:pictures:set",
  MINECRAFT_PICTURE_REMOVED = "app:games:res:pictures:removed",

  // SOUND LIBRARY
  GET_SOUNDS = "app:sounds:res",

  // MEDIA LIBRARY
  GET_MEDIA = "app:media:res",
  ADD_MEDIA_URL = "app:media:res:add:url",

  // ABOUT
  GET_ABOUT = "app:about:res:get",
  GET_LICENSE_TEXT = "app:about:res:get:license",

  // UPDATES
  UPDATE_STATUS = "app:updates:res:status",
  CHECK_UPDATES = "app:updates:res:check",
}

export interface AppEventsResponseMap {
  // INIT
  // updatedFrom: on the first load after an update, the version Tokio ran as
  // before ("" from before it was kept), for What's new. newStore: on the
  // first load of a store that started from the defaults, for the tour.
  // welcome: newStore with the profile still untouched (TikTok alone, no
  // names), for the first-start dialog before the tour
  [APP_EVENTS_RESPONSE.LOAD_APP]: Reply<{
    updatedFrom?: string;
    newStore?: boolean;
    welcome?: boolean;
  }>;

  // GLOBAL
  // Something the user should know about: failures, warnings, notices
  [APP_EVENTS_RESPONSE.NOTIFY]: AppNotification;

  [APP_EVENTS_RESPONSE.TTS_AUDIO]: {
    // Sent back with TTS_PLAYED once it's played or dropped
    id: number;
    data: Uint8Array;
    filters: Profile["tts"]["filters"];
    queueOptions: {
      gapTime: number;
      maxQueueLength: number;
    };
  };
  // Drops queued and playing chat TTS
  [APP_EVENTS_RESPONSE.TTS_CLEAR]: void;

  // WINDOW
  [APP_EVENTS_RESPONSE.RESIZE_WINDOW]: WindowState;
  // False in the tray or minimized
  [APP_EVENTS_RESPONSE.WINDOW_SHOWN]: { shown: boolean };

  [APP_EVENTS_RESPONSE.RESIZE_MUSIC_WINDOW]: WindowState;

  // PROFILE
  // file: the active profile's, which a switch changes and a rename doesn't,
  // so pages tell a switch by it, never by the name
  [APP_EVENTS_RESPONSE.GET_PROFILE]: Reply<{
    profile?: Profile;
    profiles?: { name: string; file: string }[];
    file?: string;
  }>;

  //VOICES
  [APP_EVENTS_RESPONSE.GET_VOICES]: Reply<{
    voices?: VoiceData[];
    engines?: VoiceEngine[];
  }>;

  //TTS PAGE
  [APP_EVENTS_RESPONSE.UPDATE_TTS_SETTINGS]: Reply;

  //TTS PAGE TESTER AND VOICE PREVIEWS
  [APP_EVENTS_RESPONSE.GET_TTS_TEST]: Reply<{
    id: string;
    data?: Uint8Array;
  }>;

  // VOICE CLONING
  // The files picked that could be read; nothing when the dialog is canceled
  [APP_EVENTS_RESPONSE.PICK_VOICE_SAMPLES]: Reply<{
    samples?: VoiceSample[];
  }>;
  // The CLONE_VOICE request this answers, failures included. A success also
  // replies GET_VOICES with the new list.
  [APP_EVENTS_RESPONSE.CLONE_VOICE]: Reply<{
    id: string;
  }>;
  [APP_EVENTS_RESPONSE.ASK_MICROPHONE]: Reply<{
    granted?: boolean;
  }>;

  //MUSIC PAGE
  [APP_EVENTS_RESPONSE.UPDATE_MUSIC_SETTINGS]: Reply;

  [APP_EVENTS_RESPONSE.MUSIC_CONNECTED]: Reply;

  // SETTINGS
  [APP_EVENTS_RESPONSE.GET_SETTINGS]: Reply<{
    data?: StoreSchema;
    // The shortcuts another app holds, only in GET_SETTINGS's own reply
    taken?: ControlAction[];
  }>;

  [APP_EVENTS_RESPONSE.CREATE_PROFILE]: Reply;

  [APP_EVENTS_RESPONSE.CLONE_PROFILE]: Reply;

  // The profile's file, failures included, so a modal ignores another's
  [APP_EVENTS_RESPONSE.RENAME_PROFILE]: Reply<{ file: string }>;

  // The profile's file, failures included
  // leftovers: deleted, but some of its files are still on disk
  [APP_EVENTS_RESPONSE.DELETE_PROFILE]: Reply<{
    file: string;
    leftovers?: boolean;
  }>;

  [APP_EVENTS_RESPONSE.IMPORT_ENTITY]: Reply<{
    type: "profile";
  }>;

  [APP_EVENTS_RESPONSE.EXPORT_ENTITY]: Reply<{
    type: "profile";
  }>;

  [APP_EVENTS_RESPONSE.SET_PROVIDER]: Reply<{
    type: "connector";
  }>;

  // Only the engines that take a key
  [APP_EVENTS_RESPONSE.GET_VOICE_KEYS]: Reply<{
    engines?: (VoiceEngine & { key: string })[];
  }>;

  [APP_EVENTS_RESPONSE.SET_VOICE_KEY]: Reply;

  [APP_EVENTS_RESPONSE.SET_SERVER]: Reply;

  [APP_EVENTS_RESPONSE.SET_AUTO_UPDATES]: Reply;
  [APP_EVENTS_RESPONSE.SET_OVERLAY_UPDATES]: Reply;
  [APP_EVENTS_RESPONSE.SET_MOD_UPDATES]: Reply;
  [APP_EVENTS_RESPONSE.SET_TRAY]: Reply;
  [APP_EVENTS_RESPONSE.SET_LOGS]: Reply;
  // The language the windows show, resolved from the setting
  [APP_EVENTS_RESPONSE.LANGUAGE]: string;
  // Failures too carry the tester's id
  [APP_EVENTS_RESPONSE.TEST_TRANSLATION]: Reply<{
    id: string;
    data?: TranslationTest;
  }>;

  [APP_EVENTS_RESPONSE.REQ_FQDN]: Reply;
  // This PC's IPv4 addresses, see ServerService.networkAddresses
  [APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES]: { addresses: string[] };
  // The actions whose shortcut another app holds, which don't fire
  [APP_EVENTS_RESPONSE.SET_SHORTCUTS]: Reply<{ taken: ControlAction[] }>;
  // The key comes in the GET_SETTINGS echo sent before them
  [APP_EVENTS_RESPONSE.SET_REMOTE]: Reply;
  [APP_EVENTS_RESPONSE.NEW_REMOTE_KEY]: Reply;
  // uri is Twitch's page with the code filled in, which Tokio opens
  [APP_EVENTS_RESPONSE.TWITCH_CODE]: {
    code: string;
    uri: string;
    expiresAt: number;
  };
  [APP_EVENTS_RESPONSE.TWITCH_ACCOUNT]: Reply<{ login: string }>;

  // LIVE CONTROLS
  // done is false when there was nothing to do, such as no alert to replay.
  // paused is the state after it.
  [APP_EVENTS_RESPONSE.CONTROL]: Reply<{
    action: ControlAction;
    done: boolean;
    paused: boolean;
  }>;
  // The reply to GET_CONTROLS, pushed again on every change
  [APP_EVENTS_RESPONSE.CONTROLS]: ControlState;

  // MCP
  // Before an MCP write: send the saves still waiting, then SETTINGS_FLUSHED
  [APP_EVENTS_RESPONSE.FLUSH_SETTINGS]: { id: string };

  // HOME
  // success while connecting or connected, which locks the profile; live
  // once the LIVE has started
  [APP_EVENTS_RESPONSE.CONNECTED]: Reply<{
    live: boolean;
    // The connection dropped and is coming back, the session goes on
    reconnecting?: boolean;
    // The LIVE stopped on its own and is looked for again, with no session
    waiting?: boolean;
    // How each platform that's on is doing; the ones off are missing
    platforms?: Partial<Record<Platform, PlatformStatus>>;
    stats: {
      views: number;
      viewers: number;
      likes: number;
      // Each platform's viewers now, which viewers adds up
      platformViewers: Partial<Record<Platform, number>>;
    };
  }>;

  // The platforms as main holds them, failures included
  [APP_EVENTS_RESPONSE.SET_PLATFORMS]: Reply<{ platforms: Platform[] }>;

  // The names as main holds them, failures included
  [APP_EVENTS_RESPONSE.SET_CHANNELS]: Reply<{
    username: string;
    channels: Partial<Record<Platform, string>>;
  }>;

  [APP_EVENTS_RESPONSE.VIEWS]: {
    data: {
      views: number;
      viewers: number;
      // Each platform's viewers now, which viewers adds up
      platformViewers: Partial<Record<Platform, number>>;
    };
  };
  [APP_EVENTS_RESPONSE.LIKES]: {
    likes: number;
  };
  // The reply to GET_LIVE_SESSION, pushed again when the session changes
  [APP_EVENTS_RESPONSE.LIVE_SESSION]: {
    data: LiveSession;
  };
  // The reply to GET_LIVE_GIFTERS, pushed again as they change: each
  // platform's top gifters in this LIVE, the most first, none outside a LIVE.
  // Their numbers are this LIVE's. subsByPlatform ranks who gifted subs, by
  // their count.
  [APP_EVENTS_RESPONSE.LIVE_GIFTERS]: {
    byPlatform: Partial<Record<Platform, Gifter[]>>;
    subsByPlatform: Partial<Record<Platform, Gifter[]>>;
  };
  // The reply to GET_SONGS, pushed again as the request queue changes, as
  // overlays get it
  [APP_EVENTS_RESPONSE.SONGS]: {
    data: MusicInfo[];
  };

  // LIVES
  // The reply to GET_LIVES, DELETE_LIVE and CLEAR_LIVES, pushed again when a
  // LIVE ends
  [APP_EVENTS_RESPONSE.LIVES]: {
    data: LiveHistory;
  };
  // The startedAt it was asked for, failures included
  [APP_EVENTS_RESPONSE.LIVE]: Reply<{
    startedAt: number;
    data?: LiveRecord;
  }>;
  // The range and query it was asked for, failures included. Dates without a
  // query get their totals first, then again with the gifters: by amount in
  // data, by gifted subs in subGifters.
  [APP_EVENTS_RESPONSE.GIFTERS]: Reply<{
    from?: number;
    to?: number;
    query?: string;
    totals?: Pick<LiveSummary, "coins" | "gifts" | "platforms">;
    data?: RankedGifter[];
    subGifters?: RankedGifter[];
  }>;

  // OVERLAYS
  [APP_EVENTS_RESPONSE.GET_OVERLAYS]: Reply<{
    data?: OverlayApp[];
  }>;
  // `id` is the overlay asked for, so a late reply for another is ignored
  [APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG]: Reply<{
    id: string;
    data?: OverlayConfig;
  }>;
  [APP_EVENTS_RESPONSE.GET_GIFTS]: {
    data: CustomGift[];
  };
  // `id` is the overlay saved, also when it fails
  [APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG]: Reply<{
    id: string;
    data?: OverlayConfigRedux;
  }>;
  [APP_EVENTS_RESPONSE.TEST_OVERLAY]: {
    payloads: TokioPayload[];
    id: string;
  };
  [APP_EVENTS_RESPONSE.GET_OVERLAY_CATALOG]: Reply<{
    data?: CatalogOverlay[];
  }>;
  // A successful install also replies GET_OVERLAYS with the new list.
  [APP_EVENTS_RESPONSE.INSTALL_OVERLAY]: Reply<{
    id: string;
  }>;

  // TOOLS
  // Adding and removing a test overlay also reply with the updated list.
  [APP_EVENTS_RESPONSE.GET_TEST_OVERLAYS]: Reply<{
    data?: TestOverlay[];
  }>;
  // Fails when no overlay is connected with the id.
  [APP_EVENTS_RESPONSE.SEND_TEST_EVENTS]: Reply<{
    id: string;
  }>;
  // The active profile's countdown timer: GET_TIMER's reply, and pushed on
  // every change
  [APP_EVENTS_RESPONSE.TIMER]: Reply<{
    data?: TimerData;
  }>;
  // The active profile's polls settings and what runs: GET_POLLS's reply,
  // and pushed on every change
  [APP_EVENTS_RESPONSE.POLLS]: Reply<{
    data?: PollsData;
  }>;
  // Every fan the active profile keeps, the highest levels first, then the
  // most recently seen. Not pushed: the Fans page asks again on a switch.
  [APP_EVENTS_RESPONSE.FANS]: { data: Fan[] };

  // OVERLAY STUDIO
  // Every studio overlay main holds: the reply to each Overlay Studio
  // request, failures included, and a save's echo
  [APP_EVENTS_RESPONSE.STUDIO]: Reply<{
    data?: StudioOverlay[];
  }>;
  // The URL asked about, so the editor drops a late reply for another one,
  // and whether its headers let other pages frame it: null when main
  // couldn't tell
  [APP_EVENTS_RESPONSE.CHECK_WEB_PAGE]: {
    url: string;
    embeddable: boolean | null;
  };
  // The cameras pages show, which the window captures: pushed when they
  // change, and the reply to GET_CAMERAS
  [APP_EVENTS_RESPONSE.CAMERAS]: { captures: CameraCapture[] };
  // A page waits for the capture's next keyframe: the window encodes one now
  [APP_EVENTS_RESPONSE.CAMERA_KEYFRAME]: { id: string };

  // ALERTS
  [APP_EVENTS_RESPONSE.ALERT_AUDIO]: {
    // A message's audio. Library sounds come by key alone, and the window asks
    // for their bytes with GET_SOUND_DATA when it hasn't decoded them. Neither
    // means the alert only shows media.
    data?: Uint8Array;
    volume: number;
    // Name of the renderer audio queue to play on
    channel: string;
    maxQueueLength: number;
    // When its event came, in ms since the epoch: how late it plays. A replay
    // has none.
    at?: number;
    // Alert the sound belongs to, so volume changes reach it while playing,
    // and its media reaches its overlay
    id: string;
    // The same for every copy of the sound, so the window decodes it once:
    // a library sound's file, or a message's tts: cache key. Main always sets
    // it with a sound, as the repeat's copies share its decode.
    key?: string;
    // A TTS alert's speed and pitch, for this sound only
    filters?: AlertFilters;
    // Shown on the alert's overlay when its turn comes
    media?: AlertMedia;
    // How many times it plays in a row, 1 when missing
    repeat?: number;
    // The part of the sound that plays, in seconds: from its start and to
    // its end when missing
    start?: number;
    end?: number;
  };
  // Drops queued and playing alert sounds
  [APP_EVENTS_RESPONSE.ALERT_CLEAR]: void;
  // The file is the sound asked for, failures included
  [APP_EVENTS_RESPONSE.SOUND_DATA]: Reply<{
    file: string;
    data?: Uint8Array;
  }>;
  [APP_EVENTS_RESPONSE.TEST_ALERT]: Reply<{
    id: string;
    // The TEST_ALERT request this answers
    request: number;
    data?: Uint8Array;
    volume: number;
    filters?: AlertFilters;
  }>;
  [APP_EVENTS_RESPONSE.UPDATE_ALERTS_SETTINGS]: Reply;
  [APP_EVENTS_RESPONSE.SEARCH_SOUNDS]: Reply<{
    // Echo of the request, so stale responses can be dropped
    query: string;
    page: number;
    data: MyInstantsSound[];
    hasNextPage: boolean;
  }>;
  [APP_EVENTS_RESPONSE.SET_ALERT_SOUND]: Reply<{
    id: string;
    // The DOWNLOAD_SOUND or IMPORT_SOUND request this answers
    request: number;
    sound?: AlertSound;
  }>;
  [APP_EVENTS_RESPONSE.SET_ALERT_MEDIA]: Reply<{
    id: string;
    // The IMPORT_MEDIA request this answers
    request: number;
    media?: MediaFile;
  }>;
  // A sound or media file deleted from its library, which main took off
  // every alert that had it
  [APP_EVENTS_RESPONSE.ALERT_FILE_REMOVED]: {
    field: "sound" | "media";
    file: string;
  };
  // Pushed when a chat brings a new emote to the active profile
  [APP_EVENTS_RESPONSE.EMOTES]: {
    data: SavedEmote[];
  };
  // Gifts viewers sent that TikTok's list doesn't have. The reply to
  // GET_CUSTOM_GIFTS, pushed again when a LIVE brings a new one.
  [APP_EVENTS_RESPONSE.CUSTOM_GIFTS]: {
    data: CustomGift[];
  };

  // GAMES
  // The game connections: GET_GAMES' and SET_GAMES_SETTINGS' reply, and
  // pushed whenever a connection changes
  [APP_EVENTS_RESPONSE.GAMES]: Reply<{
    data?: GamesData;
  }>;
  [APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS]: Reply;
  // Each command the test ran, with the game's reply
  [APP_EVENTS_RESPONSE.TEST_GAME_ACTION]: Reply<{
    id: string;
    // The request's, failures included
    request: number;
    results: CommandResult[];
  }>;
  // PAIR_ROBLOX's answer, with the paired player's name. Private: GAMES
  // carries the pairing to every page.
  [APP_EVENTS_RESPONSE.ROBLOX_PAIRED]: Reply<{
    // The request's, failures included
    request: number;
    name?: string;
  }>;

  // GAME MODS
  // Every game's mod, in MOD_INSTALL_GAMES' order: GET_MOD_INSTALLS' reply,
  // sent after each change too, and pushed after automatic updates
  [APP_EVENTS_RESPONSE.MOD_INSTALLS]: Reply<{
    data: ModInstall[];
  }>;
  // How an INSTALL_MOD, REMOVE_MOD or PICK_MOD_FOLDER for the game went
  [APP_EVENTS_RESPONSE.MOD_RESULT]: Reply<{
    game: ModInstallGame;
  }>;

  // MINECRAFT PICTURES
  // The library; success is false when the last change failed
  [APP_EVENTS_RESPONSE.MINECRAFT_PICTURES]: Reply<{
    data: MediaFile[];
  }>;
  // The picture browsed for an action, the first when there were several
  [APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE]: Reply<{
    id: string;
    // The IMPORT_MINECRAFT_PICTURE request this answers
    request: number;
    picture?: MediaFile;
  }>;
  // A picture deleted from the library, which main took off every action
  // that had it
  [APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED]: {
    file: string;
  };

  // SOUND LIBRARY
  // success is false when the last upload or removal failed
  [APP_EVENTS_RESPONSE.GET_SOUNDS]: Reply<{
    data: AlertSound[];
  }>;

  // MEDIA LIBRARY
  // success is false when the last change failed
  [APP_EVENTS_RESPONSE.GET_MEDIA]: Reply<{
    data: MediaFile[];
  }>;
  // The ADD_MEDIA_URL request this answers, failures included
  [APP_EVENTS_RESPONSE.ADD_MEDIA_URL]: Reply<{
    url: string;
    media?: MediaFile;
  }>;

  // ABOUT
  [APP_EVENTS_RESPONSE.GET_ABOUT]: Reply<{
    data?: AboutInfo;
  }>;
  // `id` is the document asked for, also when it fails
  [APP_EVENTS_RESPONSE.GET_LICENSE_TEXT]: Reply<{
    id: string;
    data?: LicenseText;
  }>;

  // UPDATES
  // Also pushed whenever the status changes
  [APP_EVENTS_RESPONSE.UPDATE_STATUS]: UpdateStatus;
  [APP_EVENTS_RESPONSE.CHECK_UPDATES]: Reply;
}
