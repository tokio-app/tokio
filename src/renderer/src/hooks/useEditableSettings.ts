import { Profile } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { defaultProfile } from "@/common/util";
import { dropHeld, settleHeld } from "@/components/Elements/useHeld";
import isEqual from "fast-deep-equal";
import { useCallback, useEffect, useRef, useState } from "react";
import { useImmerState } from "./useImmerState";
import { useIpcListener } from "./useIpcListener";
import { useIpcRequest } from "./useIpcRequest";

// Groups quick changes, like dragging a slider or typing, into one save.
export const SAVE_DELAY = 300;

type Section = "tts" | "music" | "alerts" | "games";

// Sends a section's settings to main, which saves them in the profile shown:
// an AI can switch to another one before the page hears of it
const SAVE: { [K in Section]: (settings: Profile[K], file?: string) => void } =
  {
    tts: (settings, file) =>
      window.api.emit(APP_EVENTS.UPDATE_TTS_SETTINGS, { settings, file }),
    music: (settings, file) =>
      window.api.emit(APP_EVENTS.UPDATE_MUSIC_SETTINGS, { settings, file }),
    alerts: (settings, file) =>
      window.api.emit(APP_EVENTS.UPDATE_ALERTS_SETTINGS, { settings, file }),
    games: (settings, file) =>
      window.api.emit(APP_EVENTS.UPDATE_GAMES_SETTINGS, { settings, file }),
  };

// Main's reply to each save
const SAVE_REPLY = {
  tts: APP_EVENTS_RESPONSE.UPDATE_TTS_SETTINGS,
  music: APP_EVENTS_RESPONSE.UPDATE_MUSIC_SETTINGS,
  alerts: APP_EVENTS_RESPONSE.UPDATE_ALERTS_SETTINGS,
  games: APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS,
} as const satisfies Record<Section, APP_EVENTS_RESPONSE>;

// Of every mounted page and autosaved field, see flushSettings
const flushes = new Set<() => void>();
// Of a page whose fields don't save on their own, see closeSettings
const closes = new Set<() => void>();

/**
 * Sends the changes still waiting right away. Call it before switching
 * profiles, which drops them when the new one loads.
 */
export function flushSettings() {
  flushes.forEach((flush) => flush());
}

/**
 * Also reports and sends what a field still holds, and saves Home's names, as
 * the page or the window closes or the user picks another profile. Not
 * flushSettings, which an AI's write calls while someone types.
 */
export function closeSettings() {
  settleHeld();
  closes.forEach((close) => close());
  flushSettings();
}

// Closing the window doesn't unmount the pages. Not beforeunload, which can
// keep the window open.
window.addEventListener("pagehide", closeSettings);

// Runs it with the others of the set, and when the component unmounts
function useOneOf(set: Set<() => void>, run: () => void) {
  useEffect(() => {
    set.add(run);
    return () => {
      set.delete(run);
      run();
    };
  }, [set, run]);
}

/** Runs `flush` with flushSettings, and when the component unmounts. */
export const useFlush = (flush: () => void) => useOneOf(flushes, flush);

/** Runs `close` with closeSettings only, and when the component unmounts. */
export const useClose = (close: () => void) => useOneOf(closes, close);

/**
 * A section of the active profile, saved shortly after each change. A change
 * still waiting is sent when the page or the window closes or flushSettings
 * is called, and dropped when another profile loads.
 */
export function useEditableSettings<K extends Section>(
  section: K,
  // Called with the profile every time it's loaded, `switched` when it's
  // another profile than the last one
  onLoad?: (profile: Profile, switched: boolean) => void,
) {
  const [settings, update, setSettings] = useImmerState<Profile[K]>(
    defaultProfile[section],
  );
  // Last settings sent to main
  const [saved, setSaved] = useState<Profile[K]>(defaultProfile[section]);
  // Settings changed but not sent to main yet
  const pending = useRef<Profile[K] | null>(null);
  // Until then the settings are the defaults, which a save would write over
  // the profile
  const loaded = useRef(false);
  // File of the profile last loaded. A reply also comes for a resync, a
  // rename or another component's request, which aren't switches.
  const shown = useRef<string | null>(null);

  const flush = useCallback(() => {
    const waiting = pending.current;
    if (!waiting || !loaded.current) return;
    pending.current = null;
    SAVE[section](waiting, shown.current ?? undefined);
    setSaved(waiting);
  }, [section]);

  useIpcRequest(APP_EVENTS.GET_PROFILE);

  // Also answers profile switches.
  useIpcListener(APP_EVENTS_RESPONSE.GET_PROFILE, (res) => {
    if (!res?.success) return;
    // A change still waiting was made to what the page showed before
    pending.current = null;
    loaded.current = true;
    setSettings(res.profile![section]);
    setSaved(res.profile![section]);
    const file = res.file ?? null;
    const switched = file !== shown.current;
    shown.current = file;
    if (switched) dropHeld();
    onLoad?.(res.profile!, switched);
  });

  useIpcListener(SAVE_REPLY[section], (res) => {
    // Resync with what is actually saved
    if (res && !res.success) window.api.emit(APP_EVENTS.GET_PROFILE);
  });

  useEffect(() => {
    // Also when a change is undone before it's sent
    if (isEqual(settings, saved)) {
      pending.current = null;
      return undefined;
    }

    pending.current = settings;
    const timer = setTimeout(flush, SAVE_DELAY);

    return () => clearTimeout(timer);
  }, [settings, saved, flush]);

  // Sent right away by flushSettings, and when the page closes so a change
  // made right before leaving isn't lost.
  useFlush(flush);

  return { settings, update };
}
