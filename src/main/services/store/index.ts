import {
  ActivityFeed,
  AlertSound,
  AppProvider,
  AppSettings,
  EntityMetadata,
  GameAction,
  GamesSettingsSchema,
  isRecord,
  MediaFile,
  OverlayMetadata,
  Profile,
  ProfileSchema,
  RemoteSettingsSchema,
  RobloxAccount,
  SavedEmote,
  ShortcutsSchema,
  StoreSchema,
  StoreZodSchema,
  StudioElement,
  StudioOverlay,
  StudioOverlaySchema,
  TestOverlay,
  TwitchAccount,
} from "@/common/schemas";
import type { MessageKey } from "@/common/i18n";
import { Emotes, Platform } from "@/common/types";
import {
  AUDIO_EXTENSIONS,
  defaultProfile,
  formatError,
  idPlatform,
  IMAGE_EXTENSIONS,
  MEDIA_EXTENSIONS,
  pickedAlert,
  studioElements,
  triggersOf,
} from "@/common/util";
import { defaultStoreData } from "@/common/util/constants/store";
import { cleanText } from "@/helper/chat";
import { isMissing, removeWithRetry, writeFileAtomic } from "@/helper/fs";
import { t } from "@/helper/i18n";
import { isInside } from "@/helper/path";
import { track } from "@/helper/quit";
import Logger from "@/logger";
import { hidePath } from "@/logger/redact";
import { ConnectorService } from "@/services/connector";
import { isCleared } from "@/services/history";
import { JSONManagerService } from "@/services/json";
import { PathManagerService } from "@/services/path";
import { TranslationService } from "@/services/translation";
import { TTSService } from "@/services/tts";
import { safeStorage } from "electron";
import { access, readdir, readFile, unlink } from "fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, extname, join, parse, resolve } from "path";
import { z } from "zod";
import { Service } from "../shared";

type Providers = {
  tts: TTSService;
  connector: ConnectorService;
  translation: TranslationService;
};

// The accounts Tokio signs in to, each with its token in `key`
type Accounts = AppSettings["accounts"];
type AccountKind = keyof Accounts;

// safeStorage output starts with "v" and two digits: v10 and v11 so far, and a
// newer key provider adds its own. Anything else was saved while encryption
// was unavailable, as plain text.
const isEncrypted = (key: string) =>
  /^v\d\d$/.test(Buffer.from(key, "base64").subarray(0, 3).toString("latin1"));

// A profile's name in lowercase ASCII letters, digits, "-" and "_", for its
// file and its export's
export const profileSlug = (name: string) =>
  cleanText(name, { asciiOnly: true })
    .replace(/[^a-z0-9_-]+/g, "-")
    .slice(0, 64)
    .replace(/^-+|-+$/g, "") || "profile";

// How long live events go without reading again an active profile that failed
export const LOAD_RETRY_MS = 30_000;

// The most saved emotes per platform that no alert, game action or Studio
// item uses (the user's call): past it, those seen longest ago go
const MAX_UNUSED_EMOTES = 300;

export class StoreManagerService extends Service {
  private _jsonManagerService!: JSONManagerService;
  private _pathManagerService!: PathManagerService;
  private _providers!: Providers;
  private _storeFilePath!: string;
  private _storeData: StoreSchema | null = null;
  private _memoryProfile: Profile | null = null;
  private _rebuilt = false;
  private _corruptedBackup: string | null = null;
  // Emote saves run one after another, so one doesn't drop another's emotes.
  private _emoteSave: Promise<unknown> = Promise.resolve();
  // The store's own saves, chained by _queueSave. saveFile never rejects.
  private _saving: Promise<boolean> = Promise.resolve(true);
  // Emotes whose image was already compared since the app started
  private _checkedEmotes = new Set<string>();
  // When each emote was last in a chat this run (a count, never saved), so
  // the cap drops those seen longest ago
  private _emotesSeen = new Map<string, number>();
  private _emoteClock = 0;
  // Saved key (encrypted, in base64) → the key. Filled at startup and as keys
  // change, so reads don't wait for safeStorage's async calls.
  private _keys = new Map<string, string>();
  // The active profile's last update, which memory holds once it's written
  private _profileWrite: Promise<unknown> = Promise.resolve();
  // New profiles' files, from their pick until they're listed
  private _reservedFiles = new Set<string>();
  // The active file's last failed load, so live events don't read it each time
  private _failedLoad: { file: string; at: number } | null = null;
  // The last failed emote save, so chats don't write a broken file each time
  private _failedEmotes: { file: string; at: number } | null = null;

  // fresh waits for updates still writing and retries a failed file at once.
  public async getProfileData({ fresh = false }: { fresh?: boolean } = {}) {
    if (fresh) {
      // Another update may start while one is waited for
      let write: Promise<unknown>;
      do {
        write = this._profileWrite;
        await write;
      } while (write !== this._profileWrite);
    }
    if (this._memoryProfile !== null) return this._memoryProfile;
    const file = this._activeProfileFile();
    const failed = this._failedLoad;
    if (
      !fresh &&
      failed?.file === file &&
      performance.now() - failed.at < LOAD_RETRY_MS
    ) {
      return null;
    }
    const loaded = await this._getProfileData();
    if (file === this._activeProfileFile()) {
      this._failedLoad = loaded ? null : { file, at: performance.now() };
    }
    // A switch or an update while this was loading holds the newer profile.
    this._memoryProfile ??= loaded;
    return this._memoryProfile;
  }

