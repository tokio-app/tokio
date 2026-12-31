import {
  Alert,
  GameAction,
  Profile,
  ProfileSchema,
  StoreSchema,
  StudioElementSchema,
  StudioGroupSchema,
  StudioOverlaySchema,
} from "@/common/schemas";
import { EMOTE_TRIGGER, TOKIO_EVENTS } from "@/common/types";
import { safeStorage } from "@test/electron";
import { defaultProfile, studioElements } from "@/common/util";
import { defaultStoreData } from "@/common/util/constants/store";
import { hasPending, settle } from "@/helper/quit";
import { ConnectorService } from "@/services/connector";
import Logger from "@/logger";
import { JSONManagerService } from "@/services/json";
import { PathManagerService } from "@/services/path";
import { TranslationService } from "@/services/translation";
import { TTSService } from "@/services/tts";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreManagerService } from "./index";

const { busy, held, busyOnce } = vi.hoisted(() => {
  // Paths whose next read fails, as when an antivirus holds the file
  const busy = new Set<string>();
  // Paths whose every read fails until a test takes them out
  const held = new Set<string>();
  const busyOnce =
    (read: unknown) =>
    async (path: unknown, ...rest: unknown[]) => {
      if (busy.delete(String(path)) || held.has(String(path))) {
        throw Object.assign(new Error("EBUSY: resource busy or locked"), {
          code: "EBUSY",
        });
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return (read as (...args: unknown[]) => Promise<unknown>)(path, ...rest);
    };
  return { busy, held, busyOnce };
});

// Both: the store reads with fs/promises, the file managers with fs.
vi.mock("fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs/promises")>();
  return { ...actual, readFile: busyOnce(actual.readFile) };
});
vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  const promises = {
    ...actual.promises,
    readFile: busyOnce(actual.promises.readFile),
  };
  return { ...actual, promises };
});

