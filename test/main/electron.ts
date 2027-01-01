import { EventEmitter } from "node:events";
import { pathToFileURL } from "node:url";
import { vi } from "vitest";

// Fakes of the Electron APIs main uses. test/setup.ts mocks "electron" with
// this module, so the code under test gets them, and tests read back what it
// created, sent and registered. Don't import "electron" here.

type Bounds = { x: number; y: number; width: number; height: number };
// The page's ?query, as Electron's loadFile takes it
type LoadFileOptions = { query?: Record<string, string> };

/** An event its listeners can cancel, like Electron's. */
export function cancelableEvent<T extends object>(props: T) {
  const event = {
    ...props,
    defaultPrevented: false,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
  };
  return event;
}

type Size = { width: number; height: number };

/** An image of the size, as capturePage gives: its PNG names its size. */
export const fakeImage = (size: Size) => ({
  getSize: () => size,
  resize: (to: Partial<Size>) =>
    fakeImage({
      width: to.width ?? size.width,
      height: to.height ?? size.height,
    }),
  toPNG: () => Buffer.from(`png ${size.width}x${size.height}`),
});

// A session's permission handlers, which deny or grant what pages ask
// The frame that asks, as Electron's request and check handlers get it
type PermissionDetails = { isMainFrame: boolean; requestingUrl?: string };

const fakeSession = () => ({
  setPermissionRequestHandler:
    vi.fn<
      (
        handler: (
          contents: unknown,
          permission: string,
          callback: (granted: boolean) => void,
          details?: PermissionDetails,
        ) => void,
      ) => void
    >(),
  setPermissionCheckHandler:
    vi.fn<
      (
        handler: (
          contents: unknown,
          permission: string,
          origin?: string,
          details?: PermissionDetails,
        ) => boolean,
      ) => void
    >(),
  webRequest: {
    onBeforeRequest:
      vi.fn<(filter: { urls: string[] }, listener: RequestListener) => void>(),
    onHeadersReceived: vi.fn<(listener: HeadersListener) => void>(),
  },
  on: vi.fn<
    (
      event: "will-download",
      listener: (event: { preventDefault: () => void }) => void,
    ) => void
  >(),
});

export class FakeWebContents extends EventEmitter {
  // Messages from this page only, which main can handle without ipcMain
  readonly ipc = Object.assign(new EventEmitter(), {
    handle:
      vi.fn<
        (
          channel: string,
          listener: (event: { senderFrame: { url: string } | null }) => unknown,
        ) => void
      >(),
  });
  readonly session = {
    clearStorageData: vi.fn(async () => {}),
    ...fakeSession(),
  };
  readonly send = vi.fn<(channel: string, ...args: unknown[]) => void>();
  readonly setWindowOpenHandler =
    vi.fn<
      (
        handler: (details: { url: string }) => { action: "allow" | "deny" },
      ) => void
    >();
  readonly executeJavaScript = vi.fn<(code: string) => Promise<unknown>>(
    async () => undefined,
  );
  readonly executeJavaScriptInIsolatedWorld = vi.fn<
    (worldId: number, scripts: { code: string }[]) => Promise<unknown>
  >(async () => undefined);
  readonly insertCSS = vi.fn<(css: string) => Promise<string>>(async () => "");
  readonly sendInputEvent =
    vi.fn<(event: { type: string; keyCode: string }) => void>();
  readonly setAudioMuted = vi.fn<(muted: boolean) => void>();
  // The page at its window's default size
  readonly capturePage = vi.fn(async () =>
    fakeImage({ width: 800, height: 600 }),
  );
  readonly loadURL = vi.fn<
    (url: string, options?: { baseURLForDataURL: string }) => Promise<void>
  >(async (url) => {
    this.url = url;
  });
  readonly loadFile = vi.fn<
    (file: string, options?: LoadFileOptions) => Promise<void>
  >(async (file, options) => {
    const url = pathToFileURL(file);
    for (const [key, value] of Object.entries(options?.query ?? {})) {
      url.searchParams.set(key, value);
    }
    this.url = url.href;
  });
  readonly close = vi.fn<() => void>(() => this.destroy());
  readonly reload = vi.fn<() => void>();
  private url = "";
  private destroyed = false;

