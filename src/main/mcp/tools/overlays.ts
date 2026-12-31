import {
  ALERT_TRIGGERS,
  GOAL_TRIGGER,
  isRecord,
  localizeOverlayConfig,
  type MediaFile,
  OverlayConfigSchema,
  type StudioElement,
  StudioElementSchema,
  StudioGroupSchema,
  type StudioItem,
  type StudioOverlay,
  StudioOverlaySchema,
  type StudioSource,
  StudioTriggerSchema,
} from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, type Platform } from "@/common/types";
import {
  ALERT_MESSAGE_VARIABLES,
  catalogState,
  countedVariables,
  findStudioItem,
  getOverlayURL,
  getStudioOverlayURL,
  type InstalledSizes,
  inView,
  newStudioElement,
  newStudioGroup,
  otherView,
  resized,
  settleViews,
  STUDIO_NUMBERS,
  studioElements,
  testable,
} from "@/common/util";
import { language, t } from "@/helper/i18n";
import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  activeProfile,
  deepMerge,
  fail,
  invalid,
  invokeOk,
  ok,
  refuseKeys,
  unknownKeys,
  unknownTriggerKeys,
} from "../common";
import {
  defineKind,
  defineTool,
  type Handler,
  type Kinds,
  type Sections,
  type ToolDef,
  WRITE,
} from "../defs";

export const sections: Sections = {};

const matches = (query: string | undefined, ...texts: string[]) => {
  const wanted = query?.toLowerCase();
  return !wanted || texts.some((text) => text.toLowerCase().includes(wanted));
};

const needsId = (kind: string) => fail(`Testing a ${kind} needs its id.`);

// An installed overlay the store holds: the handlers refuse other ids with an
// error notice, which a typo from the model shouldn't show the streamer
const isStored = ({ storeManagerService }: Handler, id: string) =>
  storeManagerService.getSettings().overlays.some((o) => o.id === id);

const findStudio = ({ storeManagerService }: Handler, id: string) =>
  storeManagerService.getStudio().find((o) => o.id === id);

const findTestOverlay = ({ overlayService }: Handler, id: string) =>
  overlayService.getTestOverlays().find((o) => o.id === id);

// The schema of an element's own kind: the union's check passes a key only
// another kind has, which the save then drops
const elementSchema = (kind: unknown) =>
  StudioElementSchema.options.find((o) => o.shape.kind.value === kind);

// Filters the editor has no field for, so the streamer couldn't see or
// clear them (triggers.md): reactions show the minimum only, counters
// neither. A default passes, since a copy of a stored overlay sends them.
const NO_FIELD = { min_coins: 0, roles: [] };

// A picture that keeps all of itself
const UNCROPPED = { left: 0, top: 0, right: 0, bottom: 0 };

function hiddenKeys(
  item: unknown,
  prefix: string,
  fields: (keyof typeof NO_FIELD)[],
): string[] {
  if (!isRecord(item)) return [];
  const also: unknown[] = Array.isArray(item.also_triggers)
    ? item.also_triggers
    : [];
  const rows: [string, unknown][] = [
    ["trigger", item.trigger],
    ...also.map((row, i): [string, unknown] => [`also_triggers.${i}`, row]),
  ];
  return rows.flatMap(([path, row]) =>
    isRecord(row)
      ? fields
          .filter(
            (f) =>
              Object.hasOwn(row, f) && !isDeepStrictEqual(row[f], NO_FIELD[f]),
          )
          .map(
            (f) => `${prefix}${path}.${f} (Overlay Studio has no such filter)`,
          )
      : [],
  );
}

const unknownElementKeys = (element: unknown, prefix: string) => [
  ...unknownKeys(
    elementSchema(isRecord(element) ? element.kind : undefined) ??
      StudioElementSchema,
    element,
    prefix,
  ),
  ...unknownTriggerKeys(StudioTriggerSchema, element, prefix),
  ...hiddenKeys(element, prefix, ["roles"]),
];

const unknownGroupKeys = (group: unknown, prefix: string) => [
  ...unknownKeys(StudioGroupSchema, group, prefix),
  ...unknownTriggerKeys(StudioTriggerSchema, group, prefix),
  ...hiddenKeys(group, prefix, ["roles"]),
];

// unknownKeys stops at arrays, and a studio overlay is mostly its items: a
// typo in an element would be dropped and reported as saved
function unknownItemKeysOf(item: unknown, prefix: string): string[] {
  if (!isRecord(item) || item.kind !== "group") {
    return unknownElementKeys(item, prefix);
  }
  const elements: unknown[] = Array.isArray(item.elements) ? item.elements : [];
  return [
    ...unknownGroupKeys(item, prefix),
    ...elements.flatMap((element, j) =>
      unknownElementKeys(element, `${prefix}elements.${j}.`),
    ),
  ];
}

const unknownItemKeys = (items: unknown): string[] =>
  Array.isArray(items)
    ? items.flatMap((item: unknown, i) =>
        unknownItemKeysOf(item, `items.${i}.`),
      )
    : [];

const CounterSchema = StudioOverlaySchema.shape.counters.unwrap().element;

const unknownCounterKeys = (counters: unknown): string[] =>
  Array.isArray(counters)
    ? counters.flatMap((counter: unknown, i) => [
        ...unknownKeys(CounterSchema, counter, `counters.${i}.`),
        ...hiddenKeys(counter, `counters.${i}.`, ["min_coins", "roles"]),
      ])
    : [];