describe("StoreManagerService", () => {
  let home: string;
  let paths: PathManagerService;
  let json: JSONManagerService;
  let tts: TTSService;
  let connector: ConnectorService;
  let translation: TranslationService;
  let storeFile: string;
  let defaultProfileFile: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "tokio-test-"));
    paths = new PathManagerService();
    await paths.initialize(home, ".tokio");
    json = new JSONManagerService();
    tts = new TTSService();
    connector = new ConnectorService();
    translation = new TranslationService();
    storeFile = join(paths.folders.settingsFolder, "store.json");
    defaultProfileFile = join(paths.folders.profilesFolder, "default.json");
  });

  afterEach(async () => {
    busy.clear();
    held.clear();
    tts.dispose();
    // Writes still running, like an undone switch's save, make rm fail with ENOTEMPTY
    await settle(1000);
    await rm(home, { recursive: true, force: true });
  });

  const init = async () => {
    const store = new StoreManagerService();
    await store.initialize(
      "store",
      { tts, connector, translation },
      json,
      paths,
    );
    return store;
  };

  const readJSON = async (file: string) =>
    JSON.parse(await readFile(file, "utf-8"));

  // The file a new profile of that name gets
  const fileOf = async (store: StoreManagerService, name: string) => {
    const made = await store.createNewProfile(name);
    return typeof made === "object" ? made?.file : made;
  };

  it("refuses to work before initialize", () => {
    expect(() => new StoreManagerService().getSettings()).toThrow(
      "not initialized",
    );
  });

  describe("initialize", () => {
    it("writes the defaults on first run", async () => {
      const store = await init();

      expect(await readJSON(storeFile)).toEqual(defaultStoreData);
      expect(await readJSON(defaultProfileFile)).toEqual(defaultProfile);
      expect(await store.getProfileData()).toEqual(defaultProfile);
      expect(store.wasRebuilt()).toBe(true);
      expect(store.corruptedBackup()).toBeNull();
    });

    it("backs up a corrupted store and starts over", async () => {
      await writeFile(storeFile, "{ oops");

      const store = await init();

      const backups = (await readdir(paths.folders.settingsFolder)).filter(
        (file) => /^store\.corrupted-\d+\.json$/.test(file),
      );
      expect(backups).toHaveLength(1);
      expect(store.corruptedBackup()).toBe(
        join(paths.folders.settingsFolder, backups[0]),
      );
      expect(
        await readFile(join(paths.folders.settingsFolder, backups[0]), "utf-8"),
      ).toBe("{ oops");
      expect(await readJSON(storeFile)).toEqual(defaultStoreData);
    });

    it("keeps a corrupted store it can't back up, and doesn't start", async () => {
      await writeFile(storeFile, "{ oops");
      const fs = await import("node:fs/promises");
      const write = fs.writeFile;
      vi.spyOn(fs, "writeFile").mockImplementation((path, ...rest) =>
        typeof path === "string" && path.includes(".corrupted-")
          ? Promise.reject(new Error("ENOSPC: no space left on device"))
          : write(path, ...rest),
      );

      await expect(init()).rejects.toThrow("Unable to initialize store.");

      expect(await readFile(storeFile, "utf-8")).toBe("{ oops");
      expect(await readdir(paths.folders.settingsFolder)).toEqual([
        "store.json",
      ]);
    });

    it("keeps a store it can't read, and doesn't start", async () => {
      await mkdir(storeFile);

      await expect(init()).rejects.toThrow("Unable to initialize store.");

      expect(await readdir(storeFile)).toEqual([]);
      expect(await readdir(paths.folders.settingsFolder)).toEqual([
        "store.json",
      ]);
    });

    it("doesn't start, and leaves a valid store it couldn't read once", async () => {
      await (await init()).updateSettings({ tray: { enabled: false } });
      const saved = await readFile(storeFile, "utf-8");
      busy.add(storeFile);

      await expect(init()).rejects.toThrow("Unable to initialize store.");

      expect(await readdir(paths.folders.settingsFolder)).toEqual([
        "store.json",
      ]);
      expect(await readFile(storeFile, "utf-8")).toBe(saved);
      const store = await init();
      expect(store.wasRebuilt()).toBe(false);
      expect(store.getSettings().tray).toEqual({ enabled: false });
    });

    it("changes no profile after a failed start", async () => {
      await writeFile(defaultProfileFile, JSON.stringify(defaultProfile));
      await mkdir(storeFile);
      const store = new StoreManagerService();
      await expect(
        store.initialize("store", { tts, connector, translation }, json, paths),
      ).rejects.toThrow();

      await expect(
        store.updateProfileData({ connector: { username: "streamer" } }),
      ).rejects.toThrow("not initialized");

      expect(await readJSON(defaultProfileFile)).toEqual(defaultProfile);
    });

    it("keeps the Default profile when the store is rebuilt", async () => {
      const custom = { ...defaultProfile, name: "My setup" };
      await writeFile(defaultProfileFile, JSON.stringify(custom));
      await writeFile(storeFile, "{ oops");

      const store = await init();

      expect(await readJSON(defaultProfileFile)).toEqual(custom);
      const entry = { file: "default.json", name: "My setup" };
      expect(store.getProfiles()).toEqual([entry]);
      expect(store.getSettings().activeProfile).toEqual(entry);
      expect((await readJSON(storeFile)).settings.activeProfile).toEqual(entry);
    });

    it("keeps a Default profile it can't read when the store is rebuilt", async () => {
      const custom = JSON.stringify({ ...defaultProfile, name: "My setup" });
      await writeFile(defaultProfileFile, custom);
      busy.add(defaultProfileFile);

      await expect(init()).rejects.toThrow("Unable to initialize store.");

      expect(await readFile(defaultProfileFile, "utf-8")).toBe(custom);
    });

    it("doesn't rebuild the store without a profile it can't read", async () => {
      const stream = join(paths.folders.profilesFolder, "stream.json");
      const saved = JSON.stringify({ ...defaultProfile, name: "Stream" });
      await writeFile(stream, saved);
      await writeFile(storeFile, "{ oops");
      busy.add(stream);

      await expect(init()).rejects.toThrow("Unable to initialize store.");

      expect(await readFile(stream, "utf-8")).toBe(saved);
      expect(
        (await init())
          .getProfiles()
          .map((p) => p.file)
          .sort(),
      ).toEqual(["default.json", "stream.json"]);
    });

    it("doesn't rebuild the store without a library folder it can't read", async () => {
      await rm(paths.folders.soundsFolder, { recursive: true });
      await writeFile(paths.folders.soundsFolder, "not a folder");
      await writeFile(storeFile, "{ oops");

      await expect(init()).rejects.toThrow("Unable to initialize store.");
    });

    it("backs up a Default profile that can't be loaded, and replaces it", async () => {
      await writeFile(defaultProfileFile, "{ oops");

      await init();

      expect(await readJSON(defaultProfileFile)).toEqual(defaultProfile);
      const backups = (await readdir(paths.folders.profilesFolder)).filter(
        (file) => /^default\.corrupted-\d+\.json$/.test(file),
      );
      expect(backups).toHaveLength(1);
      expect(
        await readFile(join(paths.folders.profilesFolder, backups[0]), "utf-8"),
      ).toBe("{ oops");
    });

    it("lists the profiles still on disk when the store is rebuilt", async () => {
      const profile = (name: string) =>
        JSON.stringify({ ...defaultProfile, name });
      const folder = paths.folders.profilesFolder;
      await writeFile(join(folder, "a-stream.json"), profile("Stream"));
      await writeFile(join(folder, "broken.json"), "{ oops");
      await writeFile(join(folder, "notes.txt"), profile("Not a profile"));
      await writeFile(storeFile, "{ oops");

      const store = await init();

      expect(store.getProfiles()).toEqual([
        defaultStoreData.profiles[0],
        { file: "a-stream.json", name: "Stream" },
      ]);
      expect((await readJSON(storeFile)).profiles).toEqual(store.getProfiles());
    });

    it("recovers the sound library when the store is rebuilt", async () => {
      const folder = paths.folders.soundsFolder;
      for (const file of ["used.mp3", "shared.wav", "unused.ogg", "z.mp3"]) {
        await writeFile(join(folder, file), "audio");
      }
      await writeFile(join(folder, "notes.txt"), "not audio");
      const alert = (id: string, sound: { name: string; file: string }) => ({
        id,
        enabled: true,
        trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
        sound,
        volume: 100,
      });
      const withAlerts = (name: string, items: ReturnType<typeof alert>[]) =>
        JSON.stringify({
          ...defaultProfile,
          name,
          alerts: { ...defaultProfile.alerts, items },
        });
      await writeFile(
        defaultProfileFile,
        withAlerts("Default", [
          alert("a", { name: "Ding", file: "used.mp3" }),
          alert("b", { name: "Gone", file: "deleted.mp3" }),
        ]),
      );
      await writeFile(
        join(paths.folders.profilesFolder, "stream.json"),
        withAlerts("Stream", [
          alert("c", { name: "Pop", file: "shared.wav" }),
          alert("d", { name: "Ding again", file: "used.mp3" }),
        ]),
      );
      await writeFile(storeFile, "{ oops");

      const store = await init();

      expect(store.wasRebuilt()).toBe(true);
      expect(store.getSounds()).toEqual([
        { name: "Ding", file: "used.mp3" },
        { name: "Pop", file: "shared.wav" },
        { name: "Recovered sound 1", file: "unused.ogg" },
        { name: "Recovered sound 2", file: "z.mp3" },
      ]);
    });

    it("recovers the media library when the store is rebuilt", async () => {
      const folder = paths.folders.mediaFolder;
      for (const file of ["used.png", "clip.webm"]) {
        await writeFile(join(folder, file), "media");
      }
      await writeFile(join(folder, "notes.txt"), "not media");
      await writeFile(
        defaultProfileFile,
        JSON.stringify({
          ...defaultProfile,
          alerts: {
            ...defaultProfile.alerts,
            items: [
              {
                id: "a",
                enabled: true,
                trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
                also_triggers: [],
                sound: null,
                media: { name: "Party", file: "used.png", duration: 5 },
                volume: 100,
              },
            ],
          },
        }),
      );
      await writeFile(storeFile, "{ oops");

      const store = await init();

      // The library keeps a name and a file, not the alert's duration.
      expect(store.getMedia()).toEqual([
        { name: "Party", file: "used.png" },
        { name: "Recovered media 1", file: "clip.webm" },
      ]);
    });

    it("is not rebuilt when the store loads", async () => {
      await init();

      expect((await init()).wasRebuilt()).toBe(false);
    });

    it("loads data saved before newer fields existed", async () => {
      const old: Partial<StoreSchema["settings"]> = structuredClone(
        defaultStoreData.settings,
      );
      delete old.sounds;
      delete old.media;
      delete old.testOverlays;
      const oldProfile: Partial<Profile> = structuredClone(defaultProfile);
      delete oldProfile.alerts;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings: old }),
      );
      await writeFile(defaultProfileFile, JSON.stringify(oldProfile));

      const store = await init();

      expect(store.getSounds()).toEqual([]);
      expect(store.getMedia()).toEqual([]);
      expect(store.getSettings().testOverlays).toEqual([]);
      expect((await store.getProfileData())?.alerts).toEqual(
        defaultProfile.alerts,
      );
    });

    it("restores the saved voice keys decrypted", async () => {
      const first = await init();
      await first.updateVoiceKey("Default", "secret");
      expect(await readFile(storeFile, "utf-8")).not.toContain("secret");

      const setEngineKey = vi.spyOn(tts, "setEngineKey");
      await init();

      expect(setEngineKey).toHaveBeenCalledExactlyOnceWith("Default", "secret");
    });

    it("speaks old voices with the TTS provider selected before", async () => {
      const data = structuredClone(defaultStoreData);
      data.settings.activeTTSProvider = {
        name: "Edge",
        key: "",
      };
      await writeFile(storeFile, JSON.stringify(data));

      const setProvider = vi.spyOn(tts, "setProvider");
      await init();

      expect(setProvider).toHaveBeenCalledWith("Edge");
    });

    it("loads voices saved without an engine", async () => {
      await init();
      const oldProfile = structuredClone(defaultProfile);
      const { engine: _engine, ...voice } = oldProfile.tts.voice;
      await writeFile(
        defaultProfileFile,
        JSON.stringify({ ...oldProfile, tts: { ...oldProfile.tts, voice } }),
      );

      const store = await init();

      expect((await store.getProfileData())?.tts.voice).toEqual({
        ...voice,
        engine: "",
      });
    });
  });

  describe("chat translation", () => {
    it("saves the language and applies it, also at startup", async () => {
      const store = await init();
      const setLanguage = vi.spyOn(translation, "setLanguage");

      expect(await store.updateTranslationLanguage("es")).toBe(true);
      expect(setLanguage).toHaveBeenCalledExactlyOnceWith("es");
      expect(store.getSettings().translation).toEqual({ language: "es" });

      setLanguage.mockClear();
      await init();
      expect(setLanguage).toHaveBeenCalledExactlyOnceWith("es");
    });
  });

  describe("voice keys", () => {
    it("saves a key for its engine and hands it over", async () => {
      const store = await init();
      const setEngineKey = vi.spyOn(tts, "setEngineKey");

      await store.updateVoiceKey("Default", "session");

      expect(setEngineKey).toHaveBeenCalledExactlyOnceWith(
        "Default",
        "session",
      );
      expect(store.getVoiceKey("Default")).toBe("session");
      expect(store.getVoiceKey("Edge")).toBe("");
      expect(store.getSettings().providers.tts).toContainEqual({
        name: "Default",
        key: "session",
      });
    });

    it("puts the default voice in place of an engine's voices, in every profile", async () => {
      const store = await init();
      const eleven = {
        engine: "ElevenLabs",
        name: "Ava",
        lang: "mul",
        id: "v1",
      };
      const edge = { engine: "Edge", name: "Jorge", lang: "es-MX", id: "" };
      // The empty id replaces the old one: saves merge
      const fallback = { ...defaultProfile.tts.voice, id: "" };
      const alert: Alert = {
        id: "a",
        name: "a",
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
        sound: null,
        tts: { voice: eleven, message: "{username}", speed: 1, pitch: 1 },
        media: null,
        volume: 100,
      };
      await store.updateProfileData({
        tts: {
          ...defaultProfile.tts,
          voice: eleven,
          user_voices: [
            { handle: "fan", voice: eleven },
            { handle: "mod", voice: edge },
          ],
        },
        alerts: { ...defaultProfile.alerts, items: [alert] },
      });
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");
      await store.updateProfileData({
        tts: { ...defaultProfile.tts, voice: eleven },
      });
      const stream = join(paths.folders.profilesFolder, "stream.json");

      expect(await store.removeVoices("ElevenLabs")).toBe(true);

      // The active profile, in memory and on disk, and another one
      expect((await store.getProfileData())!.tts.voice).toEqual(fallback);
      expect((await readJSON(stream)).tts.voice).toEqual(fallback);
      const other = await readJSON(defaultProfileFile);
      expect(other.tts.voice).toEqual(fallback);
      expect(other.tts.user_voices).toEqual([
        { handle: "fan", voice: fallback },
        { handle: "mod", voice: edge },
      ]);
      expect(other.alerts.items[0].tts.voice).toEqual(fallback);
    });

    it("puts the default voice in Overlay Studio's messages too, in a group or not", async () => {
      const store = await init();
      const voice = { name: "Ava", lang: "mul", id: "v1" };
      const message = (id: string, engine: string) =>
        StudioElementSchema.parse({
          id,
          kind: "sound",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          tts: {
            voice: { ...voice, engine },
            message: "Hi",
            speed: 1,
            pitch: 1,
          },
        });
      const id = randomUUID();
      const overlay = StudioOverlaySchema.parse({
        id,
        name: "One",
        items: [
          StudioGroupSchema.parse({
            kind: "group",
            id: "G1",
            name: "G1",
            elements: [message("a", "ElevenLabs")],
          }),
          message("b", "ElevenLabs"),
          message("c", "Edge"),
        ],
      });
      await store.addStudioOverlay(id, "One", overlay);

      expect(await store.removeVoices("ElevenLabs")).toBe(true);

      const fallback = { ...defaultProfile.tts.voice, id: "" };
      expect(
        studioElements((await init()).getStudio()[0]).map(
          (e) => e.kind === "sound" && e.tts,
        ),
      ).toMatchObject([
        { voice: fallback, message: "Hi" },
        { voice: fallback, message: "Hi" },
        { voice: { ...voice, engine: "Edge" }, message: "Hi" },
      ]);
    });

    it("sweeps every profile when one is deleted during the sweep", async () => {
      const store = await init();
      for (const name of ["Alpha", "Bravo", "Charlie"]) {
        await store.createNewProfile(name);
      }
      const update = store.updateProfileData.bind(store);
      vi.spyOn(store, "updateProfileData").mockImplementation(
        async (updates, file) => {
          const saved = await update(updates, file);
          if (file === "alpha.json") await store.deleteProfile("alpha.json");
          return saved;
        },
      );

      expect(await store.removeVoices("Default")).toBe(true);

      for (const file of ["bravo.json", "charlie.json"]) {
        const profile = await readJSON(
          join(paths.folders.profilesFolder, file),
        );
        expect(profile.tts.voice.id).toBe("");
      }
    });

    it("leaves alone a profile deleted while the sweep read it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const parse = json.parseFile.bind(json);
      const deleted: Promise<unknown>[] = [];
      vi.spyOn(json, "parseFile").mockImplementation(
        (path, content, schema) => {
          if (path.endsWith("stream.json")) {
            deleted.push(store.deleteProfile("stream.json"));
          }
          return parse(path, content, schema);
        },
      );
      const update = vi.spyOn(store, "updateProfileData");

      expect(await store.removeVoices("Default")).toBe(true);

      expect(await Promise.all(deleted)).toEqual(["deleted"]);
      expect(update.mock.calls.map(([, file]) => file)).toEqual([
        "default.json",
      ]);
    });

    it("keeps one entry, with the last key, for two keys saved at once", async () => {
      const store = await init();

      await Promise.all([
        store.updateVoiceKey("x", "first"),
        store.updateVoiceKey("x", "second"),
      ]);

      const saved = (await readJSON(storeFile)).settings.providers.tts;
      expect(
        saved.filter((p: { name: string }) => p.name === "x"),
      ).toHaveLength(1);
      expect(store.getVoiceKey("x")).toBe("second");
    });
  });

  describe("saving", () => {
    it("saves one at a time, so two saves can't mix in the file", async () => {
      const store = await init();
      const save = json.saveFile.bind(json);
      let running = 0;
      let most = 0;
      vi.spyOn(json, "saveFile").mockImplementation(async (...args) => {
        most = Math.max(most, ++running);
        try {
          return await save(...args);
        } finally {
          running--;
        }
      });

      await Promise.all([
        store.updateSettings({ server: { enabled: true } }),
        store.updateSettings({ updates: { auto: false } }),
      ]);

      expect(most).toBe(1);
      const { settings } = await readJSON(storeFile);
      expect(settings.server.enabled).toBe(true);
      expect(settings.updates.auto).toBe(false);
    });

    it("says when a save fails, and lists no profile it couldn't save", async () => {
      const store = await init();
      // A folder where the store writes its temporary file
      await mkdir(`${storeFile}.tmp`);

      expect(await store.updateSettings({ server: { enabled: true } })).toBe(
        false,
      );
      expect(await store.createNewProfile("Stream")).toBe("unsaved");
      expect(await store.cloneProfile("default.json", "Copy")).toBe("unsaved");
      expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
      // Their files go too, so a new try can have the same file name.
      expect(await readdir(paths.folders.profilesFolder)).toEqual([
        "default.json",
      ]);
    });

    it("holds a quit while saves wait in line", async () => {
      const store = await init();
      await settle(1000);

      const first = store.updateSettings({ server: { enabled: true } });
      const second = store.updateSettings({ updates: { auto: false } });
      expect(hasPending()).toBe(true);

      await Promise.all([first, second]);
      await settle(1000);
      expect(hasPending()).toBe(false);
    });
  });

  describe("getSettings", () => {
    it("decrypts keys and lists registered providers that were never saved", async () => {
      const store = await init();
      await store.updateProvider("Default", "session");

      const settings = store.getSettings();

      expect(settings.activeConnProvider.key).toBe("session");
      expect(settings.providers.connector).toEqual([
        { name: "Default", key: "session" },
      ]);
      expect(settings.providers.tts).toContainEqual({
        name: "Edge",
        key: "",
      });
    });

    // What safeStorage saved in an earlier run, as the fake encrypts
    const encrypted = (text: string, prefix = "v10") =>
      Buffer.from(`${prefix}${text}`).toString("base64");
    const saveEulerKey = async (key: string) => {
      const data = structuredClone(defaultStoreData);
      const euler = { name: "Default", key };
      data.settings.activeConnProvider = euler;
      data.settings.providers.connector = [euler];
      await writeFile(storeFile, JSON.stringify(data));
    };

    it("decrypts the saved keys once, at startup", async () => {
      const data = structuredClone(defaultStoreData);
      const euler = {
        name: "Default",
        key: encrypted("euler-key"),
      };
      data.settings.activeConnProvider = euler;
      data.settings.providers.connector = [euler];
      // A newer key provider writes its own prefix
      data.settings.providers.tts = [
        { name: "Default", key: encrypted("session", "v12") },
      ];
      await writeFile(storeFile, JSON.stringify(data));
      const setProvider = vi.spyOn(connector, "setProvider");
      const decrypt = vi.spyOn(safeStorage, "decryptStringAsync");

      const store = await init();
      store.getSettings();

      expect(setProvider).toHaveBeenCalledWith("Default", "euler-key");
      expect(store.getSettings().activeConnProvider.key).toBe("euler-key");
      expect(store.getVoiceKey("Default")).toBe("session");
      expect(decrypt).toHaveBeenCalledTimes(2);
    });

    it("drops a key it can't decrypt, so it's asked for again", async () => {
      await saveEulerKey(encrypted("euler-key"));
      vi.spyOn(safeStorage, "decryptStringAsync").mockRejectedValue(
        new Error("Decryption failed"),
      );
      const warn = vi.spyOn(Logger, "warn");

      const store = await init();

      expect(store.getSettings().activeConnProvider.key).toBe("");
      expect(warn.mock.calls.map(([line]) => line)).toEqual([
        expect.stringContaining("couldn't be decrypted -- Decryption failed"),
      ]);
    });

    it("saves a key it can't encrypt as it is, and logs it without the key", async () => {
      const store = await init();
      vi.spyOn(safeStorage, "encryptStringAsync").mockRejectedValue(
        new Error("Keychain denied"),
      );
      const warn = vi.spyOn(Logger, "warn");

      expect(await store.updateProvider("Default", "euler-key")).toBe(true);

      expect((await readJSON(storeFile)).settings.activeConnProvider.key).toBe(
        "euler-key",
      );
      expect(warn.mock.calls.map(([line]) => line)).toEqual([
        "<System> Saving the Default key unencrypted: Keychain denied",
      ]);
    });

    it("reads keys saved without encryption as they are", async () => {
      const data = structuredClone(defaultStoreData);
      const plain = { name: "Default", key: "plain-key" };
      data.settings.activeConnProvider = plain;
      data.settings.providers.tts = [plain];
      await writeFile(storeFile, JSON.stringify(data));
      const setProvider = vi.spyOn(connector, "setProvider");

      const store = await init();

      expect(setProvider).toHaveBeenCalledWith("Default", "plain-key");
      expect(store.getSettings().activeConnProvider.key).toBe("plain-key");
      expect(store.getVoiceKey("Default")).toBe("plain-key");
    });

    it("drops an encrypted key while encryption is unavailable", async () => {
      await saveEulerKey(encrypted("euler-key"));
      vi.spyOn(safeStorage, "isAsyncEncryptionAvailable").mockResolvedValue(
        false,
      );
      const warn = vi.spyOn(Logger, "warn");

      const store = await init();

      expect(store.getSettings().activeConnProvider.key).toBe("");
      expect(warn.mock.calls.map(([line]) => line)).toEqual([
        expect.stringContaining("read as empty: encryption is unavailable"),
      ]);
    });

    // On macOS it can ask for the Keychain
    it("leaves safeStorage alone without an encrypted key", async () => {
      await saveEulerKey("");
      const available = vi.spyOn(safeStorage, "isAsyncEncryptionAvailable");

      await init();

      expect(available).not.toHaveBeenCalled();
    });
  });

  describe("the Twitch account", () => {
    const account = { id: "twitch:1", login: "mia", key: "refresh-token" };

    it("saves the token encrypted, and never hands it to the window", async () => {
      const store = await init();

      expect(await store.updateTwitchAccount(account)).toBe(true);

      expect(await readFile(storeFile, "utf-8")).not.toContain("refresh-token");
      expect(store.getTwitchAccount()).toEqual(account);
      expect(store.getSettings().accounts.twitch).toEqual({
        ...account,
        key: "",
      });
    });

    it("hands the saved account to the connector at startup", async () => {
      const first = await init();
      await first.updateTwitchAccount(account);
      const setTwitchAccount = vi.spyOn(connector, "setTwitchAccount");

      const store = await init();

      expect(setTwitchAccount).toHaveBeenCalledExactlyOnceWith(account);
      expect(store.getTwitchAccount()).toEqual(account);
    });

    it("reads a token it can't decrypt as signed out", async () => {
      const first = await init();
      await first.updateTwitchAccount(account);
      vi.spyOn(safeStorage, "decryptStringAsync").mockRejectedValue(
        new Error("Decryption failed"),
      );
      const setTwitchAccount = vi.spyOn(connector, "setTwitchAccount");

      const store = await init();

      const none = { id: "", login: "", key: "" };
      expect(setTwitchAccount).toHaveBeenCalledExactlyOnceWith(none);
      expect(store.getSettings().accounts.twitch).toEqual(none);
    });
  });

  describe("the Roblox account", () => {
    const account = { id: "123", name: "ana", key: "relay-token" };

    it("saves the token encrypted, and never hands it to the window", async () => {
      const store = await init();

      expect(await store.updateRobloxAccount(account)).toBe(true);

      expect(await readFile(storeFile, "utf-8")).not.toContain("relay-token");
      expect(store.getRobloxAccount()).toEqual(account);
      expect(store.getSettings().accounts.roblox).toEqual({
        ...account,
        key: "",
      });
    });

    it("decrypts the saved token once at startup", async () => {
      const first = await init();
      await first.updateRobloxAccount(account);
      const decrypt = vi.spyOn(safeStorage, "decryptStringAsync");

      const store = await init();

      expect(decrypt).toHaveBeenCalledOnce();
      expect(store.getRobloxAccount()).toEqual(account);
      store.getRobloxAccount();
      expect(decrypt).toHaveBeenCalledOnce();
    });

    it("reads a token it can't decrypt as unpaired", async () => {
      const first = await init();
      await first.updateRobloxAccount(account);
      vi.spyOn(safeStorage, "decryptStringAsync").mockRejectedValue(
        new Error("Decryption failed"),
      );

      const store = await init();

      const none = { id: "", name: "", key: "" };
      expect(store.getRobloxAccount()).toEqual(none);
      expect(store.getSettings().accounts.roblox).toEqual(none);
    });
  });

  describe("updates", () => {
    it("turns automatic checks on for stores saved before the setting", async () => {
      const { updates: _updates, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().updates).toEqual({ auto: true });
    });

    it("saves the setting", async () => {
      const store = await init();

      await store.updateSettings({ updates: { auto: false } });

      expect((await readJSON(storeFile)).settings.updates).toEqual({
        auto: false,
      });
      expect((await init()).getSettings().updates).toEqual({ auto: false });
    });

    it("updates official overlays on their own for stores saved before the setting", async () => {
      const { overlayUpdates: _overlayUpdates, ...settings } =
        defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().overlayUpdates).toEqual({ auto: true });
    });

    it("saves the official overlays setting", async () => {
      const store = await init();

      await store.updateSettings({ overlayUpdates: { auto: false } });

      expect((await readJSON(storeFile)).settings.overlayUpdates).toEqual({
        auto: false,
      });
      expect((await init()).getSettings().overlayUpdates).toEqual({
        auto: false,
      });
    });

    it("updates game mods on their own, with no folders, for stores saved before the settings", async () => {
      const {
        modUpdates: _modUpdates,
        modFolders: _modFolders,
        ...settings
      } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().modUpdates).toEqual({ auto: true });
      expect(store.getSettings().modFolders).toEqual({});
    });

    it("saves the game mods setting and each game's mod folder", async () => {
      const store = await init();

      await store.updateSettings({ modUpdates: { auto: false } });
      await store.setModFolder("playrooms", "D:\\Games\\Playrooms");
      await store.setModFolder("minecraft", "C:\\mods");

      const saved = (await readJSON(storeFile)).settings;
      expect(saved.modUpdates).toEqual({ auto: false });
      expect(saved.modFolders).toEqual({
        playrooms: "D:\\Games\\Playrooms",
        minecraft: "C:\\mods",
      });
      expect((await init()).getSettings().modUpdates).toEqual({ auto: false });
    });

    it("has no install pending for stores saved before the field", async () => {
      const { installingVersion: _installing, ...settings } =
        defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().installingVersion).toBe("");
    });

    it("saves the version being installed", async () => {
      const store = await init();

      expect(await store.updateSettings({ installingVersion: "2.0.0" })).toBe(
        true,
      );

      expect((await readJSON(storeFile)).settings.installingVersion).toBe(
        "2.0.0",
      );
      expect((await init()).getSettings().installingVersion).toBe("2.0.0");
    });
  });

  describe("tray", () => {
    it("turns it on for stores saved before the setting", async () => {
      const { tray: _tray, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().tray).toEqual({ enabled: true });
    });

    it("saves the setting", async () => {
      const store = await init();

      await store.updateSettings({ tray: { enabled: false } });

      expect((await readJSON(storeFile)).settings.tray).toEqual({
        enabled: false,
      });
      expect((await init()).getSettings().tray).toEqual({ enabled: false });
    });
  });

  describe("logs", () => {
    it("keeps Detailed logs off for stores saved before the setting", async () => {
      const { logs: _logs, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().logs).toEqual({ debug: false });
    });

    it("saves the setting", async () => {
      const store = await init();

      await store.updateSettings({ logs: { debug: true } });

      expect((await readJSON(storeFile)).settings.logs).toEqual({
        debug: true,
      });
      expect((await init()).getSettings().logs).toEqual({ debug: true });
    });
  });

  describe("language", () => {
    it("follows the system for stores saved before the setting", async () => {
      const { language: _language, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().language).toBe("system");
    });

    it("saves the setting", async () => {
      const store = await init();

      await store.updateSettings({ language: "es-419" });

      expect((await readJSON(storeFile)).settings.language).toBe("es-419");
      expect((await init()).getSettings().language).toBe("es-419");
    });
  });

  describe("activity feed", () => {
    it("shows every event for stores saved before the setting", async () => {
      const { activityFeed: _feed, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.getSettings().activityFeed).toEqual(
        defaultStoreData.settings.activityFeed,
      );
    });

    it("saves what the feed shows from each platform", async () => {
      const store = await init();
      const feed = structuredClone(defaultStoreData.settings.activityFeed);
      feed.kick.chat = false;

      await store.updateSettings({ activityFeed: feed });

      expect((await readJSON(storeFile)).settings.activityFeed).toEqual(feed);
      expect((await init()).getSettings().activityFeed).toEqual(feed);
    });

    it("applies a feed saved before platforms had their own to every platform", async () => {
      const kinds = { ...defaultStoreData.settings.activityFeed.tiktok };
      const flat = { ...kinds, chat: false, join: false };
      await writeFile(
        storeFile,
        JSON.stringify({
          ...defaultStoreData,
          settings: { ...defaultStoreData.settings, activityFeed: flat },
        }),
      );

      const feed = (await init()).getSettings().activityFeed;

      expect(feed).toEqual({
        tiktok: flat,
        twitch: flat,
        youtube: flat,
        kick: flat,
      });
    });

    it("shows everything from a platform it has nothing saved for, and drops one it doesn't know", async () => {
      const kinds = { ...defaultStoreData.settings.activityFeed.tiktok };
      await writeFile(
        storeFile,
        JSON.stringify({
          ...defaultStoreData,
          settings: {
            ...defaultStoreData.settings,
            activityFeed: { kick: { ...kinds, chat: false }, trovo: kinds },
          },
        }),
      );

      const feed = (await init()).getSettings().activityFeed;

      expect(feed).toEqual({
        tiktok: kinds,
        twitch: kinds,
        youtube: kinds,
        kick: { ...kinds, chat: false },
      });
    });
  });

  describe("games", () => {
    it("turns them off for stores saved before the setting", async () => {
      const { games: _games, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.wasRebuilt()).toBe(false);
      expect(store.getSettings().games).toEqual({
        minecraft: { enabled: false },
        roblox: { enabled: false },
        playrooms: { enabled: false },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      });
    });

    it("saves the setting", async () => {
      const store = await init();

      expect(
        await store.updateGamesSettings({ minecraft: { enabled: true } }),
      ).toBe(true);

      expect((await readJSON(storeFile)).settings.games).toEqual({
        minecraft: { enabled: true },
        roblox: { enabled: false },
        playrooms: { enabled: false },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      });
      expect((await init()).getSettings().games).toEqual({
        minecraft: { enabled: true },
        roblox: { enabled: false },
        playrooms: { enabled: false },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      });
    });

    it("keeps the games a change doesn't name", async () => {
      const store = await init();
      await store.updateGamesSettings({ roblox: { enabled: true } });
      await store.updateGamesSettings({ playrooms: { enabled: true } });

      await store.updateGamesSettings({ minecraft: { enabled: true } });

      expect(store.getSettings().games).toEqual({
        minecraft: { enabled: true },
        roblox: { enabled: true },
        playrooms: { enabled: true },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      });
    });

    it("refuses bad settings without changing the store", async () => {
      const store = await init();

      await expect(
        store.updateGamesSettings({ minecraft: { enabled: "yes" } }),
      ).rejects.toThrow();

      expect(store.getSettings().games).toEqual({
        minecraft: { enabled: false },
        roblox: { enabled: false },
        playrooms: { enabled: false },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      });
      // Later saves still pass the store's schema
      expect(await store.updateSettings({ tray: { enabled: false } })).toBe(
        true,
      );
    });
  });

  describe("shortcuts", () => {
    const none = { skipSong: "", stopTts: "", replayAlert: "", pause: "" };

    it("has none in stores saved before the setting", async () => {
      const { shortcuts: _shortcuts, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.wasRebuilt()).toBe(false);
      expect(store.getSettings().shortcuts).toEqual(none);
    });

    it("saves them, filling the missing ones", async () => {
      const store = await init();

      expect(await store.updateShortcuts({ pause: "F9" })).toBe(true);

      const saved = { ...none, pause: "F9" };
      expect((await readJSON(storeFile)).settings.shortcuts).toEqual(saved);
      expect((await init()).getSettings().shortcuts).toEqual(saved);
    });

    it("refuses a bad value without changing the store", async () => {
      const store = await init();

      await expect(store.updateShortcuts({ pause: 9 })).rejects.toThrow();

      expect(store.getSettings().shortcuts).toEqual(none);
      // Later saves still pass the store's schema
      expect(await store.updateSettings({ tray: { enabled: false } })).toBe(
        true,
      );
    });
  });

  describe("remote", () => {
    const off = { enabled: false, key: "" };

    it("is off with no key in stores saved before the setting", async () => {
      const { remote: _remote, ...settings } = defaultStoreData.settings;
      await writeFile(
        storeFile,
        JSON.stringify({ ...defaultStoreData, settings }),
      );

      const store = await init();

      expect(store.wasRebuilt()).toBe(false);
      expect(store.getSettings().remote).toEqual(off);
    });

    it("saves both fields", async () => {
      const store = await init();
      const remote = { enabled: true, key: "abc" };

      expect(await store.updateRemote(remote)).toBe(true);

      expect((await readJSON(storeFile)).settings.remote).toEqual(remote);
      expect((await init()).getSettings().remote).toEqual(remote);
    });

    it("reads it and the active profile's file without a copy", async () => {
      const store = await init();
      await store.updateRemote({ enabled: true, key: "abc" });
      const { file } = store.getSettings().activeProfile;
      const clone = vi.spyOn(globalThis, "structuredClone");

      expect(store.getRemote()).toEqual({ enabled: true, key: "abc" });
      expect(store.getRemote()).toBe(store.getRemote());
      expect(store.getActiveProfileFile()).toBe(file);
      expect(clone).not.toHaveBeenCalled();
    });

    it("refuses a bad value without changing the store", async () => {
      const store = await init();

      await expect(store.updateRemote({ enabled: "yes" })).rejects.toThrow();

      expect(store.getSettings().remote).toEqual(off);
      expect(await store.updateSettings({ tray: { enabled: false } })).toBe(
        true,
      );
    });
  });

  describe("live state", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("reads the active features without a copy", async () => {
      const store = await init();

      await store.updateActiveFeatures({ tts: true });

      expect(store.getActiveFeatures()).toEqual({
        tts: true,
        music: false,
        alerts: false,
      });
    });

    it("saves the active features at once", async () => {
      const store = await init();

      await store.updateActiveFeatures({ tts: true });

      expect((await readJSON(storeFile)).settings.activeFeatures.tts).toBe(
        true,
      );
    });

    it("updates live stats without saving the store", async () => {
      const store = await init();
      vi.useFakeTimers();

      store.updateLiveStats({ likes: 5, viewers: 2 });
      await vi.advanceTimersByTimeAsync(1000);

      expect(store.getSettings().liveStats).toEqual({
        likes: 5,
        viewers: 2,
        views: 0,
      });
      expect((await readJSON(storeFile)).settings.liveStats.likes).toBe(0);
    });
  });

  describe("profiles", () => {
    it("creates a profile once", async () => {
      const store = await init();

      const created = await store.createNewProfile("Stream");
      await store.addProfile({ file: "stream.json", name: "Stream" });

      expect(created).toEqual({ file: "stream.json", name: "Stream" });
      expect(store.getProfiles()).toHaveLength(2);
      const saved = await json.loadFile(
        join(paths.folders.profilesFolder, "stream.json"),
        ProfileSchema,
      );
      expect(saved?.name).toBe("Stream");
    });

    it("never saves a new profile over an existing file", async () => {
      const store = await init();
      await store.updateProfileData({ connector: { username: "streamer" } });

      expect(await store.createNewProfile("Default")).toEqual({
        file: "default-2.json",
        name: "Default",
      });

      expect((await readJSON(defaultProfileFile)).connector.username).toBe(
        "streamer",
      );
    });

    it("never clones over an existing file", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");
      await store.updateProfileData({ connector: { username: "streamer" } });

      expect(await store.cloneProfile("default.json", "Stream")).toEqual({
        file: "stream-2.json",
        name: "Stream",
      });

      const stream = join(paths.folders.profilesFolder, "stream.json");
      expect((await readJSON(stream)).connector.username).toBe("streamer");
    });

    it("keeps profile files inside the profiles folder", async () => {
      const store = await init();

      expect(await store.createNewProfile("../outside")).toEqual({
        file: "outside.json",
        name: "../outside",
      });

      await expect(
        readFile(join(paths.folders.profilesFolder, "..", "outside.json")),
      ).rejects.toThrow();
    });

    it("names a profile's file after it, in safe characters", async () => {
      const store = await init();

      expect(await fileOf(store, "Chill Stream")).toBe("chill-stream.json");
      expect(await fileOf(store, "Café Ñandú!")).toBe("cafe-nandu.json");
      expect(await fileOf(store, "../../outside")).toBe("outside.json");
      expect(await fileOf(store, "🎮🎮🎮")).toBe("profile.json");
    });

    it("adds a number to a file another profile has, listed or on disk", async () => {
      const store = await init();
      await writeFile(join(paths.folders.profilesFolder, "stream.json"), "{}");

      expect(await fileOf(store, "Default")).toBe("default-2.json");
      expect(await fileOf(store, "Stream")).toBe("stream-2.json");
    });

    it("gives two profiles created at once a file each", async () => {
      const store = await init();

      const made = await Promise.all([
        store.createNewProfile("My Stream"),
        store.cloneProfile("default.json", "my-stream"),
        store.importProfile(defaultProfileFile),
      ]);

      expect(made).toEqual([
        { file: "my-stream.json", name: "My Stream" },
        { file: "my-stream-2.json", name: "my-stream" },
        { file: "default-2.json", name: "Default 2" },
      ]);
      const stream = join(paths.folders.profilesFolder, "my-stream.json");
      expect((await readJSON(stream)).name).toBe("My Stream");
      expect(store.getProfiles()).toHaveLength(4);
    });

    it("counts a listed file as taken in any case", async () => {
      // Listed, with no such file on disk to find
      await writeFile(
        storeFile,
        JSON.stringify({
          ...defaultStoreData,
          profiles: [
            ...defaultStoreData.profiles,
            { name: "Stream", file: "Stream.json" },
          ],
        }),
      );
      const store = await init();
      expect(store.getProfiles()).toContainEqual(
        expect.objectContaining({ file: "Stream.json" }),
      );

      expect(await fileOf(store, "stream")).toBe("stream-2.json");
    });

    it("clones a profile under a new name", async () => {
      const store = await init();
      await store.updateProfileData({ connector: { username: "streamer" } });

      await store.cloneProfile("default.json", "Copy");

      const copy = await json.loadFile(
        join(paths.folders.profilesFolder, "copy.json"),
        ProfileSchema,
      );
      expect(copy?.name).toBe("Copy");
      expect(copy?.connector.username).toBe("streamer");
    });

    it("clones a profile with the update still writing to it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");

      const saving = store.updateProfileData(
        { connector: { username: "streamer" } },
        "stream.json",
      );
      await store.cloneProfile("stream.json", "Copy");
      expect(await saving).toBe(true);

      const copy = await readJSON(
        join(paths.folders.profilesFolder, "copy.json"),
      );
      expect(copy.connector.username).toBe("streamer");
    });

    it("renames a profile, keeping its file", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const files = await readdir(paths.folders.profilesFolder);

      expect(await store.renameProfile("stream.json", "Night stream")).toBe(
        "renamed",
      );

      const entry = { file: "stream.json", name: "Night stream" };
      expect(store.getProfiles()).toContainEqual(entry);
      expect((await readJSON(storeFile)).profiles).toContainEqual(entry);
      expect(
        (await readJSON(join(paths.folders.profilesFolder, "stream.json")))
          .name,
      ).toBe("Night stream");
      expect(await readdir(paths.folders.profilesFolder)).toEqual(files);
      expect(store.getSettings().activeProfile.name).toBe("Default");
    });

    it("renames the active profile in the list, the settings and memory", async () => {
      // Loaded from a store file, so the list and the settings hold copies
      await init();
      const store = await init();
      await store.getProfileData();

      expect(await store.renameProfile("default.json", "Main")).toBe("renamed");

      const entry = { file: "default.json", name: "Main" };
      expect(store.getProfiles()).toEqual([entry]);
      expect(store.getSettings().activeProfile).toEqual(entry);
      expect((await readJSON(storeFile)).settings.activeProfile).toEqual(entry);
      expect((await store.getProfileData())?.name).toBe("Main");
    });

    it("puts the old name back when the store can't be saved", async () => {
      const store = await init();
      await store.getProfileData();
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      expect(await store.renameProfile("default.json", "Main")).toBe("unsaved");

      expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
      expect(store.getSettings().activeProfile).toEqual(
        defaultStoreData.profiles[0],
      );
      expect((await readJSON(defaultProfileFile)).name).toBe("Default");
      expect((await store.getProfileData())?.name).toBe("Default");
      await settle(1000);
      expect((await readJSON(storeFile)).profiles).toEqual(
        defaultStoreData.profiles,
      );
    });

    it("renames nothing it doesn't list, or can't write", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await rm(join(paths.folders.profilesFolder, "stream.json"));
      vi.spyOn(Logger, "error");

      expect(await store.renameProfile("missing.json", "Main")).toBeNull();
      expect(await store.renameProfile("stream.json", "Main")).toBeNull();

      expect(store.getProfiles().map((p) => p.name)).toEqual([
        "Default",
        "Stream",
      ]);
    });

    describe("deleteProfile", () => {
      let fansFolder: string;
      let historyFolder: string;
      let winnersFolder: string;
      beforeEach(() => {
        ({ fansFolder, historyFolder, winnersFolder } = paths.folders);
      });
      const exists = (path: string) =>
        readFile(path).then(
          () => true,
          (error: NodeJS.ErrnoException) => error.code === "EISDIR",
        );

      // A second profile with fans, LIVEs and a cleared history's leftover,
      // and the active profile's own
      const withData = async () => {
        const store = await init();
        await store.createNewProfile("Stream");
        for (const name of ["stream", "default"]) {
          await mkdir(fansFolder, { recursive: true });
          await writeFile(join(fansFolder, `${name}.json`), "{}");
          await mkdir(winnersFolder, { recursive: true });
          await writeFile(join(winnersFolder, `${name}.json`), "{}");
          await mkdir(join(historyFolder, name), { recursive: true });
          await writeFile(join(historyFolder, name, "index.json"), "{}");
        }
        await mkdir(join(historyFolder, "stream.cleared-123"));
        // Another profile whose name starts the same
        await mkdir(join(historyFolder, "stream.cleared-123x"));
        return store;
      };

      it("deletes a profile, its fans, its winners and its LIVE history", async () => {
        const store = await withData();

        expect(await store.deleteProfile("stream.json")).toBe("deleted");

        expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
        expect((await readJSON(storeFile)).profiles).toEqual(
          defaultStoreData.profiles,
        );
        expect(await readdir(paths.folders.profilesFolder)).toEqual([
          "default.json",
        ]);
        expect(await readdir(fansFolder)).toEqual(["default.json"]);
        expect(await readdir(winnersFolder)).toEqual(["default.json"]);
        expect((await readdir(historyFolder)).sort()).toEqual([
          "default",
          "stream.cleared-123x",
        ]);
      });

      it("refuses the active profile, the only one and one it doesn't list", async () => {
        const store = await withData();
        vi.spyOn(Logger, "error");

        expect(await store.deleteProfile("default.json")).toBeNull();
        expect(await store.deleteProfile("missing.json")).toBeNull();
        await store.deleteProfile("stream.json");
        expect(await store.deleteProfile("default.json")).toBeNull();

        expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
        expect(await exists(defaultProfileFile)).toBe(true);
        expect(await exists(join(fansFolder, "default.json"))).toBe(true);
        expect(await exists(join(historyFolder, "default"))).toBe(true);
      });

      it("deletes nothing and keeps it listed when the store can't be saved", async () => {
        const store = await withData();
        const listed = store.getProfiles();
        vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

        expect(await store.deleteProfile("stream.json")).toBe("unsaved");

        expect(store.getProfiles()).toEqual(listed);
        const stream = join(paths.folders.profilesFolder, "stream.json");
        expect(await exists(stream)).toBe(true);
        expect(await exists(join(fansFolder, "stream.json"))).toBe(true);
        expect(await exists(join(historyFolder, "stream"))).toBe(true);
        await settle(1000);
        expect((await readJSON(storeFile)).profiles).toEqual(listed);
      });

      it("keeps the profile's file while its fans can't be deleted, so no new profile gets them", async () => {
        const store = await withData();
        vi.spyOn(Logger, "warn");
        const fans = join(fansFolder, "stream.json");
        const fs = await import("fs/promises");
        vi.spyOn(fs, "rm").mockImplementationOnce(() =>
          Promise.reject(Object.assign(new Error("EBUSY"), { code: "EBUSY" })),
        );

        expect(await store.deleteProfile("stream.json")).toBe("leftovers");

        expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
        expect(await exists(fans)).toBe(true);
        expect(
          await exists(join(paths.folders.profilesFolder, "stream.json")),
        ).toBe(true);
        expect(await fileOf(store, "Stream")).toBe("stream-2.json");
      });

      it("deletes the profile's file after an update still writing to it", async () => {
        const store = await withData();
        const profile = join(paths.folders.profilesFolder, "stream.json");
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        const save = json.saveArbitraryFile.bind(json);
        vi.spyOn(json, "saveArbitraryFile").mockImplementation(
          async (path, data) => {
            if (path === profile) await released;
            return save(path, data);
          },
        );

        const saving = store.updateProfileData(
          { connector: { username: "streamer" } },
          "stream.json",
        );
        const deleting = store.deleteProfile("stream.json");
        await Promise.race([deleting, new Promise((r) => setTimeout(r, 100))]);
        release();

        expect(await deleting).toBe("deleted");
        await saving;
        expect(await exists(profile)).toBe(false);
      });

      it("says so when the profile's own file can't be deleted", async () => {
        const store = await withData();
        vi.spyOn(Logger, "warn");
        const fs = await import("fs/promises");
        const rm = fs.rm;
        const profile = join(paths.folders.profilesFolder, "stream.json");
        vi.spyOn(fs, "rm").mockImplementation((path, options) =>
          path === profile
            ? Promise.reject(
                Object.assign(new Error("EBUSY"), { code: "EBUSY" }),
              )
            : rm(path, options),
        );

        expect(await store.deleteProfile("stream.json")).toBe("leftovers");

        expect(store.getProfiles()).toEqual(defaultStoreData.profiles);
        expect(await exists(profile)).toBe(true);
      });
    });

    it("refuses to switch to a profile that isn't listed", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");

      expect(await store.updateActiveProfile("missing.json")).toBe("missing");

      expect(store.getSettings().activeProfile.file).toBe("stream.json");
    });

    it("keeps the active profile when the new one's file is gone or damaged", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.createNewProfile("Night");
      await writeFile(join(paths.folders.profilesFolder, "stream.json"), "{");
      await rm(join(paths.folders.profilesFolder, "night.json"));
      vi.spyOn(Logger, "error");

      expect(await store.updateActiveProfile("stream.json")).toBe("missing");
      expect(await store.updateActiveProfile("night.json")).toBe("missing");

      expect(store.getSettings().activeProfile).toEqual(
        defaultStoreData.profiles[0],
      );
      expect((await store.getProfileData())?.name).toBe("Default");
      expect((await readJSON(storeFile)).settings.activeProfile.file).toBe(
        "default.json",
      );
    });

    it("stays on the active profile when the switch can't be saved", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await mkdir(`${storeFile}.tmp`);

      expect(await store.updateActiveProfile("stream.json")).toBe("unsaved");

      expect(store.getSettings().activeProfile).toEqual(
        defaultStoreData.profiles[0],
      );
      expect((await store.getProfileData())?.name).toBe("Default");
    });

    it("switches the profile that updates go to", async () => {
      const store = await init();
      await store.createNewProfile("Stream");

      expect(await store.updateActiveProfile("stream.json")).toBe("switched");
      await store.updateProfileData({ connector: { username: "streamer" } });

      expect((await store.getProfileData())?.name).toBe("Stream");
      expect(
        (await readJSON(join(paths.folders.profilesFolder, "stream.json")))
          .connector.username,
      ).toBe("streamer");
      expect((await readJSON(defaultProfileFile)).connector.username).toBe("");
    });

    // An autosave can still be writing when the user switches profiles
    it("keeps the profile switched to when a save of the old one ends after the switch", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      const updateFile = json.updateFile.bind(json);
      vi.spyOn(json, "updateFile").mockImplementationOnce(
        async (file, schema, updates) => {
          await released;
          return updateFile(file, schema, updates);
        },
      );

      const saving = store.updateProfileData({
        connector: { username: "streamer" },
      });
      await store.updateActiveProfile("stream.json");
      release();

      expect(await saving).toBe(true);
      expect((await store.getProfileData())?.name).toBe("Stream");
      expect((await readJSON(defaultProfileFile)).connector.username).toBe(
        "streamer",
      );
    });

    // Holds the next store save until release() is called, ok() decides its result
    const holdStoreSave = (ok = true) => {
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      const save = json.saveFile.bind(json);
      vi.spyOn(json, "saveFile").mockImplementationOnce(async (...args) => {
        await released;
        return ok ? save(...args) : false;
      });
      return () => release();
    };

    it("switches to a profile with an update still writing to it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const load = json.loadFile.bind(json);
      let reading!: () => void;
      const started = new Promise<void>((resolve) => (reading = resolve));
      const loadFile = vi
        .spyOn(json, "loadFile")
        .mockImplementationOnce((path, schema) => {
          reading();
          return load(path, schema);
        });
      const saving = store.updateProfileData(
        { connector: { username: "streamer" } },
        "stream.json",
      );
      // The update is reading. The switch's read ends after the update wrote,
      // as when a sweep writes the profile meanwhile.
      await started;
      loadFile.mockImplementationOnce(async (path, schema) => {
        const data = await load(path, schema);
        await saving;
        return data;
      });

      expect(await store.updateActiveProfile("stream.json")).toBe("switched");

      expect((await store.getProfileData())?.connector.username).toBe(
        "streamer",
      );
    });

    it("holds the new profile in memory while the switch is saving", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.getProfileData();
      const release = holdStoreSave();

      const switching = store.updateActiveProfile("stream.json");
      await vi.waitFor(() =>
        expect(store.getSettings().activeProfile.file).toBe("stream.json"),
      );

      expect((await store.getProfileData())?.name).toBe("Stream");
      release();
      expect(await switching).toBe("switched");
    });

    it("keeps an update made while the switch is saving", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.getProfileData();
      const release = holdStoreSave();

      const switching = store.updateActiveProfile("stream.json");
      await vi.waitFor(() =>
        expect(store.getSettings().activeProfile.file).toBe("stream.json"),
      );
      await store.updateProfileData({ connector: { username: "streamer" } });
      release();
      expect(await switching).toBe("switched");

      const active = await store.getProfileData();
      expect(active?.name).toBe("Stream");
      expect(active?.connector.username).toBe("streamer");
      expect(await readJSON(defaultProfileFile)).toEqual(defaultProfile);
    });

    it("holds the old profile in memory again when the switch can't be saved", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.getProfileData();
      const release = holdStoreSave(false);

      const switching = store.updateActiveProfile("stream.json");
      await vi.waitFor(() =>
        expect(store.getSettings().activeProfile.file).toBe("stream.json"),
      );
      release();
      expect(await switching).toBe("unsaved");

      expect(store.getSettings().activeProfile.file).toBe("default.json");
      expect((await store.getProfileData())?.name).toBe("Default");
    });

    it("holds an update the old profile got while the switch was saving when it can't be saved", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.getProfileData();
      const release = holdStoreSave(false);

      const switching = store.updateActiveProfile("stream.json");
      await vi.waitFor(() =>
        expect(store.getSettings().activeProfile.file).toBe("stream.json"),
      );
      await store.updateProfileData(
        { connector: { username: "streamer" } },
        "default.json",
      );
      release();
      expect(await switching).toBe("unsaved");

      const active = await store.getProfileData();
      expect(active?.name).toBe("Default");
      expect(active?.connector.username).toBe("streamer");
    });

    it("saves the undone switch over an earlier save that wrote it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const release = holdStoreSave();
      const earlier = store.updateSettings({ server: { enabled: true } });
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      const switching = store.updateActiveProfile("stream.json");
      await vi.waitFor(() =>
        expect(store.getSettings().activeProfile.file).toBe("stream.json"),
      );
      release();
      expect(await earlier).toBe(true);
      expect(await switching).toBe("unsaved");
      await settle(1000);

      const saved = await readJSON(storeFile);
      expect(saved.settings.activeProfile.file).toBe("default.json");
      expect(saved.settings.server.enabled).toBe(true);
    });

    it("saves the undone listing over an earlier save that wrote it", async () => {
      const store = await init();
      const release = holdStoreSave();
      const earlier = store.updateSettings({ server: { enabled: true } });
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      const adding = store.addProfile({ file: "stream.json", name: "Stream" });
      release();
      expect(await earlier).toBe(true);
      expect(await adding).toBeNull();
      await settle(1000);

      expect((await readJSON(storeFile)).profiles).toEqual(
        defaultStoreData.profiles,
      );
    });

    it("saves the undone rename over an earlier save that wrote it", async () => {
      const store = await init();
      const release = holdStoreSave();
      const earlier = store.updateSettings({ server: { enabled: true } });
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      const renaming = store.renameProfile("default.json", "Main");
      await vi.waitFor(() => expect(store.getProfiles()[0].name).toBe("Main"));
      release();
      expect(await earlier).toBe(true);
      expect(await renaming).toBe("unsaved");
      await settle(1000);

      expect((await readJSON(storeFile)).profiles).toEqual(
        defaultStoreData.profiles,
      );
    });

    it("saves the undone delete over an earlier save that wrote it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const listed = store.getProfiles().map((p) => p.file);
      const release = holdStoreSave();
      const earlier = store.updateSettings({ server: { enabled: true } });
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      const deleting = store.deleteProfile("stream.json");
      release();
      expect(await earlier).toBe(true);
      expect(await deleting).toBe("unsaved");
      await settle(1000);

      const saved: { file: string }[] = (await readJSON(storeFile)).profiles;
      expect(saved.map((p) => p.file)).toEqual(listed);
    });

    it("updates a profile other than the active one when given its file", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");

      expect(
        await store.updateProfileData(
          { connector: { username: "streamer" } },
          "default.json",
        ),
      ).toBe(true);

      expect((await readJSON(defaultProfileFile)).connector.username).toBe(
        "streamer",
      );
      const active = await store.getProfileData();
      expect(active?.name).toBe("Stream");
      expect(active?.connector.username).toBe("");
    });

    it("reads a broken active profile again only after a while, or when asked fresh", async () => {
      const store = await init();
      await writeFile(defaultProfileFile, "{");
      vi.spyOn(Logger, "error");
      const load = vi.spyOn(json, "loadFile");
      const now = vi.spyOn(performance, "now").mockReturnValue(1000);

      expect(await store.getProfileData()).toBeNull();
      expect(await store.getProfileData()).toBeNull();
      expect(load).toHaveBeenCalledOnce();

      expect(await store.getProfileData({ fresh: true })).toBeNull();
      expect(load).toHaveBeenCalledTimes(2);

      now.mockReturnValue(30_999);
      await store.getProfileData();
      expect(load).toHaveBeenCalledTimes(2);
      now.mockReturnValue(31_000);
      await store.getProfileData();
      expect(load).toHaveBeenCalledTimes(3);
    });

    it("answers a fresh read with an update still writing", async () => {
      const store = await init();
      await store.getProfileData();
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      const save = json.saveArbitraryFile.bind(json);
      vi.spyOn(json, "saveArbitraryFile").mockImplementationOnce(
        async (...args) => {
          await released;
          return save(...args);
        },
      );

      const saving = store.updateProfileData({
        connector: { username: "streamer" },
      });
      const read = store.getProfileData({ fresh: true });
      release();

      expect((await read)?.connector.username).toBe("streamer");
      expect(await saving).toBe(true);
    });

    it("loads profiles saved before emotes and alert filters", async () => {
      const old: Partial<Profile> = structuredClone(defaultProfile);
      delete old.emotes;
      const item = (id: string, type: TOKIO_EVENTS) => ({
        id,
        enabled: true,
        trigger: { type, gifts: [] },
        also_triggers: [],
        sound: null,
        volume: 100,
      });
      const items = [
        item("chat", TOKIO_EVENTS.CHAT),
        // Room Users can't trigger alerts anymore
        item("room", TOKIO_EVENTS.ROOM_USER),
      ];
      await writeFile(
        defaultProfileFile,
        JSON.stringify({ ...old, alerts: { ...old.alerts, items } }),
      );

      const profile = await (await init()).getProfileData();

      expect(profile?.emotes).toEqual([]);
      expect(profile?.alerts.items[0].tts).toBeNull();
      expect(profile?.alerts.items.map((a) => a.trigger)).toEqual([
        {
          type: TOKIO_EVENTS.CHAT,
          gifts: [],
          every_gift: false,
          emotes: [],
          keyword: "",
          user: "",
          min_coins: 0,
          roles: [],
        },
      ]);
    });

    it("loads profiles saved before emoji removal, reading emojis", async () => {
      const old = structuredClone(defaultProfile);
      old.connector.username = "streamer";
      const format: Partial<Profile["tts"]["format"]> = old.tts.format;
      delete format.remove_emojis;
      await writeFile(defaultProfileFile, JSON.stringify(old));

      const profile = await (await init()).getProfileData();

      // The file was loaded, not replaced with the defaults
      expect(profile?.connector.username).toBe("streamer");
      expect(profile?.tts.format.remove_emojis).toBe(false);
    });
  });

  describe("export and import", () => {
    let elsewhere: string;

    beforeEach(async () => {
      elsewhere = await mkdtemp(join(tmpdir(), "tokio-test-"));
    });

    afterEach(async () => {
      await rm(elsewhere, { recursive: true, force: true });
    });

    // A profile saved outside Tokio, such as one another streamer shared
    const shared = async (
      file: string,
      data: unknown = { ...defaultProfile, name: "Shared" },
    ) => {
      const path = join(elsewhere, file);
      await writeFile(path, JSON.stringify(data));
      return path;
    };

    it("exports a profile where the user picked", async () => {
      const store = await init();
      await store.updateProfileData({ connector: { username: "streamer" } });
      const dest = join(elsewhere, "backup.json");

      expect(await store.exportProfile("default.json", dest)).toBe(true);

      expect((await readJSON(dest)).connector.username).toBe("streamer");
    });

    it("exports a profile with the update still writing to it", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const dest = join(elsewhere, "backup.json");

      const saving = store.updateProfileData(
        { connector: { username: "streamer" } },
        "stream.json",
      );
      expect(await store.exportProfile("stream.json", dest)).toBe(true);
      expect(await saving).toBe(true);

      expect((await readJSON(dest)).connector.username).toBe("streamer");
    });

    it("refuses to export into the profiles folder", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      const stream = join(paths.folders.profilesFolder, "stream.json");
      const before = await readFile(stream, "utf-8");

      expect(await store.exportProfile("default.json", stream)).toBe(false);
      expect(await readFile(stream, "utf-8")).toBe(before);
    });

    it("fails to export a profile that isn't there", async () => {
      const error = vi.spyOn(Logger, "error");
      const store = await init();

      expect(
        await store.exportProfile("missing.json", join(elsewhere, "x.json")),
      ).toBe(false);
      expect(error).toHaveBeenCalledWith(
        "<System> Export failed: the profile couldn't be read.",
        undefined,
      );
    });

    it("imports a profile and lists it under its own name", async () => {
      const store = await init();
      const profile = { ...defaultProfile, name: "  Night Stream " };

      expect(
        await store.importProfile(await shared("ab.json", profile)),
      ).toEqual({ file: "ab.json", name: "Night Stream" });

      expect(store.getProfiles()).toContainEqual({
        file: "ab.json",
        name: "Night Stream",
      });
      const copy = join(paths.folders.profilesFolder, "ab.json");
      expect((await readJSON(copy)).name).toBe("Night Stream");
    });

    it("names an imported profile's file in safe characters, like a new one's", async () => {
      const store = await init();
      const copy = await shared("stream.cleared-1730000000000.json");

      expect(await store.importProfile(copy)).toEqual({
        file: "stream-cleared-1730000000000.json",
        name: "Shared",
      });
      expect(await readdir(paths.folders.profilesFolder)).toContain(
        "stream-cleared-1730000000000.json",
      );
    });

    it("refuses a file that isn't a Tokio profile", async () => {
      vi.spyOn(Logger, "error");
      const store = await init();

      expect(
        await store.importProfile(await shared("notes.json", { hello: "x" })),
      ).toBeNull();
      expect(store.getProfiles()).toHaveLength(1);
    });

    it("logs what failed without the profile's name or its file's", async () => {
      const store = await init();
      const file = "mia-live.json";

      await store.exportProfile(file, join(elsewhere, "x.json"));
      await store.exportProfile("default.json", join(elsewhere, "no", file));
      await store.importProfile(await shared(file, { hello: "x" }));
      await store.renameProfile(file, "Mia");
      await store.deleteProfile(file);

      const logged = vi.mocked(console.error).mock.calls.flat().join("\n");
      expect(logged.match(/<System>/g)).toHaveLength(7);
      expect(logged).not.toMatch(/mia/i);
    });

    it("imports under a free file and a free name instead of overwriting", async () => {
      const store = await init();
      await store.updateProfileData({ connector: { username: "streamer" } });
      const copy = await shared("default.json", {
        ...defaultProfile,
        name: "default",
      });

      expect(await store.importProfile(copy)).toBeTruthy();
      expect(await store.importProfile(copy)).toBeTruthy();

      expect((await readJSON(defaultProfileFile)).connector.username).toBe(
        "streamer",
      );
      expect(store.getProfiles()).toEqual([
        defaultStoreData.profiles[0],
        { file: "default-2.json", name: "default 2" },
        { file: "default-3.json", name: "default 3" },
      ]);
      const third = join(paths.folders.profilesFolder, "default-3.json");
      expect((await readJSON(third)).name).toBe("default 3");
    });

    it("names a profile whose trimmed name is too short", async () => {
      const store = await init();
      const copy = await shared("ab.json", { ...defaultProfile, name: " ab " });

      expect(await store.importProfile(copy)).toEqual({
        file: "ab.json",
        name: "Imported profile",
      });
      expect(await store.importProfile(copy)).toEqual({
        file: "ab-2.json",
        name: "Imported profile 2",
      });
    });

    it("deletes an import it couldn't list", async () => {
      const store = await init();
      await mkdir(`${storeFile}.tmp`);

      expect(await store.importProfile(await shared("ab.json"))).toBe(
        "unsaved",
      );
      expect(await readdir(paths.folders.profilesFolder)).toEqual([
        "default.json",
      ]);
    });
  });

  describe("emotes", () => {
    const emote = (
      emoteID: string,
      image = `https://example.com/${emoteID}.webp`,
    ) => ({ emoteID, index: 0, images: [image] });

    const saved = (id: string) => ({
      id,
      image: `https://example.com/${id}.webp`,
    });

    it("saves new emotes to the profile in the order they appear", async () => {
      const store = await init();

      const res = await store.recordEmotes([
        emote("e1"),
        emote("e2"),
        emote("e1"),
      ]);

      expect(res).toEqual({ success: true, data: [saved("e1"), saved("e2")] });
      expect((await readJSON(defaultProfileFile)).emotes).toEqual(res.data);
    });

    it("only returns the list when it changed", async () => {
      const store = await init();
      await store.recordEmotes([emote("e1")]);

      const res = await store.recordEmotes([
        emote("e1"),
        emote(""),
        { emoteID: "e3", index: 0, images: [] },
      ]);

      expect(res).toEqual({ success: true });
      expect((await store.getProfileData())?.emotes).toEqual([saved("e1")]);
    });

    it("keeps the emotes of chats saved at the same time", async () => {
      const store = await init();

      await Promise.all([
        store.recordEmotes([emote("e1")]),
        store.recordEmotes([emote("e2")]),
      ]);

      expect((await readJSON(defaultProfileFile)).emotes).toEqual([
        saved("e1"),
        saved("e2"),
      ]);
    });

    it("updates a saved emote's image once per run", async () => {
      await writeFile(
        defaultProfileFile,
        JSON.stringify({
          ...defaultProfile,
          emotes: [{ id: "e1", image: "old" }],
        }),
      );
      const store = await init();

      const res = await store.recordEmotes([emote("e1", "new")]);
      const again = await store.recordEmotes([emote("e1", "newer")]);

      expect(res.data).toEqual([{ id: "e1", image: "new" }]);
      expect(again).toEqual({ success: true });
    });

    it("updates a saved emote's image again when its save failed", async () => {
      await writeFile(
        defaultProfileFile,
        JSON.stringify({
          ...defaultProfile,
          emotes: [{ id: "e1", image: "old" }],
        }),
      );
      const store = await init();
      vi.spyOn(json, "updateFile").mockResolvedValueOnce({
        success: false,
        data: null,
      });
      const now = vi.spyOn(performance, "now").mockReturnValue(1000);

      expect(await store.recordEmotes([emote("e1", "new")])).toEqual({
        success: false,
      });
      now.mockReturnValue(31_000);

      expect((await store.recordEmotes([emote("e1", "new")])).data).toEqual([
        { id: "e1", image: "new" },
      ]);
      expect((await readJSON(defaultProfileFile)).emotes).toEqual([
        { id: "e1", image: "new" },
      ]);
    });

    it("tries a failed save again only after a while, for that profile", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.getProfileData();
      await rm(defaultProfileFile);
      vi.spyOn(Logger, "error");
      const update = vi.spyOn(json, "updateFile");
      const now = vi.spyOn(performance, "now").mockReturnValue(1000);

      expect(await store.recordEmotes([emote("e1")])).toEqual({
        success: false,
      });
      now.mockReturnValue(30_999);
      expect(await store.recordEmotes([emote("e2")])).toEqual({
        success: false,
      });
      expect(update).toHaveBeenCalledOnce();

      now.mockReturnValue(31_000);
      await store.recordEmotes([emote("e2")]);
      expect(update).toHaveBeenCalledTimes(2);

      await store.updateActiveProfile("stream.json");
      const res = await store.recordEmotes([emote("e3")]);
      expect(res).toEqual({ success: true, data: [saved("e3")] });
    });

    it("saves them to the profile they came on when another was picked since", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.recordEmotes([emote("e1")]);
      const file = store.getActiveProfileFile();
      await store.updateActiveProfile("stream.json");

      // No list: the pickers show the other profile's
      expect(await store.recordEmotes([emote("e2")], file)).toEqual({
        success: true,
      });
      expect((await readJSON(defaultProfileFile)).emotes).toEqual([
        saved("e1"),
        saved("e2"),
      ]);
      expect((await store.getProfileData())?.emotes).toEqual([]);
    });

    describe("the cap", () => {
      const unused = (count: number) =>
        Array.from({ length: count }, (_, n) => saved(`n${n}`));
      const emoteTrigger = (...emotes: string[]) => ({
        type: EMOTE_TRIGGER,
        gifts: [],
        emotes,
      });
      const withEmotes = (emotes: object[], profile: object = {}) =>
        writeFile(
          defaultProfileFile,
          JSON.stringify({ ...defaultProfile, ...profile, emotes }),
        );
      const ids = (res: { data?: { id: string }[] }) =>
        res.data?.map((e) => e.id);

      it("keeps 300 unused emotes per platform, and every one a row uses", async () => {
        const used = Array.from({ length: 20 }, (_, n) => `u${n}`);
        const twitch = ["twitch:1", "twitch:2"].map(saved);
        await withEmotes([...used.map(saved), ...unused(300), ...twitch], {
          alerts: {
            ...defaultProfile.alerts,
            items: [
              {
                id: "a",
                enabled: true,
                trigger: emoteTrigger(...used.slice(0, 10)),
                also_triggers: [emoteTrigger(...used.slice(10, 15))],
                sound: { name: "Ding", file: "ding.mp3" },
                volume: 100,
              },
            ],
          },
          games: {
            ...defaultProfile.games,
            actions: [
              {
                id: "g",
                enabled: true,
                trigger: emoteTrigger(...used.slice(15)),
                steps: [],
              },
            ],
          },
        });
        const store = await init();

        const res = await store.recordEmotes([emote("new")]);

        expect(ids(res)).toEqual([
          ...used,
          ...unused(300)
            .slice(1)
            .map((e) => e.id),
          "twitch:1",
          "twitch:2",
          "new",
        ]);
        expect((await readJSON(defaultProfileFile)).emotes).toEqual(res.data);
      });

      it("keeps the emotes a Studio group, counter or emote element uses", async () => {
        const studioIds = ["g", "c", "el", "also"];
        await withEmotes([...studioIds.map(saved), ...unused(300)]);
        const store = await init();
        await store.addStudioOverlay(
          "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f",
          "Main",
          StudioOverlaySchema.parse({
            id: "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f",
            counters: [{ name: "hearts", trigger: emoteTrigger("c") }],
            items: [
              StudioGroupSchema.parse({
                kind: "group",
                id: "group",
                trigger: emoteTrigger("g"),
                elements: [
                  StudioElementSchema.parse({
                    id: "emote",
                    kind: "emote",
                    x: 0,
                    y: 0,
                    width: 100,
                    height: 100,
                    emote: saved("el"),
                    also_triggers: [emoteTrigger("also")],
                  }),
                ],
              }),
            ],
          }),
        );

        const res = await store.recordEmotes([emote("new")]);

        expect(ids(res)?.slice(0, 4)).toEqual(studioIds);
        expect(ids(res)).not.toContain("n0");
        expect(ids(res)).toHaveLength(304);
      });

      it("drops the emote seen longest ago, not one seen again this run", async () => {
        await withEmotes(unused(300));
        const store = await init();

        expect(await store.recordEmotes([emote("n0")])).toEqual({
          success: true,
        });
        const res = await store.recordEmotes([emote("new")]);

        expect(ids(res)).toContain("n0");
        expect(ids(res)).not.toContain("n1");
        expect(ids(res)).toHaveLength(300);
      });
    });
  });

  describe("sounds and media", () => {
    const sound = { name: "Ding", file: "ding.mp3" };
    const picture = { name: "Party", file: "party.png" };

    it("adds a sound file once and removes it", async () => {
      const store = await init();

      await store.addFiles("sounds", [sound]);
      await store.addFiles("sounds", [{ ...sound, name: "Other name" }]);
      expect(store.getSounds()).toEqual([sound]);

      await store.removeFile("sounds", "ding.mp3");
      expect(store.getSounds()).toEqual([]);
    });

    it("saves a sound again when it's added again after a failed save", async () => {
      const store = await init();
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      expect(await store.addFiles("sounds", [sound])).toBe(false);
      expect(await store.addFiles("sounds", [sound])).toBe(true);
      expect((await readJSON(storeFile)).settings.sounds).toEqual([sound]);
    });

    it.each([
      ["sounds", "getSounds"],
      ["media", "getMedia"],
    ] as const)(
      "adds a batch of %s with one save, listing each file once",
      async (library, get) => {
        const store = await init();
        await store.addFiles(library, [sound]);
        const save = vi.spyOn(json, "saveFile");
        const batch = [
          sound,
          { name: "A", file: "a.mp3" },
          { name: "B", file: "b.mp3" },
          { name: "A again", file: "a.mp3" },
        ];

        expect(await store.addFiles(library, batch)).toBe(true);

        expect(save).toHaveBeenCalledOnce();
        const expected = [sound, batch[1], batch[2]];
        expect(store[get]()).toEqual(expected);
        expect((await readJSON(storeFile)).settings[library]).toEqual(expected);
      },
    );

    it("saves once for a batch with nothing new, and again after a failed save", async () => {
      const store = await init();
      await store.addFiles("sounds", [sound]);
      const save = vi.spyOn(json, "saveFile");

      expect(await store.addFiles("sounds", [sound, sound])).toBe(true);
      expect(save).toHaveBeenCalledOnce();

      save.mockResolvedValueOnce(false);
      const other = { name: "Other", file: "other.mp3" };
      expect(await store.addFiles("sounds", [other])).toBe(false);
      expect(store.getSounds()).toEqual([sound, other]);
      expect(await store.addFiles("sounds", [])).toBe(true);
      expect((await readJSON(storeFile)).settings.sounds).toEqual([
        sound,
        other,
      ]);
    });

    it("takes a deleted file off the alerts of every profile", async () => {
      const store = await init();
      const alert = (id: string, patch: Partial<Alert> = {}): Alert => ({
        id,
        name: id,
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
        sound: { ...sound, start: 0, end: null },
        tts: null,
        media: {
          ...picture,
          duration: 5,
          volume: 100,
          start: 0,
          end: null,
        },
        volume: 100,
        ...patch,
      });
      const withAlerts = (...items: Alert[]) => ({
        alerts: { ...defaultProfile.alerts, items },
      });
      await store.updateProfileData(withAlerts(alert("a")));
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");
      await store.updateProfileData(
        withAlerts(alert("b"), alert("c", { sound: null })),
      );
      const stream = join(paths.folders.profilesFolder, "stream.json");

      expect(await store.removeFromAlerts("sound", "ding.mp3")).toBe(true);

      // The active profile, in memory and on disk, and another one
      const sounds = (items: { sound: unknown }[]) => items.map((a) => a.sound);
      expect(sounds((await store.getProfileData())!.alerts.items)).toEqual([
        null,
        null,
      ]);
      expect(sounds((await readJSON(stream)).alerts.items)).toEqual([
        null,
        null,
      ]);
      const other = (await readJSON(defaultProfileFile)).alerts.items[0];
      expect(other.sound).toBeNull();
      expect(other.media).toEqual({
        ...picture,
        duration: 5,
        volume: 100,
        start: 0,
        end: null,
      });

      expect(await store.removeFromAlerts("media", "party.png")).toBe(true);
      expect(
        (await store.getProfileData())!.alerts.items.map((a) => a.media),
      ).toEqual([null, null]);
      expect(
        (await readJSON(defaultProfileFile)).alerts.items[0].media,
      ).toBeNull();
    });

    const alert = (id: string): Alert => ({
      id,
      name: id,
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
      sound: { ...sound, start: 0, end: null },
      tts: null,
      media: null,
      volume: 100,
    });
    const withAlerts = (...items: Alert[]) => ({
      alerts: { ...defaultProfile.alerts, items },
    });

    it("keeps an alerts update still writing when it takes a file off", async () => {
      const store = await init();
      await store.updateProfileData(withAlerts(alert("a")));

      const saving = store.updateProfileData(
        withAlerts(alert("a"), alert("b")),
      );
      expect(await store.removeFromAlerts("sound", "ding.mp3")).toBe(true);
      expect(await saving).toBe(true);

      const { items } = (await readJSON(defaultProfileFile)).alerts;
      expect(items.map((a: Alert) => [a.id, a.sound])).toEqual([
        ["a", null],
        ["b", null],
      ]);
    });

    it("keeps an alerts update that starts while it waits for another", async () => {
      const store = await init();
      await store.updateProfileData(withAlerts(alert("a"), alert("b")));

      const saving = store.updateProfileData({
        connector: { username: "streamer" },
      });
      const sweep = store.removeFromAlerts("sound", "ding.mp3");
      await new Promise((resolve) => setImmediate(resolve));
      const editing = store.updateProfileData(
        withAlerts({ ...alert("a"), name: "New name" }, alert("b")),
      );
      expect(await Promise.all([saving, sweep, editing])).toEqual([
        true,
        true,
        true,
      ]);

      const { items } = (await readJSON(defaultProfileFile)).alerts;
      expect(items.map((a: Alert) => [a.name, a.sound])).toEqual([
        ["New name", null],
        ["b", null],
      ]);
    });

    it("adds a media file once and removes it", async () => {
      const store = await init();

      await store.addFiles("media", [picture]);
      await store.addFiles("media", [{ ...picture, name: "Other name" }]);
      expect((await init()).getMedia()).toEqual([picture]);

      await store.removeFile("media", "party.png");
      expect(store.getMedia()).toEqual([]);
    });
  });

  describe("Minecraft pictures", () => {
    const tnt = { name: "TNT", file: "tnt.png" };
    const creeper = { name: "Creeper", file: "creeper.png" };
    const gameAction = (id: string, image: typeof tnt | null): GameAction => ({
      id,
      enabled: true,
      edition: "bedrock",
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
      likes_every: 100,
      steps: [],
      overlay: {
        show: true,
        image,
        picture: null,
        event: "",
        name: "Boom",
        column: 1,
      },
    });
    const withActions = (...actions: GameAction[]) => ({
      games: { ...defaultProfile.games, actions },
    });
    const images = (profile: { games: { actions: GameAction[] } }) =>
      profile.games.actions.map((a) => a.overlay.image);

    it("adds a picture once and removes it", async () => {
      const store = await init();

      await store.addFiles("minecraftPictures", [tnt]);
      await store.addFiles("minecraftPictures", [
        { ...tnt, name: "Other name" },
        tnt,
      ]);
      expect((await init()).getMinecraftPictures()).toEqual([tnt]);

      await store.removeFile("minecraftPictures", "tnt.png");
      expect(store.getMinecraftPictures()).toEqual([]);
    });

    it("recovers the library when the store is rebuilt", async () => {
      const folder = paths.folders.minecraftFolder;
      for (const file of ["tnt.png", "zombie.gif", "clip.mp4"]) {
        await writeFile(join(folder, file), "picture");
      }
      await writeFile(
        defaultProfileFile,
        JSON.stringify({
          ...defaultProfile,
          ...withActions(gameAction("a", tnt)),
        }),
      );
      await writeFile(storeFile, "{ oops");

      const store = await init();

      expect(store.getMinecraftPictures()).toEqual([
        tnt,
        { name: "Recovered picture 1", file: "zombie.gif" },
      ]);
    });

    it("takes a deleted picture off the actions of every profile", async () => {
      const store = await init();
      await store.updateProfileData(
        withActions(gameAction("a", tnt), gameAction("b", creeper)),
      );
      await store.createNewProfile("Stream");
      await store.updateActiveProfile("stream.json");
      await store.updateProfileData(withActions(gameAction("c", tnt)));
      const stream = join(paths.folders.profilesFolder, "stream.json");

      expect(await store.removeFromGames("tnt.png")).toBe(true);

      // The active profile, in memory and on disk, and another one
      expect(images((await store.getProfileData())!)).toEqual([null]);
      expect(images(await readJSON(stream))).toEqual([null]);
      expect(images(await readJSON(defaultProfileFile))).toEqual([
        null,
        creeper,
      ]);
    });

    it("takes it off the profile it read when a switch lands mid-sweep", async () => {
      const store = await init();
      await store.updateProfileData(withActions(gameAction("a", tnt)));
      await store.createNewProfile("Stream");
      await store.updateProfileData(
        withActions(gameAction("b", tnt)),
        "stream.json",
      );
      const read = store.getProfileData.bind(store);
      vi.spyOn(store, "getProfileData").mockImplementationOnce(
        async (options) => {
          await store.updateActiveProfile("stream.json");
          return read(options);
        },
      );

      expect(await store.removeFromGames("tnt.png")).toBe(true);

      const stream = join(paths.folders.profilesFolder, "stream.json");
      expect(images(await readJSON(defaultProfileFile))).toEqual([null]);
      expect(images(await readJSON(stream))).toEqual([null]);
      expect(images((await store.getProfileData())!)).toEqual([null]);
    });

    it("says so when a profile that has the picture can't be saved", async () => {
      const store = await init();
      await store.updateProfileData(withActions(gameAction("a", tnt)));
      vi.spyOn(json, "updateFile").mockResolvedValue({
        success: false,
        data: null,
      });

      expect(await store.removeFromGames("tnt.png")).toBe(false);
      // A profile without it saves nothing
      expect(await store.removeFromGames("creeper.png")).toBe(true);
    });

    it("says so when another profile can't be read, but not when it's broken", async () => {
      vi.spyOn(Logger, "error");
      const store = await init();
      const stream = join(paths.folders.profilesFolder, "stream.json");
      await store.createNewProfile("Stream");
      await store.updateProfileData(
        withActions(gameAction("a", tnt)),
        "stream.json",
      );
      busy.add(stream);

      expect(await store.removeFromGames("tnt.png")).toBe(false);
      expect(images(await readJSON(stream))).toEqual([tnt]);

      await writeFile(stream, "{ oops");
      expect(await store.removeFromGames("tnt.png")).toBe(true);
    });

    it("says so when the active profile can't be read, but not when it's broken", async () => {
      vi.spyOn(Logger, "error");
      await (await init()).updateProfileData(withActions(gameAction("a", tnt)));
      // Nothing in memory, so the sweep reads the file
      const store = await init();
      held.add(defaultProfileFile);

      expect(await store.removeFromGames("tnt.png")).toBe(false);
      held.clear();
      expect(images(await readJSON(defaultProfileFile))).toEqual([tnt]);

      await writeFile(defaultProfileFile, "{ oops");
      expect(await store.removeFromGames("tnt.png")).toBe(true);
    });

    it("still cleans the other profiles after one it can't read", async () => {
      vi.spyOn(Logger, "error");
      const first = await init();
      await first.createNewProfile("Stream");
      await first.updateProfileData(
        withActions(gameAction("a", tnt)),
        "stream.json",
      );
      // Nothing in memory, so the sweep reads the held file first
      const store = await init();
      held.add(defaultProfileFile);

      expect(await store.removeFromGames("tnt.png")).toBe(false);
      const stream = join(paths.folders.profilesFolder, "stream.json");
      expect(images(await readJSON(stream))).toEqual([null]);
    });
  });

  describe("test overlays", () => {
    it("saves and removes test overlays", async () => {
      const store = await init();
      const overlay = { id: "a", name: "Dev" };

      await store.addTestOverlay(overlay);
      expect((await init()).getSettings().testOverlays).toEqual([overlay]);

      await store.removeTestOverlay("a");
      expect((await init()).getSettings().testOverlays).toEqual([]);
    });
  });

  describe("studio", () => {
    const id = "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f";
    const other = "7a2e3d2f-5c6b-4d4e-8f9a-1b2c3d4e5f60";
    const media = (elementId: string, file: string) =>
      StudioElementSchema.parse({
        id: elementId,
        kind: "media",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        file,
        name: "Confetti",
      });
    const group = (groupId: string, ...elements: ReturnType<typeof media>[]) =>
      StudioGroupSchema.parse({ kind: "group", id: groupId, elements });

    it("adds an empty Portrait overlay and reads it back", async () => {
      const store = await init();

      expect(await store.addStudioOverlay(id, "Overlay 1")).toBe(true);

      const added = {
        id,
        name: "Overlay 1",
        size: "portrait",
        both_views: false,
        sound_view: "both",
        rulers: false,
        other_guides: { x: [], y: [], locked: false },
        guides: { x: [], y: [], locked: false },
        counters: [],
        items: [],
      };
      expect(store.getStudio()).toEqual([added]);
      expect((await init()).getStudio()).toEqual([added]);
    });

    it("shows a clone its original's alerts in their boxes, each profile's picks its own", async () => {
      const store = await init();
      await store.createNewProfile("Stream");
      await store.addStudioOverlay(id, "Main");
      const box = (elementId: string, profiles = {}) =>
        StudioElementSchema.parse({
          ...media(elementId, ""),
          kind: "overlay",
          source: { type: "alert", id: "first", profiles },
        });
      await store.saveStudioOverlay({
        ...store.getStudio()[0],
        items: [
          group("L1", box("picked", { "stream.json": "gifts" })),
          // Stream picked none here, and a deleted profile's file is free again
          box("first", { "copy.json": "old" }),
          media("m", "confetti.gif"),
        ],
      });
      const sources = (from: StoreManagerService) =>
        studioElements(from.getStudio()[0]).map(
          (e) => e.kind === "overlay" && e.source,
        );

      await store.cloneProfile("stream.json", "Copy");

      const cloned = [
        {
          type: "alert",
          id: "first",
          profiles: { "stream.json": "gifts", "copy.json": "gifts" },
        },
        { type: "alert", id: "first", profiles: { "copy.json": "first" } },
        false,
      ];
      expect(sources(store)).toEqual(cloned);
      expect(sources(await init())).toEqual(cloned);
    });

    it("adds a copy of an overlay with everything it holds", async () => {
      const store = await init();
      const source = StudioOverlaySchema.parse({
        id,
        name: "Main",
        size: "landscape",
        rulers: true,
        guides: { x: [10], y: [20], locked: true },
        items: [group("L1", media("m", "confetti.gif"))],
      });

      expect(await store.addStudioOverlay(other, "Main copy", source)).toBe(
        true,
      );

      const copy = { ...source, id: other, name: "Main copy" };
      expect(store.getStudio()).toEqual([copy]);
      expect((await init()).getStudio()).toEqual([copy]);
    });

    it("refuses an id that isn't a UUID or is taken", async () => {
      const store = await init();
      await store.addStudioOverlay(id, "Overlay 1");

      await expect(store.addStudioOverlay("../x", "Bad")).rejects.toThrow();
      expect(await store.addStudioOverlay(id, "Again")).toBeNull();
      expect(store.getStudio().map((o) => o.name)).toEqual(["Overlay 1"]);
    });

    it("saves an overlay in its place, and refuses one it doesn't hold", async () => {
      const store = await init();
      await store.addStudioOverlay(id, "One");
      await store.addStudioOverlay(other, "Two");
      const saved = StudioOverlaySchema.parse({
        id,
        name: "Main",
        size: "landscape",
        items: [group("L1", media("a", "c0ffee.png")), media("d", "tea.png")],
      });

      expect(await store.saveStudioOverlay(saved)).toBe(true);
      expect(
        await store.saveStudioOverlay({ ...saved, id: randomUUID() }),
      ).toBeNull();

      expect((await init()).getStudio()).toEqual([
        saved,
        StudioOverlaySchema.parse({ id: other, name: "Two" }),
      ]);
    });

    it("refuses an overlay the schema refuses, before memory changes", async () => {
      const store = await init();
      await store.addStudioOverlay(id, "One");

      await expect(
        store.saveStudioOverlay({
          id,
          name: "One",
          items: [{ kind: "group", id: "L1", elements: [{ kind: "x" }] }],
        }),
      ).rejects.toThrow();

      expect(store.getStudio()[0].items).toEqual([]);
      // Later saves still pass the store's schema
      expect(await store.updateSettings({ tray: { enabled: false } })).toBe(
        true,
      );
    });

    it("says when the store file wasn't written, keeping the change", async () => {
      const store = await init();
      vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

      expect(await store.addStudioOverlay(id, "One")).toBe(false);
      expect(store.getStudio()).toHaveLength(1);
    });

    it("removes an overlay, and refuses one it doesn't hold", async () => {
      const store = await init();
      await store.addStudioOverlay(id, "One");

      expect(await store.removeStudioOverlay(other)).toBeNull();
      expect(await store.removeStudioOverlay(id)).toBe(true);
      expect((await init()).getStudio()).toEqual([]);
    });

    it("takes a deleted media file off every element, in a group or not, keeping them", async () => {
      const store = await init();
      await store.addStudioOverlay(id, "One");
      await store.saveStudioOverlay({
        id,
        name: "One",
        items: [
          group("L1", media("a", "c0ffee.png"), media("b", "tea.png")),
          group("L2", media("c", "c0ffee.png")),
          media("d", "c0ffee.png"),
        ],
      });

      expect(await store.removeFromStudio("media", "c0ffee.png")).toBe(true);

      expect((await init()).getStudio()[0].items).toMatchObject([
        {
          elements: [
            { id: "a", file: "", name: "" },
            { id: "b", file: "tea.png", name: "Confetti" },
          ],
        },
        { elements: [{ id: "c", file: "", name: "" }] },
        { id: "d", file: "", name: "" },
      ]);
    });

    it("takes a deleted sound off every sound element, keeping its message", async () => {
      const store = await init();
      const sound = (elementId: string, file: string, message = "") =>
        StudioElementSchema.parse({
          id: elementId,
          kind: "sound",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          sound: { name: "Boom", file },
          tts: message
            ? {
                voice: { engine: "edge", name: "Aria", lang: "en-US" },
                message,
                speed: 1,
                pitch: 1,
              }
            : null,
        });
      await store.addStudioOverlay(id, "One");
      await store.saveStudioOverlay({
        id,
        name: "One",
        items: [
          group("L1", sound("a", "boom.mp3"), sound("b", "tada.mp3")),
          sound("c", "boom.mp3", "Hi"),
          // A media file of the same name stays
          media("d", "boom.mp3"),
        ],
      });

      expect(await store.removeFromStudio("sound", "boom.mp3")).toBe(true);

      expect((await init()).getStudio()[0].items).toMatchObject([
        {
          elements: [
            { id: "a", sound: null },
            { id: "b", sound: { file: "tada.mp3" } },
          ],
        },
        { id: "c", sound: null, tts: { message: "Hi" } },
        { id: "d", file: "boom.mp3" },
      ]);
    });

    it("saves nothing when no element has the file", async () => {
      const store = await init();
      const save = vi.spyOn(json, "saveFile");

      expect(await store.removeFromStudio("media", "c0ffee.png")).toBe(true);
      expect(save).not.toHaveBeenCalled();
    });

    it("reads the live stats without a copy", async () => {
      const store = await init();

      store.updateLiveStats({ likes: 12, viewers: 3 });

      expect(store.getLiveStats()).toMatchObject({ likes: 12, viewers: 3 });
    });
  });
});