  getURL() {
    return this.url;
  }

  isDestroyed() {
    return this.destroyed;
  }

  /** What happens to it when its window or view goes away. */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit("destroyed");
  }
}

export class FakeWebContentsView {
  readonly webContents = new FakeWebContents();
  readonly setBounds = vi.fn<(bounds: Bounds) => void>();
  readonly setBackgroundColor = vi.fn<(color: string) => void>();

  constructor(
    readonly options: { webPreferences?: Record<string, unknown> } = {},
  ) {
    fakes.created.views.push(this);
  }
}

type WindowOptions = {
  width?: number;
  height?: number;
  show?: boolean;
  webPreferences?: Record<string, unknown>;
  [option: string]: unknown;
};

export class FakeBrowserWindow extends EventEmitter {
  static getAllWindows() {
    return fakes.created.windows.filter((w) => !w.isDestroyed());
  }

  readonly webContents = new FakeWebContents();
  readonly contentView = {
    children: [] as FakeWebContentsView[],
    addChildView: vi.fn((view: FakeWebContentsView) => {
      this.contentView.children.push(view);
    }),
    removeChildView: vi.fn((view: FakeWebContentsView) => {
      const { children } = this.contentView;
      if (children.includes(view)) children.splice(children.indexOf(view), 1);
    }),
  };
  readonly show = vi.fn(() => {
    this.visible = true;
    this.emit("show");
  });
  readonly hide = vi.fn(() => {
    this.visible = false;
    this.emit("hide");
  });
  readonly minimize = vi.fn(() => {
    this.state = "minimized";
    this.emit("minimize");
  });
  readonly maximize = vi.fn(() => {
    this.state = "maximized";
    this.emit("maximize");
  });
  readonly unmaximize = vi.fn(() => {
    this.state = "normal";
    this.emit("unmaximize");
  });
  readonly restore = vi.fn(() => {
    this.state = "normal";
    this.emit("restore");
  });
  readonly focus = vi.fn();
  // Listeners of "close" can cancel it, then "closed" follows
  readonly close = vi.fn(() => {
    if (this.closing || this.destroyed) return;
    this.closing = true;
    const event = cancelableEvent({});
    this.emit("close", event);
    this.closing = false;
    if (event.defaultPrevented) return;
    this.destroyed = true;
    this.webContents.destroy();
    this.emit("closed");
  });
  // At once, with no close event to cancel it
  readonly destroy = vi.fn(() => {
    if (this.destroyed) return;
    this.destroyed = true;
    this.webContents.destroy();
    this.emit("closed");
  });
  readonly loadURL = vi.fn((url: string) => this.webContents.loadURL(url));
  readonly loadFile = vi.fn((file: string, options?: LoadFileOptions) =>
    this.webContents.loadFile(file, options),
  );
  private bounds: Bounds;
  private state: "normal" | "maximized" | "minimized" = "normal";
  private visible: boolean;
  private closing = false;
  private destroyed = false;

  constructor(readonly options: WindowOptions = {}) {
    super();
    this.bounds = {
      x: 0,
      y: 0,
      width: options.width ?? 800,
      height: options.height ?? 600,
    };
    this.visible = options.show ?? true;
    fakes.created.windows.push(this);
    // As Electron tells, so a test can set up its page before it loads
    fakes.app.emit("browser-window-created", {}, this);
  }

  getContentBounds() {
    return { ...this.bounds };
  }

  /** Resizes it the way the user would, with its resize event. */
  resize(width: number, height: number) {
    this.bounds = { ...this.bounds, width, height };
    this.emit("resize");
  }

  isVisible() {
    return this.visible;
  }

  isMaximized() {
    return this.state === "maximized";
  }

  isNormal() {
    return this.state === "normal";
  }

  isMinimized() {
    return this.state === "minimized";
  }

  isDestroyed() {
    return this.destroyed;
  }
}

export type FakeMenuItem = {
  label?: string;
  click?: () => void;
  role?: string;
  enabled?: boolean;
};

/** A tray icon: tests click it with emit("click") and read its menu. */
export class FakeTray extends EventEmitter {
  readonly setToolTip = vi.fn<(tooltip: string) => void>();
  readonly setContextMenu = vi.fn<(menu: { items: FakeMenuItem[] }) => void>();
  readonly destroy = vi.fn();

