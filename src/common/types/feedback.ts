// Stable codes for what happened, so the UI can react to a code without
// parsing messages. Failures end in _FAILED, successes are in the past tense.
export enum FEEDBACK_CODES {
  UNKNOWN = "unknown",

  // SYSTEM
  PROFILE_CREATED = "profile_created",
  PROFILE_CLONED = "profile_cloned",
  PROFILE_RENAMED = "profile_renamed",
  PROFILE_DELETED = "profile_deleted",
  PROFILE_SWITCHED = "profile_switched",
  PROFILE_IMPORTED = "profile_imported",
  PROFILE_EXPORTED = "profile_exported",
  APP_LOAD_FAILED = "app_load_failed",
  SETTINGS_LOAD_FAILED = "settings_load_failed",
  SETTINGS_SAVE_FAILED = "settings_save_failed",
  PROFILE_LOAD_FAILED = "profile_load_failed",
  PROFILE_SAVE_FAILED = "profile_save_failed",
  PROFILE_CREATE_FAILED = "profile_create_failed",
  PROFILE_CLONE_FAILED = "profile_clone_failed",
  PROFILE_RENAME_FAILED = "profile_rename_failed",
  PROFILE_DELETE_FAILED = "profile_delete_failed",
  PROFILE_FILES_DELETE_FAILED = "profile_files_delete_failed",
  PROFILE_LOCKED = "profile_locked",
  PROFILE_EXISTS = "profile_exists",
  PROFILE_NAME_INVALID = "profile_name_invalid",
  PROFILE_IMPORT_FAILED = "profile_import_failed",
  PROFILE_EXPORT_FAILED = "profile_export_failed",
  PROVIDER_UPDATE_FAILED = "provider_update_failed",
  FQDN_INSTALL_FAILED = "fqdn_install_failed",
  ABOUT_LOAD_FAILED = "about_load_failed",
  LICENSE_LOAD_FAILED = "license_load_failed",
  DEBUG_LOGS_ENABLED = "debug_logs_enabled",
  DEBUG_LOGS_DISABLED = "debug_logs_disabled",
  LOGS_EXPORTED = "logs_exported",
  LOGS_EXPORT_FAILED = "logs_export_failed",
  REPORT_OPEN_FAILED = "report_open_failed",

  // LIVE CONTROLS
  SHORTCUT_TAKEN = "shortcut_taken",
  CONTROL_FAILED = "control_failed",
  REMOTE_ENABLED = "remote_enabled",
  REMOTE_DISABLED = "remote_disabled",
  REMOTE_KEY_RENEWED = "remote_key_renewed",

  // UPDATES
  UPDATE_AVAILABLE = "update_available",
  UPDATE_READY = "update_ready",
  UPDATES_ENABLED = "updates_enabled",
  UPDATES_DISABLED = "updates_disabled",
  TRAY_ENABLED = "tray_enabled",
  TRAY_DISABLED = "tray_disabled",
  UPDATE_CHECK_FAILED = "update_check_failed",
  UPDATE_DOWNLOAD_FAILED = "update_download_failed",
  UPDATE_INSTALL_FAILED = "update_install_failed",
  UPDATE_NOT_INSTALLED = "update_not_installed",

  // SERVER
  SERVER_STARTED = "server_started",
  SERVER_STOPPED = "server_stopped",
  SERVER_START_FAILED = "server_start_failed",

  // CONNECTOR
  CONNECTED = "connected",
  DISCONNECTED = "disconnected",
  LIVE_ENDED = "live_ended",
  RECONNECTING = "reconnecting",
  RECONNECTED = "reconnected",
  CONNECTION_LOST = "connection_lost",
  // Looking for the LIVE after an abnormal stop gave up
  RECONNECT_FAILED = "reconnect_failed",
  CONNECT_FAILED = "connect_failed",
  DISCONNECT_FAILED = "disconnect_failed",
  FEATURES_UPDATE_FAILED = "features_update_failed",
  ACTIVITY_FEED_UPDATED = "activity_feed_updated",
  TWITCH_SIGNED_IN = "twitch_signed_in",
  TWITCH_SIGNED_OUT = "twitch_signed_out",
  TWITCH_SIGN_IN_FAILED = "twitch_sign_in_failed",
  // A refresh's new token couldn't be saved, so the next start signs out
  TWITCH_TOKEN_SAVE_FAILED = "twitch_token_save_failed",