// The names a text already fills: a counter named so would never show
const TAKEN_NAMES = new Set<string>([
  ...STUDIO_NUMBERS,
  ...Object.values(ALERT_MESSAGE_VARIABLES).flat(),
]);

// The schema takes any counter name, since the editor saves one while it's
// typed and warns about it. Here no one sees a warning.
function counterProblem(counters: StudioOverlay["counters"]) {
  const seen = new Set<string>();
  for (const [i, { name }] of counters.entries()) {
    if (name === "") return `counters.${i} needs a name.`;
    if (TAKEN_NAMES.has(name)) {
      return `counters.${i}: {${name}} is a LIVE number or an event's variable, pick another name.`;
    }
    if (seen.has(name)) return `counters.${i}: another counter is ${name}.`;
    seen.add(name);
  }
  return undefined;
}

// The schema takes a web page with no url, since the editor saves one before
// it's typed. Here it would report the page added and draw nothing, so a
// new one is refused; one the editor left empty doesn't block a save.
function blankPage(overlay: StudioOverlay, before?: StudioOverlay) {
  const blank = (o: StudioOverlay) =>
    studioElements(o)
      .filter(
        (e) =>
          e.kind === "overlay" &&
          e.source?.type === "url" &&
          e.source.url === "",
      )
      .map((e) => e.id);
  const old = new Set(before ? blank(before) : []);
  return blank(overlay).some((id) => !old.has(id))
    ? "A web page element needs its url."
    : undefined;
}

// The first "Overlay N" no studio overlay is named, as the Studio page picks
function newStudioName({ storeManagerService }: Handler) {
  const taken = new Set(
    storeManagerService.getStudio().map((o) => o.name.trim()),
  );
  let number = 1;
  while (taken.has(t("studio.newName", { number }))) number++;
  return t("studio.newName", { number });
}

const TRIGGER_VARIABLES = ALERT_TRIGGERS.map((trigger) => {
  const names = countedVariables(trigger).map((n) => `{${n}}`);
  return `${trigger}: ${names.join(" ") || "none"}`;
}).join("; ");

const StudioChanges = StudioOverlaySchema.omit({ id: true });

// Each view's URL, for an overlay with both: the plain url shows size's
const viewURLs = (overlay: StudioOverlay) =>
  overlay.both_views
    ? {
        urls: {
          portrait: getStudioOverlayURL(overlay.id, "portrait"),
          landscape: getStudioOverlayURL(overlay.id, "landscape"),
        },
      }
    : {};

// The view to edit or preview, which a one-view overlay has only on size
export const StudioViewInput = z
  .enum(["portrait", "landscape"])
  .optional()
  .describe(
    "Which canvas of an overlay with both_views: x, y, width, height, rotation, flips and hidden are that view's. size's if left out.",
  );

/** Why a one-view overlay doesn't have the view, else null. */
export const missingView = (
  overlay: StudioOverlay,
  view: StudioOverlay["size"] | undefined,
) =>
  view === undefined || view === overlay.size || overlay.both_views
    ? null
    : `This overlay has one canvas, ${overlay.size}; set both_views first.`;

// Trimmed: the handler logs a blank name as an error
const TestOverlayChanges = z
  .object({ name: z.string().trim().min(1) })
  .strict();

