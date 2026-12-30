import { TOKIO_EVENTS } from "@/common/types";
import { createAlert, defaultProfile } from "@/common/util";
import { alertClip, alertSound, gift } from "@test/fixtures";
import { describe, expect, it } from "vitest";
import {
  accepts,
  alertGroups,
  emoteOptions,
  giftOptions,
  groupNamed,
  soundClip,
  ttsDefaultsOf,
  waveform,
} from "./helper";

describe("an alert's group", () => {
  it("is listed once, in the alerts' order", () => {
    const items = ["", "Gifts", "Small", "Gifts"].map((group) => ({
      ...createAlert(),
      group,
    }));

    expect(alertGroups(items)).toEqual(["Gifts", "Small"]);
  });

  it("is named as typed, or as the group it names already is", () => {
    expect(groupNamed("  Big gifts ", ["Small"])).toBe("Big gifts");
    expect(groupNamed("small", ["Small"])).toBe("Small");
    expect(groupNamed("  ", ["Small"])).toBe("");
  });
});

describe("createAlert", () => {
  it("makes an enabled follow alert without a sound, named by its place", () => {
    expect(createAlert(2)).toEqual({
      id: expect.any(String),
      name: "alert-3",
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
      tts: null,
      media: null,
      volume: 100,
    });
  });

  it("gives each alert its own id", () => {
    expect(createAlert().id).not.toBe(createAlert().id);
  });
});

describe("accepts", () => {
  it("takes a reply asked for, once, never an older one's", () => {
    const asked = new Set(["a"]);
    const applied = new Map<string, number>();

    expect(accepts(asked, applied, { id: "b", request: 1 })).toBe(false);
    expect(accepts(asked, applied, { id: "a", request: 2 })).toBe(true);
    expect(accepts(asked, applied, { id: "a", request: 1 })).toBe(false);
    expect(accepts(asked, applied, { id: "a", request: 2 })).toBe(false);
    expect(accepts(asked, applied, { id: "a", request: 3 })).toBe(true);
  });
});

describe("ttsDefaultsOf", () => {
  it("takes the TTS page's voice, speed and pitch", () => {
    const tts = structuredClone(defaultProfile.tts);
    tts.filters = { speed: 1.5, pitch: 0.8, volume: 30 };

    expect(ttsDefaultsOf(tts)).toEqual({
      voice: tts.voice,
      speed: 1.5,
      pitch: 0.8,
    });
  });
});

describe("emoteOptions", () => {
  it("numbers the emotes in the order they were seen", () => {
    const emotes = [
      { id: "e1", image: "https://example.com/e1.png" },
      { id: "e2", image: "https://example.com/e2.png" },
    ];

    expect(emoteOptions(emotes, "en")).toEqual([
      { value: "e1", label: "Emote 1", img: "https://example.com/e1.png" },
      { value: "e2", label: "Emote 2", img: "https://example.com/e2.png" },
    ]);
  });
});

describe("giftOptions", () => {
  // The fixture's gifts cost their id in coins
  const rose = gift(1, "Rose");
  const heart = { ...gift(8, "Heart Me"), coins: 1 };
  const galaxy = gift(1000, "Galaxy");
  const lion = gift(29999, "Lion");

  it("adds the gifts saved from LIVEs to TikTok's, cheapest first, then by name", () => {
    const listed = [lion, rose];

    expect(giftOptions(listed, [galaxy, heart])).toEqual([
      heart,
      rose,
      galaxy,
      lion,
    ]);
    expect(listed).toEqual([lion, rose]);
  });

  it("lists a gift TikTok also has once, as TikTok has it", () => {
    expect(giftOptions([rose], [{ ...rose, label: "Old Rose" }])).toEqual([
      rose,
    ]);
  });
});

describe("soundClip", () => {
  it("plays a new sound whole, and keeps the cut of the alert's own", () => {
    const cut = alertClip("Airhorn", { start: 0.5, end: 1 });

    expect(soundClip(alertSound("Bell"), cut)).toEqual(alertClip("Bell"));
    expect(soundClip(alertSound("Bell"), null)).toEqual(alertClip("Bell"));
    expect(soundClip({ ...alertSound("Airhorn"), name: "Horn" }, cut)).toEqual({
      ...cut,
      name: "Horn",
    });
  });
});

describe("waveform", () => {
  // Samples of two channels
  const buffer = (...channels: number[][]) => ({
    length: channels[0].length,
    numberOfChannels: channels.length,
    getChannelData: (channel: number) => Float32Array.from(channels[channel]),
  });

  it("gives each slice its loudest sample over the channels, the loudest 1", () => {
    const peaks = waveform(
      buffer([0, -0.5, 0.25, 0, 0.125, 0], [0, 0, 0, 0.25, 0, -0.0625]),
      3,
    );

    expect(peaks).toEqual([1, 0.5, 0.25]);
  });

  it("covers every slice when there are more slices than samples", () => {
    expect(waveform(buffer([0.5, 1]), 4)).toEqual([0.5, 0.5, 1, 1]);
  });

  it("stays flat for silence", () => {
    expect(waveform(buffer([0, 0, 0]), 3)).toEqual([0, 0, 0]);
  });
});
