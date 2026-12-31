import { GameAction, GamesOverlay, GameStep } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  GameStatus,
  TOKIO_EVENTS,
} from "@/common/types";
import { defaultProfile, MINECRAFT_MOD_DOCS_URL } from "@/common/util";
import {
  failure,
  gift,
  mediaFile,
  profileReply,
  settingsReply,
} from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { inList, section } from "@test/queries";
import { renderWithProviders } from "@test/render";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GamePage } from ".";
import { createAction } from "@/common/util";
import styles from "./games.module.css";

const action = (id: string, patch: Partial<GameAction> = {}): GameAction => ({
  ...createAction("bedrock"),
  id,
  ...patch,
});

const command = (text: string): GameStep => ({
  type: "command",
  command: text,
});

function setup() {
  return renderWithProviders(<GamePage game="minecraft" />, {
    user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
  });
}

async function load(
  actions: GameAction[] = [],
  look: Partial<GamesOverlay> = {},
) {
  const app = setup();
  await send(
    APP_EVENTS_RESPONSE.GET_PROFILE,
    profileReply((p) => {
      p.games.actions = actions;
      Object.assign(p.games.overlay, look);
    }),
  );
  return app;
}

const status = (minecraft: GameStatus, enabled = minecraft.state !== "off") =>
  send(APP_EVENTS_RESPONSE.GAMES, {
    success: true,
    data: {
      settings: {
        minecraft: { enabled },
        roblox: { enabled: false },
        playrooms: { enabled: false },
        ballpicker: { enabled: false },
        peak: { enabled: false },
        onemillioncoins: { enabled: false },
        shredabillion: { enabled: false },
        quadrillioncarrots: { enabled: false },
        drinktheocean: { enabled: false },
        howtofish: { enabled: false },
      },
      status: {
        minecraft,
        roblox: { state: "off", games: {} },
        playrooms: { state: "off" },
        ballpicker: { state: "off" },
        peak: { state: "off" },
        onemillioncoins: { state: "off" },
        shredabillion: { state: "off" },
        quadrillioncarrots: { state: "off" },
        drinktheocean: { state: "off" },
        howtofish: { state: "off" },
      },
    },
  });

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const saves = () =>
  sent(APP_EVENTS.UPDATE_GAMES_SETTINGS).map(({ settings }) => settings);

// An action's panel, by its Remove button
const panelElements = () =>
  screen
    .queryAllByRole("button")
    .filter((button) => button.title === "Remove action")
    .map((button) => button.closest("li")!);
const panels = () => panelElements().map((panel) => within(panel));
// The last Test's number, which its reply echoes
const asked = () => sent(APP_EVENTS.TEST_GAME_ACTION).at(-1)!.request;