export const kinds: Kinds = {
  overlays: defineKind({
    notes:
      "Installed overlays, official (from the catalog) or imported. Each is one browser source at its url. platforms: where it works (null: every platform). Their settings are the overlay_settings kind and save_overlay_settings. Importing a folder is only in the app.",
    list: ({ overlayService }, { query, limit }) => {
      const found = overlayService
        .getOverlays()
        .filter((o) => matches(query, o.id, o.name));
      return ok({
        total: found.length,
        overlays: found.slice(0, limit).map((o) => ({
          id: o.id,
          name: o.name,
          version: o.version,
          official: !o.external,
          hasSettings: o.config,
          platforms: Array.isArray(o.platforms) ? o.platforms : null,
          url: getOverlayURL(o.id),
        })),
      });
    },
    remove: async (handler, id) => {
      if (!isStored(handler, id)) return fail(`No overlay ${id} is installed.`);
      const { error } = await invokeOk(handler, APP_EVENTS.REMOVE_OVERLAY, {
        id,
      });
      return error ?? ok("Removed.");
    },
    test: async (handler, id) => {
      if (id === undefined) return needsId("overlay");
      const { overlayService, serverService } = handler;
      // Every id would keep a test LIVE in memory until Tokio quits
      if (!overlayService.getOverlays().some((o) => o.id === id)) {
        return fail(`No overlay ${id} is served.`);
      }
      // TEST_OVERLAY's reply only makes an open Overlays page send them
      const profile = await activeProfile(handler);
      const payloads = overlayService.getTestPayloads(
        id,
        profile?.platforms ?? ["tiktok"],
      );
      const sent = payloads.every((p) => serverService.sendToClient(id, p));
      return ok({
        events: payloads.length,
        // false: no browser source has the overlay open
        reachedStream: sent,
      });
    },
  }),

  overlay_settings: defineKind({
    notes:
      "An installed overlay's settings, by the overlay's id: its sections and fields, each with its id, type, value and default (and options, min and max, or a table's columns). Change them with save_overlay_settings, by field id.",
    get: async ({ overlayService }, id) => {
      const res = await overlayService.getConfig(id);
      if (!res.success) {
        return fail(
          `No overlay ${id} is installed, or its settings can't be read.`,
        );
      }
      if (!res.data) return ok({ id, settings: null });
      return ok({ id, settings: localizeOverlayConfig(res.data, language()) });
    },
  }),

  official_overlays: defineKind({
    notes:
      "The official overlays' catalog, read from GitHub. state: install (not installed), installed (up to date), update, or breaking (a new first version number: ask the streamer before install_overlay with confirmBreaking). platforms: where it works (null: every platform). This lists every entry; the app's Official overlays page shows only the ones for the profile's platforms, and the installed ones.",
    list: async ({ overlayService }, { query, limit }) => {
      const res = await overlayService.getCatalog();
      if (!res.success) {
        return fail(
          "Tokio couldn't read the overlay catalog. It may be offline.",
        );
      }
      const installed = overlayService.getOverlays();
      const found = res.data!.filter((e) =>
        matches(query, e.id, e.name, e.description),
      );
      return ok({
        total: found.length,
        overlays: found.slice(0, limit).map((e) => ({
          id: e.id,
          name: e.name,
          version: e.version,
          description: e.description,
          hasSettings: e.config,
          platforms: e.platforms ?? null,
          state: catalogState(e, installed),
          installedVersion:
            installed.find((o) => o.id === e.id && !o.external)?.version ??
            null,
        })),
      });
    },
  }),

  studio_overlay: defineKind({
    schema: StudioChanges,
    notes: [
      "Overlay Studio's overlays, shared by every profile. Each is one browser source at its url, a canvas of 1080x1920 px (portrait) or 1920x1080 (landscape); x, y, width and height are px of it from the top left.",
      "items go back to front (the first is the back): groups (kind group, with elements back to front) and elements on their own. Groups don't hold groups. Every id in the overlay, groups' and elements' both, must be unique: pick short new ones. save_item replaces items whole, so send the full list.",
      "both_views: a portrait and a landscape view in one overlay, a browser source each: urls.portrait and urls.landscape (url?view=...); the plain url shows size's view. An element's x, y, width, height, rotation, flip_x, flip_y and hidden are size's view, and its other holds them on the other canvas; a group's other holds its rotation, flips and hidden there. Everything else is shared. sound_view (portrait, landscape or both, the default) is the view whose page plays the overlay's sounds, videos and messages, for a stream that shows the two; a web page, or an imported overlay with sound of its own, plays it in both. A missing other is laid out by Tokio's rule: the same size (shrunk to fit), and by the third its center is in, the same gap to the near edge, or the same share of the width or height in the middle third; a group's elements move as one. Turning both_views off keeps size's view. With one view, other is null.",
      "Element kinds: text, media (file: a basename from list media), sound (plays in the overlay at volume 0 to 100: sound { file from list sounds, start and end seconds, end null for its end }, again from its start with loop; or tts { voice, message, speed, pitch } spoken on its own event trigger (never a goal), its variables filled, which wins over sound; a voice sent replaces the whole voice; when only always, which plays it while shown, in a group when the group shows, or event, on its trigger), camera, gift (gift id or null for the one sent), emote, shape, viewer (the viewer who set it off), bar (a goal bar: fills as number, a LIVE number but uptime or a counter's name, comes to goal), list (rows of its source: gifters, this LIVE's top gifters on its platform, tiktok by default, twitch, youtube or kick, ranked in that platform's currency (coins, Bits, US dollars or Kicks) and only those who sent some; giftsubs, who gifted the most subs on its platform, twitch, youtube or kick; or its newest followers, gifts or chat), overlay (source: an installed overlay's id, an alert's id, the timer, the polls overlay, games { game, column }: a game's overlay, one of its columns or null for all of them, or url { url }: a web page, http or https, never Tokio's own port 37891, shown sandboxed with no popups, forms or permissions; many sites refuse to be shown inside another page and stay blank).",
      "Pictures (media, camera, gift, emote, viewer) and overlay embeds take crop (fractions cut from each side, left+right and top+bottom under 1) and rounding (% of the shorter side, 50 is round). Here crop keeps the box, which shows the kept part: a picture scales to fit it, and all of an embed's page is box / (1 - left - right) by box / (1 - top - bottom), clipped. To keep a page as it was, shrink the box by the part cut.",
      "An overlay embed's viewport { width, height } is the least room its page gets, in the page's own px, and the page is scaled to fill its box: twice the box shows it at half its size, with more of it. null is a page as big as the box, unscaled. A change op with another width or height zooms the page, as in the editor: it turns a null viewport into the room the page had, or what the overlay says it needs if that's more. Send viewport to set it yourself. Only installed overlays and web pages zoom: the timer, polls, games, alerts and the installed ones made to fill their page, like the jars, fit any box. An installed overlay that says its size starts in it when added without one.",
      "Every element can have a shadow (shadow_x and shadow_y 0 make a glow) and a blur. Texts take an outline, letter_spacing and line_height (% of size), italic and caps; texts and shapes a gradient from color into gradient_color at gradient_angle (CSS degrees: 90 runs left to right).",
      "when: always (on screen), event (hidden until its trigger, then shows for seconds with its entrance and exit; on stream, an event while it shows or leaves waits its turn, in order, at most queue_length waiting (1 to 100, newer ones dropped; 0 is no limit, but Like reactions stop at 10)), animate (on screen, plays its animation on each trigger) or loop (on screen, plays idle forever). A group reacts as one, its elements keep their own when. On Like it reacts every likes_every likes from all viewers. An embedded alert (an overlay element with an alert's source) has no trigger of its own: event shows it as its alert's image or video shows, for as long, any other when on screen, and its triggers, delay and seconds do nothing. Alerts belong to a profile and these overlays to all of them, so an alert's source has profiles, each profile's own alert by the profile's id (list profiles); a profile not in it shows id's, if it has that alert. To change what one profile shows, set its entry in profiles and leave id.",
      `It also reacts to each of also_triggers (up to 4 more), and waits delay seconds (0 to 10) before it plays. A trigger of type ${GOAL_TRIGGER} reacts once per LIVE when number (a LIVE number but uptime, or a counter's name) reaches goal. counters (up to 10) count a trigger during the LIVE, a gift by its gifts and a Like by its likes, and texts show each as {name}: a name of word characters, not empty, taken or a LIVE number's.`,
      `Texts can say ${STUDIO_NUMBERS.map((n) => `{${n}}`).join(" ")} (the LIVE's numbers; each currency is its platform's, never added up: {coins} TikTok's coins, {kicks} Kick's Kicks, {bits} Twitch's Bits, {superchats} YouTube's Super Chats in US dollars, a dash until the exchange rates load; {giftsubs} counts the subs gifted on Twitch, YouTube and Kick) and, while they react, their trigger's variables: ${TRIGGER_VARIABLES}. Trigger values and fields are the alert kind's (describe alert), min_coins's units included, but reactions take no roles, and counters neither roles nor min_coins: the editor has no field for them.`,
      "test plays every reacting element and group once on stream, with samples, and shows each embedded alert's image or video in it, without the alert's sound; args.item (an element's or group's id, shown in either view) plays only it, a group with its elements that react, a sound, an embedded alert or an installed overlay whatever its when. The whole overlay's test leaves installed overlays out, since they keep the samples on stream for hours. A game's overlay isn't tested here: test games_overlay_row.",
      "To change single items, use edit_studio_overlay instead of resending items; its view edits the other canvas's boxes. save_item has no view: its items carry both views' boxes.",
      "preview_studio_overlay returns a picture of the overlay, of either view with view.",
      "To duplicate one: get it, then save_item without id, sending its fields minus id, url and urls.",
    ].join("\n"),
    list: ({ storeManagerService }, { query, limit }) => {
      const found = storeManagerService
        .getStudio()
        .filter((o) => matches(query, o.name));
      return ok({
        total: found.length,
        overlays: found.slice(0, limit).map((o) => ({
          id: o.id,
          name: o.name,
          size: o.size,
          both_views: o.both_views,
          items: o.items.length,
          url: getStudioOverlayURL(o.id),
          ...viewURLs(o),
        })),
      });
    },
    get: (handler, id) => {
      const overlay = findStudio(handler, id);
      if (!overlay) return fail(`No studio overlay ${id}.`);
      return ok({
        ...overlay,
        url: getStudioOverlayURL(id),
        ...viewURLs(overlay),
      });
    },
    save: async (handler, id, changes) => {
      const unknown = refuseKeys([
        ...unknownItemKeys(changes.items),
        ...unknownCounterKeys(changes.counters),
      ]);
      if (unknown) return unknown;
      const stored =
        id === undefined
          ? { id: randomUUID(), name: newStudioName(handler) }
          : findStudio(handler, id);
      if (!stored) return fail(`No studio overlay ${id}.`);
      const merged = deepMerge(stored, changes);
      try {
        if (isRecord(merged) && Array.isArray(merged.items)) {
          const library = libraryOf(handler);
          for (const item of merged.items as unknown[]) {
            const elements: unknown[] =
              isRecord(item) && Array.isArray(item.elements)
                ? item.elements
                : [item];
            for (const element of elements) {
              withFile(element, element, library);
            }
          }
        }
      } catch (e) {
        if (!(e instanceof EditError)) throw e;
        return fail(`${e.message} Nothing was saved.`);
      }
      // Checked before the add, so a bad overlay doesn't leave an empty one
      const parsed = StudioOverlaySchema.safeParse(merged);
      if (!parsed.success) return invalid(parsed.error);
      // A second view gets its missing boxes, one view none
      const overlay = settleViews(parsed.data);
      // Only the ones sent: the editor's may be mid-typing
      const problem =
        (changes.counters === undefined
          ? undefined
          : counterProblem(overlay.counters)) ??
        blankPage(
          overlay,
          id === undefined ? undefined : findStudio(handler, id),
        );
      if (problem) return fail(`${problem} Nothing was saved.`);

      if (id === undefined) {
        const { error } = await invokeOk(
          handler,
          APP_EVENTS.ADD_STUDIO_OVERLAY,
          { id: overlay.id, name: overlay.name },
        );
        if (error) return error;
      }
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.SAVE_STUDIO_OVERLAY,
        { overlay },
      );
      return (
        error ??
        ok({
          id: overlay.id,
          name: overlay.name,
          url: getStudioOverlayURL(overlay.id),
          ...viewURLs(overlay),
        })
      );
    },
    remove: async (handler, id) => {
      if (!findStudio(handler, id)) return fail(`No studio overlay ${id}.`);
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.REMOVE_STUDIO_OVERLAY,
        { id },
      );
      return error ?? ok("Removed.");
    },
    testArgs: z
      .object({
        item: z
          .string()
          .optional()
          .describe(
            "An element's or group's id: test only it, a group with its elements.",
          ),
      })
      .strict(),
    test: async (handler, id, { item }) => {
      if (id === undefined) return needsId("studio overlay");
      const overlay = findStudio(handler, id);
      if (!overlay) return fail(`No studio overlay ${id}.`);
      if (item !== undefined) {
        if (!findStudioItem(overlay, item)) {
          return fail(`No element or group ${item} in studio overlay ${id}.`);
        }
        // Shown in either view plays on that view's browser source
        const views = overlay.both_views
          ? [overlay, otherView(overlay)]
          : [overlay];
        const plays = views.some((shown) => {
          const found = findStudioItem(shown, item);
          return found && testable(found.item, found.group);
        });
        if (!plays) {
          return fail(
            `${item} plays nothing: it doesn't react to events, it's hidden (in every view), or it's a sound with nothing to play.`,
          );
        }
      }
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.TEST_STUDIO_OVERLAY,
        { id, item },
      );
      return error ?? ok("Played on its browser sources.");
    },
  }),

  test_overlay: defineKind({
    schema: TestOverlayChanges,
    notes:
      "Ids for testing an overlay that isn't imported: the overlay connects to Tokio with the id, and test sends it a test LIVE's events. They can be added and removed, not renamed.",
    list: ({ overlayService }, { query, limit }) => {
      const found = overlayService
        .getTestOverlays()
        .filter((o) => matches(query, o.name));
      return ok({
        total: found.length,
        testOverlays: found
          .slice(0, limit)
          .map(({ id, name }) => ({ id, name })),
      });
    },
    save: async (handler, id, changes) => {
      if (id !== undefined) {
        return fail("A test overlay can't be changed, only added or removed.");
      }
      const parsed = TestOverlayChanges.safeParse(changes);
      if (!parsed.success) return invalid(parsed.error);
      const before = new Set(
        handler.overlayService.getTestOverlays().map((o) => o.id),
      );
      const { error, data } = await invokeOk(
        handler,
        APP_EVENTS.ADD_TEST_OVERLAY,
        parsed.data,
        APP_EVENTS_RESPONSE.GET_TEST_OVERLAYS,
      );
      if (error) return error;
      const added = data.data?.find((o) => !before.has(o.id));
      return ok(added ? { id: added.id, name: added.name } : "Added.");
    },
    remove: async (handler, id) => {
      if (!findTestOverlay(handler, id)) return fail(`No test overlay ${id}.`);
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.REMOVE_TEST_OVERLAY,
        { id },
      );
      return error ?? ok("Removed.");
    },
    test: async (handler, id) => {
      if (id === undefined) return needsId("test overlay");
      // Every id would keep a test LIVE in memory until Tokio quits
      if (!findTestOverlay(handler, id)) return fail(`No test overlay ${id}.`);
      // Its success: false means no overlay is connected, not a failure
      const { error, replies } = await handler.invoke(
        APP_EVENTS.SEND_TEST_EVENTS,
        { id },
      );
      if (error) return fail(error.message);
      const reply: unknown = replies.findLast(
        ([channel]) => channel === APP_EVENTS_RESPONSE.SEND_TEST_EVENTS,
      )?.[1];
      return ok({ reachedOverlay: isRecord(reply) && reply.success === true });
    },
  }),
};

