import { MOD_INSTALL_GAMES } from "@/common/schemas";
import { strToU8, zipSync } from "fflate";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dllFromZip,
  findSteamGame,
  MOD_FILE,
  ModInstallService,
  readModMarker,
} from "./install";
import Logger from "@/logger";
import { MODS_CATALOG_URL, MODS_RELEASES_PREFIX } from "./modCatalog";

// A file the "game" holds: renames onto it and deletes of it fail as
// Windows fails them while the game runs
const held = vi.hoisted(() => ({ paths: new Set<string>() }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  const busy = (path: unknown) => {
    if (!held.paths.has(String(path))) return;
    throw Object.assign(new Error("EBUSY: resource busy or locked"), {
      code: "EBUSY",
    });
  };
  return {
    ...fs,
    rename: async (from: string, to: string) => {
      busy(to);
      return fs.rename(from, to);
    },
    rm: async (path: string, options?: object) => {
      busy(path);
      return fs.rm(path, options);
    },
  };
});

const dll = (marker: string) =>
  Buffer.concat([
    Buffer.from("MZ\x90\0 some code "),
    Buffer.from(`${marker}\0`),
    Buffer.from(" more code"),
  ]);
const jar = (version: string, minecraft = "~26.3", id = "tokio") =>
  zipSync({
    "fabric.mod.json": strToU8(
      JSON.stringify({ id, version, depends: { minecraft } }),
    ),
    "a/Tokio.class": strToU8("class"),
  });

const sha256 = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

type Files = Record<string, Uint8Array>;
const catalogEntry = (
  game: string,
  version: string,
  data: Uint8Array,
  extra: object = {},
) => ({
  game,
  version,
  url: `${MODS_RELEASES_PREFIX}${game}-v${version}/${game}-${version}`,
  size: data.length,
  sha256: sha256(data),
  ...extra,
});

let root: string;
let steam: string;
let game: string;
let mods: string;
let folders: Record<string, string>;
let catalog: object[] | null;
let files: Files;

// The catalog and its files, from GitHub
function stubGitHub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === MODS_CATALOG_URL) {
        return catalog
          ? Response.json({ mods: catalog })
          : new Response("", { status: 503 });
      }
      const data = files[url];
      return data
        ? new Response(Buffer.from(data))
        : new Response("", { status: 404 });
    }),
  );
}

// Offers a version of a game's mod, served as `data`
function offer(
  name: string,
  version: string,
  data: Uint8Array,
  extra: object = {},
) {
  const entry = catalogEntry(name, version, data, extra);
  catalog = [
    ...(catalog ?? []).filter((e) => "game" in e && e.game !== name),
    entry,
  ];
  files[entry.url] = data;
  return entry;
}

const service = (platform: NodeJS.Platform = "win32") => {
  const s = new ModInstallService(platform, async () => steam);
  s.initialize(() => folders);
  return s;
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "tokio-mods-"));
  steam = join(root, "Steam");
  const library = join(root, "SteamLibrary");
  game = join(library, "steamapps", "common", "Playrooms");
  mods = join(root, ".minecraft", "mods");
  await mkdir(join(steam, "steamapps"), { recursive: true });
  await mkdir(game, { recursive: true });
  await mkdir(mods, { recursive: true });
  // As Steam writes them, backslashes escaped
  await writeFile(
    join(steam, "steamapps", "libraryfolders.vdf"),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steam.replaceAll("\\", "\\\\")}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${library.replaceAll("\\", "\\\\")}"\n\t\t"apps"\n\t\t{\n\t\t\t"5037510"\t\t"123"\n\t\t}\n\t}\n}\n`,
  );
  await writeFile(
    join(library, "steamapps", "appmanifest_5037510.acf"),
    `"AppState"\n{\n\t"appid"\t\t"5037510"\n\t"name"\t\t"Playrooms"\n\t"installdir"\t\t"Playrooms"\n}\n`,
  );
  await writeFile(join(game, "Playrooms.exe"), "exe");
  folders = {};
  catalog = [];
  files = {};
  held.paths.clear();
  stubGitHub();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