  public async initialize(
    storeName: string,
    providers: Providers,
    jsonManagerService: JSONManagerService,
    pathManagerService: PathManagerService,
  ): Promise<void> {
    if (this._storeData) return;

    this._pathManagerService = pathManagerService;
    this._jsonManagerService = jsonManagerService;
    this._providers = providers;
    this._storeFilePath = join(
      this._pathManagerService.folders.settingsFolder,
      `${storeName}.json`,
    );

    let data: StoreSchema | null = null;

    try {
      // Read once: a store held for a moment throws instead of being replaced.
      const read = await this._readChecked(this._storeFilePath, StoreZodSchema);
      data = read.data;
      if (read.raw && !data) {
        this._corruptedBackup = await this._backupCorrupted(
          this._storeFilePath,
          read.raw,
        );
      }

      if (!data) {
        await this._generatePhysicalDefaults();
        data = structuredClone(defaultStoreData);
        const profiles = await this._findProfiles();
        data.profiles = profiles.map(({ file, profile }) => ({
          file,
          name: profile.name,
        }));
        // Default's entry, under the name it was saved with
        const activeFile = data.settings.activeProfile.file;
        const active = data.profiles.find((p) => p.file === activeFile);
        if (active) data.settings.activeProfile = { ...active };
        const { soundsFolder, mediaFolder, minecraftFolder } =
          this._pathManagerService.folders;
        const alerts = profiles.flatMap(({ profile }) => profile.alerts.items);
        data.settings.sounds = await this._findFiles(
          soundsFolder,
          AUDIO_EXTENSIONS,
          alerts.map((alert) => alert.sound),
          "main.store.recoveredSound",
        );
        data.settings.media = await this._findFiles(
          mediaFolder,
          MEDIA_EXTENSIONS,
          alerts.map((alert) => alert.media),
          "main.store.recoveredMedia",
        );
        data.settings.minecraftPictures = await this._findFiles(
          minecraftFolder,
          IMAGE_EXTENSIONS,
          profiles.flatMap(({ profile }) =>
            profile.games.actions.map((action) => action.overlay.image),
          ),
          "main.store.recoveredPicture",
        );
        this._rebuilt = true;
        await this._jsonManagerService.saveFile(
          this._storeFilePath,
          StoreZodSchema,
          data,
        );
      } else {
        await this._decryptKeys(data.settings);
        const conn_p = this._withKey(data.settings.activeConnProvider);
        this._providers.connector.setProvider(conn_p.name, conn_p.key);
        this._providers.connector.setTwitchAccount(
          this._account(data.settings, "twitch"),
        );
        // Speaks the voices saved before the engines were combined.
        this._providers.tts.setProvider(data.settings.activeTTSProvider.name);
        for (const saved of data.settings.providers.tts) {
          const { name, key } = this._withKey(saved);
          if (key) this._providers.tts.setEngineKey(name, key);
        }
      }
      this._applyTranslation(data.settings);
      this._storeData = data;
    } catch (error) {
      Logger.error(
        `<System> Fatal: Unable to initialize JSON store -- ${formatError(error)}`,
        this._logFile,
        error,
      );
      throw new Error("Unable to initialize store.", { cause: error });
    }
  }

  private _activeProfileFile() {
    return this._storeData?.settings.activeProfile.file || "default.json";
  }

  private async _getProfileData() {
    return await this._jsonManagerService.loadFile(
      join(
        this._pathManagerService.folders.profilesFolder,
        this._activeProfileFile(),
      ),
      ProfileSchema,
    );
  }

  private async _generatePhysicalDefaults(): Promise<void> {
    const defaultProfilePath = join(
      this._pathManagerService.folders.profilesFolder,
      "default.json",
    );

    // The store can be rebuilt (missing or corrupted) while the user's Default
    // profile is fine, so only write it when it's missing or invalid.
    const { raw, data } = await this._readChecked(
      defaultProfilePath,
      ProfileSchema,
    );
    if (data) return;
    if (raw) await this._backupCorrupted(defaultProfilePath, raw);

    await this._jsonManagerService.saveFile(
      defaultProfilePath,
      ProfileSchema,
      defaultProfile,
    );
  }

  /**
   * Whether initialize started from the defaults (first run, or a missing or
   * corrupted store). Things only the store knew, like overlays, are then
   * recovered by the caller.
   */
  public wasRebuilt(): boolean {
    return this._rebuilt;
  }

  /** Where initialize copied a store file that didn't load, if it did. */
  public corruptedBackup(): string | null {
    return this._corruptedBackup;
  }

  // Profile files outlive a rebuilt store, so list the ones that still load.
  // One that can't be read throws, so a held file isn't left out of the list.
  private async _findProfiles(): Promise<{ file: string; profile: Profile }[]> {
    const folder = this._pathManagerService.folders.profilesFolder;
    const files = (await readdir(folder))
      .filter((file) => extname(file) === ".json")
      .sort();

    const profiles: { file: string; profile: Profile }[] = [];
    for (const file of files) {
      const { data: profile } = await this._readChecked(
        join(folder, file),
        ProfileSchema,
      );
      if (profile) profiles.push({ file, profile });
    }

    // Default first, like a fresh store.
    const isDefault = (p: { file: string }) =>
      p.file === defaultStoreData.profiles[0].file;
    return [
      ...profiles.filter(isDefault),
      ...profiles.filter((p) => !isDefault(p)),
    ];
  }

  // Alerts keep the names of the sounds and media they use, game actions the
  // pictures'. Files nothing uses lost their name, they're listed anyway so
  // they can be deleted. A folder that's there but can't be read throws.
  private async _findFiles(
    folder: string,
    extensions: string[],
    used: (AlertSound | null)[],
    label: MessageKey,
  ): Promise<AlertSound[]> {
    const files = new Set(
      (
        await readdir(folder).catch((error: unknown) => {
          if (isMissing(error)) return [];
          throw error;
        })
      )
        .filter((file) => extensions.includes(extname(file).slice(1)))
        .sort(),
    );

    const found = new Map<string, AlertSound>();
    for (const entry of used) {
      if (entry && files.has(entry.file) && !found.has(entry.file)) {
        // Without the duration media alerts also keep
        found.set(entry.file, { name: entry.name, file: entry.file });
      }
    }

    let unnamed = 0;
    for (const file of files) {
      if (!found.has(file)) {
        found.set(file, {
          name: t(label, { number: String(++unnamed) }),
          file,
        });
      }
    }

    return [...found.values()];
  }

  public getSettings(): AppSettings {
    this._ensureInitialized();

    const clonedSettings = structuredClone(this._storeData!.settings);

    clonedSettings.providers = {
      connector: this._withRegisteredProviders(
        clonedSettings.providers.connector.map((p) => this._withKey(p)),
        this._providers.connector,
      ),
      tts: this._withRegisteredProviders(
        clonedSettings.providers.tts.map((p) => this._withKey(p)),
        this._providers.tts,
      ),
    };

    clonedSettings.activeConnProvider = this._withKey(
      clonedSettings.activeConnProvider,
    );
    clonedSettings.activeTTSProvider = this._withKey(
      clonedSettings.activeTTSProvider,
    );
    // The window, MCP and exports never get the Twitch token
    clonedSettings.accounts.twitch = {
      ...this._account(clonedSettings, "twitch"),
      key: "",
    };
    // Nor the Roblox relay's token: a window that had it could pair as us
    clonedSettings.accounts.roblox = {
      ...this._account(clonedSettings, "roblox"),
      key: "",
    };

    return clonedSettings;
  }