const InstallInput = z
  .object({
    id: z.string().describe("The catalog id, from list official_overlays"),
    confirmBreaking: z
      .boolean()
      .optional()
      .describe(
        "true only after the streamer agreed to a breaking update: its settings may not carry over and the overlay may look or work differently",
      ),
  })
  .strict();

const SaveSettingsInput = z
  .object({
    id: z.string().describe("The overlay's id"),
    values: z
      .record(z.string(), z.unknown())
      .describe("New values by field id, each of the field's type"),
  })
  .strict();

// One shape for every op, not a union: some clients choke on anyOf
const EditOp = z
  .object({
    op: z
      .enum(["add", "change", "remove", "move"])
      .describe(
        "add: a new item (item), placed by group or behind, else in front. change: deep-merges set into item id. remove: item id (a group goes with its elements). move: item id into group and/or right behind behind.",
      ),
    id: z
      .string()
      .min(1)
      .optional()
      .describe("The element or group to change, remove or move"),
    item: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'add: the new element or group. kind is required (an element kind, or "group" with its elements); the rest falls back to the kind\'s defaults, centered. Without id it gets a new one.',
      ),
    set: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("change: the fields to change. Not kind, id or elements."),
    group: z
      .string()
      .nullable()
      .optional()
      .describe(
        "add, move: the group to put it in, at the front of its elements. null (move): on its own, in front. Groups don't go into groups.",
      ),
    behind: z
      .string()
      .optional()
      .describe(
        "add, move: the item to put it right behind, in that item's group if it's in one",
      ),
  })
  .strict();
