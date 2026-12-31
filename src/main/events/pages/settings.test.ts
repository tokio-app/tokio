import { EVENT_SPRITES } from "@/common/games/sprites";
import {
  PollsSettingsSchema,
  Profile,
  StudioOverlay,
  TimerProfileSchema,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  AppEventsMap,
  FEEDBACK_CODES,
  Platform,
  TOKIO_EVENTS,
  VoiceEngine,
} from "@/common/types";
import {
  defaultProfile as baseProfile,
  GAMES_PATH,
  SERVER_PORT,
} from "@/common/util";
import Logger from "@/logger";
import { ConnectorService } from "@/services/connector";
import { JSONManagerService } from "@/services/json";
import { PathManagerService } from "@/services/path";
import { ServerService } from "@/services/server";
import { StoreManagerService } from "@/services/store";
import { TranslationService } from "@/services/translation";
import { TranslationError } from "@/services/translation/common";
import type { DeviceCode, PlatformAccount } from "@/services/connector/common";
import { TTSService } from "@/services/tts";
import { language } from "@/helper/i18n";
import { applyStoredShortcuts } from "@/helper/shortcuts";
import { app, dialog, globalShortcut, shell } from "@test/electron";
import { createHandler } from "@test/handler";
import { strFromU8, unzipSync } from "fflate";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import settings from "./settings";

// Runs a handler and returns everything it sent, in order
async function run<E extends APP_EVENTS>(
  h: ReturnType<typeof createHandler>,
  event: E,
  data: AppEventsMap[E],
) {
  await h.invoke(settings, event, data);
  return h.sent();
}

const notice = (fields: object) => ["notice", expect.objectContaining(fields)];

const defaultProfile = { name: "Default", file: "default.json" };
const streamProfile = { name: "Stream", file: "stream.json" };
const appSettings = { activeProfile: defaultProfile };

// A profile's games: one Follow action named after it, for the games overlay
const gamesOf = ({
  name,
}: {
  name: string;
}): Pick<Profile, "emotes" | "games"> => ({
  emotes: [],
  games: {
    ...baseProfile.games,
    actions: [
      {
        id: name,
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
          image: null,
          picture: null,
          event: "",
          name: `${name}'s action`,
          column: 1,
        },
      },
    ],
  },
});

// A store with the Default and Stream profiles. The profiles it creates or
// clones join the list, unless it's told to answer `fail`: null when it
// can't write the profile, "unsaved" when it can't save the list.
function profileStore({ fail }: { fail?: null | "unsaved" } = {}) {
  const profiles = [defaultProfile, streamProfile];
  // Named as the store names a new profile's file
  const add = (name: string) => {
    if (fail !== undefined) return fail;
    const profile = {
      file: `${name.toLowerCase().replace(/ /g, "-")}.json`,
      name,
    };
    profiles.push(profile);
    return profile;
  };
  return {
    getSettings: () => appSettings,
    getProfiles: () => [...profiles],
    getStudio: (): StudioOverlay[] => [],
    createNewProfile: vi.fn(async (name: string) => add(name)),
    cloneProfile: vi.fn(async (_ref: string, name: string) => add(name)),
    renameProfile: vi.fn(async (file: string, name: string) => {
      if (fail !== undefined) return fail;
      const index = profiles.findIndex((p) => p.file === file);
      profiles[index] = { file, name };
      return "renamed" as const;
    }),
  };
}

