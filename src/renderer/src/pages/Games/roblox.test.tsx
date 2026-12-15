import { GameAction, GameId, GameStep } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, RobloxStatus } from "@/common/types";
import {
  createAction,
  getGameOverlayURL,
  getRobloxGameURL,
  ROBLOX_PLACE_IDS,
} from "@/common/util";
import { failure, gamesReply, profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { inList, section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GamePage } from ".";

const RUNNER = {
  models: ["Wall", "Barrel"],
  tools: ["Boost"],
  events: [{ id: "wall", label: { en: "Wall ahead", es: "Muro adelante" } }],
};

const action = (
  id: string,
  edition: GameAction["edition"] = "runner",
  patch: Partial<GameAction> = {},
): GameAction => ({ ...createAction(edition), id, ...patch });

const named = (id: string, edition: GameAction["edition"], name: string) =>
  action(id, edition, {
    overlay: { ...createAction(edition).overlay, name },
  });

async function load(actions: GameAction[] = [], game: GameId = "runner") {
  const app = renderWithProviders(<GamePage game={game} />, {
    user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
  });
  await send(
    APP_EVENTS_RESPONSE.GET_PROFILE,
    profileReply((p) => {
      p.games.actions = actions;
    }),
  );
  return app;
}

const roblox = (status: Partial<RobloxStatus>) =>
  send(APP_EVENTS_RESPONSE.GAMES, gamesReply({ roblox: status }));

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const saves = () =>
  sent(APP_EVENTS.UPDATE_GAMES_SETTINGS).map(({ settings }) => settings);
const runner = () => section("Runner");
const codeField = () =>
  screen.getByRole("textbox", { name: "Type the code it shows" });
const pairButton = () => screen.getByRole("button", { name: "Pair" });
const gameLink = () => runner().queryByRole("link", { name: "Open Runner" });

// An action's panel, by its Remove button
const panelElements = () =>
  screen
    .queryAllByRole("button")
    .filter((button) => button.title === "Remove action")
    .map((button) => button.closest("li")!);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("A Roblox game's page", () => {
  it("turns Roblox on and off, sending only its own switch", async () => {
    const { user } = await load();
    expect(
      runner().getByRole("button", { name: "Back to games" }),
    ).toBeVisible();

    await roblox({ state: "off" });
    expect(runner().getByText("Off")).toBeVisible();
    const toggle = screen.getByRole("checkbox", { name: "Connect to Roblox" });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText("Press Pair with Tokio in the game.")).toBeNull();

    await user.click(toggle);
    expect(sent(APP_EVENTS.SET_GAMES_SETTINGS)).toEqual([
      { settings: { roblox: { enabled: true } } },
    ]);
    expect(toggle).toBeChecked();
  });

  it("shows how to pair until paired, with a link to the game", async () => {
    await load();
    await roblox({ state: "unpaired" });

    expect(runner().getByText("Not paired")).toBeVisible();
    expect(gameLink()).toHaveAttribute(
      "href",
      getRobloxGameURL(ROBLOX_PLACE_IDS.runner.prod),
    );
    expect(
      runner().getByText("Press Pair with Tokio in the game."),
    ).toBeVisible();
    expect(pairButton()).toBeDisabled();
  });

  it("pairs with the code typed, showing only its own reply's failure", async () => {
    const { user } = await load();
    await roblox({ state: "unpaired" });

    // Only the kit's letters and digits, in capitals
    await user.type(codeField(), "ab-c 0o1i 234");
    expect(codeField()).toHaveValue("ABC234");
    // Named by its spinner while it waits
    const pair = pairButton();
    await user.click(pair);

    const [{ code, request }] = sent(APP_EVENTS.PAIR_ROBLOX);
    expect(code).toBe("ABC234");
    expect(pair).toHaveAttribute("aria-busy", "true");

    // A late reply to an older try changes nothing
    await send(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, {
      ...failure("Old failure."),
      request: request - 1,
    });
    expect(screen.queryByText("Old failure.")).toBeNull();
    expect(pair).toHaveAttribute("aria-busy", "true");

    await send(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, {
      ...failure("That code is wrong or expired."),
      request,
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That code is wrong or expired.",
    );
    expect(codeField()).toHaveAttribute("aria-invalid", "true");
    expect(codeField()).toHaveValue("ABC234");

    // Typing again clears it
    await user.type(codeField(), "{Backspace}5");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the paired player once main pushes the pairing, and unpairs", async () => {
    const { user } = await load();
    await roblox({ state: "unpaired" });

    await user.type(codeField(), "ABC234");
    await user.click(pairButton());
    const [{ request }] = sent(APP_EVENTS.PAIR_ROBLOX);
    await send(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, {
      success: true,
      request,
      name: "ana",
    });
    expect(codeField()).toHaveValue("");

    await roblox({ state: "waiting", paired: { name: "ana" } });
    expect(runner().getByText("Paired with ana")).toBeVisible();
    expect(runner().getByText("Waiting for you to join")).toBeVisible();
    // The way back in, while not in the game
    expect(gameLink()).toBeVisible();
    expect(screen.queryByText("Press Pair with Tokio in the game.")).toBeNull();

    const unpair = runner().getByRole("button", { name: "Unpair" });
    await user.click(unpair);
    // Busy until main answers, so a double click unpairs once
    expect(unpair).toHaveAttribute("aria-busy", "true");
    await user.click(unpair);
    expect(sent(APP_EVENTS.UNPAIR_ROBLOX)).toHaveLength(1);

    await roblox({ state: "waiting", paired: { name: "ana" } });
    expect(unpair).not.toHaveAttribute("aria-busy");
    await user.click(unpair);
    expect(sent(APP_EVENTS.UNPAIR_ROBLOX)).toHaveLength(2);
  });

  it("says when the streamer is in this game, another or out of reach", async () => {
    await load();
    const paired = { name: "ana" };

    await roblox({ state: "connected", paired, place: "runner" });
    expect(runner().getByText("In the game")).toBeVisible();
    expect(gameLink()).toBeNull();

    await roblox({ state: "connected", paired, place: null });
    expect(runner().getByText("In another game")).toBeVisible();
    expect(gameLink()).toBeVisible();

    await roblox({ state: "error", paired, error: "Update Tokio." });
    expect(runner().getByText("Update Tokio.")).toBeVisible();
  });

  it("shows only this game's actions, with no editions, and adds to it", async () => {
    const { user } = await load([action("m1", "bedrock"), action("r1")]);

    expect(panelElements()).toHaveLength(1);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Edition" })).toBeNull();
    expect(
      within(panelElements()[0]).getByRole("textbox", { name: "Message" }),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Add action" }));
    await wait(300);

    const saved = saves().at(-1)!.actions;
    expect(saved.map((a) => a.edition)).toEqual([
      "bedrock",
      "runner",
      "runner",
    ]);
    expect(saved[2].steps).toEqual([{ type: "message", text: "" }]);
    expect(panelElements()).toHaveLength(2);
  });

  it("leaves a Roblox game's actions off Minecraft's page", async () => {
    await load([action("m1", "bedrock"), action("r1")], "minecraft");

    expect(panelElements()).toHaveLength(1);
    expect(
      within(panelElements()[0]).getByRole("combobox", { name: "Edition" }),
    ).toBeVisible();
  });

  it("offers the game's own steps, starting from the first of its lists", async () => {
    const { user } = await load([action("r1")]);
    await roblox({
      state: "connected",
      paired: { name: "ana" },
      place: "runner",
      games: { runner: RUNNER },
    });
    const panel = within(panelElements()[0]);
    const step = (kind: string) => async () => {
      await user.click(
        panel.getAllByRole("combobox", { name: "Step" }).at(-1)!,
      );
      await user.click(inList(panelElements()[0], kind)!);
    };

    // No Minecraft step in the list
    await user.click(panel.getByRole("combobox", { name: "Step" }));
    expect(inList(panelElements()[0], "Spawn mob")).toBeNull();
    expect(inList(panelElements()[0], "Game event")).not.toBeNull();
    await user.keyboard("{Escape}");

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Spawn model")();
    expect(panel.getByRole("combobox", { name: "Model" })).toHaveTextContent(
      "Wall",
    );

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Give tool")();
    expect(panel.getByRole("combobox", { name: "Tool" })).toHaveTextContent(
      "Boost",
    );
    expect(
      panel.getAllByRole("spinbutton", { name: "Amount" }).at(-1),
    ).toHaveAttribute("max", "10");

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Game event")();
    // Named in the app's language
    expect(panel.getByRole("combobox", { name: "Event" })).toHaveTextContent(
      "Wall ahead",
    );
    await user.type(panel.getByRole("textbox", { name: "Event text" }), "go");

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Launch")();
    expect(
      panel.getByRole("spinbutton", { name: "Height in studs" }),
    ).toHaveValue(50);

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Explosion")();
    await user.click(panel.getByRole("checkbox", { name: "deadly" }));

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Effect")();
    expect(panel.getByRole("combobox", { name: "Effect" })).toHaveTextContent(
      "Speed",
    );

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await step("Heal")();
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps).toEqual<GameStep[]>([
      { type: "message", text: "" },
      { type: "spawn", mob: "Wall", amount: 1, name: "" },
      {
        type: "give",
        item: "Boost",
        amount: 1,
        enchanted: false,
        replace: false,
      },
      { type: "event", event: "wall", text: "go" },
      { type: "launch", height: 50 },
      { type: "explosion", kill: true },
      { type: "effect", effect: "speed", seconds: 10 },
      { type: "heal" },
    ]);
  });

  it("stops adding steps at the kit's 20", async () => {
    const heals = (n: number): GameStep[] =>
      Array.from({ length: n }, () => ({ type: "heal" }));
    const { user } = await load([action("r1", "runner", { steps: heals(19) })]);
    const add = within(panelElements()[0]).getByRole("button", {
      name: "Add step",
    });
    expect(add).toBeEnabled();

    await user.click(add);
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute("title", "Roblox takes up to 20 steps");
  });

  it("names the game's events in the app's language", async () => {
    history.replaceState(null, "", "?lang=es-419");
    try {
      await load([
        action("r1", "runner", {
          steps: [{ type: "event", event: "wall", text: "" }],
        }),
      ]);
      await roblox({ state: "waiting", games: { runner: RUNNER } });
      expect(
        screen.getByRole("combobox", { name: "Evento" }),
      ).toHaveTextContent("Muro adelante");
    } finally {
      history.replaceState(null, "", "/");
    }
  });

  it("offers an event's text only when the game says the event shows it", async () => {
    const { user } = await load([
      action("r1", "runner", {
        steps: [{ type: "event", event: "slow_motion", text: "" }],
      }),
    ]);
    const panel = within(panelElements()[0]);
    // Before the game lists its events, Tokio can't tell
    expect(panel.getByRole("textbox", { name: "Event text" })).toBeVisible();

    await roblox({
      state: "waiting",
      games: {
        runner: {
          ...RUNNER,
          events: [
            ...RUNNER.events.map((event) => ({ ...event, text: true })),
            {
              id: "slow_motion",
              label: { en: "Slow motion", es: "Cámara lenta" },
              text: false,
            },
          ],
        },
      },
    });
    expect(panel.queryByRole("textbox", { name: "Event text" })).toBeNull();

    await user.click(panel.getByRole("combobox", { name: "Event" }));
    await user.click(inList(panelElements()[0], "Wall ahead")!);
    expect(panel.getByRole("textbox", { name: "Event text" })).toBeVisible();
  });

  it("takes typed names until the game lists its own, and keeps one it no longer lists", async () => {
    const { user } = await load([
      action("r1", "runner", {
        steps: [{ type: "spawn", mob: "Old", amount: 1, name: "" }],
      }),
    ]);
    await roblox({ state: "waiting", paired: { name: "ana" } });
    const panel = within(panelElements()[0]);

    const typed = panel.getByRole("textbox", { name: "Model" });
    expect(typed).toHaveAttribute("placeholder", "Name in the game");
    await user.clear(typed);
    await user.type(typed, "Crate");
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps[0]).toMatchObject({
      mob: "Crate",
    });

    await roblox({
      state: "waiting",
      paired: { name: "ana" },
      games: { runner: RUNNER },
    });
    expect(panel.getByRole("combobox", { name: "Model" })).toHaveTextContent(
      "Crate",
    );
  });

  it("puts the variables in a message's or event's text", async () => {
    const { user } = await load([
      action("r1", "runner", {
        steps: [
          { type: "message", text: "" },
          { type: "event", event: "wall", text: "" },
        ],
      }),
    ]);
    const panel = within(panelElements()[0]);

    await user.click(panel.getByRole("textbox", { name: "Event text" }));
    await user.click(panel.getByRole("button", { name: /\{username\}/ }));
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "message", text: "" },
      { type: "event", event: "wall", text: "{username}" },
    ]);
  });

  it("tests an action in its game, and counts its steps", async () => {
    const { user } = await load([action("r1")]);
    await user.click(
      within(panelElements()[0]).getByRole("button", { name: "Test" }),
    );

    const [test] = sent(APP_EVENTS.TEST_GAME_ACTION);
    expect(test).toMatchObject({ id: "r1", edition: "runner" });
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "r1",
      request: test.request,
      results: [{ command: "Message on screen", ok: true, message: "" }],
    });
    expect(screen.getByText("1 step ran")).toBeVisible();
  });
});