  // TTS
  TTS_VOICES_FAILED = "tts_voices_failed",
  TTS_GENERATION_FAILED = "tts_generation_failed",
  TTS_TEST_BLOCKED = "tts_test_blocked",
  VOICE_CLONED = "voice_cloned",
  VOICE_CLONE_FAILED = "voice_clone_failed",
  VOICE_SAMPLE_FAILED = "voice_sample_failed",
  MICROPHONE_FAILED = "microphone_failed",

  // CHAT TRANSLATION
  TRANSLATION_FAILED = "translation_failed",
  TRANSLATION_TEST_FAILED = "translation_test_failed",

  // MUSIC
  MUSIC_CONNECTED = "music_connected",
  MUSIC_DISCONNECTED = "music_disconnected",
  MUSIC_CONNECT_FAILED = "music_connect_failed",
  MUSIC_DISCONNECT_FAILED = "music_disconnect_failed",
  MUSIC_PLAYBACK_FAILED = "music_playback_failed",
  MUSIC_ADBLOCK_FAILED = "music_adblock_failed",

  // OVERLAYS
  OVERLAY_IMPORTED = "overlay_imported",
  OVERLAY_INSTALLED = "overlay_installed",
  OVERLAY_UPDATED = "overlay_updated",
  OVERLAYS_UPDATED = "overlays_updated",
  OVERLAY_UPDATE_WAITING = "overlay_update_waiting",
  OVERLAY_UPDATES_ENABLED = "overlay_updates_enabled",
  OVERLAY_UPDATES_DISABLED = "overlay_updates_disabled",
  OVERLAY_SAVED = "overlay_saved",
  OVERLAY_REMOVED = "overlay_removed",
  TEST_OVERLAY_ADDED = "test_overlay_added",
  TEST_OVERLAY_REMOVED = "test_overlay_removed",
  OVERLAYS_LOAD_FAILED = "overlays_load_failed",
  OVERLAY_IMPORT_FAILED = "overlay_import_failed",
  OVERLAY_CATALOG_FAILED = "overlay_catalog_failed",
  OVERLAY_INSTALL_FAILED = "overlay_install_failed",
  OVERLAY_UPDATE_FAILED = "overlay_update_failed",
  OVERLAY_CONFIG_FAILED = "overlay_config_failed",
  OVERLAY_SAVE_FAILED = "overlay_save_failed",
  OVERLAY_REMOVE_FAILED = "overlay_remove_failed",
  OVERLAY_SEND_FAILED = "overlay_send_failed",
  GIFTS_FETCH_FAILED = "gifts_fetch_failed",
  TEST_OVERLAY_FAILED = "test_overlay_failed",
  FANS_SAVE_FAILED = "fans_save_failed",
  FANS_LOAD_FAILED = "fans_load_failed",

  // TIMER
  TIMER_PAUSED = "timer_paused",
  TIMER_SAVE_FAILED = "timer_save_failed",
  TIMER_FAILED = "timer_failed",

  // POLLS AND GIVEAWAYS
  POLLS_FAILED = "polls_failed",
  POLL_START_FAILED = "poll_start_failed",
  GIVEAWAY_FAILED = "giveaway_failed",
  WINNERS_LOAD_FAILED = "winners_load_failed",

  // OVERLAY STUDIO
  STUDIO_OVERLAY_ADDED = "studio_overlay_added",
  STUDIO_OVERLAY_REMOVED = "studio_overlay_removed",
  STUDIO_OVERLAY_DUPLICATED = "studio_overlay_duplicated",
  STUDIO_UNSEEN = "studio_unseen",
  STUDIO_FAILED = "studio_failed",
  CAMERA_FAILED = "camera_failed",

  // LIVES
  LIVE_DELETED = "live_deleted",
  HISTORY_CLEARED = "history_cleared",
  LIVE_LOAD_FAILED = "live_load_failed",
  HISTORY_SAVE_FAILED = "history_save_failed",
  HISTORY_CLEAR_FAILED = "history_clear_failed",
  HISTORY_LOAD_FAILED = "history_load_failed",

