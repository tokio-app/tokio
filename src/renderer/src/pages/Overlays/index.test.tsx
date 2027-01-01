import { CatalogOverlay } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  OverlayApp,
  TOKIO_EVENTS,
  TokioPayload,
} from "@/common/types";
import { PREVIEW_HOLD, PREVIEW_MUTE } from "@/common/util";
import {
  catalogEntry,
  failure,
  gift,
  overlayApp,
  overlayConfig,
  profileReply,
} from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderApp } from "@test/render";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const GIFT_JAR = overlayApp("gift-jar", { name: "Gift Jar" });
const TOP_LIKES = overlayApp("top-likes", { name: "Top Likes" });
const MY_GOAL = overlayApp("5f0c7a52", { name: "My Goal", external: true });
const GIFTS = [gift(1, "Rose"), gift(5655, "Lion")];

const PAYLOADS: TokioPayload[] = [
  { type: TOKIO_EVENTS.ENVELOPE, data: undefined },
  { type: TOKIO_EVENTS.SUPER_FAN_BOX, data: undefined },
];

const preview = (payload: TokioPayload) => ({
  action: "TOKIO_PREVIEW",
  payload,
});

const overlays = (...data: OverlayApp[]) =>
  send(APP_EVENTS_RESPONSE.GET_OVERLAYS, { success: true, data });

const catalog = (...data: CatalogOverlay[]) =>
  send(APP_EVENTS_RESPONSE.GET_OVERLAY_CATALOG, { success: true, data });

// Gift Jar's settings, which customize() asks for
const loadConfig = () =>
  send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
    success: true,
    id: "gift-jar",
    data: overlayConfig(),
  });
const page = () => within(screen.getByRole("main"));
const dialog = () => within(screen.getByRole("dialog"));
const search = () => screen.getByPlaceholderText("Search overlays...");

// An overlay's card in the gallery, around its preview. The settings have the
// overlay's name as title too.
function cardOf(name: string) {
  let el = page()
    .getAllByRole("heading", { name, level: 3 })
    .find((heading) => !heading.closest("[role=dialog]"))!;
  while (!el.querySelector("iframe")) el = el.parentElement!;
  return el;
}

const card = (name: string) => within(cardOf(name));

// Records what the preview in a card or in the settings is posted
function spyPreview(container: HTMLElement) {
  const frame = container.querySelector("iframe");
  return vi.spyOn(frame!.contentWindow!, "postMessage");
}

// The gallery with Gift Jar's settings open
async function customize() {
  const app = await renderApp("/overlays");
  await overlays(GIFT_JAR, TOP_LIKES);
  await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: GIFTS });
  await app.user.click(
    card("Gift Jar").getByRole("button", { name: "Customize" }),
  );
  return app;
}

