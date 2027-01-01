import { describe, expect, it } from "vitest";
import {
  formatAmount,
  formatDuration,
  formatMoney,
  formatSeconds,
  formatStat,
} from "./format";

describe("formatDuration", () => {
  it("gives hours, minutes and seconds", () => {
    expect(formatDuration(0)).toBe("00:00:00");
    expect(formatDuration(65_999)).toBe("00:01:05");
    expect(formatDuration((3 * 3600 + 2 * 60 + 1) * 1000)).toBe("03:02:01");
  });

  it("keeps counting hours past a day", () => {
    expect(formatDuration(25 * 3600 * 1000)).toBe("25:00:00");
  });

  // The renderer's clock can be a little behind main's
  it("never goes below zero", () => {
    expect(formatDuration(-1500)).toBe("00:00:00");
  });
});

describe("formatStat", () => {
  it("is never longer in Portuguese than the number", () => {
    const shown = (value: number) => formatStat(value, "pt-BR");

    expect(shown(1234)).toEqual({ short: "1,2K", full: "1.234" });
    expect(shown(100_000).short).toBe("100K");
    expect(shown(1_250_000).short).toBe("1,3M");
    expect(shown(2_000_000_000).short).toBe("2B");
  });
});

describe("formatAmount", () => {
  it("is whole below ten thousand, then short, never rounded up", () => {
    const shown = (...amounts: number[]) =>
      amounts.map((amount) => formatAmount(amount, "en"));

    expect(shown(5, 1250, 9999)).toEqual(["5", "1250", "9999"]);
    expect(shown(10_000, 12_500)).toEqual(["10K", "12.5K"]);
    expect(shown(99_999, 100_000)).toEqual(["99.9K", "100K"]);
    expect(shown(999_999, 1_250_000)).toEqual(["999K", "1.25M"]);
  });

  it("writes them as Spanish does, with a capital K", () => {
    expect(formatAmount(12_500, "es-419")).toBe("12.5\u00a0K");
    expect(formatAmount(100_000, "es-419")).toBe("100\u00a0K");
  });
});

describe("formatMoney", () => {
  it("writes dollars with cents, then short from a thousand, never up", () => {
    expect(formatMoney(0, "en")).toEqual({ short: "$0.00", full: "$0.00" });
    expect(formatMoney(57.4, "en")).toEqual({
      short: "$57.40",
      full: "$57.40",
    });
    expect(formatMoney(1239.99, "en")).toEqual({
      short: "$1.23K",
      full: "$1,239.99",
    });
  });

  it("writes them as Spanish does", () => {
    expect(formatMoney(57.4, "es-419").full).toBe("USD\u00a057.40");
    expect(formatMoney(12_345, "es-419").short).toBe("USD\u00a012.3\u00a0K");
  });

  it("writes them as Portuguese does, with a K", () => {
    expect(formatMoney(12_345, "pt-BR").short).toBe("US$\u00a012,3K");
  });
});

describe("formatSeconds", () => {
  it.each([
    ["en", 30, undefined, "30 seconds"],
    ["en", 120, undefined, "2 minutes"],
    ["en", 60, 120, "1–2 minutes"],
    ["en", 10, 60, "10–60 seconds"],
    ["es-419", 10, 30, "10-30 segundos"],
    ["es-419", 60, 120, "1-2 minutos"],
  ])("in %s, %i seconds up to %s read %s", (language, seconds, max, text) => {
    expect(formatSeconds(language, seconds, max)).toBe(text);
  });
});
