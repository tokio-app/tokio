import {
  CatalogOverlaySchema,
  getOverlayConfig,
  OverlayConfig,
  OverlayConfigSchema,
  OverlayMetadata,
  OverlayMetaSchema,
} from "@/common/schemas";
import { CustomGift, OverlayConfigRedux } from "@/common/types";
import { SERVER_PORT } from "@/common/util";
import { writeFileAtomic } from "@/helper/fs";
import { YAMLManagerService } from "@/services/yaml";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const SCRIPT_REGEX = /<script id="tokio-setup">[\s\S]*?<\/script>/i;

// Imported overlays are named by a random UUID, official ones by their id in
// the catalog.
const IMPORTED_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Part of the setup block. A streaming app on another computer opens
 * overlays through tokio-app.local pointed at this PC, or its address, where
 * the overlay SDK's socket to localhost would reach the wrong computer, so
 * sockets to localhost on the server port go to the host the page came from.
 * Previews and pages opened at localhost are left alone.
 */
export const REMOTE_SOCKET = `(() => {
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  if (location.port !== "${SERVER_PORT}" || loopback.includes(location.hostname)) return;
  const Native = window.WebSocket;
  window.WebSocket = class WebSocket extends Native {
    constructor(url, ...rest) {
      let target = url;
      try {
        const parsed = new URL(url);
        if (parsed.port === "${SERVER_PORT}" && loopback.includes(parsed.hostname)) {
          parsed.host = location.host;
          target = parsed.href;
        }
      } catch {}
      super(target, ...rest);
    }
  };
})();`;

// Where Tokio writes the overlay's ID, and its settings when it has them.
export const hasSetupBlock = (html: string) => SCRIPT_REGEX.test(html);

/**
 * Every gift there is to pick: TikTok's list, then the custom ones it misses,
 * so TikTok's entry is the one for a gift on both.
 */
export async function allGifts(lists: {
  getGifts(): Promise<CustomGift[]>;
  getCustomGifts(): Promise<CustomGift[]>;
}): Promise<CustomGift[]> {
  const gifts = await lists.getGifts();
  const listed = new Set(gifts.map((gift) => gift.value));
  const custom = await lists.getCustomGifts();
  return [...gifts, ...custom.filter((gift) => !listed.has(gift.value))];
}

/** Whether the settings pick the gift: what the overlay reads has it then. */
export const picksGift = (config: OverlayConfig, gift: CustomGift) =>
  JSON.stringify(getOverlayConfig(config, [gift])) !==
  JSON.stringify(getOverlayConfig(config, []));

/**
 * Overlays installed in the overlays folder, each in a folder named by its id.
 * Lets a rebuilt store get its overlay list back. Other folders (installs in
 * progress, copies the user made) are left out: their names may not be paths
 * the server can mount.
 */
export async function findOverlays(
  folder: string,
  yaml: YAMLManagerService,
): Promise<(OverlayMetadata & { id: string })[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(
    () => [],
  );
  const overlays: (OverlayMetadata & { id: string })[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const named =
      IMPORTED_ID.test(entry.name) ||
      CatalogOverlaySchema.shape.id.safeParse(entry.name).success;
    if (!entry.isDirectory() || !named) continue;
    const overlay = await overlayEntry(
      join(folder, entry.name),
      entry.name,
      yaml,
    );
    if (overlay) overlays.push(overlay);
  }
  return overlays;
}

/** The store's entry for the overlay in `path` under `id`, or null. */
export async function overlayEntry(
  path: string,
  id: string,
  yaml: YAMLManagerService,
): Promise<(OverlayMetadata & { id: string }) | null> {
  const res = await processOverlay(path, yaml);
  if (!res.success || !res.data) return null;
  return { ...res.data.info, id, external: IMPORTED_ID.test(id) };
}

/**
 * The chat commands an overlay answers: info.yaml's, and the values of the
 * input fields and table input columns marked `command`.
 */