type EditOp = z.output<typeof EditOp>;

const EditInput = z
  .object({
    id: z.string().describe("The studio overlay's id"),
    view: StudioViewInput,
    ops: z
      .array(EditOp)
      .min(1)
      .max(100)
      .describe("Applied in order. If one fails, nothing is saved."),
  })
  .strict();

const EDIT_FIELDS: Record<EditOp["op"], string[]> = {
  add: ["item", "group", "behind"],
  change: ["id", "set"],
  remove: ["id"],
  move: ["id", "group", "behind"],
};

// An op the model got wrong: ends the edit, nothing saved
class EditError extends Error {}

const parseItem = <T extends z.ZodType>(schema: T, value: unknown) => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new EditError(`Invalid values:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};

const idsOf = (items: StudioItem[]) =>
  new Set(
    items.flatMap((item) =>
      item.kind === "group"
        ? [item.id, ...item.elements.map((e) => e.id)]
        : [item.id],
    ),
  );

// The given id, or a short new one, unique in the overlay
function takeId(raw: Record<string, unknown>, taken: Set<string>): string {
  if (raw.id !== undefined && typeof raw.id !== "string") {
    throw new EditError("An id must be a string.");
  }
  if (raw.id !== undefined && taken.has(raw.id)) {
    throw new EditError(`The id ${raw.id} is taken.`);
  }
  let id = raw.id;
  while (id === undefined || taken.has(id)) id = randomBytes(4).toString("hex");
  taken.add(id);
  return id;
}

// A new element from its kind's defaults, as the editor adds one
function newElement(
  raw: unknown,
  size: StudioOverlay["size"],
  platforms: readonly Platform[],
  taken: Set<string>,
  library: Library,
): StudioElement {
  const kind = isRecord(raw) ? elementSchema(raw.kind)?.shape.kind.value : "";
  if (!isRecord(raw) || !kind) {
    throw new EditError("An element needs a known kind.");
  }
  const id = takeId(raw, taken);
  const made = (source: StudioSource | null) => {
    const start = newStudioElement(
      kind,
      size,
      platforms,
      source,
      library.installed,
    );
    const merged = deepMerge(start, { ...raw, id });
    return parseItem(StudioElementSchema, withFile(merged, raw, library));
  };
  const element = made(null);
  // Again with its source checked, which an embed takes its size from
  return element.kind === "overlay" ? made(element.source) : element;
}

// The libraries an element's file must be in, and the overlays it can frame
type Library = {
  sounds: MediaFile[];
  media: MediaFile[];
  installed: InstalledSizes;
};

const libraryOf = ({
  storeManagerService,
  overlayService,
}: Handler): Library => ({
  sounds: storeManagerService.getSounds(),
  media: storeManagerService.getMedia(),
  installed: overlayService.getOverlays(),
});

/**
 * A media or sound element as the alerts' tool takes an alert's media,
 * sound and voice (mergeAlert): its file must be in its library, whose
 * name it takes, and a voice sent replaces the whole voice, or it would
 * keep the last engine's id (tts.md). A sound as the editor offers it:
 * only when always or event, and a message on events alone, never a goal,
 * which has no values to fill. Other kinds pass as they are. Changes
 * `merged`.
 */
function withFile(merged: unknown, sent: unknown, library: Library): unknown {
  if (!isRecord(merged) || !isRecord(sent)) return merged;
  if (merged.kind === "media") {
    const file = typeof merged.file === "string" ? merged.file : "";
    const listed = library.media.find((m) => m.file === file);
    if (file !== "" && !listed) {
      throw new EditError(
        "That file isn't in the media library: list media, or add it with add_to_library.",
      );
    }
    merged.name = listed?.name ?? "";
    return merged;
  }
  if (merged.kind !== "sound") return merged;
  if (merged.when === "animate" || merged.when === "loop") {
    throw new EditError("A sound's when is always or event.");
  }
  const rows: unknown[] = [
    merged.trigger,
    ...(Array.isArray(merged.also_triggers) ? merged.also_triggers : []),
  ];
  if (isRecord(merged.tts) && merged.when !== "event") {
    throw new EditError(
      "A sound with a message plays on its event: when event.",
    );
  }
  if (
    isRecord(merged.tts) &&
    rows.some((row) => isRecord(row) && row.type === GOAL_TRIGGER)
  ) {
    throw new EditError(
      `A sound with a message reacts to events only, not ${GOAL_TRIGGER}: the message needs the event's values.`,
    );
  }
  const voice = isRecord(sent.tts) ? sent.tts.voice : undefined;
  if (isRecord(voice) && isRecord(merged.tts)) {
    merged.tts.voice = { id: "", ...voice };
  }
  const { sound } = merged;
  if (isRecord(sound)) {
    const listed = library.sounds.find((s) => s.file === sound.file);
    if (!listed) {
      throw new EditError(
        "That sound isn't in the sound library: list sounds, or add it with add_to_library.",
      );
    }
    merged.sound = { start: 0, end: null, ...sound, name: listed.name };
  }
  return merged;
}

