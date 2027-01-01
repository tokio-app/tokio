import { AlertTrigger, Platform, TokioPayload } from "../connector";
import { ControlAction } from "../controls";
import { CameraChunk, CameraFailure } from "../studio";
import {
  ActivityFeed,
  AlertTts,
  GameEdition,
  GameStep,
  GamesSettings,
  ModInstallGame,
  OverlayConfig,
  Profile,
  Shortcuts,
  StudioOverlay,
  GiveawayAction,
  PollAction,
  WheelAction,
  PollsSettings,
  TimerAction,
  TimerSettings,
} from "../../schemas";
import { VoiceData, VoiceSample } from "../store";

export enum APP_EVENTS {
  // INIT
  LOAD_APP = "app:load:all",

  // WINDOW
  MINIMIZE_WINDOW = "app:window:req:minimize",
  MAXIMIZE_WINDOW = "app:window:req:maximize",
  CLOSE_WINDOW = "app:window:req:close",
  SHOW_WINDOW = "app:window:req:show",
  GET_WINDOW_STATE = "app:window:req:state",
  GET_WINDOW_SHOWN = "app:window:req:shown",

  MINIMIZE_MUSIC_WINDOW = "app:music:window:req:minimize",
  MAXIMIZE_MUSIC_WINDOW = "app:music:window:req:maximize",
  CLOSE_MUSIC_WINDOW = "app:music:window:req:close",
  GET_MUSIC_WINDOW_STATE = "app:music:window:req:state",

  // PROFILE
  GET_PROFILE = "app:profile:get",
  SET_PROFILE = "app:profile:set",

  // VOICES
  GET_VOICES = "app:tts:get:voices",

  //TTS PAGE
  UPDATE_TTS_SETTINGS = "app:tts:update:settings",

  // TTS PAGE TESTER
  GET_TTS_TEST = "app:tts:get:test",

  // CHAT TTS
  TTS_PLAYED = "app:tts:played",

  // VOICE CLONING
  PICK_VOICE_SAMPLES = "app:tts:pick:voice-samples",
  CLONE_VOICE = "app:tts:clone-voice",
  ASK_MICROPHONE = "app:tts:ask:microphone",

  //MUSIC PAGE
  UPDATE_MUSIC_SETTINGS = "app:music:update:settings",
  CONNECT_MUSIC = "app:music:req:connect",
  DISCONNECT_MUSIC = "app:music:req:disconnect",
  IS_MUSIC_CONNECTED = "app:music:req:is:connected",

  // SETTINGS
  GET_SETTINGS = "app:settings:get",
  CREATE_PROFILE = "app:settings:create:profile",
  CLONE_PROFILE = "app:settings:clone:profile",
  RENAME_PROFILE = "app:settings:rename:profile",
  DELETE_PROFILE = "app:settings:delete:profile",
  IMPORT_ENTITY = "app:settings:import:entity",
  EXPORT_ENTITY = "app:settings:export:entity",
  EXPORT_LOGS = "app:settings:export:logs",
  // Opens the report window, or brings it to the front
  OPEN_REPORT = "app:report:open",
  SET_PROVIDER = "app:settings:set:provider",
  GET_VOICE_KEYS = "app:settings:get:voice-keys",
  SET_VOICE_KEY = "app:settings:set:voice-key",
  SET_SERVER = "app:settings:set:server",
  SET_AUTO_UPDATES = "app:settings:set:updates",
  SET_OVERLAY_UPDATES = "app:settings:set:overlay-updates",
  SET_MOD_UPDATES = "app:settings:set:mod-updates",
  SET_TRAY = "app:settings:set:tray",
  SET_LOGS = "app:settings:set:logs",
  SET_LANGUAGE = "app:settings:set:language",
  SET_TRANSLATION = "app:settings:set:translation",
  TEST_TRANSLATION = "app:settings:test:translation",
  REQ_FQDN = "app:settings:req:fqdn",
  GET_NETWORK_ADDRESSES = "app:settings:get:network",
  SET_SHORTCUTS = "app:settings:set:shortcuts",
  SUSPEND_SHORTCUTS = "app:settings:suspend:shortcuts",
  SET_REMOTE = "app:settings:set:remote",
  NEW_REMOTE_KEY = "app:settings:new:remote-key",
  // Signs in to Twitch with a device code, replying TWITCH_ACCOUNT. Another
  // sign-in or a sign-out ends one waiting.
  TWITCH_SIGN_IN = "app:settings:twitch:sign-in",
  TWITCH_SIGN_OUT = "app:settings:twitch:sign-out",