export function chatCommands(
  info: OverlayMetadata,
  config?: OverlayConfig,
): string[] {
  const values = (config?.fields ?? []).flatMap((field): unknown[] => {
    if (field.type === "input") {
      return field.attributes.command ? [field.attributes.value] : [];
    }
    if (field.type !== "table") return [];
    const ids = field.attributes.columns
      .filter((column) => column.type === "input" && column.attributes.command)
      .map((column) => column.id);
    return field.attributes.value.flatMap((row) => ids.map((id) => row[id]));
  });
  return [...(info.commands ?? []), ...values].filter(
    (value): value is string =>
      typeof value === "string" && value.trim() !== "",
  );
}

export async function processOverlay(
  basedir: string,
  yaml: YAMLManagerService,
): Promise<{
  success: boolean;
  data?: {
    info: OverlayMetadata;
    config?: OverlayConfig;
    htmlContent: string;
  };
  paths?: {
    config: string;
  };
}> {
  try {
    const files = await readdir(basedir);

    let configPath = "";
    let infoPath = "";
    let htmlPath = "";

    for (const file of files) {
      if (file === "config.yaml" || file === "config.yml")
        configPath = join(basedir, file);
      else if (file === "info.yaml" || file === "info.yml")
        infoPath = join(basedir, file);
      else if (file === "index.html") htmlPath = join(basedir, file);
    }

    if (!infoPath || !htmlPath) {
      return { success: false };
    }

    const [info_data, htmlContent] = await Promise.all([
      // Not loadFile, which reads an empty file as a missing one and logs nothing
      readFile(infoPath, "utf-8").then((content) =>
        yaml.parseFile(infoPath, content, OverlayMetaSchema),
      ),
      readFile(htmlPath, "utf-8"),
    ]);

    if (!info_data) {
      return { success: false };
    }

    let config_data: OverlayConfig | undefined = undefined;

    if (info_data.config) {
      if (!configPath) {
        return { success: false };
      }

      config_data =
        (await yaml.loadFile(configPath, OverlayConfigSchema)) ?? undefined;

      if (!config_data) {
        return { success: false };
      }

      if (!htmlContent || !hasSetupBlock(htmlContent)) {
        return { success: false };
      }
    }

    return {
      success: true,
      data: {
        info: info_data,
        config: config_data,
        htmlContent,
      },
      paths: {
        config: configPath,
      },
    };
  } catch {
    return { success: false };
  }
}

export async function processHTML(
  id: string,
  html: string,
  dir: string,
  config?: OverlayConfig,
  gifts?: CustomGift[] | null,
): Promise<{
  success: boolean;
  parsed?: OverlayConfigRedux;
  error?: unknown;
}> {
  try {
    const htmlPath = join(dir, "index.html");
    const overlay_config = config ? getOverlayConfig(config, gifts) : undefined;
    // Overlays imported before the block was required may not have it.
    if (!hasSetupBlock(html)) {
      return {
        success: true,
        parsed: overlay_config,
      };
    }

    let setup = `window.__OVERLAY_ID__ = "${id}";`;
    if (overlay_config) {
      const safeJson = JSON.stringify(overlay_config).replace(/</g, "\\u003c");
      setup = `window.__OVERLAY_CONFIG__ = ${safeJson}; ${setup}`;
    }
    const newScriptBlock = `<script id="tokio-setup"> ${setup} ${REMOTE_SOCKET} </script>`;

    // A function, so $& or $$ in a setting stay as typed.
    const finalHtml = html.replace(SCRIPT_REGEX, () => newScriptBlock);

    // `html` is the file as read, so most starts write nothing.
    if (finalHtml !== html) await writeFileAtomic(htmlPath, finalHtml);

    return {
      success: true,
      parsed: overlay_config,
    };
  } catch (error) {
    return { success: false, error };
  }
}