describe("findSteamGame", () => {
  it("finds the game in any of Steam's libraries", async () => {
    expect(await findSteamGame(steam, 5037510, "Playrooms.exe")).toBe(game);
  });

  it("finds the exe of a game that has it a folder deeper", async () => {
    const deeper = join(game, "Playrooms");
    await mkdir(deeper);
    await rm(join(game, "Playrooms.exe"));
    await writeFile(join(deeper, "Playrooms.exe"), "exe");

    expect(
      await findSteamGame(steam, 5037510, "Playrooms.exe", "Playrooms"),
    ).toBe(deeper);
    expect(await findSteamGame(steam, 5037510, "Playrooms.exe")).toBeNull();
  });

  it("finds nothing without the exe or the manifest", async () => {
    expect(await findSteamGame(steam, 5037510, "BallPicker.exe")).toBeNull();
    expect(await findSteamGame(steam, 5035380, "BallPicker.exe")).toBeNull();
    expect(
      await findSteamGame(join(root, "nowhere"), 5037510, "Playrooms.exe"),
    ).toBeNull();
  });
});

describe("readModMarker", () => {
  it("reads Tokio's version from its marker", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.2.0"));

    expect(await readModMarker(join(game, MOD_FILE), "playrooms")).toEqual({
      version: "0.2.0",
    });
  });

  it("takes a DLL without the game's marker for another mod's", async () => {
    await writeFile(join(game, MOD_FILE), dll("SomeLoader 1.0"));
    expect(await readModMarker(join(game, MOD_FILE), "playrooms")).toEqual({
      version: null,
    });

    await writeFile(join(game, MOD_FILE), dll("TokioMod/ballpicker/0.1.0"));
    expect(await readModMarker(join(game, MOD_FILE), "playrooms")).toEqual({
      version: null,
    });
  });

  it("gives null when there's no DLL", async () => {
    expect(await readModMarker(join(game, MOD_FILE), "playrooms")).toBeNull();
  });
});

describe("dllFromZip", () => {
  const mod = dll("TokioMod/playrooms/0.2.0");

  it("takes the zip's version.dll", () => {
    expect(
      Buffer.from(dllFromZip(zipSync({ [MOD_FILE]: mod }), "playrooms")),
    ).toEqual(mod);
  });

  it("refuses any other entry, and another game's DLL", () => {
    expect(() =>
      dllFromZip(
        zipSync({ [MOD_FILE]: mod, "readme.txt": strToU8("hi") }),
        "playrooms",
      ),
    ).toThrow("readme.txt");
    expect(() =>
      dllFromZip(zipSync({ [`../${MOD_FILE}`]: mod }), "playrooms"),
    ).toThrow();
    expect(() =>
      dllFromZip(
        zipSync({ [MOD_FILE]: dll("TokioMod/ballpicker/0.1.0") }),
        "playrooms",
      ),
    ).toThrow("isn't Tokio's mod");
  });
});