  constructor(readonly image: unknown) {
    super();
    fakes.created.trays.push(this);
  }
}

/** A system notification: tests click it with emit("click"). */
export class FakeNotification extends EventEmitter {
  static isSupported() {
    return true;
  }

  readonly show = vi.fn();

  constructor(readonly options: { title?: string; body?: string }) {
    super();
    fakes.created.notifications.push(this);
  }
}

type RequestListener = (
  details: { url: string; resourceType: string },
  callback: (response: { cancel: boolean }) => void,
) => void;

type HeadersListener = (
  details: {
    url: string;
    resourceType?: string;
    statusCode?: number;
    responseHeaders?: Record<string, string[]>;
  },
  callback: (response: {
    cancel?: boolean;
    responseHeaders?: Record<string, string[]>;
  }) => void,
) => void;

// Global shortcuts by accelerator. Tests mark the ones another app holds
// with take, and press fires one.
function createGlobalShortcut() {
  const registered = new Map<string, () => void>();
  const taken = new Set<string>();
  let suspended = false;
  return {
    register: vi.fn((accelerator: string, callback: () => void) => {
      // Electron refuses registrations while suspended
      if (suspended || taken.has(accelerator) || registered.has(accelerator)) {
        return false;
      }
      registered.set(accelerator, callback);
      return true;
    }),
    unregister: vi.fn((accelerator: string) => {
      registered.delete(accelerator);
    }),
    unregisterAll: vi.fn(() => {
      registered.clear();
    }),
    isRegistered: vi.fn((accelerator: string) => registered.has(accelerator)),
    setSuspended: vi.fn((value: boolean) => {
      suspended = value;
    }),
    isSuspended: vi.fn(() => suspended),
    take: (accelerator: string) => {
      taken.add(accelerator);
    },
    /** Fires the shortcut as its keys would; false when none fired. */
    press: (accelerator: string) => {
      const callback = registered.get(accelerator);
      if (suspended || !callback) return false;
      callback();
      return true;
    },
    reset: () => {
      registered.clear();
      taken.clear();
      suspended = false;
    },
  };
}

