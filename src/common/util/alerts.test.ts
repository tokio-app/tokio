import { ALERT_TRIGGERS } from "@/common/schemas";
import { CustomGift, EMOTE_TRIGGER, TOKIO_EVENTS } from "@/common/types";
import { describe, expect, it } from "vitest";
import {
  ALERT_MESSAGE_VARIABLES,
  alertGroups,
  countedVariables,
  createAlert,
  cutPart,
  formatAlertMessage,
  giftOptions,
  groupNamed,
  mediaKind,
} from "./alerts";
import { generateEventSample } from "./samples";

const user = { username: "Viewer", handle: "viewer", profilePictures: [] };

describe("formatAlertMessage", () => {
  it("fills the event's values", () => {
    const gift = {
      user,
      gift: {
        id: "5655",
        coins: 1,
        repeatEnd: true,
        type: 1,
        name: "Rose",
        comboCount: 3,
        image: "",
      },
    };

    expect(
      formatAlertMessage("{username} ({handle}) sent {count} {gift}", gift),
    ).toBe("Viewer (viewer) sent 3 Rose");
  });

  it("fills Kicks' count and pinned message, as a cheer's", () => {
    const kicks = {
      user: { ...user, follower: false },
      kicks: 50,
      message: "gg",
    };

    expect(
      formatAlertMessage("{username}: {count} Kicks, {comment}", kicks),
    ).toBe("Viewer: 50 Kicks, gg");
  });

  it("names the song that is playing", () => {
    const songs = [
      { title: "Old", thumbnail: "", playing: false, played: true },
      { title: "Now", thumbnail: "", playing: true, played: false },
    ];

    expect(formatAlertMessage("Playing {song}", songs)).toBe("Playing Now");
  });

  it("fills {translation} with a chat's translation, else what was typed", () => {
    const chat = (translation?: {
      text: string;
      from: string;
      to: string;
    }) => ({
      user,
      comment: { content: "hola", emotes: [], lang: "es", translation },
    });
    const message = "{comment} / {translation}";

    expect(
      formatAlertMessage(message, chat({ text: "hi", from: "es", to: "en" })),
    ).toBe("hola / hi");
    expect(formatAlertMessage(message, chat())).toBe("hola / hola");
  });

  it("leaves variables the event doesn't have", () => {
    expect(
      formatAlertMessage("{username} {gift} {constructor}", { user }),
    ).toBe("Viewer {gift} {constructor}");
    expect(formatAlertMessage("Thanks {username}", undefined)).toBe(
      "Thanks {username}",
    );
  });

  // The picker lists these, so each must be filled for its trigger.
  it.each(ALERT_TRIGGERS)("fills every variable listed for %s", (trigger) => {
    const event = trigger === EMOTE_TRIGGER ? TOKIO_EVENTS.CHAT : trigger;
    const { data } = generateEventSample(event);
    const message = ALERT_MESSAGE_VARIABLES[trigger]
      .map((name) => `{${name}}`)
      .join(" ");

    expect(formatAlertMessage(message, data)).not.toMatch(/\{\w+\}/);
  });

  it("fills a sample's handle without the @, like a live one", () => {
    const { data } = generateEventSample(TOKIO_EVENTS.FOLLOW);

    expect(formatAlertMessage("{handle}", data)).not.toMatch(/^@/);
  });
});

describe("mediaKind", () => {
  it("tells images from videos by their extension, in any case", () => {
    expect(mediaKind("a.PNG")).toBe("image");
    expect(mediaKind("a.gif")).toBe("image");
    expect(mediaKind("clip.WebM")).toBe("video");
    expect(mediaKind("clip.mp4")).toBe("video");
  });

  it("knows nothing else", () => {
    for (const file of ["icon.svg", "ding.mp3", "mp4", "", "."]) {
      expect(mediaKind(file)).toBeNull();
    }
  });
});

describe("cutPart", () => {
  it("plays the cut, or the whole length when it doesn't fit", () => {
    expect(cutPart({ start: 1, end: 3 }, 10)).toEqual({ start: 1, stop: 3 });
    expect(cutPart({ start: 1, end: null }, 10)).toEqual({
      start: 1,
      stop: 10,
    });
    expect(cutPart({ start: 1, end: 30 }, 10)).toEqual({ start: 1, stop: 10 });
    expect(cutPart({ start: 12, end: null }, 10)).toEqual({
      start: 0,
      stop: 10,
    });
  });

  it("starts a cut from before the start at the start", () => {
    expect(cutPart({ start: -2, end: 3 }, 10)).toEqual({ start: 0, stop: 3 });
  });
});

describe("countedVariables", () => {
  it("leaves a Like's viewer and count to alerts, which play each batch", () => {
    expect(ALERT_MESSAGE_VARIABLES[TOKIO_EVENTS.LIKE]).toEqual([
      "username",
      "handle",
      "count",
    ]);
    expect(countedVariables(TOKIO_EVENTS.LIKE)).toEqual([]);
    expect(countedVariables(TOKIO_EVENTS.GIFT)).toEqual(
      ALERT_MESSAGE_VARIABLES[TOKIO_EVENTS.GIFT],
    );
  });
});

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

describe("giftOptions", () => {
  // Each costs its id in coins
  const gift = (value: number, label: string): CustomGift => ({
    value,
    label,
    img: "",
    coins: value,
  });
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
