import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { CSP } from "../src/main/config/csp";

// The app runs once for the whole file, in a temporary home folder, and the
// tests follow a user through it in order.
test.describe.configure({ mode: "serial" });

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const overlayFixture = resolve("test/fixtures/overlay");

let app: ElectronApplication;
let home: string;
let page: Page;

// A window of the app, by the page it loaded
async function windowWith(file: string) {
  const find = () => app.windows().find((w) => w.url().includes(`/${file}`));
  await expect.poll(() => find() !== undefined).toBe(true);
  return find()!;
}

const data = (...path: string[]) => join(home, ".tokio", ...path);

// Set in VS Code's terminal, it would start Electron as plain Node
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[0] !== "ELECTRON_RUN_AS_NODE" && entry[1] !== undefined,
  ),
);
const args = [
  ".",
  // GitHub's Ubuntu runners don't allow Chromium's sandbox
  ...(process.env.CI && process.platform === "linux" ? ["--no-sandbox"] : []),
  // Chromium's own test camera, so camera elements stream on any machine
  "--use-fake-device-for-media-stream",
  // Nothing out loud, and what would be heard is measured on any machine
  "--disable-audio-output",
];

// English whatever the machine's language, as the tests read the English
const launch = () =>
  electron.launch({
    args,
    env: { ...env, TOKIO_HOME: home, TOKIO_LANG: "en" },
  });

test.beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "tokio-e2e-"));
  app = await launch();
});

test.afterAll(async () => {
  await app?.close().catch(() => {});
  await rm(home, { recursive: true, force: true });
});

test.afterEach(async () => {
  const info = test.info();
  if (info.status !== info.expectedStatus && page && !page.isClosed()) {
    await info.attach("screenshot", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
});

test("shows the splash, then the app, with its data in the home folder", async () => {
  const splash = await windowWith("splash.html");
  await expect(splash.getByText("Starting up...")).toBeVisible();
  await expect(splash.getByText(`v${version}`)).toBeVisible();

  page = await windowWith("index.html");

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect.poll(() => splash.isClosed()).toBe(true);
  expect(existsSync(data("settings", "tokio.json"))).toBe(true);
  expect(existsSync(data("profiles", "default.json"))).toBe(true);

  // A new store asks for the platform, the username and the profile's name
  const welcome = page.getByRole("dialog", { name: "Set up your stream" });
  await expect(welcome).toBeVisible();
  await welcome
    .getByRole("textbox", { name: "TikTok username" })
    .fill("@e2e.streamer");
  const name = welcome.getByRole("textbox", { name: "Profile name" });
  await expect(name).toHaveValue("Default");
  await name.fill("My stream");
  await welcome.getByRole("button", { name: "Save" }).click();

  // Then the tour, which would cover the window for the tests after this one
  const tour = page.getByRole("dialog", { name: "Welcome to Tokio" });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Saved in the first profile, whose file keeps its name
  const profile = async () =>
    JSON.parse(await readFile(data("profiles", "default.json"), "utf8"));
  await expect.poll(async () => (await profile()).name).toBe("My stream");
  expect(await profile()).toMatchObject({
    platforms: ["tiktok"],
    connector: { username: "e2e.streamer" },
  });
});

test("keeps Node out of the page", async () => {
  const globals = await page.evaluate(() => ({
    api: "api" in globalThis,
    electron: "electron" in globalThis,
    require: "require" in globalThis,
    process: "process" in globalThis,
  }));

  expect(globals).toEqual({
    api: true,
    electron: false,
    require: false,
    process: false,
  });
});

test("sets the production CSP on the page loaded from disk", async () => {
  const policy = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  // An inline script, which the policy refuses. Not eval: what Playwright
  // evaluates goes through DevTools, which skips the policy's eval check.
  const inlineRan = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.inlineRan = true";
    document.head.append(script);
    return "inlineRan" in window;
  });

  expect(policy).toBe(CSP.prod);
  expect(inlineRan).toBe(false);
});