describe("status", () => {
  it("finds Playrooms through Steam, with nothing installed", async () => {
    const entry = offer(
      "playrooms",
      "0.2.0",
      zipSync({ [MOD_FILE]: dll("TokioMod/playrooms/0.2.0") }),
    );

    expect(await service().status("playrooms")).toEqual({
      game: "playrooms",
      state: "install",
      folder: game,
      installed: null,
      minecraft: null,
      latest: entry,
    });
  });

  it("tells the installed version apart from the catalog's", async () => {
    const s = service();
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.2.0"));
    const zip = zipSync({ [MOD_FILE]: dll("TokioMod/playrooms/0.2.0") });

    offer("playrooms", "0.2.0", zip);
    expect((await s.status("playrooms")).state).toBe("installed");

    // A build newer than the catalog's
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.3.0"));
    expect((await s.status("playrooms")).state).toBe("installed");

    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    expect(await s.status("playrooms")).toMatchObject({
      state: "update",
      installed: "0.1.0",
    });
    offer("playrooms", "1.0.0", zip);
    expect((await service().status("playrooms")).state).toBe("breaking");
  });

  it("says when another mod's version.dll is there", async () => {
    await writeFile(join(game, MOD_FILE), dll("SomeLoader"));

    expect((await service().status("playrooms")).state).toBe("other");
  });

  it("uses the folder the streamer picked while it has the game", async () => {
    const picked = join(root, "Elsewhere");
    await mkdir(picked);
    folders = { playrooms: picked };
    expect((await service().status("playrooms")).folder).toBe(game);

    await writeFile(join(picked, "Playrooms.exe"), "exe");
    expect((await service().status("playrooms")).folder).toBe(picked);
  });

  it("takes a picked folder with the exe, there or in the subfolder Steam has it in", async () => {
    const s = service();
    expect(await s.picked("playrooms", game)).toBe(game);
    expect(await s.picked("playrooms", mods)).toBe("");
    expect(await s.picked("minecraft", mods)).toBe(mods);
    expect(await s.picked("minecraft", join(root, "nowhere"))).toBe("");

    const steams = join(root, "How to Fish");
    const inner = join(steams, "How to Fish");
    await mkdir(inner, { recursive: true });
    expect(await s.picked("howtofish", steams)).toBe("");
    await writeFile(join(inner, "How to Fish.exe"), "exe");
    expect(await s.picked("howtofish", steams)).toBe(inner);
    expect(await s.picked("howtofish", inner)).toBe(inner);
  });

  it("asks for the folder when Steam doesn't have the game", async () => {
    await rm(join(game, "Playrooms.exe"));

    expect((await service().status("playrooms")).state).toBe("folder");
  });

  it("installs mod games only on Windows, Minecraft anywhere", async () => {
    folders = { minecraft: mods };
    const s = service("linux");

    expect((await s.status("playrooms")).state).toBe("unsupported");
    expect((await s.status("minecraft")).state).toBe("install");
  });

  it("shows what's installed without a catalog", async () => {
    catalog = null;
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));

    expect(await service().status("playrooms")).toMatchObject({
      state: "installed",
      latest: null,
    });
  });

  it("reads Minecraft's version and target from Tokio's jar", async () => {
    folders = { minecraft: mods };
    await writeFile(join(mods, "tokio-0.2.0.jar"), jar("0.2.0", "~26.2"));
    await writeFile(
      join(mods, "tokio-fake.jar"),
      jar("9.0.0", "~26.3", "other"),
    );
    offer("minecraft", "0.3.0", jar("0.3.0"), { minecraft: "~26.3" });

    expect(await service().status("minecraft")).toMatchObject({
      state: "update",
      installed: "0.2.0",
      minecraft: "~26.2",
    });
  });

  it("asks for Minecraft's mods folder until it's picked", async () => {
    expect((await service().status("minecraft")).state).toBe("folder");
  });
});

describe("statuses", () => {
  it("leaves out only the game whose files can't be read, and logs it", async () => {
    // A folder in the DLL's place can't be read, as a blocked file can't
    await mkdir(join(game, MOD_FILE));
    folders = { minecraft: mods };
    const error = vi.spyOn(Logger, "error");

    const statuses = await service().statuses();

    expect(statuses.map((s) => s.game)).toEqual(
      MOD_INSTALL_GAMES.filter((g) => g !== "playrooms"),
    );
    expect(statuses.at(-1)).toMatchObject({
      game: "minecraft",
      state: "install",
    });
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("<Mods> Unable to read the playrooms mod -- "),
      undefined, // the test sets no log file
      expect.any(Error),
    );
  });

  it("asks Windows where Steam is once for all the games", async () => {
    const find = vi.fn(async () => steam);
    const s = new ModInstallService("win32", find);
    await s.statuses();
    expect(find).toHaveBeenCalledOnce();

    // Steam can move while Tokio runs
    await s.statuses();
    expect(find).toHaveBeenCalledTimes(2);
  });
});

