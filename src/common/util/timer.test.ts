import { describe, expect, it } from "vitest";
import { TimerSettings, TimerSettingsSchema } from "../schemas/timer";
import { formatAdded, timerTriggers } from "./timer";

describe("formatAdded", () => {
  it("gives seconds, then minutes, then hours", () => {
    expect(formatAdded(5_000, "en")).toBe("5s");
    expect(formatAdded(30_000, "en")).toBe("30s");
    expect(formatAdded(90_000, "en")).toBe("1:30");
    expect(formatAdded(3_600_000, "en")).toBe("1:00:00");
    expect(formatAdded(3_725_000, "en")).toBe("1:02:05");
  });

  it("keeps tenths under 10 s, rounds to the second above, and drops the sign", () => {
    expect(formatAdded(500, "en")).toBe("0.5s");
    expect(formatAdded(1_520, "en")).toBe("1.5s");
    expect(formatAdded(59_600, "en")).toBe("1:00");
    expect(formatAdded(-300_000, "en")).toBe("5:00");
  });

  it("writes tenths as the language does", () => {
    expect(formatAdded(1_520, "es-419")).toBe("1.5s");
    expect(formatAdded(1_520, "pt-BR")).toBe("1,5s");
  });
});

describe("TimerSettingsSchema's names", () => {
  it("are blank by default, and keep what the streamer typed", () => {
    const names = (saved: Record<string, string>) =>
      TimerSettingsSchema.parse({ look: { names: saved } }).look.names;

    expect(names({})).toEqual({
      coin: "",
      likes: "",
      superfan: "",
      follow: "",
      share: "",
      chat: "",
      sub: "",
      gift_sub: "",
      bit: "",
      kick: "",
      superchat: "",
    });
    // An English name in a Spanish Tokio too
    expect(names({ follow: "Follow", share: "Compartir" })).toMatchObject({
      follow: "Follow",
      share: "Compartir",
    });
  });
});

describe("timerTriggers", () => {
  const settings = (
    change: (s: TimerSettings) => void = () => {},
  ): TimerSettings => {
    const s = TimerSettingsSchema.parse({});
    change(s);
    return s;
  };

  it("lists the triggers that add time, with their counts and the multiplier", () => {
    expect(
      timerTriggers(
        settings((s) => {
          s.multiplier = 2;
          s.seconds.coin = 0.5;
          s.seconds.likes_every = 50;
        }),
        "en",
      ),
    ).toEqual([
      { label: "1 coin", value: "+1s" },
      { label: "50 likes", value: "+20s" },
      { label: "New Super Fan", value: "+10:00" },
      { label: "Follow", value: "+1:00" },
      { label: "Share", value: "+20s" },
    ]);
  });

  it("lists a Super Chat, and no coins, for a YouTube profile", () => {
    expect(
      timerTriggers(settings(), "en", ["youtube"]).map((t) => t.label),
    ).toEqual(["New sub", "Gifted sub", "Super Chat"]);
  });

  it("lists Kicks, and no coins, for a Kick profile, and both with TikTok", () => {
    expect(
      timerTriggers(settings(), "en", ["kick"]).map((t) => t.label),
    ).toContain("1 Kick");
    expect(
      timerTriggers(settings(), "en", ["kick"]).map((t) => t.label),
    ).not.toContain("1 coin");
    expect(
      timerTriggers(settings(), "en", ["tiktok", "kick"]).map((t) => t.label),
    ).toEqual(expect.arrayContaining(["1 coin", "1 Kick"]));
  });

  it("uses the streamer's names, and shows the chat keyword viewers need", () => {
    const triggers = timerTriggers(
      settings((s) => {
        s.seconds = {
          ...s.seconds,
          coin: 0,
          likes: 0,
          superfan: 0,
          follow: 0,
          share: 0,
          chat: 2,
        };
        s.chat.keyword = " !sub ";
        s.look.names.chat = "Escribe";
      }),
      "en",
    );

    expect(triggers).toEqual([{ label: "Escribe “!sub”", value: "+2s" }]);
  });

  it("shows nothing when the multiplier is 0", () => {
    const off = settings((s) => {
      s.multiplier = 0;
    });

    expect(timerTriggers(off, "en")).toEqual([]);
  });

  it("names the triggers left blank in the language", () => {
    const triggers = timerTriggers(
      settings((s) => {
        s.seconds.likes_every = 1000;
        s.look.names.follow = "Sígueme";
      }),
      "es-419",
    );

    expect(triggers.map((t) => t.label)).toEqual([
      "1 moneda",
      "1000 Me gusta",
      "Nuevo Super Fan",
      "Sígueme",
      "Compartir",
    ]);
  });
});
