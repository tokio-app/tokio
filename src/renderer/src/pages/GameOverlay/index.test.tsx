import { gamePictureURL } from "@/common/games/pictures";
import { GameAction, GamesOverlay, GamesOverlaySchema } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, TOKIO_EVENTS } from "@/common/types";
import { createAction, defaultProfile } from "@/common/util";
import studio from "@/pages/StudioEditor/studioeditor.module.css";
import { gift, mediaFile, profileReply } from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { inList } from "@test/queries";
import { renderApp } from "@test/render";
import {
  act,
  createEvent,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TNT = mediaFile("TNT");
const CREEPER = mediaFile("Creeper");
const { trigger, overlay: fresh } = createAction("bedrock");
// Without Tokio's own picture, as on the actions saved before them
const overlay = { ...fresh, picture: null };

const action = (id: string, patch: Partial<GameAction> = {}): GameAction => ({
  ...createAction("bedrock"),
  overlay,
  id,
  ...patch,
});
// On a follow, with a name of its own on the overlay
const named = (
  id: string,
  name: string,
  column = 1,
  patch: Partial<GameAction> = {},
) => action(id, { overlay: { ...overlay, name, column }, ...patch });
const gifted: GameAction["trigger"] = {
  ...trigger,
  type: TOKIO_EVENTS.GIFT,
  gifts: [5655],
};

async function open(
  actions: GameAction[],
  look: Partial<GamesOverlay> = {},
  game: "minecraft" | "playrooms" = "minecraft",
) {
  const app = await renderApp(`/games/${game}/overlay`, {
    user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
  });
  await send(
    APP_EVENTS_RESPONSE.GET_PROFILE,
    profileReply((p) => {
      p.games.actions = actions;
      if (game === "minecraft") Object.assign(p.games.overlay, look);
      else p.games.looks[game] = GamesOverlaySchema.parse(look);
    }),
  );
  await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(5655, "Rose")] });
  return app;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const saves = () =>
  sent(APP_EVENTS.UPDATE_GAMES_SETTINGS).map(({ settings }) => settings);
// Every action as last saved, in order, with its column
const savedPlaces = () =>
  saves()
    .at(-1)!
    .actions.map((a) => `${a.id}:${a.overlay.column}`);
const savedItem = (id: string) =>
  saves()
    .at(-1)!
    .actions.find((a) => a.id === id)!.overlay;

const page = () => within(screen.getByRole("main"));
// One of the side panels, by its title
const panel = (title: string) =>
  page().getByRole("heading", { level: 3, name: title }).parentElement!
    .parentElement!;
const looking = () => page().queryByRole("heading", { level: 3, name: "Look" });

// The list's rows, by their action's id
const row = (id: string) =>
  panel("Actions").querySelector<HTMLElement>(`[data-action="${id}"]`)!;
const grip = (id: string) =>
  within(row(id)).getByRole("button", {
    name: "Drag to reorder, or use the arrow keys",
  });
const eye = (id: string) =>
  within(row(id)).getByRole("button", { name: "Hide from the overlay" });
const pick = (id: string) =>
  row(id).querySelector<HTMLElement>("button[aria-pressed]")!;
// The list's ids, by column
const columns = () => [...panel("Actions").querySelectorAll("section")];
const listed = () =>
  columns().map((column) =>
    [...column.querySelectorAll<HTMLElement>("[data-action]")].map(
      (li) => li.dataset.action,
    ),
  );

const stage = () => page().getByRole("group", { name: "Overlay preview" });
const onStage = (name: string) => within(stage()).getByRole("button", { name });
// Each row's texts on the stage: its event's, then its name
const stageTexts = () =>
  [...stage().querySelectorAll(".games-row")].map((li) =>
    [...li.querySelectorAll(".games-text")].map((text) => text.textContent),
  );

const nameField = () => page().getByRole("textbox", { name: "Name" });
const eventField = () => page().queryByRole("textbox", { name: "Event text" });
const showBox = () =>
  page().getByRole("checkbox", { name: "Show on the overlay" });