describe("catalog", () => {
  it("shares one read between calls and keeps it", async () => {
    const s = service();
    await Promise.all([s.getCatalog(), s.getCatalog()]);
    await s.getCatalog();

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("doesn't keep a failure", async () => {
    catalog = null;
    const s = service();
    expect((await s.getCatalog()).success).toBe(false);

    catalog = [];
    expect((await s.getCatalog()).success).toBe(true);
  });
});

describe("install", () => {
  const zip = (version: string) =>
    zipSync({ [MOD_FILE]: dll(`TokioMod/playrooms/${version}`) });

  it("puts the catalog's version.dll in the game's folder", async () => {
    offer("playrooms", "0.2.0", zip("0.2.0"));

    expect(await service().install("playrooms", "0.2.0")).toEqual({
      success: true,
    });
    expect(await readModMarker(join(game, MOD_FILE), "playrooms")).toEqual({
      version: "0.2.0",
    });
    expect(await readdir(game)).toEqual(["Playrooms.exe", MOD_FILE]);
  });

  it("refuses a version the catalog no longer has", async () => {
    offer("playrooms", "0.3.0", zip("0.3.0"));

    expect(await service().install("playrooms", "0.2.0")).toEqual({
      success: false,
      error: "gone",
    });
  });

  it("leaves the old DLL when the download doesn't match", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    const entry = offer("playrooms", "0.2.0", zip("0.2.0"));
    files[entry.url] = zip("0.2.1");

    expect(await service().install("playrooms", "0.2.0")).toEqual({
      success: false,
      error: "failed",
    });
    expect(
      (await readModMarker(join(game, MOD_FILE), "playrooms"))?.version,
    ).toBe("0.1.0");
  });

  it("refuses a zip with other files in it", async () => {
    offer(
      "playrooms",
      "0.2.0",
      zipSync({
        [MOD_FILE]: dll("TokioMod/playrooms/0.2.0"),
        "x.exe": strToU8("x"),
      }),
    );

    expect(await service().install("playrooms", "0.2.0")).toEqual({
      success: false,
      error: "failed",
    });
    expect(await readdir(game)).toEqual(["Playrooms.exe"]);
  });

  it("replaces another mod's version.dll only once the streamer confirms", async () => {
    await writeFile(join(game, MOD_FILE), dll("SomeLoader"));
    offer("playrooms", "0.2.0", zip("0.2.0"));
    const s = service();

    expect(await s.install("playrooms", "0.2.0")).toEqual({
      success: false,
      error: "other",
    });
    expect(
      (await readModMarker(join(game, MOD_FILE), "playrooms"))?.version,
    ).toBeNull();

    expect(await s.install("playrooms", "0.2.0", true)).toEqual({
      success: true,
    });
    expect(
      (await readModMarker(join(game, MOD_FILE), "playrooms"))?.version,
    ).toBe("0.2.0");
  });

  it("says the game holds the DLL, leaving no temp file", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    held.paths.add(join(game, MOD_FILE));
    offer("playrooms", "0.2.0", zip("0.2.0"));

    expect(await service().install("playrooms", "0.2.0")).toEqual({
      success: false,
      error: "locked",
    });
    expect(await readdir(game)).toEqual(["Playrooms.exe", MOD_FILE]);
  });

  it("swaps Minecraft's jar, deleting only Tokio's older ones", async () => {
    folders = { minecraft: mods };
    await writeFile(join(mods, "tokio-0.2.0.jar"), jar("0.2.0"));
    await writeFile(
      join(mods, "fabric-api.jar"),
      jar("1.0.0", "~26.3", "fabric-api"),
    );
    offer("minecraft", "0.3.0", jar("0.3.0"), { minecraft: "~26.3" });

    expect(await service().install("minecraft", "0.3.0")).toEqual({
      success: true,
    });
    expect((await readdir(mods)).sort()).toEqual([
      "fabric-api.jar",
      "tokio-0.3.0.jar",
    ]);
  });

  it("takes the new jar back out when Minecraft holds the old one", async () => {
    folders = { minecraft: mods };
    await writeFile(join(mods, "tokio-0.2.0.jar"), jar("0.2.0"));
    held.paths.add(join(mods, "tokio-0.2.0.jar"));
    offer("minecraft", "0.3.0", jar("0.3.0"), { minecraft: "~26.3" });

    expect(await service().install("minecraft", "0.3.0")).toEqual({
      success: false,
      error: "locked",
    });
    expect(await readdir(mods)).toEqual(["tokio-0.2.0.jar"]);
  });

  it("refuses a jar that isn't Tokio's", async () => {
    folders = { minecraft: mods };
    offer("minecraft", "0.3.0", jar("0.3.0", "~26.3", "evil"));

    expect((await service().install("minecraft", "0.3.0")).error).toBe(
      "failed",
    );
    expect(await readdir(mods)).toEqual([]);
  });
});