  // The Roblox player the relay paired this install with, its token
  // decrypted. Main only (GamesService).
  public getRobloxAccount(): RobloxAccount {
    this._ensureInitialized();
    return this._account(this._storeData!.settings, "roblox");
  }

  // Each pairing and unpairing
  public updateRobloxAccount(account: RobloxAccount): Promise<boolean> {
    return this._updateAccount("roblox", account);
  }

  // The Twitch account signed in to, its token decrypted
  public getTwitchAccount(): TwitchAccount {
    this._ensureInitialized();
    return this._account(this._storeData!.settings, "twitch");
  }

  // Each sign-in, sign-out and refresh's new token
  public updateTwitchAccount(account: TwitchAccount): Promise<boolean> {
    return this._updateAccount("twitch", account);
  }

  // An account saved with its token encrypted. Never logged.
  private async _updateAccount<K extends AccountKind>(
    kind: K,
    account: Accounts[K],
  ): Promise<boolean> {
    this._ensureInitialized();
    const { key } = await this._encryptProviderKey({
      name: kind,
      key: account.key,
    });
    this._storeData!.settings.accounts[kind] = { ...account, key };
    return this._queueSave();
  }

  // Registered providers that were never saved still need to be selectable.
  private _withRegisteredProviders(
    saved: AppProvider[],
    service: { providerNames(): string[] },
  ): AppProvider[] {
    const missing = service
      .providerNames()
      .filter((name) => !saved.some((p) => p.name === name))
      .map((name) => ({ name, key: "" }));
    return [...saved, ...missing];
  }

  /**
   * The features turned on, read on every live event. Unlike getSettings it
   * neither clones nor decrypts, so don't change the object it returns.
   */
  public getActiveFeatures(): Readonly<AppSettings["activeFeatures"]> {
    this._ensureInitialized();
    return this._storeData!.settings.activeFeatures;
  }

  /**
   * Overlay Studio's overlays, read on every live event. Like
   * getActiveFeatures it doesn't clone, so don't change what it returns.
   */
  public getStudio(): readonly StudioOverlay[] {
    this._ensureInitialized();
    return this._storeData!.settings.studio;
  }

  /**
   * The phone remote's settings, read on every request to the remote's API
   * and MCP. Not cloned, so don't change what it returns.
   */
  public getRemote(): Readonly<AppSettings["remote"]> {
    this._ensureInitialized();
    return this._storeData!.settings.remote;
  }

  /**
   * The folder each game's Tokio mod goes in, picked by the streamer. Not
   * cloned, so don't change what it returns.
   */
  public getModFolders(): Readonly<AppSettings["modFolders"]> {
    this._ensureInitialized();
    return this._storeData!.settings.modFolders;
  }

  /** The active profile's file, without getSettings' copy. */
  public getActiveProfileFile(): string {
    this._ensureInitialized();
    return this._activeProfileFile();
  }

  /** The LIVE's likes and viewers, read on every live event, not cloned. */
  public getLiveStats(): Readonly<AppSettings["liveStats"]> {
    this._ensureInitialized();
    return this._storeData!.settings.liveStats;
  }

  /**
   * Adds an empty Portrait studio overlay, or a copy of `from` with everything
   * it holds (element ids too). Null when the id is taken; throws when the
   * schema refuses it (the id must be a UUID: it becomes the URL). Otherwise
   * whether the store file was written.
   */
  public async addStudioOverlay(
    id: string,
    name: string,
    from?: StudioOverlay,
  ): Promise<boolean | null> {
    this._ensureInitialized();
    const overlay = StudioOverlaySchema.parse({ ...from, id, name });
    const { settings } = this._storeData!;
    if (settings.studio.some((o) => o.id === id)) return null;
    settings.studio = [...settings.studio, overlay];
    return this._queueSave();
  }

  /**
   * Replaces the studio overlay with the same id, keeping its place. Null
   * when no overlay has it; throws when the schema refuses it, before memory
   * changes. Otherwise whether the store file was written.
   */
  public async saveStudioOverlay(overlay: unknown): Promise<boolean | null> {
    this._ensureInitialized();
    const saved = StudioOverlaySchema.parse(overlay);
    const { settings } = this._storeData!;
    if (!settings.studio.some((o) => o.id === saved.id)) return null;
    // A new array, so a live event reading the old one isn't changed midway
    settings.studio = settings.studio.map((o) =>
      o.id === saved.id ? saved : o,
    );
    return this._queueSave();
  }

  // Null when no overlay has the id, otherwise whether the store was written
  public async removeStudioOverlay(id: string): Promise<boolean | null> {
    this._ensureInitialized();
    const { settings } = this._storeData!;
    if (!settings.studio.some((o) => o.id === id)) return null;
    settings.studio = settings.studio.filter((o) => o.id !== id);
    return this._queueSave();
  }

  /**
   * Takes a deleted library file off every studio element that plays it, in
   * a group or on its own: a media element's file, or a sound element's
   * sound, which keeps its message. The elements stay, empty. Saves nothing
   * when none has it.
   */
  public async removeFromStudio(
    field: "sound" | "media",
    file: string,
  ): Promise<boolean> {
    this._ensureInitialized();
    const { settings } = this._storeData!;
    const clear = (element: StudioElement): StudioElement => {
      if (field === "media" && element.kind === "media") {
        return element.file === file
          ? { ...element, file: "", name: "" }
          : element;
      }
      if (field === "sound" && element.kind === "sound") {
        return element.sound?.file === file
          ? { ...element, sound: null }
          : element;
      }
      return element;
    };
    const has = (element: StudioElement) => clear(element) !== element;
    if (!settings.studio.some((o) => studioElements(o).some(has))) return true;
    this._changeStudio(clear);
    return this._queueSave();
  }

  // Changes every studio element, in a group or on its own, in memory
  private _changeStudio(change: (element: StudioElement) => StudioElement) {
    const { settings } = this._storeData!;
    settings.studio = settings.studio.map((o) => ({
      ...o,
      items: o.items.map((item) =>
        item.kind === "group"
          ? { ...item, elements: item.elements.map(change) }
          : change(item),
      ),
    }));
  }

  public getProfiles(): EntityMetadata[] {
    this._ensureInitialized();
    return this._storeData!.profiles;
  }

  public async updateServerSettings(enabled: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.server = { enabled };
    return this._queueSave();
  }

  public async updateUpdatesSettings(auto: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.updates = { auto };
    return this._queueSave();
  }

  public async updateOverlayUpdatesSettings(auto: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.overlayUpdates = { auto };
    return this._queueSave();
  }

  public async updateModUpdatesSettings(auto: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.modUpdates = { auto };
    return this._queueSave();
  }

