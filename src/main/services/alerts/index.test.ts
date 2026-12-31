import { Alert, AlertTts, Profile } from "@/common/schemas";
import {
  AppEvents,
  ChatEvent,
  EMOTE_TRIGGER,
  GiftEvent,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import { defaultProfile, delay } from "@/common/util";
import Logger from "@/logger";
import { TTSService } from "@/services/tts";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  truncate,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  Mock,
  onTestFinished,
  type MockInstance,
  vi,
} from "vitest";
import {
  AlertAudio,
  AlertsService,
  CACHE_MAX_BYTES,
  CACHE_MAX_FILE_BYTES,
  MEDIA_MAX_BYTES,
  mediaShow,
} from "./index";

// A test can make a write or rename fail, or count and hold reads
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: vi.fn(actual.readFile),
    rename: vi.fn(actual.rename),
    writeFile: vi.fn(actual.writeFile),
  };
});

const FIXTURE = resolve("test/fixtures/myinstants-search.html");

const bytes = (...values: number[]) => new Uint8Array(values);

const trigger = (
  type: Alert["trigger"]["type"],
  filters: Partial<Alert["trigger"]> = {},
): Alert["trigger"] => ({
  type,
  gifts: [],
  every_gift: false,
  emotes: [],
  keyword: "",
  user: "",
  min_coins: 0,
  roles: [],
  ...filters,
});

const alert = (overrides: Partial<Alert> = {}): Alert => ({
  id: "alert-1",
  name: "alert-1",
  group: "",
  enabled: true,
  trigger: trigger(TOKIO_EVENTS.FOLLOW),
  also_triggers: [],
  sound: { name: "Ding", file: "ding.mp3", start: 0, end: null },
  tts: null,
  media: null,
  volume: 80,
  ...overrides,
});

const picture = {
  name: "Confetti",
  file: "confetti.gif",
  duration: 5,
  volume: 100,
  start: 0,
  end: null,
};

type AlertProfile = Pick<Profile, "alerts" | "tts">;

const settings = (items: Alert[], simultaneous = false): AlertProfile => ({
  alerts: { simultaneous, queue_length: 100, queues: "alert", items },
  tts: defaultProfile.tts,
});

const user = { username: "Viewer", handle: "viewer", profilePictures: [] };

const gift = (
  id: string,
  repeatEnd: boolean,
  patch: Partial<GiftEvent["gift"]> = {},
): GiftEvent => ({
  user,
  gift: {
    id,
    coins: 1,
    repeatEnd,
    type: 1,
    name: "Rose",
    comboCount: 1,
    image: "",
    ...patch,
  },
});

const chat = (content: string, ...emoteIDs: string[]): ChatEvent => ({
  user,
  comment: {
    content,
    lang: "en",
    emotes: emoteIDs.map((emoteID, index) => ({
      emoteID,
      index,
      images: [`https://example.com/${emoteID}.webp`],
    })),
  },
});

const htmlResponse = (html: string, status = 200) =>
  new Response(html, { status, headers: { "content-type": "text/html" } });

describe("mediaShow", () => {
  const clip = { file: "clip.mp4", duration: 5, volume: 80, start: 1, end: 4 };

  it("gives what an alert's page shows for an image or video, clamped", () => {
    expect(mediaShow(clip)).toEqual({
      src: "/alerts/media/clip.mp4",
      kind: "video",
      duration: 5,
      volume: 80,
      start: 1,
      end: 4,
    });
    expect(
      mediaShow({
        ...clip,
        file: "a b.png",
        volume: 150,
        start: -2,
        end: null,
      }),
    ).toEqual({
      src: "/alerts/media/a%20b.png",
      kind: "image",
      duration: 5,
      volume: 100,
      start: 0,
      end: null,
    });
  });

  it("refuses a file outside the folder, one that isn't media, and a number that isn't one", () => {
    expect(mediaShow({ ...clip, file: "../clip.mp4" })).toBeNull();
    expect(mediaShow({ ...clip, file: "notes.txt" })).toBeNull();
    expect(mediaShow({ ...clip, duration: Number.NaN })).toBeNull();
    expect(mediaShow({ ...clip, end: Infinity })).toBeNull();
  });
});