  // LIVE CONTROLS
  CONTROL = "app:controls:run",
  GET_CONTROLS = "app:controls:get",

  // MCP
  SETTINGS_FLUSHED = "app:mcp:flushed",

  // HOME
  CONNECT = "app:home:connect",
  DISCONNECT = "app:home:disconnect",
  IS_CONNECTED = "app:home:isconnected",
  ACTIVE_FEATURES = "app:home:activefeatures",
  GET_LIVE_SESSION = "app:home:session",
  SET_ACTIVITY_FEED = "app:home:set:feed",
  GET_LIVE_GIFTERS = "app:home:gifters",
  GET_SONGS = "app:home:songs",
  // The platforms the profile connects to, picked on Home
  SET_PLATFORMS = "app:home:set:platforms",
  // The names typed for them, saved without connecting
  SET_CHANNELS = "app:home:set:channels",

  // LIVES
  GET_LIVES = "app:lives:get",
  GET_LIVE = "app:lives:get:live",
  GET_GIFTERS = "app:lives:get:gifters",
  DELETE_LIVE = "app:lives:delete",
  CLEAR_LIVES = "app:lives:clear",

  // OVERLAYS
  IMPORT_OVERLAY = "app:overlays:add",
  GET_OVERLAYS = "app:overlays:get",
  GET_OVERLAY_CONFIG = "app:overlays:get:config",
  SAVE_OVERLAY_CONFIG = "app:overlays:save:config",
  GET_GIFTS = "app:overlays:get:gifts",
  SEND_OVERLAY_DATA = "app:overlays:send:data",
  TEST_OVERLAY = "app:overlays:test",
  REMOVE_OVERLAY = "app:overlays:remove",
  GET_OVERLAY_CATALOG = "app:overlays:get:catalog",
  INSTALL_OVERLAY = "app:overlays:install",

  // TOOLS
  GET_TEST_OVERLAYS = "app:tools:overlays:get",
  ADD_TEST_OVERLAY = "app:tools:overlays:add",
  REMOVE_TEST_OVERLAY = "app:tools:overlays:remove",
  SEND_TEST_EVENTS = "app:tools:overlays:test",
  GET_TIMER = "app:tools:timer:get",
  SET_TIMER_SETTINGS = "app:tools:timer:set",
  TIMER_CONTROL = "app:tools:timer:control",
  ADJUST_TIMER = "app:tools:timer:adjust",
  GET_POLLS = "app:tools:polls:get",
  SET_POLLS_SETTINGS = "app:tools:polls:set",
  POLL_CONTROL = "app:tools:polls:poll",
  GIVEAWAY_CONTROL = "app:tools:polls:giveaway",
  WHEEL_CONTROL = "app:tools:polls:wheel",
  CLEAR_WINNERS = "app:tools:polls:winners:clear",
  GET_FANS = "app:tools:fans:get",

  // OVERLAY STUDIO
  GET_STUDIO = "app:studio:get",
  ADD_STUDIO_OVERLAY = "app:studio:add",
  SAVE_STUDIO_OVERLAY = "app:studio:save",
  REMOVE_STUDIO_OVERLAY = "app:studio:remove",
  TEST_STUDIO_OVERLAY = "app:studio:test",
  CHECK_WEB_PAGE = "app:studio:webpage:check",
  GET_CAMERAS = "app:studio:cameras:get",
  CAMERA_FRAME = "app:studio:cameras:frame",
  CAMERA_FAILED = "app:studio:cameras:failed",

  // ALERTS
  UPDATE_ALERTS_SETTINGS = "app:alerts:update:settings",
  SEARCH_SOUNDS = "app:alerts:search:sounds",
  DOWNLOAD_SOUND = "app:alerts:download:sound",
  IMPORT_SOUND = "app:alerts:import:sound",
  IMPORT_MEDIA = "app:alerts:import:media",
  TEST_ALERT = "app:alerts:test",
  GET_SOUND_DATA = "app:alerts:get:sound:data",
  SHOW_ALERT_MEDIA = "app:alerts:show:media",
  HIDE_ALERT_MEDIA = "app:alerts:hide:media",
  ALERT_PROBLEM = "app:alerts:problem",
  GET_CUSTOM_GIFTS = "app:alerts:get:gifts",

