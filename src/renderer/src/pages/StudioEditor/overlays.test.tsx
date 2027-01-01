// Overlay Studio's editor: the overlays an element shows, picked with their
// pictures, and web pages added on their own
import { GamesOverlaySchema } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, TokioPayload } from "@/common/types";
import {
  createAction,
  createAlert,
  PREVIEW_HOLD,
  PREVIEW_MUTE,
  PREVIEW_PLAY,
  PREVIEW_UNMUTE,
} from "@/common/util";
import { overlayApp, profileReply, studioOverlay } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { inList } from "@test/queries";
import {
  addItems,
  addMenu,
  canvas,
  drawn,
  elementOf,
  field,
  group,
  holding,
  ID,
  lastSave,
  open,
  page,
  picker,
  pickerTab,
  row,
  sized,
  studio,
  text,
  tile,
  undo,
} from "@test/studio";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

type User = Awaited<ReturnType<typeof open>>["user"];
const addFromMenu = async (user: User, name: string) => {
  await user.click(addMenu());
  await user.click(addItems().getByRole("button", { name }));
};
const texts = (elements: HTMLElement[]) =>
  elements.map((element) => element.textContent);
// The overlays on a tab, once it's opened
const onTab = async (user: User, name: string) => {
  await user.click(pickerTab(name));
  const panel = within(picker().getByRole("tabpanel", { name }));
  return texts(panel.getAllByRole("button"));
};

const installed = () =>
  send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
    success: true,
    data: [
      overlayApp("gift-jar", { name: "Gift Jar" }),
      overlayApp("top-likes", { name: "Top Likes" }),
    ],
  });

describe("an embedded overlay's Test", () => {
  const testAll = () =>
    page().getByRole("button", {
      name: "Test the elements and groups that react to events",
    });
  const testOne = () => page().getByRole("button", { name: "Test" });

  it("plays an installed overlay's events on its preview, whatever its When", async () => {
    const jar = elementOf("overlay", {
      source: { type: "installed", id: "gift-jar" },
    });
    const hidden = elementOf("overlay", {
      source: { type: "installed", id: "top-likes" },
      hidden: true,
    });
    const removed = elementOf("overlay", {
      source: { type: "installed", id: "gone" },
    });
    const { user } = await open(holding(jar, hidden, removed));
    await installed();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const frame = within(drawn(jar.id)).getByTitle<HTMLIFrameElement>(
      "Viewer for gift-jar",
    );
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    const payload: TokioPayload = { type: "tokio:config", data: { a: 1 } };

    await user.click(testAll());
    await user.click(row(/^Gift Jar/));
    await user.click(testOne());
    // Main sends the stream the second alone, and answers both
    expect(sent(APP_EVENTS.TEST_STUDIO_OVERLAY)).toEqual([
      { id: ID, spoken: [] },
      { id: ID, item: jar.id, spoken: [] },
    ]);
    for (const id of ["gift-jar", "top-likes"]) {
      await send(APP_EVENTS_RESPONSE.TEST_OVERLAY, { id, payloads: [payload] });
    }
    expect(posted).toHaveBeenCalledExactlyOnceWith(
      { action: "TOKIO_PREVIEW", payload },
      "*",
    );
    // One hidden here has no preview to look for
    expect(warn).not.toHaveBeenCalled();
    for (const name of [/^Top Likes/, /^This overlay was removed/]) {
      await user.click(row(name));
      expect(testOne()).toBeDisabled();
    }
  });

  it("lights a game's overlay's next action, on stream only for its own Test", async () => {
    const all = elementOf("overlay", {
      source: { type: "games", game: "peak", column: null },
    });
    const second = elementOf("overlay", {
      source: { type: "games", game: "peak", column: 2 },
    });
    const { user } = await open(holding(group("Peak", [all]), second));
    // With no action on it, there's nothing to light
    expect(testAll()).toBeDisabled();
    const action = (id: string, column: number) => ({
      ...createAction("peak"),
      id,
      overlay: {
        ...{ show: true, image: null, picture: null, event: "" },
        ...{ name: id, column },
      },
    });
    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.games.looks.peak = GamesOverlaySchema.parse({ columns: 2 });
        p.games.actions = [action("Bees", 1), action("Storm", 2)];
      }),
    );
    const lit = (id: string) =>
      texts([...drawn(id).querySelectorAll<HTMLElement>(".games-lit")]);

    await user.click(testAll());
    expect(lit(all.id)).toEqual([expect.stringContaining("Bees")]);
    // Only its own column's
    expect(lit(second.id)).toEqual([expect.stringContaining("Storm")]);
    expect(sent(APP_EVENTS.TEST_GAMES_OVERLAY)).toEqual([]);

    await user.click(row(/^PEAK overlay/));
    await user.click(testOne());
    expect(lit(all.id)).toContainEqual(expect.stringContaining("Storm"));
    await user.click(row(/^Peak/));
    await user.click(testOne());
    // Its group's too, and after the last one the first again
    expect(sent(APP_EVENTS.TEST_GAMES_OVERLAY)).toEqual([
      { id: "Storm" },
      { id: "Bees" },
    ]);
  });
});

