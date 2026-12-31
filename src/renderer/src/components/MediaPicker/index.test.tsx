import { Alert } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { createAlert } from "@/common/util";
import { intersect } from "@test/dom";
import { alertMedia, failure, mediaFile } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { renderWithProviders } from "@test/render";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MediaPicker, MediaThumbnail } from ".";

const CLIP = { name: "Clip", file: "clip.webm" };
const LIBRARY = [mediaFile("Party"), mediaFile("Confetti"), CLIP];

const alert = (patch: Partial<Alert> = {}): Alert => ({
  ...createAlert(),
  id: "alert-1",
  ...patch,
});

function setup(item = alert()) {
  let requests = 0;
  const handlers = {
    onRequest: vi.fn(() => ++requests),
    onSelect: vi.fn(),
    onClose: vi.fn(),
  };
  const view = renderWithProviders(
    <MediaPicker id={item.id} chosen={item.media} {...handlers} />,
  );
  return { ...view, ...handlers };
}

const library = () =>
  send(APP_EVENTS_RESPONSE.GET_MEDIA, { success: true, data: LIBRARY });

// A file's tile: its thumbnail and name pick it, next to its delete button
const tile = (name: string) =>
  within(screen.getByRole("button", { name }).parentElement!);

describe("MediaPicker", () => {
  it("shows the media library, searched from the title's row", async () => {
    const { user } = setup();
    expect(sent(APP_EVENTS.GET_MEDIA)).toHaveLength(1);
    expect(screen.getByText(/No images or videos yet/)).toBeInTheDocument();

    await library();
    expect(screen.getByRole("button", { name: "Party" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Search" }));
    const search = screen.getByPlaceholderText("Search images and videos...");
    expect(search).toHaveFocus();
    await user.type(search, "conf");
    expect(screen.queryByRole("button", { name: "Party" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Confetti" }),
    ).toBeInTheDocument();

    await user.type(search, "x");
    expect(screen.getByText("No images or videos match.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close search" }));
    expect(screen.getByRole("button", { name: "Party" })).toBeInTheDocument();
  });

  it("shows the first matches, wherever the library was scrolled to", async () => {
    const { user } = setup();
    await library();
    await user.click(screen.getByRole("button", { name: "Search" }));
    const scroll = vi.spyOn(Element.prototype, "scrollTo");

    await user.type(
      screen.getByPlaceholderText("Search images and videos..."),
      "c",
    );

    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 0 });
    expect(scroll.mock.contexts[0]).toContainElement(
      screen.getByRole("button", { name: "Confetti" }),
    );
  });

  it("shows a thumbnail of each image and video", async () => {
    setup();
    await library();

    const dialog = screen.getByRole("dialog");
    expect(
      [...dialog.querySelectorAll("img")].map((img) => img.getAttribute("src")),
    ).toEqual(["tokio-media:///party.png", "tokio-media:///confetti.png"]);
    intersect();
    // A video shows its first frame, from a URL of its own
    expect(dialog.querySelector("video")?.getAttribute("src")).toMatch(
      /^tokio-media:\/\/\/clip\.webm\?player=.+#t=0\.1$/,
    );
  });

  // Chromium fails the players that load one tokio-media: URL at once.
  it("gives each player of a video its own URL", () => {
    const { container } = renderWithProviders(
      <>
        <MediaThumbnail file="clip.webm" />
        <MediaThumbnail file="clip.webm" />
      </>,
    );
    intersect();

    const [one, two] = [...container.querySelectorAll("video")].map((v) =>
      v.getAttribute("src"),
    );
    expect(one).not.toBe(two);
  });

  it("mounts a video's player only while it's in view, with a new URL each time", () => {
    const { container } = renderWithProviders(
      <MediaThumbnail file="clip.webm" />,
    );
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("span")).toBeInTheDocument();

    intersect();
    const first = container.querySelector("video")!.getAttribute("src");
    expect(first).toMatch(/^tokio-media:\/\/\/clip\.webm\?player=/);

    intersect(false);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("span")).toBeInTheDocument();

    intersect();
    expect(container.querySelector("video")!.getAttribute("src")).not.toBe(
      first,
    );
  });

  it("marks the alert's media", async () => {
    setup(alert({ media: alertMedia(LIBRARY[1]) }));
    await library();

    expect(screen.getByRole("button", { current: true })).toHaveAccessibleName(
      "Confetti",
    );
  });

  it("picks a file", async () => {
    const { user, onSelect } = setup();
    await library();

    await user.click(screen.getByRole("button", { name: "Party" }));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(LIBRARY[0]);
  });

  it("deletes a file once you confirm", async () => {
    const { user, onSelect } = setup();
    await library();

    await user.click(tile("Confetti").getByRole("button", { name: "Delete" }));
    const confirm = screen.getByRole("dialog", { name: "Delete file?" });
    expect(confirm).toHaveTextContent(
      '"Confetti" will be deleted from your computer and from every alert and Overlay Studio element that shows it, in all your profiles.',
    );
    expect(sent(APP_EVENTS.REMOVE_MEDIA)).toEqual([]);

    await user.click(within(confirm).getByRole("button", { name: "Delete" }));

    expect(sent(APP_EVENTS.REMOVE_MEDIA)).toEqual([{ file: "confetti.png" }]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("keeps a file when you cancel", async () => {
    const { user } = setup();
    await library();

    await user.click(tile("Party").getByRole("button", { name: "Delete" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Delete file?" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );

    expect(sent(APP_EVENTS.REMOVE_MEDIA)).toEqual([]);
  });

  it("asks main for a file from the computer", async () => {
    const { user, onRequest } = setup();

    await user.click(screen.getByRole("button", { name: "Browse file..." }));

    expect(onRequest).toHaveBeenCalledOnce();
    expect(sent(APP_EVENTS.IMPORT_MEDIA)).toEqual([
      { id: "alert-1", request: 1 },
    ]);
  });

  // What main answers for a file it refuses
  const TOO_BIG = "Pick a file up to 50 MB.";

  it("says why main couldn't save this alert's file", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Browse file..." }));

    await send(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
      ...failure(TOO_BIG),
      id: "alert-2",
      request: 1,
    });
    expect(screen.queryByText(TOO_BIG)).toBeNull();

    await send(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
      ...failure(TOO_BIG),
      id: "alert-1",
      request: 1,
    });
    expect(screen.getByText(TOO_BIG)).toBeInTheDocument();
  });

  it("shows only the failure of the newest request", async () => {
    const { user } = setup();
    const browse = screen.getByRole("button", { name: "Browse file..." });
    await user.click(browse);
    await user.click(browse);

    await send(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
      ...failure(TOO_BIG),
      id: "alert-1",
      request: 1,
    });
    expect(screen.queryByText(TOO_BIG)).toBeNull();

    await send(APP_EVENTS_RESPONSE.SET_ALERT_MEDIA, {
      ...failure(TOO_BIG),
      id: "alert-1",
      request: 2,
    });
    expect(screen.getByText(TOO_BIG)).toBeInTheDocument();
  });

  it("takes the alert's media off it, and keeps the file", async () => {
    const { user, onSelect } = setup(alert({ media: alertMedia("Party") }));

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(null);
    expect(sent(APP_EVENTS.REMOVE_MEDIA)).toEqual([]);
  });

  it("has nothing to clear without media", () => {
    setup();

    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  it("shows each video's length", async () => {
    setup();
    await library();
    intersect();

    const video = screen
      .getByRole("dialog")
      .querySelector<HTMLVideoElement>(`video[src^="tokio-media:///clip"]`)!;
    Object.defineProperty(video, "duration", { value: 12.3 });
    fireEvent.loadedMetadata(video);

    expect(
      screen.getByRole("button", { name: "Clip 12s" }),
    ).toBeInTheDocument();
  });

  it("closes with Cancel", async () => {
    const { user, onClose } = setup();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalledOnce();
  });
});