  // GAMES
  GET_GAMES = "app:games:get",
  SET_GAMES_SETTINGS = "app:games:set",
  UPDATE_GAMES_SETTINGS = "app:games:update:settings",
  TEST_GAME_ACTION = "app:games:test",
  TEST_GAMES_OVERLAY = "app:games:test:overlay",
  PAIR_ROBLOX = "app:games:roblox:pair",
  UNPAIR_ROBLOX = "app:games:roblox:unpair",

  // GAME MODS
  GET_MOD_INSTALLS = "app:games:mods:get",
  INSTALL_MOD = "app:games:mods:install",
  REMOVE_MOD = "app:games:mods:remove",
  PICK_MOD_FOLDER = "app:games:mods:folder",

  // MINECRAFT PICTURES
  GET_MINECRAFT_PICTURES = "app:games:pictures:get",
  IMPORT_MINECRAFT_PICTURE = "app:games:pictures:import",
  REMOVE_MINECRAFT_PICTURE = "app:games:pictures:remove",

  // SOUND LIBRARY
  GET_SOUNDS = "app:sounds:get",
  UPLOAD_SOUNDS = "app:sounds:upload",
  REMOVE_SOUND = "app:sounds:remove",

  // MEDIA LIBRARY
  GET_MEDIA = "app:media:get",
  UPLOAD_MEDIA = "app:media:upload",
  REMOVE_MEDIA = "app:media:remove",
  ADD_MEDIA_URL = "app:media:add:url",

  // ABOUT
  GET_ABOUT = "app:about:get",
  GET_LICENSE_TEXT = "app:about:get:license",

  // UPDATES
  GET_UPDATE_STATUS = "app:updates:get",
  CHECK_UPDATES = "app:updates:check",
  INSTALL_UPDATE = "app:updates:install",
}

// What an alert test plays: a library sound, a sound's URL or a message
// A TTS test's sample comes from the platform (samplePlatform), TikTok's
// when it's missing
export type AlertTestSource =
  | { file: string }
  | { url: string }
  | { tts: AlertTts; trigger: AlertTrigger; platform?: Platform };

export interface AppEventsMap {
  // INIT
  [APP_EVENTS.LOAD_APP]: void;

  // WINDOW
  [APP_EVENTS.MINIMIZE_WINDOW]: void;
  [APP_EVENTS.MAXIMIZE_WINDOW]: void;
  [APP_EVENTS.CLOSE_WINDOW]: void;
  [APP_EVENTS.SHOW_WINDOW]: void;
  [APP_EVENTS.GET_WINDOW_STATE]: void;
  [APP_EVENTS.GET_WINDOW_SHOWN]: void;

  [APP_EVENTS.MINIMIZE_MUSIC_WINDOW]: void;
  [APP_EVENTS.MAXIMIZE_MUSIC_WINDOW]: void;
  [APP_EVENTS.CLOSE_MUSIC_WINDOW]: void;
  [APP_EVENTS.GET_MUSIC_WINDOW_STATE]: void;

  // PROFILE
  [APP_EVENTS.GET_PROFILE]: void;
  [APP_EVENTS.SET_PROFILE]: { file: string };

  //VOICES
  [APP_EVENTS.GET_VOICES]: void;

  //TTS PAGE
  // `file`: the profile the change was made on, else the active one, as in
  // the other sections' saves
  [APP_EVENTS.UPDATE_TTS_SETTINGS]: {
    settings: Profile["tts"];
    file?: string;
  };

  //TTS PAGE TESTER AND VOICE PREVIEWS
  [APP_EVENTS.GET_TTS_TEST]: {
    // Echoed in the response, so each listener knows its own tests
    id: string;
    text: string;
    voice: VoiceData;
    // The tester's, which reads its message like chat: with these banned
    // words, replacements and emoji setting. Previews say their line as is.
    settings?: Profile["tts"];
  };

  // CHAT TTS
  // The window is done with a TTS_AUDIO message, so main can make the next
  [APP_EVENTS.TTS_PLAYED]: { id: number };