describe("Overlays", () => {
  it("says where an overlay works when the profile's platforms aren't among them", async () => {
    await renderApp("/overlays");
    await overlays(
      overlayApp("chat", { name: "Chat", platforms: ["youtube"] }),
      overlayApp("jar", { name: "Jar", platforms: ["tiktok", "youtube"] }),
    );

    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
    expect(card("Chat").getByText("Works on YouTube")).toBeInTheDocument();
    expect(card("Jar").queryByText(/Works on/)).not.toBeInTheDocument();

    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.platforms = ["youtube"];
      }),
    );
    expect(card("Chat").queryByText(/Works on/)).not.toBeInTheDocument();
  });

  it("asks main for the overlays, the gifts and the official catalog", async () => {
    await renderApp("/overlays");

    expect(sent(APP_EVENTS.GET_OVERLAYS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_GIFTS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_OVERLAY_CATALOG)).toHaveLength(1);
  });

  it("shows a card for each overlay", async () => {
    await renderApp("/overlays");

    await overlays(GIFT_JAR, overlayApp("clock", { name: "Clock" }));

    const names = page()
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(names).toEqual(["Gift Jar", "Clock"]);
    expect(screen.getByTitle("Viewer for gift-jar")).toHaveAttribute(
      "name",
      "TOKIO_APP-gift-jar",
    );
  });

  it("says how to get overlays when there are none", async () => {
    await renderApp("/overlays");

    await overlays();

    expect(
      page().getByText(
        "No overlays yet. Install an official one, or import your own.",
      ),
    ).toBeInTheDocument();
  });

  it("offers the search only once there are overlays", async () => {
    await renderApp("/overlays");
    await overlays();
    expect(page().queryByRole("button", { name: "Search" })).toBeNull();

    await overlays(GIFT_JAR);

    expect(page().getByRole("button", { name: "Search" })).toBeInTheDocument();
  });

  it("searches the overlays by name", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);

    await user.click(page().getByRole("button", { name: "Search" }));
    expect(
      page().getByRole("button", { name: "Close search" }),
    ).toBeInTheDocument();
    await user.type(search(), "JAR");

    expect(page().getByRole("heading", { name: "Gift Jar" })).toBeVisible();
    expect(page().queryByRole("heading", { name: "Top Likes" })).toBeNull();

    await user.type(search(), "s");

    expect(page().getByText("No overlays found.")).toBeInTheDocument();
    expect(page().queryByRole("heading", { level: 3 })).toBeNull();
  });

  it("ignores spaces around the search", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);

    await user.click(page().getByRole("button", { name: "Search" }));
    await user.type(search(), "  jar  ");

    expect(page().getByRole("heading", { name: "Gift Jar" })).toBeVisible();
    expect(page().queryByRole("heading", { name: "Top Likes" })).toBeNull();
  });

  it("puts the focus in the search when it opens", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR);

    await user.click(page().getByRole("button", { name: "Search" }));

    expect(search()).toHaveFocus();
  });

  it("clears the search when it's closed", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);
    await user.click(page().getByRole("button", { name: "Search" }));
    await user.type(search(), "likes");

    await user.click(page().getByRole("button", { name: "Close search" }));

    expect(search()).toHaveValue("");
    expect(page().getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(page().getByRole("button", { name: "Search" })).toBeInTheDocument();
  });

  // Only CSS hides it, typing there would filter the gallery unseen
  it("keeps the closed search out of the keyboard's reach", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);
    const button = page().getByRole("button", { name: "Search" });

    const reached: Element[] = [];
    while (document.activeElement !== button && reached.length < 50) {
      await user.tab();
      reached.push(document.activeElement!);
    }

    expect(reached).toContain(button);
    expect(reached).not.toContain(search());
  });

  it("tests an overlay from its card", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);

    await user.click(card("Top Likes").getByRole("button", { name: "Test" }));

    expect(sent(APP_EVENTS.TEST_OVERLAY)).toEqual([{ id: "top-likes" }]);
  });

  it("only offers Customize for overlays with settings", async () => {
    await renderApp("/overlays");

    await overlays(GIFT_JAR, overlayApp("clock", { config: false }));

    expect(
      card("Gift Jar").getByRole("button", { name: "Customize" }),
    ).toBeInTheDocument();
    expect(
      card("clock").queryByRole("button", { name: "Customize" }),
    ).toBeNull();
  });

  it("opens an overlay's settings once main sends them", async () => {
    await customize();

    expect(sent(APP_EVENTS.GET_OVERLAY_CONFIG)).toEqual([{ id: "gift-jar" }]);
    expect(
      dialog().getByRole("heading", { name: "Gift Jar" }),
    ).toBeInTheDocument();
    expect(dialog().queryByText("General")).toBeNull();

    await loadConfig();

    expect(dialog().getByText("General")).toBeInTheDocument();
    expect(dialog().getByPlaceholderText("Type a title")).toHaveValue("Goal");
    expect(dialog().getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows a picked gift TikTok's list lost, and offers none of the others", async () => {
    const { user } = await customize();
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(1, "Rose")] });
    await send(APP_EVENTS_RESPONSE.CUSTOM_GIFTS, {
      data: [gift(5655, "Lion"), gift(77, "Tamal")],
    });
    const settingsPreview = spyPreview(screen.getByRole("dialog"));
    fireEvent.load(dialog().getByTitle("Viewer for gift-jar"));
    const data = overlayConfig();
    data.fields.push({
      id: "gift",
      name: "Gift",
      section: "general",
      type: "gifts",
      attributes: { multiple: false, value: 5655, default: 1 },
    });

    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
      success: true,
      id: "gift-jar",
      data,
    });

    expect(settingsPreview).toHaveBeenLastCalledWith(
      preview({
        type: "tokio:config",
        data: expect.objectContaining({ gift: gift(5655, "Lion") }),
      }),
      "*",
    );
    await user.click(dialog().getByRole("button", { name: /Lion/ }));
    expect(screen.getAllByText("Rose")).not.toHaveLength(0);
    expect(screen.queryByText("Tamal")).toBeNull();
  });

  it("ignores settings meant for another overlay", async () => {
    await customize();

    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
      success: true,
      id: "top-likes",
      data: overlayConfig(),
    });
    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
      ...failure(),
      id: "top-likes",
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(dialog().queryByText("General")).toBeNull();
  });

  it("closes the settings when they can't be loaded", async () => {
    await customize();

    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
      ...failure(),
      id: "gift-jar",
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the settings on Cancel without saving, once the changes are discarded", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");

    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(sent(APP_EVENTS.SAVE_OVERLAY_CONFIG)).toEqual([]);
  });

  it("saves the settings, then updates the previews", async () => {
    const { user } = await customize();
    await loadConfig();
    const title = dialog().getByPlaceholderText("Type a title");
    await user.clear(title);
    await user.type(title, "Raise");
    const save = dialog().getByRole("button", { name: "Save" });

    await user.click(save);

    const { sections, fields } = overlayConfig();
    const [titleField, ...rest] = fields;
    expect(sent(APP_EVENTS.SAVE_OVERLAY_CONFIG)).toEqual([
      {
        config: {
          sections,
          fields: [
            {
              ...titleField,
              attributes: { ...titleField.attributes, value: "Raise" },
            },
            ...rest,
          ],
        },
        id: "gift-jar",
      },
    ]);
    expect(save).toHaveAttribute("aria-busy", "true");

    const cardPreview = spyPreview(cardOf("Gift Jar"));
    const data = { title: "Raise", size: 50, show: true };
    await send(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG, {
      success: true,
      id: "gift-jar",
      data,
    });

    const payload: TokioPayload = { type: "tokio:config", data };
    expect(cardPreview).toHaveBeenCalledWith(preview(payload), "*");
    // Main sends them to the live overlays.
    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("previews the unsaved settings in the settings alone", async () => {
    const { user } = await customize();
    const cardPreview = spyPreview(cardOf("Gift Jar"));
    const settingsPreview = spyPreview(screen.getByRole("dialog"));
    fireEvent.load(dialog().getByTitle("Viewer for gift-jar"));

    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");

    const config = (title: string): TokioPayload => ({
      type: "tokio:config",
      data: { title, size: 50, show: true },
    });
    expect(settingsPreview).toHaveBeenCalledWith(preview(config("Goal")), "*");
    expect(settingsPreview).toHaveBeenLastCalledWith(
      preview(config("Goal!")),
      "*",
    );
    // The card's only stands still, silent, while the settings' plays
    expect(cardPreview.mock.calls).toEqual([
      [PREVIEW_MUTE, "*"],
      [PREVIEW_HOLD, "*"],
    ]);
    expect(settingsPreview).not.toHaveBeenCalledWith(PREVIEW_HOLD, "*");
    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
  });

  it("keeps the settings open when they can't be saved", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");
    await user.click(dialog().getByRole("button", { name: "Save" }));

    await send(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG, {
      ...failure(),
      id: "gift-jar",
    });

    expect(dialog().getByRole("button", { name: "Save" })).not.toHaveAttribute(
      "aria-busy",
    );
    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
  });

  it("updates the overlay an earlier save was for, and leaves the open settings alone", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await user.click(
      card("Top Likes").getByRole("button", { name: "Customize" }),
    );
    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CONFIG, {
      success: true,
      id: "top-likes",
      data: overlayConfig(),
    });

    const cardPreview = spyPreview(cardOf("Gift Jar"));
    const data = { title: "Goal!", size: 50, show: true };
    await send(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG, {
      success: true,
      id: "gift-jar",
      data,
    });

    expect(
      dialog().getByRole("heading", { name: "Top Likes" }),
    ).toBeInTheDocument();
    expect(dialog().getByRole("button", { name: "Save" })).not.toHaveAttribute(
      "aria-busy",
    );
    expect(cardPreview).toHaveBeenCalledWith(
      preview({ type: "tokio:config", data }),
      "*",
    );
  });

  it("keeps the settings open when another save of their overlay comes, from MCP", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");

    await send(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG, {
      success: true,
      id: "gift-jar",
      data: { title: "Goal", size: 50, show: true },
    });

    expect(dialog().getByPlaceholderText("Type a title")).toHaveValue("Goal!");
  });

  it("stops saving when the settings close", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.type(dialog().getByPlaceholderText("Type a title"), "!");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await user.click(dialog().getByRole("button", { name: "Cancel" }));

    await user.click(
      card("Gift Jar").getByRole("button", { name: "Customize" }),
    );
    await loadConfig();

    expect(dialog().getByRole("button", { name: "Save" })).not.toHaveAttribute(
      "aria-busy",
    );
  });

  it("plays test events on the live overlay and its card", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);
    await user.click(card("Gift Jar").getByRole("button", { name: "Test" }));
    const cardPreview = spyPreview(cardOf("Gift Jar"));
    const otherPreview = spyPreview(cardOf("Top Likes"));

    await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, {
      id: "gift-jar",
      payloads: PAYLOADS,
    });

    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([
      { id: "gift-jar", payload: PAYLOADS[0] },
      { id: "gift-jar", payload: PAYLOADS[1] },
    ]);
    expect(cardPreview.mock.calls).toEqual([
      [preview(PAYLOADS[0]), "*"],
      [preview(PAYLOADS[1]), "*"],
    ]);
    expect(otherPreview).not.toHaveBeenCalled();
  });

  it("tests from the settings only in the previews, never on stream", async () => {
    const { user } = await customize();
    await loadConfig();

    await user.click(dialog().getByRole("button", { name: "Test" }));
    expect(sent(APP_EVENTS.TEST_OVERLAY)).toEqual([{ id: "gift-jar" }]);

    const cardPreview = spyPreview(cardOf("Gift Jar"));
    const settingsPreview = spyPreview(screen.getByRole("dialog"));
    await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, {
      id: "gift-jar",
      payloads: PAYLOADS,
    });

    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
    for (const spy of [cardPreview, settingsPreview]) {
      expect(spy).toHaveBeenCalledWith(preview(PAYLOADS[0]), "*");
      expect(spy).toHaveBeenCalledWith(preview(PAYLOADS[1]), "*");
    }
  });

  it("keeps a test from the settings off the stream when they close before its reply", async () => {
    const { user } = await customize();
    await loadConfig();
    await user.click(dialog().getByRole("button", { name: "Test" }));
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    const cardPreview = spyPreview(cardOf("Gift Jar"));

    await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, {
      id: "gift-jar",
      payloads: PAYLOADS,
    });

    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
    expect(cardPreview).toHaveBeenCalledWith(preview(PAYLOADS[0]), "*");
  });

  it("plays only the tests the page asked for on stream", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR);

    await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, {
      id: "gift-jar",
      payloads: PAYLOADS,
    });

    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([]);
  });

  it("warns when an overlay has no preview to post to", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR);
    await user.click(card("Gift Jar").getByRole("button", { name: "Test" }));
    // Removed before the reply
    await overlays();

    await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, {
      id: "gift-jar",
      payloads: [PAYLOADS[0]],
    });

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("gift-jar"));
    // The live overlay still gets it
    expect(sent(APP_EVENTS.SEND_OVERLAY_DATA)).toEqual([
      { id: "gift-jar", payload: PAYLOADS[0] },
    ]);
  });

  it("marks Official overlays while an installed one has an update", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);

    await catalog(
      catalogEntry("gift-jar", { version: "1.1.0" }),
      catalogEntry("top-likes"),
    );

    const button = page().getByRole("button", {
      name: "Official overlays, 1 update available",
    });
    expect(button).toHaveAttribute("title", "1 update available");
  });

  it("counts every update on Official overlays", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR, TOP_LIKES);

    await catalog(
      catalogEntry("gift-jar", { version: "1.1.0" }),
      catalogEntry("top-likes", { version: "2.0.0" }),
    );

    expect(
      page().getByRole("button", {
        name: "Official overlays, 2 updates available",
      }),
    ).toBeInTheDocument();
  });

  it("doesn't mark Official overlays for up to date or imported overlays", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR, overlayApp("clock", { external: true }));

    await catalog(
      catalogEntry("gift-jar"),
      catalogEntry("clock", { version: "2.0.0" }),
      catalogEntry("top-likes", { version: "3.0.0" }),
    );

    const button = page().getByRole("button", { name: "Official overlays" });
    expect(button).not.toHaveAttribute("title");
    expect(button).not.toHaveAttribute("aria-label");
  });

  it("doesn't mark Official overlays without the catalog", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR);

    await send(APP_EVENTS_RESPONSE.GET_OVERLAY_CATALOG, failure("Offline."));

    expect(
      page().getByRole("button", { name: "Official overlays" }),
    ).not.toHaveAttribute("title");
  });

  it("opens Official overlays", async () => {
    const { user, router } = await renderApp("/overlays");

    await user.click(page().getByRole("button", { name: "Official overlays" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/overlays/official"),
    );
    expect(
      page().getByRole("heading", { name: "Official overlays" }),
    ).toBeInTheDocument();
  });

  it("imports an overlay with the + button", async () => {
    const { user } = await renderApp("/overlays");

    await user.click(page().getByRole("button", { name: "Import overlay" }));

    expect(sent(APP_EVENTS.IMPORT_OVERLAY)).toHaveLength(1);
  });

  it.each([
    ["an official", GIFT_JAR],
    ["an imported", MY_GOAL],
  ])(
    "asks before removing %s overlay, and Cancel keeps it",
    async (_, overlay) => {
      const { user } = await renderApp("/overlays");
      await overlays(GIFT_JAR, MY_GOAL);

      await user.click(
        card(overlay.name).getByRole("button", { name: "Remove" }),
      );
      expect(dialog().getByText("Remove overlay?")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toHaveTextContent(
        `${overlay.name} and its settings will be deleted.`,
      );

      await user.click(dialog().getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(sent(APP_EVENTS.REMOVE_OVERLAY)).toEqual([]);
    },
  );

  it.each([
    ["an official", GIFT_JAR],
    ["an imported", MY_GOAL],
  ])("removes %s overlay once confirmed", async (_, overlay) => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, MY_GOAL);

    await user.click(
      card(overlay.name).getByRole("button", { name: "Remove" }),
    );
    await user.click(dialog().getByRole("button", { name: "Remove" }));

    expect(sent(APP_EVENTS.REMOVE_OVERLAY)).toEqual([{ id: overlay.id }]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("puts the focus on the next card once the removed one leaves", async () => {
    const { user } = await renderApp("/overlays");
    await overlays(GIFT_JAR, MY_GOAL);

    await user.click(card("Gift Jar").getByRole("button", { name: "Remove" }));
    await user.click(dialog().getByRole("button", { name: "Remove" }));
    await overlays(MY_GOAL);
    expect(card("My Goal").getByRole("button", { name: "Test" })).toHaveFocus();

    await user.click(card("My Goal").getByRole("button", { name: "Remove" }));
    await user.click(dialog().getByRole("button", { name: "Remove" }));
    await overlays();
    expect(
      page().getByRole("button", { name: "Import overlay" }),
    ).toHaveFocus();
  });

  // Failed imports and removals send the current list
  it("shows the list a failed reply brings", async () => {
    await renderApp("/overlays");
    await overlays(GIFT_JAR, MY_GOAL);

    await send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
      ...failure(),
      data: [MY_GOAL],
    });

    expect(card("My Goal").getByRole("button", { name: "Test" })).toBeVisible();
    expect(page().queryByRole("heading", { name: "Gift Jar" })).toBeNull();
  });
});
