import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { REST_AFTER_MS } from "@/hooks";
import {
  notification,
  overlayApp,
  profileReply,
  settingsReply,
} from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { renderApp } from "@test/render";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const sidebar = () => within(screen.getByRole("navigation"));
// Sections have headers too, the title bar's comes first
const titleBar = () => within(screen.getAllByRole("banner")[0]);

const profiles = settingsReply((s) => {
  s.profiles = [
    { file: "default.json", name: "Default" },
    { file: "horror.json", name: "Horror" },
  ];
  s.settings.activeProfile = { file: "default.json", name: "Default" };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Layout", () => {
  it("links every page from the sidebar", async () => {
    await renderApp();

    const links = sidebar()
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(links).toEqual([
      ["Home", "/"],
      ["Overlays", "/overlays"],
      ["Overlay Studio", "/studio"],
      ["TTS", "/tts"],
      ["Alerts", "/alerts"],
      ["Music", "/music"],
      ["Games", "/games"],
      ["Tools", "/tools"],
      ["About", "/about"],
      ["Settings", "/settings"],
    ]);
  });

  it("opens the report window from the sidebar, staying on the page", async () => {
    const { user, router } = await renderApp("/tts");

    await user.click(
      sidebar().getByRole("button", { name: "Problems and ideas" }),
    );

    expect(sent(APP_EVENTS.OPEN_REPORT)).toHaveLength(1);
    expect(router.state.location.pathname).toBe("/tts");
  });

  it("marks the page that's open", async () => {
    await renderApp("/tts");

    expect(sidebar().getByRole("link", { name: "TTS" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(sidebar().getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("keeps Overlays marked on Official overlays", async () => {
    await renderApp("/overlays/official");

    expect(
      screen.getByRole("heading", { name: "Official overlays" }),
    ).toBeInTheDocument();
    expect(sidebar().getByRole("link", { name: "Overlays" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  // A page that doesn't ask, as after a reload, still gets the LIVE state
  it("asks whether a LIVE is on from any page", async () => {
    await renderApp("/tts");

    expect(sent(APP_EVENTS.IS_CONNECTED)).toHaveLength(1);
  });

  it("hides the sidebar's names on Escape until another link is hovered", async () => {
    const { user } = await renderApp();
    const nav = screen.getByRole("navigation");

    await user.hover(sidebar().getByRole("link", { name: "TTS" }));
    await user.keyboard("{Escape}");
    expect(nav).toHaveAttribute("data-names", "hidden");

    await user.hover(sidebar().getByRole("link", { name: "Music" }));
    expect(nav).not.toHaveAttribute("data-names");
  });

  it("skips to the page's content, first in the Tab order", async () => {
    const { user } = await renderApp();

    await user.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(skip).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("moves between pages", async () => {
    const { user, router } = await renderApp();
    expect(
      screen.getByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();

    await user.click(sidebar().getByRole("link", { name: "Tools" }));

    expect(
      await screen.findByRole("heading", { name: "Tools" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/tools");
  });

  it("saves a change still waiting when leaving a page", async () => {
    const { user, router } = await renderApp("/tts");
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
    await user.click(screen.getByRole("button", { name: "Add replacement" }));

    await user.click(sidebar().getByRole("link", { name: "Home" }));

    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
    expect(
      sent(APP_EVENTS.UPDATE_TTS_SETTINGS).map((s) => s.settings.replacements),
    ).toEqual([[{ old: "", new: "" }]]);
  });

  // The mouse's Back button leaves the focus in the field, with no blur
  it("saves a half-typed limit when its page closes", async () => {
    const { user, router } = await renderApp("/music");
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
    const length = within(
      screen.getByRole("group", { name: /Max queue length/ }),
    ).getByRole("spinbutton");
    await user.clear(length);
    await user.type(length, "15");
    expect(length).toHaveFocus();

    await act(() => router.navigate({ to: "/about" }));

    expect(length).not.toBeInTheDocument();
    expect(
      sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS).map(
        (s) => s.settings.protection.queue_length,
      ),
    ).toEqual([15]);
  });

  it("switches profiles from the title bar", async () => {
    const { user } = await renderApp();
    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, profiles);

    await user.click(titleBar().getByText("Default"));
    await user.click(titleBar().getByText("Horror"));

    expect(sent(APP_EVENTS.SET_PROFILE)).toEqual([{ file: "horror.json" }]);
  });

  // Sent after the switch, main would save it into the new profile. Timers
  // are stopped, so only the switch can have sent it.
  it("saves a change still waiting before switching profiles", async () => {
    vi.useFakeTimers();
    const { user } = await renderApp("/tts", {
      user: { advanceTimers: (ms) => vi.advanceTimersByTime(ms) },
    });
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, profileReply());
    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, profiles);
    await user.click(screen.getByRole("button", { name: "Add replacement" }));

    await user.click(titleBar().getByText("Default"));
    await user.click(titleBar().getByText("Horror"));

    expect(
      sentEvents().filter(
        (event) =>
          event === APP_EVENTS.UPDATE_TTS_SETTINGS ||
          event === APP_EVENTS.SET_PROFILE,
      ),
    ).toEqual([APP_EVENTS.UPDATE_TTS_SETTINGS, APP_EVENTS.SET_PROFILE]);
    expect(
      sent(APP_EVENTS.UPDATE_TTS_SETTINGS)[0].settings.replacements,
    ).toEqual([{ old: "", new: "" }]);
  });

  it("locks the profile while connecting", async () => {
    const { user } = await renderApp();
    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, profiles);
    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: false,
      stats: { views: 0, viewers: 0, likes: 0, platformViewers: {} },
    });

    await user.click(titleBar().getByText("Default"));

    expect(titleBar().queryByText("Horror")).not.toBeInTheDocument();
  });

  // On screen it's a line; screen readers get the word
  it("marks the title bar LIVE while connected, on any page", async () => {
    await renderApp("/settings");
    expect(titleBar().queryByText("LIVE")).not.toBeInTheDocument();

    const stats = { views: 0, viewers: 0, likes: 0, platformViewers: {} };
    // Opened while a connect is still in progress
    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: false,
      stats,
    });
    expect(titleBar().queryByText("LIVE")).not.toBeInTheDocument();

    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: true,
      live: true,
      stats,
    });
    expect(titleBar().getByText("LIVE")).toBeInTheDocument();

    // Main sends this when the LIVE ends, is lost, or the user disconnects
    await send(APP_EVENTS_RESPONSE.CONNECTED, {
      success: false,
      live: false,
      stats,
    });
    expect(titleBar().queryByText("LIVE")).not.toBeInTheDocument();
  });

  it("shows the update button once an update is ready", async () => {
    await renderApp();
    expect(
      screen.queryByRole("button", { name: /Restart to update/ }),
    ).not.toBeInTheDocument();

    await send(APP_EVENTS_RESPONSE.UPDATE_STATUS, {
      state: "ready",
      version: "1.2.0",
    });

    expect(
      screen.getByRole("button", { name: /Restart to update/ }),
    ).toBeInTheDocument();
  });

  it("keeps main's notices in the bell", async () => {
    const { user } = await renderApp();

    await send(
      APP_EVENTS_RESPONSE.NOTIFY,
      notification("Profile saved.", { level: "success" }),
    );
    await user.click(screen.getByRole("button", { name: "Notifications" }));

    // The toast and the bell's list
    expect(screen.getAllByText("Profile saved.")).toHaveLength(2);
  });

  describe("while nobody sees the window", () => {
    const show = (shown: boolean) =>
      send(APP_EVENTS_RESPONSE.WINDOW_SHOWN, { shown });
    const pass = (ms: number) =>
      act(async () => {
        vi.advanceTimersByTime(ms);
      });
    const preview = () =>
      screen.queryByTitle<HTMLIFrameElement>("Viewer for gift-jar");
    const openOverlays = async () => {
      vi.useFakeTimers();
      await renderApp("/overlays");
      await send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
        success: true,
        data: [overlayApp("gift-jar")],
      });
      fireEvent.load(preview()!);
    };

    it("asks whether it's shown, and pauses the animations while it isn't", async () => {
      const { unmount } = await renderApp();
      const root = document.documentElement;
      expect(sent(APP_EVENTS.GET_WINDOW_SHOWN)).toHaveLength(1);
      expect(root).not.toHaveAttribute("data-window");

      await show(false);
      expect(root).toHaveAttribute("data-window", "hidden");
      await show(true);
      expect(root).not.toHaveAttribute("data-window");

      await show(false);
      unmount();
      expect(root).not.toHaveAttribute("data-window");
    });

    it("unloads the overlay previews after 30 s, and loads them again once it shows", async () => {
      await openOverlays();
      const before = preview();

      await show(false);
      await pass(REST_AFTER_MS - 1);
      expect(preview()).toBe(before);
      await pass(1);
      expect(preview()).not.toBeInTheDocument();

      await show(true);
      expect(preview()).not.toBe(before);
      expect(preview()).not.toBeVisible();
      fireEvent.load(preview()!);
      expect(preview()).toBeVisible();
    });

    it("reloads nothing after a moment out of sight", async () => {
      await openOverlays();
      const before = preview();

      await show(false);
      await pass(REST_AFTER_MS - 1);
      await show(true);
      await pass(REST_AFTER_MS);

      expect(preview()).toBe(before);
      expect(preview()).toBeVisible();
    });
  });

  it("resumes the audio context when it mounts", async () => {
    const { audio } = await renderApp();

    expect(audio.value.resumeContext).toHaveBeenCalled();
  });
});