  // VOICE CLONING
  // Browses for audio files to clone a voice from: main reads them and sends
  // their bytes back, so it never reads a path the window names
  [APP_EVENTS.PICK_VOICE_SAMPLES]: void;
  // Clones a voice with the engine from the files and recordings
  [APP_EVENTS.CLONE_VOICE]: {
    // Echoed in the reply, failures included
    id: string;
    engine: string;
    name: string;
    samples: VoiceSample[];
  };
  // Asks the system for the microphone first where it needs asking (macOS)
  [APP_EVENTS.ASK_MICROPHONE]: void;

  //MUSIC PAGE
  [APP_EVENTS.UPDATE_MUSIC_SETTINGS]: {
    settings: Profile["music"];
    file?: string;
  };

  [APP_EVENTS.CONNECT_MUSIC]: {
    name: string;
    key: string;
    block_ads: boolean;
  };

  [APP_EVENTS.DISCONNECT_MUSIC]: void;
  [APP_EVENTS.IS_MUSIC_CONNECTED]: void;

  // SETTINGS
  [APP_EVENTS.GET_SETTINGS]: void;

  [APP_EVENTS.CREATE_PROFILE]: {
    name: string;
  };

  [APP_EVENTS.CLONE_PROFILE]: {
    name: string;
    ref: string;
  };

  // A new name for the profile in that file. The file keeps its own name, so
  // its fans, LIVE history and timer stay where they are.
  [APP_EVENTS.RENAME_PROFILE]: {
    file: string;
    name: string;
  };

  // A profile that isn't the active one, with its fans and LIVE history
  [APP_EVENTS.DELETE_PROFILE]: {
    file: string;
  };

  [APP_EVENTS.IMPORT_ENTITY]: void;

  [APP_EVENTS.EXPORT_ENTITY]: {
    file: string;
  };

  [APP_EVENTS.EXPORT_LOGS]: void;

  [APP_EVENTS.OPEN_REPORT]: void;

  [APP_EVENTS.SET_PROVIDER]: {
    name: string;
    key: string;
    type: "connector";
  };

  [APP_EVENTS.GET_VOICE_KEYS]: void;

  [APP_EVENTS.SET_VOICE_KEY]: {
    engine: string;
    key: string;
  };

  [APP_EVENTS.SET_SERVER]: {
    enabled: boolean;
  };

  [APP_EVENTS.SET_AUTO_UPDATES]: {
    enabled: boolean;
  };
  [APP_EVENTS.SET_OVERLAY_UPDATES]: {
    enabled: boolean;
  };
  [APP_EVENTS.SET_MOD_UPDATES]: {
    enabled: boolean;
  };
  [APP_EVENTS.SET_TRAY]: {
    enabled: boolean;
  };
  [APP_EVENTS.SET_LOGS]: {
    enabled: boolean;
  };
  // "system", or a tag in APP_LANGUAGES
  [APP_EVENTS.SET_LANGUAGE]: {
    language: string;
  };
  // Chat translation's language: a code in TRANSLATION_LANGUAGES, or "" for
  // off
  [APP_EVENTS.SET_TRANSLATION]: {
    language: string;
  };
  // id: the tester's own, echoed so a late reply is ignored
  [APP_EVENTS.TEST_TRANSLATION]: {
    id: string;
    text: string;
  };

  [APP_EVENTS.REQ_FQDN]: void;
  [APP_EVENTS.GET_NETWORK_ADDRESSES]: void;
  // An Electron accelerator per action, "" for none
  [APP_EVENTS.SET_SHORTCUTS]: { shortcuts: Shortcuts };
  // While a shortcut field records, so its keys reach the field
  [APP_EVENTS.SUSPEND_SHORTCUTS]: { suspended: boolean };
  // The phone remote and the control API. Turning it on makes a key when
  // there's none; both echo the settings, which carry the key.
  [APP_EVENTS.SET_REMOTE]: { enabled: boolean };
  // Replaces the key, so every device with the old link stops working
  [APP_EVENTS.NEW_REMOTE_KEY]: void;
  [APP_EVENTS.TWITCH_SIGN_IN]: void;
  [APP_EVENTS.TWITCH_SIGN_OUT]: void;

  // LIVE CONTROLS
  // pause toggles without paused, and sets it with
  [APP_EVENTS.CONTROL]: { action: ControlAction; paused?: boolean };
  // Answered by CONTROLS
  [APP_EVENTS.GET_CONTROLS]: void;