const setupSteps = () => screen.queryByText("Open a world with cheats on.");

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Games", () => {
  it("asks main for the games, the profile and the gifts", () => {
    setup();

    expect(sent(APP_EVENTS.GET_GAMES)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_GIFTS)).toHaveLength(1);
    expect(sent(APP_EVENTS.GET_CUSTOM_GIFTS)).toHaveLength(1);
  });

  it("shows Minecraft once main first answers, and ignores failed replies", async () => {
    setup();
    const listen = () =>
      screen.queryByRole("checkbox", { name: "Listen for Minecraft" });
    // The header shows at once, so the page can go back to the cards
    expect(
      section("Minecraft").getByRole("button", { name: "Back to games" }),
    ).toBeVisible();
    expect(listen()).not.toBeInTheDocument();

    await send(APP_EVENTS_RESPONSE.GAMES, failure());
    expect(listen()).not.toBeInTheDocument();

    await status({ state: "waiting" });
    expect(
      section("Minecraft").getByText("Waiting for Minecraft"),
    ).toBeVisible();

    await send(APP_EVENTS_RESPONSE.GAMES, failure());
    expect(
      section("Minecraft").getByText("Waiting for Minecraft"),
    ).toBeVisible();
  });

  it("shows each status main pushes", async () => {
    setup();

    await status({ state: "off" });
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Listen for Minecraft" }),
    ).not.toBeChecked();

    await status({ state: "waiting" });
    expect(screen.getByText("Waiting for Minecraft")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Listen for Minecraft" }),
    ).toBeChecked();

    await status({ state: "connected" });
    expect(screen.getByText("Connected")).toBeInTheDocument();

    await status({ state: "error", error: "Port 37892 is in use." });
    expect(screen.getByText("Port 37892 is in use.")).toBeInTheDocument();
  });

  it("turns Minecraft on and off at once", async () => {
    const { user } = setup();
    await status({ state: "off" });
    const toggle = screen.getByRole("checkbox", {
      name: "Listen for Minecraft",
    });

    await user.click(toggle);
    expect(toggle).toBeChecked();
    await user.click(toggle);

    expect(sent(APP_EVENTS.SET_GAMES_SETTINGS)).toEqual([
      { settings: { minecraft: { enabled: true } } },
      { settings: { minecraft: { enabled: false } } },
    ]);
  });

  it("says which edition connected", async () => {
    setup();

    await status({ state: "connected", edition: "java" });
    expect(screen.getByText("Connected to Java Edition")).toBeInTheDocument();

    await status({ state: "connected", edition: "bedrock" });
    expect(
      screen.getByText("Connected to Bedrock Edition"),
    ).toBeInTheDocument();
  });

  it("shows how each edition connects until a game connects", async () => {
    setup();
    await status({ state: "waiting" });
    await send(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES, {
      addresses: ["192.168.1.20"],
    });

    const stepsOf = (edition: string) =>
      within(screen.getByRole("heading", { name: edition }).parentElement!)
        .getAllByRole("listitem")
        .map((step) => step.textContent);
    expect(stepsOf("Bedrock Edition")).toEqual([
      "In Settings → General → Network settings, turn on Enable WebSockets.",
      "Open a world with cheats on.",
      "Paste the command in the chat.",
    ]);
    expect(stepsOf("Java Edition")).toEqual([
      "Install Fabric Loader and Fabric API for Minecraft 26.3, then the Tokio mod. See how",
      "Open a world. Cheats can stay off.",
      "Paste the command in the chat.",
    ]);
    expect(screen.getByRole("link", { name: "See how" })).toHaveAttribute(
      "href",
      MINECRAFT_MOD_DOCS_URL,
    );
    expect(
      screen
        .getAllByTitle("Copy the Bedrock command")
        .map((c) => c.textContent),
    ).toEqual(["/connect 192.168.1.20:37892"]);
    expect(
      screen.getAllByTitle("Copy the Java command").map((c) => c.textContent),
    ).toEqual(["/tokio connect 192.168.1.20:37892"]);

    await status({ state: "connected", edition: "java" });
    expect(setupSteps()).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Java Edition" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTitle(/^Copy the .* command$/),
    ).not.toBeInTheDocument();
  });

  it("falls back to localhost when this PC has no network address", async () => {
    setup();
    await status({ state: "waiting" });
    expect(
      screen.queryByTitle(/^Copy the .* command$/),
    ).not.toBeInTheDocument();

    await send(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES, { addresses: [] });

    expect(screen.getByTitle("Copy the Bedrock command")).toHaveTextContent(
      "/connect localhost:37892",
    );
    expect(screen.getByTitle("Copy the Java command")).toHaveTextContent(
      "/tokio connect localhost:37892",
    );
  });

  it("copies each edition's command of each address", async () => {
    const { user } = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await status({ state: "waiting" });
    await send(APP_EVENTS_RESPONSE.GET_NETWORK_ADDRESSES, {
      addresses: ["192.168.1.20", "10.0.0.5"],
    });

    for (const copy of screen.getAllByTitle(/^Copy the .* command$/))
      await user.click(copy);

    expect(writeText.mock.calls).toEqual([
      ["/connect 192.168.1.20:37892"],
      ["/connect 10.0.0.5:37892"],
      ["/tokio connect 192.168.1.20:37892"],
      ["/tokio connect 10.0.0.5:37892"],
    ]);
  });

  it("runs on every event but the joins, envelopes, Super Fan Boxes and song changes", async () => {
    const { user } = await load([action("a1")]);

    await user.click(panels()[0].getByText("Follow"));

    for (const left of [
      "Super Fan join",
      "Member join",
      "Envelope",
      "Super Fan Box",
      "Music change",
    ]) {
      expect(inList(panelElements()[0], left)).toBeNull();
    }
    for (const kept of [
      "Chat",
      "Emote",
      "Share",
      "Gift",
      "Like",
      "Super Fan",
    ]) {
      expect(inList(panelElements()[0], kept)).not.toBeNull();
    }
  });

  it("says when there are no actions", async () => {
    await load([]);

    expect(screen.getByText("No actions yet.")).toBeInTheDocument();
  });

  it("adds and removes actions, and saves them", async () => {
    const { user } = await load([]);

    await user.click(screen.getByRole("button", { name: "Add action" }));
    expect(panels()).toHaveLength(0);
    await user.click(
      screen.getByRole("button", { name: "Start from scratch" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(panels()).toHaveLength(1);
    expect(panels()[0].getByText("Follow")).toBeInTheDocument();
    expect(panels()[0].getByText("Spawn mob")).toBeInTheDocument();
    expect(panels()[0].getByText("Zombie")).toBeInTheDocument();

    await wait(300);
    expect(saves()).toEqual([
      {
        actions: [
          {
            id: expect.any(String),
            enabled: true,
            edition: "bedrock",
            trigger: expect.objectContaining({ type: TOKIO_EVENTS.FOLLOW }),
            likes_every: 100,
            steps: [{ type: "spawn", mob: "zombie", amount: 1, name: "" }],
            overlay: {
              show: true,
              image: null,
              picture: "auto",
              event: "",
              name: "",
              column: 1,
            },
          },
        ],
        overlay: defaultProfile.games.overlay,
        looks: {},
      },
    ]);

    await user.click(panels()[0].getByTitle("Remove action"));
    // Its row names it for screen readers
    expect(
      panels()[0].getByRole("checkbox", { name: "Enable Follow: Zombie" }),
    ).toBeChecked();
    expect(
      panels()[0].getByRole("button", { name: "Remove Follow: Zombie" }),
    ).toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: "Delete action?" });
    expect(dialog).toHaveTextContent(
      '"Follow: Zombie" and its steps will be deleted from this profile.',
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await wait(300);
    expect(panels()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Add action" })).toHaveFocus();
    expect(saves().at(-1)).toEqual({
      actions: [],
      overlay: defaultProfile.games.overlay,
      looks: {},
    });
  });

  it("adds a ready-made action with its picture, or nothing on Cancel", async () => {
    const { user } = await load([]);
    const open = async () => {
      await user.click(screen.getByRole("button", { name: "Add action" }));
      return within(screen.getByRole("dialog", { name: "Add an action" }));
    };

    let picker = await open();
    expect(picker.getAllByRole("listitem")).toHaveLength(12);
    expect(picker.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Highlights",
      "Hazards",
      "Help",
      "Time and weather",
    ]);
    await user.click(picker.getByRole("button", { name: "Cancel" }));
    expect(panels()).toHaveLength(0);

    picker = await open();
    await user.click(picker.getByRole("button", { name: "Zombie ×5" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Java" }));
    picker = await open();
    await user.click(picker.getByRole("button", { name: "Meteor" }));
    await wait(300);

    expect(saves().at(-1)!.actions).toEqual([
      expect.objectContaining({
        edition: "bedrock",
        steps: [{ type: "spawn", mob: "zombie", amount: 5, name: "" }],
        overlay: expect.objectContaining({ picture: "auto", image: null }),
      }),
      expect.objectContaining({
        edition: "java",
        steps: [expect.objectContaining({ hazard: "meteor" })],
        overlay: expect.objectContaining({ picture: "auto", image: null }),
      }),
    ]);
  });

  it("has every hazard and help in tabs, and finds in them all", async () => {
    const { user } = await load([]);
    await user.click(screen.getByRole("button", { name: "Add action" }));
    const picker = within(
      screen.getByRole("dialog", { name: "Add an action" }),
    );
    const names = () =>
      picker
        .getAllByRole("listitem")
        .map((item) => within(item).getByRole("button").ariaLabel);

    await user.click(picker.getByRole("tab", { name: "Hazards" }));
    expect(picker.getByRole("tabpanel", { name: "Hazards" })).toBeVisible();
    expect(names()).toContain("Hole below");
    // Java's own, which Bedrock can't run
    expect(names()).not.toContain("Meteor");

    await user.click(picker.getByRole("button", { name: "Search" }));
    const search = picker.getByPlaceholderText("Search actions...");
    // Each once, though Falling TNT is also one of the best
    await user.type(search, " TNT");
    expect(names()).toEqual(["Falling TNT", "TNT ring"]);
    expect(picker.getByRole("heading", { name: "Hazards" })).toBeVisible();
    expect(picker.queryByRole("tab", { selected: true })).toBeNull();
    // In no other group
    await user.clear(search);
    await user.type(search, "zomb");
    expect(names()).toEqual(["Zombie ×5"]);
    await user.type(search, "z");
    expect(picker.getByText("No actions match.")).toBeVisible();

    await user.click(picker.getByRole("tab", { name: "Help" }));
    expect(search).toHaveValue("");
    expect(names()).toContain("Night vision");
  });

  it("keeps an action when its delete is canceled, and focuses the next one", async () => {
    const { user } = await load([action("a1"), action("a2")]);

    await user.click(panels()[0].getByTitle("Remove action"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(panels()).toHaveLength(2);

    await user.click(panels()[0].getByTitle("Remove action"));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(panels()).toHaveLength(1);
    expect(panels()[0].getAllByRole("checkbox")[0]).toHaveFocus();
    await wait(300);
    expect(
      saves()
        .at(-1)
        ?.actions.map((a) => a.id),
    ).toEqual(["a2"]);
  });

  it("adds, changes and removes steps", async () => {
    const { user } = await load([action("a1")]);
    const panel = panels()[0];

    await user.click(panel.getByRole("button", { name: "Add step" }));
    expect(panel.getAllByRole("button", { name: "Remove step" })).toHaveLength(
      2,
    );

    // The second step becomes a command
    await user.click(panel.getAllByText("Spawn mob")[1]);
    await user.click(inList(panelElements()[0], "Command")!);
    await user.type(panel.getByRole("textbox", { name: "Command" }), "say hi");

    await user.click(panel.getAllByRole("button", { name: "Remove step" })[0]);
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps).toEqual([command("say hi")]);
  });

  it("picks a hazard and shows only the fields it takes", async () => {
    const { user } = await load([action("a1")]);
    const panel = panels()[0];
    const field = (name: string) => panel.queryByRole("spinbutton", { name });

    await user.click(panel.getByText("Spawn mob"));
    await user.click(inList(panelElements()[0], "Hazard")!);
    expect(panel.getByText("Falling TNT")).toBeInTheDocument();
    expect(field("Amount")).toBeNull();
    expect(field("Fuse in seconds")).toHaveValue(4);
    // A Bedrock action has only two fuses
    expect(panel.getByText(/4 s in Bedrock/)).toBeInTheDocument();

    await user.click(panel.getByText("Falling TNT"));
    await user.click(inList(panelElements()[0], "Lightning bolt")!);
    expect(field("Amount")).toBeVisible();
    expect(field("Fuse in seconds")).toBeNull();

    await user.click(panel.getByText("Lightning bolt"));
    await user.click(inList(panelElements()[0], "Launch into the sky")!);
    expect(field("Amount")).toBeNull();
    await user.clear(field("Height in blocks")!);
    await user.type(field("Height in blocks")!, "80");
    await user.clear(field("Seconds")!);
    await user.type(field("Seconds")!, "2");

    await user.click(panel.getByText("Launch into the sky"));
    await user.click(inList(panelElements()[0], "Lights out")!);
    expect(field("Height in blocks")).toBeNull();
    await user.clear(field("Duration in seconds")!);
    await user.type(field("Duration in seconds")!, "30");

    await user.click(panel.getByText("Lights out"));
    await user.click(inList(panelElements()[0], "Random teleport")!);
    expect(field("Distance in blocks")).toHaveValue(1000);

    await user.click(panel.getByText("Random teleport"));
    await user.click(inList(panelElements()[0], "Hole below")!);
    expect(field("Distance in blocks")).toBeNull();
    expect(panel.getByText(/blocks deep/)).toBeInTheDocument();
    await user.clear(field("Depth in blocks")!);
    await user.type(field("Depth in blocks")!, "20{Enter}");
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps).toEqual([
      {
        type: "hazard",
        hazard: "hole",
        amount: 1,
        fuse: 4,
        height: 80,
        seconds: 2,
        duration: 30,
        distance: 1000,
        depth: 20,
      },
    ]);
  });

  it("launches up to the 300 blocks the schema takes", async () => {
    const { user } = await load([action("a1")]);
    const panel = panels()[0];
    const height = () =>
      panel.getByRole("spinbutton", { name: "Height in blocks" });

    await user.click(panel.getByText("Spawn mob"));
    await user.click(inList(panelElements()[0], "Hazard")!);
    await user.click(panel.getByText("Falling TNT"));
    await user.click(inList(panelElements()[0], "Launch into the sky")!);
    await user.clear(height());
    await user.type(height(), "300{Enter}");
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps[0]).toMatchObject({ height: 300 });
  });

  it("offers the Tokio mod's steps and hazards only on Java actions", async () => {
    const { user } = await load([
      action("b1"),
      action("j1", { edition: "java" }),
    ]);
    const modOnly = [
      "Turn into mob",
      "Back to normal",
      "Meteor",
      "Laser",
      "Super laser",
      "Super duper laser",
    ];
    // What the panel's kind and hazard pickers offer of them
    const offered = async () => {
      const element = panelElements()[0];
      const panel = within(element);
      await user.click(panel.getByText("Spawn mob"));
      const found = modOnly.slice(0, 2).filter((t) => inList(element, t));
      await user.click(inList(element, "Hazard")!);
      await user.click(panel.getByText("Falling TNT"));
      // They're last, past the rows the list draws until it scrolls
      const list = screen.getByRole("listbox");
      list.scrollTop = 10_000;
      fireEvent.scroll(list);
      found.push(...modOnly.slice(2).filter((t) => inList(element, t)));
      await user.keyboard("{Escape}");
      return found;
    };

    expect(await offered()).toEqual([]);
    await user.click(screen.getByRole("tab", { name: "Java" }));
    expect(await offered()).toEqual(modOnly);
  });

  it("turns into a mob until turned back, or for its seconds", async () => {
    const { user } = await load([action("j1", { edition: "java" })]);
    const panel = panels()[0];
    const seconds = () =>
      panel.queryByRole("spinbutton", { name: "Duration in seconds" });

    await user.click(panel.getByText("Spawn mob"));
    await user.click(inList(panelElements()[0], "Turn into mob")!);
    expect(panel.getByText("Zombie")).toBeInTheDocument();
    expect(seconds()).toBeNull();

    await user.click(panel.getByText("until turned back"));
    await user.click(inList(panelElements()[0], "for")!);
    expect(seconds()).toHaveValue(30);
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "morph", mob: "zombie", seconds: 30 },
    ]);

    await user.click(panel.getByText("for"));
    await user.click(inList(panelElements()[0], "until turned back")!);
    expect(seconds()).toBeNull();
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { type: "morph", mob: "zombie", seconds: null },
    ]);
  });

  it("drops Java's meteor for Falling TNT on Bedrock", async () => {
    const meteor: GameStep = {
      type: "hazard",
      hazard: "meteor",
      amount: 5,
      fuse: 4,
      height: 50,
      seconds: 1,
      duration: 10,
      distance: 1000,
      depth: 10,
    };
    const { user } = await load([
      action("j1", {
        edition: "java",
        steps: [meteor, { type: "unmorph" }],
      }),
    ]);
    const panel = panels()[0];
    expect(panel.getByText("Meteor")).toBeInTheDocument();

    await user.click(panel.getByText("Java"));
    await user.click(screen.getByRole("option", { name: "Bedrock" }));
    await wait(300);

    expect(panel.getByText("Falling TNT")).toBeInTheDocument();
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { ...meteor, hazard: "tnt" },
    ]);
  });

  it("picks a help, with a duration only for effects", async () => {
    const { user } = await load([action("a1")]);
    const panel = panels()[0];
    const duration = () =>
      panel.queryByRole("spinbutton", { name: "Duration in seconds" });

    await user.click(panel.getByText("Spawn mob"));
    await user.click(inList(panelElements()[0], "Help")!);
    expect(panel.getByText("Netherite armor")).toBeInTheDocument();
    expect(duration()).toBeNull();

    await user.click(panel.getByText("Netherite armor"));
    await user.click(inList(panelElements()[0], "Regeneration")!);
    await user.clear(duration()!);
    await user.type(duration()!, "90{Enter}");
    await wait(300);

    expect(saves().at(-1)!.actions[0].steps).toEqual([
      {
        type: "help",
        help: "regeneration",
        duration: 90,
        enchanted: false,
        replace: false,
      },
    ]);
  });

  it("enchants a Java action's item or armor, and lists what it gets", async () => {
    const sword: GameStep = {
      type: "give",
      item: "netherite_sword",
      amount: 1,
      enchanted: false,
      replace: false,
    };
    const diamond: GameStep = { ...sword, item: "diamond" };
    const armor: GameStep = {
      type: "help",
      help: "netherite_armor",
      duration: 30,
      enchanted: false,
      replace: false,
    };
    const { user } = await load([
      action("b1", { steps: [sword, armor] }),
      action("j1", { edition: "java", steps: [sword, diamond, armor] }),
    ]);
    const boxes = () =>
      screen.queryAllByRole("checkbox", { name: "enchanted" });

    // Bedrock can't enchant what it gives
    expect(boxes()).toHaveLength(0);

    await user.click(screen.getByRole("tab", { name: "Java" }));
    // Nothing for the diamond
    expect(boxes()).toHaveLength(2);
    const [swordBox, armorBox] = boxes();
    expect(screen.queryByText(/Sharpness/)).toBeNull();
    await user.click(swordBox);
    await user.click(armorBox);
    await wait(300);

    expect(swordBox).toHaveAccessibleDescription(
      "Sharpness V, Sweeping Edge III, Fire Aspect II, Knockback II, Looting III, Unbreaking III, and Mending",
    );
    // What the four pieces get between them
    expect(armorBox).toHaveAccessibleDescription(
      "Protection IV, Feather Falling IV, Respiration III, Aqua Affinity, Soul Speed III, Swift Sneak III, Depth Strider III, Thorns III, Unbreaking III, and Mending",
    );
    expect(saves().at(-1)!.actions[1].steps).toEqual([
      { ...sword, enchanted: true },
      diamond,
      { ...armor, enchanted: true },
    ]);
  });

  it("replaces the player's own items, and enchants the kit on Java", async () => {
    const give: GameStep = {
      type: "give",
      item: "diamond",
      amount: 1,
      enchanted: false,
      replace: false,
    };
    const kit: GameStep = {
      type: "help",
      help: "netherite_kit",
      duration: 30,
      enchanted: false,
      replace: false,
    };
    const { user } = await load([
      action("b1", { steps: [give, kit] }),
      action("j1", { edition: "java", steps: [kit] }),
    ]);
    const boxes = () =>
      screen.getAllByRole("checkbox", { name: "replacing yours" });

    // A give's and the kit's, in both editions
    expect(boxes()).toHaveLength(2);
    // The kit lasts no time, and Bedrock can't enchant it
    expect(
      screen.queryByRole("spinbutton", { name: "Duration in seconds" }),
    ).toBeNull();
    expect(screen.queryByText(/Sharpness/)).toBeNull();
    for (const box of boxes()) await user.click(box);
    await wait(300);
    expect(saves().at(-1)!.actions[0].steps).toEqual([
      { ...give, replace: true },
      { ...kit, replace: true },
    ]);

    await user.click(screen.getByRole("tab", { name: "Java" }));
    expect(
      screen.getByText(
        "Sharpness V, Power V, Sweeping Edge III, Fire Aspect II, Flame, Knockback II, Punch II, Protection IV, Feather Falling IV, Fortune III, Looting III, Efficiency V, Respiration III, Aqua Affinity, Soul Speed III, Swift Sneak III, Depth Strider III, Thorns III, Unbreaking III, Infinity, and Mending",
      ),
    ).toBeVisible();
  });

  it("puts variables in the step's text field last focused", async () => {
    const { user } = await load([
      action("a1", {
        steps: [
          { type: "spawn", mob: "zombie", amount: 1, name: "" },
          command("say "),
        ],
      }),
    ]);
    const panel = panels()[0];
    const insert = () =>
      user.click(panel.getByRole("button", { name: "{username}" }));

    // The first text field, before any is focused
    await insert();
    expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue(
      "{username}",
    );

    await user.click(panel.getByRole("textbox", { name: "Command" }));
    await insert();
    expect(panel.getByRole("textbox", { name: "Command" })).toHaveValue(
      "say {username}",
    );
  });

  it("keeps the focused step's text field after a step above is removed", async () => {
    const { user } = await load([
      action("a1", {
        steps: [
          command("say "),
          { type: "spawn", mob: "zombie", amount: 1, name: "" },
          command("give "),
        ],
      }),
    ]);
    const panel = panels()[0];

    await user.click(panel.getAllByRole("textbox", { name: "Command" })[1]);
    await user.click(panel.getAllByRole("button", { name: "Remove step" })[0]);
    await user.click(panel.getByRole("button", { name: "{username}" }));
    expect(panel.getByRole("textbox", { name: "Command" })).toHaveValue(
      "give {username}",
    );
    expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("");
  });

  it("counts a command once its field is left, a variable going into what's typed", async () => {
    const { user } = await load([action("a1", { steps: [command("")] })]);
    const panel = panels()[0];
    const field = panel.getByRole("textbox", { name: "Command" });
    const commands = () =>
      saves().flatMap(({ actions }) =>
        actions[0].steps.map((step) => "command" in step && step.command),
      );

    await user.type(field, "kill @e[[name=]{ArrowLeft}");
    await wait(300);
    expect(commands()).toEqual([]);

    await user.click(panel.getByRole("button", { name: "{username}" }));
    await wait(300);
    expect(field).toHaveValue("kill @e[name={username}]");
    expect(field).toHaveFocus();
    expect(commands()).toEqual(["kill @e[name={username}]"]);

    // Where the variable ended
    await user.keyboard("!");
    await wait(300);
    expect(commands()).toHaveLength(1);
    await user.tab();
    await wait(300);
    expect(commands().at(-1)).toBe("kill @e[name={username}!]");
  });

  it("drops a half-typed field when another profile loads", async () => {
    const { trigger } = createAction("bedrock");
    const likes = (patch: Partial<GameAction>) =>
      action("a1", {
        trigger: { ...trigger, type: TOKIO_EVENTS.LIKE },
        ...patch,
      });
    const { user } = await load([likes({ steps: [command("say A")] })]);
    const every = () =>
      screen.getByRole("spinbutton", { name: "Likes per run" });
    await user.clear(every());
    await user.type(every(), "50");

    // A clone's actions have the same ids
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, {
      ...profileReply((p) => {
        p.games.actions = [
          likes({ likes_every: 777, steps: [command("say B")] }),
        ];
      }),
      file: "clone.json",
    });
    await wait(300);

    expect(every()).toHaveValue(777);
    expect(saves()).toEqual([]);
  });

  it("leaves the count out for a gift action on every gift", async () => {
    await load([
      action("a1", {
        trigger: {
          ...createAction("bedrock").trigger,
          type: TOKIO_EVENTS.GIFT,
          every_gift: true,
        },
      }),
    ]);
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(5655, "Rose")] });

    const panel = panels()[0];
    expect(panel.getByRole("button", { name: "{gift}" })).toBeInTheDocument();
    expect(
      panel.queryByRole("button", { name: "{count}" }),
    ).not.toBeInTheDocument();
  });

  it("offers a Like action no viewer or count", async () => {
    const { trigger } = createAction("bedrock");
    await load([
      action("a1", { trigger: { ...trigger, type: TOKIO_EVENTS.LIKE } }),
    ]);

    const panel = panels()[0];
    for (const name of ["{username}", "{handle}", "{count}"]) {
      expect(panel.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("filters chat by keyword, joins by viewer, and counts likes", async () => {
    const { trigger } = createAction("bedrock");
    const { user } = await load([
      action("a1", { trigger: { ...trigger, type: TOKIO_EVENTS.CHAT } }),
      action("a2", { trigger: { ...trigger, type: TOKIO_EVENTS.MEMBER_JOIN } }),
      action("a3", { trigger: { ...trigger, type: TOKIO_EVENTS.LIKE } }),
    ]);
    const [chat, join, likes] = panels();

    await user.type(chat.getByPlaceholderText("Any message"), "tnt please");
    await user.type(join.getByPlaceholderText("Anyone"), "@aku");
    const every = likes.getByRole("spinbutton", { name: "Likes per run" });
    expect(every).toHaveValue(100);
    await user.clear(every);
    await user.type(every, "50{Enter}");

    await wait(300);
    const [keyword, joined, liked] = saves().at(-1)!.actions;
    expect(keyword.trigger.keyword).toBe("tnt please");
    expect(joined.trigger.user).toBe("@aku");
    expect(liked.likes_every).toBe(50);
  });

  it("tests an action and shows what the game answered", async () => {
    const steps = [command("say hi"), command("bad")];
    const { user } = await load([action("a1", { steps }), action("a2")]);
    const [first] = panels();

    await user.click(first.getByRole("button", { name: "Test" }));
    expect(sent(APP_EVENTS.TEST_GAME_ACTION)).toEqual([
      {
        id: "a1",
        edition: "bedrock",
        trigger: TOKIO_EVENTS.FOLLOW,
        platform: "tiktok",
        steps,
        request: expect.any(Number),
      },
    ]);

    // Replies that aren't this Test's: an older one's, and another action's
    const zombie = [{ command: "summon zombie ~ ~ ~", ok: true, message: "" }];
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a1",
      request: asked() - 1,
      results: zombie,
    });
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a2",
      request: asked() + 1,
      results: zombie,
    });
    expect(screen.queryByText("summon zombie ~ ~ ~")).not.toBeInTheDocument();
    expect(first.getByRole("button", { name: "Test" })).toHaveAttribute(
      "aria-busy",
      "true",
    );

    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a1",
      request: asked(),
      results: [
        { command: "say hi", ok: true, message: "[Aku] hi" },
        { command: "bad", ok: false, message: "Syntax error" },
      ],
    });
    expect(first.getByText("1 of 2 commands failed")).toBeInTheDocument();
    expect(first.getByText("[Aku] hi")).toBeInTheDocument();
    expect(first.getByRole("img", { name: "Ran" })).toBeInTheDocument();
    expect(first.getByText("Syntax error")).toBeInTheDocument();
    expect(first.getByRole("img", { name: "Failed" })).toBeInTheDocument();
  });

  it("shows a test's last 25 commands, folded under how many ran", async () => {
    const { user } = await load([action("a1")]);

    await user.click(screen.getByRole("button", { name: "Test" }));
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a1",
      request: asked(),
      results: Array.from({ length: 30 }, (_, i) => ({
        command: `say ${i + 1}`,
        ok: true,
        message: "",
      })),
    });

    expect(screen.getByText("Showing the last 25.")).toBeInTheDocument();
    expect(screen.queryByText("say 5")).not.toBeInTheDocument();
    expect(screen.getByText("say 6")).toBeInTheDocument();
    expect(screen.getByText("say 30")).toBeInTheDocument();

    const summary = screen.getByText("30 commands ran");
    expect(summary.closest("details")).toHaveAttribute("open");
    await user.click(summary);
    expect(summary.closest("details")).not.toHaveAttribute("open");
  });

  it("shows why a test failed", async () => {
    // main.games.notConnected, as main words it
    const notConnected =
      "Turn on Listen for Minecraft on Games, then paste the command it shows in Minecraft's chat.";
    const { user } = await load([action("a1")]);

    await user.click(screen.getByRole("button", { name: "Test" }));
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      ...failure(notConnected),
      id: "a1",
      request: asked(),
      results: [],
    });

    expect(screen.getByText(notConnected)).toBeInTheDocument();
    expect(screen.queryByText("0 commands ran")).not.toBeInTheDocument();
  });

  it("says no command ran for steps that make none", async () => {
    const { user } = await load([action("a1", { steps: [command("")] })]);

    await user.click(screen.getByRole("button", { name: "Test" }));
    await send(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id: "a1",
      request: asked(),
      results: [],
    });

    expect(screen.getByText("0 commands ran")).toBeInTheDocument();
  });

  it("can't test an action without steps", async () => {
    await load([action("a1", { steps: [] })]);

    expect(screen.getByRole("button", { name: "Test" })).toBeDisabled();
  });

  it("switches an action's edition, moving its mobs and its tab over, and tests it there", async () => {
    const { user } = await load([
      action("a1", {
        steps: [
          { type: "spawn", mob: "evocation_illager", amount: 1, name: "" },
        ],
      }),
    ]);
    const panel = panels()[0];

    await user.click(panel.getByText("Bedrock"));
    await user.click(screen.getByRole("option", { name: "Java" }));
    await wait(300);

    const saved = saves().at(-1)!.actions[0];
    expect(saved.edition).toBe("java");
    expect(saved.steps).toEqual([
      { type: "spawn", mob: "evoker", amount: 1, name: "" },
    ]);
    // Java's tab, so the action stays in view
    expect(screen.getByRole("tab", { name: "Java" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(panel.getByText("Java")).toBeInTheDocument();

    await user.click(panel.getByRole("button", { name: "Test" }));
    expect(sent(APP_EVENTS.TEST_GAME_ACTION)[0].edition).toBe("java");
  });

  it("lists the mobs and items of the action's edition", async () => {
    const { user } = await load([
      action("b1", {
        steps: [
          {
            type: "give",
            item: "diamond",
            amount: 1,
            enchanted: false,
            replace: false,
          },
        ],
      }),
      action("j1", {
        edition: "java",
        steps: [
          { type: "spawn", mob: "zombie", amount: 1, name: "" },
          {
            type: "give",
            item: "diamond",
            amount: 1,
            enchanted: false,
            replace: false,
          },
        ],
      }),
    ]);
    const search = (text: string) =>
      user.type(screen.getByPlaceholderText("Search..."), text);

    // Bedrock names the spawn egg after the old mob, Java doesn't
    const bedrockPanel = panelElements()[0];
    await user.click(within(bedrockPanel).getByText("Diamond"));
    await search("Zombie Pigman");
    expect(inList(bedrockPanel, "Zombie Pigman Spawn Egg")).not.toBeNull();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("tab", { name: "Java" }));
    const javaPanel = panelElements()[0];
    const java = within(javaPanel);
    await user.click(java.getByText("Diamond"));
    await search("Zombie Pigman");
    expect(inList(javaPanel, "Zombie Pigman Spawn Egg")).toBeNull();
    await user.clear(screen.getByPlaceholderText("Search..."));
    await search("Totem");
    await user.click(inList(javaPanel, "Totem of Undying")!);

    await user.click(java.getByText("Zombie"));
    await search("Creeper");
    await user.click(inList(javaPanel, "Creeper")!);
    await wait(300);

    expect(saves().at(-1)!.actions[1].steps).toEqual([
      { type: "spawn", mob: "creeper", amount: 1, name: "" },
      {
        type: "give",
        item: "totem_of_undying",
        amount: 1,
        enchanted: false,
        replace: false,
      },
    ]);
  });

  it("duplicates an action right after it, with a new id", async () => {
    const steps = [command("say hi")];
    const { user } = await load([
      action("a1", { edition: "java", steps }),
      action("a2"),
    ]);

    await user.click(screen.getByRole("tab", { name: "Java" }));
    await user.click(
      panels()[0].getByRole("button", { name: "Duplicate action" }),
    );
    await wait(300);

    const saved = saves().at(-1)!.actions;
    // In its edition's tab
    expect(panels()).toHaveLength(2);
    expect(saved.map((a) => a.id)).toEqual(["a1", expect.any(String), "a2"]);
    expect(saved[1].id).not.toBe("a1");
    expect(saved[1]).toEqual({ ...saved[0], id: saved[1].id });
  });

  it("shows each edition's actions under its own tab", async () => {
    const { user } = await load([
      action("b1"),
      action("j1", { edition: "java" }),
      action("b2"),
    ]);

    expect(screen.getByRole("tab", { name: "Bedrock" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(panels()).toHaveLength(2);

    await user.click(screen.getByRole("tab", { name: "Java" }));
    expect(panels()).toHaveLength(1);
    expect(panels()[0].getByText("Java")).toBeInTheDocument();
  });

  it("opens on Java when only Java has actions, for each profile loaded", async () => {
    await load([action("j1", { edition: "java" })]);
    const shown = () => screen.getByRole("tab", { selected: true }).textContent;
    expect(shown()).toBe("Java");
    expect(panels()).toHaveLength(1);

    // Another profile, with a Bedrock action too
    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.name = "Clone";
        p.games.actions = [action("j1", { edition: "java" }), action("b1")];
      }),
    );
    expect(shown()).toBe("Bedrock");
  });

  it("turns to the tab of a game that connects, and adds to the tab shown", async () => {
    const { user } = await load([]);
    const add = async () => {
      await user.click(screen.getByRole("button", { name: "Add action" }));
      await user.click(
        screen.getByRole("button", { name: "Start from scratch" }),
      );
    };
    const shown = () => screen.getByRole("tab", { selected: true }).textContent;

    expect(shown()).toBe("Bedrock");
    await status({ state: "connected", edition: "java" });
    expect(shown()).toBe("Java");
    await add();
    // A game that leaves keeps the tab
    await status({ state: "waiting" });
    expect(shown()).toBe("Java");
    await user.click(screen.getByRole("tab", { name: "Bedrock" }));
    await add();
    await wait(300);

    expect(
      saves()
        .at(-1)!
        .actions.map((a) => a.edition),
    ).toEqual(["java", "bedrock"]);
  });

  it("folds the actions and their add button under their title", async () => {
    const { user } = await load([action("a1")]);
    const title = () => screen.getByRole("button", { name: "Actions" });
    const add = () => screen.queryByRole("button", { name: "Add action" });
    expect(title()).toHaveAttribute("aria-expanded", "true");

    await user.click(title());
    expect(title()).toHaveAttribute("aria-expanded", "false");
    expect(panels()).toHaveLength(0);
    expect(screen.queryByRole("tab", { name: "Bedrock" })).toBeNull();
    expect(add()).toBeNull();

    await user.click(title());
    expect(panels()).toHaveLength(1);
    await user.click(add()!);
    await user.click(
      screen.getByRole("button", { name: "Start from scratch" }),
    );
    expect(panels()).toHaveLength(2);
  });
});