function createFakes() {
  return {
    created: {
      windows: [] as FakeBrowserWindow[],
      views: [] as FakeWebContentsView[],
      trays: [] as FakeTray[],
      notifications: [] as FakeNotification[],
    },
    ipcMain: new EventEmitter(),
    ipcRenderer: Object.assign(new EventEmitter(), {
      send: vi.fn<(channel: string, ...args: unknown[]) => void>(),
      invoke: vi.fn<(channel: string) => Promise<unknown>>(),
    }),
    contextBridge: {
      exposeInMainWorld: vi.fn<(key: string, api: unknown) => void>(),
    },
    app: Object.assign(new EventEmitter(), {
      isPackaged: false,
      commandLine: {
        appendSwitch: vi.fn<(name: string, value?: string) => void>(),
      },
      getPath: vi.fn((name: string) => `/fake/${name}`),
      setPath: vi.fn<(name: string, path: string) => void>(),
      getAppPath: vi.fn(() => "/fake/app"),
      getVersion: vi.fn(() => "1.0.0"),
      whenReady: vi.fn(() => Promise.resolve()),
      quit: vi.fn(),
      requestSingleInstanceLock: vi.fn(() => true),
      setAppUserModelId: vi.fn<(id: string) => void>(),
      getLocale: vi.fn(() => "en-US"),
      getLocaleCountryCode: vi.fn(() => "US"),
      getPreferredSystemLanguages: vi.fn(() => ["en-US"]),
    }),
    session: {
      // One per partition, as Electron keeps them
      partitions: new Map<string, ReturnType<typeof fakeSession>>(),
      fromPartition: vi.fn((partition: string) => {
        const { partitions } = fakes.session;
        if (!partitions.has(partition)) {
          partitions.set(partition, fakeSession());
        }
        return partitions.get(partition)!;
      }),
      defaultSession: fakeSession(),
    },
    protocol: {
      registerSchemesAsPrivileged:
        vi.fn<
          (
            schemes: { scheme: string; privileges: Record<string, boolean> }[],
          ) => void
        >(),
      handle:
        vi.fn<
          (
            scheme: string,
            handler: (request: Request) => Promise<Response>,
          ) => void
        >(),
    },
    shell: {
      openExternal: vi.fn<(url: string) => Promise<void>>(async () => {}),
    },
    Menu: {
      buildFromTemplate: vi.fn((items: FakeMenuItem[]) => ({ items })),
      // Electron's default menu, which a test can hand the code
      getApplicationMenu: vi.fn((): { items: FakeMenuItem[] } | null => null),
    },
    // Images only say what they were made from
    nativeImage: {
      createFromPath: vi.fn((path: string) => ({
        resize: (size: { width?: number; height?: number }) => ({
          path,
          ...size,
        }),
      })),
    },
    dialog: {
      showOpenDialog: vi.fn(async (..._args: unknown[]) => ({
        canceled: true,
        filePaths: [] as string[],
      })),
      showSaveDialog: vi.fn(async (..._args: unknown[]) => ({
        canceled: true,
        filePath: "",
      })),
    },
    // A 1920x1080 screen with a 40px taskbar
    screen: {
      getPrimaryDisplay: vi.fn(() => ({
        workAreaSize: { width: 1920, height: 1040 },
      })),
    },
    net: {
      fetch: vi.fn<(url: string) => Promise<Response>>(
        async () => new Response(null),
      ),
    },
    // Round-trips text, with the "v10" prefix Chromium's encryption adds
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (text: string) =>
        Buffer.from(`v10${text}`, "utf-8"),
      decryptStringAsync: async (data: Buffer) => ({
        shouldReEncrypt: false,
        result: data.toString("utf-8").replace(/^v\d\d/, ""),
      }),
    },
    globalShortcut: createGlobalShortcut(),
    // macOS's privacy settings, which allowed the camera
    systemPreferences: {
      getMediaAccessStatus: vi.fn(
        (
          _type: "camera" | "microphone" | "screen",
        ): "not-determined" | "granted" | "denied" | "restricted" | "unknown" =>
          "granted",
      ),
      askForMediaAccess: vi.fn(async (_type: "camera" | "microphone") => true),
    },
  };
}

// vi.resetModules() evaluates this module again, and the code under test then
// gets new copies of these. They keep the first ones, so tests see the same
// fakes as the code under test.
const KEY = Symbol.for("tokio:electron-fakes");
const fakes: ReturnType<typeof createFakes> =
  Reflect.get(globalThis, KEY) ?? createFakes();
Reflect.set(globalThis, KEY, fakes);

export const {
  ipcMain,
  ipcRenderer,
  contextBridge,
  app,
  session,
  protocol,
  shell,
  dialog,
  net,
  screen,
  safeStorage,
  systemPreferences,
  globalShortcut,
  Menu,
  nativeImage,
} = fakes;

export {
  FakeBrowserWindow as BrowserWindow,
  FakeWebContentsView as WebContentsView,
  FakeTray as Tray,
  FakeNotification as Notification,
};

/** The windows created in this test, oldest first. */
export const windows = () => [...fakes.created.windows];

/** The views created in this test, oldest first. */
export const views = () => [...fakes.created.views];

/** The tray icons created in this test, oldest first. */
export const trays = () => [...fakes.created.trays];

/** The notifications created in this test, oldest first. */
export const notifications = () => [...fakes.created.notifications];

// restoreMocks only restores spies, so the fakes' calls and implementations
// would carry over to the next test.
function resetMocks(value: unknown, seen = new Set<unknown>()) {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  for (const key of Object.keys(value)) {
    const prop: unknown = Reflect.get(value, key);
    if (vi.isMockFunction(prop)) prop.mockReset();
    else resetMocks(prop, seen);
  }
}

/** Forgets what earlier tests created, registered and stubbed. */
export function resetElectron() {
  fakes.created.windows.length = 0;
  fakes.created.views.length = 0;
  fakes.created.trays.length = 0;
  fakes.created.notifications.length = 0;
  fakes.session.partitions.clear();
  ipcMain.removeAllListeners();
  ipcRenderer.removeAllListeners();
  app.removeAllListeners();
  app.isPackaged = false;
  globalShortcut.reset();
  resetMocks(fakes);
}