// "Group N", the first number no group's name uses, as the editor picks
function newGroupName(items: StudioItem[]) {
  const taken = new Set(
    items.filter((i) => i.kind === "group").map((g) => g.name.trim()),
  );
  let number = 1;
  while (taken.has(t("studio.editor.groupName", { number }))) number++;
  return t("studio.editor.groupName", { number });
}

function locate(items: StudioItem[], id: string) {
  for (const [index, item] of items.entries()) {
    if (item.id === id) return { item, index, group: null };
    if (item.kind !== "group") continue;
    const at = item.elements.findIndex((e) => e.id === id);
    if (at !== -1) return { item: item.elements[at], index: at, group: item };
  }
  throw new EditError(`No item ${id}.`);
}

// Puts item in front of its list, or right behind `behind` in its list
function place(
  items: StudioItem[],
  item: StudioItem,
  { group, behind }: Pick<EditOp, "group" | "behind">,
) {
  let holder: StudioItem | null = null;
  let index: number | undefined;
  if (behind !== undefined) {
    const at = locate(items, behind);
    if (group !== undefined && group !== (at.group?.id ?? null)) {
      throw new EditError(
        `${behind} is in ${at.group ? `group ${at.group.id}` : "no group"}, not the group given.`,
      );
    }
    holder = at.group;
    index = at.index;
  } else if (group !== undefined && group !== null) {
    holder = items.find((i) => i.kind === "group" && i.id === group) ?? null;
    if (!holder) throw new EditError(`No group ${group}.`);
  }
  if (holder?.kind !== "group") {
    items.splice(index ?? items.length, 0, item);
  } else if (item.kind === "group") {
    throw new EditError("A group can't go into a group.");
  } else {
    holder.elements.splice(index ?? holder.elements.length, 0, item);
  }
}

