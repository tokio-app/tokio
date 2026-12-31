import { CatalogMod } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  ModInstall,
} from "@/common/types";
import { gamesReply, profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GamePage } from ".";

const latest = (
  game: CatalogMod["game"],
  version: string,
  minecraft?: string,
): CatalogMod => ({
  game,
  version,
  url: `https://github.com/tokio-app/game-mods/releases/download/${game}-v${version}/x`,
  size: 1,
  sha256: "0".repeat(64),
  minecraft,
});

const FOLDER = "D:\\SteamLibrary\\steamapps\\common\\Playrooms";

const playrooms = (changes: Partial<ModInstall> = {}): ModInstall => ({
  game: "playrooms",
  state: "install",
  folder: FOLDER,
  installed: null,
  minecraft: null,
  latest: latest("playrooms", "0.2.0"),
  ...changes,
});

const minecraft = (changes: Partial<ModInstall> = {}): ModInstall => ({
  game: "minecraft",
  state: "folder",
  folder: "",
  installed: null,
  minecraft: null,
  latest: latest("minecraft", "0.3.0", "~26.3"),
  ...changes,
});

async function load(game: "playrooms" | "minecraft", mods: ModInstall[]) {
  const app = renderWithProviders(<GamePage game={game} />);
  await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
  await send(
    APP_EVENTS_RESPONSE.GAMES,
    gamesReply({ [game]: { state: "waiting" } }),
  );
  expect(sent(APP_EVENTS.GET_MOD_INSTALLS)).toHaveLength(1);
  await send(APP_EVENTS_RESPONSE.MOD_INSTALLS, { success: true, data: mods });
  return app;
}

describe("Playrooms' mod", () => {
  it("installs the catalog's version in the folder Tokio found", async () => {
    const { user } = await load("playrooms", [playrooms(), minecraft()]);

    expect(screen.getByText("Tokio mod not installed")).toHaveAttribute(
      "title",
      FOLDER,
    );
    // The way by hand stays
    expect(screen.getByRole("link", { name: "add it yourself" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Install 0.2.0" }));
    expect(sent(APP_EVENTS.INSTALL_MOD)).toEqual([
      { game: "playrooms", version: "0.2.0", replace: false },
    ]);
  });

  it("takes another try once an install failed, which a notice says", async () => {
    const { user } = await load("playrooms", [playrooms()]);
    // A spinner takes its label's place meanwhile
    const install = () =>
      screen.queryByRole("button", { name: "Install 0.2.0" });
    await user.click(install()!);
    expect(install()).toBeNull();

    // Another game's result changes nothing
    await send(APP_EVENTS_RESPONSE.MOD_RESULT, {
      success: false,
      game: "minecraft",
      error: { code: FEEDBACK_CODES.MOD_INSTALL_FAILED, message: "Nope." },
    });
    expect(install()).toBeNull();

    await send(APP_EVENTS_RESPONSE.MOD_RESULT, {
      success: false,
      game: "playrooms",
      error: {
        code: FEEDBACK_CODES.MOD_INSTALL_FAILED,
        message: "Close Playrooms and try again.",
      },
    });
    expect(install()).toBeVisible();
    expect(screen.queryByText("Close Playrooms and try again.")).toBeNull();
  });

  it("offers the update and removes the mod after asking", async () => {
    const { user } = await load("playrooms", [
      playrooms({ state: "update", installed: "0.1.0" }),
    ]);

    expect(screen.getByText("Tokio mod 0.1.0")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Update to 0.2.0" }));
    expect(sent(APP_EVENTS.INSTALL_MOD)).toEqual([
      { game: "playrooms", version: "0.2.0", replace: false },
    ]);

    await send(APP_EVENTS_RESPONSE.MOD_RESULT, {
      success: true,
      game: "playrooms",
    });
    await user.click(screen.getByRole("button", { name: "Remove the mod" }));
    const dialog = screen.getByRole("dialog", {
      name: "Remove the Tokio mod?",
    });
    expect(dialog).toHaveTextContent(`Tokio deletes it from ${FOLDER}.`);
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(sent(APP_EVENTS.REMOVE_MOD)).toEqual([{ game: "playrooms" }]);
  });

  it("shows an installed mod with nothing to do but remove it", async () => {
    await load("playrooms", [
      playrooms({ state: "installed", installed: "0.2.0" }),
    ]);

    expect(screen.getByText("Tokio mod 0.2.0")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Install|Update/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Remove the mod" }),
    ).toBeVisible();
    // Nothing tells them to install it again
    expect(
      screen.getByText("Start Playrooms. It connects by itself."),
    ).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("replaces another mod's version.dll only once the streamer confirms", async () => {
    const { user } = await load("playrooms", [playrooms({ state: "other" })]);

    expect(
      screen.getByText("Another mod's version.dll is in this folder."),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove the mod" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Replace" }));
    const dialog = screen.getByRole("dialog", { name: "Replace version.dll?" });
    expect(sent(APP_EVENTS.INSTALL_MOD)).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Replace" }));
    expect(sent(APP_EVENTS.INSTALL_MOD)).toEqual([
      { game: "playrooms", version: "0.2.0", replace: true },
    ]);
  });

  it("asks for the folder when Tokio can't find the game, and lets it change", async () => {
    const { user } = await load("playrooms", [
      playrooms({ state: "folder", folder: "" }),
    ]);

    expect(screen.getByText("Tokio can't find Playrooms.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Choose folder" }));
    expect(sent(APP_EVENTS.PICK_MOD_FOLDER)).toEqual([{ game: "playrooms" }]);

    await send(APP_EVENTS_RESPONSE.MOD_INSTALLS, {
      success: true,
      data: [playrooms()],
    });
    await user.click(screen.getByRole("button", { name: "Change folder" }));
    expect(sent(APP_EVENTS.PICK_MOD_FOLDER)).toHaveLength(2);
  });

  it("says the mod can't be downloaded only while it isn't installed", async () => {
    await load("playrooms", [playrooms({ latest: null })]);
    const offline = () => screen.queryByText(/Can't download the mod/);

    expect(offline()).toBeVisible();
    expect(screen.queryByRole("button", { name: /Install/ })).toBeNull();

    await send(APP_EVENTS_RESPONSE.MOD_INSTALLS, {
      success: true,
      data: [
        playrooms({ state: "installed", installed: "0.2.0", latest: null }),
      ],
    });
    expect(offline()).toBeNull();
  });

  it("keeps only the steps by hand where Tokio can't install it", async () => {
    await load("playrooms", [playrooms({ state: "unsupported", folder: "" })]);

    expect(screen.queryByText("Tokio mod not installed")).toBeNull();
    expect(screen.getByRole("link", { name: "the Tokio mod" })).toBeVisible();
  });
});

describe("Minecraft's mod", () => {
  it("asks for the mods folder first", async () => {
    const { user } = await load("minecraft", [playrooms(), minecraft()]);

    expect(screen.getByText("Java mod not installed")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Choose mods folder" }),
    );
    expect(sent(APP_EVENTS.PICK_MOD_FOLDER)).toEqual([{ game: "minecraft" }]);
  });

  it("names the Minecraft version an update is for when it's another", async () => {
    await load("minecraft", [
      minecraft({
        state: "update",
        folder: "C:\\mods",
        installed: "0.2.0",
        minecraft: "~26.2",
      }),
    ]);

    expect(screen.getByText("Java mod 0.2.0")).toBeVisible();
    expect(screen.getByText("0.3.0 is for Minecraft 26.3.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Update to 0.3.0" }),
    ).toBeVisible();
  });
});