describe("AlertsService", () => {
  let root: string;
  let sounds: string;
  let service: AlertsService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "tokio-test-"));
    sounds = join(root, "sounds");
    await mkdir(sounds);
    service = new AlertsService();
    service.setSoundsFolder(sounds);
    await writeFile(join(sounds, "ding.mp3"), bytes(1, 2, 3));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe("handle", () => {
    const run = async <K extends AppEvents>(
      type: K,
      payload: TokioEventMap[K],
      alerts: AlertProfile,
    ) => {
      const sent: AlertAudio[] = [];
      await service.handle(type, payload, alerts, (audio) => sent.push(audio));
      return sent;
    };

    it("sends the sound of a matching alert on the shared queue", async () => {
      const sent = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert()]),
      );

      // By key alone: the window asks for the bytes it hasn't decoded
      expect(sent).toEqual([
        {
          volume: 80,
          channel: "alerts",
          maxQueueLength: 100,
          at: expect.any(Number),
          id: "alert-1",
          key: "ding.mp3",
          repeat: 1,
          start: 0,
        },
      ]);
    });

    it("sends the part of the sound a cut plays", async () => {
      const ding = { name: "Ding", file: "ding.mp3" };
      const [cut] = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert({ sound: { ...ding, start: 0.5, end: 1.5 } })]),
      );
      const [toEnd] = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert({ sound: { ...ding, start: 0.5, end: null } })]),
      );

      expect(cut).toMatchObject({ start: 0.5, end: 1.5 });
      expect(toEnd.start).toBe(0.5);
      expect(toEnd).not.toHaveProperty("end", expect.anything());
    });

    it("gives each alert its own queue when simultaneous", async () => {
      const sent = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert()], true),
      );

      expect(sent[0].channel).toBe("alerts:alert-1");
    });

    it("sends an alert's media with its sound", async () => {
      const sent = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert({ media: picture })]),
      );

      expect(sent).toEqual([
        expect.objectContaining({ key: "ding.mp3", media: picture }),
      ]);
      expect(sent[0]).not.toHaveProperty("data", expect.anything());
    });

    it("sends an alert with only media, to hold its turn in the queue", async () => {
      const sent = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert({ sound: null, media: picture })]),
      );

      expect(sent).toEqual([
        {
          volume: 80,
          channel: "alerts",
          maxQueueLength: 100,
          at: expect.any(Number),
          id: "alert-1",
          media: picture,
          repeat: 1,
        },
      ]);
    });

    it("sends every matching alert in order", async () => {
      await writeFile(join(sounds, "pop.mp3"), bytes(9));
      const items = [
        alert({ id: "one" }),
        alert({
          id: "two",
          sound: { name: "Pop", file: "pop.mp3", start: 0, end: null },
        }),
      ];

      const sent = await run(TOKIO_EVENTS.FOLLOW, { user }, settings(items));

      expect(sent.map((a) => a.id)).toEqual(["one", "two"]);
    });

    it("shows the picture of an alert whose sound is missing", async () => {
      const sent = await run(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([
          alert({
            sound: { name: "Gone", file: "gone.mp3", start: 0, end: null },
            media: picture,
          }),
        ]),
      );

      expect(sent).toEqual([
        expect.objectContaining({ media: picture, key: undefined }),
      ]);
    });

    it("skips disabled, silent, unrelated and missing alerts", async () => {
      const items = [
        alert({ enabled: false }),
        alert({ sound: null }),
        alert({ trigger: trigger(TOKIO_EVENTS.SHARE) }),
        alert({
          sound: { name: "Gone", file: "gone.mp3", start: 0, end: null },
        }),
      ];

      expect(await run(TOKIO_EVENTS.FOLLOW, { user }, settings(items))).toEqual(
        [],
      );
    });

    it("reports the alerts whose sound is missing, for the caller to log", async () => {
      const logError = vi.spyOn(Logger, "error");
      const gone = alert({
        id: "gone",
        sound: { name: "Gone", file: "gone.mp3", start: 0, end: null },
      });
      const sent: AlertAudio[] = [];
      const onError = vi.fn();

      await service.handle(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([gone, alert()]),
        (audio) => sent.push(audio),
        onError,
      );

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        gone,
        expect.any(String),
        gone.trigger,
      );
      expect(sent.map((a) => a.id)).toEqual(["alert-1"]);
      expect(logError).not.toHaveBeenCalled();
    });

    it("checks a sound too big to cache without reading it", async () => {
      const big = new Uint8Array(CACHE_MAX_FILE_BYTES + 1);
      await writeFile(join(sounds, "long.mp3"), big);
      const items = [
        alert({
          sound: { name: "Long", file: "long.mp3", start: 0, end: null },
        }),
      ];
      const sent: AlertAudio[] = [];

      await Promise.all(
        Array.from({ length: 50 }, () =>
          service.handle(TOKIO_EVENTS.FOLLOW, { user }, settings(items), (a) =>
            sent.push(a),
          ),
        ),
      );

      expect(sent).toHaveLength(50);
      expect(sent.every((a) => a.key === "long.mp3" && !a.data)).toBe(true);
      expect(
        vi
          .mocked(readFile)
          .mock.calls.filter(([path]) => path === join(sounds, "long.mp3")),
      ).toHaveLength(0);
    });

    it("fires gift alerts once per combo, when it ends", async () => {
      const alerts = settings([alert({ trigger: trigger(TOKIO_EVENTS.GIFT) })]);

      expect(await run(TOKIO_EVENTS.GIFT, gift("5655", false), alerts)).toEqual(
        [],
      );
      expect(
        await run(TOKIO_EVENTS.GIFT, gift("5655", true), alerts),
      ).toHaveLength(1);
    });

    it("only fires gift alerts for the chosen gifts", async () => {
      const alerts = settings([
        alert({ trigger: trigger(TOKIO_EVENTS.GIFT, { gifts: [5655] }) }),
      ]);

      expect(
        await run(TOKIO_EVENTS.GIFT, gift("5655", true), alerts),
      ).toHaveLength(1);
      expect(await run(TOKIO_EVENTS.GIFT, gift("1", true), alerts)).toEqual([]);
    });

    describe("on every gift", () => {
      const everyGift = settings([
        alert({ trigger: trigger(TOKIO_EVENTS.GIFT, { every_gift: true }) }),
      ]);
      // A streak's update, and the event that ends it
      const update = (comboCount: number) =>
        gift("5655", false, { comboCount });
      const end = (comboCount: number) => gift("5655", true, { comboCount });

      // How many times the alerts play for each event, in order
      const plays = async (events: GiftEvent[], alerts = everyGift) => {
        const counts: number[] = [];
        for (const event of events) {
          const sent = await run(TOKIO_EVENTS.GIFT, event, alerts);
          counts.push(sent.reduce((sum, a) => sum + (a.repeat ?? 1), 0));
        }
        return counts;
      };

      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it("plays once for each gift sent, as the gift jar counts them", async () => {
        // The same count again is the gift sent again, a count that grows adds
        // the growth, and the end adds nothing
        expect(await plays([update(1), update(1), update(3), end(3)])).toEqual([
          1, 1, 2, 0,
        ]);
      });

      it("plays for gifts only the streak's end has", async () => {
        expect(await plays([update(1), end(2)])).toEqual([1, 1]);
      });

      it("skips an update that came late, not a new streak", async () => {
        expect(await plays([update(5), update(4)])).toEqual([5, 0]);

        vi.advanceTimersByTime(2000);
        expect(await plays([update(2)])).toEqual([2]);
      });

      it("plays once for a gift that can't be sent in a streak", async () => {
        const galaxy = gift("11046", true, { type: 2 });

        expect(await plays([galaxy, galaxy])).toEqual([1, 1]);
      });

      it("counts each viewer's streak apart", async () => {
        const other = (comboCount: number): GiftEvent => ({
          ...update(comboCount),
          user: { ...user, username: "Other", handle: "other" },
        });

        expect(await plays([update(1), other(1), update(2), other(3)])).toEqual(
          [1, 1, 1, 2],
        );
      });

      it("keeps counting while no alert plays on every gift", async () => {
        const atEnd = settings([
          alert({ trigger: trigger(TOKIO_EVENTS.GIFT) }),
        ]);

        expect(await plays([update(1), update(2)], atEnd)).toEqual([0, 0]);
        expect(await plays([update(3)])).toEqual([1]);
      });

      it("starts the streaks over when cleared, as their ends may be missed", async () => {
        expect(await plays([update(5)])).toEqual([5]);
        service.clear();
        expect(await plays([update(3)])).toEqual([3]);
      });

      it("counts the gifts a pause skipped, and keeps the streaks through its clear", async () => {
        expect(await plays([update(10)])).toEqual([10]);
        // The pause
        service.clear({ streaks: false });
        service.skip(TOKIO_EVENTS.GIFT, update(50));

        expect(await plays([update(51)])).toEqual([1]);
      });

      it("plays no more times than the queue takes", async () => {
        expect(await plays([update(250)])).toEqual([100]);
      });

      it("leaves alerts on the streak's end playing once, when it ends", async () => {
        const items = [
          alert({
            id: "every",
            trigger: trigger(TOKIO_EVENTS.GIFT, { every_gift: true }),
          }),
          alert({ id: "end", trigger: trigger(TOKIO_EVENTS.GIFT) }),
        ];
        const ids = async (event: GiftEvent) =>
          (await run(TOKIO_EVENTS.GIFT, event, settings(items))).map(
            (a) => a.id,
          );

        expect(await ids(update(1))).toEqual(["every"]);
        expect(await ids(update(2))).toEqual(["every"]);
        expect(await ids(end(2))).toEqual(["end"]);
      });
    });

    it("sends no sound checked while the alerts were cleared", async () => {
      const sent: AlertAudio[] = [];

      const handled = service.handle(
        TOKIO_EVENTS.FOLLOW,
        { user },
        settings([alert(), alert({ id: "two" })]),
        (audio) => sent.push(audio),
      );
      service.clear();
      await handled;

      expect(sent).toEqual([]);
    });

    it("fires chat alerts without a keyword on every message", async () => {
      const alerts = settings([alert({ trigger: trigger(TOKIO_EVENTS.CHAT) })]);

      expect(await run(TOKIO_EVENTS.CHAT, chat("hello"), alerts)).toHaveLength(
        1,
      );
    });

    it("only fires chat alerts on messages with the keyword", async () => {
      const alerts = settings([
        alert({ trigger: trigger(TOKIO_EVENTS.CHAT, { keyword: "hi" }) }),
      ]);

      expect(
        await run(TOKIO_EVENTS.CHAT, chat("Hi there!"), alerts),
      ).toHaveLength(1);
      expect(await run(TOKIO_EVENTS.CHAT, chat("this"), alerts)).toEqual([]);
    });

    describe("with Or triggers", () => {
      const either = (items: Partial<Alert>[], simultaneous = false) =>
        settings(
          items.map((item) =>
            alert({
              trigger: trigger(TOKIO_EVENTS.FOLLOW),
              also_triggers: [trigger(TOKIO_EVENTS.SHARE)],
              ...item,
            }),
          ),
          simultaneous,
        );

      it("plays on any of its triggers, and on no other event", async () => {
        const alerts = either([{}]);

        expect(await run(TOKIO_EVENTS.FOLLOW, { user }, alerts)).toHaveLength(
          1,
        );
        expect(
          await run(TOKIO_EVENTS.SHARE, { user, shareCount: 1 }, alerts),
        ).toHaveLength(1);
        expect(await run(TOKIO_EVENTS.CHAT, chat("hi"), alerts)).toEqual([]);
      });

      it("plays once when several rows take the event", async () => {
        const alerts = either([
          { also_triggers: [trigger(TOKIO_EVENTS.FOLLOW)] },
        ]);

        expect(await run(TOKIO_EVENTS.FOLLOW, { user }, alerts)).toHaveLength(
          1,
        );
      });

      it("skips a row whose filter fails", async () => {
        const alerts = either([
          {
            trigger: trigger(TOKIO_EVENTS.CHAT, { keyword: "hi" }),
            also_triggers: [trigger(TOKIO_EVENTS.GIFT, { gifts: [1] })],
          },
        ]);

        expect(await run(TOKIO_EVENTS.CHAT, chat("hi"), alerts)).toHaveLength(
          1,
        );
        expect(await run(TOKIO_EVENTS.CHAT, chat("bye"), alerts)).toEqual([]);
        expect(await run(TOKIO_EVENTS.GIFT, gift("2", true), alerts)).toEqual(
          [],
        );
        expect(
          await run(TOKIO_EVENTS.GIFT, gift("1", true), alerts),
        ).toHaveLength(1);
      });

      it("keeps one queue, whichever row fires", async () => {
        const [follow, share] = [
          await run(TOKIO_EVENTS.FOLLOW, { user }, either([{}], true)),
          await run(
            TOKIO_EVENTS.SHARE,
            { user, shareCount: 1 },
            either([{}], true),
          ),
        ];

        expect(follow[0].channel).toBe(share[0].channel);
      });

      it("lets the row that matched decide the repeat on every gift", async () => {
        vi.useFakeTimers();
        const alerts = either([
          {
            trigger: trigger(TOKIO_EVENTS.GIFT),
            also_triggers: [trigger(TOKIO_EVENTS.GIFT, { every_gift: true })],
          },
        ]);
        const repeats = async (event: GiftEvent) =>
          (await run(TOKIO_EVENTS.GIFT, event, alerts)).map((a) => a.repeat);

        // The streak's update only suits the second row, which repeats
        expect(await repeats(gift("5655", false, { comboCount: 3 }))).toEqual([
          3,
        ]);
        // Its end suits the first, which plays once
        expect(await repeats(gift("5655", true, { comboCount: 3 }))).toEqual([
          1,
        ]);
        vi.useRealTimers();
      });

      it("gives the matched row to onError", async () => {
        const gone = alert({
          trigger: trigger(TOKIO_EVENTS.CHAT),
          also_triggers: [trigger(EMOTE_TRIGGER)],
          sound: { name: "Gone", file: "gone.mp3", start: 0, end: null },
        });
        const onError = vi.fn();

        await service.handle(
          TOKIO_EVENTS.CHAT,
          chat("", "e1"),
          settings([gone]),
          () => {},
          onError,
        );

        // The Chat row takes any message first
        expect(onError).toHaveBeenCalledExactlyOnceWith(
          gone,
          expect.any(String),
          gone.trigger,
        );
        onError.mockClear();
        const emoteOnly = {
          ...gone,
          trigger: trigger(TOKIO_EVENTS.CHAT, { keyword: "zzz" }),
        };

        await service.handle(
          TOKIO_EVENTS.CHAT,
          chat("", "e1"),
          settings([emoteOnly]),
          () => {},
          onError,
        );

        expect(onError).toHaveBeenCalledExactlyOnceWith(
          emoteOnly,
          expect.any(String),
          emoteOnly.also_triggers[0],
        );
      });
    });

    it("fires emote alerts without picks on chats with any emote", async () => {
      const alerts = settings([alert({ trigger: trigger(EMOTE_TRIGGER) })]);

      expect(await run(TOKIO_EVENTS.CHAT, chat("", "e1"), alerts)).toHaveLength(
        1,
      );
      expect(await run(TOKIO_EVENTS.CHAT, chat("hello"), alerts)).toEqual([]);
      expect(await run(TOKIO_EVENTS.FOLLOW, { user }, alerts)).toEqual([]);
    });

    it("only fires emote alerts for the picked emotes, once per chat", async () => {
      const alerts = settings([
        alert({ trigger: trigger(EMOTE_TRIGGER, { emotes: ["e1"] }) }),
      ]);

      expect(
        await run(TOKIO_EVENTS.CHAT, chat("", "e1", "e1", "e2"), alerts),
      ).toHaveLength(1);
      expect(await run(TOKIO_EVENTS.CHAT, chat("", "e2"), alerts)).toEqual([]);
    });

    it("gives each alert one event plays its own queue when simultaneous", async () => {
      const items = [
        alert({ id: "chat", trigger: trigger(TOKIO_EVENTS.CHAT) }),
        alert({ id: "emote", trigger: trigger(EMOTE_TRIGGER) }),
      ];

      const sent = await run(
        TOKIO_EVENTS.CHAT,
        chat("", "e1"),
        settings(items, true),
      );

      expect(sent.map((a) => a.channel)).toEqual([
        "alerts:chat",
        "alerts:emote",
      ]);
    });

    it("gives the alerts of one group a queue, apart from the others'", async () => {
      const items = [
        alert({ id: "a", group: "Gifts" }),
        alert({ id: "b", group: "Gifts" }),
        alert({ id: "c", group: "Small" }),
        alert({ id: "d" }),
      ];
      const queues = async (simultaneous: boolean) =>
        (
          await run(
            TOKIO_EVENTS.FOLLOW,
            { user },
            settings(items, simultaneous),
          )
        ).map((a) => a.channel);

      expect(await queues(true)).toEqual([
        "alerts:group:Gifts",
        "alerts:group:Gifts",
        "alerts:group:Small",
        "alerts:d",
      ]);
      // All of them take turns
      expect(new Set(await queues(false))).toEqual(new Set(["alerts"]));
    });

    it("fires gift alerts only for streaks or gifts worth the coins", async () => {
      const streak = settings([
        alert({ trigger: trigger(TOKIO_EVENTS.GIFT, { min_coins: 10 }) }),
      ]);
      const each = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.GIFT, {
            min_coins: 10,
            every_gift: true,
          }),
        }),
      ]);
      // A streak of 5 gifts of 2 coins is worth 10, each gift 2
      const fives = (id: string, repeatEnd: boolean) =>
        gift(id, repeatEnd, { coins: 2, comboCount: 5 });

      expect(
        await run(TOKIO_EVENTS.GIFT, fives("1", true), streak),
      ).toHaveLength(1);
      expect(
        await run(
          TOKIO_EVENTS.GIFT,
          gift("2", true, { coins: 2, comboCount: 4 }),
          streak,
        ),
      ).toEqual([]);
      expect(await run(TOKIO_EVENTS.GIFT, fives("3", false), each)).toEqual([]);
      expect(
        await run(TOKIO_EVENTS.GIFT, gift("4", false, { coins: 10 }), each),
      ).toHaveLength(1);
    });

    it("ignores the coins once the alert has its own gifts", async () => {
      const picked = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.GIFT, { gifts: [5], min_coins: 1000 }),
        }),
      ]);

      expect(
        await run(TOKIO_EVENTS.GIFT, gift("5", true, { coins: 1 }), picked),
      ).toHaveLength(1);
    });

    it("fires alerts with roles only for viewers who have one of them", async () => {
      const alerts = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.GIFT, {
            roles: ["moderator", "superfan"],
          }),
        }),
      ]);
      const emotes = settings([
        alert({ trigger: trigger(EMOTE_TRIGGER, { roles: ["follower"] }) }),
      ]);
      const envelope = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.ENVELOPE, { roles: ["follower"] }),
        }),
      ]);
      // Roles left from another trigger
      const follow = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.FOLLOW, { roles: ["moderator"] }),
        }),
      ]);
      const share = settings([
        alert({
          trigger: trigger(TOKIO_EVENTS.SHARE, { roles: ["moderator"] }),
        }),
      ]);
      const superfan = { ...user, superfan: true };
      const sent = (viewer: typeof user) => ({
        ...gift("5", true),
        user: viewer,
      });

      expect(await run(TOKIO_EVENTS.GIFT, sent(user), alerts)).toEqual([]);
      expect(await run(TOKIO_EVENTS.GIFT, sent(superfan), alerts)).toHaveLength(
        1,
      );
      // A follow's viewer only just followed, so roles don't narrow it
      expect(await run(TOKIO_EVENTS.FOLLOW, { user }, follow)).toHaveLength(1);
      // A share comes without the viewer's roles
      expect(
        await run(TOKIO_EVENTS.SHARE, { user, shareCount: 1 }, share),
      ).toHaveLength(1);
      // Emotes check the chat's viewer
      expect(await run(TOKIO_EVENTS.CHAT, chat("", "e1"), emotes)).toEqual([]);
      // An envelope comes without a viewer
      expect(
        await run(TOKIO_EVENTS.ENVELOPE, undefined, envelope),
      ).toHaveLength(1);
    });

    it.each([TOKIO_EVENTS.MEMBER_JOIN, TOKIO_EVENTS.SUPER_FAN_JOIN] as const)(
      "fires %s alerts for anyone or only for the named viewer",
      async (type) => {
        const anyone = settings([alert({ trigger: trigger(type) })]);
        const named = settings([
          alert({ trigger: trigger(type, { user: "@Viewer" }) }),
        ]);
        const other = { ...user, username: "Other", handle: "other" };

        expect(await run(type, { user: other }, anyone)).toHaveLength(1);
        expect(await run(type, { user }, named)).toHaveLength(1);
        expect(await run(type, { user: other }, named)).toEqual([]);
      },
    );

    describe("text-to-speech", () => {
      const voice = { engine: "Edge", name: "Ava", lang: "en-US" };
      const tts = (message: string): AlertTts => ({
        voice,
        message,
        speed: 1.5,
        pitch: 0.8,
      });
      const speaking = (message: string, sound: Alert["sound"] = null) =>
        alert({
          trigger: trigger(TOKIO_EVENTS.GIFT),
          sound,
          tts: tts(message),
        });
      const said = (audio: AlertAudio) => Buffer.from(audio.data!).toString();
      const giftFrom = (username: string): GiftEvent => ({
        ...gift("5655", true),
        user: { ...user, username },
      });

      // The TTS settings, with no cooldown unless changed
      const withTts = (
        items: Alert[],
        change: (p: Profile["tts"]["protection"]) => void = () => {},
      ): AlertProfile => {
        const tts = structuredClone(defaultProfile.tts);
        tts.protection.cooldown = 0;
        change(tts.protection);
        return { ...settings(items), tts };
      };

      let prepareText: Mock;
      let generateBuffer: Mock;
      let sent: AlertAudio[];
      let onError: Mock;

      beforeEach(() => {
        vi.useFakeTimers();
        prepareText = vi.fn((text: string) => text);
        generateBuffer = vi.fn(async (text: string) => ({
          success: true,
          buffer: Buffer.from(text),
        }));
        service.setSpeaker({ prepareText, generateBuffer });
        sent = [];
        onError = vi.fn();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      const handle = (payload: GiftEvent, alerts: AlertProfile) =>
        service.handle(
          TOKIO_EVENTS.GIFT,
          payload,
          alerts,
          (audio) => sent.push(audio),
          onError,
        );

      // Runs the alerts, then lets the queued messages be made.
      const speak = async (payload: GiftEvent, alerts: AlertProfile) => {
        await handle(payload, alerts);
        await vi.advanceTimersByTimeAsync(0);
      };

      // Each message takes a second to make.
      const slowly = () =>
        generateBuffer.mockImplementation(async (text: string) => {
          await delay(1000);
          return { success: true, buffer: Buffer.from(text) };
        });

      it("speaks the message filled with the event, at its speed and pitch", async () => {
        await speak(
          gift("5655", true),
          withTts([speaking("Thanks {username} for the {gift}")]),
        );

        expect(generateBuffer).toHaveBeenCalledExactlyOnceWith(
          "Thanks Viewer for the Rose",
          voice,
          // So an engine that refused its account isn't asked
          { live: true },
        );
        expect(sent).toHaveLength(1);
        expect(said(sent[0])).toBe("Thanks Viewer for the Rose");
        expect(sent[0]).toMatchObject({
          volume: 80,
          channel: "alerts",
          id: "alert-1",
          key: expect.stringMatching(/^tts:/),
          filters: { speed: 1.5, pitch: 0.8 },
        });
      });

      it("speaks with the alert's media", async () => {
        await speak(
          gift("5655", true),
          withTts([{ ...speaking("Thanks"), media: picture }]),
        );

        expect(sent).toEqual([expect.objectContaining({ media: picture })]);
      });

      it("speaks instead of playing the sound", async () => {
        await speak(
          gift("5655", true),
          withTts([
            speaking("Thanks", {
              name: "Ding",
              file: "ding.mp3",
              start: 0,
              end: null,
            }),
          ]),
        );

        expect(sent.map(said)).toEqual(["Thanks"]);
      });

      it("stays silent when the TTS settings block the message", async () => {
        prepareText.mockReturnValue(null);
        const alerts = withTts([speaking("Thanks {username}")]);

        await speak(gift("5655", true), alerts);

        expect(prepareText).toHaveBeenCalledWith(
          "Thanks Viewer",
          alerts.tts,
          "Viewer",
        );
        expect(generateBuffer).not.toHaveBeenCalled();
        expect(sent).toEqual([]);
        expect(onError).not.toHaveBeenCalled();
      });

      describe("for a viewer on the TTS block list", () => {
        const blocking = (items: Alert[]): AlertProfile => {
          const alerts = withTts(items);
          alerts.tts.permissions.list = {
            enabled: true,
            white: [],
            black: ["@viewer"],
          };
          return alerts;
        };

        it("shows the media without the message", async () => {
          await speak(
            gift("5655", true),
            blocking([{ ...speaking("Thanks"), media: picture }]),
          );

          expect(generateBuffer).not.toHaveBeenCalled();
          expect(sent).toHaveLength(1);
          expect(sent[0]).toMatchObject({ id: "alert-1", media: picture });
          expect(sent[0].data).toBeUndefined();
          expect(sent[0].key).toBeUndefined();
          expect(sent[0].filters).toBeUndefined();
        });

        it("plays nothing for a message alone", async () => {
          await speak(gift("5655", true), blocking([speaking("Thanks")]));

          expect(generateBuffer).not.toHaveBeenCalled();
          expect(sent).toEqual([]);
        });
      });

      it("checks banned words in the event's values, not the message's own", async () => {
        const tts = new TTSService();
        service.setSpeaker({
          prepareText: tts.prepareText.bind(tts),
          generateBuffer,
        });
        const alerts = withTts(
          [speaking("Thanks {username} for the follow")],
          (p) => {
            p.banned = ["follow"];
          },
        );

        await speak(giftFrom("Viewer"), alerts);
        await speak(giftFrom("Follow Bot"), alerts);

        expect(sent.map(said)).toEqual(["Thanks Viewer for the follow"]);
      });

      it("skips a comment or translation over Max message length, as chat TTS does", async () => {
        const { tts } = withTts([]);
        tts.protection.comment_length = 10;
        const long = chat("a".repeat(11));
        const translated: ChatEvent = {
          ...chat("short"),
          comment: {
            ...chat("short").comment,
            translation: { text: "b".repeat(11), from: "en", to: "es" },
          },
        };
        const say = (message: string, payload: ChatEvent) =>
          service.speak({ ...speaking(message).tts!, message }, payload, tts);

        expect(await say("{comment}", long)).toMatchObject({ skipped: true });
        expect(await say("{translation}", translated)).toMatchObject({
          skipped: true,
        });
        // Not read, so its length doesn't count
        expect((await say("Hi {username}", long)).success).toBe(true);
        expect((await say("{comment}", translated)).success).toBe(true);
        expect(generateBuffer).toHaveBeenCalledTimes(2);
      });

      it("reports a message that can't be spoken", async () => {
        generateBuffer.mockResolvedValue({
          success: false,
          error: new Error("offline"),
        });
        const failing = speaking("Thanks");

        await speak(gift("5655", true), withTts([failing]));

        expect(onError).toHaveBeenCalledExactlyOnceWith(
          failing,
          "offline",
          failing.trigger,
        );
      });

      it("leaves a failed message's log to the caller, but logs a preview's", async () => {
        const logError = vi.spyOn(Logger, "error");
        generateBuffer.mockResolvedValue({
          success: false,
          error: new Error("offline"),
        });
        const failing = speaking("Thanks");

        await speak(gift("5655", true), withTts([failing]));
        expect(logError).not.toHaveBeenCalled();

        await service.speak(tts("Thanks"), { user }, defaultProfile.tts);
        expect(logError).toHaveBeenCalledOnce();
      });

      it("speaks a live message, Overlay Studio's, unlogged and from the cache", async () => {
        const logError = vi.spyOn(Logger, "error");
        const live = { live: true };

        const said = await service.speak(
          tts("Hi {username}"),
          { user },
          defaultProfile.tts,
          live,
        );
        await service.speak(tts("Hi {username}"), { user }, defaultProfile.tts);
        expect(Buffer.from(said.data!).toString()).toBe(`Hi ${user.username}`);
        expect(generateBuffer).toHaveBeenCalledExactlyOnceWith(
          `Hi ${user.username}`,
          voice,
          live,
        );

        generateBuffer.mockResolvedValue({ success: false, error: "paused" });
        const failed = await service.speak(
          tts("Bye"),
          { user },
          defaultProfile.tts,
          live,
        );
        expect(failed).toEqual({ success: false, error: "paused" });
        expect(logError).not.toHaveBeenCalled();
      });

      it("makes the same message once", async () => {
        const alerts = withTts([speaking("Thanks for the {gift}")]);

        await speak(gift("5655", true), alerts);
        await speak(gift("5655", true), alerts);

        expect(generateBuffer).toHaveBeenCalledOnce();
        expect(sent.map(said)).toEqual([
          "Thanks for the Rose",
          "Thanks for the Rose",
        ]);
        // The window's copies of a sound share a decode by its key
        expect(sent[1].key).toBe(sent[0].key);
      });

      it("makes the message again for another voice of the same name", async () => {
        const withVoice = (id: string) => {
          const item = speaking("Thanks");
          item.tts!.voice = {
            engine: "ElevenLabs",
            name: "Ava",
            lang: "mul",
            id,
          };
          return withTts([item]);
        };

        await speak(gift("5655", true), withVoice("a1"));
        await speak(gift("5655", true), withVoice("b2"));

        expect(generateBuffer).toHaveBeenCalledTimes(2);
        expect(sent[1].key).not.toBe(sent[0].key);
      });

      it("makes one message for the gifts an update adds, on every gift", async () => {
        const everyGift = {
          ...speaking("Thanks {username}"),
          trigger: trigger(TOKIO_EVENTS.GIFT, { every_gift: true }),
        };

        await speak(
          gift("5655", false, { comboCount: 3 }),
          withTts([everyGift]),
        );

        expect(generateBuffer).toHaveBeenCalledOnce();
        // Sent once, for the window to play 3 times
        expect(sent.map(said)).toEqual(["Thanks Viewer"]);
        expect(sent[0].repeat).toBe(3);
      });

      it("says the streak's count so far, as the gift jar counts it", async () => {
        const everyGift = {
          ...speaking("{count} roses"),
          trigger: trigger(TOKIO_EVENTS.GIFT, { every_gift: true }),
        };
        const alerts = withTts([everyGift]);

        for (const comboCount of [1, 1, 3]) {
          await speak(gift("5655", false, { comboCount }), alerts);
        }

        expect(sent.map((a) => [said(a), a.repeat])).toEqual([
          ["1 roses", 1],
          ["2 roses", 1],
          ["4 roses", 2],
        ]);
      });

      it("says the whole streak's count when it ends", async () => {
        const alerts = withTts([speaking("{count} roses")]);

        for (const comboCount of [1, 1, 3]) {
          await speak(gift("5655", false, { comboCount }), alerts);
        }
        await speak(gift("5655", true, { comboCount: 3 }), alerts);

        expect(sent.map(said)).toEqual(["4 roses"]);
      });

      it("makes one message at a time, with the TTS cooldown between them", async () => {
        const alerts = withTts([speaking("Thanks {username}")], (p) => {
          p.cooldown = 2;
        });

        await handle(giftFrom("Ann"), alerts);
        await handle(giftFrom("Bob"), alerts);
        await vi.advanceTimersByTimeAsync(0);
        expect(sent.map(said)).toEqual(["Thanks Ann"]);

        await vi.advanceTimersByTimeAsync(2000);
        expect(sent.map(said)).toEqual(["Thanks Ann", "Thanks Bob"]);
        expect(sent[1].key).not.toBe(sent[0].key);
      });

      it("makes each alert's messages on its own, so a busy one holds up no other", async () => {
        slowly();
        const alerts = withTts([
          {
            // Each its own, or it would be made only once
            ...speaking("{username} says {comment}"),
            id: "chat",
            trigger: trigger(TOKIO_EVENTS.CHAT),
          },
          { ...speaking("Thanks {username}"), id: "gift" },
        ]);
        const chats = async (word: string) => {
          for (let i = 0; i < 5; i++) {
            await service.handle(
              TOKIO_EVENTS.CHAT,
              chat(`${word} ${i}`),
              alerts,
              (audio) => sent.push(audio),
              onError,
            );
          }
          await handle(giftFrom("Ann"), alerts);
          await vi.advanceTimersByTimeAsync(1000);
        };

        alerts.alerts.simultaneous = true;
        await chats("hi");
        expect(sent.map((a) => a.id)).toEqual(["chat", "gift"]);

        // One by one, in the order they came
        service.clear();
        sent.length = 0;
        alerts.alerts.simultaneous = false;
        await chats("bye");
        expect(sent.map((a) => a.id)).toEqual(["chat"]);
      });

      it("drops messages beyond the alerts' own queue length, not the TTS page's", async () => {
        slowly();
        const alerts = withTts([speaking("Thanks {username}")], (p) => {
          p.queue_length = 1;
        });
        alerts.alerts.queue_length = 2;

        // Ann is being made, Bob and Cid wait and Dee doesn't fit.
        for (const name of ["Ann", "Bob", "Cid", "Dee"]) {
          await handle(giftFrom(name), alerts);
        }
        await vi.advanceTimersByTimeAsync(4000);

        expect(generateBuffer).toHaveBeenCalledTimes(3);
        expect(sent.map(said)).toEqual([
          "Thanks Ann",
          "Thanks Bob",
          "Thanks Cid",
        ]);
        // Dee's message isn't even filled in
        expect(prepareText).toHaveBeenCalledTimes(3);
      });

      it("shows the picture alone when the voice can't speak, or has nothing to say", async () => {
        const alone = [
          expect.objectContaining({ media: picture, data: undefined }),
        ];
        generateBuffer.mockResolvedValue({ success: false });
        await speak(
          giftFrom("Ann"),
          withTts([{ ...speaking("Thanks {username}"), media: picture }]),
        );
        expect(onError).toHaveBeenCalledOnce();
        expect(sent).toEqual(alone);

        // A follow has no gift to name, which isn't a banned word
        sent.length = 0;
        const either = withTts([
          {
            ...speaking("{gift}"),
            trigger: trigger(TOKIO_EVENTS.GIFT),
            also_triggers: [trigger(TOKIO_EVENTS.FOLLOW)],
            media: picture,
          },
        ]);
        await service.handle(TOKIO_EVENTS.FOLLOW, { user }, either, (audio) =>
          sent.push(audio),
        );
        expect(sent).toEqual(alone);
        expect(onError).toHaveBeenCalledOnce();
      });

      it("shows the picture alone for a chat with nothing to read, and nothing for a banned word", async () => {
        const real = new TTSService();
        service.setSpeaker({
          prepareText: real.prepareText.bind(real),
          generateBuffer,
        });
        const alerts = withTts(
          [
            {
              ...speaking("{comment}"),
              trigger: trigger(TOKIO_EVENTS.CHAT),
              media: picture,
            },
          ],
          (p) => {
            p.banned = ["spoiler"];
          },
        );
        const says = async (content: string) => {
          sent.length = 0;
          await service.handle(
            TOKIO_EVENTS.CHAT,
            chat(content),
            alerts,
            (audio) => sent.push(audio),
            onError,
          );
          await vi.advanceTimersByTimeAsync(0);
          return sent.map(({ media, data }) => [media, !!data]);
        };

        expect(await says("!!!")).toEqual([[picture, false]]);
        expect(await says("hi")).toEqual([[picture, true]]);
        expect(await says("big spoiler")).toEqual([]);

        expect(await says("🎉🎉")).toEqual([[picture, true]]);
        alerts.tts.format.remove_emojis = true;
        expect(await says("🎉🎉")).toEqual([[picture, false]]);
        expect(onError).not.toHaveBeenCalled();
      });

      it("leaves out what its other triggers send, and reads the rest as written", async () => {
        const alerts = withTts([
          {
            ...speaking("Thanks {username} for {count} {gift} {typo}"),
            trigger: trigger(TOKIO_EVENTS.GIFT),
            also_triggers: [trigger(TOKIO_EVENTS.FOLLOW)],
          },
        ]);
        await service.handle(
          TOKIO_EVENTS.FOLLOW,
          { user },
          alerts,
          (audio) => sent.push(audio),
          onError,
        );
        await vi.advanceTimersByTimeAsync(0);

        expect(sent.map(said)).toEqual(["Thanks Viewer for   {typo}"]);
      });

      it("drops the waiting messages and the one being made when cleared", async () => {
        slowly();
        const alerts = withTts([speaking("Thanks {username}")]);

        await handle(giftFrom("Ann"), alerts);
        await handle(giftFrom("Bob"), alerts);
        service.clear();
        await vi.advanceTimersByTimeAsync(3000);

        expect(generateBuffer).toHaveBeenCalledOnce();
        expect(sent).toEqual([]);
      });

      it("drops one alert's messages, the one being made too, and no other's", async () => {
        slowly();
        const message = speaking("Thanks {username}");
        const alerts = withTts([message, { ...message, id: "alert-2" }]);
        alerts.alerts.simultaneous = true;

        await handle(giftFrom("Ann"), alerts);
        await handle(giftFrom("Bob"), alerts);
        service.drop("alert-1");
        await vi.advanceTimersByTimeAsync(3000);
        expect(sent.map((a) => [a.id, said(a)])).toEqual([
          ["alert-2", "Thanks Ann"],
          ["alert-2", "Thanks Bob"],
        ]);

        // Turned on again, it speaks
        sent.length = 0;
        await handle(giftFrom("Cid"), alerts);
        await vi.advanceTimersByTimeAsync(3000);
        expect(sent.map((a) => a.id).sort()).toEqual(["alert-1", "alert-2"]);
      });
    });
  });

  describe("hevcOf", () => {
    it("finds the videos phones record, which streams play without a picture", async () => {
      const media = join(root, "media");
      await mkdir(media);
      service.setMediaFolder(media);
      const track = (name: string) =>
        Buffer.concat([
          bytes(9, 9),
          Buffer.from(name),
          Buffer.alloc(6),
          bytes(1),
        ]);
      const files = {
        "phone.mp4": track("hvc1"),
        "editor.mp4": track("hev1"),
        "fine.mp4": track("avc1"),
        // The word alone, as a title could have it
        "named.mp4": Buffer.from("all about hvc1 video"),
        "clip.webm": track("hvc1"),
      };
      for (const [file, data] of Object.entries(files)) {
        await writeFile(join(media, file), data);
      }

      const found = await service.hevcOf(
        [...Object.keys(files), "gone.mp4"].map((file) => ({
          name: file,
          file,
        })),
      );

      expect(found.map(({ file }) => file)).toEqual([
        "phone.mp4",
        "editor.mp4",
      ]);
    });

    it("reads one video at a time, as each is held whole", async () => {
      const media = join(root, "media");
      await mkdir(media);
      service.setMediaFolder(media);
      let [reading, most] = [0, 0];
      vi.mocked(readFile).mockImplementation(async () => {
        most = Math.max(most, ++reading);
        await delay(1);
        reading--;
        return Buffer.from("video");
      });
      onTestFinished(() => {
        vi.mocked(readFile).mockReset();
      });

      const names = ["a.mp4", "b.mp4", "c.mp4"];
      await service.hevcOf(names.map((file) => ({ name: file, file })));

      expect(readFile).toHaveBeenCalledTimes(3);
      expect(most).toBe(1);
    });
  });

  describe("readSound", () => {
    it("never reads outside the sounds folder", async () => {
      await writeFile(join(root, "secret.mp3"), bytes(7));

      const res = await service.readSound("../secret.mp3", false);

      expect(res.success).toBe(false);
    });

    it("keeps the most recently used sounds that fit in memory", async () => {
      // The largest cached files, so one more than fit pushes one out.
      const fit = CACHE_MAX_BYTES / CACHE_MAX_FILE_BYTES;
      const names = Array.from({ length: fit + 1 }, (_, i) => `s${i}.mp3`);
      await Promise.all(
        names.map((name, i) => {
          const data = new Uint8Array(CACHE_MAX_FILE_BYTES);
          data[0] = i;
          return writeFile(join(sounds, name), data);
        }),
      );

      for (const name of names.slice(0, fit)) await service.readSound(name);
      // Using s0 again makes s1 the oldest.
      await service.readSound("s0.mp3");
      await service.readSound(names[fit]);

      await unlink(join(sounds, "s0.mp3"));
      await unlink(join(sounds, "s1.mp3"));

      expect((await service.readSound("s0.mp3")).data?.[0]).toBe(0);
      expect((await service.readSound("s1.mp3", false)).success).toBe(false);
    });

    it("reads sounds too big to cache from disk every time", async () => {
      const name = "long.mp3";
      await writeFile(
        join(sounds, name),
        new Uint8Array(CACHE_MAX_FILE_BYTES + 1),
      );

      expect((await service.readSound(name)).success).toBe(true);
      await unlink(join(sounds, name));

      expect((await service.readSound(name, false)).success).toBe(false);
    });

    it("deleteSound removes the file and the cached copy", async () => {
      await service.readSound("ding.mp3");

      expect((await service.deleteSound("ding.mp3")).success).toBe(true);

      expect(await readdir(sounds)).toEqual([]);
      expect((await service.readSound("ding.mp3", false)).success).toBe(false);
    });

    it("doesn't cache a sound deleted while it was read", async () => {
      let finish!: () => void;
      const held = new Promise<void>((resolve) => (finish = resolve));
      // Not from disk: the delete could get there before the read opens the file
      vi.mocked(readFile).mockImplementationOnce(async () => {
        await held;
        return Buffer.from([1, 2, 3]);
      });

      const reading = service.readSound("ding.mp3");
      await service.deleteSound("ding.mp3");
      finish();

      expect((await reading).data).toEqual(bytes(1, 2, 3));
      expect((await service.readSound("ding.mp3", false)).success).toBe(false);
    });
  });

  describe("importSound", () => {
    let src: string;

    beforeEach(async () => {
      src = join(root, "src");
      await mkdir(src);
    });

    it("names the copy by its content and keeps the file name as label", async () => {
      await writeFile(join(src, "My Sound.MP3"), bytes(4, 5));

      const res = await service.importSound(join(src, "My Sound.MP3"));

      expect(res.success).toBe(true);
      expect(res.data?.name).toBe("My Sound");
      expect(res.data?.file).toMatch(/^[0-9a-f]{32}\.mp3$/);
      expect(await readFile(join(sounds, res.data!.file))).toEqual(
        Buffer.from([4, 5]),
      );
    });

    // Windows antivirus and indexers hold a file they just saw for a moment.
    it("waits out a file another program holds", async () => {
      await writeFile(join(src, "a.wav"), bytes(4, 5));
      vi.mocked(rename).mockRejectedValueOnce(
        Object.assign(new Error("EBUSY: rename"), { code: "EBUSY" }),
      );

      const res = await service.importSound(join(src, "a.wav"));

      expect(res.success).toBe(true);
      expect(await readdir(sounds)).toContain(res.data!.file);
    });

    it("stores the same audio once", async () => {
      await writeFile(join(src, "a.wav"), bytes(4, 5));
      await writeFile(join(src, "b.wav"), bytes(4, 5));

      const a = await service.importSound(join(src, "a.wav"));
      const b = await service.importSound(join(src, "b.wav"));

      expect(a.data?.file).toBe(b.data?.file);
      expect(await readdir(sounds)).toHaveLength(2); // ding.mp3 + the import
    });

    it("refuses sounds too big to keep in memory", async () => {
      await writeFile(join(src, "long.mp3"), new Uint8Array(9 * 1024 * 1024));

      const res = await service.importSound(join(src, "long.mp3"));

      expect(res.success).toBe(false);
      expect(await readdir(sounds)).toEqual(["ding.mp3"]);
    });

    it("rejects formats that are not audio", async () => {
      await writeFile(join(src, "notes.txt"), "hi");

      const res = await service.importSound(join(src, "notes.txt"));

      expect(res.success).toBe(false);
      expect(res.error).toContain("Unsupported format");
    });
  });

  describe("media", () => {
    let src: string;
    let media: string;

    beforeEach(async () => {
      src = join(root, "src");
      media = join(root, "media");
      await mkdir(src);
      await mkdir(media);
      service.setMediaFolder(media);
    });

    it("names an imported image or video by its content", async () => {
      await writeFile(join(src, "Party.GIF"), bytes(4, 5));

      const res = await service.importMedia(join(src, "Party.GIF"));

      expect(res.data?.name).toBe("Party");
      expect(res.data?.file).toMatch(/^[0-9a-f]{32}\.gif$/);
      expect(await readdir(media)).toEqual([res.data!.file]);
    });

    it("refuses files that are too big, or not images or videos", async () => {
      await writeFile(join(src, "icon.svg"), "<svg/>");
      await writeFile(join(src, "song.mp3"), bytes(1));
      // Sparse, so nothing big is written
      await writeFile(join(src, "long.mp4"), "");
      await truncate(join(src, "long.mp4"), MEDIA_MAX_BYTES + 1);

      for (const name of ["icon.svg", "song.mp3", "long.mp4"]) {
        expect((await service.importMedia(join(src, name))).success).toBe(
          false,
        );
      }
      expect(await readdir(media)).toEqual([]);
    });

    it("deletes a file", async () => {
      await writeFile(join(media, "a.png"), bytes(1));

      expect((await service.deleteMedia("a.png")).success).toBe(true);
      expect(await readdir(media)).toEqual([]);
    });
  });

  describe("downloadMedia", () => {
    let media: string;
    let logError: MockInstance<typeof Logger.error>;

    beforeEach(async () => {
      media = join(root, "media");
      await mkdir(media);
      service.setMediaFolder(media);
      logError = vi.spyOn(Logger, "error").mockImplementation(() => {});
    });

    const tail = [0, 0, 0, 0, 0, 0, 0, 0];
    const ascii = (text: string) => [...Buffer.from(text, "latin1")];
    const SAMPLES = [
      ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...tail]],
      ["jpg", [0xff, 0xd8, 0xff, 0xe0, ...tail]],
      ["gif", [...ascii("GIF87a"), ...tail]],
      ["gif", [...ascii("GIF89a"), ...tail]],
      ["webp", [...ascii("RIFF"), 1, 0, 0, 0, ...ascii("WEBPVP8 ")]],
      ["mp4", [0, 0, 0, 0x18, ...ascii("ftypisom"), ...tail]],
      ["webm", [0x1a, 0x45, 0xdf, 0xa3, ...ascii("webm"), ...tail]],
    ] as const;
    const png = () => bytes(...SAMPLES[0][1]);

    // A response that says it's a page, whatever it holds
    const respond = (body: BodyInit | null, init: ResponseInit = {}) =>
      vi.fn(
        async (_url: string, _init?: RequestInit) =>
          new Response(body, {
            headers: { "content-type": "text/html" },
            ...init,
          }),
      );

    it.each(SAMPLES)(
      "keeps a %s by its bytes, whatever the link says",
      async (ext, signature) => {
        vi.stubGlobal("fetch", respond(bytes(...signature)));

        const res = await service.downloadMedia(
          "https://example.com/files/Party%20Time.txt?x=1",
        );

        expect(res.data?.name).toBe("Party Time");
        expect(res.data?.file).toMatch(new RegExp(`^[0-9a-f]{32}\\.${ext}$`));
        expect(await readdir(media)).toEqual([res.data!.file]);
      },
    );

    it("names a file after the host when the link has no file name", async () => {
      vi.stubGlobal("fetch", respond(png()));

      const res = await service.downloadMedia("http://example.com/");

      expect(res.data?.name).toBe("example.com");
    });

    it.each([
      ["an HTML page", "<!doctype html><script>alert(1)</script>"],
      ["an SVG", '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'],
      ["a script", "alert(document.cookie)"],
      ["a zip", bytes(0x50, 0x4b, 0x03, 0x04, ...tail)],
      ["a wav", bytes(...ascii("RIFF"), 1, 0, 0, 0, ...ascii("WAVEfmt "))],
      // They start like an MP4, which they'd be saved as
      ["an AVIF", bytes(0, 0, 0, 0x20, ...ascii("ftypavif"), ...tail)],
      ["a HEIC", bytes(0, 0, 0, 0x18, ...ascii("ftypheic"), ...tail)],
      ["an M4A", bytes(0, 0, 0, 0x20, ...ascii("ftypM4A "), ...tail)],
    ])("refuses %s", async (_, body) => {
      vi.stubGlobal("fetch", respond(body));

      const res = await service.downloadMedia("https://example.com/a.png");

      expect(res).toMatchObject({ success: false, refused: "format" });
      expect(logError).toHaveBeenCalledOnce();
      expect(await readdir(media)).toEqual([]);
    });

    it.each([
      "file:///C:/Windows/win.ini",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      "ftp://example.com/a.png",
      "https://user:secret@example.com/a.png",
      "https://user@example.com/a.png",
      `https://example.com/${"a".repeat(2048)}.png`,
      // Tokio's own server, as web pages refuse it
      "http://localhost:37891/a.png",
      "not a link",
      "",
    ])("refuses the link %s without fetching it", async (url) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const res = await service.downloadMedia(url);

      expect(res).toMatchObject({ success: false, refused: "link" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("refuses a failed response or an empty body", async () => {
      for (const fetchMock of [
        respond(png(), { status: 404 }),
        respond(null),
        respond(new Uint8Array(0)),
      ]) {
        vi.stubGlobal("fetch", fetchMock);
        expect(
          await service.downloadMedia("https://example.com/a.png"),
        ).toMatchObject({ success: false, refused: "download" });
      }
      expect(await readdir(media)).toEqual([]);
    });

    it("refuses a file that says it's too big before reading it", async () => {
      const pull = vi.fn();
      const cancel = vi.fn();
      vi.stubGlobal(
        "fetch",
        respond(new ReadableStream({ pull, cancel }, { highWaterMark: 0 }), {
          headers: { "content-length": `${MEDIA_MAX_BYTES + 1}` },
        }),
      );

      expect(
        await service.downloadMedia("https://example.com/a.mp4"),
      ).toMatchObject({ success: false, refused: "size" });
      expect(pull).not.toHaveBeenCalled();
      // Else it holds its connection until the timeout
      expect(cancel).toHaveBeenCalledOnce();
    });

    it("cancels the body of a failed response", async () => {
      const cancel = vi.fn();
      vi.stubGlobal(
        "fetch",
        respond(new ReadableStream({ cancel }, { highWaterMark: 0 }), {
          status: 404,
        }),
      );

      expect(
        await service.downloadMedia("https://example.com/a.mp4"),
      ).toMatchObject({ success: false, refused: "download" });
      expect(cancel).toHaveBeenCalledOnce();
    });

    it("stops downloading once the file is over the limit", async () => {
      const half = MEDIA_MAX_BYTES / 2;
      let pulled = 0;
      const cancel = vi.fn();
      // A stream, so the response doesn't say its size
      const body = new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(half + 1));
          if (++pulled === 4) controller.close();
        },
        cancel,
      });
      vi.stubGlobal("fetch", respond(body));

      expect(
        await service.downloadMedia("https://example.com/a.mp4"),
      ).toMatchObject({ success: false, refused: "size" });
      expect(cancel).toHaveBeenCalledOnce();
      expect(pulled).toBeLessThan(4);
      expect(await readdir(media)).toEqual([]);
    });

    it("gives up on a link that doesn't answer", async () => {
      const controller = new AbortController();
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValue(controller.signal);
      vi.stubGlobal(
        "fetch",
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      );

      const pending = service.downloadMedia("https://example.com/a.png");
      controller.abort(new DOMException("timeout", "TimeoutError"));

      expect(await pending).toMatchObject({
        success: false,
        refused: "download",
      });
      expect(timeout).toHaveBeenCalledWith(120_000);
    });
  });

  describe("showMedia", () => {
    const show = {
      id: "alert-1",
      file: "a.png",
      delay: 2,
      duration: 6.5,
      volume: 80,
      start: 0,
      end: null as number | null,
    };
    let sendToClient: Mock;

    beforeEach(() => {
      vi.useFakeTimers();
      sendToClient = vi.fn(() => true);
      service.setServer({ sendToClient });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("sends the media to the alert's overlay when its turn comes", () => {
      service.showMedia(show);
      service.showMedia({
        ...show,
        id: "alert-2",
        file: "b.WEBM",
        start: 1.5,
        end: 4,
      });

      vi.advanceTimersByTime(1999);
      expect(sendToClient).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(sendToClient.mock.calls).toEqual([
        [
          "alert-1",
          {
            type: "tokio:alert:media",
            data: {
              src: "/alerts/media/a.png",
              kind: "image",
              duration: 6.5,
              volume: 80,
              start: 0,
              end: null,
            },
          },
        ],
        [
          "alert-2",
          expect.objectContaining({
            data: expect.objectContaining({
              kind: "video",
              start: 1.5,
              end: 4,
            }),
          }),
        ],
      ]);
    });

    it("says when no page got it, from a Test or the LIVE", () => {
      const unseen = vi.fn();
      service.onMediaUnseen(unseen);
      service.showMedia(show);
      vi.advanceTimersByTime(2000);
      expect(unseen).not.toHaveBeenCalled();

      sendToClient.mockReturnValue(false);
      service.showMedia(show);
      service.showMedia({ ...show, id: "alert-2", test: true });
      vi.advanceTimersByTime(2000);
      expect(unseen.mock.calls).toEqual([
        ["alert-1", false],
        ["alert-2", true],
      ]);
    });

    it("hides what a stopped Test shows, only where it shows", () => {
      service.showMedia(show);
      vi.advanceTimersByTime(2000);
      sendToClient.mockClear();

      service.hideMedia("alert-2");
      expect(sendToClient).not.toHaveBeenCalled();
      service.hideMedia("alert-1");
      service.hideMedia("alert-1");
      expect(sendToClient.mock.calls).toEqual([
        ["alert-1", { type: "tokio:alert:clear" }],
      ]);
    });

    it("never shows what a Test stopped before its turn had waiting", () => {
      service.showMedia({ ...show, delay: 0.1, test: true });
      service.showMedia({ ...show, id: "alert-2", delay: 0.1, test: true });
      // The LIVE's go on
      service.showMedia({ ...show, file: "live.png" });
      vi.advanceTimersByTime(50);

      service.hideMedia("alert-1");
      vi.runAllTimers();

      expect(
        sendToClient.mock.calls.map(([id, p]) => [id, p.data?.src]),
      ).toEqual([
        ["alert-2", "/alerts/media/a.png"],
        ["alert-1", "/alerts/media/live.png"],
      ]);
    });

    it("drops what an alert has waiting, but not what it shows or its Test's", () => {
      service.showMedia({ ...show, delay: 0, file: "on.png" });
      vi.advanceTimersByTime(0);
      service.showMedia(show);
      service.showMedia({ ...show, id: "alert-2" });
      service.showMedia({ ...show, file: "test.png", test: true });

      service.drop("alert-1");
      vi.runAllTimers();

      expect(
        sendToClient.mock.calls.map(([id, p]) => [id, p.type, p.data?.src]),
      ).toEqual([
        ["alert-1", "tokio:alert:media", "/alerts/media/on.png"],
        ["alert-2", "tokio:alert:media", "/alerts/media/a.png"],
        ["alert-1", "tokio:alert:media", "/alerts/media/test.png"],
      ]);
    });

    it("tells Overlay Studio when the media shows, for its embeds", () => {
      const shown = vi.fn();
      service.onMediaShow(shown);
      service.showMedia(show);

      vi.advanceTimersByTime(1999);
      expect(shown).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(shown).toHaveBeenCalledExactlyOnceWith(
        "alert-1",
        expect.objectContaining({ kind: "image", duration: 6.5 }),
      );
    });

    it("keeps the numbers in range", () => {
      service.showMedia({
        ...show,
        delay: -1,
        duration: 1e12,
        volume: 150,
        start: -1,
        end: 1e12,
      });
      vi.advanceTimersByTime(0);

      expect(sendToClient.mock.calls[0][1].data).toMatchObject({
        duration: 24 * 60 * 60,
        volume: 100,
        start: 0,
        end: 24 * 60 * 60,
      });
    });

    it("encodes the file's name in the media's link", () => {
      service.showMedia({ ...show, file: "my clip#1.png" });
      vi.runAllTimers();

      expect(sendToClient.mock.calls[0][1].data.src).toBe(
        "/alerts/media/my%20clip%231.png",
      );
    });

    it("refuses paths, other files and numbers that aren't", () => {
      const warn = vi.spyOn(Logger, "warn");
      const refused = [
        { file: "../a.png" },
        { file: "dir/a.png" },
        { file: "a.svg" },
        { delay: NaN },
        { volume: Infinity },
        { start: NaN },
        { end: Infinity },
      ];

      for (const change of refused) service.showMedia({ ...show, ...change });
      vi.runAllTimers();

      expect(sendToClient).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(refused.length);
    });

    it("drops the media waiting on clear, and hides what overlays show", () => {
      service.showMedia({ ...show, delay: 0 });
      vi.advanceTimersByTime(0);
      service.showMedia({ ...show, id: "alert-2" });

      service.clear();
      vi.runAllTimers();
      service.clear();

      expect(sendToClient.mock.calls.map(([id, p]) => [id, p.type])).toEqual([
        ["alert-1", "tokio:alert:media"],
        ["alert-1", "tokio:alert:clear"],
      ]);
    });
  });

  describe("MyInstants", () => {
    const SOUND_URL = "https://www.myinstants.com/media/sounds/movie_1.mp3";

    it("refuses to fetch other hosts", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      for (const url of [
        "https://evil.example/x.mp3",
        "https://www.myinstants.com.evil.example/x.mp3",
        "http://www.myinstants.com/x.mp3",
        "not a url",
      ]) {
        expect((await service.fetchSound(url)).success).toBe(false);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fetches a sound once, then serves it from memory", async () => {
      const fetchMock = vi.fn(async () => new Response(bytes(1, 1)));
      vi.stubGlobal("fetch", fetchMock);

      await service.fetchSound(SOUND_URL);
      const res = await service.fetchSound(SOUND_URL);

      expect(res.data).toEqual(bytes(1, 1));
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("downloads a sound to disk only once", async () => {
      const fetchMock = vi.fn(async () => new Response(bytes(1, 1)));
      vi.stubGlobal("fetch", fetchMock);

      const first = await service.downloadSound(SOUND_URL, "BRUH");
      // A new instance has no memory cache, so only the file can stop a fetch.
      const fresh = new AlertsService();
      fresh.setSoundsFolder(sounds);
      const again = await fresh.downloadSound(SOUND_URL, "BRUH");

      expect(first).toEqual(again);
      expect(first.data?.name).toBe("BRUH");
      expect(await readdir(sounds)).toContain(first.data?.file);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("saves nothing when MyInstants doesn't send the sound", async () => {
      const fetchMock = vi.fn(
        async () => new Response("gone", { status: 404 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const failed = await service.downloadSound(SOUND_URL, "BRUH");
      await service.downloadSound(SOUND_URL, "BRUH");

      expect(failed.success).toBe(false);
      expect(await readdir(sounds)).toEqual(["ding.mp3"]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("saves a sound whole or not at all", async () => {
      const fetchMock = vi.fn(async () => new Response(bytes(1, 1)));
      vi.stubGlobal("fetch", fetchMock);
      const actual =
        await vi.importActual<typeof import("node:fs/promises")>(
          "node:fs/promises",
        );
      vi.mocked(writeFile).mockImplementationOnce(async (file) => {
        await actual.writeFile(file, bytes(1));
        throw new Error("Disk full");
      });

      const failed = await service.downloadSound(SOUND_URL, "BRUH");
      const left = await readdir(sounds);
      // A new instance has no memory cache, so only a file can stop a fetch.
      const fresh = new AlertsService();
      fresh.setSoundsFolder(sounds);
      const saved = await fresh.downloadSound(SOUND_URL, "BRUH");

      expect(failed.success).toBe(false);
      expect(left).toEqual(["ding.mp3"]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await readFile(join(sounds, saved.data!.file))).toEqual(
        Buffer.from([1, 1]),
      );
    });

    it("refuses a sound too big to keep", async () => {
      // A stream, so the response doesn't say its size
      const body = () =>
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(CACHE_MAX_FILE_BYTES + 1));
            controller.close();
          },
        });
      const fetchMock = vi.fn(async () => new Response(body()));
      vi.stubGlobal("fetch", fetchMock);

      expect((await service.downloadSound(SOUND_URL, "Long")).success).toBe(
        false,
      );
      expect((await service.fetchSound(SOUND_URL)).success).toBe(false);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await readdir(sounds)).toEqual(["ding.mp3"]);
    });

    it("stops downloading a sound once it's over the limit", async () => {
      const half = CACHE_MAX_FILE_BYTES / 2;
      let pulled = 0;
      const cancel = vi.fn();
      const body = new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(half + 1));
          if (++pulled === 4) controller.close();
        },
        cancel,
      });
      vi.stubGlobal("fetch", async () => new Response(body));

      expect((await service.fetchSound(SOUND_URL)).success).toBe(false);
      expect(cancel).toHaveBeenCalledOnce();
      expect(pulled).toBeLessThan(4);
    });

    it("refuses a sound with no body, or an empty one", async () => {
      const fetchMock = vi.fn(async () => new Response(null));
      vi.stubGlobal("fetch", fetchMock);
      expect((await service.fetchSound(SOUND_URL)).success).toBe(false);

      fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(0)));
      expect((await service.downloadSound(SOUND_URL, "Empty")).success).toBe(
        false,
      );
      expect(await readdir(sounds)).toEqual(["ding.mp3"]);
    });

    it("refuses a sound that says it's too big before reading it", async () => {
      const arrayBuffer = vi.fn();
      const headers = { "content-length": `${CACHE_MAX_FILE_BYTES + 1}` };
      vi.stubGlobal("fetch", async () => ({
        ok: true,
        headers: new Headers(headers),
        arrayBuffer,
      }));

      expect((await service.fetchSound(SOUND_URL)).success).toBe(false);
      expect(arrayBuffer).not.toHaveBeenCalled();
    });

    it("parses search results with the file each saves to", async () => {
      const html = await readFile(FIXTURE, "utf-8");
      const fetchMock = vi.fn(async (url: string) =>
        url.endsWith(".mp3") ? new Response(bytes(1)) : htmlResponse(html),
      );
      vi.stubGlobal("fetch", fetchMock);
      const download = await service.downloadSound(SOUND_URL, "BRUH");

      const res = await service.search("bruh");

      expect(fetchMock).toHaveBeenLastCalledWith(
        "https://www.myinstants.com/search/?name=bruh&page=1",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(res).toEqual({
        success: true,
        data: {
          hasNextPage: false,
          sounds: [
            { name: "BRUH", url: SOUND_URL, file: download.data?.file },
            {
              name: "yeah boiii i i i",
              url: "https://www.myinstants.com/media/sounds/yeah-boiii-i-i-i.mp3",
              file: expect.stringMatching(/^[0-9a-f]{32}\.mp3$/),
            },
          ],
        },
      });
    });

    it("reads a sound's name as its text, with the entities decoded", async () => {
      const html = `<div id="instants_container"><div class="instants result-page"><div class="instant"><div><div></div></div><button class="small-button" onclick="play(&#39;/media/sounds/a&amp;b.mp3&#39;, &#39;loader-1&#39;)"></button><a class="link-secondary instant-link"> Tom &amp; <b>Jerry</b>&#x27;s &lt;3 &#233;&#128512; &quot;x&quot; </a></div></div><div class="instant"><button onclick="play('/media/sounds/out.mp3')"></button><a class="instant-link">Out</a></div></div>`;
      vi.stubGlobal("fetch", async () => htmlResponse(html));

      const res = await service.search("tom");

      expect(res.data?.sounds).toEqual([
        {
          name: `Tom & Jerry's <3 é😀 "x"`,
          url: "https://www.myinstants.com/media/sounds/a&b.mp3",
          file: expect.stringMatching(/^[0-9a-f]{32}\.mp3$/),
        },
      ]);
    });

    it("reports a next page when the page is full", async () => {
      const instant = (i: number) =>
        `<div class="instant"><button class="small-button" onclick="play('/media/sounds/${i}.mp3', 'loader-${i}', '${i}')"></button><a class="instant-link">Sound ${i}</a></div>`;
      const html = `<div id="instants_container"><div class="instants result-page">${Array.from({ length: 36 }, (_, i) => instant(i)).join("")}</div></div>`;
      vi.stubGlobal("fetch", async () => htmlResponse(html));

      const res = await service.getTrending(2);

      expect(res.data?.sounds).toHaveLength(36);
      expect(res.data?.hasNextPage).toBe(true);
    });

    it("treats a 404 as the end of the results", async () => {
      vi.stubGlobal("fetch", async () => htmlResponse("", 404));

      expect(await service.search("nothing", 9)).toEqual({
        success: true,
        data: { sounds: [], hasNextPage: false },
      });
    });

    it("fails on other errors and invalid pages", async () => {
      vi.stubGlobal("fetch", async () => htmlResponse("", 500));

      expect((await service.search("x")).success).toBe(false);
      expect((await service.getTrending(0)).success).toBe(false);
    });

    it("gives up on a request that doesn't answer", async () => {
      const controller = new AbortController();
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValue(controller.signal);
      vi.stubGlobal(
        "fetch",
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      );

      const pending = service.search("x");
      controller.abort(new DOMException("timeout", "TimeoutError"));

      expect((await pending).success).toBe(false);
      expect(timeout).toHaveBeenCalledWith(15_000);
    });
  });
});