test("opens every page from the sidebar", async () => {
  const pages = [
    ["Overlays", "Overlays"],
    ["Overlay Studio", "Overlay Studio"],
    ["TTS", "Voice"],
    ["Alerts", "Alerts"],
    ["Music", "Controls"],
    ["Games", "Games"],
    ["Tools", "Tools"],
    ["About", "Online services"],
    ["Settings", "Profiles"],
    ["Home", "Dashboard"],
  ];
  const sidebar = page.getByRole("navigation");

  for (const [link, heading] of pages) {
    await sidebar.getByRole("link", { name: link, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
  }

  // The pages only Tools' rows open, each headed by its row's name
  const tools = [
    "Countdown",
    "Polls and giveaways",
    "LIVE history",
    "Fans",
    "Test overlays",
  ];
  for (const name of tools) {
    await sidebar.getByRole("link", { name: "Tools", exact: true }).click();
    await page
      .getByRole("main")
      .getByRole("link", { name, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await sidebar.getByRole("link", { name: "Home", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});

test("opens the report page in a window of its own, which gets the logs", async () => {
  // The website, without the network
  await app.evaluate(({ session }) =>
    session.fromPartition("report").protocol.handle(
      "https",
      () =>
        new Response("<!doctype html><title>Report</title>", {
          headers: { "content-type": "text/html" },
        }),
    ),
  );

  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Problems and ideas" })
    .click();

  const report = await windowWith(`report/app/?version=${version}`);
  expect(await report.evaluate<string>("tokio.logs()")).toContain(
    `<System> Tokio ${version}`,
  );
  // Never the app's own requests
  expect(await report.evaluate(() => "api" in window)).toBe(false);

  const closed = report.waitForEvent("close");
  const titleBar = await windowWith("music-out/index.html");
  await titleBar.getByRole("button", { name: "Close" }).click();
  await closed;
});

test("creates a profile and saves it", async () => {
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Settings" })
    .click();
  await page.getByTitle("Create a profile").click();
  await page.getByPlaceholder("e.g. Chill Stream").fill("E2E Stream");
  await page.getByRole("button", { name: "Create profile" }).click();

  await expect(page.getByText('Profile "E2E Stream" created.')).toBeVisible();
  const names = await Promise.all(
    (await readdir(data("profiles"))).map(
      async (file) =>
        JSON.parse(await readFile(data("profiles", file), "utf8")).name,
    ),
  );
  expect(names).toContain("E2E Stream");
});

test("renames the open profile, keeping its file", async () => {
  await page.getByRole("button", { name: "Rename" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename the profile" });
  await dialog.getByRole("textbox").fill("Main stream");
  await dialog.getByRole("button", { name: "Rename" }).click();

  await expect(
    page.getByText('Profile renamed to "Main stream".'),
  ).toBeVisible();
  const store = JSON.parse(
    await readFile(data("settings", "tokio.json"), "utf8"),
  );
  expect(store.settings.activeProfile).toEqual({
    file: "default.json",
    name: "Main stream",
  });
  expect(
    JSON.parse(await readFile(data("profiles", "default.json"), "utf8")).name,
  ).toBe("Main stream");
});

test("imports an overlay and runs its preview from disk", async () => {
  // The folder picker is native, answer it from main
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, overlayFixture);

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Overlays" })
    .click();
  await page.getByRole("button", { name: "Import overlay" }).click();
  await expect(page.getByText("Overlay imported.")).toBeVisible();

  const preview = page.locator('iframe[name^="TOKIO_APP-"]');
  const id = (await preview.getAttribute("name"))!.replace("TOKIO_APP-", "");

  // The overlay's module script ran, so local-resource: allowed it
  await expect(
    page.frameLocator('iframe[name^="TOKIO_APP-"]').locator("#status"),
  ).toHaveText(`Ready ${id}`);
});

test("plays the preview for a moment, then only while it's pointed at", async () => {
  const body = page.frameLocator('iframe[name^="TOKIO_APP-"]').locator("body");
  const moves = async () => {
    const before = await body.getAttribute("data-frames");
    await page.waitForTimeout(250);
    return (await body.getAttribute("data-frames")) !== before;
  };
  // Its own sound file, which jsdom can't load or hear
  const heard = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((win) =>
        win.webContents.isCurrentlyAudible(),
      ),
    );

  await page.mouse.move(0, 0);
  await expect.poll(moves).toBe(false);
  expect(await heard()).toBe(false);
  await page.getByRole("heading", { name: "E2E Overlay", level: 3 }).hover();
  await expect.poll(moves).toBe(true);
  await expect.poll(heard).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(moves).toBe(false);
  await expect.poll(heard).toBe(false);
});

test("serves the overlay once the server is on", async () => {
  const id = (await page
    .locator('iframe[name^="TOKIO_APP-"]')
    .getAttribute("name"))!.replace("TOKIO_APP-", "");

  // Through IPC: the Settings switch first asks for the administrator to
  // add the overlay address
  await page.evaluate(() =>
    Reflect.get(globalThis, "api").emit("app:settings:set:server", {
      enabled: true,
    }),
  );

  await expect
    .poll(async () => {
      const res = await fetch(`http://127.0.0.1:37891/${id}/`).catch(
        () => null,
      );
      return res?.ok ? await res.text() : "";
    })
    .toContain(`window.__OVERLAY_ID__ = "${id}"`);
});

test("serves a new Overlay Studio overlay", async () => {
  const id = crypto.randomUUID();

  // The server is on since the test above
  await page.evaluate(
    (id) =>
      Reflect.get(globalThis, "api").emit("app:studio:add", {
        id,
        name: "Overlay 1",
      }),
    id,
  );

  await expect
    .poll(async () => {
      const res = await fetch(`http://127.0.0.1:37891/studio/${id}/`).catch(
        () => null,
      );
      return res?.ok ? await res.text() : "";
    })
    .toContain("TokioStage.createStage");
});

// Here because jsdom lays nothing out
test("keeps a games overlay's numbers whole, clear of the event's sticker", async () => {
  await mkdir(data("games", "minecraft"), { recursive: true });
  await copyFile("resources/icon.png", data("games", "minecraft", "icon.png"));
  const { games } = JSON.parse(
    await readFile(data("profiles", "default.json"), "utf8"),
  );
  const actions = [5, 200_000, 100_000_000].map((amount) => ({
    id: crypto.randomUUID(),
    enabled: true,
    edition: "shredabillion",
    trigger: {
      type: "tokio:event:follow",
      gifts: [],
      every_gift: false,
      emotes: [],
      keyword: "",
      user: "",
      min_coins: 0,
      roles: [],
    },
    likes_every: 100,
    steps: [{ type: "mod", action: "bills", amount }],
    overlay: {
      show: true,
      image: { name: "Icon", file: "icon.png" },
      event: "",
      name: "A name that takes the whole row up",
      column: 1,
    },
  }));
  const looks = {
    shredabillion: {
      ...games.overlay,
      format: "sticker",
      count_size: "large",
    },
  };
  await page.evaluate(
    (settings) =>
      Reflect.get(globalThis, "api").emit("app:games:update:settings", {
        settings,
      }),
    { ...games, actions, looks },
  );

  // In a session of its own, as the app's cancels the overlays' sockets
  await app.evaluate(({ BrowserWindow }) => {
    const { webContents } = new BrowserWindow({
      show: false,
      width: 420,
      height: 600,
      webPreferences: { partition: "stream" },
    });
    return webContents.loadURL("http://127.0.0.1:37891/games/shredabillion/");
  });
  const overlay = await windowWith("games/shredabillion/");
  const counts = overlay.locator(".games-slot-result .games-count");
  await expect(counts).toHaveText(["5", "200000", "100000000"]);

  for (const row of await overlay.locator(".games-row").all()) {
    const count = row.locator(".games-slot-result .games-count");
    const box = (await count.boundingBox())!;
    const sticker = (await row
      .locator(".games-event .games-slot")
      .boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(
      box.x >= sticker.x + sticker.width || box.y + box.height <= sticker.y,
    ).toBe(true);
  }
  await overlay.close();
});

// The src main gives the overlay's first camera element, over its socket
function cameraSrc(id: string) {
  return new Promise<string>((done, fail) => {
    const socket = new WebSocket(
      `ws://127.0.0.1:37891/?id=${encodeURIComponent(`studio:${id}`)}`,
    );
    const timeout = setTimeout(() => {
      socket.close();
      fail(new Error("No camera element in the overlay's view"));
    }, 15_000);
    socket.onmessage = (event) => {
      const { type, data } = JSON.parse(String(event.data));
      if (type !== "tokio:studio" || !data.view) return;
      const camera = data.view.layers
        .flatMap((layer: { elements: { kind: string }[] }) => layer.elements)
        .find((e: { kind: string; src?: string }) => e.kind === "camera");
      if (!camera?.src) return;
      clearTimeout(timeout);
      socket.close();
      done(camera.src);
    };
  });
}

// Reads the stream's type, its first message, then its MP4 boxes (a
// big-endian size, then the type) until the first fragment's media came
function firstFragment(url: string) {
  return new Promise<{ type: string; boxes: string[] }>((done, fail) => {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    let type = "";
    const boxes: string[] = [];
    socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
      if (typeof data === "string") {
        type = data;
        return;
      }
      const bytes = Buffer.from(data);
      for (let at = 0; at < bytes.length; at += bytes.readUInt32BE(at)) {
        boxes.push(bytes.toString("latin1", at + 4, at + 8));
      }
      if (!boxes.includes("mdat")) return;
      socket.onclose = null;
      socket.close();
      done({ type, boxes });
    };
    socket.onclose = () =>
      fail(new Error("The stream ended before a fragment"));
  });
}

// The code the server closes a stream with
function closeCode(url: string) {
  return new Promise<number>((done) => {
    new WebSocket(url).onclose = ({ code }) => done(code);
  });
}

// Adds an Overlay Studio overlay holding one element, as the editor saves it
async function studioWith(name: string, element: object) {
  const id = crypto.randomUUID();
  // A save is refused until main holds the overlay
  await page.evaluate(
    ({ id, name }) =>
      new Promise<void>((done) => {
        const api = Reflect.get(globalThis, "api");
        const off = api.on(
          "app:studio:res:list",
          (res: { data?: { id: string }[] }) => {
            if (!res.data?.some((o) => o.id === id)) return;
            off();
            done();
          },
        );
        api.emit("app:studio:add", { id, name });
      }),
    { id, name },
  );
  await page.evaluate(
    ({ id, name, element }) => {
      const box = { x: 0, y: 0, width: 1920, height: 1080 };
      Reflect.get(globalThis, "api").emit("app:studio:save", {
        overlay: {
          id,
          name,
          size: "landscape",
          rulers: false,
          guides: { x: [], y: [], locked: false },
          items: [{ id: crypto.randomUUID(), ...box, ...element }],
        },
      });
    },
    { id, name, element },
  );
  return id;
}

test("streams a camera element's frames to its overlay", async () => {
  const id = await studioWith("Camera", { kind: "camera" });

  const src = await cameraSrc(id);
  // The default camera, behind this run's key
  expect(src).toMatch(
    /^\/studio\/camera\/[^/?]+\?device=&label=&quality=720p$/,
  );

  // Tokio's window captures and encodes Chromium's test camera once a page
  // asks, with whatever encoder the machine has
  const first = await firstFragment(`ws://127.0.0.1:37891${src}`);
  expect(first.type).toMatch(/^video\/mp4; codecs="avc1\.[0-9a-f]{6}"$/);
  expect(first.boxes).toEqual(["ftyp", "moov", "moof", "mdat"]);
  // Another run's key gets nothing
  const wrong = src.replace(/camera\/[^/?]+/, `camera/${crypto.randomUUID()}`);
  expect(await closeCode(`ws://127.0.0.1:37891${wrong}`)).toBe(1008);
});

// Here because jsdom has no <webview>
test("keeps a web page muted in the editor until Canvas sound is on", async () => {
  const site = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end("<p>A widget</p>");
  });
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  const address = site.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const url = `http://127.0.0.1:${address.port}/`;
  await studioWith("Widget", { kind: "overlay", source: { type: "url", url } });
  const sidebar = page.getByRole("navigation");
  await sidebar
    .getByRole("link", { name: "Overlay Studio", exact: true })
    .click();
  await page.getByRole("link", { name: "Widget" }).click();

  // The page framed on the canvas and whether it's muted, once it's loaded
  const pages = () =>
    app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((contents) => contents.getType() === "webview")
        .map((contents) => [
          ...contents.mainFrame.frames.map((frame) => frame.url),
          contents.isAudioMuted(),
        ]),
    );
  await expect.poll(pages).toEqual([[url, true]]);
  const sound = page.getByRole("button", { name: "Canvas sound" });
  await sound.click();
  await expect.poll(pages).toEqual([[url, false]]);
  await sound.click();
  await expect.poll(pages).toEqual([[url, true]]);

  await sidebar.getByRole("link", { name: "Home", exact: true }).click();
  await expect.poll(pages).toEqual([]);
  site.close();
});

// Whether each of the app's windows is on screen
const shown = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => w.isVisible()),
  );

const closeButton = () =>
  page.getByRole("banner").first().getByTitle("Close", { exact: true });

test("hides in the tray when the title bar closes it", async () => {
  await closeButton().click();

  // Still running, with its window hidden
  await expect.poll(shown).toEqual([false]);
});

test("leaves a second launch on the same folder to the running app, which shows its window", async () => {
  const exe = await app.evaluate(() => process.execPath);
  const second = spawn(exe, args, {
    env: { ...env, TOKIO_HOME: home },
    stdio: "ignore",
  });

  try {
    await expect.poll(() => second.exitCode, { timeout: 10_000 }).toBe(0);
  } finally {
    second.kill();
  }
  await expect.poll(shown).toEqual([true]);
});

test("quits when the title bar closes it with the tray off, keeping a change made just before", async () => {
  const savedSettings = async () =>
    JSON.parse(await readFile(data("settings", "tokio.json"), "utf8")).settings;
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Settings" })
    .click();
  await page
    .getByRole("checkbox", {
      name: "Keep Tokio running in the tray when you close it",
    })
    .uncheck();
  await expect
    .poll(async () => (await savedSettings()).tray)
    .toEqual({ enabled: false });

  // The TTS settings of the active profile, as saved
  const savedBanned = async () => {
    const file = data("profiles", (await savedSettings()).activeProfile.file);
    return JSON.parse(await readFile(file, "utf8")).tts.protection.banned;
  };
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "TTS", exact: true })
    .click();
  const banned = page.getByPlaceholder("word1, word2, word3...");
  const close = closeButton();
  // Saved as usual first, once the profile has loaded (a change made before
  // is undone by the load)
  await expect(async () => {
    await banned.fill("first");
    // The list counts once its field is left
    await banned.blur();
    expect(await savedBanned()).toEqual(["first"]);
  }).toPass({ timeout: 10_000 });
  await expect(close).toBeVisible();
  const closed = app.waitForEvent("close");

  // Closed before the 300ms autosave, still in the field
  await banned.fill("second");
  await close.click();
  await closed;

  expect(await savedBanned()).toEqual(["second"]);
});

