import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { newStudioElement, newStudioGroup } from "@/common/util";
import { failure, settingsReply, studioOverlay } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderApp } from "@test/render";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const shape = () => newStudioElement("shape", "portrait");
// Two elements in a group, one on its own and an empty group: 3 elements
const MAIN = studioOverlay("Main scene", {
  id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
  items: [
    { ...newStudioGroup("Group 1"), elements: [shape(), shape()] },
    shape(),
    newStudioGroup("Group 2"),
  ],
});
const CHAT = studioOverlay("", {
  id: "6fa459ea-ee8a-4ca4-894e-db77e160355e",
  size: "landscape",
  items: [shape()],
});

const studio = (...data: ReturnType<typeof studioOverlay>[]) =>
  send(APP_EVENTS_RESPONSE.STUDIO, { success: true, data });

const page = () => within(screen.getByRole("main"));
const list = () => within(page().getByRole("list", { name: "Your overlays" }));
const row = (name: string) =>
  within(list().getByRole("link", { name }).closest("li")!);
const addButton = () => page().getByRole("button", { name: "New overlay" });

describe("Studio", () => {
  it("asks main for the overlays", async () => {
    await renderApp("/tools/studio");

    expect(sent(APP_EVENTS.GET_STUDIO)).toHaveLength(1);
    expect(page().getByRole("status", { name: "Loading" })).toBeVisible();
    expect(addButton()).toBeDisabled();
  });

  it("says when there are none", async () => {
    await renderApp("/tools/studio");

    await studio();

    expect(page().getByText(/^No overlays yet\./)).toBeVisible();
  });

  it("lists each overlay's name, size and number of elements, an empty name as untitled", async () => {
    await renderApp("/tools/studio");

    await studio(MAIN, CHAT);

    expect(row("Main scene").getByText("1080 × 1920")).toBeVisible();
    expect(row("Main scene").getByText("3 elements")).toBeVisible();
    expect(row("Untitled overlay").getByText("1920 × 1080")).toBeVisible();
    expect(row("Untitled overlay").getByText("1 element")).toBeVisible();
  });

  it("opens an overlay's editor from its name", async () => {
    const { user, router } = await renderApp("/tools/studio");
    await studio(MAIN);

    await user.click(list().getByRole("link", { name: "Main scene" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/tools/studio/${MAIN.id}`),
    );
  });

  it("copies an overlay's URL", async () => {
    const { user } = await renderApp("/tools/studio");
    await studio(MAIN);

    await user.click(row("Main scene").getByTitle("Copy overlay URL"));

    expect(await navigator.clipboard.readText()).toBe(
      `http://tokio-app.local:37891/studio/${MAIN.id}/`,
    );
  });

  it("copies each view's URL of an overlay with both", async () => {
    const { user } = await renderApp("/tools/studio");
    await studio({ ...MAIN, both_views: true });

    expect(row("Main scene").getByText("Portrait and landscape")).toBeVisible();
    expect(row("Main scene").queryByTitle("Copy overlay URL")).toBeNull();
    await user.click(row("Main scene").getByTitle("Copy the portrait URL"));
    expect(await navigator.clipboard.readText()).toBe(
      `http://tokio-app.local:37891/studio/${MAIN.id}/?view=portrait`,
    );
    await user.click(row("Main scene").getByTitle("Copy the landscape URL"));
    expect(await navigator.clipboard.readText()).toBe(
      `http://tokio-app.local:37891/studio/${MAIN.id}/?view=landscape`,
    );
  });

  it("names a new overlay with the first free number, and opens it once main holds it", async () => {
    const { user, router } = await renderApp("/tools/studio");
    await studio(studioOverlay("Overlay 1"), MAIN);

    await user.click(addButton());

    const [{ id, name }] = sent(APP_EVENTS.ADD_STUDIO_OVERLAY);
    expect(name).toBe("Overlay 2");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(router.state.location.pathname).toBe("/tools/studio");

    await studio(MAIN, studioOverlay(name, { id }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/tools/studio/${id}`),
    );
  });

  it("duplicates an overlay with the next free name and stays on the list", async () => {
    const { user, router } = await renderApp("/tools/studio");
    await studio(MAIN, studioOverlay("Main scene copy"), CHAT);

    await user.click(
      row("Main scene").getByRole("button", { name: "Duplicate overlay" }),
    );
    await user.click(
      row("Untitled overlay").getByRole("button", {
        name: "Duplicate overlay",
      }),
    );

    const [main, untitled] = sent(APP_EVENTS.ADD_STUDIO_OVERLAY);
    expect(main).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: "Main scene copy 2",
      copy: MAIN.id,
    });
    expect(untitled).toMatchObject({
      name: "Untitled overlay copy",
      copy: CHAT.id,
    });

    await studio(MAIN, CHAT, { ...MAIN, id: main.id, name: main.name });
    expect(router.state.location.pathname).toBe("/tools/studio");
    expect(
      list().getByRole("link", { name: "Main scene copy 2" }),
    ).toBeVisible();
  });

  it("names a second copy apart from one main hasn't listed yet", async () => {
    const { user } = await renderApp("/tools/studio");
    await studio(MAIN);
    const duplicate = () =>
      user.click(
        row("Main scene").getByRole("button", { name: "Duplicate overlay" }),
      );

    await duplicate();
    await duplicate();
    const [first] = sent(APP_EVENTS.ADD_STUDIO_OVERLAY);
    await studio(MAIN, { ...MAIN, id: first.id, name: first.name });
    await duplicate();

    expect(sent(APP_EVENTS.ADD_STUDIO_OVERLAY).map(({ name }) => name)).toEqual(
      ["Main scene copy", "Main scene copy 2", "Main scene copy 3"],
    );
  });

  it("opens nothing when the add fails", async () => {
    const { user, router } = await renderApp("/tools/studio");
    await studio(MAIN);

    await user.click(addButton());
    await send(APP_EVENTS_RESPONSE.STUDIO, { ...failure(), data: [MAIN] });

    expect(router.state.location.pathname).toBe("/tools/studio");
    expect(row("Main scene").getByText("3 elements")).toBeVisible();
  });

  it("asks before deleting an overlay", async () => {
    const { user } = await renderApp("/tools/studio");
    await studio(MAIN);

    await user.click(
      row("Main scene").getByRole("button", { name: "Delete overlay" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Delete overlay?" });
    expect(dialog).toHaveTextContent(
      "Main scene and its elements will be deleted. Streaming apps using its URL will stop showing it.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(sent(APP_EVENTS.REMOVE_STUDIO_OVERLAY)).toEqual([{ id: MAIN.id }]);
  });

  it("says when the overlay server is off", async () => {
    await renderApp("/tools/studio");

    await send(
      APP_EVENTS_RESPONSE.GET_SETTINGS,
      settingsReply((store) => {
        store.settings.server.enabled = false;
      }),
    );

    const notice = page().getByText(/^The overlay server is off\./);
    expect(notice).toBeVisible();
    expect(
      within(notice).getByRole("link", { name: "Settings" }),
    ).toHaveAttribute("href", "/settings");
  });

  it("goes back to Tools", async () => {
    const { user, router } = await renderApp("/tools/studio");

    await user.click(page().getByTitle("Back to Tools"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/tools"));
  });
});
