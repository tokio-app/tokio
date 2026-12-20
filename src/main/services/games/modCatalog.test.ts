import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchModsCatalog,
  MODS_CATALOG_URL,
  MODS_RELEASES_PREFIX,
  parseModsCatalog,
} from "./modCatalog";

const HASH = "a".repeat(64);

const entry = (changes: Record<string, unknown> = {}) => ({
  game: "playrooms",
  version: "0.1.0",
  url: `${MODS_RELEASES_PREFIX}playrooms-v0.1.0/tokio-playrooms-0.1.0.zip`,
  size: 1234,
  sha256: HASH,
  ...changes,
});

afterEach(() => vi.unstubAllGlobals());

describe("parseModsCatalog", () => {
  it("reads each game's mod, without the fields Tokio doesn't use", () => {
    const minecraft = entry({
      game: "minecraft",
      version: "0.3.0",
      url: `${MODS_RELEASES_PREFIX}minecraft-v0.3.0/tokio-0.3.0.jar`,
      minecraft: "~26.3",
    });

    expect(
      parseModsCatalog(
        { mods: [{ ...entry(), notes: "x" }, minecraft] },
        "0.6.0",
      ),
    ).toEqual({ mods: [entry(), minecraft], dropped: [] });
  });

  it("drops entries it can't read or that aren't in the mods' releases", () => {
    const { mods, dropped } = parseModsCatalog(
      {
        mods: [
          entry({ game: "minecraft", url: "https://example.com/tokio.jar" }),
          entry({
            game: "minecraft",
            url: `${MODS_RELEASES_PREFIX}../../x/a.jar`,
          }),
          entry({ size: 0 }),
          entry({ sha256: "nope" }),
          { version: "1.0.0" },
          entry(),
        ],
      },
      "0.6.0",
    );

    expect(mods).toEqual([entry()]);
    expect(dropped).toEqual([
      "minecraft",
      "minecraft",
      "playrooms",
      "playrooms",
      "#5",
    ]);
  });

  it("leaves out games this Tokio doesn't know, and a game listed twice", () => {
    const { mods, dropped } = parseModsCatalog(
      {
        mods: [
          entry({ game: "ballpicker" }),
          entry(),
          entry({ version: "9.0.0" }),
        ],
      },
      "0.6.0",
    );

    expect(mods).toEqual([entry()]);
    expect(dropped).toEqual([]);
  });

  it("picks the newest version this Tokio runs", () => {
    const catalog = {
      mods: [
        {
          ...entry(),
          versions: [
            { version: "0.3.0", tokio: "0.8.0" },
            { version: "0.2.0", tokio: "0.6.0" },
          ],
        },
      ],
    };

    expect(parseModsCatalog(catalog, "0.6.0").mods[0].version).toBe("0.2.0");
    expect(parseModsCatalog(catalog, "0.9.0").mods[0].version).toBe("0.3.0");
    expect(parseModsCatalog(catalog, "0.5.0").mods[0].version).toBe("0.1.0");
    expect(parseModsCatalog(catalog, "0.9.0").mods[0]).not.toHaveProperty(
      "tokio",
    );
  });

  it("leaves out a mod only newer Tokio builds run, without counting it as dropped", () => {
    expect(
      parseModsCatalog({ mods: [entry({ tokio: "1.0.0" })] }, "0.6.0"),
    ).toEqual({ mods: [], dropped: [] });
  });

  it("throws on something that isn't a mods catalog", () => {
    expect(() => parseModsCatalog({ overlays: [] })).toThrow();
  });
});

describe("fetchModsCatalog", () => {
  it("reads the latest release's catalog", async () => {
    const fetch = vi.fn(async () => Response.json({ mods: [entry()] }));
    vi.stubGlobal("fetch", fetch);

    const { mods } = await fetchModsCatalog();

    expect(fetch).toHaveBeenCalledWith(MODS_CATALOG_URL, expect.anything());
    expect(mods.map((m) => m.game)).toEqual(["playrooms"]);
  });

  it("throws when GitHub doesn't answer with it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404 })),
    );

    await expect(fetchModsCatalog()).rejects.toThrow("404");
  });
});