test("switches the app to the language picked in Settings, and back to the system's", async () => {
  // The test before quit it
  app = await launch();
  page = await windowWith("index.html");
  const savedLanguage = async () =>
    JSON.parse(await readFile(data("settings", "tokio.json"), "utf8")).settings
      .language;
  const sidebar = page.getByRole("navigation");
  await sidebar.getByRole("link", { name: "Settings", exact: true }).click();

  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Español" }).click();

  await expect(
    sidebar.getByRole("link", { name: "Configuración", exact: true }),
  ).toBeAttached();
  await expect(sidebar.getByRole("link", { name: "Inicio" })).toBeAttached();
  await expect(
    page.getByRole("heading", { name: "Idioma", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es-419");
  await expect.poll(savedLanguage).toBe("es-419");

  await page.getByRole("combobox", { name: "Idioma" }).click();
  await page.getByRole("option", { name: "Idioma del sistema" }).click();

  await expect(
    sidebar.getByRole("link", { name: "Settings", exact: true }),
  ).toBeAttached();
  await expect(
    page.getByRole("heading", { name: "Language", exact: true }),
  ).toBeVisible();
  await expect.poll(savedLanguage).toBe("system");
});

test("registers a shortcut recorded in Settings, and resumes a pause from Home", async () => {
  const sidebar = page.getByRole("navigation");
  await sidebar.getByRole("link", { name: "Settings", exact: true }).click();
  const field = page
    .getByRole("group", { name: "Pause everything" })
    .getByTitle("Change shortcut");

  await field.click();
  // The page gets the keys: Playwright's don't go through the OS
  await page.keyboard.press("Control+Shift+F9");

  await expect(field).toHaveText("Ctrl + Shift + F9");
  await expect
    .poll(() =>
      app.evaluate(({ globalShortcut }) =>
        globalShortcut.isRegistered("Ctrl+Shift+F9"),
      ),
    )
    .toBe(true);

  // As the shortcut would, since Playwright can't press OS-wide keys
  await sidebar.getByRole("link", { name: "Home", exact: true }).click();
  await page.evaluate(() =>
    Reflect.get(globalThis, "api").emit("app:controls:run", {
      action: "pause",
    }),
  );
  const paused = page.getByRole("region", { name: "Tokio is paused" });
  await expect(paused).toBeVisible();

  await paused.getByRole("button", { name: "Resume" }).click();
  await expect(paused).toBeHidden();
});

test("serves the phone remote, whose API takes only its key", async () => {
  const remote = "http://127.0.0.1:37891/remote";
  const res = await fetch(`${remote}/`);
  expect(res.ok).toBe(true);
  expect(await res.text()).toContain('"title":"Tokio remote"');

  // Off until turned on
  expect((await fetch(`${remote}/api/state`)).status).toBe(403);

  await page.evaluate(() =>
    Reflect.get(globalThis, "api").emit("app:settings:set:remote", {
      enabled: true,
    }),
  );
  const savedKey = async () =>
    String(
      JSON.parse(await readFile(data("settings", "tokio.json"), "utf8"))
        .settings.remote.key,
    );
  await expect.poll(savedKey).not.toBe("");

  expect((await fetch(`${remote}/api/state`)).status).toBe(401);
  const state = await fetch(`${remote}/api/state`, {
    headers: { Authorization: `Bearer ${await savedKey()}` },
  });
  expect(await state.json()).toEqual({
    paused: false,
    live: null,
    music: false,
    song: null,
    canReplay: false,
  });
});

test("serves MCP on this computer, with the remote's key", async () => {
  const mcp = "http://127.0.0.1:37891/mcp";
  const key = String(
    JSON.parse(await readFile(data("settings", "tokio.json"), "utf8")).settings
      .remote.key,
  );
  // A browser page can't reach it, and it needs the key
  const fromPage = await fetch(mcp, {
    method: "POST",
    headers: { Origin: "http://example.com" },
  });
  expect(fromPage.status).toBe(403);
  expect((await fetch(mcp, { method: "POST" })).status).toBe(401);

  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(mcp), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  try {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["get_status", "update_settings", "control"]),
    );

    // Paused from MCP, Home shows it as it does a shortcut's pause
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Home", exact: true })
      .click();
    await client.callTool({ name: "control", arguments: { action: "pause" } });
    const paused = page.getByRole("region", { name: "Tokio is paused" });
    await expect(paused).toBeVisible();
    await client.callTool({ name: "control", arguments: { action: "resume" } });
    await expect(paused).toBeHidden();
  } finally {
    await client.close();
  }
});
