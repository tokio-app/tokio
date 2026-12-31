import { GameAction, GameStep } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, GameStatus } from "@/common/types";
import { createAction, getGameOverlayURL, MOD_DOCS_URLS } from "@/common/util";
import { gamesReply, profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { inList, section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GamePage } from ".";

const action = (
  id: string,
  edition: GameAction["edition"] = "playrooms",
  patch: Partial<GameAction> = {},
): GameAction => ({ ...createAction(edition), id, ...patch });

const rain = (amount: number): GameStep => ({
  type: "mod",
  action: "rain_balls",
  amount,
});

async function load(actions: GameAction[] = []) {
  const app = renderWithProviders(<GamePage game="playrooms" />, {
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

const playrooms = (status: Partial<GameStatus>) =>
  send(APP_EVENTS_RESPONSE.GAMES, gamesReply({ playrooms: status }));

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const saves = () =>
  sent(APP_EVENTS.UPDATE_GAMES_SETTINGS).map(({ settings }) => settings);
const header = () => section("Playrooms");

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

describe("Playrooms' page", () => {
  it("says when a test waits for a paused game, until it answers", async () => {
    const { user } = await load([
      action("a1", "playrooms", { steps: [rain(5)] }),
    ]);
    await playrooms({ state: "connected" });
    const panel = within(panelElements()[0]);
    const waiting = "Waiting for the game. Go back to it to run this.";

    await user.click(panel.getByRole("button", { name: "Test" }));
    expect(panel.queryByText(waiting)).not.toBeInTheDocument();
    await wait(1500);
    expect(panel.getByText(waiting)).toHaveRole("status");

    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a1",
      request: sent(APP_EVENTS.TEST_GAME_ACTION).at(-1)!.request,
      results: [{ command: "Rain balls ×5", ok: true, message: "" }],
    });
    expect(panel.queryByText(waiting)).not.toBeInTheDocument();
    expect(panel.getByText("Rain balls ×5")).toBeInTheDocument();
  });

  it("turns Playrooms on, sending only its own switch", async () => {
    const { user } = await load();
    expect(
      header().getByRole("button", { name: "Back to games" }),
    ).toBeVisible();

    await playrooms({ state: "off" });
    expect(header().getByText("Off")).toBeVisible();
    const toggle = screen.getByRole("checkbox", {
      name: "Listen for Playrooms",
    });
    expect(toggle).not.toBeChecked();

    await user.click(toggle);
    expect(sent(APP_EVENTS.SET_GAMES_SETTINGS)).toEqual([
      { settings: { playrooms: { enabled: true } } },
    ]);
    expect(toggle).toBeChecked();
  });

  it("says how the game connects, linking to the install guide", async () => {
    await load();
    await playrooms({ state: "waiting" });

    expect(header().getByText("Waiting for Playrooms")).toBeVisible();
    // Main couldn't read the mods: the steps by hand
    await send(APP_EVENTS_RESPONSE.MOD_INSTALLS, { success: false, data: [] });
    expect(
      header().getByRole("link", { name: "the Tokio mod" }),
    ).toHaveAttribute("href", MOD_DOCS_URLS.playrooms);
    expect(
      header().getByText("Start Playrooms. It connects by itself."),
    ).toBeVisible();

    // Connected, the steps are done
    await playrooms({ state: "connected" });
    expect(header().getByText("Connected")).toBeVisible();
    expect(header().queryByRole("link", { name: "the Tokio mod" })).toBeNull();

    await playrooms({ state: "error" });
    expect(header().getByText("Playrooms can't connect.")).toBeVisible();
    await playrooms({ state: "error", error: "Port 37893 is in use." });
    expect(header().getByText("Port 37893 is in use.")).toBeVisible();
  });

  it("shows only its actions, with no editions, and adds ready-made ones or its first action", async () => {
    const { user } = await load([action("m1", "bedrock"), action("p1")]);

    expect(panelElements()).toHaveLength(1);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Edition" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Step" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Add action" }));
    await user.click(
      screen.getByRole("button", { name: "Start from scratch" }),
    );
    await user.click(screen.getByRole("button", { name: "Add action" }));
    await user.click(screen.getByRole("button", { name: "Rain balls ×100" }));
    await wait(300);

    const saved = saves().at(-1)!.actions;
    expect(saved.map((a) => a.edition)).toEqual([
      "bedrock",
      "playrooms",
      "playrooms",
      "playrooms",
    ]);
    expect(saved[2].steps).toEqual([rain(1)]);
    expect(saved[3].steps).toEqual([rain(100)]);
    expect(saved[3].overlay.picture).toBe("auto");
    expect(panelElements()).toHaveLength(3);
  });

  it("has everything the mod does in tabs, saying what needs the holiday event", async () => {
    const { user } = await load();
    await user.click(screen.getByRole("button", { name: "Add action" }));
    const picker = within(
      screen.getByRole("dialog", { name: "Add an action" }),
    );
    expect(picker.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Highlights",
      "Balls",
      "Money",
      "Time and lights",
      "Creature",
      "Holiday event",
      "Food",
      "Tools",
    ]);

    await user.click(picker.getByRole("tab", { name: "Balls" }));
    const golden = picker.getByRole("button", {
      name: "Rain golden balls ×100 (holiday event)",
    });
    expect(golden).toHaveTextContent("100Rain golden ballsholiday event");
    // Its own tab says so
    await user.click(picker.getByRole("tab", { name: "Holiday event" }));
    expect(picker.getByRole("button", { name: "Gift drop" })).toBeVisible();

    await user.click(picker.getByRole("tab", { name: "Tools" }));
    await user.click(
      picker.getByRole("button", { name: "Lend the push broom 60 s" }),
    );
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "mod", action: "broom_lend", amount: 60 },
    ]);
  });

  it("picks each step's action, keeping its amount for those that take one", async () => {
    const { user } = await load([
      action("p1", "playrooms", { steps: [rain(20)] }),
    ]);
    const panel = within(panelElements()[0]);
    const pick = async (name: string) => {
      await user.click(panel.getAllByRole("combobox", { name: "Action" })[0]);
      await user.click(inList(panelElements()[0], name)!);
      await wait(300);
    };

    const amount = panel.getByRole("spinbutton", { name: "Amount" });
    expect(amount).toHaveValue(20);
    expect(amount).toHaveAttribute("max", "200000");
    // No text field, so no variables
    expect(panel.queryByRole("textbox")).toBeNull();

    await pick("Sunrise");
    expect(panel.queryByRole("spinbutton", { name: "Amount" })).toBeNull();
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "mod", action: "sunrise", amount: 20 },
    ]);

    await pick("Clean up balls");
    const balls = panel.getByRole("spinbutton", { name: "Amount" });
    expect(balls).toHaveValue(20);
    expect(balls).toHaveAttribute("max", "100000000");

    await user.click(panel.getByRole("button", { name: "Add step" }));
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "mod", action: "clean_balls", amount: 20 },
      rain(1),
    ]);
  });

  it("says which actions need the game's holiday event", async () => {
    const { user } = await load([
      action("p1", "playrooms", {
        steps: [{ type: "mod", action: "gold_turn", amount: 1 }],
      }),
    ]);
    const panel = within(panelElements()[0]);
    const picker = panel.getAllByRole("combobox", { name: "Action" })[0];
    expect(picker).toHaveTextContent("Balls turn gold (holiday event)");

    await user.click(picker);
    expect(
      inList(panelElements()[0], "Rain golden balls (holiday event)"),
    ).toBeTruthy();
    expect(inList(panelElements()[0], "Rain balls")).toBeTruthy();
  });

  it("gives Add time a seconds field, keeping it as the amount for the balls", async () => {
    const { user } = await load([
      action("p1", "playrooms", {
        steps: [{ type: "mod", action: "add_time", amount: 60 }],
      }),
    ]);
    const panel = within(panelElements()[0]);

    expect(panel.queryByRole("spinbutton", { name: "Amount" })).toBeNull();
    expect(panel.queryByText("×")).toBeNull();
    const seconds = panel.getByRole("spinbutton", {
      name: "Duration in seconds",
    });
    expect(seconds).toHaveValue(60);
    expect(panel.getByText("s")).toBeVisible();

    await user.click(panel.getByRole("combobox", { name: "Action" }));
    await user.click(inList(panelElements()[0], "Rain rainbow balls")!);
    await wait(300);
    expect(panel.getByRole("spinbutton", { name: "Amount" })).toHaveValue(60);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "mod", action: "rain_rainbow", amount: 60 },
    ]);
  });

  it("gives each unit its field and each action its most", async () => {
    const { user } = await load([
      action("p1", "playrooms", {
        steps: [{ type: "mod", action: "money_give", amount: 500 }],
      }),
    ]);
    const panel = within(panelElements()[0]);
    const pick = async (name: string) => {
      await user.click(panel.getByRole("combobox", { name: "Action" }));
      await user.click(inList(panelElements()[0], name)!);
      await wait(300);
    };

    const money = panel.getByRole("spinbutton", { name: "Money in euros" });
    expect(money).toHaveValue(500);
    expect(money).toHaveAttribute("max", "100000");
    expect(panel.getByText("€")).toBeVisible();

    // Past the new action's most, the amount comes down to it
    await pick("Hole in the bag");
    const percent = panel.getByRole("spinbutton", { name: "Percent" });
    expect(percent).toHaveValue(100);
    expect(percent).toHaveAttribute("max", "100");
    expect(panel.getByText("%")).toBeVisible();

    await pick("Lights out");
    expect(
      panel.getByRole("spinbutton", { name: "Duration in seconds" }),
    ).toHaveAttribute("max", "60");

    await pick("Robot vacuums");
    const robots = panel.getByRole("spinbutton", { name: "Amount" });
    expect(robots).toHaveValue(3);
    expect(robots).toHaveAttribute("max", "3");
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "mod", action: "robots", amount: 3 },
    ]);
  });

  it("counts an amount once its field is left, never half typed", async () => {
    const { user } = await load([
      action("p1", "playrooms", {
        steps: [{ type: "mod", action: "money_give", amount: 500 }, rain(5)],
      }),
    ]);
    const panel = within(panelElements()[0]);
    const amounts = () =>
      saves().map(({ actions }) =>
        actions[0].steps.map((step) => step.type === "mod" && step.amount),
      );
    const type = async (name: string, value: string) => {
      const field = panel.getByRole("spinbutton", { name });
      await user.clear(field);
      for (const key of value) {
        await user.type(field, key);
        await wait(400);
      }
    };

    await type("Money in euros", "1000");
    expect(amounts()).toEqual([]);
    await type("Amount", "20");
    expect(amounts()).toEqual([[1000, 5]]);
    await user.tab();
    await wait(300);
    expect(amounts()).toEqual([
      [1000, 5],
      [1000, 20],
    ]);
  });

  it("tests an action in the game, and counts its steps", async () => {
    const { user } = await load([
      action("p1", "playrooms", { steps: [rain(5)] }),
    ]);
    await user.click(
      within(panelElements()[0]).getByRole("button", { name: "Test" }),
    );

    const [test] = sent(APP_EVENTS.TEST_GAME_ACTION);
    expect(test).toMatchObject({
      id: "p1",
      edition: "playrooms",
      steps: [rain(5)],
    });
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "p1",
      request: test.request,
      results: [{ command: "Rain balls ×5", ok: true, message: "" }],
    });
    const log = screen.getByText("1 step ran").closest("details")!;
    expect(within(log).getByText("Rain balls ×5")).toBeVisible();
  });
});

describe("Playrooms' overlay", () => {
  it("gives its own URL, and previews its own actions", async () => {
    await load([
      action("m1", "bedrock"),
      action("p1", "playrooms", { steps: [rain(5)] }),
    ]);

    expect(screen.getByTitle("Copy the overlay's URL")).toHaveTextContent(
      getGameOverlayURL("playrooms"),
    );
    const preview = screen.getByRole("group", { name: "Overlay preview" });
    expect(preview).toHaveTextContent("Rain balls");
    expect(preview).not.toHaveTextContent("Zombie");
  });
});
