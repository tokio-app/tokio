import {
  Alert,
  AlertMedia,
  StudioAlertSource,
  StudioElement,
  StudioGroup,
  StudioItem,
  StudioOverlay,
} from "@/common/schemas";
import { Stage } from "@/common/studio/stage";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  GameOverlayRow,
  OverlayApp,
  Platform,
  StudioReact,
} from "@/common/types";
import {
  installedId,
  isAlertEmbed,
  reactsToEvents,
  sampleCounts,
  samplePlatform,
  sampleReact,
  Samples,
  studioDelay,
  testable,
  testedItems,
  testPlays,
} from "@/common/util";
import { flushSettings, useIpcListener } from "@/hooks";
import { postToPreviews } from "@/pages/Overlays/helper";
import { useLanguage } from "@/ui/i18n";
import { RefObject, useEffect, useRef, useState } from "react";
import { AlertTest } from "./Embed";
import { embedRows, messageTriggers } from "./helper";

// Numbers Test's messages, kept while the page is away so a request made on
// its return can't get an older one's number, as on the Alerts page
let requests = 0;

// What Test's spoken messages are named, so the field previews' replies
// (useAlertTest's) never match
const TEST_SPEECH = "studio-test:";

// The bytes as base64, as a react's speech carries them
function base64(data: Uint8Array) {
  let text = "";
  for (const byte of data) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * The editor's Test, the header's and each item's: what it can play, and
 * playing it on the canvas and on stream.
 */
export function useStudioTest({
  overlay,
  elements,
  installed,
  alerts,
  alertIndex,
  gamesPreview,
  platforms,
  samples,
  setSamples,
  holderOf,
  stage,
}: {
  // As the view shown has it, and its elements
  overlay: StudioOverlay;
  elements: StudioElement[];
  installed: OverlayApp[];
  // The active profile's, and where a box's is in them, -1 with none
  alerts: Alert[] | undefined;
  alertIndex: (source: StudioAlertSource) => number;
  gamesPreview: { rows: GameOverlayRow[] } | undefined;
  platforms: Platform[];
  // What the canvas shows, new for each of the header's Tests
  samples: Samples;
  setSamples: (samples: Samples) => void;
  holderOf: (id: string) => StudioGroup | undefined;
  stage: RefObject<Stage | null>;
}) {
  const language = useLanguage();
  // Test's messages waiting for main to speak them, by test id: a reply
  // answers only its own request, so the last Test's never plays
  const speaking = useRef(
    new Map<
      string,
      { request: number; done: (speech: string | null) => void }
    >(),
  );
  // What each item's last Test still has to play after its delay, by id
  const delayed = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The embedded alerts whose media a Test shows now, by element id
  const [alertTests, setAlertTests] = useState(
    () => new Map<string, AlertTest>(),
  );
  const alertTestKey = useRef(0);
  // The action each game's overlay lit last, by element id
  const [gameRuns, setGameRuns] = useState(
    () => new Map<string, { id: string }>(),
  );

  useIpcListener(APP_EVENTS_RESPONSE.TEST_ALERT, (res) => {
    const waiting = res && speaking.current.get(res.id);
    if (!waiting || waiting.request !== res.request) return;
    speaking.current.delete(res.id);
    // A failure has main's own notice
    waiting.done(res.success && res.data ? base64(res.data) : null);
  });

  // The actions a game's overlay shows on the canvas, none for the rest
  const gameRows = (item: StudioItem) =>
    item.kind === "overlay" &&
    item.source?.type === "games" &&
    !item.hidden &&
    !holderOf(item.id)?.hidden
      ? embedRows(gamesPreview?.rows ?? [], item.source)
      : [];
  // One that was removed has nothing to play
  const showsInstalled = (item: StudioItem) =>
    installed.some((o) => o.id === installedId(item)) &&
    testable(item, holderOf(item.id));
  // Whether one item's Test plays something here: a game's overlay's actions
  // are the editor's to light, so testable leaves them out
  const canTest = (item: StudioItem) =>
    (installedId(item) === null
      ? testable(item, holderOf(item.id))
      : showsInstalled(item)) ||
    (item.kind === "group" ? item.elements : [item]).some(
      (e) => gameRows(e).length > 0,
    );
  // What the header's Test plays: the elements and the shown groups that
  // react, the embedded alerts, which show their media, and the overlays
  // that play their own events
  const anyReacts =
    elements.some(
      (e) =>
        reactsToEvents(e) ||
        isAlertEmbed(e) ||
        showsInstalled(e) ||
        gameRows(e).length > 0,
    ) ||
    overlay.items.some(
      (item) => item.kind === "group" && !item.hidden && reactsToEvents(item),
    );

  // A Test's events for an installed overlay, which main sent the stream too
  // if it was an item's own. One only the other view shows has no preview.
  useIpcListener(APP_EVENTS_RESPONSE.TEST_OVERLAY, (res) => {
    if (!res) return;
    if (!elements.some((e) => installedId(e) === res.id && showsInstalled(e)))
      return;
    for (const payload of res.payloads) postToPreviews(res.id, payload);
  });

  // Lights a game's overlay's next action, as its own page's Test does: on
  // stream too, but for the whole overlay's Test
  const lightNext = (item: StudioItem, live: boolean) => {
    const rows = gameRows(item);
    if (rows.length === 0) return;
    const last = rows.findIndex((row) => row.id === gameRuns.get(item.id)?.id);
    const run = { id: rows[(last + 1) % rows.length].id };
    setGameRuns((runs) => new Map(runs).set(item.id, run));
    if (live) window.api.emit(APP_EVENTS.TEST_GAMES_OVERLAY, run);
  };

  // Shows an embedded alert's media in its box; a newer Test's starts over
  const showAlertTest = (elementId: string, media: AlertMedia) =>
    setAlertTests((tests) =>
      new Map(tests).set(elementId, { media, key: ++alertTestKey.current }),
    );
  // Only the Test whose media just ended, not a newer one
  const endAlertTest = (elementId: string, key: number) =>
    setAlertTests((tests) => {
      if (tests.get(elementId)?.key !== key) return tests;
      const next = new Map(tests);
      next.delete(elementId);
      return next;
    });

  // Runs one item's play after its delay, as on stream; its next Test
  // clears the wait
  const later = (itemId: string, delay: number, play: () => void) => {
    clearTimeout(delayed.current.get(itemId));
    delayed.current.delete(itemId);
    if (delay === 0) {
      play();
      return;
    }
    const timer = setTimeout(() => {
      delayed.current.delete(itemId);
      play();
    }, delay * 1000);
    delayed.current.set(itemId, timer);
  };

  // Plays one element or group as Test does, after its delay on the stage:
  // an element with its sample, a message once main has spoken it in its
  // voice (TEST_ALERT, filled with a sample of its first event), an embedded
  // alert at once with its alert's media in its box, for as long (nothing
  // when it has none)
  const playTest = (item: StudioItem, used: Samples) => {
    const delay = studioDelay(item, holderOf(item.id));
    if (item.kind === "overlay" && item.source?.type === "alert") {
      const media = alerts?.[alertIndex(item.source)]?.media;
      later(item.id, 0, () => {
        if (!media) return;
        stage.current?.react({ element: item.id, seconds: media.duration });
        showAlertTest(item.id, media);
      });
      return;
    }
    if (item.kind === "sound" && item.tts) {
      const id = `${TEST_SPEECH}${item.id}`;
      const request = ++requests;
      const [trigger] = messageTriggers(item);
      const spoken = new Promise<string | null>((done) =>
        speaking.current.set(id, { request, done }),
      );
      // Main sends what it makes to the stream too
      window.api.emit(APP_EVENTS.TEST_ALERT, {
        id,
        request,
        tts: item.tts,
        trigger: trigger.type,
        platform: samplePlatform(trigger, platforms),
        volume: item.volume,
        studio: { overlay: overlay.id, element: item.id },
      });
      later(item.id, delay, () => {
        void spoken.then((speech) => {
          if (speech) stage.current?.react({ element: item.id, speech });
        });
      });
      return;
    }
    const react: StudioReact =
      item.kind === "group"
        ? { element: item.id }
        : sampleReact(item, used, language, sampleCounts(overlay));
    later(item.id, delay, () => stage.current?.react(react));
  };

  // Plays every element and group that reacts, or one item (testedItems; a
  // sound whatever its When, testPlays), each after its delay as on stream,
  // here and on stream. What this view hides plays nothing here, where
  // nothing would end it: main plays it on the view that shows it, and makes
  // the messages this one doesn't (spoken).
  const test = (id?: string) => {
    flushSettings();
    // The header's Test makes new samples; one item's keeps the canvas's
    const used = id === undefined ? new Samples(platforms) : samples;
    if (id === undefined) setSamples(used);
    const spoken: string[] = [];
    for (const item of testedItems(overlay, id)) {
      lightNext(item, id !== undefined);
      if (!testPlays(item, id)) continue;
      if (item.hidden || holderOf(item.id)?.hidden) continue;
      if (item.kind === "sound" && item.tts) spoken.push(item.id);
      playTest(item, used);
    }
    window.api.emit(APP_EVENTS.TEST_STUDIO_OVERLAY, {
      id: overlay.id,
      item: id,
      spoken,
    });
  };
  useEffect(() => {
    const timers = delayed.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, []);

  return { test, canTest, anyReacts, gameRuns, alertTests, endAlertTest };
}