describe("the overlay picker", () => {
  const profile = (
    recipe?: Parameters<typeof profileReply>[0],
    file?: string,
  ) =>
    send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.alerts.items = [
          { ...createAlert(0), id: "quiet", name: "Quiet" },
          {
            ...createAlert(1),
            id: "party",
            name: "Party",
            media: {
              name: "Party",
              file: "party.png",
              duration: 5,
              volume: 100,
              start: 0,
              end: null,
            },
          },
        ];
        recipe?.(p);
      }, file),
    );

  it("has a tab for each page that sets overlays up, and adds nothing until one is picked", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await profile();

    await addFromMenu(user, "Overlay");
    expect(pickerTab("Overlays")).toHaveAttribute("aria-selected", "true");
    expect(await onTab(user, "Overlays")).toEqual(["Gift Jar", "Top Likes"]);
    // Every game of the Games page, so none of Tokio's Roblox games
    expect(await onTab(user, "Games")).toEqual([
      "Minecraft",
      "Playrooms",
      "Ball Picker",
      "PEAK",
      "One Million Coins",
      "Shred a Billion",
      "Quadrillion Carrots",
      "Drink the Ocean",
      "How to Fish",
    ]);
    expect(await onTab(user, "Tools")).toEqual([
      "Countdown",
      "Polls and giveaways",
    ]);
    // Only an alert with an image or video has something to show
    expect(await onTab(user, "Alerts")).toEqual(["Party"]);
    await user.click(picker().getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastSave()).toBeUndefined();

    await addFromMenu(user, "Overlay");
    await user.click(pickerTab("Games"));
    await user.click(tile("PEAK"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(lastSave()?.items).toHaveLength(1));
    expect(lastSave()!.items[0]).toMatchObject({
      kind: "overlay",
      source: { type: "games", game: "peak", column: null },
    });
    expect(row(/^PEAK overlay/)).toHaveAttribute("aria-pressed", "true");

    // Added with its overlay, in one step
    await studio(lastSave()!);
    await user.click(undo());
    await waitFor(() => expect(lastSave()?.items).toHaveLength(0));
  });

  it("adds an official overlay as big as it draws, and fits one picked for a smaller box", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await addFromMenu(user, "Overlay");
    await user.click(tile("Top Likes"));
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        source: { type: "installed", id: "top-likes" },
        ...{ x: 300, y: 755, width: 480, height: 410 },
        viewport: null,
      }),
    );

    const small = elementOf("overlay", {
      source: { type: "installed", id: "gift-jar" },
      width: 240,
      height: 240,
    });
    await studio(holding(small));
    await user.click(row(/^Gift Jar/));
    await user.click(field("Overlay").getByRole("button"));
    await user.click(tile("Top Likes"));
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        ...{ id: small.id, width: 240, height: 240 },
        viewport: { width: 480, height: 410 },
      }),
    );
    expect(page().getByRole("spinbutton", { name: "Zoom (%)" })).toHaveValue(
      50,
    );
  });

  it("goes by the size an overlay's info.yaml gives", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
      success: true,
      data: [
        overlayApp("cat", { name: "Cat", size: "fill" }),
        overlayApp("bar", {
          name: "Bar",
          size: { width: 500, height: 100 },
        }),
      ],
    });
    const zoom = () => page().queryByRole("spinbutton", { name: "Zoom (%)" });

    await addFromMenu(user, "Overlay");
    await user.click(tile("Bar"));
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ width: 500, height: 100 }),
    );
    expect(zoom()).toHaveValue(100);

    await user.click(field("Overlay").getByRole("button"));
    await user.click(tile("Cat"));
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        source: { type: "installed", id: "cat" },
      }),
    );
    expect(zoom()).toBeNull();
  });

  it("shows each profile its own alert in an alert's box, which keeps its crop", async () => {
    const party = { type: "alert", id: "party", profiles: {} } as const;
    const crop = { left: 0.25, top: 0, right: 0, bottom: 0 };
    const embed = elementOf("overlay", { source: party, crop });
    const { user } = await open(holding(embed));
    await profile();
    expect(drawn(embed.id)).toHaveTextContent(
      /^Alert: PartyShows its image or video when it plays\.$/,
    );

    // The same alert, renamed: its id says it isn't Party
    const chill = () =>
      profile((p) => {
        p.alerts.items[1] = { ...p.alerts.items[1], id: "calm", name: "Calm" };
      }, "chill.json");
    await chill();
    expect(drawn(embed.id)).toHaveTextContent(
      /^No alert in this profilePick one in this element's settings\.$/,
    );
    await user.click(row(/^No alert in this profile/));
    const button = () => field("Overlay").getByRole("button");
    expect(button()).toHaveTextContent("No alert in this profile");
    await user.click(button());
    expect(pickerTab("Alerts")).toHaveAttribute("aria-selected", "true");
    expect(tile("Calm")).not.toHaveAttribute("aria-current");
    await user.click(tile("Calm"));

    expect(button()).toHaveTextContent("Alert: Calm");
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        source: { ...party, profiles: { "chill.json": "calm" } },
        crop,
      }),
    );
    await user.click(button());
    expect(tile("Calm")).toHaveAttribute("aria-current", "true");
    await user.click(picker().getByRole("button", { name: "Cancel" }));

    await profile();
    expect(button()).toHaveTextContent("Alert: Party");
    await user.click(undo());
    await chill();
    expect(button()).toHaveTextContent("No alert in this profile");
  });

  it("plays an overlay's preview only while its tile is pointed at", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await addFromMenu(user, "Overlay");
    const frame = picker().getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.load(frame);
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_HOLD, "*");

    await user.hover(tile("Gift Jar"));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_PLAY, "*");
    await user.hover(tile("Top Likes"));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_HOLD, "*");

    // Silent all along, whatever it plays
    expect(frame.getAttribute("src")).toMatch(/\?muted$/);
    expect(posted).not.toHaveBeenCalledWith(PREVIEW_UNMUTE, "*");
  });

  it("says why a tab has nothing to pick", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await profile((p) => {
      p.alerts.items = p.alerts.items.slice(0, 1);
    });
    await addFromMenu(user, "Overlay");

    const panel = () => picker().getByRole("tabpanel");
    expect(panel()).toHaveTextContent(/^No overlays yet\./);
    await user.click(pickerTab("Alerts"));
    expect(panel()).toHaveTextContent("No alerts with an image or video yet.");
  });

  it("finds an overlay by its name on any tab, until one is opened", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await profile();
    await addFromMenu(user, "Overlay");

    await user.click(picker().getByRole("button", { name: "Search" }));
    const search = picker().getByPlaceholderText("Search overlays...");
    await user.type(search, "p");
    const found = (list: string) =>
      texts(
        within(picker().getByRole("list", { name: list })).getAllByRole(
          "button",
        ),
      );
    expect(picker().getAllByRole("list")).toHaveLength(4);
    expect(found("Overlays")).toEqual(["Top Likes"]);
    expect(found("Games")).toEqual(["Playrooms", "Ball Picker", "PEAK"]);
    expect(found("Tools")).toEqual(["Polls and giveaways"]);
    expect(found("Alerts")).toEqual(["Party"]);
    expect(picker().queryByRole("tab", { selected: true })).toBeNull();

    await user.type(search, "zz");
    expect(picker().queryAllByRole("list")).toHaveLength(0);
    expect(picker().getByText("No overlays found.")).toBeVisible();

    await user.click(pickerTab("Tools"));
    expect(search).toHaveValue("");
    expect(tile("Countdown")).toBeVisible();
    expect(picker().getAllByRole("list")).toHaveLength(1);
  });

  it("swaps an element's overlay, uncropped in the same box, and marks the one it shows", async () => {
    const embed = elementOf("overlay", {
      source: { type: "installed", id: "gift-jar" },
      crop: { left: 0.25, top: 0, right: 0, bottom: 0 },
      width: 400,
    });
    const { user } = await open(holding(embed));
    await installed();
    await user.click(row(/^Gift Jar/));
    const button = () => field("Overlay").getByRole("button");

    // The one it shows changes nothing
    await user.click(button());
    expect(tile("Gift Jar")).toHaveAttribute("aria-current", "true");
    await user.click(tile("Gift Jar"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastSave()).toBeUndefined();

    await user.click(button());
    await user.click(pickerTab("Tools"));
    await user.click(tile("Countdown"));
    await waitFor(() =>
      expect(lastSave()?.items).toEqual([
        expect.objectContaining({
          id: embed.id,
          source: { type: "timer" },
          crop: { left: 0, top: 0, right: 0, bottom: 0 },
          width: 400,
        }),
      ]),
    );
    expect(button()).toHaveTextContent("Countdown");

    // Opened again, on the tab of the one it shows now
    await user.click(button());
    expect(pickerTab("Tools")).toHaveAttribute("aria-selected", "true");
    expect(tile("Countdown")).toHaveAttribute("aria-current", "true");
  });

  it("offers a game's columns only when its own overlay has several, or it kept one", async () => {
    const peak = elementOf("overlay", {
      source: { type: "games", game: "peak", column: null },
    });
    const { user } = await open(holding(peak));
    // Minecraft's columns aren't PEAK's
    await profile((p) => {
      p.games.overlay.columns = 3;
    });
    await user.click(row(/^PEAK overlay/));
    expect(page().queryByRole("group", { name: "Column" })).toBeNull();

    await profile((p) => {
      p.games.looks.peak = { ...p.games.overlay, columns: 2 };
    });
    const columns = () => page().getByRole("group", { name: "Column" });
    await user.click(within(columns()).getByText("All columns"));
    expect(inList(columns(), "Column 3")).toBeNull();
    await user.click(inList(columns(), "Column 2")!);
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        source: { type: "games", game: "peak", column: 2 },
      }),
    );
    // The picker marks its game, whatever column it shows
    await user.click(field("Overlay").getByRole("button"));
    expect(tile("PEAK")).toHaveAttribute("aria-current", "true");
    await user.keyboard("{Escape}");

    // Side by side they're rows, and one the overlay lost stays
    await profile((p) => {
      p.games.looks.peak = {
        ...p.games.overlay,
        layout: "horizontal",
        columns: 1,
      };
    });
    expect(field("Row").getByText("Row 2")).toBeVisible();
    expect(row(/^Row 2 of PEAK/)).toBeVisible();
  });
});

