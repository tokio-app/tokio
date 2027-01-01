import { OverlayApp, Platform } from "@/common/types";
import { PlatformsContext } from "@/context/platforms";
import {
  getOverlayURL,
  PREVIEW_HOLD,
  PREVIEW_MUTE,
  PREVIEW_PLAY,
  PREVIEW_UNMUTE,
} from "@/common/util";
import { overlayApp } from "@test/fixtures";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReactElement } from "react";
import { FaRegCopy } from "react-icons/fa";
import { FiCheck } from "react-icons/fi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayView } from ".";

function setup(overlay: OverlayApp = overlayApp("gift-jar")) {
  const onRemove = vi.fn();
  const onTest = vi.fn();
  const onCustomize = vi.fn();
  const view = render(
    <OverlayView
      overlay={overlay}
      onTest={onTest}
      onCustomize={onCustomize}
      onRemove={onRemove}
    />,
  );
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  return { ...view, onTest, onCustomize, onRemove, user };
}

// What an icon draws, to tell which one a button shows
function drawing(icon: ReactElement) {
  const { container, unmount } = render(icon);
  const paths = container.querySelector("svg")!.innerHTML;
  unmount();
  return paths;
}

const copyButton = () => screen.getByTitle("Copy URL");
const shownIcon = () => copyButton().querySelector("svg")!.innerHTML;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("OverlayView", () => {
  it("shows the overlay's name and version", () => {
    setup(overlayApp("gift-jar", { name: "Gift Jar", version: "2.1.0" }));

    expect(
      screen.getByRole("heading", { name: "Gift Jar" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2.1.0")).toBeInTheDocument();
  });

  it("marks official overlays verified, and imported ones external", () => {
    const { unmount } = setup(overlayApp("gift-jar", { external: false }));
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.queryByText("External")).not.toBeInTheDocument();
    unmount();

    setup(overlayApp("imported", { external: true }));
    expect(screen.getByText("External")).toBeInTheDocument();
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
  });

  it("tests the overlay", async () => {
    const { user, onTest } = setup();

    await user.click(screen.getByRole("button", { name: "Test" }));

    expect(onTest).toHaveBeenCalledWith("gift-jar");
  });

  it("customizes an overlay that has settings", async () => {
    const { user, onCustomize } = setup();

    await user.click(screen.getByRole("button", { name: "Customize" }));

    expect(onCustomize).toHaveBeenCalledWith("gift-jar");
  });

  it("can't customize an overlay without settings", () => {
    setup(overlayApp("clock", { config: false }));

    expect(
      screen.queryByRole("button", { name: "Customize" }),
    ).not.toBeInTheDocument();
  });

  it("shows the overlay's URL", () => {
    setup();

    expect(copyButton()).toHaveTextContent(getOverlayURL("gift-jar"));
  });

  it("copies the URL and shows a check for a moment", async () => {
    const { user } = setup();
    // readText waits on jsdom's FileReader, which the fake timers hold
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const copyIcon = drawing(<FaRegCopy />);
    const checkIcon = drawing(<FiCheck />);
    expect(shownIcon()).toBe(copyIcon);

    await user.click(copyButton());

    expect(writeText).toHaveBeenCalledWith(getOverlayURL("gift-jar"));
    expect(shownIcon()).toBe(checkIcon);

    act(() => vi.advanceTimersByTime(1499));
    expect(shownIcon()).toBe(checkIcon);

    act(() => vi.advanceTimersByTime(1));
    expect(shownIcon()).toBe(copyIcon);
  });

  it("previews the overlay in a frame named after it", () => {
    setup();

    const frame = screen.getByTitle("Viewer for gift-jar");
    expect(frame).toHaveAttribute("name", "TOKIO_APP-gift-jar");
    expect(frame.getAttribute("src")).toMatch(/^local-resource:\/\//);
  });

  it("shows the overlay full size, with its own frame and test", async () => {
    const { user, onTest } = setup(
      overlayApp("gift-jar", { name: "Gift Jar" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Full size" }));

    const dialog = within(screen.getByRole("dialog"));
    expect(
      dialog.getByRole("heading", { name: "Gift Jar" }),
    ).toBeInTheDocument();
    // Both previews get the overlay's messages
    expect(dialog.getByTitle("Viewer for gift-jar")).toHaveAttribute(
      "name",
      "TOKIO_APP-gift-jar",
    );
    expect(screen.getAllByTitle("Viewer for gift-jar")).toHaveLength(2);

    await user.click(dialog.getByRole("button", { name: "Test" }));
    expect(onTest).toHaveBeenCalledWith("gift-jar");

    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("plays its preview only while the pointer or the keyboard's focus is on the card", async () => {
    const { user } = setup();
    const frame = screen.getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    const last = () => posted.mock.lastCall?.[0];
    fireEvent.load(frame);
    expect(last()).toBe(PREVIEW_HOLD);

    const test = screen.getByRole("button", { name: "Test" });
    await user.hover(test);
    expect(last()).toBe(PREVIEW_PLAY);
    // The focus a click leaves on the button doesn't keep it going
    await user.click(test);
    await user.unhover(test);
    await user.hover(document.body);
    expect(test).toHaveFocus();
    expect(last()).toBe(PREVIEW_HOLD);

    const customize = screen.getByRole("button", { name: "Customize" });
    // jsdom can't tell a key's focus from a click's while it moves
    const matches = customize.matches.bind(customize);
    vi.spyOn(customize, "matches").mockImplementation(
      (selector) => selector === ":focus-visible" || matches(selector),
    );
    await user.tab();
    expect(customize).toHaveFocus();
    expect(last()).toBe(PREVIEW_PLAY);
    act(() => customize.blur());
    expect(last()).toBe(PREVIEW_HOLD);
  });

  it("is heard only while it's pointed at, and the full size one always", async () => {
    const { user } = setup();
    const frame = screen.getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    expect(frame.getAttribute("src")).toMatch(/\?muted$/);
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.load(frame);
    expect(posted).not.toHaveBeenCalledWith(PREVIEW_UNMUTE, "*");

    await user.hover(screen.getByRole("button", { name: "Test" }));
    expect(posted).toHaveBeenCalledWith(PREVIEW_UNMUTE, "*");
    posted.mockClear();
    await user.click(screen.getByRole("button", { name: "Full size" }));
    expect(posted).toHaveBeenCalledWith(PREVIEW_MUTE, "*");
    expect(
      within(screen.getByRole("dialog"))
        .getByTitle("Viewer for gift-jar")
        .getAttribute("src"),
    ).not.toContain("muted");
  });

  it("plays the full size one instead of the card's", async () => {
    const { user } = setup();
    const card = screen.getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    const posted = vi.spyOn(card.contentWindow!, "postMessage");
    await user.click(screen.getByRole("button", { name: "Full size" }));
    expect(posted).toHaveBeenLastCalledWith(PREVIEW_HOLD, "*");

    const full = within(
      screen.getByRole("dialog"),
    ).getByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    const fullPosted = vi.spyOn(full.contentWindow!, "postMessage");
    fireEvent.load(full);
    expect(fullPosted).not.toHaveBeenCalled();
  });

  it("asks to remove the overlay", async () => {
    const overlay = overlayApp("gift-jar");
    const { user, onRemove } = setup(overlay);
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(onRemove).toHaveBeenCalledWith(overlay);
  });

  it("says where it works when that's none of the profile's platforms", () => {
    const shows = (
      platforms: OverlayApp["platforms"],
      profile: Platform[] = ["tiktok"],
    ) => {
      const { unmount } = render(
        <PlatformsContext value={profile}>
          <OverlayView
            overlay={overlayApp("chat", { platforms })}
            onTest={vi.fn()}
            onCustomize={vi.fn()}
            onRemove={vi.fn()}
          />
        </PlatformsContext>,
      );
      const line = screen.queryByText(/^Works on/)?.textContent ?? null;
      unmount();
      return line;
    };

    expect(shows(["youtube", "kick"])).toBe("Works on YouTube and Kick");
    expect(shows(["youtube"], ["tiktok", "twitch"])).toBe("Works on YouTube");
    expect(shows(["tiktok", "youtube"])).toBeNull();
    expect(shows(["youtube"], ["youtube"])).toBeNull();
    expect(shows("any")).toBeNull();
    expect(shows(undefined)).toBeNull();
    // Only platforms a newer Tokio knows
    expect(shows([])).toBeNull();
  });
});