// Applies one op to items in place; returns the ids it added
function applyEdit(
  items: StudioItem[],
  op: EditOp,
  path: string,
  size: StudioOverlay["size"],
  platforms: readonly Platform[],
  library: Library,
): string[] {
  const extra = Object.entries(op)
    .filter(
      ([key, value]) =>
        key !== "op" &&
        value !== undefined &&
        !EDIT_FIELDS[op.op].includes(key),
    )
    .map(([key]) => key);
  if (extra.length > 0) {
    throw new EditError(`${op.op} doesn't take ${extra.join(", ")}.`);
  }

  if (op.op === "add") {
    const raw = op.item;
    if (!raw) throw new EditError("add needs item.");
    const unknown = unknownItemKeysOf(raw, `${path}.item.`);
    if (unknown.length > 0) {
      throw new EditError(`Unknown settings: ${unknown.join(", ")}.`);
    }
    const taken = idsOf(items);
    let added: StudioItem;
    if (raw.kind === "group") {
      const id = takeId(raw, taken);
      if (raw.elements !== undefined && !Array.isArray(raw.elements)) {
        throw new EditError("A group's elements must be a list.");
      }
      const given: unknown[] = Array.isArray(raw.elements) ? raw.elements : [];
      const elements = given.map((e) =>
        newElement(e, size, platforms, taken, library),
      );
      added = parseItem(
        StudioGroupSchema,
        deepMerge(newStudioGroup(newGroupName(items)), {
          ...raw,
          id,
          elements,
        }),
      );
    } else {
      added = newElement(raw, size, platforms, taken, library);
    }
    place(items, added, op);
    return added.kind === "group"
      ? [added.id, ...added.elements.map((e) => e.id)]
      : [added.id];
  }

  if (op.id === undefined) throw new EditError(`${op.op} needs id.`);
  const found = locate(items, op.id);
  const list = found.group ? found.group.elements : items;

  if (op.op === "change") {
    const { set } = op;
    if (!set) throw new EditError("change needs set.");
    const refused = ["kind", "id", "elements"].filter((k) =>
      Object.hasOwn(set, k),
    );
    if (refused.length > 0) {
      throw new EditError(`set can't change ${refused.join(", ")}.`);
    }
    const { item } = found;
    const unknown =
      item.kind === "group"
        ? unknownGroupKeys(set, `${path}.set.`)
        : unknownElementKeys({ ...set, kind: item.kind }, `${path}.set.`);
    if (unknown.length > 0) {
      throw new EditError(`Unknown settings: ${unknown.join(", ")}.`);
    }
    // Another file starts uncut, a picture uncropped, as a pick in the
    // editor does
    const sent = set.sound;
    const base =
      item.kind === "sound" &&
      isRecord(sent) &&
      "file" in sent &&
      sent.file !== item.sound?.file
        ? { ...item, sound: null }
        : item.kind === "media" && "file" in set && set.file !== item.file
          ? { ...item, crop: UNCROPPED, start: 0, end: null }
          : item;
    const merged = deepMerge(base, set);
    if (item.kind === "group") {
      items[found.index] = parseItem(StudioGroupSchema, merged);
    } else {
      const changed = parseItem(
        StudioElementSchema,
        withFile(merged, set, library),
      );
      // Another size zooms an embed, as in the editor, unless it says how
      list[found.index] =
        "viewport" in set ? changed : resized(item, changed, library.installed);
    }
    return [];
  }

  if (op.op === "remove") {
    list.splice(found.index, 1);
    return [];
  }
  if (op.group === undefined && op.behind === undefined) {
    throw new EditError("move needs group or behind.");
  }
  if (op.behind === op.id) {
    throw new EditError("An item can't go behind itself.");
  }
  // Behind one of its own elements, which go with it
  if (
    op.behind !== undefined &&
    locate(items, op.behind).group === found.item
  ) {
    throw new EditError("A group can't go into a group.");
  }
  list.splice(found.index, 1);
  place(items, found.item, op);
  return [];
}

// Every group and element, back to front: what the model needs to go on
const itemList = (items: StudioItem[]) =>
  items.flatMap((item): Record<string, string>[] =>
    item.kind === "group"
      ? [
          { id: item.id, kind: item.kind, name: item.name },
          ...item.elements.map((e) => ({
            id: e.id,
            kind: e.kind,
            label: e.label,
            group: item.id,
          })),
        ]
      : [{ id: item.id, kind: item.kind, label: item.label }],
  );

