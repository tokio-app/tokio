// Overlay Studio's editor: loading, adding, selecting, moving and sizing, text
// boxes, groups, the list, naming and the LIVE numbers
import { TriggerSchema } from "@/common/schemas";
import { APP_EVENTS, TOKIO_EVENTS } from "@/common/types";
import { rotateCursor } from "./helper";
import { studioOverlay } from "@test/fixtures";
import { sent } from "@test/ipc";
import { inList } from "@test/queries";
import { renderApp } from "@test/render";
import {
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ID,
  elementOf,
  text,
  group,
  holding,
  scene,
  studio,
  open,
  lastSave,
  saved,
  groupIn,
  savedGroup,
  savedElement,
  savedIds,
  savedNames,
  page,
  layers,
  row,
  rowOf,
  grip,
  canvas,
  drawn,
  field,
  addItems,
  addMenu,
  deleteButton,
  undo,
  sized,
  handle,
  press,
  both,
  otherBox,
  viewTab,
} from "@test/studio";

describe("StudioEditor", () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("waits for main's list, then shows the overlay", async () => {
    await renderApp(`/studio/${ID}`);

    expect(sent(APP_EVENTS.GET_STUDIO)).toHaveLength(1);
    expect(page().getByRole("status", { name: "Loading" })).toBeVisible();

    await studio(studioOverlay("Main scene", { id: ID }));

    expect(page().getByRole("heading", { name: "Main scene" })).toBeVisible();
    expect(
      page().getByText("1080 × 1920", { selector: "[class*=canvas_size]" }),
    ).toBeVisible();
    expect(page().getByText(/^No elements yet\./)).toBeVisible();
  });

  it("says when the overlay was deleted, with a way back", async () => {
    const { user, router } = await renderApp(`/studio/${ID}`);

    await studio(studioOverlay("Other"));

    expect(page().getByText("This overlay was deleted.")).toBeVisible();
    await user.click(page().getByTitle("Back to Overlay Studio"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/studio"));
  });

  it("names an empty overlay as untitled, and saves a new name", async () => {
    const { user } = await open(studioOverlay("", { id: ID }));

    expect(
      page().getByRole("heading", { name: "Untitled overlay" }),
    ).toBeVisible();
    await user.type(field("Name").getByRole("textbox"), "Main");

    expect((await saved()).name).toBe("Main");
  });

  it("switches the canvas to Landscape, what it holds laid out for it", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 1700,
      width: 400,
      height: 200,
    });
    const { user } = await open(holding(shape));

    await user.click(page().getByRole("radio", { name: /Landscape/ }));

    expect(await saved()).toMatchObject({
      size: "landscape",
      both_views: false,
      items: [{ x: 100, y: 860, width: 400, height: 200, other: null }],
    });
    expect(
      page().getByText("1920 × 1080", { selector: "[class*=canvas_size]" }),
    ).toBeVisible();
    expect(
      canvas().querySelector<HTMLElement>(".studio-canvas")!.style.width,
    ).toBe("1920px");
  });

  it("copies the overlay's URL from the header", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));

    const [header] = page().getAllByTitle("Copy overlay URL");
    await user.click(header);

    expect(await navigator.clipboard.readText()).toBe(
      `http://tokio-app.local:37891/studio/${ID}/`,
    );
  });

  it("adds each kind of element on its own, in front, and selects it", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    const kinds = [
      "Text",
      "Image or video",
      "Sound",
      "Camera",
      "Gift",
      "Emote",
      "Shape",
      "Viewer's picture",
      "Goal bar",
      "List",
      // An overlay is picked first: overlays.test.tsx
      "Web page",
    ];

    await user.click(addMenu());
    expect(screen.getByRole("group", { name: "Add an element" })).toBe(
      screen.getByText("Add an element").parentElement,
    );
    await user.keyboard("{Escape}");
    for (const kind of kinds) {
      // The one just added is selected, so nothing goes into a group
      await user.click(addMenu());
      expect(screen.getByText("Add an element")).toBeVisible();
      await user.click(addItems().getByRole("button", { name: kind }));
      expect(page().getByRole("heading", { name: kind })).toBeVisible();
    }

    const overlay = await waitFor(() => {
      const last = lastSave();
      expect(last?.items).toHaveLength(11);
      return last!;
    });
    // No group made for them
    expect(overlay.items.map((item) => item.kind)).toEqual([
      "text",
      "media",
      "sound",
      "camera",
      "gift",
      "emote",
      "shape",
      "viewer",
      "bar",
      "list",
      "overlay",
    ]);
    // Front on top, with no group around them
    const names = [
      ...layers()
        .getAllByRole("listitem")[0]
        .closest("ul")!
        .querySelectorAll("[class*=layer_name]"),
    ].map((name) => name.textContent);
    // A shape goes by its shape, a list by what it lists
    const shown: Record<string, string> = {
      Shape: "Rectangle",
      List: "Top gifters this LIVE",
    };
    expect(names).toEqual(
      [...kinds].reverse().map((kind) => shown[kind] ?? kind),
    );
    // A viewer's picture waits for an event, and a sound plays on one
    expect(overlay.items[7]).toMatchObject({ when: "event" });
    expect(overlay.items[2]).toMatchObject({ when: "event" });
  });

  it("adds a new group after the first free number, in front, and selects it", async () => {
    const shape = elementOf("shape");
    const { user } = await open(
      holding(group("Group 1"), shape, group("Group 3")),
    );

    await user.click(addMenu());
    // Last: a first overlay needs an element first
    expect(addItems().getAllByRole("button").at(-1)).toHaveAccessibleName(
      "New group",
    );
    await user.click(addItems().getByRole("button", { name: "New group" }));

    await waitFor(() =>
      expect(savedNames()).toEqual(["Group 1", "", "Group 3", "Group 2"]),
    );
    expect(page().getByRole("heading", { name: "Group" })).toBeVisible();
    expect(field("Name").getByRole("textbox")).toHaveValue("Group 2");
    expect(row(/^Group 2/)).toHaveAttribute("aria-pressed", "true");
    // Elements go into it now
    await user.click(addMenu());
    expect(screen.getByText("Add to Group 2")).toBeVisible();
  });

  it("adds into the selected group, or the selected element's", async () => {
    const back = group("Back", [text({ text: "In back" })]);
    const front = group("Front");
    const { user } = await open(holding(back, front));

    await user.click(row(/^Front/));
    await user.click(addMenu());
    expect(screen.getByText("Add to Front")).toBeVisible();
    await user.click(addItems().getByRole("button", { name: "Shape" }));
    await waitFor(() =>
      expect(savedGroup(1)?.elements.map((e) => e.kind)).toEqual(["shape"]),
    );
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();

    await user.click(row(/^In back/));
    await user.click(addMenu());
    expect(screen.getByText("Add to Back")).toBeVisible();
    await user.click(addItems().getByRole("button", { name: "Text" }));

    // In front in its group
    await waitFor(() =>
      expect(savedGroup(0)?.elements.map((e) => e.kind)).toEqual([
        "text",
        "text",
      ]),
    );
    expect(lastSave()?.items).toHaveLength(2);
  });

  it("lists items front on top, each group with its elements under it", async () => {
    const back = group("Back", [text({ text: "B1" }), text({ text: "B2" })]);
    const alone = text({ text: "Alone" });
    const front = group("Front", [text({ text: "F1" }), text({ text: "F2" })]);
    await open(holding(back, alone, front));

    const names = [
      ...layers()
        .getAllByRole("listitem")[0]
        .closest("ul")!
        .querySelectorAll("[class*=layer_name]"),
    ].map((name) => name.textContent);
    expect(names).toEqual(["Front", "F2", "F1", "Alone", "Back", "B2", "B1"]);
    // Each group's elements in their own list, under its row
    const nested = within(layers().getByRole("list", { name: "Front" }));
    expect(nested.getAllByRole("button", { name: /^F\d/ })).toHaveLength(2);
    expect(row(/^Front/)).toHaveTextContent("2 elements");
    // One on its own sits in the top list, in no group's
    expect(row(/^Alone/).closest("ul")).toBe(
      layers().getAllByRole("listitem")[0].closest("ul"),
    );
  });

  it("is one Tab stop, with the arrows between rows and their buttons", async () => {
    const back = group("Back", [text({ text: "B1" })]);
    const alone = text({ text: "Alone" });
    const { user } = await open(holding(back, alone));
    const tabStops = () =>
      layers()
        .getAllByRole("button")
        .filter((button) => button.tabIndex === 0);

    // The top row, until one is selected
    expect(tabStops()).toEqual([row(/^Alone/)]);
    await user.click(row(/^B1/));
    expect(tabStops()).toEqual([row(/^B1/)]);

    // Up and Down select the row above or below
    await user.keyboard("{ArrowUp}");
    expect(row(/^Back/)).toHaveFocus();
    expect(row(/^Back/)).toHaveAttribute("aria-pressed", "true");
    await user.keyboard("{ArrowUp}");
    expect(row(/^Alone/)).toHaveFocus();
    await user.keyboard("{End}");
    expect(row(/^B1/)).toHaveFocus();
    expect(tabStops()).toEqual([row(/^B1/)]);

    // Left and Right reach the grip, the lock and the eye
    await user.keyboard("{ArrowLeft}");
    expect(grip(back.elements[0].id)).toHaveFocus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(
      rowOf(/^B1/).getByRole("button", { name: "Lock element" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(savedGroup(0)?.elements[0].locked).toBe(true));
  });

  it("folds a group, and a pick on the canvas unfolds it", async () => {
    const shape = elementOf("shape", { x: 0, y: 0, width: 100, height: 100 });
    const { user } = await open(scene(shape));

    const fold = rowOf(/^Group 1/).getByRole("button", {
      name: "Elements in this group",
    });
    expect(fold).toHaveAttribute("aria-expanded", "true");
    await user.click(fold);

    await waitFor(() => expect(savedGroup(0)?.folded).toBe(true));
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(layers().queryByRole("button", { name: /^Rectangle/ })).toBeNull();
    // Main's echo, so unfolding it again is a change to save
    await studio(lastSave()!);

    sized();
    press(50, 50);
    fireEvent.pointerUp(canvas());

    await waitFor(() => expect(savedGroup(0)?.folded).toBe(false));
    expect(row(/^Rectangle/)).toHaveAttribute("aria-pressed", "true");
  });

  it("lets go of the selection on a click in the list past the items", async () => {
    const shape = elementOf("shape");
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    expect(row(/^Rectangle/)).toHaveAttribute("aria-pressed", "true");

    // On the group's tray, past its rows, it stays
    await user.click(
      page().getByRole("list", { name: "Group 1" }).closest("li")!,
    );
    expect(row(/^Rectangle/)).toHaveAttribute("aria-pressed", "true");

    await user.click(page().getByRole("list", { name: "Elements" }));
    expect(row(/^Rectangle/)).toHaveAttribute("aria-pressed", "false");
    expect(
      page().getByRole("heading", { name: "Overlay settings" }),
    ).toBeVisible();
  });

  it("selects an element from the list or the canvas, and Escape deselects", async () => {
    const back = elementOf("shape", { x: 0, y: 0, width: 400, height: 400 });
    const front = text({ text: "Hello", x: 300, y: 300 });
    const { user } = await open(scene(back, front));

    await user.click(row(/^Hello/));
    expect(page().getByRole("heading", { name: "Text" })).toBeVisible();
    expect(row(/^Hello/)).toHaveAttribute("aria-pressed", "true");

    sized();
    press(100, 100);
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();
    expect(canvas()).toHaveFocus();
    // Where they overlap, the front one
    press(350, 350);
    expect(page().getByRole("heading", { name: "Text" })).toBeVisible();

    await user.keyboard("{Escape}");
    expect(
      page().getByRole("heading", { name: "Overlay settings" }),
    ).toBeVisible();
  });

  it("nudges the selected element with the arrows, Shift ten px", async () => {
    const shape = elementOf("shape", { x: 100, y: 200 });
    const { user } = await open(scene(shape));

    await user.click(row(/^Rectangle/));
    canvas().focus();
    await user.keyboard("{ArrowRight}{ArrowRight}{Shift>}{ArrowDown}{/Shift}");

    await waitFor(() =>
      expect(savedElement()).toMatchObject({ x: 102, y: 210 }),
    );
    // Placed from its group's box, which moved with it
    const node = drawn(shape.id);
    const box = node.closest<HTMLElement>(".studio-group")!;
    expect(parseFloat(box.style.left) + parseFloat(node.style.left)).toBe(102);
    expect(field("X").getByRole("spinbutton")).toHaveValue(102);
  });

  it("drags an element and its corner, in the canvas's px", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    await open(scene(shape));
    sized();

    fireEvent.pointerDown(canvas(), { button: 0, clientX: 60, clientY: 110 });
    fireEvent.pointerMove(canvas(), { clientX: 70, clientY: 115.4 });
    fireEvent.pointerUp(canvas());
    fireEvent.pointerDown(handle("se"), {
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(canvas(), { clientX: -200, clientY: -100 });
    fireEvent.pointerUp(canvas());

    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        x: 120,
        y: 211,
        // Never under 1
        width: 1,
        height: 1,
      }),
    );
  });

  it("resizes from any corner, the opposite one kept", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    sized();

    expect(
      Array.from(canvas().querySelectorAll<HTMLElement>("[data-handle]")).map(
        (h) => h.dataset.handle,
      ),
    ).toEqual(["nw", "ne", "sw", "se", "rotate"]);
    fireEvent.pointerDown(handle("nw"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 10, clientY: 5 });
    fireEvent.pointerUp(canvas());

    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        x: 120,
        y: 210,
        width: 280,
        height: 90,
      }),
    );
  });

  it("rotates an element with its handle, Shift in steps of 15", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    sized();

    // Its center is at 125, 125 on screen: the pointer goes to its right
    fireEvent.pointerDown(handle("rotate"), {
      button: 0,
      clientX: 125,
      clientY: 75,
    });
    // The rotate cursor stays on the whole canvas while it turns, along the
    // circle at its turn
    expect(canvas().style.cursor).toBe(rotateCursor(0));
    fireEvent.pointerMove(canvas(), { clientX: 225, clientY: 125 });
    await waitFor(() => expect(canvas().style.cursor).toBe(rotateCursor(90)));
    await waitFor(() => expect(savedElement()?.rotation).toBe(90));
    expect(drawn(shape.id).style.transform).toBe("rotate(90deg)");
    expect(
      canvas().querySelector<HTMLElement>("[class*=selection]")!.style
        .transform,
    ).toBe("rotate(90deg)");

    // 50 degrees, snapped to 45
    fireEvent.pointerMove(canvas(), {
      clientX: 125 + 100 * Math.cos((-40 * Math.PI) / 180),
      clientY: 125 + 100 * Math.sin((-40 * Math.PI) / 180),
      shiftKey: true,
    });
    fireEvent.pointerUp(canvas());
    await waitFor(() => expect(savedElement()?.rotation).toBe(45));
    expect(field("Rotation (°)").getByRole("spinbutton")).toHaveValue(45);
    expect(canvas().style.cursor).toBe("");
    expect(handle("rotate").style.cursor).toBe(rotateCursor(45));
  });

  it("shows the move cursor over what a drag moves, and keeps a drag's cursor", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    sized();

    // Over the shape, at 125, 125 on screen; past it, nothing to move
    fireEvent.pointerMove(canvas(), { clientX: 125, clientY: 125 });
    expect(canvas().style.cursor).toBe("move");
    fireEvent.pointerMove(canvas(), { clientX: 400, clientY: 400 });
    expect(canvas().style.cursor).toBe("");

    // A corner's resize cursor, wherever the pointer goes while it drags
    fireEvent.pointerDown(handle("se"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 300, clientY: 300 });
    expect(canvas().style.cursor).toBe("nwse-resize");
    fireEvent.pointerUp(canvas());
    expect(canvas().style.cursor).not.toBe("nwse-resize");
  });

  it("flips an element from its settings, the canvas drawing it", async () => {
    const shape = elementOf("shape");
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    const flipX = page().getByRole("button", { name: "Flip horizontally" });
    expect(flipX).toHaveAttribute("aria-pressed", "false");

    await user.click(flipX);
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ flip_x: true, flip_y: false }),
    );
    expect(flipX).toHaveAttribute("aria-pressed", "true");
    expect(drawn(shape.id).style.transform).toBe("scale(-1, 1)");

    await user.click(page().getByRole("button", { name: "Flip vertically" }));
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ flip_x: true, flip_y: true }),
    );
    expect(drawn(shape.id).style.transform).toBe("scale(-1, -1)");
  });

  it("aligns an element to the canvas's edges and middles", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    const align = within(
      page().getByRole("group", { name: "Align to the canvas" }),
    );

    await user.click(align.getByRole("button", { name: "Align right" }));
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ x: 780, y: 200 }),
    );
    await user.click(align.getByRole("button", { name: "Center vertically" }));
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ x: 780, y: 910 }),
    );
    expect(field("X").getByRole("spinbutton")).toHaveValue(780);
  });

  it("sets the rotation by number", async () => {
    const shape = elementOf("shape");
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));

    const input = field("Rotation (°)").getByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "-30");

    await waitFor(() => expect(savedElement()?.rotation).toBe(-30));
  });

  it("links the width and the height, a dragged field keeping their proportions", async () => {
    const shape = elementOf("shape", { width: 200, height: 150 });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    const link = page().getByRole("button", { name: "Link width and height" });
    const width = field("Width").getByRole("spinbutton");

    await user.click(link);
    expect(link).toHaveAttribute("aria-pressed", "true");
    await user.clear(width);
    await user.type(width, "400");
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ width: 400, height: 300 }),
    );
    await user.tab();

    // A px at a time, from the proportions it had, not each step's rounding
    fireEvent.pointerDown(width, { button: 0, clientX: 0 });
    for (let x = 1; x <= 101; x++) fireEvent.pointerMove(width, { clientX: x });
    fireEvent.pointerUp(width);
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ width: 501, height: 376 }),
    );

    await user.click(link);
    await user.clear(width);
    await user.type(width, "100");
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ width: 100, height: 376 }),
    );
  });

  it("keeps the proportions on the canvas's corners while linked", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(shape));
    await user.click(row(/^Rectangle/));
    await user.click(
      page().getByRole("button", { name: "Link width and height" }),
    );
    sized();

    fireEvent.pointerDown(handle("se"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 15, clientY: 0 });
    fireEvent.pointerUp(canvas());

    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        x: 100,
        y: 200,
        width: 327,
        height: 109,
      }),
    );
  });

  it("locks an element: a click goes through it, and its row says so", async () => {
    const back = elementOf("shape", { x: 0, y: 0, width: 400, height: 400 });
    const front = text({ text: "Hello", x: 0, y: 0, width: 400, height: 400 });
    const { user } = await open(scene(back, front));
    sized();

    await user.click(
      rowOf(/^Hello/).getByRole("button", { name: "Lock element" }),
    );
    await waitFor(() => expect(savedGroup(0)?.elements[1].locked).toBe(true));
    expect(
      rowOf(/^Hello/).getByRole("button", { name: "Lock element" }),
    ).toHaveAttribute("aria-pressed", "true");

    press(100, 100);
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();

    // Picked from the list, it has no handles
    await user.click(row(/^Hello/));
    expect(canvas().querySelector("[data-handle]")).toBeNull();
  });

  it("hides an element from the canvas, its eye pressed", async () => {
    const shape = elementOf("shape");
    const { user } = await open(scene(shape));

    await user.click(
      rowOf(/^Rectangle/).getByRole("button", { name: "Hide element" }),
    );

    await waitFor(() => expect(savedElement()?.hidden).toBe(true));
    expect(drawn(shape.id)).toBeNull();
    expect(
      rowOf(/^Rectangle/).getByRole("button", { name: "Hide element" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps a text's box as tall as its words", async () => {
    const words = text({
      text: "Hello This is a test aaaaaaaaaaaaaaaaaa",
      x: 100,
      y: 200,
      width: 600,
      height: 300,
    });
    const { user } = await open(scene(words));
    await user.click(row(/^Hello/));
    sized();
    // Two lines, 60 px on screen at half size
    const measured = vi
      .spyOn(Range.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 300, 60));

    fireEvent.pointerDown(handle("se"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 0, clientY: -500 });
    fireEvent.pointerUp(canvas());
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ y: 200, height: 120 }),
    );

    // From the top it stops there too, its bottom kept
    fireEvent.pointerDown(handle("nw"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 0, clientY: 500 });
    fireEvent.pointerUp(canvas());
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ y: 200, height: 120 }),
    );
    expect(measured).toHaveBeenCalled();
  });

  it("keeps a text's box as wide as its longest word", async () => {
    const words = text({
      text: "Hello This is a test aaaaaaaaaaaaaaaaaa",
      x: 100,
      y: 200,
      width: 600,
      height: 300,
    });
    const { user } = await open(scene(words));
    await user.click(row(/^Hello/));
    sized();
    const shown = drawn(words.id).querySelector<HTMLElement>(".studio-text")!;
    // Its longest word, 150 px on screen at half size, measured as narrow
    // as the words let it be, with no word broken
    const asked: string[] = [];
    vi.spyOn(shown, "getBoundingClientRect").mockImplementation(() => {
      asked.push(`${shown.style.width} ${shown.style.overflowWrap}`);
      return new DOMRect(0, 0, 150, 30);
    });

    fireEvent.pointerDown(handle("se"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: -500, clientY: 0 });
    fireEvent.pointerUp(canvas());

    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        x: 100,
        y: 200,
        width: 300,
        height: 300,
      }),
    );
    // Each time as narrow as its words let it be, no word broken
    expect(new Set(asked)).toEqual(new Set(["min-content normal"]));
    // Put back for the stream's own wrapping
    expect(shown.style.width).toBe("");
    expect(shown.style.overflowWrap).toBe("");
  });

  it("grows a text's box to its words when its size changes", async () => {
    const words = text({
      text: "Hello",
      align: "center",
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(words));
    await user.click(row(/^Hello/));
    sized();
    // At half size on screen: its longest word 200 px, its lines 120 px tall
    const shown = drawn(words.id).querySelector<HTMLElement>(".studio-text")!;
    vi.spyOn(shown, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 200, 60),
    );
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 200, 120),
    );

    const size = field("Size").getByRole("spinbutton");
    await user.clear(size);
    await user.type(size, "200");
    // Around its middle, as it's centered
    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        size: 200,
        x: 50,
        y: 130,
        width: 400,
        height: 240,
      }),
    );
  });

  it("grows a text's box to its words when italic or its spacing changes", async () => {
    const words = text({
      text: "Hello",
      align: "center",
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(scene(words));
    await user.click(row(/^Hello/));
    sized();
    // At half size on screen: its longest word 200 px, its lines 120 px tall
    const shown = drawn(words.id).querySelector<HTMLElement>(".studio-text")!;
    const wide = vi
      .spyOn(shown, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 200, 60));
    const tall = vi
      .spyOn(Range.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 200, 120));

    await user.click(page().getByRole("checkbox", { name: "Italic" }));
    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        italic: true,
        x: 50,
        y: 130,
        width: 400,
        height: 240,
      }),
    );
    await studio(lastSave()!);

    // Wider and taller with its letters spread
    wide.mockReturnValue(new DOMRect(0, 0, 250, 60));
    tall.mockReturnValue(new DOMRect(0, 0, 250, 150));
    const spacing = field("Letter spacing (%)").getByRole("spinbutton");
    await user.clear(spacing);
    await user.type(spacing, "20");
    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        letter_spacing: 20,
        x: 0,
        y: 100,
        width: 500,
        height: 300,
      }),
    );
  });

  it("saves a text's outline, gradient, spacing, italic and caps", async () => {
    const words = text({ text: "Hello" });
    const { user } = await open(scene(words));
    await user.click(row(/^Hello/));

    await user.click(page().getByRole("checkbox", { name: "Outline" }));
    const width = page().getByRole("spinbutton", { name: "Outline width" });
    await user.clear(width);
    await user.type(width, "12");
    await user.click(page().getByRole("checkbox", { name: "Gradient" }));
    const angle = page().getByRole("spinbutton", { name: "Gradient angle" });
    await user.clear(angle);
    await user.type(angle, "45");
    const height = field("Line height (%)").getByRole("spinbutton");
    await user.clear(height);
    await user.type(height, "150");
    const spacing = field("Letter spacing (%)").getByRole("spinbutton");
    await user.clear(spacing);
    await user.type(spacing, "-5");
    await user.click(page().getByRole("checkbox", { name: "Italic" }));
    await user.click(page().getByRole("checkbox", { name: "All caps" }));

    await waitFor(() =>
      expect(savedElement()).toMatchObject({
        outline: true,
        outline_width: 12,
        gradient: true,
        gradient_angle: 45,
        line_height: 150,
        letter_spacing: -5,
        italic: true,
        caps: true,
      }),
    );
    const shown = drawn(words.id).querySelector<HTMLElement>(".studio-text")!;
    expect(shown.className).toMatch(/studio-outline studio-gradient/);
    expect(shown.style.fontStyle).toBe("italic");
    expect(shown.style.textTransform).toBe("uppercase");
    expect(
      drawn(words.id).style.getPropertyValue("--studio-outline-width"),
    ).toBe("12px");
  });

  it("keeps a text's box fields to its words, its height following its width", async () => {
    const words = text({
      text: "Hello there",
      x: 100,
      y: 200,
      width: 600,
      height: 300,
    });
    const { user } = await open(scene(words));
    sized();
    // At half size on screen: its longest word 150 px, and its words 200 px
    // tall in a box under 400 px of the canvas, 100 px in a wider one
    const node = drawn(words.id);
    vi.spyOn(
      node.querySelector<HTMLElement>(".studio-text")!,
      "getBoundingClientRect",
    ).mockReturnValue(new DOMRect(0, 0, 150, 30));
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(
      () => {
        const at = parseFloat(node.style.width);
        return new DOMRect(0, 0, at / 2, at < 400 ? 200 : 100);
      },
    );
    await user.click(row(/^Hello/));
    const width = field("Width").getByRole("spinbutton");
    const height = field("Height").getByRole("spinbutton");

    // Stopped at its longest word, taller there for its words
    fireEvent.pointerDown(width, { button: 0, clientX: 0 });
    fireEvent.pointerMove(width, { clientX: -400 });
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ width: 300, height: 400 }),
    );
    await studio(lastSave()!);
    // Wide again, the height it had before
    fireEvent.pointerMove(width, { clientX: -100 });
    fireEvent.pointerUp(width);
    await waitFor(() =>
      expect(savedElement()).toMatchObject({ width: 600, height: 300 }),
    );

    // Under its words' 200 px, a typed height isn't taken
    await user.clear(height);
    await user.type(height, "150");
    await user.tab();
    expect(height).toHaveValue(300);
    expect(savedElement()?.height).toBe(300);
  });

  it("resizes, turns, flips and fades a group from its fields", async () => {
    const big = elementOf("shape", { x: 100, y: 100, width: 100, height: 100 });
    const small = elementOf("shape", {
      x: 300,
      y: 300,
      width: 100,
      height: 100,
    });
    const { user } = await open(scene(big, small));
    await user.click(row(/^Group 1/));
    const elements = () => lastSave()!.items[0];
    const typeInto = async (name: string, value: string) => {
      const input = field(name).getByRole("spinbutton");
      await user.clear(input);
      await user.type(input, value);
    };

    // The frame: 100, 100, 300 by 300
    expect(field("Width").getByRole("spinbutton")).toHaveValue(300);
    await typeInto("Width", "600");
    await waitFor(() =>
      expect(elements()).toMatchObject({
        elements: [
          { x: 100, width: 200 },
          { x: 500, width: 200 },
        ],
      }),
    );
    await studio(lastSave()!);

    await user.click(page().getByRole("button", { name: "Flip horizontally" }));
    await waitFor(() =>
      expect(elements()).toMatchObject({
        flip_x: true,
        elements: [
          { x: 500, flip_x: true },
          { x: 100, flip_x: true },
        ],
      }),
    );
    await studio(lastSave()!);

    await user.click(page().getByRole("button", { name: "Align left" }));
    await waitFor(() =>
      expect(elements()).toMatchObject({
        elements: [{ x: 400 }, { x: 0 }],
      }),
    );
  });

  it("drags a group's width from its field, its elements scaling as one", async () => {
    const big = elementOf("shape", { x: 100, y: 100, width: 100, height: 100 });
    const small = elementOf("shape", {
      x: 300,
      y: 300,
      width: 100,
      height: 100,
    });
    // As in development, where React runs each state update twice
    const { user } = await open(scene(big, small), { reactStrictMode: true });
    await user.click(row(/^Group 1/));
    const width = field("Width").getByRole("spinbutton");

    // From 300 to 150 a px at a time: each step from where it began, so the
    // elements' rounding doesn't stall them
    fireEvent.pointerDown(width, { button: 0, clientX: 0 });
    for (let x = 1; x <= 150; x++)
      fireEvent.pointerMove(width, { clientX: -x });
    fireEvent.pointerUp(width);

    await waitFor(() =>
      expect(savedGroup(0)?.elements).toMatchObject([
        { x: 100, width: 50, height: 100 },
        { x: 200, width: 50, height: 100 },
      ]),
    );
    expect(width).toHaveValue(150);
    // 150 steps of the whole editor, each rendered twice: past the usual
    // limit when the whole suite shares the machine
  }, 30_000);

  it("turns a group by its handle as far as the pointer, step after step", async () => {
    const big = elementOf("shape", { x: 100, y: 100, width: 100, height: 100 });
    const small = elementOf("shape", {
      x: 300,
      y: 300,
      width: 100,
      height: 100,
    });
    // As in development, where React runs each state update twice
    const { user } = await open(scene(big, small), { reactStrictMode: true });
    await user.click(row(/^Group 1/));
    sized();

    // Its frame's middle is at 125, 125 on screen: the pointer goes around
    // it clockwise from above, to 30, 60, then 90 degrees
    fireEvent.pointerDown(handle("rotate"), {
      button: 0,
      clientX: 125,
      clientY: 25,
    });
    for (const degrees of [30, 60, 90]) {
      const rad = (degrees * Math.PI) / 180;
      fireEvent.pointerMove(canvas(), {
        clientX: 125 + 100 * Math.sin(rad),
        clientY: 125 - 100 * Math.cos(rad),
      });
    }
    fireEvent.pointerUp(canvas());

    // A quarter turn around 250, 250 of the canvas
    await waitFor(() =>
      expect(savedGroup(0)).toMatchObject({
        rotation: 90,
        elements: [
          { x: 300, y: 100, rotation: 90 },
          { x: 100, y: 300, rotation: 90 },
        ],
      }),
    );
  });

  it("moves a selected group's elements as one, and a click without moving picks", async () => {
    const big = elementOf("shape", { x: 100, y: 100, width: 100, height: 100 });
    const small = elementOf("shape", { x: 300, y: 300, width: 50, height: 50 });
    const { user } = await open(scene(big, small));
    await user.click(row(/^Group 1/));
    expect(page().getByRole("heading", { name: "Group" })).toBeVisible();
    // Its frame resizes and turns like an element
    expect(
      Array.from(canvas().querySelectorAll<HTMLElement>("[data-handle]")).map(
        (h) => h.dataset.handle,
      ),
    ).toEqual(["nw", "ne", "sw", "se", "rotate"]);
    sized();

    // Inside the outline, between the two
    press(250, 250);
    // Under 3 screen px, nothing yet
    fireEvent.pointerMove(canvas(), { clientX: 126, clientY: 126 });
    fireEvent.pointerMove(canvas(), { clientX: 135, clientY: 130.2 });
    fireEvent.pointerUp(canvas());

    await waitFor(() =>
      expect(savedGroup(0)?.elements).toMatchObject([
        { x: 120, y: 110, width: 100, height: 100 },
        { x: 320, y: 310, width: 50, height: 50 },
      ]),
    );
    expect(page().getByRole("heading", { name: "Group" })).toBeVisible();

    canvas().focus();
    await user.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    await waitFor(() =>
      expect(savedGroup(0)?.elements).toMatchObject([
        { x: 110, y: 110 },
        { x: 310, y: 310 },
      ]),
    );

    // A click inside the outline, on the small one
    press(320, 320);
    fireEvent.pointerUp(canvas());
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();
    expect(
      layers().getAllByRole("button", { name: /^Rectangle/ })[0],
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("drags, resizes and nudges a selected element on its own as an element", async () => {
    const shape = elementOf("shape", {
      x: 100,
      y: 200,
      width: 300,
      height: 100,
    });
    const { user } = await open(holding(shape));
    await user.click(row(/^Rectangle/));
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();
    sized();
    // Its own handles, not a group's bare outline
    expect(handle("se")).not.toBeNull();

    // A press that slips under 3 screen px is a click: nothing moves
    press(150, 250);
    fireEvent.pointerMove(canvas(), { clientX: 77, clientY: 125 });
    fireEvent.pointerUp(canvas());
    expect(lastSave()).toBeUndefined();
    expect(undo()).toBeDisabled();

    // Past them, a press inside its box drags it
    press(150, 250);
    fireEvent.pointerMove(canvas(), { clientX: 79, clientY: 125 });
    fireEvent.pointerUp(canvas());
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ x: 108, y: 200 }),
    );

    fireEvent.pointerDown(handle("se"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 10, clientY: 5 });
    fireEvent.pointerUp(canvas());
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({
        x: 108,
        y: 200,
        width: 320,
        height: 110,
      }),
    );

    canvas().focus();
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ y: 201, width: 320 }),
    );
    expect(page().getByRole("heading", { name: "Shape" })).toBeVisible();
  });

  it("locks and hides an element on its own", async () => {
    const under = text({ text: "Under", x: 0, y: 0, width: 500, height: 500 });
    const top = elementOf("shape", { x: 0, y: 0, width: 500, height: 500 });
    const { user } = await open(holding(group("Back", [under]), top));

    const lock = rowOf(/^Rectangle/).getByRole("button", {
      name: "Lock element",
    });
    await user.click(lock);
    await waitFor(() =>
      expect(lastSave()?.items[1]).toMatchObject({ locked: true }),
    );
    expect(lock).toHaveAttribute("aria-pressed", "true");

    // Through to what's under it
    sized();
    press(100, 100);
    fireEvent.pointerUp(canvas());
    expect(page().getByRole("heading", { name: "Text" })).toBeVisible();

    // Picked from the list, it keeps still
    await user.click(row(/^Rectangle/));
    expect(canvas().querySelector("[data-handle]")).toBeNull();
    canvas().focus();
    await user.keyboard("{ArrowRight}");
    expect(field("X").getByRole("spinbutton")).toHaveValue(0);

    const eye = rowOf(/^Rectangle/).getByRole("button", {
      name: "Hide element",
    });
    await user.click(eye);
    await waitFor(() =>
      expect(lastSave()?.items[1]).toMatchObject({ hidden: true }),
    );
    expect(eye).toHaveAttribute("aria-pressed", "true");
    expect(drawn(top.id)).toBeNull();
    expect(drawn(under.id)).not.toBeNull();
  });

  it("locks a group: the canvas skips it, and the list and settings still change it", async () => {
    const under = text({ text: "Under", x: 0, y: 0, width: 500, height: 500 });
    const top = elementOf("shape", { x: 0, y: 0, width: 500, height: 500 });
    const { user } = await open(
      holding(group("Back", [under]), group("Front", [top])),
    );

    const lock = rowOf(/^Front/).getByRole("button", { name: "Lock group" });
    expect(lock).toHaveAttribute("aria-pressed", "false");
    await user.click(lock);
    await waitFor(() => expect(savedGroup(1)?.locked).toBe(true));
    expect(lock).toHaveAttribute("aria-pressed", "true");

    // Through to what's under it
    sized();
    press(100, 100);
    fireEvent.pointerUp(canvas());
    expect(page().getByRole("heading", { name: "Text" })).toBeVisible();

    // Its outline shows, without the handle, and nothing moves it
    await user.click(row(/^Rectangle/));
    expect(canvas().querySelector("[class*=selection]")).not.toBeNull();
    expect(canvas().querySelector("[data-handle]")).toBeNull();
    canvas().focus();
    await user.keyboard("{ArrowRight}");
    expect(field("X").getByRole("spinbutton")).toHaveValue(0);

    const x = field("X").getByRole("spinbutton");
    await user.clear(x);
    await user.type(x, "40");
    await waitFor(() =>
      expect(savedGroup(1)?.elements[0]).toMatchObject({ x: 40 }),
    );
  });

  it("hides a group from the canvas", async () => {
    const shape = elementOf("shape");
    const { user } = await open(scene(shape));

    const eye = rowOf(/^Group 1/).getByRole("button", { name: "Hide group" });
    await user.click(eye);

    await waitFor(() => expect(savedGroup(0)?.hidden).toBe(true));
    expect(eye).toHaveAttribute("aria-pressed", "true");
    expect(drawn(shape.id)).toBeNull();
  });

  it("steps a group past the item in front from the keyboard, up the list", async () => {
    const back = group("Back", [text({ text: "B" })]);
    const alone = text({ text: "Alone" });
    const front = group("Front", [text({ text: "F" })]);
    const { user } = await open(holding(back, alone, front));

    grip(back.id).focus();
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(lastSave()?.items.map((i) => i.id)).toEqual([
        alone.id,
        back.id,
        front.id,
      ]),
    );
    expect(grip(back.id)).toHaveFocus();

    // Past a whole group, not into it
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(lastSave()?.items.map((i) => i.id)).toEqual([
        alone.id,
        front.id,
        back.id,
      ]),
    );
    expect(
      canvas().querySelector<HTMLElement>(`[data-layer="${back.id}"]`)!.style
        .zIndex,
    ).toBe("2");
    expect(grip(back.id)).toHaveFocus();
  });

  it("moves an element out of its group and into the next from the keyboard", async () => {
    const a = text({ text: "A" });
    const b = text({ text: "B" });
    const back = group("Back", [a]);
    const front = group("Front", [b], { folded: true });
    const { user } = await open(holding(back, front));

    grip(a.id).focus();
    // Out of its group, right in front of it
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(savedIds()).toEqual([[back.id], a.id, [front.id, b.id]]),
    );
    expect(grip(a.id)).toHaveFocus();

    // Into the group in front, at its back, which unfolds
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(savedIds()).toEqual([[back.id], [front.id, a.id, b.id]]),
    );
    expect(savedGroup(1)?.folded).toBe(false);
    expect(grip(a.id)).toHaveFocus();

    // And back down: out, then into the group behind, in front in it
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await waitFor(() =>
      expect(savedIds()).toEqual([
        [back.id, a.id],
        [front.id, b.id],
      ]),
    );
    expect(grip(a.id)).toHaveFocus();
  });

  it("drops an element into a group, next to another element, or on its own", async () => {
    const x = text({ text: "X" });
    const a = text({ text: "A" });
    const b = text({ text: "B" });
    const alone = text({ text: "Alone" });
    const back = group("Back", [x], { folded: true });
    const front = group("Front", [a, b]);
    await open(holding(back, alone, front));
    const dataTransfer = { setDragImage: vi.fn() };
    const drop = (id: string, on: HTMLElement, clientY = 0) => {
      fireEvent.dragStart(grip(id), { dataTransfer });
      // jsdom has no DragEvent, so the pointer's height goes on by hand
      const over = createEvent.dragOver(on, { dataTransfer });
      Object.defineProperty(over, "clientY", { value: clientY });
      fireEvent(on, over);
      fireEvent.drop(on, { dataTransfer });
      fireEvent.dragEnd(grip(id), { dataTransfer });
    };
    const rowEl = (name: RegExp) =>
      row(name).closest<HTMLElement>("[data-row]")!;

    // Onto a group's row: in front in it, and it unfolds
    drop(a.id, rowEl(/^Back/));
    await waitFor(() =>
      expect(savedIds()).toEqual([
        [back.id, x.id, a.id],
        alone.id,
        [front.id, b.id],
      ]),
    );
    expect(savedGroup(0)?.folded).toBe(false);

    // Up the list onto an element in a group: in front of it
    drop(x.id, rowEl(/^B Text/));
    await waitFor(() =>
      expect(savedIds()).toEqual([
        [back.id, a.id],
        alone.id,
        [front.id, b.id, x.id],
      ]),
    );

    // Down the list onto an element on its own: behind it, on its own too
    drop(x.id, rowEl(/^Alone/));
    await waitFor(() =>
      expect(savedIds()).toEqual([
        [back.id, a.id],
        x.id,
        alone.id,
        [front.id, b.id],
      ]),
    );

    // The top quarter of a group's row: in front of the group, on its own
    vi.spyOn(rowEl(/^Back/), "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 100, 200, 40),
    );
    drop(a.id, rowEl(/^Back/), 105);
    await waitFor(() =>
      expect(savedIds()).toEqual([
        [back.id],
        a.id,
        x.id,
        alone.id,
        [front.id, b.id],
      ]),
    );
  });

  it("drops an element above or below one in a group, by the half of its row", async () => {
    const a = text({ text: "A" });
    const b = text({ text: "B" });
    const alone = text({ text: "Alone" });
    const front = group("Front", [a, b]);
    await open(holding(alone, front));
    const dataTransfer = { setDragImage: vi.fn() };
    // Onto a row 40 px tall from 100, since jsdom lays nothing out
    const drop = (id: string, name: RegExp, clientY: number) => {
      const on = row(name).closest<HTMLElement>("[data-row]")!;
      vi.spyOn(on, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 100, 200, 40),
      );
      fireEvent.dragStart(grip(id), { dataTransfer });
      const over = createEvent.dragOver(on, { dataTransfer });
      Object.defineProperty(over, "clientY", { value: clientY });
      fireEvent(on, over);
      fireEvent.drop(on, { dataTransfer });
      fireEvent.dragEnd(grip(id), { dataTransfer });
    };

    // From under the group, onto the lower half of its last row: behind it,
    // at the group's back
    drop(alone.id, /^A Text/, 130);
    await waitFor(() =>
      expect(savedIds()).toEqual([[front.id, alone.id, a.id, b.id]]),
    );

    // From above, onto the upper half of a row: in front of it
    drop(b.id, /^Alone/, 110);
    await waitFor(() =>
      expect(savedIds()).toEqual([[front.id, alone.id, b.id, a.id]]),
    );
  });

  it("drags an element out of its group, between items or past the last", async () => {
    const a = text({ text: "A" });
    const b = text({ text: "B" });
    const c = text({ text: "C" });
    const back = group("Back", [a]);
    const front = group("Front", [b, c]);
    await open(holding(back, front));
    const dataTransfer = { setDragImage: vi.fn() };
    const list = page().getByRole("list", { name: "Elements" });
    // Off the rows, on the list itself
    const drop = (id: string, clientY: number) => {
      fireEvent.dragStart(grip(id), { dataTransfer });
      const over = createEvent.dragOver(list, { dataTransfer });
      Object.defineProperty(over, "clientY", { value: clientY });
      fireEvent(list, over);
      fireEvent.drop(list, { dataTransfer });
      fireEvent.dragEnd(grip(id), { dataTransfer });
    };
    // On screen, front on top: Front's tray from 0 to 100, Back's from 108
    const item = (id: string) =>
      list.querySelector<HTMLElement>(`[data-item="${id}"]`)!;
    vi.spyOn(item(front.id), "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 300, 100),
    );
    vi.spyOn(item(back.id), "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 108, 300, 52),
    );

    // Under the last item: on its own, at the back
    drop(c.id, 400);
    await waitFor(() =>
      expect(savedIds()).toEqual([c.id, [back.id, a.id], [front.id, b.id]]),
    );

    // In the gap between the groups: on its own, in front of Back
    drop(b.id, 104);
    await waitFor(() =>
      expect(savedIds()).toEqual([c.id, [back.id, a.id], b.id, [front.id]]),
    );
  });

  it("drops a group only between items, not into another", async () => {
    const a = text({ text: "A" });
    const alone = text({ text: "Alone" });
    const back = group("Back", [a]);
    const front = group("Front", [text({ text: "F" })]);
    await open(holding(back, alone, front));
    const dataTransfer = { setDragImage: vi.fn() };

    // Onto an element in a group: the group's place
    fireEvent.dragStart(grip(back.id), { dataTransfer });
    const on = row(/^F Text/).closest<HTMLElement>("[data-row]")!;
    fireEvent.dragOver(on, { dataTransfer });
    fireEvent.drop(on, { dataTransfer });
    fireEvent.dragEnd(grip(back.id), { dataTransfer });

    await waitFor(() =>
      expect(lastSave()?.items.map((i) => i.id)).toEqual([
        alone.id,
        front.id,
        back.id,
      ]),
    );
    expect(savedGroup(2)?.elements.map((e) => e.id)).toEqual([a.id]);
  });

  it("deletes an element or a group at once, a full one too, which Undo brings back", async () => {
    const a = text({ text: "A" });
    const b = text({ text: "B" });
    const c = elementOf("shape");
    const alone = elementOf("emote");
    const full = group("Full", [a, b]);
    const empty = group("Empty");
    const { user } = await open(
      holding(full, empty, group("Last", [c]), alone),
    );
    expect(
      deleteButton("Select a group or an element to delete it"),
    ).toBeDisabled();

    await user.click(row(/^Rectangle/));
    await user.click(deleteButton("Delete element"));
    await waitFor(() => expect(savedGroup(2)?.elements).toEqual([]));
    expect(drawn(c.id)).toBeNull();

    // On its own, at once too
    await user.click(row(/^Emote/));
    await user.click(deleteButton("Delete element"));
    await waitFor(() => expect(lastSave()?.items).toHaveLength(3));

    await user.click(row(/^Empty/));
    await user.click(deleteButton("Delete group"));
    await waitFor(() => expect(lastSave()?.items).toHaveLength(2));

    // No dialog for one with elements: Undo is there
    await user.click(row(/^Full/));
    await user.click(deleteButton("Delete group"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await waitFor(() => expect(savedNames()).toEqual(["Last"]));
    expect(drawn(a.id)).toBeNull();
    await studio(lastSave()!);
    await user.click(undo());
    await waitFor(() => expect(savedNames()).toEqual(["Full", "Last"]));
    expect(savedGroup(0)?.elements).toEqual([a, b]);
    expect(drawn(a.id)).not.toBeNull();
  });

  it("names a group in its settings", async () => {
    const { user } = await open(scene(elementOf("shape")));

    await user.click(row(/^Group 1/));
    const name = field("Name").getByRole("textbox");
    await user.clear(name);

    await waitFor(() => expect(savedGroup(0)?.name).toBe(""));
    expect(row(/^Untitled group/)).toBeVisible();
    expect(name).toHaveAttribute("placeholder", "Untitled group");
    await user.type(name, "Intro");
    await waitFor(() => expect(savedGroup(0)?.name).toBe("Intro"));
  });

  it("names an element, its row showing the name or else what it shows", async () => {
    const hello = text({ text: "Hello" });
    const { user } = await open(holding(hello));

    await user.click(row(/^Hello/));
    const name = field("Name").getByRole("textbox");
    expect(name).toHaveValue("");
    expect(name).toHaveAttribute("placeholder", "Hello");
    await user.type(name, " Welcome ");

    // Kept as typed, and shown at once
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ label: " Welcome " }),
    );
    expect(row(/^Welcome/)).toHaveAttribute("aria-pressed", "true");
    expect(layers().queryByRole("button", { name: /^Hello/ })).toBeNull();

    // Blank, it's what it shows again
    await user.clear(name);
    await user.type(name, "  ");
    await waitFor(() =>
      expect(lastSave()?.items[0]).toMatchObject({ label: "  " }),
    );
    expect(row(/^Hello/)).toBeVisible();
  });

  it("fills a text's numbers with samples, and saves its text", async () => {
    const element = text({ text: "{likes} likes" });
    const { user } = await open(scene(element));

    expect(drawn(element.id)).toHaveTextContent("12.8K likes");

    await user.click(row(/likes/));
    await user.click(page().getByTitle("Insert {viewers}"));

    expect(groupIn(await saved(), 0)!.elements[0]).toMatchObject({
      text: "{likes} likes{viewers}",
    });
  });

  it("lists the LIVE numbers, then the event's variables while it reacts", async () => {
    const element = text({ text: "Welcome" });
    const { user } = await open(scene(element));
    await user.click(row(/^Welcome/));
    const rowOf = (label: string) =>
      within(page().getByText(label).closest("p")!);

    expect(rowOf("LIVE numbers:").getByTitle("Insert {likes}")).toBeVisible();
    expect(page().queryByText("From the event:")).toBeNull();

    await user.click(page().getByRole("radio", { name: "Shows on an event" }));
    const event = rowOf("From the event:");
    expect(event.getByTitle("Insert {username}")).toBeVisible();
    expect(event.queryByTitle("Insert {likes}")).toBeNull();
    expect(rowOf("LIVE numbers:").queryByTitle("Insert {username}")).toBeNull();

    // Like's come from every viewer: nothing of the event's to say
    const trigger = page().getByRole("group", { name: "Trigger" });
    await user.click(within(trigger).getByText("Follow"));
    await user.click(inList(trigger, "Like")!);
    expect(page().getByText("This event has no variables.")).toBeVisible();
  });

  it("lists only the variables the row's platform fills", async () => {
    const element = text({
      text: "Thanks",
      when: "event",
      trigger: TriggerSchema.parse({
        type: TOKIO_EVENTS.SUBSCRIBE,
        gifts: [],
        platform: "kick",
      }),
    });
    const { user } = await open(scene(element));
    await user.click(row(/^Thanks/));

    // Kick's subs carry no message
    const event = within(page().getByText("From the event:").closest("p")!);
    expect(event.getByTitle("Insert {username}")).toBeVisible();
    expect(event.queryByTitle("Insert {comment}")).toBeNull();
  });

  describe("both views", () => {
    // A shape in portrait, its landscape box elsewhere
    const shape = () =>
      elementOf("shape", {
        x: 100,
        y: 200,
        width: 300,
        height: 100,
        other: otherBox({ x: 500, y: 300, width: 300, height: 100 }),
      });
    const width = () =>
      canvas().querySelector<HTMLElement>(".studio-canvas")!.style.width;

    it("lays out the other view by the rule when Both is picked, and shows it", async () => {
      const { user } = await open(
        scene(elementOf("shape", { x: 100, y: 200, width: 300, height: 100 })),
      );
      expect(page().getByText(/^Both adds a 1920 × 1080 view/)).toBeVisible();

      await user.click(page().getByRole("radio", { name: /^Both/ }));

      // In the left and top thirds: the same gaps to the left and top edges
      await waitFor(() => expect(lastSave()?.both_views).toBe(true));
      expect(savedElement()?.other).toEqual(
        otherBox({ x: 100, y: 200, width: 300, height: 100 }),
      );
      expect(savedGroup(0)?.other).toEqual({
        rotation: 0,
        flip_x: false,
        flip_y: false,
        hidden: false,
      });
      expect(viewTab("Landscape")).toHaveAttribute("aria-selected", "true");
      expect(width()).toBe("1920px");
      expect(
        page().getByText(/^Position, size and hiding are per view/),
      ).toBeVisible();

      await user.click(field("Landscape URL").getByRole("button"));
      expect(await navigator.clipboard.readText()).toBe(
        `http://tokio-app.local:37891/studio/${ID}/?view=landscape`,
      );
      await user.click(field("Portrait URL").getByRole("button"));
      expect(await navigator.clipboard.readText()).toBe(
        `http://tokio-app.local:37891/studio/${ID}/?view=portrait`,
      );
    });

    it("changes only the shown view's box, and undoes without switching views", async () => {
      const { user } = await open(both(scene(shape())));
      expect(viewTab("Portrait")).toHaveAttribute("aria-selected", "true");

      await user.click(viewTab("Landscape"));
      expect(width()).toBe("1920px");
      await user.click(row(/^Rectangle/));
      const x = field("X").getByRole("spinbutton");
      expect(x).toHaveValue(500);
      await user.clear(x);
      await user.type(x, "600");
      await waitFor(() => expect(savedElement()?.other?.x).toBe(600));
      expect(savedElement()?.x).toBe(100);

      await user.click(viewTab("Portrait"));
      expect(field("X").getByRole("spinbutton")).toHaveValue(100);
      await studio(lastSave()!);
      await user.click(undo());
      await waitFor(() => expect(savedElement()?.other?.x).toBe(500));
      expect(viewTab("Portrait")).toHaveAttribute("aria-selected", "true");
    });

    it("keeps the picked view's layout when one canvas is picked, and Undo brings both back", async () => {
      const { user } = await open(both(scene(shape())));
      await user.click(viewTab("Landscape"));

      await user.click(
        field("Canvas").getByRole("radio", { name: /^Landscape/ }),
      );
      await waitFor(() => expect(lastSave()?.both_views).toBe(false));
      expect(lastSave()?.size).toBe("landscape");
      expect(savedElement()).toMatchObject({ x: 500, y: 300, other: null });
      expect(savedGroup(0)?.other).toBeNull();
      expect(page().queryByRole("tab")).toBeNull();
      expect(
        page().getByText("1920 × 1080", { selector: "[class*=canvas_size]" }),
      ).toBeVisible();

      await studio(lastSave()!);
      await user.click(undo());
      await waitFor(() => expect(lastSave()?.both_views).toBe(true));
      expect(lastSave()?.size).toBe("portrait");
      expect(savedElement()).toMatchObject({ x: 100, other: { x: 500 } });
    });

    it("picks the view that plays the sound, once there are two", async () => {
      const web = elementOf("overlay", {
        source: { type: "url", url: "https://example.com/" },
      });
      const { user } = await open(scene(shape()));
      expect(
        page().queryByRole("group", { name: "Sound plays in" }),
      ).toBeNull();

      await studio(both(scene(shape(), web)));
      const sound = (name: string) =>
        field("Sound plays in").getByRole("radio", { name });
      const webPages = () =>
        page().queryByText("Web pages play theirs in both.");
      expect(sound("Both")).toBeChecked();
      expect(webPages()).toBeNull();

      // Its own setting, not the shown view's
      await user.click(viewTab("Landscape"));
      await user.click(sound("Portrait"));
      await waitFor(() =>
        expect(lastSave()).toMatchObject({
          size: "portrait",
          sound_view: "portrait",
        }),
      );
      expect(webPages()).toBeVisible();
    });

    it("copies the shown view's URL from the header", async () => {
      const { user } = await open(both(scene(shape())));

      await user.click(page().getAllByTitle("Copy the portrait URL")[0]);
      expect(await navigator.clipboard.readText()).toBe(
        `http://tokio-app.local:37891/studio/${ID}/?view=portrait`,
      );
      await user.click(viewTab("Landscape"));
      await user.click(page().getAllByTitle("Copy the landscape URL")[0]);
      expect(await navigator.clipboard.readText()).toBe(
        `http://tokio-app.local:37891/studio/${ID}/?view=landscape`,
      );
    });

    it("hides an element in the shown view only", async () => {
      const element = shape();
      const { user } = await open(both(scene(element)));
      await user.click(viewTab("Landscape"));

      await user.click(
        rowOf(/^Rectangle/).getByRole("button", { name: "Hide in landscape" }),
      );
      await waitFor(() => expect(savedElement()?.other?.hidden).toBe(true));
      expect(savedElement()?.hidden).toBe(false);
      expect(drawn(element.id)).toBeNull();

      await user.click(viewTab("Portrait"));
      expect(drawn(element.id)).not.toBeNull();
      expect(
        rowOf(/^Rectangle/).getByRole("button", { name: "Hide in portrait" }),
      ).toHaveAttribute("aria-pressed", "false");
    });

    it("places and hides a sound per view, its Test and its group's box the shown view's", async () => {
      const boom = { name: "Boom", file: "boom.mp3", start: 0, end: null };
      const sound = (label: string, x: number, y: number, other: object) =>
        elementOf("sound", {
          ...{ label, sound: boom, when: "event", x, y },
          ...{ width: 160, height: 160 },
          other: otherBox({ width: 160, height: 160, ...other }),
        });
      const box = shape();
      // Beep is hidden in landscape, Bell shows in both
      const beep = sound("Beep", 700, 1500, { x: 1600, y: 600, hidden: true });
      const bell = sound("Bell", 900, 1700, { x: 1600, y: 800 });
      const { user } = await open(both(scene(box, beep, bell)));
      const frame = () =>
        drawn(box.id).closest<HTMLElement>(".studio-group")!.style;
      const at = (id: string) => [drawn(id).style.left, drawn(id).style.top];
      const testButton = () => page().getByRole("button", { name: "Test" });

      // The group's box is the shape's alone, the sounds placed inside it
      expect([frame().left, frame().top, frame().width]).toEqual([
        "100px",
        "200px",
        "300px",
      ]);
      expect(at(beep.id)).toEqual(["600px", "1300px"]);
      await user.click(row(/^Beep/));
      expect(testButton()).toBeEnabled();

      await user.click(viewTab("Landscape"));
      expect([frame().left, frame().top, frame().width]).toEqual([
        "500px",
        "300px",
        "300px",
      ]);
      expect(drawn(beep.id)).toBeNull();
      expect(at(bell.id)).toEqual(["1100px", "500px"]);
      expect(testButton()).toBeDisabled();

      await user.click(row(/^Bell/));
      await user.click(testButton());
      expect(sent(APP_EVENTS.TEST_STUDIO_OVERLAY)).toEqual([
        { id: ID, item: bell.id, spoken: [] },
      ]);
    });

    it("keeps each view's guides", async () => {
      const { user } = await open(
        both({
          ...scene(shape()),
          rulers: true,
          guides: { x: [200], y: [], locked: false },
          other_guides: { x: [1000], y: [], locked: false },
        }),
      );
      const vertical = () =>
        within(page().getByRole("group", { name: "Guides" })).getByRole(
          "spinbutton",
          { name: "Vertical guide 1" },
        );
      expect(vertical()).toHaveValue(200);

      await user.click(viewTab("Landscape"));
      expect(vertical()).toHaveValue(1000);
      await user.clear(vertical());
      await user.type(vertical(), "1100");
      await waitFor(() => expect(lastSave()?.other_guides.x).toEqual([1100]));
      expect(lastSave()?.guides.x).toEqual([200]);
    });

    it("adds an element in the middle of the shown view, and lays out the other", async () => {
      const { user } = await open(both(scene(shape())));
      await user.click(viewTab("Landscape"));

      await user.click(addMenu());
      await user.click(addItems().getByRole("button", { name: "Shape" }));
      // On its own, in front
      await waitFor(() => expect(lastSave()?.items).toHaveLength(2));
      const added = lastSave()!.items[1];
      if (added.kind !== "shape") throw new Error(`added a ${added.kind}`);
      expect(added.other!.x + added.other!.width / 2).toBe(960);
      expect(added.other!.y + added.other!.height / 2).toBe(540);
      // The middle third keeps its center's share: 50% stays 50%
      expect(added.x + added.width / 2).toBe(540);
    });

    it("nudges only the shown view's box with StrictMode's double updates", async () => {
      const { user } = await open(both(scene(shape())), {
        reactStrictMode: true,
      });
      await user.click(viewTab("Landscape"));
      await user.click(row(/^Rectangle/));
      canvas().focus();
      await user.keyboard("{ArrowRight}");

      await waitFor(() => expect(savedElement()?.other?.x).toBe(501));
      expect(savedElement()?.x).toBe(100);
    });

    it("grows a text's box in both views when its size changes", async () => {
      const words = text({
        text: "Hello",
        align: "center",
        x: 100,
        y: 200,
        width: 300,
        height: 100,
        other: otherBox({ x: 0, y: 0, width: 500, height: 100 }),
      });
      const { user } = await open(both(scene(words)));
      await user.click(row(/^Hello/));
      sized();
      // At half size on screen: its longest word 200 px, its lines 120 px
      // tall at any width
      const shown = drawn(words.id).querySelector<HTMLElement>(".studio-text")!;
      vi.spyOn(shown, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 200, 60),
      );
      vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 200, 120),
      );

      const size = field("Size").getByRole("spinbutton");
      await user.clear(size);
      await user.type(size, "200");
      await waitFor(() =>
        expect(savedElement()).toMatchObject({
          size: 200,
          x: 50,
          y: 130,
          width: 400,
          height: 240,
          // Already wider than its longest word
          other: { x: 0, y: -70, width: 500, height: 240 },
        }),
      );
    });
  });
});
