// Overlay Studio's editor: the overlays an element shows, picked with their
// pictures, and web pages added on their own
import { APP_EVENTS_RESPONSE } from "@/common/types";
import { createAlert } from "@/common/util";
import { overlayApp, profileReply, studioOverlay } from "@test/fixtures";
import { send } from "@test/ipc";
import { inList } from "@test/queries";
import {
  addItems,
  addMenu,
  elementOf,
  field,
  holding,
  ID,
  lastSave,
  open,
  page,
  picker,
  row,
  studio,
  text,
  tile,
  undo,
} from "@test/studio";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

type User = Awaited<ReturnType<typeof open>>["user"];
const addFromMenu = async (user: User, name: string) => {
  await user.click(addMenu());
  await user.click(addItems().getByRole("button", { name }));
};
const names = (list: string) =>
  within(picker().getByRole("list", { name: list }))
    .getAllByRole("button")
    .map((button) => button.textContent);

describe("the overlay picker", () => {
  const profile = (recipe?: Parameters<typeof profileReply>[0]) =>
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
      }),
    );
  const installed = () =>
    send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
      success: true,
      data: [
        overlayApp("gift-jar", { name: "Gift Jar" }),
        overlayApp("top-likes", { name: "Top Likes" }),
      ],
    });

  it("lists every overlay by the page that sets it up, and adds nothing until one is picked", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await profile();

    await addFromMenu(user, "Overlay");
    expect(names("Overlays")).toEqual(["Gift Jar", "Top Likes"]);
    // Every game of the Games page, so none of Tokio's Roblox games
    expect(names("Games")).toEqual([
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
    expect(names("Tools")).toEqual(["Countdown", "Polls and giveaways"]);
    // Only an alert with an image or video has something to show
    expect(names("Alerts")).toEqual(["Party"]);
    // A new one has nothing chosen
    expect(document.querySelector("[aria-current=true]")).toBeNull();
    await user.click(picker().getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastSave()).toBeUndefined();

    await addFromMenu(user, "Overlay");
    await user.click(tile("Games", "PEAK"));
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

  it("finds an overlay by its name, in any group", async () => {
    const { user } = await open(studioOverlay("Main", { id: ID }));
    await installed();
    await profile();
    await addFromMenu(user, "Overlay");

    await user.click(picker().getByRole("button", { name: "Search" }));
    const search = picker().getByPlaceholderText("Search overlays...");
    await user.type(search, "pi");
    expect(names("Games")).toEqual(["Ball Picker"]);
    expect(picker().getAllByRole("list")).toHaveLength(1);

    await user.type(search, "zz");
    expect(picker().queryAllByRole("list")).toHaveLength(0);
    expect(picker().getByText("No overlays found.")).toBeVisible();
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
    expect(tile("Overlays", "Gift Jar")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await user.click(tile("Overlays", "Gift Jar"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastSave()).toBeUndefined();

    await user.click(button());
    await user.click(tile("Tools", "Countdown"));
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
    expect(tile("Games", "PEAK")).toHaveAttribute("aria-current", "true");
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