  // ALERTS
  SOUND_ADDED = "sound_added",
  SOUNDS_UPLOADED = "sounds_uploaded",
  SOUND_REMOVED = "sound_removed",
  ALERT_FAILED = "alert_failed",
  ALERT_SOUND_MISSING = "alert_sound_missing",
  ALERT_SOUND_BROKEN = "alert_sound_broken",
  ALERT_UNSEEN = "alert_unseen",
  ALERTS_LATE = "alerts_late",
  ALERT_TTS_FAILED = "alert_tts_failed",
  SOUNDS_LOAD_FAILED = "sounds_load_failed",
  SOUND_SEARCH_FAILED = "sound_search_failed",
  SOUND_DOWNLOAD_FAILED = "sound_download_failed",
  SOUND_IMPORT_FAILED = "sound_import_failed",
  SOUND_READ_FAILED = "sound_read_failed",
  SOUND_REMOVE_FAILED = "sound_remove_failed",
  MEDIA_ADDED = "media_added",
  MEDIA_HEVC = "media_hevc",
  MEDIA_UPLOADED = "media_uploaded",
  MEDIA_REMOVED = "media_removed",
  MEDIA_LOAD_FAILED = "media_load_failed",
  MEDIA_IMPORT_FAILED = "media_import_failed",
  MEDIA_REMOVE_FAILED = "media_remove_failed",
  EMOTES_SAVE_FAILED = "emotes_save_failed",
  GIFTS_SAVE_FAILED = "gifts_save_failed",

  // GAMES
  GAME_NOT_CONNECTED = "game_not_connected",
  GAME_COMMAND_FAILED = "game_command_failed",
  GAME_BACKLOG_FULL = "game_backlog_full",
  GAME_LISTEN_FAILED = "game_listen_failed",
  GAME_TEST_FAILED = "game_test_failed",
  GAME_ACTION_FAILED = "game_action_failed",
  GAME_PICTURES_ADDED = "game_pictures_added",
  GAME_PICTURE_REMOVED = "game_picture_removed",
  GAME_PICTURES_LOAD_FAILED = "game_pictures_load_failed",
  GAME_PICTURE_IMPORT_FAILED = "game_picture_import_failed",
  GAME_PICTURE_REMOVE_FAILED = "game_picture_remove_failed",
  ROBLOX_PAIRED = "roblox_paired",
  ROBLOX_PAIR_FAILED = "roblox_pair_failed",
  ROBLOX_UNPAIRED = "roblox_unpaired",
  ROBLOX_UNPAIR_FAILED = "roblox_unpair_failed",
  MOD_INSTALLED = "mod_installed",
  MODS_UPDATED = "mods_updated",
  MOD_UPDATE_WAITING = "mod_update_waiting",
  MOD_REMOVED = "mod_removed",
  MOD_FOLDER_SET = "mod_folder_set",
  MOD_UPDATES_ENABLED = "mod_updates_enabled",
  MOD_UPDATES_DISABLED = "mod_updates_disabled",
  MOD_INSTALLS_LOAD_FAILED = "mod_installs_load_failed",
  MOD_INSTALL_FAILED = "mod_install_failed",
  MOD_UPDATE_FAILED = "mod_update_failed",
  MOD_REMOVE_FAILED = "mod_remove_failed",
  MOD_FOLDER_FAILED = "mod_folder_failed",
}

export type FeedbackLevel = "success" | "info" | "warning" | "error";

// Same keys as the log files, so a source also picks where it's logged.
export type FeedbackSource =
  | "system"
  | "connector"
  | "server"
  | "tts"
  | "alerts"
  | "music"
  | "overlays"
  | "games"
  | "translation";

export interface AppError {
  code: FEEDBACK_CODES;
  // Readable text for the user, details stay in the logs
  message: string;
}

// Pushed by main on APP_EVENTS_RESPONSE.NOTIFY
export interface AppNotification {
  id: string;
  level: FeedbackLevel;
  source: FeedbackSource;
  code?: FEEDBACK_CODES;
  message: string;
  timestamp: number;
}

// Shape of every response that reports success, with the reason when it fails.
export type Reply<T extends object = object> = T & {
  success: boolean;
  error?: AppError;
};
