import { Profile } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { defaultProfile } from "@/common/util";
import { failure, profileReply } from "@test/fixtures";
import { send, sent } from "@test/ipc";
import { providers } from "@test/render";
import { ListTextarea } from "@/components";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSettings, useEditableSettings } from "./useEditableSettings";

// The TTS settings, as the TTS page edits them
function setup(onLoad?: (profile: Profile, switched: boolean) => void) {
  const { wrapper } = providers();
  const hook = renderHook(() => useEditableSettings("tts", onLoad), {
    wrapper,
  });
  // A quick change, like a slider's
  const setPitch = (pitch: number) =>
    act(() =>
      hook.result.current.update((s) => {
        s.filters.pitch = pitch;
      }),
    );
  return { ...hook, setPitch };
}

// A list of the section, reported once its field is left
function Banned() {
  const { settings, update } = useEditableSettings("tts");
  return (
    <ListTextarea
      value={settings.protection.banned}
      onChange={(banned) =>
        update((s) => {
          s.protection.banned = banned;
        })
      }
    />
  );
}

const loaded = profileReply((p) => {
  p.tts.filters.speed = 1.5;
});

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const saves = () =>
  sent(APP_EVENTS.UPDATE_TTS_SETTINGS).map(({ settings }) => settings);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useEditableSettings", () => {
  it("starts from the defaults and asks main for the profile", () => {
    const { result } = setup();

    expect(result.current.settings).toEqual(defaultProfile.tts);
    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);
  });

  it("loads its section of the profile", async () => {
    const onLoad = vi.fn();
    const { result } = setup(onLoad);

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    expect(result.current.settings).toEqual(loaded.profile.tts);
    expect(onLoad).toHaveBeenCalledWith(loaded.profile, true);
  });

  it("says when the profile loaded is another one", async () => {
    const onLoad = vi.fn();
    setup(onLoad);
    const other = profileReply((p) => {
      p.name = "Other";
    });

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    // A resync of the same profile
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, other);

    expect(onLoad.mock.calls.map(([, switched]) => switched)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("tells a switch by the profile's file, so a rename isn't one", async () => {
    const onLoad = vi.fn();
    setup(onLoad);
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.name = "Renamed";
      }, "default.json"),
    );
    expect(onLoad.mock.calls.map(([, switched]) => switched)).toEqual([
      true,
      false,
    ]);

    // Another file with the same name is another profile
    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.name = "Renamed";
      }, "horror.json"),
    );
    expect(onLoad.mock.calls.map(([, switched]) => switched)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("ignores a failed profile reply", async () => {
    const onLoad = vi.fn();
    const { result } = setup(onLoad);

    await send(APP_EVENTS_RESPONSE.GET_PROFILE, failure());

    expect(result.current.settings).toEqual(defaultProfile.tts);
    expect(onLoad).not.toHaveBeenCalled();
  });

  // The defaults would be saved over the profile
  it("doesn't save a change made before a profile loaded", async () => {
    const { setPitch, unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, failure());

    setPitch(2);
    await wait(300);
    act(() => flushSettings());
    unmount();

    expect(saves()).toEqual([]);
  });

  it("doesn't save the profile it just loaded", async () => {
    const { unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    await wait(1000);
    unmount();

    expect(saves()).toEqual([]);
  });

  it("saves 300ms after a change", async () => {
    const { setPitch } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    setPitch(2);
    await wait(299);
    expect(saves()).toEqual([]);

    await wait(1);
    expect(saves()).toEqual([
      {
        ...loaded.profile.tts,
        filters: { ...loaded.profile.tts.filters, pitch: 2 },
      },
    ]);
  });

  it("saves quick changes together", async () => {
    const { setPitch } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    setPitch(2);
    await wait(200);
    setPitch(1.2);
    await wait(299);
    expect(saves()).toEqual([]);

    await wait(1);
    expect(saves().map((s) => s.filters.pitch)).toEqual([1.2]);
  });

  it("sends a change still waiting when the page closes", async () => {
    const { setPitch, unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    setPitch(2);

    unmount();

    expect(saves().map((s) => s.filters.pitch)).toEqual([2]);
  });

  // Closing the window doesn't unmount the page
  it("sends a change still waiting when the window closes", async () => {
    const { setPitch } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    setPitch(2);

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    expect(saves().map((s) => s.filters.pitch)).toEqual([2]);
  });

  describe("with a field still being typed in", () => {
    const names = () => screen.getByRole("textbox");
    const typed = async () => {
      const user = userEvent.setup({
        advanceTimers: (ms) => vi.advanceTimersByTime(ms),
      });
      render(<Banned />);
      await send(APP_EVENTS_RESPONSE.GET_PROFILE, banning("brb"));
      await user.type(names(), "2");
      return user;
    };
    const banning = (word: string, file?: string) =>
      profileReply((p) => {
        p.tts.protection.banned = [word];
      }, file);

    it("saves what it holds when the window closes", async () => {
      await typed();

      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });

      expect(saves().map((s) => s.protection.banned)).toEqual([["brb2"]]);
    });

    // An AI's write asks for the changes waiting while someone types
    it("doesn't save it with flushSettings", async () => {
      await typed();

      act(() => flushSettings());
      await wait(300);

      expect(saves()).toEqual([]);
    });

    it("drops it when another profile loads, with the same value too", async () => {
      const user = await typed();

      await send(APP_EVENTS_RESPONSE.GET_PROFILE, banning("brb", "other.json"));
      expect(names()).toHaveValue("brb");
      await user.tab();
      await wait(300);

      expect(saves()).toEqual([]);
    });

    it("keeps it when the same profile loads again", async () => {
      const user = await typed();

      await send(APP_EVENTS_RESPONSE.GET_PROFILE, banning("brb"));
      await user.tab();
      await wait(300);

      expect(saves().map((s) => s.protection.banned)).toEqual([["brb2"]]);
    });
  });

  it("doesn't send a change twice when the page closes", async () => {
    const { setPitch, unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    setPitch(2);
    await wait(300);

    unmount();

    expect(saves()).toHaveLength(1);
  });

  // Like a checkbox clicked twice
  it("doesn't send a change undone before it was saved", async () => {
    const { setPitch, unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    setPitch(2);
    setPitch(loaded.profile.tts.filters.pitch);
    await wait(300);
    unmount();

    expect(saves()).toEqual([]);
  });

  // Before a profile switch, so it reaches the profile it was made on
  it("sends a change still waiting right away when flushed, once", async () => {
    const { setPitch } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    act(() => flushSettings());
    expect(saves()).toEqual([]);

    setPitch(2);
    act(() => flushSettings());
    expect(saves().map((s) => s.filters.pitch)).toEqual([2]);

    await wait(300);
    expect(saves()).toHaveLength(1);
  });

  // Sending it on leaving would write it into the new profile
  it("drops a change still waiting when another profile loads", async () => {
    const { setPitch, unmount } = setup();
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);
    setPitch(2);

    await send(
      APP_EVENTS_RESPONSE.GET_PROFILE,
      profileReply((p) => {
        p.name = "Horror";
      }),
    );
    await wait(300);
    unmount();

    expect(saves()).toEqual([]);
  });

  it("reloads the profile when saving fails", async () => {
    setup();

    await send(APP_EVENTS_RESPONSE.UPDATE_TTS_SETTINGS, { success: true });
    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(1);

    await send(APP_EVENTS_RESPONSE.UPDATE_TTS_SETTINGS, failure());
    expect(sent(APP_EVENTS.GET_PROFILE)).toHaveLength(2);
  });

  it("saves the music and alerts settings with their events", async () => {
    const { wrapper } = providers();
    const { result } = renderHook(
      () => ({
        music: useEditableSettings("music"),
        alerts: useEditableSettings("alerts"),
      }),
      { wrapper },
    );
    await send(APP_EVENTS_RESPONSE.GET_PROFILE, loaded);

    act(() => {
      result.current.music.update((s) => {
        s.protection.cooldown = 9;
      });
      result.current.alerts.update((s) => {
        s.queue_length = 5;
      });
    });
    await wait(300);

    // Each names the profile it was made on: main may have switched already
    const { file } = loaded;
    expect(sent(APP_EVENTS.UPDATE_MUSIC_SETTINGS)).toEqual([
      {
        file,
        settings: {
          ...loaded.profile.music,
          protection: { ...loaded.profile.music.protection, cooldown: 9 },
        },
      },
    ]);
    expect(sent(APP_EVENTS.UPDATE_ALERTS_SETTINGS)).toEqual([
      { file, settings: { ...loaded.profile.alerts, queue_length: 5 } },
    ]);
    expect(saves()).toEqual([]);
  });
});