  // MCP
  // The window sent the saves FLUSH_SETTINGS asked for
  [APP_EVENTS.SETTINGS_FLUSHED]: { id: string };

  // HOME
  // The profile's platforms connect: username is TikTok's, channels the
  // others' that take one (Twitch's is the account signed in to)
  [APP_EVENTS.CONNECT]: {
    username: string;
    channels?: Partial<Record<Platform, string>>;
    // Only these of the profile's platforms, all of them when missing
    platforms?: Platform[];
  };
  // One platform, the others staying on, or every one without it
  [APP_EVENTS.DISCONNECT]: { platform?: Platform } | void;
  [APP_EVENTS.IS_CONNECTED]: void;
  [APP_EVENTS.ACTIVE_FEATURES]: {
    tts?: boolean;
    music?: boolean;
    alerts?: boolean;
  };
  [APP_EVENTS.GET_LIVE_SESSION]: void;
  // Main replies LIVE_SESSION without the events the feed no longer shows
  [APP_EVENTS.SET_ACTIVITY_FEED]: { feed: ActivityFeed };
  [APP_EVENTS.GET_LIVE_GIFTERS]: void;
  [APP_EVENTS.GET_SONGS]: void;
  [APP_EVENTS.SET_PLATFORMS]: { platforms: Platform[] };
  // Saves the profile's names as CONNECT would, without connecting: username
  // is TikTok's, channels the others' that take one. A platform that's on
  // keeps its own. `file`: the profile they were typed on, else the active one.
  [APP_EVENTS.SET_CHANNELS]: {
    file?: string;
    username?: string;
    channels?: Partial<Record<Platform, string>>;
  };

  // LIVES
  [APP_EVENTS.GET_LIVES]: void;
  // A finished LIVE, by when it started
  [APP_EVENTS.GET_LIVE]: { startedAt: number };
  // The top gifters of the finished LIVEs that started from `from` (included)
  // to `to` (left out), in ms; either end can be left out. With a query, the
  // ones whose name or @handle has it.
  [APP_EVENTS.GET_GIFTERS]: { from?: number; to?: number; query?: string };
  // Both are answered with LIVES: what main holds after them
  [APP_EVENTS.DELETE_LIVE]: { startedAt: number };
  [APP_EVENTS.CLEAR_LIVES]: void;

  // OVERLAYS
  [APP_EVENTS.IMPORT_OVERLAY]: void;
  [APP_EVENTS.GET_OVERLAYS]: void;
  [APP_EVENTS.GET_OVERLAY_CONFIG]: { id: string };
  [APP_EVENTS.GET_GIFTS]: void;
  [APP_EVENTS.SAVE_OVERLAY_CONFIG]: {
    id: string;
    config: OverlayConfig;
  };
  [APP_EVENTS.SEND_OVERLAY_DATA]: {
    id: string;
    payload: TokioPayload;
  };
  [APP_EVENTS.TEST_OVERLAY]: {
    id: string;
  };
  [APP_EVENTS.REMOVE_OVERLAY]: { id: string };
  [APP_EVENTS.GET_OVERLAY_CATALOG]: void;
  // Installs the catalog's version of an official overlay, or updates the
  // installed one. `version` is the one the page showed, so a breaking
  // version out since then isn't installed unasked.
  [APP_EVENTS.INSTALL_OVERLAY]: { id: string; version: string };

  // TOOLS
  [APP_EVENTS.GET_TEST_OVERLAYS]: void;
  [APP_EVENTS.ADD_TEST_OVERLAY]: { name: string };
  [APP_EVENTS.REMOVE_TEST_OVERLAY]: { id: string };
  [APP_EVENTS.SEND_TEST_EVENTS]: { id: string };
  // The countdown timer's requests are answered by its TIMER push
  [APP_EVENTS.GET_TIMER]: void;
  [APP_EVENTS.SET_TIMER_SETTINGS]: { settings: TimerSettings };
  [APP_EVENTS.TIMER_CONTROL]: { action: TimerAction };
  // Adds the seconds to the clock, or removes them when negative
  [APP_EVENTS.ADJUST_TIMER]: { seconds: number };
  // Polls and giveaways' requests are answered by its POLLS push
  [APP_EVENTS.GET_POLLS]: void;
  [APP_EVENTS.SET_POLLS_SETTINGS]: { settings: PollsSettings };
  // Start runs the Poll tab's saved setup
  [APP_EVENTS.POLL_CONTROL]: { action: PollAction };
  // Open runs the Giveaway tab's saved setup. A redraw names the place of
  // the winner it replaces.
  [APP_EVENTS.GIVEAWAY_CONTROL]: { action: GiveawayAction; winner?: number };
  // Show runs the Wheel tab's saved setup; spins count only while shown
  [APP_EVENTS.WHEEL_CONTROL]: { action: WheelAction };
  // Forgets the active profile's past winners
  [APP_EVENTS.CLEAR_WINNERS]: void;
  [APP_EVENTS.GET_FANS]: void;