const testButton = () => page().getByRole("button", { name: "Test" });
// The first "Text" is where the texts go, the second their color
const choice = (label: string, name: string) =>
  within(page().getAllByRole("group", { name: label })[0]).getByRole("radio", {
    name,
  });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GameOverlay", () => {
  it("opens from the game's page, and goes back to it", async () => {
    const { user, router } = await renderApp("/games/peak", {
      user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
    });
    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.games.actions = [{ ...createAction("peak"), id: "k1" }];
      }),
    );

    await user.click(page().getByRole("button", { name: "Edit overlay" }));
    await user.click(
      await page().findByRole("button", { name: "Back to PEAK" }),
    );
    expect(await page().findByRole("heading", { name: "PEAK" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/games/peak");
  });

  // Both pages edit the same settings, each from what main holds
  it("sends a change made right before leaving, then the next page asks for it", async () => {
    const { user } = await open([named("a1", "TNT")]);
    const asked = (from: number) =>
      sentEvents()
        .slice(from)
        .filter((event) =>
          [APP_EVENTS.UPDATE_GAMES_SETTINGS, APP_EVENTS.GET_PROFILE].includes(
            event,
          ),
        );
    const inOrder = [APP_EVENTS.UPDATE_GAMES_SETTINGS, APP_EVENTS.GET_PROFILE];

    let from = sentEvents().length;
    await user.click(eye("a1"));
    await user.click(page().getByRole("button", { name: "Back to Minecraft" }));
    await page().findByRole("button", { name: "Edit overlay" });
    expect(asked(from)).toEqual(inOrder);
    expect(savedItem("a1").show).toBe(false);

    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.games.actions = [named("a1", "TNT")];
      }),
    );
    from = sentEvents().length;
    await user.click(page().getByRole("button", { name: "Add action" }));
    await user.click(
      screen.getByRole("button", { name: "Start from scratch" }),
    );
    await user.click(page().getByRole("button", { name: "Edit overlay" }));
    await page().findByRole("button", { name: "Back to Minecraft" });
    expect(asked(from)).toEqual(inOrder);
    expect(saves().at(-1)!.actions).toHaveLength(2);
  });

  it.each(["runner", "tetris"])(
    "goes back to the cards for a game Tokio hides or lacks: %s",
    async (game) => {
      const { router } = await renderApp(`/games/${game}/overlay`);

      expect(
        await screen.findByRole("link", { name: "Minecraft" }),
      ).toBeVisible();
      expect(router.state.location.pathname).toBe("/games");
    },
  );

  it("says when there are no actions", async () => {
    await open([named("p1", "Wall", 1, { edition: "playrooms" })]);

    expect(
      page().getByText("Add an action to put it on the overlay."),
    ).toBeInTheDocument();
    expect(
      page().getByRole("button", { name: "Light up the next action" }),
    ).toBeDisabled();
    expect(looking()).toBeNull();
  });

  it("lists the game's actions by column, each with what it shows", async () => {
    await open(
      [
        action("a1", { trigger: gifted }),
        named("p1", "Wall", 1, { edition: "playrooms" }),
        action("a2", {
          enabled: false,
          overlay: { ...overlay, image: TNT, name: "Boom", column: 2 },
        }),
        // Past the last column, it shows in it. A command makes nothing to
        // name.
        action("a3", {
          steps: [{ type: "command", command: "say hi" }],
          overlay: { ...overlay, show: false, column: 4 },
        }),
      ],
      { columns: 2 },
    );

    expect(listed()).toEqual([["a1"], ["a2", "a3"]]);
    expect(pick("a1")).toHaveAccessibleName("Zombie Rose");
    // A disabled action never runs, so it isn't on the overlay
    expect(pick("a2")).toHaveAccessibleName("Boom Off in Actions");
    expect(pick("a3")).toHaveAccessibleName("No name Follow");
    expect(["a1", "a2"].map((id) => row(id).querySelector("img")!.src)).toEqual(
      [
        "https://example.com/rose.png",
        "tokio-media:///games/minecraft/tnt.png",
      ],
    );
    expect(
      ["a1", "a2", "a3"].map((id) => eye(id).getAttribute("aria-pressed")),
    ).toEqual(["false", "false", "true"]);
    expect(
      ["a1", "a2", "a3"].filter((id) =>
        row(id).classList.contains(studio.element_hidden),
      ),
    ).toEqual(["a2", "a3"]);
  });

  it("opens on the look, and edits the action picked in the list or on the stage", async () => {
    const { user } = await open([named("a1", "TNT"), named("a2", "Creeper")]);
    expect(looking()).toBeInTheDocument();

    await user.click(pick("a1"));
    expect(looking()).toBeNull();
    expect(nameField()).toHaveValue("TNT");
    expect(onStage("Follow: TNT")).toHaveAttribute("aria-pressed", "true");

    await user.click(onStage("Follow: Creeper"));
    expect(nameField()).toHaveValue("Creeper");
    expect(
      ["a1", "a2"].map((id) => pick(id).getAttribute("aria-pressed")),
    ).toEqual(["false", "true"]);
  });

  it("names an action on any chat message by its trigger", async () => {
    const { user } = await open([
      named("a1", "TNT", 1, {
        trigger: { ...trigger, type: TOKIO_EVENTS.CHAT, keyword: "" },
      }),
    ]);

    expect(pick("a1")).toHaveAccessibleName("TNT Chat");
    await user.click(onStage("Chat: TNT"));
    expect(
      page().getByRole("heading", { level: 3, name: "Chat" }),
    ).toBeVisible();
    // The overlay itself shows no text
    expect(stageTexts()).toEqual([["TNT"]]);
  });

  it("goes back to the look, its settings' focus going to the action's row", async () => {
    const { user } = await open([named("a1", "TNT")]);

    await user.click(pick("a1"));
    await user.click(page().getByRole("button", { name: "Close" }));
    expect(looking()).toBeInTheDocument();
    expect(pick("a1")).toHaveFocus();

    await user.click(pick("a1"));
    await user.type(nameField(), "!{Escape}");
    expect(looking()).toBeInTheDocument();
    expect(pick("a1")).toHaveFocus();

    // Past the rows, in the list and on the stage
    for (const past of [() => columns()[0], stage]) {
      await user.click(pick("a1"));
      expect(looking()).toBeNull();
      await user.click(past());
      expect(looking()).toBeInTheDocument();
    }
  });

  it("saves an action's texts, and shows them on the stage", async () => {
    const { user } = await open([
      action("a1", {
        trigger: { ...trigger, type: TOKIO_EVENTS.CHAT, keyword: "tnt" },
      }),
      action("a2", { trigger: gifted }),
    ]);
    // Until typed, the event's own and what the steps make
    expect(stageTexts()).toEqual([
      ["“tnt”", "Zombie"],
      ["Rose", "Zombie"],
    ]);

    await user.click(pick("a1"));
    expect(nameField()).toHaveAttribute("placeholder", "Zombie");
    expect(eventField()).toHaveAttribute("placeholder", "“tnt”");
    await user.type(nameField(), "Boom");
    await user.type(eventField()!, "Tap tap");
    expect(stageTexts()[0]).toEqual(["Tap tap", "Boom"]);

    // A gift's picture says what it is
    await user.click(pick("a2"));
    expect(eventField()).toBeNull();

    await wait(300);
    expect(
      saves()
        .at(-1)!
        .actions.map((a) => a.overlay),
    ).toEqual([
      {
        show: true,
        image: null,
        picture: null,
        event: "Tap tap",
        name: "Boom",
        column: 1,
      },
      {
        show: true,
        image: null,
        picture: null,
        event: "",
        name: "",
        column: 1,
      },
    ]);
  });

  it("asks for a picture or a name when the steps make none", async () => {
    const { user } = await open([
      action("a1", { steps: [{ type: "command", command: "say hi" }] }),
    ]);
    const note = () =>
      page().queryByText("Pick a picture or type a name to show it.");

    await user.click(pick("a1"));
    expect(note()).toBeInTheDocument();
    expect(nameField()).toHaveAttribute("placeholder", "No name");
    // Nothing of it to light
    expect(testButton()).toBeDisabled();

    await user.type(nameField(), "Hi");
    expect(note()).toBeNull();
    expect(testButton()).toBeEnabled();
  });

  it("hides an action from its row or its settings", async () => {
    const { user } = await open([named("a1", "TNT"), named("a2", "Creeper")]);
    await user.click(pick("a1"));

    await user.click(eye("a1"));
    expect(showBox()).not.toBeChecked();
    expect(stageTexts()).toEqual([["Follow", "Creeper"]]);
    await wait(300);
    expect(savedItem("a1").show).toBe(false);

    await user.click(showBox());
    expect(eye("a1")).toHaveAttribute("aria-pressed", "false");
    expect(stageTexts()).toHaveLength(2);
  });

  it("lights the picked action's row with its own Test, here and on stream", async () => {
    const { user } = await open([named("a1", "TNT"), named("a2", "Creeper")]);

    await user.click(pick("a2"));
    await user.click(testButton());

    expect(sent(APP_EVENTS.TEST_GAMES_OVERLAY)).toEqual([{ id: "a2" }]);
    expect(
      [...stage().querySelectorAll(".games-lit .games-name")].map(
        (name) => name.textContent,
      ),
    ).toEqual(["Creeper"]);
  });

  describe("One at a time", () => {
    const current = () =>
      stage().querySelector(".games-current .games-name")?.textContent;

    it("stays on the picked action, then goes on", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie")],
        { layout: "carousel" },
      );
      expect(current()).toBe("TNT");

      await user.click(pick("a3"));
      expect(current()).toBe("Zombie");
      await wait(10_000);
      expect(current()).toBe("Zombie");

      await user.keyboard("{Escape}");
      await wait(3000);
      expect(current()).toBe("TNT");
    });

    it("shows the picked action once the overlay does", async () => {
      const { user } = await open(
        [
          named("a1", "TNT"),
          named("a2", "Creeper", 1, {
            overlay: { ...overlay, name: "Creeper", show: false },
          }),
          named("a3", "", 1, { steps: [{ type: "command", command: "say" }] }),
        ],
        { layout: "carousel" },
      );

      await user.click(pick("a2"));
      expect(current()).toBe("TNT");
      await user.click(showBox());
      expect(current()).toBe("Creeper");

      // Nor does one with no picture show until it's named
      await user.click(pick("a3"));
      await user.type(nameField(), "Boom");
      expect(current()).toBe("Boom");
      await wait(10_000);
      expect(current()).toBe("Boom");
    });

    it("follows the picked action to another column", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie", 2)],
        { layout: "carousel", columns: 2 },
      );
      const shown = () =>
        [...stage().querySelectorAll(".games-current .games-name")].map(
          (name) => name.textContent,
        );
      await user.click(pick("a2"));
      expect(shown()).toEqual(["Creeper", "Zombie"]);

      await user.click(page().getByRole("combobox", { name: "Column" }));
      await user.click(inList(screen.getByRole("main"), "Column 2")!);
      expect(shown()).toEqual(["TNT", "Creeper"]);
    });

    it("goes back to the picked action after a Test lit another", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie")],
        { layout: "carousel" },
      );
      await user.click(pick("a3"));

      await user.click(
        page().getByRole("button", { name: "Light up the next action" }),
      );
      expect(current()).toBe("TNT");
      await wait(3000);
      expect(current()).toBe("Zombie");
      await wait(10_000);
      expect(current()).toBe("Zombie");
    });

    it("stays on the row it shows when one before it is hidden", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie")],
        { layout: "carousel" },
      );
      await wait(3000);
      await wait(3000);
      expect(current()).toBe("Zombie");

      await user.click(eye("a1"));

      expect(stageTexts()).toHaveLength(2);
      expect(current()).toBe("Zombie");
    });
  });

  describe("Order", () => {
    const dataTransfer = { setDragImage: vi.fn() };
    // Holds a row over another's upper half or its lower one, or a column
    const hold = (id: string, on: Element, lower = false) => {
      fireEvent.dragStart(grip(id), { dataTransfer });
      // jsdom has no DragEvent, so the pointer's height goes on by hand
      const over = createEvent.dragOver(on, { dataTransfer });
      Object.defineProperty(over, "clientY", { value: lower ? 1 : 0 });
      fireEvent(on, over);
    };
    const drop = async (id: string, on: Element, lower?: boolean) => {
      hold(id, on, lower);
      fireEvent.drop(on, { dataTransfer });
      fireEvent.dragEnd(grip(id), { dataTransfer });
      await wait(300);
    };

    it("moves a row by its grip in its column", async () => {
      await open([
        named("a1", "TNT"),
        named("p1", "Wall", 1, { edition: "playrooms" }),
        named("a2", "Creeper"),
        named("a3", "Zombie"),
      ]);

      // Files or text dragged over the list aren't taken
      expect(fireEvent.dragOver(row("a1"), { dataTransfer })).toBe(true);

      hold("a3", row("a1"));
      expect(dataTransfer.setDragImage).toHaveBeenCalledWith(
        row("a3"),
        expect.any(Number),
        expect.any(Number),
      );
      expect(row("a3")).toHaveClass(studio.layer_dragged);
      expect(row("a1")).toHaveClass(studio.layer_before);
      // A drop where it is moves nothing, so no line says it would
      hold("a3", row("a2"), true);
      expect(
        panel("Actions").querySelector(
          `.${studio.layer_before}, .${studio.layer_after}`,
        ),
      ).toBeNull();

      await drop("a3", row("a1"));
      expect(savedPlaces()).toEqual(["a3:1", "a1:1", "p1:1", "a2:1"]);
      expect(stageTexts().map(([, name]) => name)).toEqual([
        "Zombie",
        "TNT",
        "Creeper",
      ]);
      expect(row("a3")).not.toHaveClass(studio.layer_dragged);

      // The lower half of the last one: after it, past the other game's
      await drop("a3", row("a2"), true);
      expect(savedPlaces()).toEqual(["a1:1", "p1:1", "a2:1", "a3:1"]);
    });

    it("drags a row into another column, an empty one too", async () => {
      await open([named("a1", "TNT"), named("a2", "Creeper", 2)], {
        columns: 3,
      });
      expect(page().getByText("Drag an action here")).toBeInTheDocument();

      await drop("a1", row("a2"));
      expect(listed()).toEqual([[], ["a1", "a2"], []]);
      expect(savedPlaces()).toEqual(["a1:2", "a2:2"]);

      // Past a column's rows, it's last there
      await drop("a1", columns()[1]);
      expect(listed()).toEqual([[], ["a2", "a1"], []]);

      await drop("a2", columns()[2]);
      expect(listed()).toEqual([[], ["a1"], ["a2"]]);
      expect(savedPlaces()).toEqual(["a2:3", "a1:2"]);
    });

    it("keeps a drag whose column an AI takes away", async () => {
      const actions = [named("a1", "TNT"), named("a2", "Creeper", 3)];
      await open(actions, { columns: 3 });
      hold("a1", columns()[2]);

      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.games.actions = actions;
          p.games.overlay.columns = 2;
        }),
      );

      expect(listed()).toEqual([["a1"], ["a2"]]);
      await drop("a1", row("a2"));
      expect(savedPlaces()).toEqual(["a1:2", "a2:3"]);
    });

    it("moves a row with the arrows on its grip, past its column's ends into the next", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie", 2)],
        { columns: 2 },
      );
      const press = async (keys: string) => {
        await user.keyboard(keys);
        await wait(300);
        // A row that moves would drop it
        expect(grip("a1")).toHaveFocus();
        return listed();
      };
      act(() => grip("a1").focus());

      expect(await press("{ArrowDown}")).toEqual([["a2", "a1"], ["a3"]]);
      expect(await press("{ArrowDown}")).toEqual([["a2"], ["a1", "a3"]]);
      expect(savedPlaces()).toEqual(["a2:1", "a1:2", "a3:2"]);
      expect(await press("{ArrowDown}{ArrowDown}")).toEqual([
        ["a2"],
        ["a3", "a1"],
      ]);
      expect(await press("{ArrowUp}{ArrowUp}")).toEqual([["a2", "a1"], ["a3"]]);
      expect(await press("{ArrowUp}{ArrowUp}")).toEqual([["a1", "a2"], ["a3"]]);
    });

    it("moves an action to another column from its settings", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie", 2)],
        { columns: 2 },
      );
      const setColumn = async (name: string) => {
        const field = page().getByRole("combobox", { name: "Column" });
        await user.click(field);
        await user.click(inList(screen.getByRole("main"), name)!);
        await wait(300);
      };
      await user.click(pick("a1"));

      // Its own again leaves it first there
      await setColumn("Column 1");
      expect(listed()).toEqual([["a1", "a2"], ["a3"]]);
      expect(saves()).toEqual([]);

      await setColumn("Column 2");
      expect(listed()).toEqual([["a2"], ["a3", "a1"]]);
      expect(savedPlaces()).toEqual(["a2:1", "a3:2", "a1:2"]);
    });

    it("goes through the rows with the arrows, column to column", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("a2", "Creeper", 2)],
        { columns: 2 },
      );
      await user.click(pick("a1"));

      await user.keyboard("{ArrowUp}{ArrowDown}");
      expect(pick("a2")).toHaveFocus();
      expect(nameField()).toHaveValue("Creeper");
      await user.keyboard("{ArrowDown}{ArrowUp}");
      expect(pick("a1")).toHaveFocus();
      expect(nameField()).toHaveValue("TNT");
    });
  });

  describe("Look", () => {
    it("saves the look, and shows it on the stage", async () => {
      vi.stubGlobal("queryLocalFonts", async () => [{ family: "Minecrafter" }]);
      const { user } = await open([
        action("a1", { overlay: { ...overlay, image: TNT } }),
      ]);
      const fontsNote = () =>
        page().queryByText(/install the font there too\.$/);
      expect(fontsNote()).toBeNull();

      await user.click(choice("Layout", "One at a time"));
      await user.click(choice("Text", "Below"));
      await user.click(choice("Event pictures", "Large"));
      await user.click(choice("Counts", "Medium"));
      await user.click(
        within(page().getByRole("group", { name: "Font" })).getByRole("button"),
      );
      await user.click(
        await screen.findByRole("button", { name: "Minecrafter" }),
      );
      await wait(300);

      expect(saves().at(-1)!.overlay).toEqual({
        ...defaultProfile.games.overlay,
        layout: "carousel",
        text_below: true,
        event_size: "large",
        count_size: "medium",
        font: "Minecrafter",
      });
      const games = stage().querySelector<HTMLElement>(".games")!;
      expect(games).toHaveClass(
        "games-carousel",
        "games-text-below",
        "games-event-large",
        "games-count-medium",
      );
      expect(games.style.fontFamily).toBe(
        '"Minecrafter", "Archivo Variable", sans-serif',
      );
      expect(games.style.getPropertyValue("--games-accent")).toBe(
        defaultProfile.games.overlay.accent_color,
      );
      // Only a font picked on this PC may lack on the streaming one
      expect(fontsNote()).toBeInTheDocument();

      await user.click(choice("Text", "Pictures only"));
      expect(games).toHaveClass("games-pictures-only");
      expect(games).not.toHaveClass("games-text-below");
    });

    it("puts the event's picture on the action's with Sticker, which has no arrow", async () => {
      const { user } = await open([
        action("a1", { overlay: { ...overlay, image: TNT } }),
        named("a2", "Zombie"),
      ]);
      const arrowColor = () => page().queryByRole("group", { name: "Arrow" });
      const games = () => stage().querySelector<HTMLElement>(".games")!;
      expect(arrowColor()).toBeInTheDocument();
      expect(games().style.getPropertyValue("--games-arrow")).toBe(
        defaultProfile.games.overlay.arrow_color,
      );

      await user.click(choice("Format", "Sticker"));
      await wait(300);

      expect(saves().at(-1)!.overlay.format).toBe("sticker");
      expect(games()).toHaveClass("games-sticker");
      // Without the action's picture, the event's takes its place
      expect(
        [...stage().querySelectorAll(".games-row")].map((li) =>
          li.classList.contains("has-result-picture"),
        ),
      ).toEqual([true, false]);
      expect(arrowColor()).toBeNull();
    });

    it("splits the overlay into columns, each with its URL to copy, or rows with Horizontal", async () => {
      const { user } = await open([
        named("a1", "TNT"),
        named("a2", "Creeper", 2),
      ]);
      const copied = async (title: string) => {
        await user.click(page().getByTitle(title));
        return navigator.clipboard.readText();
      };
      // The list, by the name each part has on the stage
      const parts = (word: string) =>
        [1, 2].map((n) =>
          within(stage()).queryByText(`${word} ${n}`, { selector: "span" }),
        );
      const url = "http://tokio-app.local:37891/games/minecraft/";
      expect(await copied("Copy the overlay's URL")).toBe(url);
      expect(listed()).toEqual([["a1", "a2"]]);
      expect(parts("Column")).toEqual([null, null]);

      await user.click(choice("Columns", "2"));
      expect(page().queryByTitle("Copy the overlay's URL")).toBeNull();
      expect(await copied("Copy column 2's URL")).toBe(`${url}2/`);
      expect(listed()).toEqual([["a1"], ["a2"]]);
      expect(parts("Column")).not.toContain(null);

      await user.click(choice("Layout", "Horizontal"));
      await wait(300);
      expect(saves().at(-1)!.overlay).toMatchObject({
        layout: "horizontal",
        columns: 2,
      });
      expect(page().queryByRole("group", { name: "Columns" })).toBeNull();
      expect(choice("Rows", "2")).toBeChecked();
      expect(await copied("Copy row 1's URL")).toBe(`${url}1/`);
      expect(parts("Row")).not.toContain(null);
      await user.click(pick("a2"));
      expect(page().getByRole("combobox", { name: "Row" })).toHaveTextContent(
        "Row 2",
      );
    });

    it("saves another game's look in its own place, leaving Minecraft's", async () => {
      const { user } = await open(
        [named("a1", "TNT"), named("p1", "Wall", 1, { edition: "playrooms" })],
        {},
        "playrooms",
      );
      expect(listed()).toEqual([["p1"]]);

      await user.click(choice("Format", "Sticker"));
      await wait(300);

      const saved = saves().at(-1)!;
      expect(saved.looks.playrooms?.format).toBe("sticker");
      expect(saved.overlay.format).toBe("arrow");
      expect(stage().querySelector(".games")).toHaveClass("games-sticker");
    });
  });

  describe("Pictures", () => {
    const picture = () =>
      within(page().getByRole("group", { name: "Picture" })).getByRole(
        "button",
      );
    const browse = () =>
      screen.getByRole("button", { name: "Browse files..." });
    const done = () => screen.getByRole("button", { name: "Done" });
    const answer = (id: string, request: number, file = TNT) =>
      send(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE, {
        success: true,
        id,
        request,
        picture: file,
      });
    const requests = () =>
      sent(APP_EVENTS.IMPORT_MINECRAFT_PICTURE).map(({ request }) => request);

    it("picks one from the library", async () => {
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));

      await user.click(picture());
      const picker = screen.getByRole("dialog", { name: "Select a picture" });
      expect(sent(APP_EVENTS.GET_MINECRAFT_PICTURES)).toHaveLength(1);
      await send(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: true,
        data: [TNT, CREEPER],
      });
      await user.click(within(picker).getByRole("button", { name: "Creeper" }));
      await wait(300);
      expect(savedItem("a1").image).toEqual(CREEPER);
      // Marked, and still open
      expect(
        within(picker).getByRole("button", { current: true }),
      ).toHaveAccessibleName("Creeper");

      await user.click(within(picker).getByRole("button", { name: "Clear" }));
      await wait(300);
      expect(savedItem("a1").image).toBeNull();

      await user.click(done());
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(picture()).toHaveTextContent("Pick a picture");

      // Escape closes it, not the action's settings
      await user.click(picture());
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(picture()).toHaveFocus();
    });

    it("picks one of Tokio's, which a library picture covers and Clear takes off", async () => {
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));
      await user.click(picture());
      const picker = within(
        screen.getByRole("dialog", { name: "Select a picture" }),
      );
      await send(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: true,
        data: [TNT],
      });

      // Named as the action it's for, without its count
      await user.click(picker.getByRole("button", { name: "Lightning bolt" }));
      await wait(300);
      expect(savedItem("a1")).toMatchObject({ picture: "bolt", image: null });
      expect(picture()).toHaveTextContent("Lightning bolt");
      expect(
        stage().querySelector<HTMLImageElement>(".games-slot-result img")?.src,
      ).toBe(gamePictureURL("bolt"));

      await user.click(picker.getByRole("button", { name: "TNT" }));
      await wait(300);
      expect(savedItem("a1")).toMatchObject({ image: TNT });
      expect(
        picker.getByRole("button", { current: true }),
      ).toHaveAccessibleName("TNT");

      await user.click(picker.getByRole("button", { name: "Clear" }));
      await wait(300);
      expect(savedItem("a1")).toMatchObject({ picture: null, image: null });
    });

    it("puts a browsed one only on the action that asked, even after its picker closed", async () => {
      const { user } = await open([action("a1"), action("a2")]);
      await user.click(pick("a1"));
      await user.click(picture());
      await user.click(browse());
      expect(sent(APP_EVENTS.IMPORT_MINECRAFT_PICTURE)).toEqual([
        { id: "a1", request: expect.any(Number) },
      ]);
      await user.click(done());

      // Another action's, which didn't ask
      await answer("a2", requests()[0], CREEPER);
      await answer("a1", requests()[0]);
      await wait(300);

      expect(savedItem("a1").image).toEqual(TNT);
      expect(savedItem("a2").image).toBeNull();
      expect(picture()).toHaveTextContent("TNT");
    });

    it("drops a browse once a picture is picked for the action", async () => {
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));
      await user.click(picture());
      await user.click(browse());
      await send(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: true,
        data: [CREEPER],
      });
      await user.click(screen.getByRole("button", { name: "Creeper" }));

      await answer("a1", requests()[0]);
      await wait(300);

      expect(savedItem("a1").image).toEqual(CREEPER);
    });

    it("keeps a newer browse when an older one answers late", async () => {
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));
      await user.click(picture());
      await user.click(browse());
      await user.click(browse());
      const [old, latest] = requests();

      await answer("a1", latest, CREEPER);
      await answer("a1", old);
      await wait(300);

      expect(savedItem("a1").image).toEqual(CREEPER);
    });

    it("keeps a browse made after the page opened again over an older one", async () => {
      const before = await open([action("a1")]);
      await before.user.click(pick("a1"));
      await before.user.click(picture());
      await before.user.click(browse());
      before.unmount();
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));
      await user.click(picture());
      await user.click(browse());
      const [old, latest] = requests();

      await answer("a1", latest, CREEPER);
      await answer("a1", old);
      await wait(300);

      expect(savedItem("a1").image).toEqual(CREEPER);
    });

    it("drops a browse made in another profile", async () => {
      const { user } = await open([action("a1")]);
      await user.click(pick("a1"));
      await user.click(picture());
      await user.click(browse());
      await user.click(done());
      // A clone, whose action has the same id
      await send(
        APP_EVENTS_RESPONSE.GET_PROFILE,
        profileReply((p) => {
          p.name = "Clone";
          p.games.actions = [action("a1")];
        }),
      );

      await answer("a1", requests()[0]);
      await wait(300);

      expect(saves()).toEqual([]);
    });

    it("clears a deleted one from the actions, so a save can't bring it back", async () => {
      await open([
        action("a1", { overlay: { ...overlay, image: TNT } }),
        action("a2", { overlay: { ...overlay, image: CREEPER } }),
      ]);

      await send(APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED, {
        file: TNT.file,
      });
      await wait(300);

      expect(savedItem("a1").image).toBeNull();
      expect(savedItem("a2").image).toEqual(CREEPER);
    });
  });
});
