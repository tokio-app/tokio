import { CatalogOverlay } from "@/common/schemas";
import { strToU8, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadOverlay,
  extractZip,
  MAX_UNZIPPED_BYTES,
  MAX_ZIP_BYTES,
  parseCatalog,
  RELEASES_PREFIX,
} from "./catalog";

const ZIP = zipSync({ "index.html": strToU8("<p></p>") });

const entry = (changes: Partial<CatalogOverlay> = {}): CatalogOverlay => ({
  id: "gift-jar",
  name: "Gift Jar",
  version: "1.0.1",
  description: "Gifts drop into a jar.",
  config: true,
  url: `${RELEASES_PREFIX}v0.1.1/gift-jar.zip`,
  size: ZIP.length,
  sha256: createHash("sha256").update(ZIP).digest("hex"),
  preview: `${RELEASES_PREFIX}v0.1.1/gift-jar.png`,
  ...changes,
});

describe("parseCatalog", () => {
  it("reads the overlays, without the fields Tokio doesn't use", () => {
    const catalog = {
      schema: 1,
      release: "0.1.1",
      overlays: [{ ...entry(), release: "0.1.1", file: "gift-jar.zip" }],
    };

    expect(parseCatalog(catalog)).toEqual({ overlays: [entry()], dropped: [] });
  });

  it("keeps a description's other languages", () => {
    const translated = entry({
      translations: { es: "Los regalos caen en un frasco." },
    });

    expect(parseCatalog({ schema: 1, overlays: [translated] })).toEqual({
      overlays: [translated],
      dropped: [],
    });
  });

  it("drops entries it can't read or that aren't in the overlays' releases", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [
        entry(),
        entry({ id: "../evil" }),
        entry({ id: "elsewhere", url: "https://example.com/elsewhere.zip" }),
        entry({ id: "climber", url: `${RELEASES_PREFIX}../../../x/a.zip` }),
        { name: "No id" },
      ],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["../evil", "elsewhere", "climber", "#5"]);
  });

  it("drops an overlay named alerts, whose path the alerts' overlays use", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [entry({ id: "alerts" }), entry()],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["alerts"]);
  });

  it("drops an overlay named timer, whose path the countdown timer uses", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [entry({ id: "timer" }), entry()],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["timer"]);
  });

  it("drops an overlay named games, whose path the games overlay uses", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [entry({ id: "games" }), entry()],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["games"]);
  });

  it("drops an overlay named studio, whose path Overlay Studio uses", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [entry({ id: "studio" }), entry()],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["studio"]);
  });

  it("drops overlays named remote or mcp, paths the controls use", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [entry({ id: "remote" }), entry({ id: "mcp" }), entry()],
    });

    expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
    expect(dropped).toEqual(["remote", "mcp"]);
  });

  it("reads the platforms each one works on, dropping unknown ones", () => {
    const { overlays, dropped } = parseCatalog({
      schema: 1,
      overlays: [
        entry({ platforms: ["tiktok", "youtube"] }),
        { ...entry({ id: "chat" }), platforms: ["kick", "someday"] },
        // Catalogs from before the field: every platform
        entry({ id: "old" }),
      ],
    });

    expect(dropped).toEqual([]);
    expect(overlays.map((o) => o.platforms)).toEqual([
      ["tiktok", "youtube"],
      ["kick"],
      undefined,
    ]);
  });

  it("drops previews from anywhere else", () => {
    const { overlays } = parseCatalog({
      schema: 1,
      overlays: [entry({ preview: "https://example.com/gift-jar.png" })],
    });

    expect(overlays[0].preview).toBeNull();
  });

  describe("versions for newer Tokio builds", () => {
    const version = (v: string, tokio: string) => ({
      name: `Gift Jar ${v}`,
      version: v,
      config: true,
      release: `0.2.${v}`,
      file: "gift-jar.zip",
      url: `${RELEASES_PREFIX}v${v}/gift-jar.zip`,
      size: ZIP.length,
      sha256: "b".repeat(64),
      preview: `${RELEASES_PREFIX}v${v}/gift-jar.png`,
      tokio,
    });
    const catalog = (versions: unknown[]) => ({
      schema: 1,
      overlays: [
        {
          ...entry({ version: "1.4.0", platforms: ["tiktok", "youtube"] }),
          versions,
        },
      ],
    });
    const gated = catalog([
      version("1.6.0", "0.4.0"),
      version("1.5.0", "0.3.0"),
    ]);
    const pick = (data: unknown, appVersion: string) =>
      parseCatalog(data, appVersion);

    it("gives a build the newest version it runs", () => {
      expect(pick(gated, "0.2.0").overlays[0]).toEqual(
        entry({ version: "1.4.0", platforms: ["tiktok", "youtube"] }),
      );
      // A prerelease comes before its release
      expect(pick(gated, "0.3.0-beta.1").overlays[0].version).toBe("1.4.0");
      expect(pick(gated, "0.4.1").overlays[0].version).toBe("1.6.0");
    });

    it("takes the version's files and the entry's description and platforms", () => {
      const { overlays, dropped } = pick(gated, "0.3.0");

      expect(dropped).toEqual([]);
      expect(overlays).toEqual([
        {
          ...entry({ platforms: ["tiktok", "youtube"] }),
          name: "Gift Jar 1.5.0",
          version: "1.5.0",
          url: `${RELEASES_PREFIX}v1.5.0/gift-jar.zip`,
          sha256: "b".repeat(64),
          preview: `${RELEASES_PREFIX}v1.5.0/gift-jar.png`,
        },
      ]);
      expect(overlays[0]).not.toHaveProperty("tokio");
      expect(overlays[0]).not.toHaveProperty("versions");
    });

    it("skips a version it can't read", () => {
      const { overlays, dropped } = pick(
        catalog([
          { ...version("1.7.0", "0.4.0"), sha256: "nope" },
          { ...version("1.6.5", "0.4.0"), url: "https://example.com/a.zip" },
          "1.6.2",
          version("1.6.0", "0.4.0"),
        ]),
        "0.4.1",
      );

      expect(dropped).toEqual([]);
      expect(overlays[0].version).toBe("1.6.0");
    });

    it("leaves out quietly an overlay only a newer Tokio runs", () => {
      const { overlays, dropped } = pick(
        {
          schema: 1,
          overlays: [
            { ...entry({ id: "next" }), tokio: "0.9.0" },
            {
              ...entry({ id: "later", sha256: "nope" }),
              versions: [version("2.0.0", "0.9.0")],
            },
            entry(),
          ],
        },
        "0.4.1",
      );

      expect(overlays.map((o) => o.id)).toEqual(["gift-jar"]);
      expect(dropped).toEqual([]);
    });
  });

  it("refuses another format", () => {
    expect(() => parseCatalog({ schema: 2, overlays: [] })).toThrow();
    expect(() => parseCatalog("<html>")).toThrow();
  });
});