export const tools: ToolDef<any>[] = [
  defineTool({
    name: "edit_studio_overlay",
    title: "Edit a studio overlay's items",
    description:
      "Adds, changes, removes or moves single elements and groups of a studio overlay, without resending its items. Ops apply in order; if one fails, nothing is saved. With view, boxes (x, y, width, height, rotation, flips, hidden) are that canvas's and an added item is centered there; the other view lays it out by Tokio's rule. Returns the ids added and every item back to front.",
    input: EditInput,
    annotations: WRITE,
    run: async (handler, { id, view, ops }) => {
      // Before the read: an editor save landing in this wait would be saved over
      const platforms = (await activeProfile(handler))?.platforms ?? ["tiktok"];
      const found = findStudio(handler, id);
      if (!found) return fail(`No studio overlay ${id}.`);
      const missing = missingView(found, view);
      if (missing) return fail(`${missing} Nothing was saved.`);
      // The view edited, as a plain overlay on its canvas
      const settled = settleViews(found);
      const swapped = view !== undefined && view !== settled.size;
      const stored = inView(settled, view ?? settled.size);
      const items = structuredClone(stored.items);
      const library = libraryOf(handler);
      const added: string[] = [];
      for (const [i, op] of ops.entries()) {
        try {
          added.push(
            ...applyEdit(
              items,
              op,
              `ops.${i}`,
              stored.size,
              platforms,
              library,
            ),
          );
          // An added item's other box is laid out where it was added, so a
          // later op's box or hiding stays in this view
          items.splice(
            0,
            items.length,
            ...settleViews({ ...stored, items }).items,
          );
        } catch (e) {
          if (!(e instanceof EditError)) throw e;
          const what = op.id === undefined ? op.op : `${op.op} ${op.id}`;
          return fail(`ops.${i} (${what}): ${e.message} Nothing was saved.`);
        }
      }
      const edited = { ...stored, items };
      const parsed = StudioOverlaySchema.safeParse(
        settleViews(swapped ? otherView(edited) : edited),
      );
      if (!parsed.success) return invalid(parsed.error);
      const blank = blankPage(parsed.data, found);
      if (blank) return fail(`${blank} Nothing was saved.`);
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.SAVE_STUDIO_OVERLAY,
        { overlay: parsed.data },
      );
      return error ?? ok({ added, items: itemList(parsed.data.items) });
    },
  }),
  defineTool({
    name: "install_overlay",
    title: "Install an official overlay",
    description:
      "Installs an official overlay from the catalog (list official_overlays), or updates an installed one to the catalog's version, keeping the settings that still fit. A breaking update (state breaking) is refused unless confirmBreaking is true: ask the streamer first. Streaming apps keep the old page until refreshed.",
    input: InstallInput,
    annotations: { ...WRITE, openWorldHint: true },
    run: async (handler, { id, confirmBreaking }) => {
      const { overlayService } = handler;
      const catalog = await overlayService.getCatalog();
      if (!catalog.success) {
        return fail(
          "Tokio couldn't read the overlay catalog. It may be offline.",
        );
      }
      const entry = catalog.data!.find((e) => e.id === id);
      if (!entry) return fail(`The catalog has no overlay ${id}.`);
      const state = catalogState(entry, overlayService.getOverlays());
      const result = { id, version: entry.version, url: getOverlayURL(id) };
      if (state === "installed") return ok({ ...result, state });
      if (state === "breaking" && !confirmBreaking) {
        return fail(
          `Version ${entry.version} of ${entry.name} is a breaking update: its settings may not carry over. Nothing was installed. Ask the streamer, then call again with confirmBreaking: true.`,
        );
      }
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.INSTALL_OVERLAY,
        { id, version: entry.version },
        APP_EVENTS_RESPONSE.INSTALL_OVERLAY,
      );
      return (
        error ??
        ok({ ...result, state: state === "install" ? "installed" : "updated" })
      );
    },
  }),
  defineTool({
    name: "save_overlay_settings",
    title: "Change an overlay's settings",
    description:
      "Changes an installed overlay's settings by field id (get overlay_settings lists the fields). Fields left out keep their values. A value that doesn't fit its field (another type, not among the options, out of range) keeps the old one: `dropped` lists them.",
    input: SaveSettingsInput,
    annotations: { ...WRITE, idempotentHint: true },
    run: async (handler, { id, values }) => {
      const { overlayService } = handler;
      const res = await overlayService.getConfig(id);
      if (!res.success) {
        return fail(
          `No overlay ${id} is installed, or its settings can't be read.`,
        );
      }
      if (!res.data) return fail(`The overlay ${id} has no settings.`);
      const config = structuredClone(res.data);
      const ids = new Set(config.fields.map((f) => f.id));
      const unknown = Object.keys(values).filter((key) => !ids.has(key));
      if (unknown.length > 0) {
        return fail(
          `Unknown fields: ${unknown.join(", ")}. Nothing was saved. The fields are: ${[...ids].join(", ")}.`,
        );
      }
      for (const field of config.fields) {
        if (Object.hasOwn(values, field.id)) {
          Object.assign(field.attributes, { value: values[field.id] });
        }
      }
      // The save refuses what the schema does, with only a generic message
      const parsed = OverlayConfigSchema.safeParse(config);
      if (!parsed.success) return invalid(parsed.error);

      const { error } = await invokeOk(
        handler,
        APP_EVENTS.SAVE_OVERLAY_CONFIG,
        { id, config: parsed.data },
        APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG,
      );
      if (error) return error;
      const saved = await overlayService.getConfig(id);
      const fields = saved.data?.fields ?? [];
      const dropped = Object.keys(values).filter(
        (key) =>
          !isDeepStrictEqual(
            fields.find((f) => f.id === key)?.attributes.value,
            values[key],
          ),
      );
      return ok({
        saved: Object.keys(values).filter((key) => !dropped.includes(key)),
        dropped,
      });
    },
  }),
];