  // The folder a game's Tokio mod goes in, picked by the streamer
  public async setModFolder(game: string, folder: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.modFolders = {
      ...this._storeData!.settings.modFolders,
      [game]: folder,
    };
    return this._queueSave();
  }

  public async updateTraySettings(enabled: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.tray = { enabled };
    return this._queueSave();
  }

  public async updateLogsSettings(debug: boolean): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.logs = { debug };
    return this._queueSave();
  }

  public async updateLanguage(language: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.language = language;
    return this._queueSave();
  }

  // Chat translation's language, applied as it's saved
  public async updateTranslationLanguage(language: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.translation = { language };
    this._providers.translation.setLanguage(language);
    return this._queueSave();
  }

  // The saved language, at startup
  private _applyTranslation(settings: AppSettings) {
    this._providers.translation.setLanguage(settings.translation.language);
  }

  public async updateLastVersion(version: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.lastVersion = version;
    return this._queueSave();
  }

  public async updateInstallingVersion(version: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.installingVersion = version;
    return this._queueSave();
  }

  public async updateActivityFeed(feed: ActivityFeed): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.activityFeed = { ...feed };
    return this._queueSave();
  }

  // Throws on settings the schema refuses, before they reach the store: one
  // bad value would make every later save fail.
  public async updateGamesSettings(settings: unknown): Promise<boolean> {
    this._ensureInitialized();
    // A partial (SET_GAMES_SETTINGS) keeps the games it doesn't name
    const games = GamesSettingsSchema.parse(
      isRecord(settings)
        ? { ...this._storeData!.settings.games, ...settings }
        : settings,
    );
    this._storeData!.settings.games = games;
    return this._queueSave();
  }

  // Throws on shortcuts the schema refuses, like updateGamesSettings
  public async updateShortcuts(shortcuts: unknown): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.shortcuts = ShortcutsSchema.parse(shortcuts);
    return this._queueSave();
  }

  // Throws on settings the schema refuses, like updateGamesSettings
  public async updateRemote(remote: unknown): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.remote = RemoteSettingsSchema.parse(remote);
    return this._queueSave();
  }

  public async addOverlayInfo(
    info: OverlayMetadata & { id: string },
  ): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.overlays.push(info);
    return this._queueSave();
  }
  // Replaces the stored overlay with the same id, keeping its place.
  public async updateOverlayInfo(
    info: OverlayMetadata & { id: string },
  ): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.overlays = this._storeData!.settings.overlays.map(
      (o) => (o.id === info.id ? info : o),
    );
    return this._queueSave();
  }

  public async removeOverlayInfo(id: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.overlays =
      this._storeData!.settings.overlays.filter((o) => o.id !== id);
    return this._queueSave();
  }

  public async addTestOverlay(overlay: TestOverlay): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.testOverlays.push(overlay);
    return this._queueSave();
  }

  public async removeTestOverlay(id: string): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.testOverlays =
      this._storeData!.settings.testOverlays.filter((o) => o.id !== id);
    return this._queueSave();
  }

  public getSounds(): AlertSound[] {
    this._ensureInitialized();
    return this._storeData!.settings.sounds;
  }

  public addSound(sound: AlertSound): Promise<boolean> {
    return this._addFiles("sounds", [sound]);
  }

  /** Adds the sounds not listed yet, with one save. */
  public addSounds(sounds: AlertSound[]): Promise<boolean> {
    return this._addFiles("sounds", sounds);
  }

  public removeSound(file: string): Promise<boolean> {
    return this._removeFile("sounds", file);
  }

  public getMedia(): MediaFile[] {
    this._ensureInitialized();
    return this._storeData!.settings.media;
  }

  public addMedia(media: MediaFile): Promise<boolean> {
    return this._addFiles("media", [media]);
  }

  /** Adds the media files not listed yet, with one save. */
  public addMediaFiles(media: MediaFile[]): Promise<boolean> {
    return this._addFiles("media", media);
  }

  public removeMedia(file: string): Promise<boolean> {
    return this._removeFile("media", file);
  }

  public getMinecraftPictures(): MediaFile[] {
    this._ensureInitialized();
    return this._storeData!.settings.minecraftPictures;
  }

  /** Adds the pictures not listed yet, with one save. */
  public addMinecraftPictures(pictures: MediaFile[]): Promise<boolean> {
    return this._addFiles("minecraftPictures", pictures);
  }

  public removeMinecraftPicture(file: string): Promise<boolean> {
    return this._removeFile("minecraftPictures", file);
  }

  /**
   * Takes a deleted sound or media file off every alert that has it, in
   * every profile. False when a profile that had it couldn't be saved.
   */
  public removeFromAlerts(
    field: "sound" | "media",
    file: string,
  ): Promise<boolean> {
    return this._updateProfiles((profile) => {
      if (!profile.alerts.items.some((a) => a[field]?.file === file)) {
        return null;
      }
      const items = profile.alerts.items.map((a) =>
        a[field]?.file === file ? { ...a, [field]: null } : a,
      );
      return { alerts: { ...profile.alerts, items } };
    });
  }

  /**
   * Puts the default voice in place of every voice of the engine (the TTS
   * page's, the special users', the alerts' spoken ones), in every profile,
   * and of Overlay Studio's messages. False when a profile or the store that
   * had one couldn't be saved.
   */
  public async removeVoices(engine: string): Promise<boolean> {
    // An empty id: saves merge into the profile, which would keep the old one
    const voice = { ...defaultProfile.tts.voice, id: "" };
    const saved = await this._updateProfiles(({ tts, alerts }) => {
      let changed = false;
      const swap = <T extends { voice: { engine: string } }>(item: T): T => {
        if (item.voice.engine !== engine) return item;
        changed = true;
        return { ...item, voice };
      };
      const next = { ...swap(tts), user_voices: tts.user_voices.map(swap) };
      const items = alerts.items.map((a) =>
        a.tts ? { ...a, tts: swap(a.tts) } : a,
      );
      return changed ? { tts: next, alerts: { ...alerts, items } } : null;
    });

    let changed = false;
    this._changeStudio((e) => {
      if (e.kind !== "sound" || e.tts?.voice.engine !== engine) return e;
      changed = true;
      return { ...e, tts: { ...e.tts, voice } };
    });
    return changed ? (await this._queueSave()) && saved : saved;
  }

  /**
   * Takes a deleted Minecraft picture off every game action that has it, in
   * every profile. False when a profile that had it couldn't be saved.
   */
  public removeFromGames(file: string): Promise<boolean> {
    return this._updateProfiles(({ games }) => {
      const has = (a: GameAction) => a.overlay.image?.file === file;
      if (!games.actions.some(has)) return null;
      const actions = games.actions.map((a) =>
        has(a) ? { ...a, overlay: { ...a.overlay, image: null } } : a,
      );
      return { games: { ...games, actions } };
    });
  }

  // Saves what change returns for each profile, nothing when it returns null.
  // False when a profile couldn't be saved.
  private async _updateProfiles(
    change: (profile: Profile) => Partial<Profile> | null,
  ): Promise<boolean> {
    this._ensureInitialized();
    let saved = true;
    // A copy: a profile deleted meanwhile would shift the list and skip one
    for (const { file: profileFile } of [...this.getProfiles()]) {
      const active = profileFile === this._activeProfileFile();
      const path = join(
        this._pathManagerService.folders.profilesFolder,
        profileFile,
      );
      // Fresh, so the items changed aren't older than an update still writing.
      // When the active one doesn't load, its file says why.
      let profile: Profile | null;
      try {
        profile = active ? await this.getProfileData({ fresh: true }) : null;
        // A switch during the read gave the new profile: this one's file then
        if (profileFile !== this._activeProfileFile()) profile = null;
        profile ??= (await this._readChecked(path, ProfileSchema)).data;
      } catch (error) {
        // A missing or broken file can't use the file, one held for a moment
        // might.
        Logger.error(
          `<System> Unable to read the profile ${path} -- ${formatError(error)}`,
          this._logFile,
          error,
        );
        saved = false;
        continue;
      }
      const updates = profile && change(profile);
      if (!updates) continue;
      // Deleted while it was read: its file is gone, nothing to clean
      if (!this._storeData!.profiles.some((p) => p.file === profileFile)) {
        continue;
      }

      // Through updateProfileData, which keeps the active one in memory
      saved = (await this.updateProfileData(updates, profileFile)) && saved;
    }
    return saved;
  }

  private async _addFiles(
    library: "sounds" | "media" | "minecraftPictures",
    entries: AlertSound[],
  ): Promise<boolean> {
    this._ensureInitialized();
    const files = this._storeData!.settings[library];
    // Files are named by content, so the same file means the same entry, in
    // the library or twice in the batch.
    for (const entry of entries) {
      if (!files.some((f) => f.file === entry.file)) files.push(entry);
    }
    // Saved once, even with nothing new: a failed save may have left an entry
    // out of the store file.
    return this._queueSave();
  }

  private async _removeFile(
    library: "sounds" | "media" | "minecraftPictures",
    file: string,
  ): Promise<boolean> {
    this._ensureInitialized();
    const settings = this._storeData!.settings;
    settings[library] = settings[library].filter((f) => f.file !== file);
    return this._queueSave();
  }

  /**
   * Adds a chat's new emotes to the active profile. data is the new list,
   * only set when it changed.
   */
  public recordEmotes(
    emotes: Emotes[],
  ): Promise<{ success: boolean; data?: SavedEmote[] }> {
    const save = this._emoteSave.then(() => this._recordEmotes(emotes));
    this._emoteSave = save.catch(() => {});
    return save;
  }

  private async _recordEmotes(
    emotes: Emotes[],
  ): Promise<{ success: boolean; data?: SavedEmote[] }> {
    const profile = await this.getProfileData();
    if (!profile) return { success: false };

    let saved = [...profile.emotes];
    let changed = false;
    let added = false;
    // Marked once saved, so an image a failed save lost is compared again
    const checked: string[] = [];
    const markChecked = () => {
      for (const id of checked) this._checkedEmotes.add(id);
    };
    for (const { emoteID: id, images } of emotes) {
      if (id) this._emotesSeen.set(id, ++this._emoteClock);
      const image = images[0];
      if (!id || !image) continue;

      const index = saved.findIndex((e) => e.id === id);
      if (index === -1) {
        saved.push({ id, image });
        changed = true;
        added = true;
      } else if (!this._checkedEmotes.has(id) && saved[index].image !== image) {
        // Once per run, in case TikTok moves the image.
        saved[index] = { id, image };
        changed = true;
      }
      checked.push(id);
    }

    if (!changed) {
      markChecked();
      return { success: true };
    }
    if (added) saved = this._capEmotes(saved, profile);
    const file = this._activeProfileFile();
    const failed = this._failedEmotes;
    if (
      failed?.file === file &&
      performance.now() - failed.at < LOAD_RETRY_MS
    ) {
      return { success: false };
    }
    if (!(await this.updateProfileData({ emotes: saved }, file))) {
      this._failedEmotes = { file, at: performance.now() };
      return { success: false };
    }
    this._failedEmotes = null;
    markChecked();
    return { success: true, data: saved };
  }

  // Drops the unused emotes past MAX_UNUSED_EMOTES on each platform, those
  // not seen this run first, in file order, then the ones seen longest ago
  private _capEmotes(saved: SavedEmote[], profile: Profile): SavedEmote[] {
    const counts = new Map<Platform, number>();
    for (const { id } of saved) {
      counts.set(idPlatform(id), (counts.get(idPlatform(id)) ?? 0) + 1);
    }
    const over = [...counts].filter(([, n]) => n > MAX_UNUSED_EMOTES);
    if (!over.length) return saved;

    const used = this._usedEmotes(profile);
    const seen = (id: string) => this._emotesSeen.get(id) ?? 0;
    const dropped = new Set<string>();
    for (const [platform] of over) {
      const unused = saved.filter(
        ({ id }) => idPlatform(id) === platform && !used.has(id),
      );
      // sort is stable, so the unseen keep their file order
      unused
        .sort((a, b) => seen(a.id) - seen(b.id))
        .slice(0, Math.max(0, unused.length - MAX_UNUSED_EMOTES))
        .forEach(({ id }) => dropped.add(id));
    }
    return saved.filter(({ id }) => !dropped.has(id));
  }

  // The emotes an alert, a game action or a Studio item names
  private _usedEmotes(profile: Profile): Set<string> {
    const triggers: { emotes: string[] }[] = [
      ...profile.alerts.items.flatMap((item) => triggersOf(item)),
      ...profile.games.actions.map((action) => action.trigger),
    ];
    // A Studio item's triggers but its goals, which name no emotes
    const reacting = (item: StudioOverlay["items"][number]) =>
      triggersOf(item).flatMap((trigger) =>
        "emotes" in trigger ? [trigger] : [],
      );
    const used = new Set<string>();
    for (const overlay of this.getStudio()) {
      triggers.push(...overlay.counters.map((counter) => counter.trigger));
      for (const item of overlay.items) {
        if (item.kind === "group") triggers.push(...reacting(item));
      }
      for (const element of studioElements(overlay)) {
        triggers.push(...reacting(element));
        if (element.kind === "emote" && element.emote) {
          used.add(element.emote.id);
        }
      }
    }
    for (const trigger of triggers) {
      for (const id of trigger.emotes) used.add(id);
    }
    return used;
  }

  // Not saved on their own: they ride along with the store's next save, and
  // are reset when the app loads.
  public updateLiveStats(data: {
    likes?: number;
    viewers?: number;
    views?: number;
  }) {
    this._ensureInitialized();
    this._storeData!.settings.liveStats = {
      ...this._storeData!.settings.liveStats,
      ...data,
    };
  }

  public async updateActiveFeatures(data: {
    tts?: boolean;
    music?: boolean;
    alerts?: boolean;
  }): Promise<boolean> {
    this._ensureInitialized();
    this._storeData!.settings.activeFeatures = {
      ...this._storeData!.settings.activeFeatures,
      ...data,
    };
    return this._queueSave();
  }

  /**
   * Makes a profile of the list the active one. Nothing changes when it isn't
   * listed or its file can't be loaded ("missing"), or the switch can't be
   * saved ("unsaved").
   */
  public async updateActiveProfile(
    file: string,
  ): Promise<"switched" | "missing" | "unsaved"> {
    this._ensureInitialized();
    const entity = this._storeData!.profiles.find((p) => p.file === file);
    if (!entity) return "missing";
    const path = join(this._pathManagerService.folders.profilesFolder, file);
    // A sweep's update still writing would otherwise come back on autosave
    await this._jsonManagerService.whenWritten(path);
    const profile = await this._jsonManagerService.loadFile(
      path,
      ProfileSchema,
    );
    if (!profile) return "missing";

    // Both together, so a change made while saving reads and writes the new
    // profile, and memory after the save holds that change.
    const previous = this._storeData!.settings.activeProfile;
    this._storeData!.settings.activeProfile = entity;
    this._memoryProfile = profile;
    if (!(await this._queueSave())) {
      this._storeData!.settings.activeProfile = previous;
      // Read again: an update given the old profile's file may have landed.
      this._memoryProfile = null;
      // An earlier save still queued may have written the switch.
      void this._queueSave();
      return "unsaved";
    }
    return "switched";
  }

  // The connector provider. TTS engines aren't picked, every voice names one.
  public async updateProvider(name: string, key?: string): Promise<boolean> {
    this._ensureInitialized();
    if (!name) return false;

    const provider = await this._encryptProviderKey({
      name,
      key: key || "",
    });

    const settings = this._storeData!.settings;
    const targetList = settings.providers.connector;

    const existingIndex = targetList.findIndex((p) => p.name === name);
    if (existingIndex !== -1) {
      targetList[existingIndex] = provider;
    } else {
      targetList.push(provider);
    }

    settings.activeConnProvider = provider;
    this._providers.connector.setProvider(name, key);

    return this._queueSave();
  }

  public getVoiceKey(engine: string): string {
    this._ensureInitialized();
    const saved = this._storeData!.settings.providers.tts.find(
      (p) => p.name === engine,
    );
    return saved ? this._withKey(saved).key : "";
  }

  // Keys are saved with the provider list, encrypted.
  public async updateVoiceKey(engine: string, key: string): Promise<boolean> {
    this._ensureInitialized();
    const saved = await this._encryptProviderKey({
      name: engine,
      key,
    });
    const list = this._storeData!.settings.providers.tts;
    const index = list.findIndex((p) => p.name === engine);
    if (index !== -1) {
      list[index] = saved;
    } else {
      list.push(saved);
    }

    this._providers.tts.setEngineKey(engine, key);
    return this._queueSave();
  }

  /**
   * Writes a new profile's file, named after it, and lists it. "unsaved" when
   * only the store couldn't be saved, null for any other failure.
   */
  public async createNewProfile(
    name: string,
  ): Promise<EntityMetadata | "unsaved" | null> {
    this._ensureInitialized();
    if (!name) return null;
    return this._writeNewProfile(name, { ...defaultProfile, name });
  }

  // As createNewProfile, with a copy of another profile's file.
  public async cloneProfile(
    ref: string,
    name: string,
  ): Promise<EntityMetadata | "unsaved" | null> {
    this._ensureInitialized();
    if (!ref || !name) return null;
    const data = await this._readProfile(ref, "Clone");
    if (!data) return null;
    return this._writeNewProfile(name, { ...structuredClone(data), name }, ref);
  }

  // A profile's file for a copy, null (logged) when it can't be read
  private async _readProfile(ref: string, what: "Clone" | "Export") {
    const refPath = join(this._pathManagerService.folders.profilesFolder, ref);
    // Any profile can have updates queued, like the timer's or a sweep's
    await this._jsonManagerService.whenWritten(refPath);
    const data = await this._jsonManagerService.loadFile(
      refPath,
      ProfileSchema,
    );
    if (!data) {
      Logger.error(
        `<System> ${what} failed: the profile couldn't be read.`,
        this._logFile,
      );
    }
    return data;
  }

  public async exportProfile(ref: string, path: string): Promise<boolean> {
    if (!ref || !path) return false;
    hidePath(path);
    // The save dialog can start there, and this write skips updateFile's lock
    if (isInside(this._pathManagerService.folders.profilesFolder, path)) {
      Logger.error(
        "<System> Export refused: the file is in the profiles folder.",
        this._logFile,
      );
      return false;
    }

    const data = await this._readProfile(ref, "Export");
    if (!data) return false;

    const saved = await this._jsonManagerService.saveFile(
      resolve(path),
      ProfileSchema,
      data,
    );
    if (!saved) {
      Logger.error(
        "<System> Failed to write the exported profile.",
        this._logFile,
      );
      return false;
    }

    return true;
  }

  // Copied to a file named after its file, as a new profile's is named after
  // it, and listed under its own name, numbered when another profile has it.
  // Fails as createNewProfile.
  public async importProfile(
    ref: string,
  ): Promise<EntityMetadata | "unsaved" | null> {
    this._ensureInitialized();
    if (!ref) return null;
    hidePath(ref);
    const data = await this._jsonManagerService.loadFile(
      resolve(ref),
      ProfileSchema,
    );
    if (!data) {
      Logger.error(
        "<System> Import failed: the profile couldn't be read.",
        this._logFile,
      );
      return null;
    }

    // A name the trim made too short would fail the save's validation.
    const trimmed = data.name.trim();
    const name = this._freeProfileName(
      trimmed.length < (ProfileSchema.shape.name.minLength ?? 1)
        ? t("main.store.importedProfile")
        : trimmed,
    );
    return this._writeNewProfile(basename(ref, extname(ref)), {
      ...data,
      name,
    });
  }

  // Writes the profile to a free file named after `name` and lists it. The
  // file stays reserved until then, so two new profiles at once never get
  // the same one. `ref` is the file of the profile it's a clone of.
  private async _writeNewProfile(
    name: string,
    data: Profile,
    ref?: string,
  ): Promise<EntityMetadata | "unsaved" | null> {
    const file = await this._freeProfileFile(profileSlug(name));
    try {
      const path = join(this._pathManagerService.folders.profilesFolder, file);
      if (
        !(await this._jsonManagerService.saveFile(path, ProfileSchema, data))
      ) {
        Logger.error(
          "<System> Failed to write the new profile's file.",
          this._logFile,
        );
        return null;
      }
      // Before the save that lists it, which writes them too
      if (ref) this._clonePicks(ref, file);
      return await this._listNewProfile({ file, name: data.name });
    } finally {
      this._reservedFiles.delete(file);
    }
  }

  // A clone has its original's alerts, so Overlay Studio's embedded alerts
  // show it the same ones. Written where the original has no pick too: a
  // deleted profile's may be left under the same file.
  private _clonePicks(ref: string, file: string) {
    this._changeStudio((e) => {
      if (e.kind !== "overlay" || e.source?.type !== "alert") return e;
      const profiles = {
        ...e.source.profiles,
        [file]: pickedAlert(e.source, ref),
      };
      return { ...e, source: { ...e.source, profiles } };
    });
  }

  // A profile whose file the store can't list is deleted, so it doesn't take
  // the name's file or come back when the store is rebuilt.
  private async _listNewProfile(
    profile: EntityMetadata,
  ): Promise<EntityMetadata | "unsaved"> {
    if (await this.addProfile(profile)) return profile;
    const path = join(
      this._pathManagerService.folders.profilesFolder,
      profile.file,
    );
    await unlink(path).catch((err) =>
      Logger.warn(
        `<System> Unable to delete the unlisted profile file ${path} -- ${formatError(err)}`,
        this._logFile,
      ),
    );
    return "unsaved";
  }

  // `base`.json, or `base`-2.json and on when it's taken
  // Reserved before its check, so another pick can't take it meanwhile; the
  // caller frees it once the profile is written and listed.
  private async _freeProfileFile(base: string): Promise<string> {
    for (let n = 1; n <= 1000; n++) {
      const file = n === 1 ? `${base}.json` : `${base}-${n}.json`;
      if (this._reservedFiles.has(file)) continue;
      this._reservedFiles.add(file);
      if (await this._isFreeProfileFile(file)) return file;
      this._reservedFiles.delete(file);
    }
    return `${randomUUID()}.json`;
  }

  // A plain file name in the profiles folder that no profile has, listed or
  // on disk, where file names don't differ only by case.
  private async _isFreeProfileFile(file: string): Promise<boolean> {
    const folder = this._pathManagerService.folders.profilesFolder;
    const path = join(folder, file);
    if (basename(file) !== file || !isInside(folder, path)) return false;
    const listed = this._storeData!.profiles.some(
      (p) => p.file.toLowerCase() === file.toLowerCase(),
    );
    if (listed) return false;
    return access(path).then(
      () => false,
      () => true,
    );
  }

  // `name`, or `name 2` and on when a profile has it, compared as the
  // settings events do: trimmed and in any case.
  private _freeProfileName(name: string): string {
    const taken = new Set(
      this._storeData!.profiles.map((p) => p.name.trim().toLowerCase()),
    );
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name} ${n}`;
    return free;
  }

  /**
   * Gives the profile in that file a new name; the file keeps its own. null
   * when it isn't listed or its file can't be written, "unsaved" when the
   * store couldn't be saved, with the old name put back.
   */
  public async renameProfile(
    file: string,
    name: string,
  ): Promise<"renamed" | "unsaved" | null> {
    this._ensureInitialized();
    const entry = this._storeData!.profiles.find((p) => p.file === file);
    if (!entry) {
      Logger.error(
        "<System> Refused to rename a profile that isn't listed.",
        this._logFile,
      );
      return null;
    }
    const previous = entry.name;
    if (!(await this.updateProfileData({ name }, file))) return null;

    // The active profile's entry is another object after startup
    const setName = (value: string) => {
      entry.name = value;
      const active = this._storeData!.settings.activeProfile;
      if (active.file === file) active.name = value;
    };
    setName(name);
    if (await this._queueSave()) return "renamed";
    setName(previous);
    await this.updateProfileData({ name: previous }, file);
    // An earlier save still queued may have written the new name.
    void this._queueSave();
    return "unsaved";
  }

  /**
   * Deletes a profile with what it collects outside its file: its fans
   * (fans/<file>), its giveaway winners (winners/<file>) and its LIVE history
   * (history/<file without .json>/). null
   * when it isn't listed or it's the active one, which the only profile always
   * is. "unsaved" when the store couldn't be saved: it stays listed and
   * nothing is deleted. "leftovers" when it's unlisted but some of its files
   * couldn't be deleted (logged).
   */
  public async deleteProfile(
    file: string,
  ): Promise<"deleted" | "leftovers" | "unsaved" | null> {
    this._ensureInitialized();
    const profiles = this._storeData!.profiles;
    const index = profiles.findIndex((p) => p.file === file);
    if (index < 0 || file === this._activeProfileFile()) {
      Logger.error(
        "<System> Refused to delete a profile that isn't listed or is the active one.",
        this._logFile,
      );
      return null;
    }
    // Unlisted first, so sweeps and switches no longer reach it
    const [entry] = profiles.splice(index, 1);
    if (!(await this._queueSave())) {
      profiles.splice(Math.min(index, profiles.length), 0, entry);
      // An earlier save still queued may have written it unlisted.
      void this._queueSave();
      return "unsaved";
    }

    const { fansFolder, historyFolder, profilesFolder, winnersFolder } =
      this._pathManagerService.folders;
    const { name } = parse(file);
    // clear()'s leftovers too
    const cleared = (await readdir(historyFolder).catch(() => []))
      .filter((entry) => isCleared(name, entry))
      .map((entry) => join(historyFolder, entry));
    const gone = await Promise.all(
      [
        join(fansFolder, file),
        join(winnersFolder, file),
        join(historyFolder, name),
        ...cleared,
      ].map((path) => this._remove(path)),
    );
    // While the profile's file is there, its name's file stays taken, so a
    // new profile can't get the fans and LIVEs left behind.
    if (!gone.every(Boolean)) return "leftovers";
    const path = join(profilesFolder, file);
    // shortcut: an update queued on the file after this wait could write it
    // again; only a sweep that read it before the unlisting can, and the
    // file then sits unlisted until a store rebuild lists it.
    await this._jsonManagerService.whenWritten(path);
    return (await this._remove(path)) ? "deleted" : "leftovers";
  }

  private _remove(path: string): Promise<boolean> {
    return removeWithRetry(path, "<System>", this._logFile);
  }

  public async addProfile(
    profile: EntityMetadata,
  ): Promise<EntityMetadata | null> {
    this._ensureInitialized();
    if (!profile) return null;
    const profiles = this._storeData!.profiles;
    if (profiles.some((p) => p.file === profile.file)) return profile;

    profiles.push(profile);
    if (await this._queueSave()) return profile;
    // Unlisted again, so trying again isn't refused as a taken name.
    profiles.splice(profiles.indexOf(profile), 1);
    // An earlier save still queued may have listed it.
    void this._queueSave();
    return null;
  }

  // `file` defaults to the active profile's. A service saving the profile it
  // loaded from passes it, so a save racing a switch can't land in the new one.
  public async updateProfileData(
    updates: Partial<Profile>,
    file = this._activeProfileFile(),
  ): Promise<boolean> {
    this._ensureInitialized();
    const write = this._jsonManagerService
      .updateFile(
        join(this._pathManagerService.folders.profilesFolder, file),
        ProfileSchema,
        updates,
      )
      .then((res) => {
        if (!res.success || !res.data) return false;
        // A switch while this was writing made another profile active, that's
        // the one to keep in memory.
        if (file === this._activeProfileFile()) this._memoryProfile = res.data;
        return true;
      });
    if (file === this._activeProfileFile()) {
      this._profileWrite = write.catch(() => {});
    }
    return write;
  }

  private _ensureInitialized() {
    if (!this._storeData)
      throw new Error("StoreManagerService is not initialized.");
  }

  // Saves write the same temporary file, so they run one after another.
  // Tracked while queued too, so a quit doesn't end between two of them.
  private _queueSave() {
    const save = track(
      this._saving.then(() =>
        this._jsonManagerService.saveFile(
          this._storeFilePath,
          StoreZodSchema,
          this._storeData!,
        ),
      ),
    );
    this._saving = save;
    return save;
  }

  // The file's bytes and what they hold. Both null for a missing file, and
  // any other read error throws, so a file held for a moment isn't replaced.
  private async _readChecked<T>(
    path: string,
    schema: z.ZodType<T>,
  ): Promise<{ raw: Buffer | null; data: T | null }> {
    const raw = await readFile(path).catch((error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    });
    if (!raw) return { raw: null, data: null };
    const content = raw.toString("utf-8");
    return {
      raw,
      data: this._jsonManagerService.parseFile(path, content, schema),
    };
  }

  // Throws when the copy can't be written, so the defaults never replace the
  // only copy of the user's data.
  private async _backupCorrupted(path: string, raw: Buffer): Promise<string> {
    const corruptedPath = join(
      dirname(path),
      `${basename(path, ".json")}.corrupted-${Date.now()}.json`,
    );
    await writeFileAtomic(corruptedPath, raw);
    Logger.info(
      `<System> Backed up the corrupted ${path} to ${corruptedPath}`,
      this._logFile,
    );
    return corruptedPath;
  }

  private async _encryptProviderKey(
    provider: AppProvider,
  ): Promise<AppProvider> {
    if (!provider.key) return provider;
    // Never the key itself in the logs
    const plain = (why: string) => {
      Logger.warn(
        `<System> Saving the ${provider.name} key unencrypted: ${why}`,
        this._logFile,
      );
      return provider;
    };
    if (!(await safeStorage?.isAsyncEncryptionAvailable())) {
      return plain("encryption is unavailable");
    }
    try {
      const encrypted = await safeStorage.encryptStringAsync(provider.key);
      const key = encrypted.toString("base64");
      this._keys.set(key, provider.key);
      return { ...provider, key };
    } catch (error) {
      return plain(formatError(error));
    }
  }

  // Nothing touches safeStorage without a saved key: on macOS it can ask for
  // the Keychain.
  // shortcut: a key safeStorage asks to re-encrypt (shouldReEncrypt, after the
  // OS rotated its key) keeps the old encryption until it's saved again;
  // re-encrypt it here if old keys stop decrypting.
  private async _decryptKeys(settings: AppSettings) {
    const encrypted = new Set(
      [
        ...settings.providers.connector,
        ...settings.providers.tts,
        settings.activeConnProvider,
        settings.activeTTSProvider,
        settings.accounts.twitch,
        settings.accounts.roblox,
      ]
        .map((p) => p.key)
        .filter(isEncrypted),
    );
    if (!encrypted.size) return;
    if (!(await safeStorage?.isAsyncEncryptionAvailable())) {
      Logger.warn(
        `<System> ${encrypted.size} saved keys read as empty: encryption is unavailable`,
        this._logFile,
      );
      return;
    }
    await Promise.all(
      [...encrypted].map(async (key) => {
        try {
          const { result } = await safeStorage.decryptStringAsync(
            Buffer.from(key, "base64"),
          );
          this._keys.set(key, result);
        } catch (error) {
          // Left out, so _withKey reads it as ""
          Logger.warn(
            `<System> A saved key reads as empty, it couldn't be decrypted -- ${formatError(error)}`,
            this._logFile,
          );
        }
      }),
    );
  }

  // The provider with its key decrypted. One that couldn't be (encrypted for
  // another computer or account) is asked for again instead of sending the
  // encrypted text as the key.
  private _withKey(provider: AppProvider): AppProvider {
    if (!isEncrypted(provider.key)) return provider;
    return { ...provider, key: this._keys.get(provider.key) ?? "" };
  }

  // An account, its token decrypted. One that couldn't be reads as signed
  // out or unpaired, as the defaults are.
  private _account<K extends AccountKind>(
    settings: AppSettings,
    kind: K,
  ): Accounts[K] {
    const saved = settings.accounts[kind];
    const key = this._withKey({ name: kind, key: saved.key }).key;
    if (key) return { ...saved, key };
    return { ...defaultStoreData.settings.accounts[kind] };
  }
}