describe("downloadOverlay", () => {
  it("returns the zip when it matches the catalog", async () => {
    const fetchMock = vi.fn(async () => new Response(ZIP));
    vi.stubGlobal("fetch", fetchMock);

    expect(await downloadOverlay(entry())).toEqual(ZIP);
    expect(fetchMock).toHaveBeenCalledWith(entry().url, expect.anything());
  });

  it("refuses a zip that doesn't match the catalog", async () => {
    const other = zipSync({ "index.html": strToU8("<p>other</p>") });
    vi.stubGlobal("fetch", async () => new Response(other));

    await expect(downloadOverlay(entry())).rejects.toThrow("doesn't match");
    await expect(
      downloadOverlay(entry({ size: other.length })),
    ).rejects.toThrow("doesn't match");
  });

  it("fails when GitHub doesn't send it", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));

    await expect(downloadOverlay(entry())).rejects.toThrow("404");
  });

  it("never asks for a zip the catalog says is too big", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      downloadOverlay(entry({ size: MAX_ZIP_BYTES + 1 })),
    ).rejects.toThrow("too big");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only downloads from the overlays' releases", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      downloadOverlay(entry({ url: "https://example.com/gift-jar.zip" })),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("extractZip", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "tokio-test-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("writes the files and their folders", async () => {
    const folder = join(root, "overlay");
    const zip = zipSync({
      "index.html": strToU8("<p></p>"),
      "assets/": new Uint8Array(),
      "assets/app.js": strToU8("go()"),
    });

    await extractZip(zip, folder);

    expect((await readdir(folder)).sort()).toEqual(["assets", "index.html"]);
    expect(await readFile(join(folder, "assets", "app.js"), "utf-8")).toBe(
      "go()",
    );
  });

  it("refuses files that would land outside the folder", async () => {
    const folder = join(root, "overlay");

    for (const name of ["../evil.js", "/evil.js", "a\\..\\..\\evil.js"]) {
      const zip = zipSync({
        "index.html": strToU8("<p></p>"),
        [name]: strToU8("evil()"),
      });
      await expect(extractZip(zip, folder)).rejects.toThrow("outside");
    }
    expect(await readdir(root)).toEqual([]);
  });

  it("refuses files that add up to more than the cap once unzipped", async () => {
    // Stored, then listed in its central directory as a byte too big
    const zip = zipSync({ "index.html": strToU8("<p></p>") }, { level: 0 });
    const view = new DataView(zip.buffer);
    let central = zip.length - 4;
    while (view.getUint32(central, true) !== 0x02014b50) central--;
    view.setUint32(central + 24, MAX_UNZIPPED_BYTES + 1, true);

    await expect(extractZip(zip, join(root, "overlay"))).rejects.toThrow(
      "too big",
    );
    expect(await readdir(root)).toEqual([]);
  });
});