describe("remove", () => {
  it("deletes Tokio's DLL and keeps its settings and log", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.2.0"));
    await writeFile(join(game, "TokioPlayrooms.ini"), "[tokio]");
    await writeFile(join(game, "TokioPlayrooms.log"), "log");

    expect(await service().remove("playrooms")).toEqual({ success: true });
    expect((await readdir(game)).sort()).toEqual([
      "Playrooms.exe",
      "TokioPlayrooms.ini",
      "TokioPlayrooms.log",
    ]);
  });

  it("never deletes another mod's DLL", async () => {
    await writeFile(join(game, MOD_FILE), dll("SomeLoader"));

    expect(await service().remove("playrooms")).toEqual({ success: true });
    expect(await readFile(join(game, MOD_FILE))).toEqual(dll("SomeLoader"));
  });

  it("says the game holds the DLL", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.2.0"));
    held.paths.add(join(game, MOD_FILE));

    expect(await service().remove("playrooms")).toEqual({
      success: false,
      error: "locked",
    });
  });

  it("deletes Tokio's jars only", async () => {
    folders = { minecraft: mods };
    await writeFile(join(mods, "tokio-0.2.0.jar"), jar("0.2.0"));
    await writeFile(join(mods, "sodium.jar"), jar("1.0.0", "~26.3", "sodium"));

    expect(await service().remove("minecraft")).toEqual({ success: true });
    expect(await readdir(mods)).toEqual(["sodium.jar"]);
  });
});

describe("updateAll", () => {
  const zip = (version: string) =>
    zipSync({ [MOD_FILE]: dll(`TokioMod/playrooms/${version}`) });

  it("updates installed mods and leaves the rest", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    folders = { minecraft: mods };
    offer("playrooms", "0.2.0", zip("0.2.0"));
    offer("minecraft", "0.3.0", jar("0.3.0"), { minecraft: "~26.3" });

    const updates = await service().updateAll();

    expect(updates.updated.map((u) => u.game)).toEqual(["playrooms"]);
    expect(updates).toMatchObject({ breaking: [], waiting: [], failed: [] });
    expect(
      (await readModMarker(join(game, MOD_FILE), "playrooms"))?.version,
    ).toBe("0.2.0");
    expect(await readdir(mods)).toEqual([]);
  });

  it("leaves a breaking version for the streamer", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.2.0"));
    offer("playrooms", "1.0.0", zip("1.0.0"));

    const updates = await service().updateAll();

    expect(updates.breaking.map((u) => u.latest?.version)).toEqual(["1.0.0"]);
    expect(updates.updated).toEqual([]);
    expect(
      (await readModMarker(join(game, MOD_FILE), "playrooms"))?.version,
    ).toBe("0.2.0");
  });

  it("skips a running game quietly until the next pass", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    held.paths.add(join(game, MOD_FILE));
    offer("playrooms", "0.2.0", zip("0.2.0"));

    const updates = await service().updateAll();

    expect(updates).toEqual({
      updated: [],
      breaking: [],
      waiting: [],
      failed: [],
    });
  });

  it("updates Minecraft by itself only for the same Minecraft version", async () => {
    folders = { minecraft: mods };
    await writeFile(join(mods, "tokio-0.2.0.jar"), jar("0.2.0", "~26.3"));
    offer("minecraft", "0.3.0", jar("0.3.0", "~26.4"), { minecraft: "~26.4" });

    const waiting = await service().updateAll();
    expect(waiting.waiting.map((u) => u.latest?.minecraft)).toEqual(["~26.4"]);
    expect(await readdir(mods)).toEqual(["tokio-0.2.0.jar"]);

    offer("minecraft", "0.3.0", jar("0.3.0", "~26.3"), { minecraft: "~26.3" });
    const updated = await service().updateAll();
    expect(updated.updated.map((u) => u.game)).toEqual(["minecraft"]);
    expect(await readdir(mods)).toEqual(["tokio-0.3.0.jar"]);
  });

  it("asks for the catalog once when it can't be read", async () => {
    catalog = null;

    expect(await service().updateAll()).toEqual({
      updated: [],
      breaking: [],
      waiting: [],
      failed: [],
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("lists a failed update", async () => {
    await writeFile(join(game, MOD_FILE), dll("TokioMod/playrooms/0.1.0"));
    const entry = offer("playrooms", "0.2.0", zip("0.2.0"));
    delete files[entry.url];

    expect((await service().updateAll()).failed.map((u) => u.game)).toEqual([
      "playrooms",
    ]);
  });
});