describe("settings events", () => {
  describe("GET_SETTINGS", () => {
    it("replies the settings and the profiles", async () => {
      const h = createHandler({ storeManagerService: profileStore() });

      await h.invoke(settings, APP_EVENTS.GET_SETTINGS);

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: {
            settings: appSettings,
            profiles: [defaultProfile, streamProfile],
          },
          taken: [],
        },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("says which shortcuts another app took, at startup too", async () => {
      globalShortcut.take("F9");
      const store = {
        ...profileStore(),
        getSettings: () => ({
          ...appSettings,
          shortcuts: { pause: "F9" },
        }),
      };
      const h = createHandler({ storeManagerService: store });
      applyStoredShortcuts(h.handler);

      await h.invoke(settings, APP_EVENTS.GET_SETTINGS);

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        expect.objectContaining({ success: true, taken: ["pause"] }),
      ]);
    });

    it("replies and notifies when the settings can't be read", async () => {
      const h = createHandler({
        storeManagerService: {
          getSettings: () => {
            throw new Error("not initialized");
          },
        },
      });

      await h.invoke(settings, APP_EVENTS.GET_SETTINGS);

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_LOAD_FAILED,
        message: "Unable to load the settings.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });
  });

  describe("CREATE_PROFILE", () => {
    it("creates the profile, then sends the new settings and a notice", async () => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      const log = await run(h, APP_EVENTS.CREATE_PROFILE, {
        name: "Chill Stream",
      });

      expect(store.createNewProfile).toHaveBeenCalledExactlyOnceWith(
        "Chill Stream",
      );
      expect(log).toEqual([
        [APP_EVENTS_RESPONSE.CREATE_PROFILE, { success: true }],
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          {
            success: true,
            data: {
              settings: appSettings,
              profiles: [
                defaultProfile,
                streamProfile,
                expect.objectContaining({ name: "Chill Stream" }),
              ],
            },
          },
        ],
        notice({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_CREATED,
          message: 'Profile "Chill Stream" created.',
        }),
      ]);
    });

    it("replies and notifies when the store doesn't create it", async () => {
      const h = createHandler({
        storeManagerService: profileStore({ fail: null }),
      });

      await h.invoke(settings, APP_EVENTS.CREATE_PROFILE, { name: "Chill" });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_CREATE_FAILED,
        message: "Unable to create the profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.CREATE_PROFILE)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });

    it.each(["stream", "Default", "  Stream  "])(
      'refuses "%s", a name another profile has',
      async (name) => {
        const store = profileStore();
        const h = createHandler({ storeManagerService: store });

        await h.invoke(settings, APP_EVENTS.CREATE_PROFILE, { name });

        const message = `A profile named "${name.trim()}" already exists.`;
        expect(store.createNewProfile).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.CREATE_PROFILE)).toEqual([
          { success: false, error: expect.objectContaining({ message }) },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "warning", message }),
        ]);
      },
    );

    it.each(["ab", "  a  "])('refuses "%s", a name too short', async (name) => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      await h.invoke(settings, APP_EVENTS.CREATE_PROFILE, { name });

      const message = "A profile name needs at least 3 characters.";
      expect(store.createNewProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.CREATE_PROFILE)).toEqual([
        {
          success: false,
          error: { code: FEEDBACK_CODES.PROFILE_NAME_INVALID, message },
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "warning", message }),
      ]);
    });
  });

  describe.each([
    {
      event: APP_EVENTS.CREATE_PROFILE,
      response: APP_EVENTS_RESPONSE.CREATE_PROFILE,
    },
    {
      event: APP_EVENTS.CLONE_PROFILE,
      response: APP_EVENTS_RESPONSE.CLONE_PROFILE,
    },
  ] as const)("$event", ({ event, response }) => {
    it("sends the profiles main holds when the list can't be saved", async () => {
      const h = createHandler({
        storeManagerService: profileStore({ fail: "unsaved" }),
      });

      await h.invoke(settings, event, { name: "Chill", ref: "stream.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: {
            settings: appSettings,
            profiles: [defaultProfile, streamProfile],
          },
        },
      ]);
      expect(h.replies(response)).toEqual([
        expect.objectContaining({ success: false }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("CLONE_PROFILE", () => {
    it("clones the profile, then sends the new settings, Overlay Studio's overlays and a notice", async () => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      const log = await run(h, APP_EVENTS.CLONE_PROFILE, {
        name: "Chill Stream",
        ref: "stream.json",
      });

      expect(store.cloneProfile).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
        "Chill Stream",
      );
      expect(log).toEqual([
        [APP_EVENTS_RESPONSE.CLONE_PROFILE, { success: true }],
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          {
            success: true,
            data: {
              settings: appSettings,
              profiles: [
                defaultProfile,
                streamProfile,
                expect.objectContaining({ name: "Chill Stream" }),
              ],
            },
          },
        ],
        // The clone's alerts are in them, for an editor left open
        [APP_EVENTS_RESPONSE.STUDIO, { success: true, data: [] }],
        notice({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_CLONED,
          message: 'Profile "Chill Stream" cloned.',
        }),
      ]);
    });

    it("replies and notifies when the store doesn't clone it", async () => {
      const h = createHandler({
        storeManagerService: profileStore({ fail: null }),
      });

      await h.invoke(settings, APP_EVENTS.CLONE_PROFILE, {
        name: "Chill",
        ref: "missing.json",
      });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_CLONE_FAILED,
        message: "Unable to clone the profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.CLONE_PROFILE)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });

    it.each(["stream", "Default", "  Stream  "])(
      'refuses "%s", a name another profile has',
      async (name) => {
        const store = profileStore();
        const h = createHandler({ storeManagerService: store });

        await h.invoke(settings, APP_EVENTS.CLONE_PROFILE, {
          name,
          ref: "default.json",
        });

        const message = `A profile named "${name.trim()}" already exists.`;
        expect(store.cloneProfile).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.CLONE_PROFILE)).toEqual([
          { success: false, error: expect.objectContaining({ message }) },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "warning", message }),
        ]);
      },
    );

    it.each(["ab", "  a  "])('refuses "%s", a name too short', async (name) => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      await h.invoke(settings, APP_EVENTS.CLONE_PROFILE, {
        name,
        ref: "default.json",
      });

      const message = "A profile name needs at least 3 characters.";
      expect(store.cloneProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.CLONE_PROFILE)).toEqual([
        {
          success: false,
          error: { code: FEEDBACK_CODES.PROFILE_NAME_INVALID, message },
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "warning", message }),
      ]);
    });
  });

  describe("RENAME_PROFILE", () => {
    // Stream isn't the active profile: the file sent is the one renamed
    it("renames the profile in its file, then sends the settings and a notice", async () => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      const log = await run(h, APP_EVENTS.RENAME_PROFILE, {
        file: "stream.json",
        name: "  Night stream ",
      });

      expect(store.renameProfile).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
        "Night stream",
      );
      expect(log).toEqual([
        [
          APP_EVENTS_RESPONSE.RENAME_PROFILE,
          { success: true, file: "stream.json" },
        ],
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          {
            success: true,
            data: {
              settings: appSettings,
              profiles: [
                defaultProfile,
                { file: "stream.json", name: "Night stream" },
              ],
            },
          },
        ],
        notice({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_RENAMED,
          message: 'Profile renamed to "Night stream".',
        }),
      ]);
    });

    it("takes its own name in another case", async () => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      await h.invoke(settings, APP_EVENTS.RENAME_PROFILE, {
        file: "default.json",
        name: "DEFAULT",
      });

      expect(store.renameProfile).toHaveBeenCalledWith(
        "default.json",
        "DEFAULT",
      );
      expect(h.replies(APP_EVENTS_RESPONSE.RENAME_PROFILE)).toEqual([
        { success: true, file: "default.json" },
      ]);
    });

    it("saves and tells nothing for the same name once trimmed", async () => {
      const store = profileStore();
      const h = createHandler({ storeManagerService: store });

      const log = await run(h, APP_EVENTS.RENAME_PROFILE, {
        file: "default.json",
        name: " Default ",
      });

      expect(store.renameProfile).not.toHaveBeenCalled();
      expect(log).toEqual([
        [
          APP_EVENTS_RESPONSE.RENAME_PROFILE,
          { success: true, file: "default.json" },
        ],
      ]);
    });

    it.each([
      ["stream", FEEDBACK_CODES.PROFILE_EXISTS, 'A profile named "stream"'],
      ["  ab ", FEEDBACK_CODES.PROFILE_NAME_INVALID, "at least 3 characters"],
    ])(
      'refuses "%s", keeping the file in the reply',
      async (name, code, text) => {
        const store = profileStore();
        const h = createHandler({ storeManagerService: store });

        await h.invoke(settings, APP_EVENTS.RENAME_PROFILE, {
          file: "default.json",
          name,
        });

        expect(store.renameProfile).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.RENAME_PROFILE)).toEqual([
          {
            success: false,
            file: "default.json",
            error: { code, message: expect.stringContaining(text) },
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "warning", code }),
        ]);
      },
    );

    it("replies and notifies when the store doesn't rename it", async () => {
      const h = createHandler({
        storeManagerService: profileStore({ fail: null }),
      });

      await h.invoke(settings, APP_EVENTS.RENAME_PROFILE, {
        file: "stream.json",
        name: "Night",
      });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_RENAME_FAILED,
        message: "Unable to rename the profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.RENAME_PROFILE)).toEqual([
        { success: false, file: "stream.json", error: failure },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });

    it("sends the profiles main holds when the store can't be saved", async () => {
      const h = createHandler({
        storeManagerService: profileStore({ fail: "unsaved" }),
      });

      await h.invoke(settings, APP_EVENTS.RENAME_PROFILE, {
        file: "stream.json",
        name: "Night",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: {
            settings: appSettings,
            profiles: [defaultProfile, streamProfile],
          },
        },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.RENAME_PROFILE)).toEqual([
        expect.objectContaining({ success: false, file: "stream.json" }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("DELETE_PROFILE", () => {
    const deleting = (
      res: "deleted" | "leftovers" | "unsaved" | null = "deleted",
    ) => {
      const store = profileStore();
      const profiles = [defaultProfile, streamProfile];
      return {
        ...store,
        getProfiles: () => [...profiles],
        deleteProfile: vi.fn(async (file: string) => {
          if (res === "deleted" || res === "leftovers") {
            profiles.splice(
              profiles.findIndex((p) => p.file === file),
              1,
            );
          }
          return res;
        }),
      };
    };

    it("deletes the profile, then sends the settings and a notice", async () => {
      const store = deleting();
      const h = createHandler({ storeManagerService: store });

      const log = await run(h, APP_EVENTS.DELETE_PROFILE, {
        file: "stream.json",
      });

      expect(store.deleteProfile).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
      );
      expect(log).toEqual([
        [
          APP_EVENTS_RESPONSE.DELETE_PROFILE,
          { success: true, file: "stream.json" },
        ],
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          {
            success: true,
            data: { settings: appSettings, profiles: [defaultProfile] },
          },
        ],
        notice({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_DELETED,
          message: 'Profile "Stream" deleted.',
        }),
      ]);
    });

    it("warns in place of the notice when some of its files stayed", async () => {
      const h = createHandler({ storeManagerService: deleting("leftovers") });

      await h.invoke(settings, APP_EVENTS.DELETE_PROFILE, {
        file: "stream.json",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.DELETE_PROFILE)).toEqual([
        { success: true, file: "stream.json", leftovers: true },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: { settings: appSettings, profiles: [defaultProfile] },
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.PROFILE_FILES_DELETE_FAILED,
          message:
            'Profile "Stream" deleted, but some of its files are still on disk. To report it, export the logs in Settings → Logs.',
        }),
      ]);
    });

    it("refuses the active profile, with a warning", async () => {
      const store = deleting();
      const h = createHandler({ storeManagerService: store });

      await h.invoke(settings, APP_EVENTS.DELETE_PROFILE, {
        file: "default.json",
      });

      expect(store.deleteProfile).not.toHaveBeenCalled();
      const error = {
        code: FEEDBACK_CODES.PROFILE_DELETE_FAILED,
        message: "Switch to another profile before deleting this one.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.DELETE_PROFILE)).toEqual([
        { success: false, file: "default.json", error },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "warning", ...error }),
      ]);
    });

    it.each([
      ["one it doesn't list", "missing.json", deleting()],
      ["one the store doesn't delete", "stream.json", deleting(null)],
    ])("replies and notifies for %s", async (_, file, store) => {
      const h = createHandler({ storeManagerService: store });

      await h.invoke(settings, APP_EVENTS.DELETE_PROFILE, { file });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_DELETE_FAILED,
        message: "Unable to delete the profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.DELETE_PROFILE)).toEqual([
        { success: false, file, error: failure },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });

    it("sends the profiles main holds when the store can't be saved", async () => {
      const h = createHandler({ storeManagerService: deleting("unsaved") });

      await h.invoke(settings, APP_EVENTS.DELETE_PROFILE, {
        file: "stream.json",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: {
            settings: appSettings,
            profiles: [defaultProfile, streamProfile],
          },
        },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.DELETE_PROFILE)).toEqual([
        expect.objectContaining({ success: false, file: "stream.json" }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("SET_PROFILE", () => {
    const timer = TimerProfileSchema.parse({
      status: "paused",
      remaining: 90_000,
    });
    const polls = PollsSettingsSchema.parse({
      poll: { question: "Which game next?" },
    });
    const setup = ({
      connected = false,
      missing = false,
      unsaved = false,
      timerSaved = true,
      fansSaved = true,
      winnersSaved = true,
      historySaved = true,
      fansLoaded = true,
      historyLoaded = true,
      winnersLoaded = true,
      // The switched-to profile's: TikTok asks for its gifts
      platforms = ["twitch"] as Platform[],
    } = {}) => {
      const profiles = [defaultProfile, streamProfile];
      let active = defaultProfile;
      const storeManagerService = {
        updateActiveProfile: vi.fn(async (file: string) => {
          if (unsaved) return "unsaved";
          const profile = profiles.find((p) => p.file === file);
          if (profile) active = profile;
          return profile ? "switched" : "missing";
        }),
        getProfileData: vi.fn(async () =>
          missing
            ? null
            : {
                name: active.name,
                timer,
                polls,
                platforms,
                ...gamesOf(active),
              },
        ),
        getProfiles: () => profiles,
        getSettings: () => ({ activeProfile: active }),
        deleteProfile: vi.fn(async (_file: string) => "deleted" as const),
        getStudio: vi.fn((): StudioOverlay[] => []),
      };
      const studioService = { forgetEvents: vi.fn() };
      const timerService = {
        save: vi.fn(async () => timerSaved),
        load: vi.fn(),
      };
      const pollsService = {
        load: vi.fn(),
        loadWinners: vi.fn(async (_file: string) => winnersLoaded),
        saveWinners: vi.fn(async () => winnersSaved),
      };
      const fansService = {
        save: vi.fn(async () => fansSaved),
        load: vi.fn(async (_file: string) => fansLoaded),
      };
      const historyService = {
        save: vi.fn(async () => historySaved),
        load: vi.fn(async (_file: string) => historyLoaded),
      };
      const serverService = {
        sendToClient: vi.fn((_id: string, _data: unknown) => true),
      };
      const gamesService = { setGames: vi.fn() };
      const connectorService = {
        isConnected: vi.fn(() => connected),
        fetchGifts: vi.fn(async () => ({ success: false, data: [] })),
      };
      const h = createHandler({
        storeManagerService,
        connectorService,
        timerService,
        pollsService,
        fansService,
        historyService,
        serverService,
        overlayService: {
          getGifts: async () => [],
          getCustomGifts: async () => [],
        },
        gamesService,
        studioService,
      });
      return {
        h,
        studioService,
        storeManagerService,
        timerService,
        pollsService,
        fansService,
        historyService,
        serverService,
        gamesService,
        connectorService,
      };
    };

    it("asks TikTok for its gifts on a switch to a profile with TikTok", async () => {
      const twitch = setup();
      await twitch.h.invoke(settings, APP_EVENTS.SET_PROFILE, {
        file: "stream.json",
      });
      expect(twitch.connectorService.fetchGifts).not.toHaveBeenCalled();

      const tiktok = setup({ platforms: ["tiktok", "kick"] });
      await tiktok.h.invoke(settings, APP_EVENTS.SET_PROFILE, {
        file: "stream.json",
      });
      await vi.waitFor(() =>
        expect(tiktok.connectorService.fetchGifts).toHaveBeenCalledOnce(),
      );
    });

    it("refuses to switch when a LIVE connects while the old profile saves", async () => {
      const { h, storeManagerService, timerService, connectorService } =
        setup();
      timerService.save.mockImplementationOnce(async () => {
        connectorService.isConnected.mockReturnValue(true);
        return true;
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.PROFILE_LOCKED }),
      ]);
    });

    it("starts a second switch once the first has switched", async () => {
      const { h, storeManagerService, timerService } = setup();
      let release: (() => void) | undefined;
      timerService.save.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => (release = () => resolve(true))),
      );

      const first = h.invoke(settings, APP_EVENTS.SET_PROFILE, {
        file: "stream.json",
      });
      const second = h.invoke(settings, APP_EVENTS.SET_PROFILE, {
        file: "gone.json",
      });
      try {
        await vi.waitFor(() => expect(release).toBeDefined());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(timerService.save).toHaveBeenCalledOnce();
      } finally {
        // Always, or the next tests' switches wait behind this one
        release?.();
        await Promise.allSettled([first, second]);
      }

      expect(storeManagerService.updateActiveProfile.mock.calls).toEqual([
        ["stream.json"],
        ["gone.json"],
      ]);
      // The second saved the timer only after the first's switch
      const [switched] =
        storeManagerService.updateActiveProfile.mock.invocationCallOrder;
      expect(timerService.save.mock.invocationCallOrder[1]).toBeGreaterThan(
        switched,
      );
    });

    it("deletes the profile it switches away from only once it's done", async () => {
      const { h, storeManagerService, timerService } = setup();
      let release: (() => void) | undefined;
      timerService.save.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => (release = () => resolve(true))),
      );

      const switched = h.invoke(settings, APP_EVENTS.SET_PROFILE, {
        file: "stream.json",
      });
      const deleted = h.invoke(settings, APP_EVENTS.DELETE_PROFILE, {
        file: "default.json",
      });
      try {
        await vi.waitFor(() => expect(release).toBeDefined());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(storeManagerService.deleteProfile).not.toHaveBeenCalled();
      } finally {
        // Always, or the next tests' switches wait behind this one
        release?.();
        await Promise.allSettled([switched, deleted]);
      }

      expect(storeManagerService.deleteProfile).toHaveBeenCalledExactlyOnceWith(
        "default.json",
      );
      expect(h.replies(APP_EVENTS_RESPONSE.DELETE_PROFILE)).toEqual([
        { success: true, file: "default.json" },
      ]);
    });

    it("refuses to switch while a LIVE is connected", async () => {
      const { h, storeManagerService } = setup({ connected: true });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.PROFILE_LOCKED,
          message: "Disconnect from the LIVE before switching profiles.",
        }),
      ]);
    });

    it("switches the profile, then sends it, the settings and a notice", async () => {
      const {
        h,
        storeManagerService,
        timerService,
        pollsService,
        fansService,
        historyService,
      } = setup();

      const log = await run(h, APP_EVENTS.SET_PROFILE, {
        file: "stream.json",
      });

      // The old profile's timer, fans and history are saved before the
      // switch, the new one's loaded
      expect(timerService.save).toHaveBeenCalledBefore(
        storeManagerService.updateActiveProfile,
      );
      expect(fansService.save).toHaveBeenCalledBefore(pollsService.saveWinners);
      expect(pollsService.saveWinners).toHaveBeenCalledBefore(
        historyService.save,
      );
      expect(historyService.save).toHaveBeenCalledBefore(
        storeManagerService.updateActiveProfile,
      );
      expect(historyService.load).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
      );
      expect(fansService.load).toHaveBeenCalledBefore(historyService.load);
      expect(storeManagerService.updateActiveProfile).toHaveBeenCalledWith(
        "stream.json",
      );
      expect(timerService.load).toHaveBeenCalledExactlyOnceWith(
        timer,
        "stream.json",
        // The profile's platforms
        ["twitch"],
      );
      // Which cancels a poll, a giveaway and a wheel that run
      expect(pollsService.load).toHaveBeenCalledExactlyOnceWith(polls);
      expect(pollsService.loadWinners).toHaveBeenCalledExactlyOnceWith(
        "stream.json",
      );
      expect(fansService.load).toHaveBeenCalledExactlyOnceWith("stream.json");
      expect(log).toEqual([
        [
          APP_EVENTS_RESPONSE.GET_PROFILE,
          {
            success: true,
            profile: {
              name: "Stream",
              timer,
              polls,
              platforms: ["twitch"],
              ...gamesOf(streamProfile),
            },
            profiles: [defaultProfile, streamProfile],
            file: "stream.json",
          },
        ],
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          {
            success: true,
            data: {
              settings: { activeProfile: streamProfile },
              profiles: [defaultProfile, streamProfile],
            },
          },
        ],
        notice({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_SWITCHED,
          message: 'Switched to the profile "Stream".',
        }),
      ]);
    });

    it("switches but warns when the new profile's winners, fans or history don't load", async () => {
      const { h } = setup({
        fansLoaded: false,
        historyLoaded: false,
        winnersLoaded: false,
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toHaveLength(1);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.WINNERS_LOAD_FAILED,
          message:
            "Tokio couldn't load this profile's giveaway winners, so it won't save new ones until you restart Tokio or pick another profile.",
        }),
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.FANS_LOAD_FAILED,
        }),
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.HISTORY_LOAD_FAILED,
          message:
            "Tokio couldn't load this profile's LIVE history, so it won't record LIVEs until you restart Tokio or pick another profile.",
        }),
        expect.objectContaining({ code: FEEDBACK_CODES.PROFILE_SWITCHED }),
      ]);
    });

    it("sends the new profile's actions to the games overlay", async () => {
      const { h, serverService, gamesService } = setup();

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      // As a switch, so the old profile's backlogs stop at once
      expect(gamesService.setGames).toHaveBeenCalledExactlyOnceWith(
        gamesOf(streamProfile).games,
        true,
      );

      expect(serverService.sendToClient).toHaveBeenCalledExactlyOnceWith(
        GAMES_PATH,
        {
          type: "tokio:games",
          data: {
            look: baseProfile.games.overlay,
            looks: {
              runner: baseProfile.games.overlay,
              playrooms: baseProfile.games.overlay,
              ballpicker: baseProfile.games.overlay,
              peak: baseProfile.games.overlay,
              onemillioncoins: baseProfile.games.overlay,
              shredabillion: baseProfile.games.overlay,
              quadrillioncarrots: baseProfile.games.overlay,
              drinktheocean: baseProfile.games.overlay,
              howtofish: baseProfile.games.overlay,
            },
            rows: [
              {
                id: "Stream",
                game: "minecraft",
                pictures: [EVENT_SPRITES[TOKIO_EVENTS.FOLLOW]],
                event: "Follow",
                withText: false,
                eventCount: 0,
                image: null,
                name: "Stream's action",
                count: "",
                timed: false,
                column: 1,
              },
            ],
          },
        },
      );
    });

    it("forgets the viewers Overlay Studio last showed, then sends its overlays", async () => {
      const { h, storeManagerService, studioService } = setup();

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(studioService.forgetEvents).toHaveBeenCalledExactlyOnceWith();
      expect(storeManagerService.getStudio).toHaveBeenCalled();
      expect(
        studioService.forgetEvents.mock.invocationCallOrder[0],
      ).toBeLessThan(storeManagerService.getStudio.mock.invocationCallOrder[0]);
    });

    it("still switches when the games overlay can't be sent", async () => {
      const { h, storeManagerService } = setup();
      storeManagerService.getProfileData
        .mockResolvedValueOnce({
          name: "Stream",
          timer,
          polls,
          platforms: ["twitch"],
          ...gamesOf(streamProfile),
        })
        .mockRejectedValueOnce(new Error("EBUSY"));

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([
        expect.objectContaining({ success: true }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.PROFILE_SWITCHED }),
      ]);
    });

    it("keeps the active profile when the store can't switch to it", async () => {
      const { h } = setup();

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "gone.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.PROFILE_LOAD_FAILED,
          message:
            "Unable to switch to that profile. Its file is missing or damaged.",
        }),
      ]);
    });

    it("says so when the switch can't be saved", async () => {
      const { h } = setup({ unsaved: true });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          message:
            "Tokio couldn't save the change. To report it, export the logs in Settings → Logs.",
        }),
      ]);
    });

    it("refuses to switch when the timer can't be saved, so it isn't lost", async () => {
      const { h, storeManagerService, timerService } = setup({
        timerSaved: false,
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(timerService.load).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    it("refuses to switch when the fans can't be saved, so they aren't lost", async () => {
      const { h, storeManagerService, fansService } = setup({
        fansSaved: false,
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(fansService.load).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    it("refuses to switch when the giveaway winners can't be saved, so they aren't lost", async () => {
      const { h, storeManagerService, pollsService } = setup({
        winnersSaved: false,
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(pollsService.loadWinners).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    it("refuses to switch when the LIVE history can't be saved, so it isn't lost", async () => {
      const { h, storeManagerService, historyService } = setup({
        historySaved: false,
      });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
      expect(historyService.load).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    it("notifies without a reply when the profile can't be read after", async () => {
      const { h } = setup({ missing: true });

      await h.invoke(settings, APP_EVENTS.SET_PROFILE, { file: "stream.json" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.PROFILE_LOAD_FAILED,
          message: "Unable to switch the profile.",
        }),
      ]);
    });

    it.each([false, true])(
      "does nothing for the active profile (connected: %s)",
      async (connected) => {
        const {
          h,
          storeManagerService,
          timerService,
          fansService,
          historyService,
        } = setup({ connected });

        await h.invoke(settings, APP_EVENTS.SET_PROFILE, {
          file: defaultProfile.file,
        });

        expect(timerService.save).not.toHaveBeenCalled();
        expect(fansService.save).not.toHaveBeenCalled();
        expect(historyService.save).not.toHaveBeenCalled();
        expect(historyService.load).not.toHaveBeenCalled();
        expect(storeManagerService.updateActiveProfile).not.toHaveBeenCalled();
        expect(h.sent()).toEqual([]);
      },
    );
  });

  describe("EXPORT_ENTITY", () => {
    const filePath = join(tmpdir(), "exports", "stream.json");

    const getProfiles = () => [streamProfile];

    it("does nothing when the dialog is canceled", async () => {
      const exportProfile = vi.fn(async () => true);
      const h = createHandler({
        storeManagerService: { exportProfile, getProfiles },
      });

      await h.invoke(settings, APP_EVENTS.EXPORT_ENTITY, {
        type: "profile",
        file: "stream.json",
      });

      expect(dialog.showSaveDialog).toHaveBeenCalledWith(
        h.win,
        // In the last folder used, which earlier tests may have set
        expect.objectContaining({
          defaultPath: expect.stringMatching(/(^|[\\/])stream\.json$/),
        }),
      );
      expect(exportProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.EXPORT_ENTITY)).toEqual([]);
      expect(h.notices).toEqual([]);
    });

    it("proposes a renamed profile's name, not its file's", async () => {
      const h = createHandler({
        storeManagerService: {
          exportProfile: vi.fn(),
          getProfiles: () => [{ file: "stream.json", name: "Café Night" }],
        },
      });

      await h.invoke(settings, APP_EVENTS.EXPORT_ENTITY, {
        type: "profile",
        file: "stream.json",
      });

      expect(dialog.showSaveDialog).toHaveBeenCalledWith(
        h.win,
        expect.objectContaining({
          defaultPath: expect.stringMatching(/(^|[\\/])cafe-night\.json$/),
        }),
      );
    });

    it("exports the profile where the user chose and notifies", async () => {
      dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath });
      const exportProfile = vi.fn(async () => true);
      const h = createHandler({
        storeManagerService: { exportProfile, getProfiles },
      });

      await h.invoke(settings, APP_EVENTS.EXPORT_ENTITY, {
        type: "profile",
        file: "stream.json",
      });

      expect(exportProfile).toHaveBeenCalledWith("stream.json", filePath);
      expect(h.replies(APP_EVENTS_RESPONSE.EXPORT_ENTITY)).toEqual([
        { success: true, type: "profile" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_EXPORTED,
          message: "Profile exported.",
        }),
      ]);
    });

    it("replies the type with the failure", async () => {
      dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath });
      const h = createHandler({
        storeManagerService: { exportProfile: async () => false, getProfiles },
      });

      await h.invoke(settings, APP_EVENTS.EXPORT_ENTITY, {
        type: "profile",
        file: "stream.json",
      });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_EXPORT_FAILED,
        message: "Unable to export the profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.EXPORT_ENTITY)).toEqual([
        { success: false, type: "profile", error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });
  });

  describe("IMPORT_ENTITY", () => {
    const filePath = join(tmpdir(), "downloads", "stream.json");

    it("does nothing when the dialog is canceled", async () => {
      const importProfile = vi.fn(async () => streamProfile);
      const h = createHandler({ storeManagerService: { importProfile } });

      await h.invoke(settings, APP_EVENTS.IMPORT_ENTITY, { type: "profile" });

      expect(dialog.showOpenDialog).toHaveBeenCalledOnce();
      expect(importProfile).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.IMPORT_ENTITY)).toEqual([]);
      expect(h.notices).toEqual([]);
    });

    it("imports the chosen file, sends the settings and notifies", async () => {
      dialog.showOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: [filePath],
      });
      const importProfile = vi.fn(async () => streamProfile);
      const h = createHandler({
        storeManagerService: { ...profileStore(), importProfile },
      });

      await h.invoke(settings, APP_EVENTS.IMPORT_ENTITY, { type: "profile" });

      expect(importProfile).toHaveBeenCalledWith(filePath);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        expect.objectContaining({ success: true }),
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.IMPORT_ENTITY)).toEqual([
        { success: true, type: "profile" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          code: FEEDBACK_CODES.PROFILE_IMPORTED,
          message: "Profile imported.",
        }),
      ]);
    });

    it("replies the type with the failure", async () => {
      dialog.showOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: [filePath],
      });
      const h = createHandler({
        storeManagerService: { importProfile: async () => null },
      });

      await h.invoke(settings, APP_EVENTS.IMPORT_ENTITY, { type: "profile" });

      const failure = {
        code: FEEDBACK_CODES.PROFILE_IMPORT_FAILED,
        message:
          "Unable to import the profile. Check that it's a Tokio profile.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.IMPORT_ENTITY)).toEqual([
        { success: false, type: "profile", error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });

    it("sends the profiles main holds when the list can't be saved", async () => {
      dialog.showOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: [filePath],
      });
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          importProfile: async () => "unsaved" as const,
        },
      });

      await h.invoke(settings, APP_EVENTS.IMPORT_ENTITY, { type: "profile" });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        expect.objectContaining({ success: true }),
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.IMPORT_ENTITY)).toEqual([
        expect.objectContaining({ success: false, type: "profile" }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });
  });

  describe("SET_PROVIDER", () => {
    // Settings saves it as it's typed, so a success sends no notice
    it("saves the provider, then sends the settings and the reply", async () => {
      const updateProvider = vi.fn(async () => true);
      const h = createHandler({
        storeManagerService: { ...profileStore(), updateProvider },
      });

      const log = await run(h, APP_EVENTS.SET_PROVIDER, {
        name: "Default",
        key: "secret",
        type: "connector",
      });

      expect(updateProvider).toHaveBeenCalledWith("Default", "secret");
      expect(log).toEqual([
        [
          APP_EVENTS_RESPONSE.GET_SETTINGS,
          expect.objectContaining({ success: true }),
        ],
        [
          APP_EVENTS_RESPONSE.SET_PROVIDER,
          { type: "connector", success: true },
        ],
      ]);
    });

    // The page puts the key main still holds back in the field
    it("sends the settings main holds when the key can't be saved", async () => {
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateProvider: vi.fn(async () => false),
        },
      });

      await h.invoke(settings, APP_EVENTS.SET_PROVIDER, {
        name: "Default",
        key: "secret",
        type: "connector",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        expect.objectContaining({ success: true }),
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_PROVIDER)).toEqual([
        expect.objectContaining({ type: "connector", success: false }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    it("replies the type with the failure", async () => {
      const h = createHandler({
        storeManagerService: {
          updateProvider: async () => {
            throw new Error("unknown provider");
          },
        },
      });

      await h.invoke(settings, APP_EVENTS.SET_PROVIDER, {
        name: "Other",
        key: "",
        type: "connector",
      });

      const failure = {
        code: FEEDBACK_CODES.PROVIDER_UPDATE_FAILED,
        message: "Unable to change the provider.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.SET_PROVIDER)).toEqual([
        { type: "connector", success: false, error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });
  });

  describe("voice keys", () => {
    const engines: VoiceEngine[] = [
      { id: "Default", label: "TikTok", keyLabel: "voiceKeys.sessionId" },
      { id: "Windows", label: "Windows" },
      { id: "Edge", label: "Edge" },
    ];
    const keys: Record<string, string> = { Default: "session" };

    const setup = () => {
      const storeManagerService = {
        getVoiceKey: vi.fn((engine: string) => keys[engine] ?? ""),
        updateVoiceKey: vi.fn(async () => true),
      };
      const h = createHandler({
        storeManagerService,
        ttsService: { getEngines: () => engines, voicesNeedKey: () => false },
      });
      return { h, storeManagerService };
    };

    const keyed = {
      success: true,
      engines: [
        {
          id: "Default",
          label: "TikTok",
          keyLabel: "voiceKeys.sessionId",
          key: "session",
        },
      ],
    };

    it("lists only the engines that take a key, with their keys", async () => {
      const { h, storeManagerService } = setup();

      await h.invoke(settings, APP_EVENTS.GET_VOICE_KEYS);

      expect(h.replies(APP_EVENTS_RESPONSE.GET_VOICE_KEYS)).toEqual([keyed]);
      expect(storeManagerService.getVoiceKey).toHaveBeenCalledExactlyOnceWith(
        "Default",
      );
    });

    it("replies and notifies when the keys can't be listed", async () => {
      const h = createHandler({
        ttsService: {
          getEngines: () => {
            throw new Error("no engines");
          },
        },
      });

      await h.invoke(settings, APP_EVENTS.GET_VOICE_KEYS);

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_LOAD_FAILED,
        message: "Unable to load the voice keys.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.GET_VOICE_KEYS)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });

    it.each(["Missing", "Windows"])(
      "refuses a key for the %s engine, which takes none",
      async (engine) => {
        const { h, storeManagerService } = setup();

        await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
          engine,
          key: "abc",
        });

        const failure = {
          code: FEEDBACK_CODES.PROVIDER_UPDATE_FAILED,
          message: "Unable to save the key.",
        };
        expect(storeManagerService.updateVoiceKey).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.SET_VOICE_KEY)).toEqual([
          { success: false, error: failure },
        ]);
        expect(h.replies(APP_EVENTS_RESPONSE.GET_VOICE_KEYS)).toEqual([]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "error", ...failure }),
        ]);
      },
    );

    // Settings saves it as it's typed, so a success sends no notice
    it("saves a key, then sends the reply and the keys", async () => {
      const { h, storeManagerService } = setup();

      const log = await run(h, APP_EVENTS.SET_VOICE_KEY, {
        engine: "Default",
        key: "session",
      });

      expect(storeManagerService.updateVoiceKey).toHaveBeenCalledWith(
        "Default",
        "session",
      );
      expect(log).toEqual([
        [APP_EVENTS_RESPONSE.SET_VOICE_KEY, { success: true }],
        [APP_EVENTS_RESPONSE.GET_VOICE_KEYS, keyed],
      ]);
    });

    // The page puts the key main still holds back in the field
    it("sends the keys main holds when a key can't be saved", async () => {
      const { h, storeManagerService } = setup();
      storeManagerService.updateVoiceKey.mockResolvedValue(false);

      await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
        engine: "Default",
        key: "new-session",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.GET_VOICE_KEYS)).toEqual([keyed]);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_VOICE_KEY)).toEqual([
        expect.objectContaining({ success: false }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });

    describe("an engine whose voices need its key", () => {
      const all: VoiceEngine[] = [
        ...engines,
        { id: "ElevenLabs", label: "ElevenLabs", keyLabel: "voiceKeys.apiKey" },
      ];
      const profile = structuredClone(baseProfile);
      const keyedSetup = (removed = true) => {
        const storeManagerService = {
          getVoiceKey: vi.fn(() => ""),
          updateVoiceKey: vi.fn(async () => true),
          removeVoices: vi.fn(async () => removed),
          getProfileData: vi.fn(async () => profile),
          getProfiles: () => [defaultProfile],
          getSettings: () => appSettings,
        };
        const h = createHandler({
          storeManagerService,
          ttsService: {
            getEngines: () => all,
            voicesNeedKey: (engine: string) => engine === "ElevenLabs",
          },
        });
        return { h, storeManagerService };
      };

      it("puts the default voice back in every profile once its key is removed", async () => {
        const { h, storeManagerService } = keyedSetup();

        await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
          engine: "ElevenLabs",
          key: " ",
        });

        expect(
          storeManagerService.removeVoices,
        ).toHaveBeenCalledExactlyOnceWith("ElevenLabs");
        expect(storeManagerService.getProfileData).toHaveBeenCalledWith({
          fresh: true,
        });
        expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([
          {
            success: true,
            profile,
            profiles: [defaultProfile],
            file: "default.json",
          },
        ]);
        expect(h.notices).toEqual([]);
      });

      it("keeps its voices while it has a key", async () => {
        const { h, storeManagerService } = keyedSetup();

        await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
          engine: "ElevenLabs",
          key: "sk_new",
        });

        expect(storeManagerService.removeVoices).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([]);
      });

      it("shows the profile and warns when a profile couldn't be saved", async () => {
        const { h } = keyedSetup(false);

        await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
          engine: "ElevenLabs",
          key: "",
        });

        expect(h.replies(APP_EVENTS_RESPONSE.GET_PROFILE)).toEqual([
          {
            success: true,
            profile,
            profiles: [defaultProfile],
            file: "default.json",
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({
            level: "error",
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        ]);
      });
    });

    it("removes the key when it's empty", async () => {
      const { h, storeManagerService } = setup();

      await h.invoke(settings, APP_EVENTS.SET_VOICE_KEY, {
        engine: "Default",
        key: "",
      });

      expect(storeManagerService.updateVoiceKey).toHaveBeenCalledWith(
        "Default",
        "",
      );
      expect(h.replies(APP_EVENTS_RESPONSE.SET_VOICE_KEY)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([]);
    });
  });

  describe("SET_SERVER", () => {
    // toggleServer answers whether the server ended up as asked
    const setup = (result: boolean) => {
      const toggleServer = vi.fn(async () => result);
      const updateServerSettings = vi.fn(async () => true);
      const h = createHandler({
        serverService: { toggleServer },
        storeManagerService: { ...profileStore(), updateServerSettings },
      });
      return { h, toggleServer, updateServerSettings };
    };

    it("turns the server on, saves it and notifies", async () => {
      const { h, toggleServer, updateServerSettings } = setup(true);

      await h.invoke(settings, APP_EVENTS.SET_SERVER, { enabled: true });

      expect(toggleServer).toHaveBeenCalledWith(true);
      expect(updateServerSettings).toHaveBeenCalledWith(true);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_SERVER)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          source: "server",
          code: FEEDBACK_CODES.SERVER_STARTED,
          message: "The overlay server is on.",
        }),
      ]);
    });

    it("turns the server off, saves it and tells the user", async () => {
      const { h, toggleServer, updateServerSettings } = setup(true);

      await h.invoke(settings, APP_EVENTS.SET_SERVER, { enabled: false });

      expect(toggleServer).toHaveBeenCalledWith(false);
      expect(updateServerSettings).toHaveBeenCalledWith(false);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_SERVER)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "info",
          source: "server",
          code: FEEDBACK_CODES.SERVER_STOPPED,
          message: "The overlay server is off.",
        }),
      ]);
    });

    it("keeps a running server on and saves it on", async () => {
      const serverService = new ServerService(0);
      const updateServerSettings = vi.fn(async () => true);
      const h = createHandler({
        serverService,
        storeManagerService: { ...profileStore(), updateServerSettings },
      });
      try {
        await serverService.start();

        await h.invoke(settings, APP_EVENTS.SET_SERVER, { enabled: true });

        expect(updateServerSettings).toHaveBeenCalledWith(true);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_SERVER)).toEqual([
          { success: true },
        ]);
      } finally {
        serverService.stop();
      }
    });

    it("saves it off and reports it when a start fails", async () => {
      const { h, updateServerSettings } = setup(false);

      await h.invoke(settings, APP_EVENTS.SET_SERVER, { enabled: true });

      const failure = {
        code: FEEDBACK_CODES.SERVER_START_FAILED,
        message: `The overlay server couldn't start. Port ${SERVER_PORT} may be in use.`,
      };
      expect(updateServerSettings).toHaveBeenCalledWith(false);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_SERVER)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          source: "server",
          ...failure,
        }),
      ]);
    });
  });

  describe("SET_AUTO_UPDATES", () => {
    const setup = () => {
      const updateUpdatesSettings = vi.fn(async () => true);
      const setAuto = vi.fn();
      const h = createHandler({
        storeManagerService: { ...profileStore(), updateUpdatesSettings },
        updaterService: { setAuto },
      });
      return { h, updateUpdatesSettings, setAuto };
    };

    it.each([
      {
        enabled: true,
        level: "success",
        code: FEEDBACK_CODES.UPDATES_ENABLED,
        message: "Tokio checks for updates automatically.",
      },
      {
        enabled: false,
        level: "info",
        code: FEEDBACK_CODES.UPDATES_DISABLED,
        message: "Automatic update checks are off. Check from About.",
      },
    ])(
      "saves enabled: $enabled, tells the updater and notifies",
      async ({ enabled, ...expected }) => {
        const { h, updateUpdatesSettings, setAuto } = setup();

        await h.invoke(settings, APP_EVENTS.SET_AUTO_UPDATES, { enabled });

        expect(updateUpdatesSettings).toHaveBeenCalledWith(enabled);
        expect(setAuto).toHaveBeenCalledWith(enabled);
        expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_AUTO_UPDATES)).toEqual([
          { success: true },
        ]);
        expect(h.notices).toEqual([expect.objectContaining(expected)]);
      },
    );

    it("replies and notifies when the setting can't be saved", async () => {
      const setAuto = vi.fn();
      const h = createHandler({
        storeManagerService: {
          updateUpdatesSettings: async () => {
            throw new Error("disk full");
          },
        },
        updaterService: { setAuto },
      });

      await h.invoke(settings, APP_EVENTS.SET_AUTO_UPDATES, { enabled: true });

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        message: "Unable to save the update setting.",
      };
      expect(setAuto).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.SET_AUTO_UPDATES)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });

    it("reports a change the store couldn't write, without a success notice", async () => {
      const home = await mkdtemp(join(tmpdir(), "tokio-test-"));
      const tts = new TTSService();
      try {
        const paths = new PathManagerService();
        await paths.initialize(home, ".tokio");
        const store = new StoreManagerService();
        await store.initialize(
          "store",
          {
            tts,
            connector: new ConnectorService(),
            translation: new TranslationService(),
          },
          new JSONManagerService(),
          paths,
        );
        // A folder where the store writes its temporary file
        await mkdir(join(paths.folders.settingsFolder, "store.json.tmp"));
        const h = createHandler({
          storeManagerService: store,
          updaterService: { setAuto: vi.fn() },
        });

        await h.invoke(settings, APP_EVENTS.SET_AUTO_UPDATES, {
          enabled: false,
        });

        const failure = {
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          message:
            "Tokio couldn't save the change. To report it, export the logs in Settings → Logs.",
        };
        expect(h.replies(APP_EVENTS_RESPONSE.SET_AUTO_UPDATES)).toEqual([
          { success: false, error: failure },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "error", ...failure }),
        ]);
      } finally {
        tts.dispose();
        await rm(home, { recursive: true, force: true });
      }
    });
  });

  describe("SET_MOD_UPDATES", () => {
    it.each([
      {
        enabled: true,
        level: "success",
        code: FEEDBACK_CODES.MOD_UPDATES_ENABLED,
        message: "Tokio updates game mods automatically.",
      },
      {
        enabled: false,
        level: "info",
        code: FEEDBACK_CODES.MOD_UPDATES_DISABLED,
        message: "Automatic mod updates are off. Update them from Games.",
      },
    ])(
      "saves enabled: $enabled, tells the mod installer and notifies",
      async ({ enabled, ...expected }) => {
        const updateModUpdatesSettings = vi.fn(async () => true);
        const setAutoUpdate = vi.fn();
        const h = createHandler({
          storeManagerService: { ...profileStore(), updateModUpdatesSettings },
          modInstallService: { setAutoUpdate },
        });

        await h.invoke(settings, APP_EVENTS.SET_MOD_UPDATES, { enabled });

        expect(updateModUpdatesSettings).toHaveBeenCalledWith(enabled);
        expect(setAutoUpdate).toHaveBeenCalledWith(enabled);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_MOD_UPDATES)).toEqual([
          { success: true },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ source: "games", ...expected }),
        ]);
      },
    );

    it("reports a change the store couldn't write, without a success notice", async () => {
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateModUpdatesSettings: async () => false,
        },
        modInstallService: { setAutoUpdate: vi.fn() },
      });

      await h.invoke(settings, APP_EVENTS.SET_MOD_UPDATES, { enabled: false });

      expect(h.replies(APP_EVENTS_RESPONSE.SET_MOD_UPDATES)).toEqual([
        {
          success: false,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });
  });

  describe("SET_OVERLAY_UPDATES", () => {
    const setup = () => {
      const updateOverlayUpdatesSettings = vi.fn(async () => true);
      const setAutoUpdate = vi.fn();
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateOverlayUpdatesSettings,
        },
        overlayService: { setAutoUpdate },
      });
      return { h, updateOverlayUpdatesSettings, setAutoUpdate };
    };

    it.each([
      {
        enabled: true,
        level: "success",
        code: FEEDBACK_CODES.OVERLAY_UPDATES_ENABLED,
        message: "Tokio updates official overlays automatically.",
      },
      {
        enabled: false,
        level: "info",
        code: FEEDBACK_CODES.OVERLAY_UPDATES_DISABLED,
        message:
          "Automatic overlay updates are off. Update them from Official overlays.",
      },
    ])(
      "saves enabled: $enabled, tells the overlay service and notifies",
      async ({ enabled, ...expected }) => {
        const { h, updateOverlayUpdatesSettings, setAutoUpdate } = setup();

        await h.invoke(settings, APP_EVENTS.SET_OVERLAY_UPDATES, { enabled });

        expect(updateOverlayUpdatesSettings).toHaveBeenCalledWith(enabled);
        expect(setAutoUpdate).toHaveBeenCalledWith(enabled);
        expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_OVERLAY_UPDATES)).toEqual([
          { success: true },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ source: "overlays", ...expected }),
        ]);
      },
    );

    it("replies and notifies when the setting can't be saved", async () => {
      const setAutoUpdate = vi.fn();
      const h = createHandler({
        storeManagerService: {
          updateOverlayUpdatesSettings: async () => {
            throw new Error("disk full");
          },
        },
        overlayService: { setAutoUpdate },
      });

      await h.invoke(settings, APP_EVENTS.SET_OVERLAY_UPDATES, {
        enabled: true,
      });

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        message: "Unable to save the overlay update setting.",
      };
      expect(setAutoUpdate).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.SET_OVERLAY_UPDATES)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ source: "overlays", ...failure }),
      ]);
    });

    it("reports a change the store couldn't write, without a success notice", async () => {
      const setAutoUpdate = vi.fn();
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateOverlayUpdatesSettings: async () => false,
        },
        overlayService: { setAutoUpdate },
      });

      await h.invoke(settings, APP_EVENTS.SET_OVERLAY_UPDATES, {
        enabled: false,
      });

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        message:
          "Tokio couldn't save the change. To report it, export the logs in Settings → Logs.",
      };
      // It runs as saved in memory until the next start
      expect(setAutoUpdate).toHaveBeenCalledWith(false);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_OVERLAY_UPDATES)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "error", ...failure }),
      ]);
    });
  });

  describe("SET_TRAY", () => {
    const setup = () => {
      const updateTraySettings = vi.fn(async () => true);
      const setEnabled = vi.fn();
      const h = createHandler({
        storeManagerService: { ...profileStore(), updateTraySettings },
        trayService: { setEnabled },
      });
      return { h, updateTraySettings, setEnabled };
    };

    it.each([
      {
        enabled: true,
        level: "success",
        code: FEEDBACK_CODES.TRAY_ENABLED,
        message: "Tokio keeps running in the tray when you close it.",
      },
      {
        enabled: false,
        level: "info",
        code: FEEDBACK_CODES.TRAY_DISABLED,
        message: "Closing Tokio's window quits it.",
      },
    ])(
      "saves enabled: $enabled, shows or hides the icon and notifies",
      async ({ enabled, ...expected }) => {
        const { h, updateTraySettings, setEnabled } = setup();

        await h.invoke(settings, APP_EVENTS.SET_TRAY, { enabled });

        expect(updateTraySettings).toHaveBeenCalledWith(enabled);
        expect(setEnabled).toHaveBeenCalledWith(enabled);
        expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_TRAY)).toEqual([
          { success: true },
        ]);
        expect(h.notices).toEqual([expect.objectContaining(expected)]);
      },
    );

    it("shows the window turning it off from the tray, which has no other way back", async () => {
      const { h } = setup();
      h.win.hide();

      await h.invoke(settings, APP_EVENTS.SET_TRAY, { enabled: false });

      expect(h.win.isVisible()).toBe(true);
    });

    it("leaves a hidden window hidden turning it on", async () => {
      const { h } = setup();
      h.win.hide();

      await h.invoke(settings, APP_EVENTS.SET_TRAY, { enabled: true });

      expect(h.win.show).not.toHaveBeenCalled();
    });

    it("replies and notifies when the setting can't be saved", async () => {
      const setEnabled = vi.fn();
      const h = createHandler({
        storeManagerService: {
          updateTraySettings: async () => {
            throw new Error("disk full");
          },
        },
        trayService: { setEnabled },
      });

      await h.invoke(settings, APP_EVENTS.SET_TRAY, { enabled: false });

      const failure = {
        code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        message: "Unable to save the tray setting.",
      };
      expect(setEnabled).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.SET_TRAY)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });

    it("reports a change the store couldn't write, without a success notice", async () => {
      const setEnabled = vi.fn();
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateTraySettings: async () => false,
        },
        trayService: { setEnabled },
      });

      await h.invoke(settings, APP_EVENTS.SET_TRAY, { enabled: false });

      // Main holds it, so the icon follows it
      expect(setEnabled).toHaveBeenCalledWith(false);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_TRAY)).toEqual([
        {
          success: false,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("SET_LOGS", () => {
    it.each([
      {
        enabled: true,
        level: "success",
        code: FEEDBACK_CODES.DEBUG_LOGS_ENABLED,
        message: "Detailed logs are on.",
      },
      {
        enabled: false,
        level: "info",
        code: FEEDBACK_CODES.DEBUG_LOGS_DISABLED,
        message: "Detailed logs are off.",
      },
    ])(
      "saves enabled: $enabled, applies it to the logger and notifies",
      async ({ enabled, ...expected }) => {
        const setDebug = vi.spyOn(Logger, "setDebug");
        const updateLogsSettings = vi.fn(async () => true);
        const h = createHandler({
          storeManagerService: { ...profileStore(), updateLogsSettings },
        });

        await h.invoke(settings, APP_EVENTS.SET_LOGS, { enabled });

        expect(updateLogsSettings).toHaveBeenCalledWith(enabled);
        expect(setDebug).toHaveBeenCalledWith(enabled);
        expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.SET_LOGS)).toEqual([
          { success: true },
        ]);
        expect(h.notices).toEqual([expect.objectContaining(expected)]);
      },
    );

    it("reports a change the store couldn't write, without a success notice", async () => {
      const setDebug = vi.spyOn(Logger, "setDebug");
      const h = createHandler({
        storeManagerService: {
          ...profileStore(),
          updateLogsSettings: async () => false,
        },
      });

      await h.invoke(settings, APP_EVENTS.SET_LOGS, { enabled: true });

      // Main holds it, so the logger follows it
      expect(setDebug).toHaveBeenCalledWith(true);
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toEqual([
        {
          success: true,
          data: { settings: appSettings, profiles: expect.any(Array) },
        },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.SET_LOGS)).toEqual([
        {
          success: false,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("EXPORT_LOGS", () => {
    const withFolder = async (
      test: (logs: string, out: string) => Promise<void>,
    ) => {
      const home = await mkdtemp(join(tmpdir(), "tokio-test-"));
      try {
        const logs = join(home, "logs");
        await mkdir(logs);
        await test(logs, join(home, "out.zip"));
      } finally {
        await rm(home, { recursive: true, force: true });
      }
    };
    const handler = (logsFolder: string) =>
      createHandler({ pathManagerService: { folders: { logsFolder } } });

    it("does nothing when the dialog is canceled", () =>
      withFolder(async (logs, out) => {
        const h = handler(logs);

        await h.invoke(settings, APP_EVENTS.EXPORT_LOGS);

        expect(dialog.showSaveDialog).toHaveBeenCalledWith(
          h.win,
          expect.objectContaining({
            // In the last folder used, which earlier tests may have set
            defaultPath: expect.stringMatching(
              /(^|[\\/])tokio-logs-\d{4}-\d{2}-\d{2}\.zip$/,
            ),
          }),
        );
        await expect(stat(out)).rejects.toThrow();
        expect(h.notices).toEqual([]);
      }));

    it("zips every log where the user chose and notifies", () =>
      withFolder(async (logs, out) => {
        await writeFile(join(logs, "system.log"), "system line\n");
        await writeFile(join(logs, "music.old.log"), "old music line\n");
        await writeFile(join(logs, "notes.txt"), "not a log");
        dialog.showSaveDialog.mockResolvedValue({
          canceled: false,
          filePath: out,
        });
        const h = handler(logs);

        await h.invoke(settings, APP_EVENTS.EXPORT_LOGS);

        const files = unzipSync(await readFile(out));
        expect(
          Object.fromEntries(
            Object.entries(files).map(([name, data]) => [
              name,
              strFromU8(data),
            ]),
          ),
        ).toEqual({
          "system.log": "system line\n",
          "music.old.log": "old music line\n",
          // Nothing with a time in them, so no newest entries
          "report.txt": "",
        });
        expect(h.notices).toEqual([
          expect.objectContaining({
            level: "success",
            code: FEEDBACK_CODES.LOGS_EXPORTED,
            message: "Logs exported.",
          }),
        ]);
      }));

    it("notifies when the logs can't be read", () =>
      withFolder(async (logs, out) => {
        dialog.showSaveDialog.mockResolvedValue({
          canceled: false,
          filePath: out,
        });
        const h = handler(join(logs, "missing"));

        await h.invoke(settings, APP_EVENTS.EXPORT_LOGS);

        await expect(stat(out)).rejects.toThrow();
        expect(h.notices).toEqual([
          expect.objectContaining({
            level: "error",
            code: FEEDBACK_CODES.LOGS_EXPORT_FAILED,
            message: "Unable to export the logs.",
          }),
        ]);
      }));
  });

  describe("SET_LANGUAGE", () => {
    const setup = (saved = true) => {
      const updateLanguage = vi.fn(async () => saved);
      const h = createHandler({
        storeManagerService: { ...profileStore(), updateLanguage },
      });
      return { h, updateLanguage };
    };

    it("saves the language and shows it in the window, with no notice", async () => {
      const { h, updateLanguage } = setup();

      const sent = await run(h, APP_EVENTS.SET_LANGUAGE, {
        language: "es-419",
      });

      expect(updateLanguage).toHaveBeenCalledWith("es-419");
      expect(language()).toBe("es-419");
      expect(sent).toEqual([
        [APP_EVENTS_RESPONSE.LANGUAGE, "es-419"],
        [APP_EVENTS_RESPONSE.GET_SETTINGS, expect.anything()],
      ]);
    });

    it("follows the system's language for system", async () => {
      app.getPreferredSystemLanguages.mockReturnValue(["es-PE"]);
      const { h, updateLanguage } = setup();

      await h.invoke(settings, APP_EVENTS.SET_LANGUAGE, { language: "system" });

      expect(updateLanguage).toHaveBeenCalledWith("system");
      expect(h.replies(APP_EVENTS_RESPONSE.LANGUAGE)).toEqual(["es-419"]);
    });

    it("refuses a language Tokio doesn't have", async () => {
      const { h, updateLanguage } = setup();

      await h.invoke(settings, APP_EVENTS.SET_LANGUAGE, { language: "fr" });

      expect(updateLanguage).not.toHaveBeenCalled();
      expect(language()).toBe("en");
      expect(h.replies(APP_EVENTS_RESPONSE.LANGUAGE)).toEqual([]);
      // What main holds, for the page's copy
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          message: "Unable to save the language setting.",
        }),
      ]);
    });

    it("shows a language the store couldn't write, and reports it", async () => {
      const { h } = setup(false);

      const sent = await run(h, APP_EVENTS.SET_LANGUAGE, {
        language: "es-419",
      });

      // Main holds it, so the windows follow it
      expect(language()).toBe("es-419");
      expect(sent).toEqual([
        [APP_EVENTS_RESPONSE.LANGUAGE, "es-419"],
        [APP_EVENTS_RESPONSE.GET_SETTINGS, expect.anything()],
        notice({ level: "error", code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });
  });

  describe("SET_TRANSLATION", () => {
    const setup = (saved = true) => {
      const updateTranslationLanguage = vi.fn(async () => saved);
      const h = createHandler({
        storeManagerService: { ...profileStore(), updateTranslationLanguage },
      });
      return { h, updateTranslationLanguage };
    };

    it("saves and applies a listed language, or off, with no notice", async () => {
      const { h, updateTranslationLanguage } = setup();

      const sent = await run(h, APP_EVENTS.SET_TRANSLATION, {
        language: "zh-Hans",
      });
      await h.invoke(settings, APP_EVENTS.SET_TRANSLATION, { language: "" });

      expect(updateTranslationLanguage.mock.calls).toEqual([["zh-Hans"], [""]]);
      expect(sent).toEqual([
        [APP_EVENTS_RESPONSE.GET_SETTINGS, expect.anything()],
      ]);
      expect(h.notices).toEqual([]);
    });

    it("refuses a language outside the list", async () => {
      const { h, updateTranslationLanguage } = setup();

      await h.invoke(settings, APP_EVENTS.SET_TRANSLATION, { language: "xx" });

      expect(updateTranslationLanguage).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          message: "Unable to save the chat translation.",
        }),
      ]);
    });

    it("reports a language the store couldn't write", async () => {
      const { h } = setup(false);

      const sent = await run(h, APP_EVENTS.SET_TRANSLATION, {
        language: "es",
      });

      expect(sent).toEqual([
        [APP_EVENTS_RESPONSE.GET_SETTINGS, expect.anything()],
        notice({ level: "error", code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });
  });

  describe("TEST_TRANSLATION", () => {
    const setup = (test: TranslationService["test"]) =>
      createHandler({
        storeManagerService: {
          getProfileData: async () => baseProfile,
          getStudio: () => [],
        },
        overlayService: { chatCommands: () => ["!socials"] },
        pollsService: {
          state: () => ({
            poll: null,
            giveaway: null,
            wheel: null,
            results: [],
          }),
        },
        translationService: { test: vi.fn(test) },
      });

    it("replies the result with the tester's id, with the profile's commands", async () => {
      const data = {
        kind: "translated" as const,
        translation: { text: "hola", from: "en", to: "es" },
      };
      const test = vi.fn(async () => data);
      const h = setup(test);

      await h.invoke(settings, APP_EVENTS.TEST_TRANSLATION, {
        id: "t1",
        text: "hello",
      });

      expect(test).toHaveBeenCalledWith(
        "hello",
        expect.objectContaining({
          commands: expect.arrayContaining(["!socials"]),
        }),
      );
      expect(h.replies(APP_EVENTS_RESPONSE.TEST_TRANSLATION)).toEqual([
        { id: "t1", success: true, data },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("says what failed in the reply, with no notice", async () => {
      const h = setup(async () => {
        throw new TranslationError("network", "Google down");
      });

      await h.invoke(settings, APP_EVENTS.TEST_TRANSLATION, {
        id: "t2",
        text: "hello",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.TEST_TRANSLATION)).toEqual([
        {
          id: "t2",
          success: false,
          error: {
            code: FEEDBACK_CODES.TRANSLATION_TEST_FAILED,
            message:
              "Google didn't answer. Check your connection and try again.",
          },
        },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("replies a surprise failure with the id too", async () => {
      const h = setup(async () => {
        throw new Error("bug");
      });

      await h.invoke(settings, APP_EVENTS.TEST_TRANSLATION, {
        id: "t3",
        text: "hello",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.TEST_TRANSLATION)).toEqual([
        {
          id: "t3",
          success: false,
          error: {
            code: FEEDBACK_CODES.TRANSLATION_TEST_FAILED,
            message: "Unable to test the translation.",
          },
        },
      ]);
    });
  });

  describe("REQ_FQDN", () => {
    // SET_SERVER's handler runs through invoke, its replies pushed
    const setup = (started: boolean) => {
      const toggleServer = vi.fn(async () => started);
      const updateServerSettings = vi.fn(async () => true);
      const h = createHandler(
        {
          urlManagerService: { installAppFQDN: async () => true },
          serverService: { toggleServer },
          storeManagerService: { ...profileStore(), updateServerSettings },
        },
        { stack: settings },
      );
      return { h, toggleServer, updateServerSettings };
    };

    // The page that asked may be gone: on a Mac or Linux the prompt doesn't
    // block the window
    it("starts the server once the overlay address is set up", async () => {
      const { h, toggleServer, updateServerSettings } = setup(true);

      await h.invoke(settings, APP_EVENTS.REQ_FQDN);

      expect(h.replies(APP_EVENTS_RESPONSE.REQ_FQDN)).toEqual([
        { success: true },
      ]);
      expect(toggleServer).toHaveBeenCalledWith(true);
      expect(updateServerSettings).toHaveBeenCalledWith(true);
      expect(h.pushed(APP_EVENTS_RESPONSE.SET_SERVER)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.SERVER_STARTED }),
      ]);
    });

    it("leaves a failed start to SET_SERVER's own notice", async () => {
      const { h, updateServerSettings } = setup(false);

      await h.invoke(settings, APP_EVENTS.REQ_FQDN);

      expect(h.replies(APP_EVENTS_RESPONSE.REQ_FQDN)).toEqual([
        { success: true },
      ]);
      // The settings it pushes turn the switch back off
      expect(updateServerSettings).toHaveBeenCalledWith(false);
      expect(h.pushed(APP_EVENTS_RESPONSE.GET_SETTINGS)).toHaveLength(1);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          code: FEEDBACK_CODES.SERVER_START_FAILED,
        }),
      ]);
    });

    it("warns when the address isn't set up, as when the prompt is declined", async () => {
      const warn = vi.spyOn(Logger, "warn");
      const error = vi.spyOn(Logger, "error");
      const h = createHandler({
        urlManagerService: { installAppFQDN: async () => false },
      });

      await h.invoke(settings, APP_EVENTS.REQ_FQDN);

      const failure = {
        code: FEEDBACK_CODES.FQDN_INSTALL_FAILED,
        message:
          "Unable to set up the overlay address. Accept the administrator prompt to add it.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.REQ_FQDN)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "warning", ...failure }),
      ]);
      // The service already logged why
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });
  });

  describe("GET_NETWORK_ADDRESSES", () => {
    it("answers with this PC's network addresses", async () => {
      const h = createHandler({
        serverService: { networkAddresses: () => ["192.168.1.10"] },
      });

      await h.invoke(settings, APP_EVENTS.GET_NETWORK_ADDRESSES);

      expect(h.replies(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES)).toEqual([
        { addresses: ["192.168.1.10"] },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("answers with none, without a notice, when they can't be read", async () => {
      const h = createHandler({
        serverService: {
          networkAddresses: () => {
            throw new Error("uv_interface_addresses failed");
          },
        },
      });

      await h.invoke(settings, APP_EVENTS.GET_NETWORK_ADDRESSES);

      expect(h.replies(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES)).toEqual([
        { addresses: [] },
      ]);
      expect(h.notices).toEqual([]);
    });
  });
  describe("Twitch", () => {
    const account = { id: "twitch:1", login: "mia", key: "token" };
    const code = {
      code: "ABCD-EFGH",
      uri: "https://www.twitch.tv/activate?device-code=ABCDEFGH",
      expiresAt: 1000,
    };

    const setup = ({ login = "", twitch = false } = {}) => {
      // Each sign-in waits until the test settles it or its signal aborts
      const waiting: {
        onCode: (code: DeviceCode) => void;
        signal: AbortSignal;
        resolve: (account: PlatformAccount) => void;
        reject: (error: unknown) => void;
      }[] = [];
      const connectorService = {
        signInTwitch: vi.fn(
          (onCode: (code: DeviceCode) => void, signal: AbortSignal) =>
            new Promise<PlatformAccount>((resolve, reject) => {
              signal.addEventListener("abort", () =>
                reject(new Error("aborted")),
              );
              waiting.push({ onCode, signal, resolve, reject });
            }),
        ),
        signOutTwitch: vi.fn(async () => {}),
        status: () => (twitch ? { twitch: "connected" as const } : {}),
      };
      const storeManagerService = {
        getTwitchAccount: () => ({ id: "", login, key: "" }),
      };
      const h = createHandler({ connectorService, storeManagerService });
      return { h, connectorService, waiting };
    };

    it("signs in: shows the code, opens Twitch's page, then replies the login", async () => {
      const { h, waiting } = setup();

      const signingIn = h.invoke(settings, APP_EVENTS.TWITCH_SIGN_IN);
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      waiting[0].onCode(code);
      waiting[0].resolve(account);
      await signingIn;

      expect(h.pushed(APP_EVENTS_RESPONSE.TWITCH_CODE)).toEqual([code]);
      expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(code.uri);
      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: true, login: "mia" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          code: FEEDBACK_CODES.TWITCH_SIGNED_IN,
          message: "Signed in to Twitch as @mia.",
        }),
      ]);
    });

    it("drops a sign-in a newer one replaced", async () => {
      const { h, waiting } = setup();

      const first = h.invoke(settings, APP_EVENTS.TWITCH_SIGN_IN);
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      const second = h.invoke(settings, APP_EVENTS.TWITCH_SIGN_IN);
      await vi.waitFor(() => expect(waiting).toHaveLength(2));
      // The first one's code comes late
      waiting[0].onCode(code);
      waiting[1].resolve(account);
      await Promise.all([first, second]);

      expect(waiting[0].signal.aborted).toBe(true);
      expect(h.pushed(APP_EVENTS_RESPONSE.TWITCH_CODE)).toEqual([]);
      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: true, login: "mia" },
      ]);
      expect(h.notices).toHaveLength(1);
    });

    it("says when the sign-in failed", async () => {
      vi.spyOn(Logger, "error");
      const { h, waiting } = setup({ login: "old" });

      const signingIn = h.invoke(settings, APP_EVENTS.TWITCH_SIGN_IN);
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      waiting[0].reject(new Error("expired"));
      await signingIn;

      const failure = {
        code: FEEDBACK_CODES.TWITCH_SIGN_IN_FAILED,
        message: "Unable to sign in with Twitch.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: false, error: failure, login: "old" },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(failure)]);
    });

    it("signs out, ending a sign-in that waits", async () => {
      const { h, connectorService, waiting } = setup({ login: "mia" });

      const signingIn = h.invoke(settings, APP_EVENTS.TWITCH_SIGN_IN);
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      await h.invoke(settings, APP_EVENTS.TWITCH_SIGN_OUT);
      await signingIn;

      expect(waiting[0].signal.aborted).toBe(true);
      expect(connectorService.signOutTwitch).toHaveBeenCalledOnce();
      // The canceled sign-in says nothing
      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: true, login: "" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          code: FEEDBACK_CODES.TWITCH_SIGNED_OUT,
          message: "Signed out of Twitch.",
        }),
      ]);
    });

    it("cancels a sign-in without a notice when there was no account", async () => {
      const { h } = setup();

      await h.invoke(settings, APP_EVENTS.TWITCH_SIGN_OUT);

      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        { success: true, login: "" },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("refuses to sign out while Twitch is connected", async () => {
      const { h, connectorService } = setup({ login: "mia", twitch: true });

      await h.invoke(settings, APP_EVENTS.TWITCH_SIGN_OUT);

      expect(connectorService.signOutTwitch).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT)).toEqual([
        expect.objectContaining({ success: false, login: "mia" }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          message: "Disconnect from Twitch before signing out.",
        }),
      ]);
    });
  });
});