  // OVERLAY STUDIO
  // Each is answered by STUDIO, failures included
  [APP_EVENTS.GET_STUDIO]: void;
  // The page picks the id (a new UUID) and the name ("Overlay N"). copy is
  // the id of the overlay to duplicate, whose name is then "<name> copy"
  [APP_EVENTS.ADD_STUDIO_OVERLAY]: { id: string; name: string; copy?: string };
  // The editor's autosave
  [APP_EVENTS.SAVE_STUDIO_OVERLAY]: { overlay: StudioOverlay };
  [APP_EVENTS.REMOVE_STUDIO_OVERLAY]: { id: string };
  // Plays every element that reacts once, with sample values, on stream; with
  // item, only that group (with its elements) or element
  // spoken: the messages the editor makes with TEST_ALERT's studio, which
  // main then doesn't make again
  [APP_EVENTS.TEST_STUDIO_OVERLAY]: {
    id: string;
    item?: string;
    spoken?: string[];
  };
  // Whether a web page element's site lets other pages show it, answered by
  // CHECK_WEB_PAGE
  [APP_EVENTS.CHECK_WEB_PAGE]: { url: string };
  // Answered by CAMERAS
  [APP_EVENTS.GET_CAMERAS]: void;
  // One encoded chunk of a capture main asked for, by the capture's id
  [APP_EVENTS.CAMERA_FRAME]: CameraChunk;
  // A capture couldn't start, or its camera went away: the window tries
  // again while main still asks for it
  [APP_EVENTS.CAMERA_FAILED]: { id: string; reason: CameraFailure };

  // ALERTS
  [APP_EVENTS.UPDATE_ALERTS_SETTINGS]: {
    settings: Profile["alerts"];
    file?: string;
  };
  [APP_EVENTS.SEARCH_SOUNDS]: {
    // Without a query, trending sounds are returned.
    query?: string;
    page: number;
  };
  // `request` comes back on SET_ALERT_SOUND, so the page keeps the newest pick
  [APP_EVENTS.DOWNLOAD_SOUND]: {
    id: string;
    request: number;
    url: string;
    name: string;
  };
  [APP_EVENTS.IMPORT_SOUND]: {
    id: string;
    request: number;
  };
  // `request` comes back on SET_ALERT_MEDIA, so the page keeps the newest pick
  [APP_EVENTS.IMPORT_MEDIA]: {
    id: string;
    request: number;
  };
  // A TTS test speaks the message filled with a sample of the trigger
  [APP_EVENTS.TEST_ALERT]: AlertTestSource & {
    volume: number;
    // Identifies the test: the alert id, or the url for previews
    id: string;
    // Comes back on the reply, so a late one for an older test is dropped
    request: number;
    // An Overlay Studio sound element's message: main also sends what it
    // made to the overlay's pages, so a Test makes it once
    studio?: { overlay: string; element: string };
  };
  // A library sound's bytes, for the alert editor's waveform
  [APP_EVENTS.GET_SOUND_DATA]: {
    file: string;
  };
  // An alert with media is about to play in the window's queue: main shows it
  // on the alert's overlay when its turn comes.
  [APP_EVENTS.SHOW_ALERT_MEDIA]: {
    // The alert, whose overlay connects with its id
    id: string;
    file: string;
    // Seconds until its turn, and how long the turn lasts
    delay: number;
    duration: number;
    volume: number;
    // A video's cut, see AlertMedia
    start: number;
    end: number | null;
    // From a Test, whose notice says at once that no page shows it
    test?: boolean;
  };
  // A Test was stopped, with the alert's media still on its overlay
  [APP_EVENTS.HIDE_ALERT_MEDIA]: { id: string };
  // What the window's queue couldn't do as it should, for main to say: play
  // an alert's sound (it can't be decoded), or keep up, by the seconds one
  // waited, mostly for the alert named
  [APP_EVENTS.ALERT_PROBLEM]:
    | { problem: "sound"; id: string }
    | { problem: "late"; id: string; seconds: number };
  [APP_EVENTS.GET_CUSTOM_GIFTS]: void;