describe("A Roblox game's overlay", () => {
  const preview = () => screen.getByRole("list", { name: "Overlay preview" });
  const recipeElements = () =>
    within(
      screen.getByRole("list", { name: "Actions on the overlay" }),
    ).getAllByRole("listitem");

  it("gives its own URL and previews only its actions", async () => {
    await load([
      named("m1", "bedrock", "Creeper"),
      named("r1", "runner", "Wall"),
    ]);

    expect(screen.getByTitle("Copy the overlay's URL")).toHaveTextContent(
      getGameOverlayURL("runner"),
    );
    expect(preview()).toHaveTextContent("Wall");
    expect(preview()).not.toHaveTextContent("Creeper");
    expect(recipeElements()).toHaveLength(1);
  });

  it("picks a row's picture from the pictures every game shares", async () => {
    const { user } = await load([named("r1", "runner", "Wall")]);
    const crate = { name: "Crate", file: "crate.png" };

    await user.click(screen.getByRole("button", { name: "Pick a picture" }));
    const picker = screen.getByRole("dialog", { name: "Select a picture" });
    expect(sent(APP_EVENTS.GET_MINECRAFT_PICTURES)).toHaveLength(1);
    await send(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
      success: true,
      data: [crate],
    });
    await user.click(within(picker).getByRole("button", { name: "Crate" }));
    await wait(300);

    expect(saves().at(-1)!.actions[0].overlay.image).toEqual(crate);
    expect(
      screen
        .getByRole("button", { name: "Change the picture" })
        .querySelector("img"),
    ).toHaveAttribute("src", "tokio-media:///games/minecraft/crate.png");
  });

  it("saves its look in its own place, leaving Minecraft's", async () => {
    const { user } = await load([named("r1", "runner", "Wall")]);

    await user.click(screen.getByRole("radio", { name: "Sticker" }));
    await wait(300);

    const saved = saves().at(-1)!;
    expect(saved.looks.runner?.format).toBe("sticker");
    expect(saved.overlay.format).toBe("arrow");
    expect(preview().closest(".games")).toHaveClass("games-sticker");
  });

  it("moves a row among the game's own, at its place in the one list", async () => {
    const { user } = await load([
      named("r1", "runner", "Wall"),
      named("m1", "bedrock", "Creeper"),
      named("r2", "runner", "Barrel"),
    ]);
    const handles = () =>
      screen.getAllByRole("button", {
        name: "Drag to reorder, or use the arrow keys",
      });
    const savedIds = () =>
      saves()
        .at(-1)!
        .actions.map((a) => a.id);
    const dataTransfer = { setDragImage: vi.fn() };

    // A step down passes Minecraft's row, to land after the game's next
    act(() => handles()[0].focus());
    await user.keyboard("{ArrowDown}");
    await wait(300);
    expect(savedIds()).toEqual(["m1", "r2", "r1"]);
    expect(handles()[1]).toHaveFocus();

    // Nothing of the game's is below its last
    await user.keyboard("{ArrowDown}");
    await wait(300);
    expect(savedIds()).toEqual(["m1", "r2", "r1"]);

    // Its last row, dropped on its first, lands right before it
    fireEvent.dragStart(handles()[1], { dataTransfer });
    fireEvent.dragEnter(recipeElements()[0], { dataTransfer });
    fireEvent.drop(recipeElements()[0], { dataTransfer });
    fireEvent.dragEnd(handles()[0], { dataTransfer });
    await wait(300);
    expect(savedIds()).toEqual(["m1", "r1", "r2"]);
  });
});