describe("a web page", () => {
  it("is added from the + menu, its URL typed at once", async () => {
    const { user } = await open(holding(text({ text: "Hello" })));

    await addFromMenu(user, "Web page");

    expect(screen.queryByRole("dialog")).toBeNull();
    const url = () => field("Page URL").getByRole("textbox");
    expect(url()).toHaveFocus();
    expect(page().getByRole("heading", { name: "Web page" })).toBeVisible();
    // It isn't an overlay to pick another for
    expect(page().queryByRole("group", { name: "Overlay" })).toBeNull();
    // What it shows, then when
    expect(
      url().compareDocumentPosition(
        page().getByRole("group", { name: "When" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.keyboard("https://example.com/chat{Enter}");
    await waitFor(() =>
      expect(lastSave()?.items[1]).toMatchObject({
        kind: "overlay",
        source: { type: "url", url: "https://example.com/chat" },
      }),
    );
    expect(row(/^Web page: example\.com/)).toHaveTextContent(
      "Web page, always on screen",
    );
  });

  it("leaves the focus on its row when it's selected again", async () => {
    const { user } = await open(holding(text({ text: "Hello" })));
    await addFromMenu(user, "Web page");

    await user.click(row(/^Hello/));
    // The web page is in front of it: the row above
    await user.keyboard("{ArrowUp}");

    expect(row(/^Web page/)).toHaveAttribute("aria-pressed", "true");
    expect(field("Page URL").getByRole("textbox")).toBeVisible();
    expect(row(/^Web page/)).toHaveFocus();
  });
});

describe("an overlay on the canvas", () => {
  // Locked, with a text over its corner and another overlay over its side
  const jar = elementOf("overlay", {
    source: { type: "installed", id: "gift-jar" },
    x: 0,
    y: 0,
    width: 400,
    height: 400,
    locked: true,
  });
  const likes = elementOf("overlay", {
    source: { type: "installed", id: "top-likes" },
    x: 300,
    y: 0,
    width: 400,
    height: 400,
  });
  const title = text({ x: 0, y: 0, width: 200, height: 200 });
  // The last thing its frame was told, once it has loaded
  const told = (id: string) => {
    const frame = within(drawn(id)).getByTitle<HTMLIFrameElement>(/^Viewer/);
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.load(frame);
    return () => posted.mock.lastCall?.[0] as unknown;
  };

  it("plays only while the pointer is on it, the front-most of two", async () => {
    await open(holding(jar, likes, title));
    await installed();
    sized();
    const jarTold = told(jar.id);
    const likesTold = told(likes.id);
    // Each page plays its first seconds, then stops by itself
    expect([jarTold(), likesTold()]).toEqual([PREVIEW_HOLD, PREVIEW_HOLD]);

    // Half size on screen
    fireEvent.pointerMove(canvas(), { clientX: 50, clientY: 50 });
    expect([jarTold(), likesTold()]).toEqual([PREVIEW_PLAY, PREVIEW_HOLD]);
    fireEvent.pointerMove(canvas(), { clientX: 175, clientY: 50 });
    expect([jarTold(), likesTold()]).toEqual([PREVIEW_HOLD, PREVIEW_PLAY]);
    fireEvent.pointerMove(canvas(), { clientX: 400, clientY: 50 });
    expect([jarTold(), likesTold()]).toEqual([PREVIEW_HOLD, PREVIEW_HOLD]);

    fireEvent.pointerMove(canvas(), { clientX: 50, clientY: 50 });
    fireEvent.pointerLeave(canvas());
    expect(jarTold()).toBe(PREVIEW_HOLD);
  });

  it("is heard only while Canvas sound is on", async () => {
    const sound = () => page().getByRole("button", { name: "Canvas sound" });
    const removed = elementOf("overlay", {
      source: { type: "installed", id: "gone" },
    });
    await open(holding(removed, title));
    await installed();
    expect(sound()).toBeDisabled();

    await studio(holding(jar, title));
    const frame = within(drawn(jar.id)).getByTitle<HTMLIFrameElement>(
      "Viewer for gift-jar",
    );
    const muted = frame.getAttribute("src");
    expect(muted).toMatch(/\?transparent&muted$/);
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.load(frame);
    expect(posted).not.toHaveBeenCalledWith(PREVIEW_UNMUTE, "*");

    fireEvent.click(sound());
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_UNMUTE, "*");
    fireEvent.click(sound());
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_MUTE, "*");
    // In the same page, which a new one would start over
    expect(frame.getAttribute("src")).toBe(muted);
  });

  it("plays while it's selected with the keyboard on the canvas", async () => {
    const { user } = await open(holding(jar, likes));
    await installed();
    const likesTold = told(likes.id);
    await user.click(row(/^Top Likes/));
    expect(likesTold()).toBe(PREVIEW_HOLD);

    // jsdom can't tell a key's focus from a click's while it moves
    const stage = canvas();
    const matches = stage.matches.bind(stage);
    vi.spyOn(stage, "matches").mockImplementation(
      (selector) => selector === ":focus-visible" || matches(selector),
    );
    act(() => stage.focus());
    expect(likesTold()).toBe(PREVIEW_PLAY);
    act(() => stage.blur());
    expect(likesTold()).toBe(PREVIEW_HOLD);
  });
});