  // GAMES
  // The connections' requests are answered by the GAMES push
  [APP_EVENTS.GET_GAMES]: void;
  // Only the games it names change, so a page or MCP sending one game's
  // switch can't wipe another's
  [APP_EVENTS.SET_GAMES_SETTINGS]: { settings: Partial<GamesSettings> };
  [APP_EVENTS.UPDATE_GAMES_SETTINGS]: {
    settings: Profile["games"];
    file?: string;
  };
  // Runs the steps with a sample of the trigger in the connected game
  [APP_EVENTS.TEST_GAME_ACTION]: {
    // The action, which the reply names
    id: string;
    edition: GameEdition;
    trigger: AlertTrigger;
    // Where the trigger's sample comes from (samplePlatform)
    platform?: Platform;
    steps: GameStep[];
    // Comes back on the reply, so a late one for an older test is dropped
    request: number;
  };
  // Lights up the action's row on the games overlay, as a run does
  [APP_EVENTS.TEST_GAMES_OVERLAY]: {
    id: string;
  };
  // Pairs Tokio with the Roblox player whose game shows the code, answered
  // by ROBLOX_PAIRED
  [APP_EVENTS.PAIR_ROBLOX]: {
    code: string;
    // Comes back on the reply, so a late one for an older try is dropped
    request: number;
  };
  // Forgets the paired player, answered by the GAMES push
  [APP_EVENTS.UNPAIR_ROBLOX]: void;

  // GAME MODS
  // Each game's Tokio mod on this computer, answered by MOD_INSTALLS, which
  // every change below also sends
  [APP_EVENTS.GET_MOD_INSTALLS]: void;
  // Installs or updates to the version the page shows, which main looks up
  // in its own catalog. `replace` is the streamer's OK to replace another
  // mod's version.dll. Answered by MOD_RESULT.
  [APP_EVENTS.INSTALL_MOD]: {
    game: ModInstallGame;
    version: string;
    replace?: boolean;
  };
  // Deletes Tokio's own mod file, answered by MOD_RESULT
  [APP_EVENTS.REMOVE_MOD]: { game: ModInstallGame };
  // Browses for the folder the mod goes in, answered by MOD_RESULT unless
  // the dialog is canceled
  [APP_EVENTS.PICK_MOD_FOLDER]: { game: ModInstallGame };

  // MINECRAFT PICTURES
  [APP_EVENTS.GET_MINECRAFT_PICTURES]: void;
  // Browses for pictures to add, the first going on the action, which
  // SET_MINECRAFT_PICTURE names. `request` comes back on it, so the page keeps
  // the newest pick
  [APP_EVENTS.IMPORT_MINECRAFT_PICTURE]: {
    id: string;
    request: number;
  };
  [APP_EVENTS.REMOVE_MINECRAFT_PICTURE]: {
    file: string;
  };

  // SOUND LIBRARY
  [APP_EVENTS.GET_SOUNDS]: void;
  [APP_EVENTS.UPLOAD_SOUNDS]: void;
  [APP_EVENTS.REMOVE_SOUND]: {
    file: string;
  };

  // MEDIA LIBRARY
  [APP_EVENTS.GET_MEDIA]: void;
  [APP_EVENTS.UPLOAD_MEDIA]: void;
  [APP_EVENTS.REMOVE_MEDIA]: {
    file: string;
  };
  // Downloads an image or video into the library
  [APP_EVENTS.ADD_MEDIA_URL]: {
    url: string;
  };

  // ABOUT
  [APP_EVENTS.GET_ABOUT]: void;
  // A document or package id from GET_ABOUT
  [APP_EVENTS.GET_LICENSE_TEXT]: { id: string };

  // UPDATES
  [APP_EVENTS.GET_UPDATE_STATUS]: void;
  [APP_EVENTS.CHECK_UPDATES]: void;
  // Restarts into the downloaded update, or opens the release page on macOS
  [APP_EVENTS.INSTALL_UPDATE]: void;
}
