import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { failure, gamesReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { section } from "@test/queries";
import { renderApp } from "@test/render";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const games = (patch?: Parameters<typeof gamesReply>[0]) =>
  send(APP_EVENTS_RESPONSE.GAMES, gamesReply(patch));

const card = (name: string) => screen.getByRole("link", { name });

describe("Games cards", () => {
  it("shows a card per game, and asks main for their connections", async () => {
    await renderApp("/games");

    expect(sent(APP_EVENTS.GET_GAMES)).toHaveLength(1);
    expect(card("Minecraft")).toHaveAccessibleDescription(
      "Mobs, items and hazards in your own world.",
    );
    expect(card("Runner")).toHaveAccessibleDescription(
      "An obstacle run your viewers mess with.",
    );
  });

  it("shows Minecraft's connection on its card, keeping it on a failed push", async () => {
    await renderApp("/games");

    await games();
    expect(card("Minecraft")).toHaveAccessibleDescription(/Off$/);

    await games({ minecraft: { state: "waiting" } });
    expect(card("Minecraft")).toHaveAccessibleDescription(
      /Waiting for Minecraft$/,
    );

    await games({ minecraft: { state: "connected", edition: "java" } });
    expect(card("Minecraft")).toHaveAccessibleDescription(
      /Connected to Java Edition$/,
    );

    await send(APP_EVENTS_RESPONSE.GAMES, failure());
    expect(card("Minecraft")).toHaveAccessibleDescription(
      /Connected to Java Edition$/,
    );

    await games({ minecraft: { state: "error", error: "Port in use." } });
    expect(card("Minecraft")).toHaveAccessibleDescription(/Port in use\.$/);
  });

  it("says on a Roblox game's card whether the streamer is in it", async () => {
    await renderApp("/games");
    const runner = () => card("Runner");

    await games();
    expect(runner()).toHaveAccessibleDescription(/Off$/);

    await games({ roblox: { state: "unpaired" } });
    expect(runner()).toHaveAccessibleDescription(/Not paired$/);

    await games({ roblox: { state: "waiting", paired: { name: "ana" } } });
    expect(runner()).toHaveAccessibleDescription(/Waiting for you to join$/);

    await games({
      roblox: {
        state: "waiting",
        paired: { name: "ana" },
        error: "Tokio can't reach Roblox.",
      },
    });
    expect(runner()).toHaveAccessibleDescription(/Tokio can't reach Roblox\.$/);

    await games({
      roblox: { state: "connected", paired: { name: "ana" }, place: "runner" },
    });
    expect(runner()).toHaveAccessibleDescription(/In the game$/);

    // A place Tokio doesn't know, like a newer game
    await games({
      roblox: { state: "connected", paired: { name: "ana" }, place: null },
    });
    expect(runner()).toHaveAccessibleDescription(/In another game$/);

    await games({ roblox: { state: "error", error: "Update Tokio." } });
    expect(runner()).toHaveAccessibleDescription(/Update Tokio\.$/);
  });

  it("opens a game's page from its card, and goes back to the cards", async () => {
    const { user, router } = await renderApp("/games");

    await user.click(card("Runner"));
    expect(router.state.location.pathname).toBe("/games/runner");
    expect(screen.getByRole("heading", { name: "Runner" })).toBeVisible();

    await user.click(
      section("Runner").getByRole("button", { name: "Back to games" }),
    );
    expect(router.state.location.pathname).toBe("/games");

    await user.click(card("Minecraft"));
    expect(router.state.location.pathname).toBe("/games/minecraft");
    expect(
      section("Minecraft").getByRole("button", { name: "Back to games" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Actions" })).toBeVisible();
  });

  it("goes back to the cards for a game Tokio doesn't have", async () => {
    const { router } = await renderApp("/games/tetris");

    expect(await screen.findByRole("link", { name: "Runner" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/games");
  });
});