describe("Games overlay", () => {
  const TNT = mediaFile("TNT");
  const { trigger, overlay: fresh } = createAction("bedrock");
  // Without Tokio's own picture, as on the actions saved before them
  const overlay = { ...fresh, picture: null };
  // On a follow, with a name of its own on the overlay
  const named = (id: string, name: string, column = 1) =>
    action(id, { overlay: { ...overlay, name, column } });
  const giftAction = (id: string, gifts: number[], name = "") =>
    action(id, {
      trigger: { ...trigger, type: TOKIO_EVENTS.GIFT, gifts },
      overlay: { ...overlay, name },
    });

  const preview = () => screen.getByRole("group", { name: "Overlay preview" });
  const previewRows = () => [...preview().querySelectorAll(".games-row")];
  const previewTexts = () =>
    previewRows().map((li) =>
      [...li.querySelectorAll(".games-text")].map((t) => t.textContent),
    );
  const litRows = () =>
    previewRows()
      .filter((li) => li.classList.contains("games-lit"))
      .map((li) => li.querySelector(".games-name")?.textContent);
  // The row one at a time shows
  const current = () =>
    preview().querySelector(".games-current .games-name")?.textContent;
  const testButton = () =>
    screen.getByRole("button", { name: "Light up the next action" });
  const editButton = () => screen.getByRole("button", { name: "Edit overlay" });

  it("has only its URL until there's an action", async () => {
    await load([]);

    expect(
      section("Overlay").getByText("Add an action to put it on the overlay."),
    ).toBeInTheDocument();
    expect(testButton()).toBeDisabled();
    expect(editButton()).toBeDisabled();
    expect(screen.getByTitle("Copy the overlay's URL")).toHaveTextContent(
      /^http:\/\/tokio-app\.local:37891\/games\/minecraft\/$/,
    );
  });

  it("says when none of its actions show", async () => {
    await load([
      action("a1", { overlay: { ...overlay, show: false, name: "TNT" } }),
    ]);

    expect(preview()).toHaveTextContent(
      "Pick a picture or name an action to show it here.",
    );
    expect(testButton()).toBeDisabled();
    expect(editButton()).toBeEnabled();
  });

  it.each([
    ["Column", "list"],
    ["Row", "horizontal"],
  ] as const)(
    "gives each part its URL and its preview: %s",
    async (word, layout) => {
      await load([named("a1", "TNT"), named("a2", "Creeper", 2)], {
        columns: 2,
        layout,
      });

      expect(screen.queryByTitle("Copy the overlay's URL")).toBeNull();
      for (const [index, name] of ["TNT", "Creeper"].entries()) {
        const n = index + 1;
        const list = screen.getByRole("list", { name: `${word} ${n}` });
        expect(
          [...list.querySelectorAll(".games-name")].map((el) => el.textContent),
        ).toEqual([name]);
        expect(
          within(
            screen.getByRole("group", { name: `${word} ${n}` }),
          ).getByTitle(`Copy ${word.toLowerCase()} ${n}'s URL`),
        ).toHaveTextContent(
          `http://tokio-app.local:37891/games/minecraft/${n}/`,
        );
      }
      expect(!!preview().querySelector(".games-horizontal")).toBe(
        layout === "horizontal",
      );
    },
  );

  it("says when the overlay server is off", async () => {
    setup();
    const notice = () =>
      section("Overlay").queryByText(/^The overlay server is off\./);
    // This notice's, and the one behind the actions' {translation}
    expect(sent(APP_EVENTS.GET_SETTINGS)).toHaveLength(2);

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.server.enabled = false;
      }),
    );
    expect(within(notice()!).getByRole("link")).toHaveTextContent("Settings");

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((s) => {
        s.settings.server.enabled = true;
      }),
    );
    expect(notice()).toBeNull();
  });

  it("previews the shown actions, named after their steps until named", async () => {
    await load([
      giftAction("a1", [5655], "TNT"),
      action("a2", {
        trigger: { ...trigger, type: TOKIO_EVENTS.CHAT, keyword: "tnt" },
        overlay: { ...overlay, event: "Tap tap", name: "Creeper" },
      }),
      action("a3", { overlay: { ...overlay, show: false, name: "Hidden" } }),
      action("a4", { enabled: false, overlay: { ...overlay, name: "Off" } }),
      // Its zombie names it
      action("a5", { overlay: { ...overlay, image: TNT } }),
      // A command makes nothing to name
      action("a6", { steps: [command("say hi")] }),
    ]);
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, { data: [gift(5655, "Rose")] });

    expect(previewTexts()).toEqual([
      ["Rose", "TNT"],
      ["Tap tap", "Creeper"],
      ["Follow", "Zombie"],
    ]);
    const pictures = (index: number) =>
      [...previewRows()[index].querySelectorAll("img")].map((img) => img.src);
    expect(pictures(0)).toEqual(["https://example.com/rose.png"]);
    // Tokio's own drawing of a follow, then the action's
    expect(pictures(2)).toEqual([
      expect.stringMatching(/^data:image\/svg\+xml,/),
      "tokio-media:///games/minecraft/tnt.png",
    ]);
  });

  it("turns an event's gifts in one place, every 2 s", async () => {
    await load([giftAction("a1", [5655, 6369], "TNT")]);
    const lion = gift(6369, "Lion");
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(5655, "Rose"), lion],
    });
    const slots = previewRows()[0].querySelectorAll(".games-event .games-slot");
    expect(slots).toHaveLength(1);
    const shown = () =>
      [...slots[0].querySelectorAll("img:not(.games-away)")].map((img) =>
        img.getAttribute("src"),
      );

    expect(shown()).toEqual(["https://example.com/rose.png"]);
    await wait(2000);
    expect(shown()).toEqual([lion.img]);
  });

  it("waits for a row's gifts to turn before the next row, one at a time", async () => {
    await load([giftAction("a1", [5655, 6369], "TNT"), named("a2", "Zombie")], {
      layout: "carousel",
    });
    const lion = gift(6369, "Lion");
    await send(APP_EVENTS_RESPONSE.GET_GIFTS, {
      data: [gift(5655, "Rose"), lion],
    });
    const shownGift = () =>
      [
        ...preview().querySelectorAll(
          ".games-current .games-event img:not(.games-away)",
        ),
      ].map((img) => img.getAttribute("src"));

    expect(current()).toBe("TNT");
    expect(shownGift()).toEqual(["https://example.com/rose.png"]);
    await wait(2000);
    expect(shownGift()).toEqual([lion.img]);
    // Past the 3 s a row with one gift gets
    await wait(1500);
    expect(current()).toBe("TNT");
    await wait(600);
    expect(current()).toBe("Zombie");
  });

  it("shows the count on the picture, not in the name", async () => {
    await load([
      action("a1", {
        overlay: { ...overlay, image: TNT },
        steps: [{ type: "spawn", mob: "zombie", amount: 5, name: "" }],
      }),
    ]);

    expect(previewTexts()).toEqual([["Follow", "Zombie"]]);
    expect(
      previewRows()[0].querySelector(".games-slot-result .games-count"),
    ).toHaveTextContent("5");
  });

  it("shrinks a count wider than its picture to it", async () => {
    await load([
      action("a1", {
        overlay: { ...overlay, image: TNT },
        steps: [{ type: "spawn", mob: "zombie", amount: 100, name: "" }],
      }),
    ]);
    const count = preview().querySelector<HTMLElement>(
      ".games-slot-result .games-count",
    )!;
    // jsdom lays nothing out
    const width = (el: Element, name: string, value: number) =>
      Object.defineProperty(el, name, { value });
    width(
      preview().querySelector(`.${styles.preview_column}`)!,
      "clientWidth",
      600,
    );
    width(count.parentElement!, "offsetWidth", 100);
    width(count, "offsetWidth", 230);

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(Number(count.style.getPropertyValue("--games-narrow"))).toBeCloseTo(
      0.5,
    );
  });

  it("hides a picture that doesn't load", async () => {
    await load([action("a1", { overlay: { ...overlay, image: TNT } })]);

    act(() => {
      previewRows()[0]
        .querySelector(".games-result img")!
        .dispatchEvent(new Event("error"));
    });

    expect(previewRows()[0].querySelector(".games-result img")).toBeNull();
    expect(previewRows()[0].querySelector(".games-result")).not.toHaveClass(
      "has-picture",
    );
  });

  it("keeps a small Minecraft picture drawn large sharp", async () => {
    await load([action("a1", { overlay: { ...overlay, image: TNT } })]);
    const img =
      previewRows()[0].querySelector<HTMLImageElement>(".games-result img")!;
    // jsdom loads no pictures and lays nothing out
    Object.defineProperty(img, "naturalWidth", { value: 16 });
    Object.defineProperty(img, "clientWidth", { value: 40 });

    act(() => {
      img.dispatchEvent(new Event("load"));
    });

    expect(img).toHaveClass("games-pixelated");
  });

  it("lights the next shown row with Test, cycling, for 1.5 s", async () => {
    const { user } = await load([
      named("a1", "TNT"),
      action("a2", { overlay: { ...overlay, show: false, name: "Hidden" } }),
      named("a3", "Creeper"),
    ]);

    await user.click(testButton());
    expect(litRows()).toEqual(["TNT"]);
    await user.click(testButton());
    await user.click(testButton());

    expect(sent(APP_EVENTS.TEST_GAMES_OVERLAY)).toEqual([
      { id: "a1" },
      { id: "a3" },
      { id: "a1" },
    ]);
    expect(litRows()).toEqual(["TNT", "Creeper"]);

    await wait(1500);
    expect(litRows()).toEqual([]);
  });

  it("turns one row at a time, and turns to the row Test lights", async () => {
    const { user } = await load(
      [named("a1", "TNT"), named("a2", "Creeper"), named("a3", "Zombie")],
      { layout: "carousel" },
    );
    expect(current()).toBe("TNT");

    await wait(3000);
    expect(current()).toBe("Creeper");

    await user.click(testButton());
    expect(current()).toBe("TNT");
    // A whole turn from there
    await wait(2900);
    expect(current()).toBe("TNT");
    await wait(100);
    expect(current()).toBe("Creeper");
  });

  it("keeps the lit row it shows when Test lights another", async () => {
    const { user } = await load([named("a1", "TNT"), named("a2", "Creeper")], {
      layout: "carousel",
    });

    await user.click(testButton());
    await user.click(testButton());

    expect(litRows()).toEqual(["TNT", "Creeper"]);
    expect(current()).toBe("TNT");
  });
});
